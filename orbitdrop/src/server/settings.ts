import { z } from 'zod';
import { get, run } from './db';

export const Settings = z.object({
  theme: z.enum(['system', 'dark', 'light']).default('system'),
  locale: z.enum(['en-AU', 'en-GB', 'en-US', 'en-CA', 'en-NZ', 'en-IN']).default('en-AU'),
  imageFormat: z.string().max(8).default('jpg'),
  imageQuality: z.enum(['original', 'high', 'medium', 'low']).default('high'),
  pdfCompression: z.enum(['low', 'medium', 'high', 'lossless']).default('medium'),
  ocrLang: z.string().regex(/^[a-zA-Z_+]{3,60}$/).default('eng'),
  download: z.enum(['browser', 'ask']).default('browser'),
  autoDownload: z.boolean().default(false),
  autoDeleteDays: z.number().int().min(0).max(365).default(0),
  trashDays: z.number().int().min(1).max(365).default(30),
  privacy: z.boolean().default(false),
  notifyBrowser: z.boolean().default(false),
  notifyToasts: z.boolean().default(true),
  maxFileMb: z.number().int().min(1).max(1_000_000).default(5120),
  parallelUploads: z.number().int().min(1).max(6).default(3),
  favTools: z.array(z.string().max(40)).max(60).default([]),
});
export type Settings = z.infer<typeof Settings>;

export function settings(): Settings {
  const r = get<{ settings: string }>('SELECT settings FROM owner WHERE id=1');
  const p = Settings.safeParse(r ? JSON.parse(r.settings) : {});
  return p.success ? p.data : Settings.parse({});
}
export function updateSettings(patch: unknown) {
  const next = Settings.parse({ ...settings(), ...z.record(z.string(), z.unknown()).parse(patch) });
  run('UPDATE owner SET settings=? WHERE id=1', JSON.stringify(next));
  return next;
}
