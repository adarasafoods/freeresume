import { fileTypeFromBuffer } from 'file-type';
import { TYPES, type Kind } from './formats';

const ALIAS: Record<string, string> = { jpeg: 'jpg', tif: 'tiff', heif: 'heic', aif: 'aiff', htm: 'html', m4v: 'mp4', opus: 'ogg', cfb: 'ole', oga: 'ogg', ogv: 'ogg', asf: 'wma', wmv: 'wma', apng: 'png', 'tar.gz': 'gz', tgz: 'gz' };
const canon = (e: string) => ALIAS[e] ?? e;
const OLE = ['doc', 'xls', 'ppt', 'msi'];
const ZIPPED = ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'zip', 'jar', 'epub', 'apk'];
const TEXT_EXT = ['txt', 'csv', 'md', 'html', 'htm', 'json', 'xml', 'log', 'svg', 'rtf'];

export type Detected = { ext: string; mime: string; kind: Kind; real: string | null; mismatch: boolean };

export function isText(b: Uint8Array) {
  if (b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) return true;
  return !b.subarray(0, 4096).includes(0);
}

/** Trusts content over the filename. `mismatch` means the name claims a type the bytes contradict. */
export async function detect(name: string, head: Uint8Array): Promise<Detected> {
  const ext = (/[^.\\/]\.([^.\\/]*)$/.exec(name)?.[1] ?? '').toLowerCase();
  let real: string | null = null;
  try {
    real = (await fileTypeFromBuffer(head))?.ext ?? null;
  } catch {
    /* truncated head: treat as unknown */
  }
  if (!real || real === 'xml') {
    const s = new TextDecoder().decode(head.subarray(0, 2048)).trimStart();
    if (/<svg[\s>]/i.test(s)) real = 'svg';
    else if (/^(<!doctype html|<html)/i.test(s)) real = 'html';
    else if (head.length && isText(head)) real = 'txt';
    else if (real !== 'xml') real = null;
  }
  const c = canon(ext);
  const r = real && canon(real);
  const agrees =
    head.length === 0 || r === c || (r === 'ole' && OLE.includes(ext)) || (r && ZIPPED.includes(r) && ZIPPED.includes(ext)) ||
    ((r === 'txt' || r === 'html' || r === 'xml') && TEXT_EXT.includes(ext)) || (r === 'mp4' && ['mov', 'm4a', 'mp4'].includes(c)) || (r === 'mov' && c === 'mp4') ||
    (r === 'm4a' && c === 'mp4') || (['mkv', 'webm'].includes(r!) && ['mkv', 'webm'].includes(c)) ||
    // Formats without a reliable signature, or whose signature sits past the sniffed bytes.
    (!r && ['aac', 'tar', 'mp3', 'ico', 'avi'].includes(ext));
  if (agrees && TYPES[ext]) return { ext, mime: TYPES[ext].mime, kind: TYPES[ext].kind, real, mismatch: false };
  if (real && TYPES[real]) return { ext: real, mime: TYPES[real].mime, kind: TYPES[real].kind, real, mismatch: !!TYPES[ext] };
  return { ext, mime: 'application/octet-stream', kind: 'other', real, mismatch: !!TYPES[ext] };
}
