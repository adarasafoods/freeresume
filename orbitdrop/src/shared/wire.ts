/**
 * How the app on a device talks to the converter. One WebSocket carries one job: a text message announces
 * the sizes of the parts that follow, then every part is sent in binary slices. Part 0 is JSON, the rest are files.
 * The converter answers with progress messages and then, in the same way, with its results.
 */
export type Asked = { code: string; bytes: number[] };
export type AskMeta = {
  tool: string;
  options: Record<string, unknown>;
  inputs: { id: string; name: string; ext: string; mime: string }[];
  /** Files named by options, for example a watermark picture. They follow the inputs. */
  extra: { key: string; id: string; name: string; ext: string; mime: string }[];
  cert?: { p12: string; pass: string; subject: string; self_signed: number };
};
export type Told = { status?: string; progress?: number; message?: string; error?: string; denied?: boolean; bytes?: number[] };
export type TellMeta = { files: { name: string }[]; preview?: { mime: string }; result?: unknown; message?: string };
export type Caps = { engines: Record<string, boolean>; langs: string[]; isolated: boolean; tsa: boolean; maxJobMb: number };

export const SLICE = 512 * 1024;
/** Certificate work is not a tool the user sees, so it has its own names. */
export const CERT_MAKE = 'cert.make', CERT_READ = 'cert.read';
