export type Base = { id: string; opacity?: number; comment?: string };
export type Box = { x: number; y: number; w: number; h: number; rotate?: number };
export type Item = Base &
  (
    | ({ type: 'text'; text: string; size: number; color: string; font: string; bold?: boolean; italic?: boolean; align?: string; bg?: string } & Box)
    | ({ type: 'image'; img: string; role?: string } & Box)
    | ({ type: 'rect' | 'ellipse'; color: string; fill?: string; stroke: number } & Box)
    | { type: 'line' | 'arrow'; x1: number; y1: number; x2: number; y2: number; color: string; stroke: number }
    | { type: 'highlight' | 'underline' | 'strike'; rects: number[][]; color: string }
    | { type: 'ink'; points: number[][][]; color: string; stroke: number }
    | { type: 'note'; x: number; y: number; color: string; icon?: string }
    | ({ type: 'stamp'; text: string; color: string } & Box)
    | ({ type: 'redact'; fill: string } & Box)
    | ({ type: 'formtext' | 'formcheck' | 'formdate'; name: string } & Box)
    | { type: 'textedit'; text: string; original: string; bbox: number[]; origin: number[]; size: number; font: string; flags: number; color: string; native: boolean }
  );
export type Page = { uid: string; src: 'orig' | 'blank' | 'file'; page: number; file?: number; w: number; h: number; rotate: number; crop?: { x: number; y: number; w: number; h: number }; size?: string; items: Item[] };
export type Doc = { pages: Page[]; stamp?: Record<string, any> };
export const uid = () => Math.random().toString(36).slice(2, 10);

export function bounds(i: Item): { x: number; y: number; w: number; h: number } {
  const of = (p: number[][]) => {
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };
  switch (i.type) {
    case 'line': case 'arrow': return of([[i.x1, i.y1], [i.x2, i.y2]]);
    case 'ink': return of(i.points.flat());
    case 'highlight': case 'underline': case 'strike': return of(i.rects.flatMap((r) => [[r[0], r[1]], [r[0] + r[2], r[1] + r[3]]]));
    case 'note': return { x: i.x, y: i.y, w: 20, h: 20 };
    case 'textedit': return { x: i.bbox[0], y: i.bbox[1], w: i.bbox[2] - i.bbox[0], h: i.bbox[3] - i.bbox[1] };
    default: return { x: i.x, y: i.y, w: i.w, h: i.h };
  }
}
export function shifted(i: Item, dx: number, dy: number): Item {
  switch (i.type) {
    case 'line': case 'arrow': return { ...i, x1: i.x1 + dx, y1: i.y1 + dy, x2: i.x2 + dx, y2: i.y2 + dy };
    case 'ink': return { ...i, points: i.points.map((s) => s.map(([x, y]) => [x + dx, y + dy])) };
    case 'highlight': case 'underline': case 'strike': return { ...i, rects: i.rects.map(([x, y, w, h]) => [x + dx, y + dy, w, h]) };
    case 'textedit': return i;
    default: return { ...i, x: i.x + dx, y: i.y + dy };
  }
}
export const resizable = (i: Item) => 'w' in i;
export const turnable = (i: Item) => i.type === 'text' || i.type === 'image' || i.type === 'stamp';
