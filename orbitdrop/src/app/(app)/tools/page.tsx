'use client';
import { byCat, ToolWorkspace } from '@/components/workspace';
export default function Page() {
  return <ToolWorkspace title="OCR and more" text="Read text from scans, make codes, compare, rename and inspect files." tools={byCat('ocr', 'utility')} />;
}
