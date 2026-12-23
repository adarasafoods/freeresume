'use client';
import { byCat, ToolWorkspace } from '@/components/workspace';
export default function Page() {
  return <ToolWorkspace title="Document Converter" text="Between Word, Excel, PowerPoint, OpenDocument, HTML, Markdown and PDF." tools={byCat('document')} />;
}
