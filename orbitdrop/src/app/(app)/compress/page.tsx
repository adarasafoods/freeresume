'use client';
import { ToolWorkspace } from '@/components/workspace';
import { visibleTools } from '@/shared/tools';
export default function Page() {
  return <ToolWorkspace title="Compress" text="Make PDFs, pictures, video, audio and folders smaller." tools={visibleTools.filter((t) => t.compress)} />;
}
