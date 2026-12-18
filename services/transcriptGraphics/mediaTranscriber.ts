// services/transcriptGraphics/mediaTranscriber.ts
// Streaming long-form audio & video transcriber for files of ANY length.
//
// Why streaming windows instead of decodeAudioData(wholeFile):
//   A 2-hour 1080p MP4 can be 4–8 GB; reading it into one ArrayBuffer crashes the
//   browser tab. Instead, we stream decoded audio packets via `mediabunny`'s
//   BlobSource + AudioBufferSink into bounded 28-second 16 kHz mono windows with
//   a 2-second rolling overlap so spoken scripture references crossing a boundary
//   ("turn with me to Romans eight..." / "...verse twenty-eight") are never split.
//   Falls back cleanly to Web Audio decoding if mediabunny cannot demux a file.

import { encodePcm16kToWavBase64, isWhisperHallucination } from '../ambo/liveTranscriber';
import type {
  TranscriptDocument,
  TranscriptSegment,
  TranscribeProgress,
  TranscriptionEngineChoice,
} from './types';

export const TARGET_SAMPLE_RATE = 16000;
export const WINDOW_SEC = 28;
export const OVERLAP_SEC = 2;

const uid = (p: string) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

/** Format seconds into HH:MM:SS (or MM:SS under 1 hour). */
export function formatTimecode(sec: number, forceHours = false): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return hh > 0 || forceHours ? `${p(hh)}:${p(mm)}:${p(ss)}` : `${p(mm)}:${p(ss)}`;
}

