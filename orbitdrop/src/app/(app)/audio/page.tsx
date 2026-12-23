'use client';
import { byCat, ToolWorkspace } from '@/components/workspace';
export default function Page() {
  return <ToolWorkspace title="Audio Converter" text="Change format, cut, join and compress recordings." tools={byCat('audio')} />;
}
