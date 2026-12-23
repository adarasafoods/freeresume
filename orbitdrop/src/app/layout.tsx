import '@fontsource-variable/onest';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/providers';

export const metadata: Metadata = {
  title: { default: 'OrbitDrop', template: '%s · OrbitDrop' },
  description: 'Private file transfer, conversion, PDF editing and signing.',
  robots: { index: false, follow: false },
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/apple-icon.png' },
  appleWebApp: { capable: true, title: 'OrbitDrop', statusBarStyle: 'default' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: [{ media: '(prefers-color-scheme: dark)', color: '#14161b' }, { color: '#f1f2f6' }] };

// Runs before the first paint, so the chosen theme never flashes.
const theme = `try{var t=localStorage.getItem('orbit-theme')||'system';document.documentElement.classList.toggle('dark',t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))}catch(e){}`;
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: theme }} /></head>
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
