export type Kind = 'image' | 'video' | 'audio' | 'pdf' | 'document' | 'archive' | 'text' | 'other';

const T = (kind: Kind, list: Record<string, string>) => Object.entries(list).map(([ext, mime]) => [ext, { kind, mime }] as const);

export const TYPES: Record<string, { kind: Kind; mime: string }> = Object.fromEntries([
  ...T('image', {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif',
    gif: 'image/gif', bmp: 'image/bmp', tiff: 'image/tiff', tif: 'image/tiff', ico: 'image/x-icon', svg: 'image/svg+xml',
  }),
  ...T('video', { mp4: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo', webm: 'video/webm', m4v: 'video/x-m4v' }),
  ...T('audio', {
    mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', aiff: 'audio/aiff', aif: 'audio/aiff', wma: 'audio/x-ms-wma',
  }),
  ...T('pdf', { pdf: 'application/pdf' }),
  ...T('document', {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', odt: 'application/vnd.oasis.opendocument.text', rtf: 'application/rtf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', ods: 'application/vnd.oasis.opendocument.spreadsheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ppt: 'application/vnd.ms-powerpoint', odp: 'application/vnd.oasis.opendocument.presentation',
    html: 'text/html', htm: 'text/html', md: 'text/markdown', csv: 'text/csv',
  }),
  ...T('text', { txt: 'text/plain', json: 'application/json', xml: 'application/xml', log: 'text/plain' }),
  ...T('archive', { zip: 'application/zip', '7z': 'application/x-7z-compressed', tar: 'application/x-tar', gz: 'application/gzip', tgz: 'application/gzip' }),
]);

export const extsOf = (...kinds: Kind[]) => Object.keys(TYPES).filter((e) => kinds.includes(TYPES[e].kind));
export const IMAGE = extsOf('image');
export const VIDEO = extsOf('video');
export const AUDIO = extsOf('audio');
export const ARCHIVE = extsOf('archive');
export const OFFICE = extsOf('document').concat('txt');

/** Which targets make sense for each document type. */
const TEXTY = ['pdf', 'docx', 'odt', 'rtf', 'txt', 'html'];
const SHEET = ['pdf', 'xlsx', 'ods', 'csv'];
const SLIDES = ['pdf', 'pptx', 'odp'];
export const DOC_TARGETS: Record<string, string[]> = {
  docx: TEXTY, doc: TEXTY, odt: TEXTY, rtf: TEXTY, txt: TEXTY,
  xlsx: SHEET, xls: SHEET, ods: SHEET, csv: SHEET,
  pptx: SLIDES, ppt: SLIDES, odp: SLIDES,
  html: ['pdf', 'docx', 'odt', 'txt'], htm: ['pdf', 'docx', 'odt', 'txt'], md: ['pdf', 'html', 'docx', 'odt'],
  pdf: ['docx', 'odt', 'txt', 'jpg', 'png'],
};

/** Types a browser may show inline. Anything else is always a download. */
export const INLINE = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml', 'image/bmp', 'image/x-icon', 'application/pdf', 'text/plain',
  'video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v', 'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/ogg',
]);

export const bytes = (n: number) => {
  if (!Number.isFinite(n)) return '–';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) {
    n /= 1000;
    i++;
  }
  return `${i === 0 || n >= 100 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
};
