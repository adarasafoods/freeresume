'use client';
import { byCat, ToolWorkspace } from '@/components/workspace';
export default function Page() {
  return <ToolWorkspace title="Archive Tools" text="Make, open and change ZIP, 7Z, TAR and TGZ archives." tools={byCat('archive')} />;
}
