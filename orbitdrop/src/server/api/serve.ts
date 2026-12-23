import { Readable } from 'node:stream';
import yazl from 'yazl';
import { INLINE } from '../../shared/formats';
import { type FileRow } from '../db';
import { readBlob, type Blob } from '../storage';
import { Http } from './util';

const disposition = (name: string, inline: boolean) => `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`;
const HARDEN = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; sandbox", 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'private, no-store' };

/** Streams a stored blob with byte-range support. Only types a browser can show safely are ever sent inline. */
export async function serve(req: Request, b: Blob & { mime: string; name: string }, o: { inline?: boolean; cache?: boolean } = {}) {
  const inline = !!o.inline && INLINE.has(b.mime);
  const h: Record<string, string> = { ...HARDEN, 'Content-Type': inline || !/html|xml|script/.test(b.mime) ? b.mime : 'application/octet-stream', 'Content-Disposition': disposition(b.name, inline), 'Accept-Ranges': 'bytes' };
  if (h['Content-Type'] === 'text/plain') h['Content-Type'] += '; charset=utf-8';
  if (b.mime === 'application/pdf') h['Content-Security-Policy'] = "default-src 'none'; object-src 'self'; style-src 'unsafe-inline'"; // A sandbox stops the browser's own PDF viewer.
  if (o.cache) h['Cache-Control'] = 'private, max-age=86400';
  const m = req.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
  let start = 0, end = b.size - 1, status = 200;
  if (m && (m[1] || m[2]) && b.size > 0) {
    if (m[1]) {
      start = Number(m[1]);
      if (m[2]) end = Math.min(end, Number(m[2]));
    } else start = Math.max(0, b.size - Number(m[2]));
    if (start > end || start >= b.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${b.size}` } });
    status = 206;
    h['Content-Range'] = `bytes ${start}-${end}/${b.size}`;
  }
  h['Content-Length'] = String(b.size ? end - start + 1 : 0);
  if (req.method === 'HEAD') return new Response(null, { status, headers: h });
  return new Response(Readable.toWeb(await readBlob(b, start, end)) as ReadableStream, { status, headers: h });
}

/** Zips on the fly. Files are stored, not re-compressed: photos, video and PDFs would not shrink. */
export function zip(files: FileRow[], name: string) {
  if (!files.length) throw new Http(404, 'There are no files to download.');
  const z = new yazl.ZipFile();
  const used = new Set<string>();
  const list = files.map((f) => {
    const dot = f.name.lastIndexOf('.');
    let n = f.name;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = dot > 0 ? `${f.name.slice(0, dot)} (${i})${f.name.slice(dot)}` : `${f.name} (${i})`;
    used.add(n.toLowerCase());
    return { f, n };
  });
  const out = z.outputStream as Readable;
  (async () => {
    // One at a time: opening hundreds of read streams at once would exhaust file handles.
    for (const { f, n } of list) {
      if (out.destroyed) return;
      const src = await readBlob(f);
      const done = new Promise<void>((res, rej) => src.on('end', res).on('error', rej).on('close', res));
      z.addReadStream(src, n, { size: f.size, compress: false, mtime: new Date(f.created) });
      await done;
    }
    z.end();
  })().catch((e) => out.destroy(e));
  return new Response(Readable.toWeb(out) as ReadableStream, { headers: { ...HARDEN, 'Content-Type': 'application/zip', 'Content-Disposition': disposition(name, false) } });
}