/** Format seconds into SRT timestamp `HH:MM:SS,mmm`. */
export function formatSrtTimestamp(sec: number): string {
  const msTotal = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) * 1000));
  const ms = msTotal % 1000;
  const sTotal = Math.floor(msTotal / 1000);
  const ss = sTotal % 60;
  const mm = Math.floor(sTotal / 60) % 60;
  const hh = Math.floor(sTotal / 3600);
  const p = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${p(hh)}:${p(mm)}:${p(ss)},${p(ms, 3)}`;
}

/** Export transcript segments to standard SubRip (.srt). */
export function segmentsToSrt(segments: TranscriptSegment[]): string {
  return segments
    .map((seg, i) => {
      const end = Math.max(seg.startSec + 0.4, seg.endSec);
      return `${i + 1}\n${formatSrtTimestamp(seg.startSec)} --> ${formatSrtTimestamp(end)}\n${seg.text.trim()}\n`;
    })
    .join('\n');
}

/** Mix multi-channel float arrays to mono and linearly resample to 16 kHz. */
export function downsampleTo16kMono(channels: Float32Array[], sampleRate: number): Float32Array {
  if (!channels.length || !channels[0].length || !(sampleRate > 0)) return new Float32Array(0);
  const frames = channels[0].length;
  const chCount = channels.length;
  const mono = new Float32Array(frames);
  if (chCount === 1) {
    mono.set(channels[0]);
  } else {
    const inv = 1 / chCount;
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (let c = 0; c < chCount; c++) sum += channels[c][i] || 0;
      mono[i] = sum * inv;
    }
  }
  if (sampleRate === TARGET_SAMPLE_RATE) return mono;
  const ratio = sampleRate / TARGET_SAMPLE_RATE;
  const outLen = Math.max(1, Math.floor(frames / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const s0 = mono[i0] ?? 0;
    const s1 = mono[Math.min(frames - 1, i0 + 1)] ?? s0;
    out[i] = s0 * (1 - frac) + s1 * frac;
  }
  return out;
}

/** RMS energy check to skip dead silence windows cleanly. */
export function isSilentPcm(pcm: Float32Array, threshold = 0.0018): boolean {
  if (pcm.length < 400) return true;
  let sumSq = 0;
  let count = 0;
  for (let i = 0; i < pcm.length; i += 4) {
    const v = pcm[i];
    sumSq += v * v;
    count++;
  }
  return Math.sqrt(sumSq / Math.max(1, count)) < threshold;
}

const cleanTranscriptText = (raw: string): string =>
  raw
    .replace(/\[(?:music|applause|laughter|silence|audio|singing|instrumental|cheering|blank_audio|inaudible)[^\]]*\]/gi, ' ')
    .replace(/\((?:music|applause|laughter|silence|audio|singing|instrumental|cheering|blank_audio|inaudible)[^)]*\)/gi, ' ')
    .replace(/♪/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normWord = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, '');

export interface RawWindowSegments {
  offsetSec: number;
  segments: Array<{ startSec: number; endSec: number; text: string }>;
}

/**
 * Stitch overlapping transcription windows into one continuous, deduplicated timeline.
 * Removes duplicate boundary n-grams caused by the 2-second window overlap.
 */
export function stitchTranscriptChunks(windows: RawWindowSegments[]): TranscriptSegment[] {
  const flat: Array<{ startSec: number; endSec: number; text: string }> = [];
  for (const w of windows) {
    for (const seg of w.segments) {
      const text = cleanTranscriptText(seg.text);
      if (!text || isWhisperHallucination(text)) continue;
      const startSec = Math.max(0, Number.isFinite(seg.startSec) ? seg.startSec : w.offsetSec);
      const endSec = Math.max(startSec + 0.3, Number.isFinite(seg.endSec) ? seg.endSec : startSec + 3);
      flat.push({ startSec, endSec, text });
    }
  }
  flat.sort((a, b) => a.startSec - b.startSec);

  const out: TranscriptSegment[] = [];
  for (const seg of flat) {
    let words = seg.text.split(/\s+/).filter(Boolean);
    if (!words.length) continue;

    if (out.length > 0) {
      const prev = out[out.length - 1];
      // Only check overlap deduplication when timestamps are close/overlapping.
      if (seg.startSec <= prev.endSec + OVERLAP_SEC + 1.5) {
        const prevWords = prev.text.split(/\s+/).filter(Boolean);
        const prevNorm = prevWords.map(normWord);
        const curNorm = words.map(normWord);
        const maxOverlap = Math.min(12, prevNorm.length, curNorm.length);
        let drop = 0;
        for (let k = maxOverlap; k >= 2; k--) {
          let match = true;
          for (let i = 0; i < k; i++) {
            if (prevNorm[prevNorm.length - k + i] !== curNorm[i]) {
              match = false;
              break;
            }
          }
          if (match) {
            drop = k;
            break;
          }
        }
        // Also drop single identical boundary word when strictly overlapping in time.
        if (drop === 0 && seg.startSec < prev.endSec && prevNorm[prevNorm.length - 1] === curNorm[0]) {
          drop = 1;
        }
        if (drop >= words.length) continue;
        if (drop > 0) {
          const frac = drop / words.length;
          words = words.slice(drop);
          seg.startSec = seg.startSec + (seg.endSec - seg.startSec) * frac;
        }
      }
    }

    const cleaned = words.join(' ').trim();
    if (!cleaned) continue;
    out.push({
      id: `seg_${out.length + 1}`,
      startSec: Math.round(seg.startSec * 10) / 10,
      endSec: Math.round(Math.max(seg.startSec + 0.3, seg.endSec) * 10) / 10,
      text: cleaned,
    });
  }
  return out;
}

/** Parse timestamp `HH:MM:SS,mmm`, `HH:MM:SS.mmm`, or `MM:SS` to seconds. */
function parseTimestampToken(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

/**
 * Parse SRT, WebVTT, bracketed-timecode transcripts (`[01:23] ...`), or plain text
 * into timecoded `TranscriptSegment[]` so users can also drop in existing transcripts.
 */
export function parseSrtOrVtt(raw: string): TranscriptSegment[] {
  const text = (raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  // 1. SRT / VTT cue blocks
  const cueRe = /(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})[^\n]*\n([\s\S]*?)(?=\n\s*\n|$)/g;
  const cues: TranscriptSegment[] = [];
  let m: RegExpExecArray | null;
  while ((m = cueRe.exec(text))) {
    const startSec = parseTimestampToken(m[1]);
    const endSec = Math.max(startSec + 0.5, parseTimestampToken(m[2]));
    const body = m[3]
      .replace(/<[^>]+>/g, '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join(' ')
      .trim();
    if (body) cues.push({ id: `seg_${cues.length + 1}`, startSec, endSec, text: body });
  }
  if (cues.length) return cues;

  // 2. Bracketed or prefixed timecodes per line: "[04:12] ..." or "00:04:12 - ..."
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const timedLines: TranscriptSegment[] = [];
  const lineTcRe = /^[\[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?\s*[-–—:]?\s*(.+)$/;
  for (const line of lines) {
    const lm = lineTcRe.exec(line);
    if (lm) {
      const startSec = parseTimestampToken(lm[1]);
      timedLines.push({ id: `seg_${timedLines.length + 1}`, startSec, endSec: startSec + 6, text: lm[2].trim() });
    }
  }
  if (timedLines.length >= Math.max(1, Math.floor(lines.length * 0.4))) {
    for (let i = 0; i < timedLines.length - 1; i++) {
      timedLines[i].endSec = Math.max(timedLines[i].startSec + 1, timedLines[i + 1].startSec);
    }
    return timedLines;
  }

  // 3. Plain prose: split into sentences / paragraphs and estimate ~2.5 words/sec.
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let cursor = 0;
  return sentences.map((s, i) => {
    const words = s.split(/\s+/).filter(Boolean).length;
    const dur = Math.max(2.5, Math.round((words / 2.6) * 10) / 10);
    const seg: TranscriptSegment = { id: `seg_${i + 1}`, startSec: Math.round(cursor * 10) / 10, endSec: Math.round((cursor + dur) * 10) / 10, text: s };
    cursor += dur;
    return seg;
  });
}

// ── Window Transcription Backends ─────────────────────────────────────────────

interface WindowBackend {
  label: string;
  transcribe(pcm16k: Float32Array, offsetSec: number, signal?: AbortSignal): Promise<Array<{ startSec: number; endSec: number; text: string }>>;
}

async function callCloudCaptionWindow(
  pcm16k: Float32Array,
  offsetSec: number,
  sourceName: string,
  signal?: AbortSignal,
): Promise<Array<{ startSec: number; endSec: number; text: string }> | null> {
  try {
    const { auth } = await import('../firebase');
    const token = await auth.currentUser?.getIdToken().catch(() => null);
    if (!token) return null;
    const audioBase64 = encodePcm16kToWavBase64(pcm16k, TARGET_SAMPLE_RATE);
    const windowSec = Math.max(1, pcm16k.length / TARGET_SAMPLE_RATE);
    const res = await fetch('/api/ai/captions-window', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        audioBase64,
        mimeType: 'audio/wav',
        title: sourceName || 'Long-Form Speech & Scripture',
        kind: 'speech',
        windowSec,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    if (!Array.isArray(data?.captions)) return null;
    const raw: Array<{ time: number; text: string }> = data.captions
      .map((c: any) => ({ time: Number(c?.time ?? 0), text: cleanTranscriptText(String(c?.text ?? '')) }))
      .filter((c: any) => c.text && !isWhisperHallucination(c.text));
    return raw.map((c, idx) => {
      const startSec = offsetSec + Math.max(0, Math.min(windowSec, c.time));
      const nextTime = idx + 1 < raw.length ? raw[idx + 1].time : windowSec;
      const endSec = offsetSec + Math.max(c.time + 0.6, Math.min(windowSec, nextTime));
      return { startSec, endSec, text: c.text };
    });
  } catch {
    return null;
  }
}

async function resolveLocalWhisperBackend(
  onStatus?: (msg: string) => void,
): Promise<WindowBackend> {
  const { ensureAsr, getAsr, subscribeAsr } = await import('../ambo/asrEngine');
  const unsub = subscribeAsr((info) => {
    if (info.loading) {
      onStatus?.(`Loading on-device Whisper (${Math.round(info.progress * 100)}%)...`);
    }
  });
  try {
    const eng = getAsr() || (await ensureAsr());
    if (!eng) throw new Error('On-device Whisper failed to initialize in this browser.');
    return {
      label: eng.info.label || 'On-Device Whisper',
      async transcribe(pcm16k, offsetSec) {
        const res = await eng.transcribe(pcm16k, { timestamps: true, background: true });
        const dur = pcm16k.length / TARGET_SAMPLE_RATE;
        if (Array.isArray(res.chunks) && res.chunks.length > 0) {
          return res.chunks
            .map((ch) => ({
              startSec: offsetSec + (Number.isFinite(ch.start) ? ch.start : 0),
              endSec: offsetSec + (Number.isFinite(ch.end) && ch.end > ch.start ? ch.end : Math.min(dur, (ch.start || 0) + 3)),
              text: cleanTranscriptText(ch.text || ''),
            }))
            .filter((s) => s.text && !isWhisperHallucination(s.text));
        }
        const t = cleanTranscriptText(res.text || '');
        return t && !isWhisperHallucination(t)
          ? [{ startSec: offsetSec, endSec: offsetSec + dur, text: t }]
          : [];
      },
    };
  } finally {
    unsub();
  }
}

// ── Streaming Audio Extraction (Mediabunny + WebAudio Fallback) ───────────────

interface PcmWindow {
  offsetSec: number;
  pcm16k: Float32Array;
}

/**
 * Stream 28-second overlapping 16 kHz mono windows from an audio/video File of ANY length.
 * Uses `mediabunny` (`BlobSource` + `AudioBufferSink`) so multi-hour videos stream cleanly
 * without exhausting RAM. Falls back to `AudioContext.decodeAudioData` for unsupported containers.
 */
async function* streamAudioWindows(
  file: File,
  onMeta: (durationSec: number, extractorLabel: string) => void,
  signal?: AbortSignal,
): AsyncGenerator<PcmWindow, void, unknown> {
  const windowSamples = WINDOW_SEC * TARGET_SAMPLE_RATE;
  const overlapSamples = OVERLAP_SEC * TARGET_SAMPLE_RATE;
  const stepSamples = windowSamples - overlapSamples;

  // Attempt 1: Streaming demux + decode via mediabunny (supports MP4, MOV, MKV, WebM, MP3, WAV, FLAC, OGG, AAC)
  try {
    const { Input, ALL_FORMATS, BlobSource, AudioBufferSink } = await import('mediabunny');
    const input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(file),
    });
    try {
      const audioTrack = await input.getPrimaryAudioTrack();
      if (!audioTrack) throw new Error('No audio track found in media file.');
      const durationSec = (await audioTrack.computeDuration().catch(() => 0)) || (await input.computeDuration().catch(() => 0)) || 0;
      onMeta(durationSec, 'Mediabunny Streaming Audio');
      const sink = new AudioBufferSink(audioTrack);

      const chunks: Float32Array[] = [];
      let buffered = 0;
      let cursorSample = 0;

      const flatten = (count: number): Float32Array => {
        const out = new Float32Array(count);
        let filled = 0;
        let idx = 0;
        while (filled < count && idx < chunks.length) {
          const c = chunks[idx];
          const take = Math.min(c.length, count - filled);
          out.set(c.subarray(0, take), filled);
          filled += take;
          idx++;
        }
        return out;
      };

      const dropFront = (count: number) => {
        let rem = count;
        while (rem > 0 && chunks.length) {
          if (chunks[0].length <= rem) {
            rem -= chunks[0].length;
            buffered -= chunks[0].length;
            chunks.shift();
          } else {
            chunks[0] = chunks[0].subarray(rem);
            buffered -= rem;
            rem = 0;
          }
        }
      };

      for await (const wrapped of sink.buffers(0, durationSec > 0 ? durationSec : undefined)) {
        if (signal?.aborted) return;
        const buf = wrapped.buffer;
        const chs: Float32Array[] = [];
        for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
        const pcm16k = downsampleTo16kMono(chs, buf.sampleRate);
        if (!pcm16k.length) continue;
        chunks.push(pcm16k);
        buffered += pcm16k.length;

        while (buffered >= windowSamples) {
          if (signal?.aborted) return;
          const win = flatten(windowSamples);
          const offsetSec = cursorSample / TARGET_SAMPLE_RATE;
          dropFront(stepSamples);
          cursorSample += stepSamples;
          yield { offsetSec, pcm16k: win };
        }
      }

      if (!signal?.aborted && buffered >= TARGET_SAMPLE_RATE * 0.4) {
        yield {
          offsetSec: cursorSample / TARGET_SAMPLE_RATE,
          pcm16k: flatten(buffered),
        };
      }
      return;
    } finally {
      try { (input as any).dispose?.(); } catch { /* ignore */ }
    }
  } catch (err) {
    if (signal?.aborted) return;
    console.warn('[transcriptGraphics] Mediabunny streaming unavailable, falling back to Web Audio decode:', err);
  }

  // Attempt 2: Web Audio fallback (works for standard audio/short-to-medium video containers)
  const AC = (globalThis as any).AudioContext || (globalThis as any).webkitAudioContext;
  if (!AC) throw new Error('This browser cannot decode audio tracks. Try Chrome/Edge or import an SRT/TXT transcript.');
  const ctx = new AC();
  try {
    const arr = await file.arrayBuffer();
    const decoded: AudioBuffer = await ctx.decodeAudioData(arr);
    onMeta(decoded.duration, 'Web Audio Decoder');
    const chs: Float32Array[] = [];
    for (let c = 0; c < decoded.numberOfChannels; c++) chs.push(decoded.getChannelData(c));
    const full16k = downsampleTo16kMono(chs, decoded.sampleRate);
    for (let start = 0; start < full16k.length; start += stepSamples) {
      if (signal?.aborted) return;
      const slice = full16k.subarray(start, Math.min(full16k.length, start + windowSamples));
      if (slice.length < TARGET_SAMPLE_RATE * 0.4 && start > 0) break;
      yield { offsetSec: start / TARGET_SAMPLE_RATE, pcm16k: slice };
      if (start + windowSamples >= full16k.length) break;
    }
  } finally {
    try { await ctx.close(); } catch { /* ignore */ }
  }
}

/**
 * Transcribe an audio or video File of ANY length in bounded overlapping streaming windows.
 * Emits incremental stitched segments via `onProgress` so long files display live results.
 */
export async function transcribeMediaFile(
  file: File,
  opts: {
    engine?: TranscriptionEngineChoice;
    signal?: AbortSignal;
    onProgress?: (p: TranscribeProgress) => void;
  } = {},
): Promise<TranscriptDocument> {
  const engineChoice = opts.engine ?? 'auto';
  const sourceKind: 'audio' | 'video' = file.type.startsWith('video') || /\.(mp4|mov|mkv|webm|m4v|avi)$/i.test(file.name)
    ? 'video'
    : 'audio';

  let durationSec = 0;
  let extractorLabel = 'Audio Stream';
  let localBackend: WindowBackend | null = null;
  let cloudDisabled = engineChoice === 'local';
  let activeEngineLabel = engineChoice === 'cloud' ? 'Cloud Fast (/api/ai/captions-window)' : engineChoice === 'local' ? 'On-Device Whisper' : 'Auto (Cloud → Whisper)';

  const emit = (patch: Partial<TranscribeProgress>, rawWindows: RawWindowSegments[]) => {
    const stitched = stitchTranscriptChunks(rawWindows);
    const totalWindows = durationSec > 0 ? Math.max(1, Math.ceil(durationSec / (WINDOW_SEC - OVERLAP_SEC))) : Math.max(1, (patch.windowIndex ?? 0) + 1);
    opts.onProgress?.({
      phase: patch.phase ?? 'transcribing',
      progress: Math.max(0, Math.min(1, patch.progress ?? 0)),
      currentSec: patch.currentSec ?? 0,
      durationSec,
      windowIndex: patch.windowIndex ?? 0,
      totalWindows,
      engineLabel: activeEngineLabel,
      statusText: patch.statusText ?? '',
      partialSegments: stitched,
    });
  };

  const rawWindows: RawWindowSegments[] = [];
  emit({ phase: 'probing', progress: 0.02, statusText: `Opening ${file.name}...` }, rawWindows);

  let windowIdx = 0;
  for await (const win of streamAudioWindows(
    file,
    (dur, label) => {
      durationSec = dur;
      extractorLabel = label;
      emit({
        phase: 'extracting',
        progress: 0.04,
        statusText: `${label} · ${dur > 0 ? formatTimecode(dur) : 'streaming'}`,
      }, rawWindows);
    },
    opts.signal,
  )) {
    if (opts.signal?.aborted) break;
    windowIdx++;
    const winEnd = win.offsetSec + win.pcm16k.length / TARGET_SAMPLE_RATE;
    if (winEnd > durationSec) durationSec = winEnd;

    if (isSilentPcm(win.pcm16k)) {
      emit({
        phase: 'transcribing',
        progress: durationSec > 0 ? Math.min(0.98, winEnd / durationSec) : 0.5,
        currentSec: winEnd,
        windowIndex: windowIdx,
        statusText: `Skipped silent span (${formatTimecode(win.offsetSec)}–${formatTimecode(winEnd)})`,
      }, rawWindows);
      continue;
    }

    let segs: Array<{ startSec: number; endSec: number; text: string }> | null = null;

    if (!cloudDisabled) {
      activeEngineLabel = 'Cloud Fast Audio';
      emit({
        phase: 'transcribing',
        progress: durationSec > 0 ? Math.min(0.97, win.offsetSec / durationSec) : 0.3,
        currentSec: win.offsetSec,
        windowIndex: windowIdx,
        statusText: `Transcribing ${formatTimecode(win.offsetSec)} – ${formatTimecode(winEnd)} via Cloud...`,
      }, rawWindows);
      segs = await callCloudCaptionWindow(win.pcm16k, win.offsetSec, file.name, opts.signal);
      if (segs === null) {
        if (engineChoice === 'cloud') {
          throw new Error('Cloud transcription unavailable (sign in or switch engine to On-Device Whisper).');
        }
        cloudDisabled = true;
      }
    }

    if (segs === null) {
      if (!localBackend) {
        emit({
          phase: 'loading-model',
          progress: durationSec > 0 ? Math.min(0.95, win.offsetSec / durationSec) : 0.1,
          currentSec: win.offsetSec,
          windowIndex: windowIdx,
          statusText: 'Initializing On-Device Whisper (WebGPU / CPU)...',
        }, rawWindows);
        localBackend = await resolveLocalWhisperBackend((msg) => {
          emit({ phase: 'loading-model', currentSec: win.offsetSec, windowIndex: windowIdx, statusText: msg }, rawWindows);
        });
      }
      activeEngineLabel = localBackend.label;
      emit({
        phase: 'transcribing',
        progress: durationSec > 0 ? Math.min(0.97, win.offsetSec / durationSec) : 0.3,
        currentSec: win.offsetSec,
        windowIndex: windowIdx,
        statusText: `Transcribing ${formatTimecode(win.offsetSec)} – ${formatTimecode(winEnd)} (${localBackend.label})...`,
      }, rawWindows);
      segs = await localBackend.transcribe(win.pcm16k, win.offsetSec, opts.signal);
    }

    if (segs.length) {
      rawWindows.push({ offsetSec: win.offsetSec, segments: segs });
    }

    emit({
      phase: 'transcribing',
      progress: durationSec > 0 ? Math.min(0.99, winEnd / durationSec) : 0.8,
      currentSec: winEnd,
      windowIndex: windowIdx,
      statusText: `Transcribed up to ${formatTimecode(winEnd)}${durationSec > 0 ? ` / ${formatTimecode(durationSec)}` : ''}`,
    }, rawWindows);
  }

  const segments = stitchTranscriptChunks(rawWindows);
  const fullText = segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
  emit({
    phase: opts.signal?.aborted ? 'cancelled' : 'done',
    progress: 1,
    currentSec: durationSec,
    windowIndex: windowIdx,
    statusText: opts.signal?.aborted
      ? `Stopped — kept ${segments.length} segments (${extractorLabel})`
      : `Complete — ${segments.length} segments (${activeEngineLabel})`,
  }, rawWindows);

  return {
    sourceName: file.name,
    sourceKind,
    durationSec,
    engine: activeEngineLabel,
    segments,
    fullText,
  };
}

/**
 * Grab a video frame at `sec` from an object URL so the studio can preview transparent
 * alpha lower thirds and full-page overlays directly over the real speaker frame.
 */
export async function grabVideoFrameAt(videoUrl: string, sec: number): Promise<HTMLCanvasElement | null> {
  if (typeof document === 'undefined' || !videoUrl) return null;
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    const done = (out: HTMLCanvasElement | null) => {
      clearTimeout(timer);
      v.onloadeddata = null;
      v.onseeked = null;
      v.onerror = null;
      v.removeAttribute('src');
      try { v.load(); } catch { /* ignore */ }
      resolve(out);
    };
    const timer = setTimeout(() => done(null), 6000);
    const capture = () => {
      try {
        const w = v.videoWidth || 1280;
        const h = v.videoHeight || 720;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d')?.drawImage(v, 0, 0, w, h);
        done(c);
      } catch {
        done(null);
      }
    };
    v.onerror = () => done(null);
    v.onloadeddata = () => {
      const target = Math.max(0, Math.min(Math.max(0, (v.duration || sec) - 0.1), sec));
      if (Math.abs(v.currentTime - target) < 0.05) {
        capture();
      } else {
        v.onseeked = capture;
        v.currentTime = target;
      }
    };
    v.src = videoUrl;
  });
}

export { uid };
