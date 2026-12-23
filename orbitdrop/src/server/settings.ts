import { z } from 'zod';
import { Settings } from '../shared/settings';
import { get, run } from './db';

export { Settings };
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
