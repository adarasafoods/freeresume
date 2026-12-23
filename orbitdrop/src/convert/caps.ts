/** Looks for the engines once, while the image is built, so a cold start does not have to. */
import fs from 'node:fs';
import { probe } from '../worker/exec';

const c = probe();
const missing = Object.entries(c.engines).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) throw new Error(`The image lacks ${missing.join(', ')}.`);
fs.writeFileSync('caps.json', JSON.stringify(c));
