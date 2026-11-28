// Runs "closed captions inside MPEG-2 video" on the best engine here.
//
//   desktop app → its local ffmpeg does the encode / extract / mux; the caption user data is written
//                 by streaming the elementary stream from disk through Mpeg2CcInserter in JS and back
//                 to disk (so a 20 GB XDCAM programme never sits in memory).
//   web/Android → the FFmpeg WebAssembly pack does the same steps in its in-memory filesystem.
//
// Every run reads its own output back (Mpeg2CcReader → 608/708 decoders) and returns a frame-by-frame
// report, so a file is only called captioned when the captions provably came back out of it.

import { localMediaUrl, nativeProbe, nativeStatus, runNativeFfmpeg } from '../nativeEngine';
import { crossoverHost } from '../host';
import { loadProPack } from '../proPack';
import { toBase64 } from '../save';
import { Mpeg2CcInserter, Mpeg2CcReader, ccSourceFor, type CcCarriage, type InserterStats } from './mpeg2cc';
import { verifyEmbeddedEs, type ReadbackReport } from './index';
import type { MccOptions } from './mcc';
import type { CaptionCue } from './model';
import type { ConvertProgress } from '../types';

export interface CcSpec {
  cues: CaptionCue[];
  /** 'auto' = DVD line 21 for SD NTSC DVD files, A/53 otherwise. */
  carriage: CcCarriage | 'auto';
  /** channel (CC1/CC2), maxRows, durationSec… */
  opts?: Omit<MccOptions, 'rateId'>;
}

export interface InjectResult { report: ReadbackReport; stats: InserterStats; rate: string }

type OnProgress = (p: ConvertProgress) => void;
const invoke = <T = any>(cmd: string, args: Record<string, unknown> = {}): Promise<T> => (window as any).__plajahMediaEngine.invoke(cmd, args);
const CHUNK = 3 * 1024 * 1024; // multiple of 3: each chunk's base64 decodes on its own

const rateStr = (s: InserterStats) => (s.rate ? `${s.rate.num}/${s.rate.den}` : '30000/1001');

export async function mpeg2CcEngine(): Promise<'native' | 'wasm'> {
  if (crossoverHost() === 'desktop') {
    const s = await nativeStatus().catch(() => null);
    if (s?.available) return 'native';
  }
  return 'wasm';
}

function concat(parts: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function finish(ins: Mpeg2CcInserter, reader: Mpeg2CcReader, src: ReturnType<typeof ccSourceFor>, spec: CcSpec): InjectResult {
  if (!ins.stats.rate) throw new Error('This is not an MPEG-2 video stream (no sequence header found).');
  const cc = src.result;
  const read = reader.end(spec.opts?.channel === 2 ? 2 : 1);
  const report = verifyEmbeddedEs(read, cc?.encodedCues ?? [], { late: cc?.late, unsupported: cc?.unsupported });
  return { report, stats: ins.stats, rate: rateStr(ins.stats) };
}

/** In memory: ES bytes in, captioned ES bytes out (in-browser pack, tests). */
export function injectBytes(es: Uint8Array, spec: CcSpec & { carriage: CcCarriage }): InjectResult & { bytes: Uint8Array } {
  const src = ccSourceFor(spec.cues, spec.opts);
  const ins = new Mpeg2CcInserter(spec.carriage, src.ccFor);
  const bytes = concat([...ins.push(es), ...ins.end()]);
  const reader = new Mpeg2CcReader();
  reader.push(bytes);
  return { ...finish(ins, reader, src, spec), bytes };
}

/** On disk (desktop): stream esPath → inserter → outPath, reading the result back as it goes. */
export async function injectNativeFile(esPath: string, outPath: string, spec: CcSpec & { carriage: CcCarriage }, onProgress: OnProgress, signal?: AbortSignal): Promise<InjectResult> {
  const src = ccSourceFor(spec.cues, spec.opts);
  const ins = new Mpeg2CcInserter(spec.carriage, src.ccFor);
  const reader = new Mpeg2CcReader();
  const res = await fetch(localMediaUrl(esPath, Date.now()), { signal });
  if (!res.ok || !res.body) throw new Error('Could not read the encoded video back from disk.');
  const total = Number(res.headers.get('content-length')) || 0;
  const rd = res.body.getReader();
  let pending: Uint8Array[] = [];
  let pendingLen = 0;
  let read = 0;
  const write = async (force: boolean) => {
    while (pendingLen >= CHUNK || (force && pendingLen)) {
      const all = concat(pending);
      const take = force && all.length < CHUNK ? all.length : CHUNK;
      const head = all.subarray(0, take);
      pending = take < all.length ? [all.subarray(take)] : [];
      pendingLen = all.length - take;
      reader.push(head);
      const r = await invoke<any>('crossover_append_base64', { path: outPath, data: toBase64(head) });
      if (!r?.success) throw new Error(r?.error || 'Could not write the captioned video.');
    }
  };
  for (;;) {
    if (signal?.aborted) throw new DOMException('Canceled', 'AbortError');
    const { done, value } = await rd.read();
    if (done) break;
    read += value.length;
    for (const part of ins.push(value)) { pending.push(part); pendingLen += part.length; }
    await write(false);
    onProgress({ progress: total ? Math.min(0.999, read / total) : 0, speed: undefined });
  }
  for (const part of ins.end()) { pending.push(part); pendingLen += part.length; }
  await write(true);
  return finish(ins, reader, src, spec);
}

// ── embed into an existing file (Crossover, Fabula's Embed dialog) ──────────

/** Output wrapper for a source: MPEG family keeps its wrapper; anything else becomes a TS. */
export function embedWrapperFor(name: string): { ext: string; format: string; extra: string[] } {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'mxf') return { ext, format: 'mxf', extra: [] };
  if (ext === 'vob') return { ext, format: 'dvd', extra: ['-muxrate', '10080000', '-packetsize', '2048'] };
  if (ext === 'mpg' || ext === 'mpeg' || ext === 'm2p') return { ext, format: 'vob', extra: [] };
  if (ext === 'm2ts' || ext === 'mts') return { ext, format: 'mpegts', extra: ['-mpegts_m2ts_mode', '1'] };
  if (ext === 'm2t' || ext === 'ts' || ext === 'trp' || ext === 'tp') return { ext, format: 'mpegts', extra: [] };
  return { ext: 'ts', format: 'mpegts', extra: [] };
}

