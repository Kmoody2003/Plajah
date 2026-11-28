// Runs the MPEG-2 conform / delivery jobs from services/fabula/mpeg2.ts on the best engine here:
//   desktop app → its local ffmpeg (input staged to a temp file; deliverables land in Downloads),
//   web / Android → the FFmpeg WebAssembly codec pack (reads the input in place; nothing uploaded).

import { crossoverHost } from '../crossover/host';
import { localMediaUrl, nativeStatus, runNativeFfmpeg } from '../crossover/nativeEngine';
import { loadProPack } from '../crossover/proPack';
import { toBase64 } from '../crossover/save';
import { buildConformArgs, buildMpeg2Args, buildMpeg2EsArgs, buildMpeg2MuxArgs, captionCarriage, deliverName, parseVideoStreamLine, type DeliverOptions, type Mpeg2PresetId } from './mpeg2';

export interface JobProgress { progress: number; line?: string }
type OnProgress = (p: JobProgress) => void;

const invoke = <T = any>(cmd: string, args: Record<string, unknown> = {}): Promise<T> => (window as any).__plajahMediaEngine.invoke(cmd, args);
const CHUNK = 3 * 1024 * 1024; // divisible by 3: each chunk's base64 stands alone

export async function mpeg2Engine(): Promise<'native' | 'wasm'> {
  if (crossoverHost() === 'desktop') {
    const s = await nativeStatus().catch(() => null);
    if (s?.available) return 'native';
  }
  return 'wasm';
}

async function stageNative(file: Blob, name: string, onProgress: OnProgress): Promise<string> {
  const { path } = await invoke<{ path: string }>('crossover_temp_path', { name });
  for (let at = 0; at < file.size; at += CHUNK) {
    const bytes = new Uint8Array(await file.slice(at, at + CHUNK).arrayBuffer());
    const r = await invoke<any>('crossover_append_base64', { path, data: toBase64(bytes) });
    if (!r?.success) throw new Error(r?.error || 'Could not stage the file for ffmpeg.');
    onProgress({ progress: 0, line: `Reading ${Math.round(((at + bytes.length) / file.size) * 100)}%` });
  }
  return path;
}

async function runWasm(input: Blob, inName: string, outName: string, makeArgs: (i: string, o: string) => string[], onProgress: OnProgress, signal?: AbortSignal) {
  onProgress({ progress: 0, line: 'Loading the codec pack' });
  const ff = await loadProPack((f) => onProgress({ progress: 0, line: `Getting the codec pack ${Math.round(f * 100)}%` }));
  const dir = '/m2in' + Math.random().toString(36).slice(2, 7);
  const file = input instanceof File ? new File([input], inName) : new File([input], inName);
  const out = '/' + outName;
  const log: string[] = [];
  const onLog = ({ message }: { message: string }) => { log.push(message); if (log.length > 600) log.splice(0, 100); };
  const onProg = ({ progress }: { progress: number }) => onProgress({ progress: Math.max(0, Math.min(0.999, progress)) });
  const onAbort = () => ff.terminate();
  await ff.createDir(dir);
  await ff.mount('WORKERFS' as any, { files: [file] }, dir);
  ff.on('log', onLog); ff.on('progress', onProg);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const code = await ff.exec(makeArgs(`${dir}/${inName}`, out));
    if (signal?.aborted) throw new DOMException('Canceled', 'AbortError');
    if (code !== 0) throw new Error(log.filter((l) => /error|invalid|unknown|not found|unsupported|could not|incompatible/i.test(l)).pop() || 'ffmpeg failed on this file.');
    const data = await ff.readFile(out) as Uint8Array;
    return { blob: new Blob([data as BlobPart]), log };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    ff.off('log', onLog); ff.off('progress', onProg);
    await ff.deleteFile(out).catch(() => {});
    await ff.unmount(dir).catch(() => {});
    await ff.deleteDir(dir).catch(() => {});
  }
}

export interface ConformResult { blob: Blob; engine: 'native' | 'wasm'; source: ReturnType<typeof parseVideoStreamLine> }

