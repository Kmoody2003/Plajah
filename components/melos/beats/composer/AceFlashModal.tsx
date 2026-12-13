// ACE Music v1 Flash — a modal in Chora Studio that generates on the user's own machine and drops
// takes onto the timeline as new audio tracks. Talks to the `acemusic` app the user installed
// (services/melos/generation/aceMusicFlash.ts); nothing goes through Plajah's servers.
//
// The Flash Community License asks a GUI to show "ACE Music" linked to acemusic.ai on the create
// screen — that's the footer credit; keep it.

import React, { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Loader2, Plus, RefreshCw, Sparkles, Square, X } from 'lucide-react';
import type { GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import {
  ACE_FLASH_ATTRIBUTION_URL, ACE_FLASH_INSTALL_URL, ACE_FLASH_MAX_SECONDS, findAceFlash, findFlashInstaller, flashInstallCommand,
  flashPlatform, getAceFlashUrl, probeAceFlash, type FlashInstaller,
  retakeAceFlash, runAceFlash, setAceFlashUrl, stopAceFlash, wakeAceFlash, type FlashStatus, type FlashTake,
} from '../../../../services/melos/generation/aceMusicFlash';
import type { GenerationInsertion } from './GenerationPanel';

interface Props {
  doc: GrooveDoc;
  startBeats: number;
  onClose: () => void;
  onInsert: (value: GenerationInsertion) => Promise<void>;
}
interface Take extends FlashTake { url: string; label: string; bpm?: number; added?: boolean }

const field = 'w-full rounded-lg border border-white/15 bg-[#171020] px-2 py-1.5 text-xs text-white placeholder:text-white/30';
const label = 'text-[10px] uppercase tracking-wide text-white/50';
const KEYS = ['', 'C major', 'C minor', 'D♭ major', 'C♯ minor', 'D major', 'D minor', 'E♭ major', 'E♭ minor', 'E major', 'E minor', 'F major', 'F minor',
  'F♯ major', 'F♯ minor', 'G major', 'G minor', 'A♭ major', 'G♯ minor', 'A major', 'A minor', 'B♭ major', 'B♭ minor', 'B major', 'B minor'];

export default function AceFlashModal({ doc, startBeats, onClose, onInsert }: Props) {
  const [svc, setSvc] = useState<FlashStatus | null | undefined>(undefined); // undefined = looking
  const [address, setAddress] = useState(getAceFlashUrl());
  const [caption, setCaption] = useState('');
  const [lyrics, setLyrics] = useState('');
  const [instrumental, setInstrumental] = useState(false);
  const [duration, setDuration] = useState<number | ''>(60);
  const [lockTempo, setLockTempo] = useState(true);
  const [bpm, setBpm] = useState<number>(doc.bpm);
  const [keyscale, setKeyscale] = useState('');
  const [beatsPerBar, setBeatsPerBar] = useState(4);
  const [seed, setSeed] = useState<number | ''>('');
  const [abc, setAbc] = useState(false);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const [fraction, setFraction] = useState<number | undefined>();
  const [error, setError] = useState('');
  const [takes, setTakes] = useState<Take[]>([]);
  const [retakeAt, setRetakeAt] = useState<Record<string, number>>({});
  const active = useRef<{ controller: AbortController; sessionId?: string } | null>(null);
  const urls = useRef<string[]>([]);
  const [installer, setInstaller] = useState<FlashInstaller | undefined>();
  const [waiting, setWaiting] = useState(false); // after "Get ACE Music": watch for it to start
  const platform = flashPlatform();
  const command = flashInstallCommand(platform);

  const look = async () => { setSvc(undefined); setSvc(await findAceFlash()); };
  useEffect(() => { void look(); }, []);
  useEffect(() => () => { active.current?.controller.abort(); urls.current.forEach(URL.revokeObjectURL); }, []);
  useEffect(() => { if (lockTempo) setBpm(doc.bpm); }, [lockTempo, doc.bpm]);
  // Not installed: look up the newest official installer on GitHub (we host nothing).
  useEffect(() => { if (svc === null && !installer) void findFlashInstaller(platform).then(setInstaller); }, [svc]);
  // After the user starts the install, keep looking until ACE Music answers (up to 45 min).
  useEffect(() => {
    if (!waiting || svc) { if (svc) setWaiting(false); return; }
    const started = Date.now();
    const t = setInterval(() => {
      if (Date.now() - started > 45 * 60_000) { setWaiting(false); return; }
      void findAceFlash().then(s => { if (s) setSvc(s); });
    }, 5000);
    return () => clearInterval(t);
  }, [waiting, svc]);
  // A warming service: check again until it's ready.
  useEffect(() => {
    if (!svc || svc.readiness === 'ready' || svc.readiness === 'failed') return;
    const t = setTimeout(() => { void probeAceFlash(svc.url).then(s => s && setSvc(s)); }, 3000);
    return () => clearTimeout(t);
  }, [svc]);

  const useAddress = async () => {
    setError('');
    try { const u = setAceFlashUrl(address); setAddress(u); setSvc(undefined); setSvc(await probeAceFlash(u)); }
    catch (e: any) { setError(e.message); }
  };

  const keep = (take: FlashTake, name: string, tempo?: number) => {
    const url = URL.createObjectURL(take.audio); urls.current.push(url);
    setTakes(cur => [{ ...take, url, label: name, bpm: tempo }, ...cur]);
  };

  const progress = (text: string, f?: number) => { setStatus(text); setFraction(f); };
  const begin = () => { const controller = new AbortController(); active.current = { controller }; setRunning(true); setError(''); return controller; };
  const end = () => { active.current = null; setRunning(false); setStatus(''); setFraction(undefined); };

  const generate = async () => {
    if (!svc) return;
    const controller = begin();
    const name = caption.trim().split(/[,.]/)[0].slice(0, 36) || 'ACE Flash';
    try {
      const take = await runAceFlash({
        caption, lyrics: instrumental ? '' : lyrics, duration: duration === '' ? undefined : duration,
        seed: seed === '' ? undefined : seed, bpm, keyscale: keyscale || undefined, timesignature: beatsPerBar, abc,
      }, { baseUrl: svc.url, signal: controller.signal, progress });
      keep(take, name, bpm);
    } catch (e: any) { if (e.message !== 'Cancelled') setError(e.message); }
    finally { end(); }
  };

  const retake = async (t: Take) => {
    if (!svc) return;
    const controller = begin();
    const at = retakeAt[t.sessionId] ?? Math.round(t.seconds / 2);
    try {
      const take = await retakeAceFlash(t.sessionId, at, { baseUrl: svc.url, signal: controller.signal, progress, duration: t.seconds || undefined });
      keep(take, `${t.label} · retake @${at}s`, t.bpm);
    } catch (e: any) { if (e.message !== 'Cancelled') setError(e.message); }
    finally { end(); }
  };

  const stop = () => {
    const a = active.current; if (!a) return;
    a.controller.abort();
    if (a.sessionId && svc) void stopAceFlash(a.sessionId, svc.url);
  };

  const add = async (t: Take) => {
    setError('');
    try {
      await onInsert({
        result: { audioAvailable: true, mime: 'audio/wav' }, audio: t.audio, kind: 'audio', projectId: doc.id, bpm: doc.bpm,
        target: { destination: 'timeline', startBeats, instrument: 'aura', name: t.label.slice(0, 40) }, sampleStart: 0, sampleLength: 0,
      });
      setTakes(cur => cur.map(x => (x.sessionId === t.sessionId ? { ...x, added: true } : x)));
    } catch (e: any) { setError(e.message || 'Could not add the take'); }
  };

  const download = (t: Take) => {
    const a = document.createElement('a'); a.href = t.url; a.download = `${t.label.replace(/[^\w\- ]+/g, '').trim() || 'ace-flash'}.wav`; a.click();
  };

  const ready = svc?.readiness === 'ready';
  const canGo = !!svc && ready && !running && caption.trim().length > 0;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" data-testid="ace-flash-modal"
      onMouseDown={e => { if (e.target === e.currentTarget && !running) onClose(); }}>
      <div role="dialog" aria-label="ACE Music Flash" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#D0BCFF]/30 bg-[#0f0a16] text-white shadow-2xl">
        <header className="flex items-center gap-2 px-4 py-3 border-b border-white/10">
          <Sparkles size={14} className="text-[#D0BCFF]" />
          <div className="font-semibold text-sm">ACE Music Flash</div>
          <div className="text-[10px] text-white/45">runs on your computer · v1 Flash</div>
          <button onClick={onClose} disabled={running} className="ml-auto p-1 rounded hover:bg-white/10 disabled:opacity-30" aria-label="Close"><X size={14} /></button>
        </header>

        <section className="px-4 py-2 border-b border-white/10 text-[11px]">
          {svc === undefined && <span className="flex items-center gap-1.5 text-white/60"><Loader2 size={11} className="animate-spin" /> Looking for ACE Music on this computer…</span>}
          {svc && (
            <span className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${ready ? 'bg-emerald-400' : svc.readiness === 'failed' ? 'bg-red-400' : 'bg-amber-400'}`} />
              <span>{ready ? 'Connected' : svc.readiness === 'failed' ? 'ACE Music failed to load its models' : 'Loading models…'}</span>
              <span className="text-white/40">{svc.url} · {svc.version}{svc.precision ? ` · ${svc.precision}` : ''}{svc.device ? ` · ${svc.device}` : ''}{svc.busy ? ' · busy' : ''}</span>
              {svc.readiness === 'cold' && <button className="ml-auto px-2 py-0.5 rounded border border-white/20 hover:bg-white/10" onClick={() => { void wakeAceFlash(svc.url).then(look); }}>Load models</button>}
            </span>
          )}
          {svc === null && (
            <div className="space-y-2">
              <div className="text-amber-200">ACE Music isn't running on this computer.</div>
              <div className="flex flex-wrap items-center gap-2">
                <a data-testid="ace-flash-get" href={installer?.url || ACE_FLASH_INSTALL_URL} target="_blank" rel="noreferrer" onClick={() => setWaiting(true)}
                  className="px-3 py-1.5 rounded-lg bg-[#D0BCFF] text-black font-semibold flex items-center gap-1.5 hover:brightness-110">
                  <Download size={12} /> {installer?.name ? `Get ACE Music${installer.version ? ` ${installer.version}` : ''}` : 'Get ACE Music from GitHub'}
                </a>
                <span className="text-white/45">
                  {installer?.bytes ? `${Math.round(installer.bytes / 1e6)} MB installer` : 'official release'} from GitHub · its setup then downloads the models (about 13 GB) · needs an 8 GB GPU or Apple silicon
                </span>
              </div>
              <ol className="list-decimal pl-4 text-white/70 space-y-0.5">
                <li>Run the installer and let ACE Music finish its setup (it downloads the models itself).</li>
                {platform === 'mac' && <li>If macOS blocks it, run <code className="bg-white/10 px-1 rounded">xattr -cr "/Applications/ACE Music.app"</code> in Terminal.</li>}
                <li>Open ACE Music, or run <code className="bg-white/10 px-1 rounded">acemusic service start</code>. This window connects by itself.</li>
              </ol>
              {command && (
                <details className="text-white/55">
                  <summary className="cursor-pointer">Or install with one command</summary>
                  <div className="mt-1 flex gap-2 items-center">
                    <code className="flex-1 bg-white/10 px-1.5 py-1 rounded break-all">{command}</code>
                    <button className="px-2 py-1 rounded border border-white/20 hover:bg-white/10" onClick={() => { void navigator.clipboard?.writeText(command); setWaiting(true); }}>Copy</button>
                  </div>
                </details>
              )}
              {waiting && <div className="flex items-center gap-1.5 text-white/60"><Loader2 size={11} className="animate-spin" /> Waiting for ACE Music to start…</div>}
              {installer?.sha256 && <div className="text-[10px] text-white/30 break-all">SHA-256 {installer.sha256}</div>}
              <div className="flex gap-2">
                <input className={field} value={address} onChange={e => setAddress(e.target.value)} aria-label="ACE Music address" />
                <button className="px-2 rounded-lg border border-white/20 hover:bg-white/10 whitespace-nowrap" onClick={() => { void useAddress(); }}>Use address</button>
                <button className="px-2 rounded-lg border border-white/20 hover:bg-white/10 whitespace-nowrap flex items-center gap-1" onClick={() => { void look(); }}><RefreshCw size={11} /> Check again</button>
              </div>
            </div>
          )}
        </section>

        <section className="px-4 py-3 space-y-3">
          <div>
            <div className={label}>Describe the song</div>
            <textarea className={`${field} h-16 resize-y`} value={caption} onChange={e => setCaption(e.target.value)} maxLength={2000}
              placeholder="Gospel-soul ballad, warm Rhodes, brushed drums, choir swells, male lead with grit" />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <div className={label}>Lyrics</div>
              <label className="flex items-center gap-1 text-[11px] text-white/70"><input type="checkbox" checked={instrumental} onChange={e => setInstrumental(e.target.checked)} /> Instrumental</label>
            </div>
            {!instrumental && <textarea className={`${field} h-24 resize-y font-mono`} value={lyrics} onChange={e => setLyrics(e.target.value)} maxLength={8000}
              placeholder={'[Verse]\nYour words here\n\n[Chorus]\n…'} />}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div>
              <div className={label}>Length (s)</div>
              <input type="number" className={field} min={5} max={ACE_FLASH_MAX_SECONDS} value={duration} placeholder="auto"
                onChange={e => setDuration(e.target.value === '' ? '' : Math.max(1, Math.min(ACE_FLASH_MAX_SECONDS, Number(e.target.value))))} />
            </div>
            <div>
              <div className={label}>Tempo</div>
              <input type="number" className={field} min={30} max={300} value={bpm} disabled={lockTempo} onChange={e => setBpm(Number(e.target.value))} />
              <label className="flex items-center gap-1 text-[10px] text-white/60 mt-0.5"><input type="checkbox" checked={lockTempo} onChange={e => setLockTempo(e.target.checked)} /> Project tempo</label>
            </div>
            <div>
              <div className={label}>Key</div>
              <select className={field} value={keyscale} onChange={e => setKeyscale(e.target.value)}>
                {KEYS.map(k => <option key={k} value={k}>{k || 'Let it choose'}</option>)}
              </select>
            </div>
            <div>
              <div className={label}>Beats / bar</div>
              <select className={field} value={beatsPerBar} onChange={e => setBeatsPerBar(Number(e.target.value))}>
                {[2, 3, 4, 5, 6, 7].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div>
              <div className={label}>Seed</div>
              <input type="number" className={field} min={0} value={seed} placeholder="random" onChange={e => setSeed(e.target.value === '' ? '' : Math.max(0, Math.floor(Number(e.target.value))))} />
            </div>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-white/70"><input type="checkbox" checked={abc} onChange={e => setAbc(e.target.checked)} /> Write a score first (follows the form more closely)</label>
          {!lockTempo && bpm !== doc.bpm && <div className="text-[11px] text-amber-200/80">Takes at {bpm} BPM won't line up with this project's {doc.bpm} BPM grid.</div>}
          <div className="text-[10px] text-white/40">Don't ask for a real, named singer's voice — ACE Music's licence forbids imitating identifiable artists without consent.</div>

          <div className="flex items-center gap-2">
            {!running
              ? <button data-testid="ace-flash-generate" disabled={!canGo} onClick={() => { void generate(); }}
                  className="h-8 px-4 rounded-lg bg-[#8B5CFF] hover:bg-[#9d74ff] disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5"><Sparkles size={12} /> Generate</button>
              : <button onClick={stop} className="h-8 px-4 rounded-lg border border-white/25 hover:bg-white/10 text-xs flex items-center gap-1.5"><Square size={11} /> Stop</button>}
            {running && (
              <div className="flex-1">
                <div className="text-[11px] text-white/70 flex items-center gap-1.5"><Loader2 size={11} className="animate-spin" /> {status || 'Working…'}</div>
                {fraction != null && <div className="h-1 mt-1 rounded bg-white/10 overflow-hidden"><div className="h-full bg-[#D0BCFF] transition-all" style={{ width: `${Math.round(fraction * 100)}%` }} /></div>}
              </div>
            )}
          </div>
          {error && <div className="text-[11px] text-red-300">{error}</div>}
        </section>

        {takes.length > 0 && (
          <section className="px-4 pb-3 space-y-2">
            <div className={label}>Takes</div>
            {takes.map(t => (
              <div key={t.sessionId} className="rounded-xl border border-white/10 bg-white/[0.03] p-2 space-y-1.5">
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="font-medium truncate">{t.label}</span>
                  <span className="text-white/40">{t.seconds ? `${t.seconds.toFixed(1)} s` : ''}{t.seed != null ? ` · seed ${t.seed}` : ''}</span>
                </div>
                <audio controls src={t.url} className="w-full h-8" />
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <button disabled={t.added} onClick={() => { void add(t); }} className="h-7 px-2.5 rounded-lg bg-[#8B5CFF]/80 hover:bg-[#8B5CFF] disabled:opacity-50 flex items-center gap-1">
                    <Plus size={11} /> {t.added ? 'On the timeline' : 'Add to timeline'}</button>
                  <button onClick={() => download(t)} className="h-7 px-2.5 rounded-lg border border-white/20 hover:bg-white/10 flex items-center gap-1"><Download size={11} /> WAV</button>
                  <span className="ml-auto flex items-center gap-1 text-white/60">
                    Retake from
                    <input type="number" min={0} max={Math.max(0, Math.floor(t.seconds))} className="w-14 rounded border border-white/15 bg-[#171020] px-1 py-0.5 text-white"
                      value={retakeAt[t.sessionId] ?? Math.round(t.seconds / 2)} onChange={e => setRetakeAt(cur => ({ ...cur, [t.sessionId]: Math.max(0, Number(e.target.value)) }))} /> s
                    <button disabled={running || !ready} onClick={() => { void retake(t); }} className="h-7 px-2 rounded-lg border border-white/20 hover:bg-white/10 disabled:opacity-40 flex items-center gap-1"><RefreshCw size={11} /> Retake</button>
                  </span>
                </div>
              </div>
            ))}
          </section>
        )}

        <footer className="px-4 py-2 border-t border-white/10 text-[10px] text-white/45 flex items-center gap-1">
          Generated with <a href={ACE_FLASH_ATTRIBUTION_URL} target="_blank" rel="noreferrer" className="underline text-white/70 flex items-center gap-0.5">ACE Music <ExternalLink size={9} /></a>
          <span className="ml-auto">Audio stays on this device until you add it.</span>
        </footer>
      </div>
    </div>
  );
}
