'use client';
import { byCat, ToolWorkspace } from '@/components/workspace';
export default function Page() {
  return <ToolWorkspace title="Image Converter" text="HEIC, JPG, PNG, WEBP, AVIF and more. Convert, resize, crop and adjust." tools={byCat('image')} />;
}
