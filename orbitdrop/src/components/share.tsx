'use client';
import { Copy, QrCode, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { oops, toast } from '@/lib/state';
import { Button, Dialog } from './ui';

export const copy = (text: string, what = 'Link') => navigator.clipboard ? navigator.clipboard.writeText(text).then(() => toast(`${what} copied`, 'good')).catch(oops) : Promise.resolve(void prompt('Copy this link', text));
export function Qr({ text }: { text: string }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => { void import('bwip-js/browser').then((b) => b.default.toCanvas(c.current!, { bcid: 'qrcode', text, scale: 6, padding: 4, backgroundcolor: 'FFFFFF' })).catch(oops); }, [text]);
  return <canvas ref={c} role="img" aria-label="QR code for the link" className="mx-auto w-56 rounded-xl" />;
}
export function LinkButtons({ url, title, size }: { url: string; title: string; size?: 'sm' }) {
  const [qr, setQr] = useState(false), [can, setCan] = useState(false);
  useEffect(() => setCan(!!navigator.share), []);
  return (
    <>
      <Button size={size} icon={Copy} onClick={() => copy(url)}>Copy link</Button>
      <Button size={size} icon={QrCode} aria-label="Show QR code" onClick={() => setQr(true)} />
      {can && <Button size={size} icon={Share2} aria-label="Share link" onClick={() => navigator.share({ title, url }).catch((e) => e.name !== 'AbortError' && oops(e))} />}
      <Dialog open={qr} onClose={() => setQr(false)} title={title}><Qr text={url} /><p className="mt-4 text-center text-sm break-all text-soft">{url}</p></Dialog>
    </>
  );
}