/** MPEG-2 original → H.264 working copy (Blob). */
export async function conformMpeg2(file: File, onProgress: OnProgress, signal?: AbortSignal, durationSec?: number): Promise<ConformResult> {
  const engine = await mpeg2Engine();
  const inName = 'source.' + ((file.name.split('.').pop() || 'mpg').toLowerCase());
  if (engine === 'native') {
    const status = await nativeStatus();
    const inPath = await stageNative(file, inName, onProgress);
    const { path: outPath } = await invoke<{ path: string }>('crossover_temp_path', { name: file.name.replace(/\.[^.]+$/, '') + '.conform.mp4' });
    const enc = status.encoders.includes('h264_nvenc') ? 'h264_nvenc' : status.encoders.includes('h264_qsv') ? 'h264_qsv' : status.encoders.includes('h264_amf') ? 'h264_amf' : undefined;
    await runNativeFfmpeg(() => buildConformArgs(inPath, outPath, { encoder: enc }), outPath, durationSec, false,
      (p) => onProgress({ progress: p.progress, line: p.speed ? `Conforming · ${p.speed}` : 'Conforming' }), signal);
    const blob = await (await fetch(localMediaUrl(outPath, Date.now()))).blob();
    return { blob, engine, source: {} };
  }
  const { blob, log } = await runWasm(file, inName, 'conform.mp4', (i, o) => buildConformArgs(i, o, { preset: 'veryfast' }), (p) => onProgress({ progress: p.progress, line: p.line || 'Conforming' }), signal);
  return { blob, engine, source: parseVideoStreamLine(log) };
}

export interface DeliverResult { engine: 'native' | 'wasm'; name: string; blob?: Blob; outputPath?: string; sizeBytes: number }

/** Any master → deliverable with ffmpeg arguments built by `makeArgs(encoders, input, output)`.
 *  Desktop writes straight into Downloads (no size limit); the web returns a Blob. */
export async function deliverWithArgs(master: Blob, name: string, makeArgs: (encoders: string[], input: string, output: string) => string[], onProgress: OnProgress, signal?: AbortSignal, durationSec?: number, label = 'Encoding'): Promise<DeliverResult> {
  const engine = await mpeg2Engine();
  if (engine === 'native') {
    const status = await nativeStatus();
    const inPath = await stageNative(master, 'master.mp4', onProgress);
    const dir = status.downloads || inPath.replace(/[\\/][^\\/]+$/, '');
    const sep = dir.includes('\\') ? '\\' : '/';
    const { path: outPath } = await invoke<{ path: string }>('crossover_unique_path', { path: `${dir}${sep}${name}` });
    const r = await runNativeFfmpeg((enc) => makeArgs(enc, inPath, outPath), outPath, durationSec, false,
      (p) => onProgress({ progress: p.progress, line: p.speed ? `${label} · ${p.speed}` : label }), signal);
    return { engine, name, outputPath: r.outputPath, sizeBytes: r.sizeBytes };
  }
  const { blob } = await runWasm(master, 'master.mp4', name.replace(/[^\w.-]+/g, '_'), (i, o) => makeArgs([], i, o), (p) => onProgress({ progress: p.progress, line: p.line || label }), signal);
  return { engine, name, blob, sizeBytes: blob.size };
}

/** Rendered H.264 master → MPEG-2 deliverable. */
export function deliverMpeg2(master: Blob, base: string, presetId: Mpeg2PresetId, opts: DeliverOptions, onProgress: OnProgress, signal?: AbortSignal, durationSec?: number): Promise<DeliverResult> {
  return deliverWithArgs(master, deliverName(base, presetId), (_e, i, o) => buildMpeg2Args(i, o, presetId, opts), onProgress, signal, durationSec, 'Encoding MPEG-2');
}

// ── captioned MPEG-2 deliverables (A/53 or DVD line 21 in the picture user data) ──

export interface CaptionedDeliverResult extends DeliverResult { report: import('../crossover/captions').ReadbackReport }

/** Rendered master → MPEG-2 deliverable with closed captions INSIDE the video stream.
 *  encode ES (ffmpeg) → write caption user data (JS, streamed) → mux with the spec's audio + wrapper. */
