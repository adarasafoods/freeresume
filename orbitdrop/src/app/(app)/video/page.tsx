'use client';
import { byCat, ToolWorkspace } from '@/components/workspace';
export default function Page() {
  return <ToolWorkspace title="Video Converter" text="Change format, trim, crop, compress, or pull out sound and stills." tools={byCat('video')} />;
}
