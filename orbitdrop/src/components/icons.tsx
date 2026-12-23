import {
  Archive, AudioLines, BadgeCheck, ChartPie, Clapperboard, Combine, CopyCheck, Eraser, Eye, FileArchive, FileAudio, FileDown, File as FileIcon, FileImage, FilePen, FileText, FileType, FileVideo, Film, Fingerprint, GalleryThumbnails, GitCompare, Hash, Image, ImageDown, Images, Info, ListMusic, ListTree, Lock, LockOpen, MapPinOff, Music, PackageMinus, PackageOpen, PackagePlus, PencilLine, QrCode, Scaling, ScanText, Scissors, ShieldCheck, Stamp, TextSelect, Volume1, type LucideIcon,
} from 'lucide-react';

export const ICONS: Record<string, LucideIcon> = { Archive, AudioLines, BadgeCheck, ChartPie, Clapperboard, Combine, CopyCheck, Eraser, Eye, FileDown, FileImage, FilePen, FileText, FileVideo, Film, Fingerprint, GalleryThumbnails, GitCompare, Hash, Image, ImageDown, Images, Info, ListMusic, ListTree, Lock, LockOpen, MapPinOff, Music, PackageMinus, PackageOpen, PackagePlus, PencilLine, QrCode, Scaling, ScanText, Scissors, ShieldCheck, Stamp, TextSelect, Volume1 };
const KIND: Record<string, LucideIcon> = { image: FileImage, video: FileVideo, audio: FileAudio, pdf: FileType, document: FileText, text: FileText, archive: FileArchive };
export const ToolIcon = ({ name, className }: { name: string; className?: string }) => {
  const I = ICONS[name] ?? FileIcon;
  return <I className={className} aria-hidden />;
};
export const KindIcon = ({ kind, className }: { kind: string; className?: string }) => {
  const I = KIND[kind] ?? FileIcon;
  return <I className={className} aria-hidden />;
};
