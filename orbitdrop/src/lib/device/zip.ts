'use client';
/** Zips by reference: the archive points at the stored files, so a large one needs little memory. Files are stored, not re-compressed. */
let table: Uint32Array | undefined;
async function crc(b: Blob) {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  let c = 0xffffffff;
  for (let at = 0; at < b.size; at += 4194304) for (const x of new Uint8Array(await b.slice(at, at + 4194304).arrayBuffer())) c = table[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export type Entry = { name: string; data: Blob; at?: number };
const LIMIT = 0xfffffffe;
export async function zip(list: Entry[], type = 'application/zip'): Promise<Blob> {
  if (list.length > 65000 || list.reduce((n, e) => n + e.data.size + 400, 0) > LIMIT) throw new Error('That is more than 4 GB, which one ZIP cannot hold here. Choose fewer files.');
  const body: BlobPart[] = [], dir: BlobPart[] = [], used = new Set<string>();
  let at = 0, dirSize = 0;
  for (const e of list) {
    const dot = e.name.lastIndexOf('.');
    let n = e.name;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = dot > 0 ? `${e.name.slice(0, dot)} (${i})${e.name.slice(dot)}` : `${e.name} (${i})`;
    used.add(n.toLowerCase());
    const name = new TextEncoder().encode(n), sum = await crc(e.data), d = new Date(e.at ?? Date.now());
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), day = (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const common = (v: DataView, o: number) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, day, true); v.setUint32(o + 10, sum, true); v.setUint32(o + 14, e.data.size, true); v.setUint32(o + 18, e.data.size, true); v.setUint16(o + 22, name.length, true); };
    const h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); common(h, 4);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); common(c, 6); c.setUint32(42, at, true);
    body.push(h.buffer, name, e.data);
    dir.push(c.buffer, name);
    at += 30 + name.length + e.data.size;
    dirSize += 46 + name.length;
  }
  const z = new DataView(new ArrayBuffer(22));
  z.setUint32(0, 0x06054b50, true); z.setUint16(8, list.length, true); z.setUint16(10, list.length, true); z.setUint32(12, dirSize, true); z.setUint32(16, at, true);
  return new Blob([...body, ...dir, z.buffer], { type });
}
/** Reads an archive that `zip` made: stored entries only. */
export async function unzip(b: Blob): Promise<Map<string, Blob>> {
  const bad = () => new Error('This is not an OrbitDrop backup, or it is incomplete.');
  const tail = b.slice(Math.max(0, b.size - 65557)), t = new DataView(await tail.arrayBuffer());
  let e = t.byteLength - 22;
  while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw bad();
  const n = t.getUint16(e + 10, true), size = t.getUint32(e + 12, true), start = t.getUint32(e + 16, true);
  const d = new DataView(await b.slice(start, start + size).arrayBuffer()), out = new Map<string, Blob>();
  let p = 0;
  for (let i = 0; i < n; i++) {
    if (p + 46 > d.byteLength || d.getUint32(p, true) !== 0x02014b50 || d.getUint16(p + 10, true) !== 0) throw bad();
    const len = d.getUint32(p + 24, true), nl = d.getUint16(p + 28, true), at = d.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(d.buffer, p + 46, nl));
    const h = new DataView(await b.slice(at, at + 30).arrayBuffer());
    if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw bad();
    const from = at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    out.set(name, b.slice(from, from + len));
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  return out;
}