/** Pull the video out untouched (MPEG-2 sources). ffmpeg refuses this for any other codec. */
export const buildEsExtractArgs = (input: string, es: string) => ['-y', '-i', input, '-map', '0:v:0', '-c:v', 'copy', '-f', 'mpeg2video', es];

/** Non-MPEG-2 source: encode the video to broadcast-quality MPEG-2 at its own size (4:2:0, 25–35 Mb/s). */
export const buildEsEncodeArgs = (input: string, es: string, interlaced = false) => [
  '-y', '-i', input, '-map', '0:v:0',
  // MPEG-2 only allows 8 frame rates; ffmpeg snaps odd ones to the nearest legal rate.
  '-c:v', 'mpeg2video', '-pix_fmt', 'yuv420p', '-b:v', '25M', '-maxrate', '35M', '-bufsize', '9781248',
  '-g', '15', '-bf', '2', '-intra_vlc', '1', '-non_linear_quant', '1', '-qmin', '1', '-qmax', '28',
  ...(interlaced ? ['-flags', '+ilme+ildct', '-vf', 'setfield=tff'] : []),
  '-an', '-f', 'mpeg2video', es,
];

/** Captioned ES + the source's audio (copied when the wrapper can hold it) → final file.
 *  ffmpeg rebases each input to its own start, so a source whose video began after its audio
 *  (common in broadcast TS) needs the video pushed back by that gap to stay in sync. */
export function buildEmbedMuxArgs(es: string, source: string, output: string, rate: string, wrapper: ReturnType<typeof embedWrapperFor>, audioCopy: boolean, offsetSec = 0): string[] {
  const audio = audioCopy ? ['-c:a', 'copy'] : wrapper.format === 'mxf' ? ['-c:a', 'pcm_s24le', '-ar', '48000'] : ['-c:a', 'ac3', '-b:a', '384k', '-ar', '48000'];
  return ['-y', ...(offsetSec ? ['-itsoffset', offsetSec.toFixed(4)] : []), '-fflags', '+genpts', '-f', 'mpegvideo', '-framerate', rate, '-i', es,
    '-i', source, '-map', '0:v', '-map', '1:a?', '-c:v', 'copy', ...audio, '-f', wrapper.format, ...wrapper.extra, output];
}

/** Audio a wrapper can take as-is. */
const fitsWrapper = (codec: string | undefined, format: string) => {
  if (!codec) return true;
  if (format === 'mxf') return /^pcm_/.test(codec);
  if (format === 'dvd' || format === 'vob') return /^(ac3|mp2|mp3|pcm_dvd|dts)$/.test(codec);
  return /^(ac3|eac3|mp2|mp3|aac|dts|truehd|opus)$/.test(codec);   // mpegts
};

