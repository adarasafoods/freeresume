import type { NextConfig } from 'next';

/** Two builds of one app. Vercel gets the one that keeps every file in the browser; a server of your own gets the full one. */
const device = process.env.ORBIT_DEVICE === '1' || !!process.env.VERCEL;

const csp = [
  "default-src 'self'",
  // Next.js injects inline bootstrap scripts; 'wasm-unsafe-eval' is for PDF.js image decoders.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  `connect-src 'self'${device ? ' blob:' : ''}`,
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const config: NextConfig = {
  poweredByHeader: false,
  env: { NEXT_PUBLIC_DEVICE: device ? '1' : '', NEXT_PUBLIC_BUILD: (process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || String(Date.now())).slice(-12) },
  // Files named *.server.* need the database and *.device.* need the browser's: each build sees only its own.
  pageExtensions: [device ? 'device.tsx' : 'server.tsx', ...(device ? [] : ['server.ts']), 'tsx', 'ts'],
  distDir: device && !process.env.VERCEL ? '.next-device' : '.next',
  serverExternalPackages: ['better-sqlite3', 'sharp', 'yazl', 'nodemailer'],
  async headers() {
    return [
      {
        source: '/((?!api/).*)',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};
export default config;
