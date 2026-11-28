import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FolderOpen, XCircle } from 'lucide-react';
import { Button, Chip } from '../ui';
import { EMBED_TARGETS, type CaptionCue, type EmbedTarget, type FrameRate, type ReadbackReport } from '../../services/crossover/captions';
import type { SourceFile } from '../../services/crossover';
import { Field, Select, mono } from './shared';

// Put captions INTO the open video. Broadcast first: MPEG-2 with CEA-608/708 in the picture user data
// (A/53, or DVD line 21), which is what TS / XDCAM MXF playout and DVD players read. The other targets
// are the container caption tracks (MOV c608, MP4 timed text, MKV) and burn-in.

type Carriage = 'auto' | 'a53' | 'dvd';

interface Props {
  source: SourceFile | null;
  cues: CaptionCue[];
  rate: FrameRate;
  maxRows: number;
  duration: number;
  native: boolean;
  onSaveBlob: (name: string, blob: Blob) => Promise<string>;
  onReveal?: (path: string) => void;
  /** Shows the read-back report (same view as the sidecar export). */
  renderReport: (r: ReadbackReport) => React.ReactNode;
}

const MPEG2_NOTE = 'CEA-608 + CEA-708 written into every MPEG-2 picture (ATSC A/53). Playout servers, XDCAM ingest, TVs and Resolve read it. An MPEG-2 source is stream-copied; anything else is encoded to MPEG-2 first.';