const pickCarriage = (spec: CcSpec, name: string, height?: number, fps?: number): CcCarriage =>
  spec.carriage !== 'auto' ? spec.carriage
    : (/\.vob$/i.test(name) || (height === 480 && fps && Math.abs(fps - 29.97) < 0.05 && /\.(mpg|mpeg)$/i.test(name))) ? 'dvd' : 'a53';

export const captionedName = (name: string, ext: string) => `${name.replace(/\.[^.]+$/, '')}.cc.${ext}`;

export interface EmbedMpeg2Result { report: ReadbackReport; outputPath?: string; blob?: Blob; name: string; sizeBytes: number; reencoded: boolean; carriage: CcCarriage }

export async function embedMpeg2Native(job: { videoPath: string; spec: CcSpec; durationSec?: number; onProgress: OnProgress; signal?: AbortSignal }): Promise<EmbedMpeg2Result> {
  const { videoPath, spec, onProgress, signal } = job;
  const name = videoPath.replace(/^.*[\\/]/, '');
  const probe = await nativeProbe({ id: 'cc', name, kind: 'video', sizeBytes: 0, path: videoPath } as any).catch(() => null);
  const isMpeg2 = probe?.videoCodec === 'mpeg2video';
  const wrapper = embedWrapperFor(isMpeg2 ? name : 'x.ts');
  const carriage = pickCarriage(spec, name, probe?.height, probe?.fps);
  const phase = (from: number, to: number, label: string) => (p: ConvertProgress) => onProgress({ ...p, progress: from + (p.progress || 0) * (to - from), line: label });

  const { path: esPath } = await invoke<{ path: string }>('crossover_temp_path', { name: 'video.m2v' });
  const interlaced = !!probe?.streams?.find((s) => s.type === 'video')?.fieldOrder && !/progressive|unknown/.test(String(probe?.streams?.find((s) => s.type === 'video')?.fieldOrder));
  await runNativeFfmpeg(() => (isMpeg2 ? buildEsExtractArgs(videoPath, esPath) : buildEsEncodeArgs(videoPath, esPath, interlaced)),
    esPath, job.durationSec, false, phase(0, isMpeg2 ? 0.2 : 0.6, isMpeg2 ? 'Reading the video stream' : 'Encoding MPEG-2'), signal);

  const { path: ccPath } = await invoke<{ path: string }>('crossover_temp_path', { name: 'video.cc.m2v' });
  const inj = await injectNativeFile(esPath, ccPath, { ...spec, carriage, opts: { ...spec.opts, durationSec: spec.opts?.durationSec ?? job.durationSec } }, phase(isMpeg2 ? 0.2 : 0.6, isMpeg2 ? 0.6 : 0.8, 'Writing captions into the pictures'), signal);

  const dir = videoPath.slice(0, Math.max(videoPath.lastIndexOf('\\'), videoPath.lastIndexOf('/')) + 1);
  const { path: outPath } = await invoke<{ path: string }>('crossover_unique_path', { path: dir + captionedName(name, wrapper.ext) });
  const vStart = probe?.streams?.find((s) => s.type === 'video')?.startSec;
  const aStart = probe?.streams?.find((s) => s.type === 'audio')?.startSec;
  const offset = isMpeg2 && vStart != null && aStart != null ? Math.max(0, vStart - aStart) : 0;
  const r = await runNativeFfmpeg(() => buildEmbedMuxArgs(ccPath, videoPath, outPath, inj.rate, wrapper, fitsWrapper(probe?.audioCodec, wrapper.format), offset > 0.0005 ? offset : 0),
    outPath, job.durationSec, false, phase(isMpeg2 ? 0.6 : 0.8, 1, 'Muxing'), signal);
  return { report: inj.report, outputPath: r.outputPath, name: r.outputPath.replace(/^.*[\\/]/, ''), sizeBytes: r.sizeBytes, reencoded: !isMpeg2, carriage };
}

