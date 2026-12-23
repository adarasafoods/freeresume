'use client';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState, type ReactNode } from 'react';

let lib: Promise<typeof import('pdfjs-dist')> | undefined;
const load = () =>
  (lib ??= import('pdfjs-dist/legacy/build/pdf.mjs').then((m) => {
    (m as any).GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
    return m as unknown as typeof import('pdfjs-dist');
  }));
export async function openPdf(url: string, onPassword?: (retry: boolean) => Promise<string | null>): Promise<PDFDocumentProxy> {
  const p = await load();
  const task = p.getDocument({ url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/', httpHeaders: { 'x-orbit': '1' }, isEvalSupported: false } as any);
  task.onPassword = (give: (s: string) => void, reason: number) => {
    if (!onPassword) return void task.destroy();
    void onPassword(reason === 2).then((s) => (s === null ? task.destroy() : give(s)));
  };
  return task.promise;
}

/** Draws one page, only once it is near the screen, and redraws sharply after zooming. */
export function PageCanvas({ pdf, page, width, height, scale, children, blank }: { pdf?: PDFDocumentProxy | null; page: number; width: number; height: number; scale: number; children?: ReactNode; blank?: boolean }) {
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false), [ready, setReady] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '900px 200px' });
    io.observe(box.current!);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const c = cv.current;
    if (!near || !pdf || blank || !c) {
      if (c && !near) { c.width = c.height = 0; setReady(false); } // give the memory back
      return;
    }
    let task: { cancel: () => void } | undefined, stop = false;
    const t = setTimeout(async () => {
      const p = await pdf.getPage(page + 1);
      if (stop) return;
      // iOS refuses canvases above about 16 megapixels.
      const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(15e6 / (width * height * scale * scale)));
      const vp = p.getViewport({ scale: scale * dpr });
      const off = document.createElement('canvas');
      off.width = Math.round(vp.width); off.height = Math.round(vp.height);
      const r = p.render({ canvas: off, viewport: vp });
      task = r;
      await r.promise.catch(() => { stop = true; });
      if (stop) return;
      c.width = off.width; c.height = off.height;
      c.getContext('2d')!.drawImage(off, 0, 0);
      setReady(true);
    }, ready ? 180 : 0);
    return () => { stop = true; clearTimeout(t); task?.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, pdf, page, scale, blank, width, height]);
  return (
    <div ref={box} className="relative bg-white shadow-[0_2px_14px_rgb(0_0_0/0.25)]" style={{ width: width * scale, height: height * scale }}>
      <canvas ref={cv} className="absolute inset-0 size-full" aria-hidden />
      {!ready && !blank && <div className="absolute inset-0 grid place-items-center text-[#666] text-sm">Page {page + 1}</div>}
      {children}
    </div>
  );
}
export type TextBox = { str: string; x: number; y: number; w: number; h: number };
/** Where the text sits on the page as displayed, for snapping highlights and for search. */
export async function textBoxes(pdf: PDFDocumentProxy, page: number): Promise<TextBox[]> {
  const p = await pdf.getPage(page + 1), vp = p.getViewport({ scale: 1 }), t = await p.getTextContent();
  return (t.items as any[]).filter((i) => i.str?.trim()).map((i) => {
    const [a, b, c, d, e, f] = i.transform;
    const len = Math.hypot(a, b) || 1, hl = Math.hypot(c, d) || i.height || 10;
    const ux = [a / len, b / len], uy = [c / hl, d / hl];
    const P = (dx: number, dy: number) => vp.convertToViewportPoint(e + ux[0] * dx + uy[0] * dy, f + ux[1] * dx + uy[1] * dy);
    const pts = [P(0, -hl * 0.22), P(i.width, -hl * 0.22), P(0, hl * 0.85), P(i.width, hl * 0.85)];
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    return { str: i.str as string, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  });
}
let mctx: CanvasRenderingContext2D | null = null;
export const FAMILY: Record<string, string> = { sans: '"Liberation Sans", Arial, Helvetica, sans-serif', serif: '"Liberation Serif", "Times New Roman", Times, serif', mono: '"Liberation Mono", "Courier New", Courier, monospace' };
export function measure(text: string, size: number, font = 'sans', bold = false, italic = false) {
  mctx ??= document.createElement('canvas').getContext('2d')!;
  mctx.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : ''}100px ${FAMILY[font]}`;
  return { w: Math.max(4, ...text.split('\n').map((l) => (mctx!.measureText(l).width * size) / 100)), h: size * 1.2 * text.split('\n').length };
}
