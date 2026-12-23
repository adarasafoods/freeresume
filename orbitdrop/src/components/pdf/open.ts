'use client';
import { useState } from 'react';
import { runTool, type FileT } from '@/lib/api';
import { oops } from '@/lib/state';

/** Opens a PDF, or converts a picture or document to PDF first. */
export function useOpenPdf(go: (id: string) => void): [(f: FileT) => void, string] {
  const [busy, set] = useState('');
  return [async (f) => {
    if (f.ext === 'pdf') return go(f.id);
    set(`Converting ${f.name}…`);
    try {
      const j = f.kind === 'image' ? await runTool('image.topdf', [f.id], { size: 'a4', name: f.name.replace(/\.[^.]+$/, '') }) : await runTool('doc.convert', [f.id], { format: 'pdf' });
      go(j.outputs[0].id);
    } catch (e) { oops(e); }
    set('');
  }, busy];
}