export async function deliverMpeg2Captioned(
  master: Blob, base: string, presetId: Mpeg2PresetId, opts: DeliverOptions,
  cc: { cues: import('../crossover/captions').CaptionCue[]; channel?: 1 | 2; maxRows?: number },
  onProgress: OnProgress, signal?: AbortSignal, durationSec?: number,
): Promise<CaptionedDeliverResult> {
  const carriage = captionCarriage(presetId);
  if (!carriage) throw new Error('PAL DVD has no closed-caption standard. Use burn-in or a subtitle file instead.');
  const run = await import('../crossover/captions/mpeg2EmbedRun');
  const spec = { cues: cc.cues, carriage, opts: { channel: cc.channel, maxRows: cc.maxRows, durationSec } };
  const name = deliverName(base, presetId).replace(/(\.[^.]+)$/, '.cc$1');
  const span = (from: number, to: number, label: string): OnProgress => (p) => onProgress({ progress: from + (p.progress || 0) * (to - from), line: p.line && !/^Reading \d/.test(p.line) ? p.line : label });
  const engine = await mpeg2Engine();

  if (engine === 'native') {
    const status = await nativeStatus();
    const inPath = await stageNative(master, 'master.mp4', span(0, 0.05, 'Staging'));
    const { path: esPath } = await invoke<{ path: string }>('crossover_temp_path', { name: 'program.m2v' });
    await runNativeFfmpeg(() => buildMpeg2EsArgs(inPath, esPath, presetId, opts), esPath, durationSec, false,
      (p) => onProgress({ progress: 0.05 + p.progress * 0.75, line: p.speed ? `Encoding MPEG-2 · ${p.speed}` : 'Encoding MPEG-2' }), signal);
    const { path: ccPath } = await invoke<{ path: string }>('crossover_temp_path', { name: 'program.cc.m2v' });
    const inj = await run.injectNativeFile(esPath, ccPath, spec, (p) => onProgress({ progress: 0.8 + p.progress * 0.1, line: 'Writing captions into the pictures' }), signal);
    const dir = status.downloads || inPath.replace(/[\\/][^\\/]+$/, '');
    const sep = dir.includes('\\') ? '\\' : '/';
    const { path: outPath } = await invoke<{ path: string }>('crossover_unique_path', { path: `${dir}${sep}${name}` });
    const r = await runNativeFfmpeg(() => buildMpeg2MuxArgs(ccPath, inPath, outPath, presetId, opts, inj.rate), outPath, durationSec, false,
      (p) => onProgress({ progress: 0.9 + p.progress * 0.1, line: 'Muxing' }), signal);
    return { engine, name, outputPath: r.outputPath, sizeBytes: r.sizeBytes, report: inj.report };
  }

  onProgress({ progress: 0, line: 'Loading the codec pack' });
  const ff = await loadProPack((f) => onProgress({ progress: 0, line: `Getting the codec pack ${Math.round(f * 100)}%` }));
  const dir = '/m2cc' + Math.random().toString(36).slice(2, 7);
  const input = `${dir}/master.mp4`;
  const log: string[] = [];
  let range: [number, number, string] = [0, 0.75, 'Encoding MPEG-2'];
  const onLog = ({ message }: { message: string }) => { log.push(message); if (log.length > 600) log.splice(0, 100); };
  const onProg = ({ progress }: { progress: number }) => onProgress({ progress: range[0] + Math.max(0, Math.min(1, progress)) * (range[1] - range[0]), line: range[2] });
  const onAbort = () => ff.terminate();
  const out = '/' + name.replace(/[^\w.-]+/g, '_');
  await ff.createDir(dir);
  await ff.mount('WORKERFS' as any, { files: [new File([master], 'master.mp4')] }, dir);
  ff.on('log', onLog); ff.on('progress', onProg);
  signal?.addEventListener('abort', onAbort, { once: true });
  const fail = (what: string) => new Error(log.filter((l) => /error|invalid|unknown|unsupported|could not|incompatible/i.test(l)).pop() || what);
  try {
    if (await ff.exec(buildMpeg2EsArgs(input, '/program.m2v', presetId, opts)) !== 0) throw fail('ffmpeg could not encode the MPEG-2 video.');
    if (signal?.aborted) throw new DOMException('Canceled', 'AbortError');
    onProgress({ progress: 0.8, line: 'Writing captions into the pictures' });
    const es = await ff.readFile('/program.m2v') as Uint8Array;
    await ff.deleteFile('/program.m2v').catch(() => {});
    const inj = run.injectBytes(es, spec);
    await ff.writeFile('/program.cc.m2v', inj.bytes);
    range = [0.85, 1, 'Muxing'];
    if (await ff.exec(buildMpeg2MuxArgs('/program.cc.m2v', input, out, presetId, opts, inj.rate)) !== 0) throw fail('ffmpeg could not mux the captioned video.');
    if (signal?.aborted) throw new DOMException('Canceled', 'AbortError');
    const data = await ff.readFile(out) as Uint8Array;
    const blob = new Blob([data as BlobPart]);
    onProgress({ progress: 1 });
    return { engine, name, blob, sizeBytes: blob.size, report: inj.report };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    ff.off('log', onLog); ff.off('progress', onProg);
    await ff.deleteFile('/program.cc.m2v').catch(() => {});
    await ff.deleteFile(out).catch(() => {});
    await ff.unmount(dir).catch(() => {});
    await ff.deleteDir(dir).catch(() => {});
  }
}
