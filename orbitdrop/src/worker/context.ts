import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { config } from '../server/config';
import type { Options } from '../shared/tools';
import { exec, Fail, type RunOpts } from './exec';

export type Input = { id: string; path: string; name: string; stem: string; ext: string; size: number; mime: string };
export type Output = { path: string; name: string };
export type Result = { files?: Output[]; result?: unknown; message?: string };
/** What an engine needs from whoever runs it: the self-hosted worker keeps these in its database, the converter gets them with the job. */
export type Host = {
  cert: (id: string) => { p12: string; pass: string; subject: string; self_signed: number } | undefined;
  preview: (fileId: string, kind: 'thumb' | 'view', mime: string, data: Readable) => Promise<void>;
};
export type Status = 'analysing' | 'processing' | 'converting' | 'finalising';

export class Ctx {
  private n = 0;
  constructor(
    readonly dir: string,
    readonly inputs: Input[],
    readonly opts: Options,
    /** Extra files referenced by "file" options, by option key. */
    readonly files: Record<string, Input>,
    readonly signal: AbortSignal,
    private report: (s: Status | null, p: number | null, m?: string) => void,
    readonly host: Host,
  ) {}
  get in() {
    return this.inputs[0];
  }
  status(s: Status, m?: string) {
    this.report(s, null, m ?? '');
  }
  progress(p: number, m?: string) {
    this.report(null, Math.max(0, Math.min(99, p)), m);
  }
  tmp(ext: string) {
    return path.join(this.dir, `t${this.n++}.${ext}`);
  }
  mkdir() {
    const d = path.join(this.dir, `d${this.n++}`);
    fs.mkdirSync(d);
    return d;
  }
  exec(cmd: string, args: string[], o: Partial<RunOpts> = {}) {
    return exec(cmd, args, { cwd: this.dir, signal: this.signal, ...o });
  }
  /** Runs one command of a Python engine and maps its progress into [from, to]. */
  async py<T = any>(script: string, cmd: string, args: Options, o: { from?: number; to?: number; net?: boolean } = {}): Promise<T> {
    let result: T | undefined, problem = '';
    const { from = 0, to = 95 } = o;
    try {
      await this.exec(config.python, ['-W', 'ignore', path.join(config.root, 'engine', script), cmd], {
        input: JSON.stringify(args),
        net: o.net,
        onLine: (l) => {
          if (l.startsWith('P ')) {
            const [p, m] = JSON.parse(l.slice(2));
            this.progress(from + ((to - from) * p) / 100, m || undefined);
          } else if (l.startsWith('R ')) result = JSON.parse(l.slice(2));
          else if (l.startsWith('E ')) problem = JSON.parse(l.slice(2));
        },
      });
    } catch (e) {
      if (problem) throw new Fail(problem);
      throw e;
    }
    return result as T;
  }
}
export type EngineFn = (c: Ctx) => Promise<Result>;