const EmbedCaptions: React.FC<Props> = ({ source, cues, rate, maxRows, duration, native, onSaveBlob, onReveal, renderReport }) => {
  const [target, setTarget] = useState<EmbedTarget | 'mpeg2-cc'>('mpeg2-cc');
  const [carriage, setCarriage] = useState<Carriage>('auto');
  const [channel, setChannel] = useState<'1' | '2'>('1');
  const [defaultOn, setDefaultOn] = useState(false);
  const [busy, setBusy] = useState<{ progress: number; line?: string } | null>(null);
  const [done, setDone] = useState<{ message: string; path?: string; report?: ReadbackReport } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { setDone(null); setError(null); }, [source?.id, target, carriage, channel]);

  const isVideo = !!source && source.kind === 'video';
  const onProgress = (p: { progress: number; line?: string }) => setBusy((b) => ({ progress: p.progress ?? b?.progress ?? 0, line: p.line || b?.line }));

  const sourceFile = async (): Promise<File> => {
    if (source?.file) return source.file;
    if (source?.url) { const b = await (await fetch(source.url)).blob(); return new File([b], source.name, { type: b.type }); }
    if (source?.path) { const { localMediaUrl } = await import('../../services/crossover/nativeEngine'); const b = await (await fetch(localMediaUrl(source.path))).blob(); return new File([b], source.name); }
    throw new Error('This file can’t be read here.');
  };

  const run = async () => {
    if (!source) return;
    abort.current = new AbortController();
    const signal = abort.current.signal;
    setBusy({ progress: 0, line: native ? 'Desktop ffmpeg' : 'In-browser codec pack' }); setDone(null); setError(null);
    try {
      if (target === 'mpeg2-cc') {
        const run = await import('../../services/crossover/captions/mpeg2EmbedRun');
        const spec = { cues, carriage, opts: { channel: (channel === '2' ? 2 : 1) as 1 | 2, maxRows, durationSec: duration || undefined } };
        if (native && source.path) {
          const r = await run.embedMpeg2Native({ videoPath: source.path, spec, durationSec: duration || undefined, onProgress, signal });
          setDone({ message: `Saved ${r.outputPath}${r.reencoded ? ' (encoded to MPEG-2)' : ' (picture stream-copied)'} · ${r.carriage === 'dvd' ? 'DVD line 21' : 'A/53 608+708'}`, path: r.outputPath, report: r.report });
        } else {
          const r = await run.embedMpeg2Wasm({ video: await sourceFile(), spec, onProgress, signal });
          const msg = await onSaveBlob(r.name, r.blob!);
          setDone({ message: `${msg}${r.reencoded ? ' (encoded to MPEG-2)' : ' (picture stream-copied)'} · ${r.carriage === 'dvd' ? 'DVD line 21' : 'A/53 608+708'}`, report: r.report });
        }
        return;
      }
      const mod = await import('../../services/crossover/captions/embedNative');
      const sc = mod.sidecarFor(cues, target, { channel: channel === '2' ? 2 : 1, maxRows, rateId: '29.97df' });
      if (native && source.path) {
        const r = await mod.embedCaptionsNative({ videoPath: source.path, target, caption: sc, defaultOn, durationSec: duration || undefined, onProgress, signal });
        setDone({ message: `Saved ${r.outputPath}`, path: r.outputPath });
      } else {
        const r = await mod.embedCaptionsWasm({ video: await sourceFile(), target, caption: sc, defaultOn, onProgress, signal });
        setDone({ message: await onSaveBlob(r.name, r.blob) });
      }
    } catch (e: any) {
      setError(e?.name === 'AbortError' ? 'Canceled.' : (e?.message || String(e)));
    } finally {
      setBusy(null);
    }
  };

  const targets: { id: EmbedTarget | 'mpeg2-cc'; label: string; note: string }[] = [
    { id: 'mpeg2-cc', label: 'MPEG-2 · broadcast CC', note: MPEG2_NOTE },
    ...EMBED_TARGETS.map((t) => ({ id: t.id, label: t.label.replace(' closed captions', ' CC'), note: t.note })),
  ];
  const info = targets.find((t) => t.id === target)!;

  return (
    <div data-testid="embed-captions">
      <div className="pj-eyebrow mb-2">Embed into the video</div>
      <div className="flex flex-wrap gap-1.5 mb-1">
        {targets.map((t) => <Chip key={t.id} interactive selected={t.id === target} onClick={() => setTarget(t.id)} title={t.note}>{t.label}</Chip>)}
      </div>
      <p className="type-body-sm mb-3" style={{ color: 'var(--on-surface-variant)' }}>{info.note}</p>
      <div className="grid grid-cols-2 gap-2">
        {target === 'mpeg2-cc' && (
          <Field label="Carriage" hint="Auto: DVD line 21 for NTSC DVD files, A/53 for everything else.">
            <Select ariaLabel="Caption carriage" value={carriage} onChange={(v) => setCarriage(v as Carriage)} options={[{ value: 'auto', label: 'Auto' }, { value: 'a53', label: 'A/53 (TS, MXF, broadcast)' }, { value: 'dvd', label: 'DVD line 21' }]} />
          </Field>
        )}
        {(target === 'mpeg2-cc' || target === 'mov-608') && (
          <Field label="608 channel">
            <Select ariaLabel="608 channel" value={channel} onChange={(v) => setChannel(v as '1' | '2')} options={[{ value: '1', label: 'CC1 (primary)' }, { value: '2', label: 'CC2 (second language)' }]} />
          </Field>
        )}
      </div>
      {target !== 'mpeg2-cc' && target !== 'mov-608' && target !== 'burn-in' && (
        <label className="flex items-center gap-2 type-body-sm mb-2" style={{ color: 'var(--text-primary)' }}>
          <input type="checkbox" checked={defaultOn} onChange={(e) => setDefaultOn(e.target.checked)} /> On by default
        </label>
      )}
      {target === 'mpeg2-cc' && rate.id !== '29.97df' && rate.id !== '29.97ndf' && (
        <p className="type-body-sm mb-2" style={{ color: 'var(--on-surface-variant)' }}>Captions are placed on the video’s own frame rate, read from the MPEG-2 stream.</p>
      )}
      {busy ? (
        <div>
          <div className="flex items-center justify-between type-body-sm" style={{ color: 'var(--text-primary)' }}>
            <span>{busy.line} · {Math.round(busy.progress * 100)}%</span>
            <Button variant="ghost" size="xs" onClick={() => abort.current?.abort()}>Cancel</Button>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden" style={{ background: 'var(--glass-3)', borderRadius: 'var(--pj-radius-full)' }}>
            <div className="h-full transition-all" style={{ width: `${busy.progress * 100}%`, background: 'var(--pj-grad-warm)' }} />
          </div>
        </div>
      ) : (
        <Button variant="primary" className="w-full" onClick={() => void run()} disabled={!isVideo || !cues.length}
          title={!isVideo ? 'Open a video first' : undefined}>Embed {cues.length} captions</Button>
      )}
      {error && <div className="flex gap-1.5 mt-2 type-body-sm" style={{ color: 'var(--pj-danger)' }}><XCircle className="w-4 h-4 shrink-0" /> {error}</div>}
      {done && (
        <div className="mt-2" data-testid="embed-done">
          <div className="flex gap-1.5 type-body-sm break-words" style={{ color: 'var(--text-primary)', ...mono }}><CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--pj-success)' }} /> {done.message}</div>
          {done.path && onReveal && <Button variant="secondary" size="sm" className="mt-2" icon={<FolderOpen />} onClick={() => onReveal(done.path!)}>Show in folder</Button>}
          {done.report && renderReport(done.report)}
        </div>
      )}
    </div>
  );
};

export default EmbedCaptions;