/** Pull "Stream #0:0[0x100]: Video: mpeg2video …, start 1.433" facts out of an ffmpeg log. */
export function parseStreams(log: string[]) {
  const v = log.find((l) => /Stream #0:\d+.*Video:/.test(l));
  const a = log.find((l) => /Stream #0:\d+.*Audio:/.test(l));
  const start = (l?: string) => { const m = l && /start ([\d.]+)/.exec(l); return m ? +m[1] : undefined; };
  return {
    videoCodec: v ? /Video:\s*(\w+)/.exec(v)?.[1] : undefined,
    audioCodec: a ? /Audio:\s*(\w+)/.exec(a)?.[1] : undefined,
    height: v ? Number(/,\s*\d{2,5}x(\d{2,5})/.exec(v)?.[1]) || undefined : undefined,
    fps: v ? Number(/([\d.]+)\s*fps/.exec(v)?.[1]) || undefined : undefined,
    interlaced: v ? /top first|bottom first|top coded first|bottom coded first/.test(v) : false,
    vStart: start(v), aStart: start(a),
  };
}

export async function embedMpeg2Wasm(job: { video: File; spec: CcSpec; onProgress: OnProgress; signal?: AbortSignal }): Promise<EmbedMpeg2Result> {
  const { video, spec, onProgress, signal } = job;
  onProgress({ progress: 0, line: 'Getting the codec pack' });
  const ff = await loadProPack((f) => onProgress({ progress: 0, line: `Getting the codec pack ${Math.round(f * 100)}%` }));
  const dir = '/ccin' + Math.random().toString(36).slice(2, 7);
  const inExt = (video.name.split('.').pop() || 'mpg').toLowerCase();
  const inName = `source.${inExt}`;
  const input = `${dir}/${inName}`;
  const log: string[] = [];
  const onLog = ({ message }: { message: string }) => { log.push(message); if (log.length > 600) log.splice(0, 100); };
  let span: [number, number, string] = [0, 1, ''];
  const onProg = ({ progress }: { progress: number }) => onProgress({ progress: span[0] + Math.max(0, Math.min(1, progress)) * (span[1] - span[0]), line: span[2] });
  const onAbort = () => ff.terminate();
  const run = async (args: string[], from: number, to: number, label: string) => {
    span = [from, to, label];
    log.length = 0;
    const code = await ff.exec(args);
    if (signal?.aborted) throw new DOMException('Canceled', 'AbortError');
    return code;
  };
  await ff.createDir(dir);
  await ff.mount('WORKERFS' as any, { files: [new File([video], inName)] }, dir);
  ff.on('log', onLog); ff.on('progress', onProg);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    let code = await run(buildEsExtractArgs(input, '/v.m2v'), 0, 0.2, 'Reading the video stream');
    const facts = parseStreams(log);
    const isMpeg2 = code === 0 && facts.videoCodec === 'mpeg2video';
    if (!isMpeg2) {
      code = await run(buildEsEncodeArgs(input, '/v.m2v', facts.interlaced), 0.05, 0.6, 'Encoding MPEG-2');
      if (code !== 0) throw new Error(log.filter((l) => /error|invalid|unsupported|could not/i.test(l)).pop() || 'Could not encode this video to MPEG-2.');
    }
    const carriage = pickCarriage(spec, video.name, facts.height, facts.fps);
    onProgress({ progress: 0.65, line: 'Writing captions into the pictures' });
    const es = await ff.readFile('/v.m2v') as Uint8Array;
    await ff.deleteFile('/v.m2v').catch(() => {});
    const inj = injectBytes(es, { ...spec, carriage });
    await ff.writeFile('/vcc.m2v', inj.bytes);
    const wrapper = embedWrapperFor(isMpeg2 ? video.name : 'x.ts');
    const out = `/out.${wrapper.ext}`;
    const offset = isMpeg2 && facts.vStart != null && facts.aStart != null ? Math.max(0, facts.vStart - facts.aStart) : 0;
    code = await run(buildEmbedMuxArgs('/vcc.m2v', input, out, inj.rate, wrapper, fitsWrapper(facts.audioCodec, wrapper.format), offset > 0.0005 ? offset : 0), 0.75, 1, 'Muxing');
    if (code !== 0) throw new Error(log.filter((l) => /error|invalid|unsupported|could not/i.test(l)).pop() || 'Could not mux the captioned video.');
    const data = await ff.readFile(out) as Uint8Array;
    await ff.deleteFile(out).catch(() => {});
    onProgress({ progress: 1 });
    const blob = new Blob([data as BlobPart]);
    return { report: inj.report, blob, name: captionedName(video.name, wrapper.ext), sizeBytes: blob.size, reencoded: !isMpeg2, carriage };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    ff.off('log', onLog); ff.off('progress', onProg);
    await ff.deleteFile('/vcc.m2v').catch(() => {});
    await ff.unmount(dir).catch(() => {});
    await ff.deleteDir(dir).catch(() => {});
  }
}
