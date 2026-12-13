// The dedicated Mixer page — a real console with Bitwig/Studio One structural parity: EVERY
// channel (each pad, each bus, each arrangement track, each FX return) carries its own insert
// chain and aux-send knobs, not just the buses. Pick a channel to open its slots in the
// resizable editor below; its inserts come from the whole device library (fx/devices.ts).
//
// The signal truth is the doc — pad.inserts/sends, arrangeTrack.inserts/sends,
// mixer.groups[].inserts/sends, mixer.sendBuses[] — and BeatsEngine reconciles the live graph,
// so a bounce prints the same board. The visual language of the strips is unchanged.

import React, { useRef, useState } from 'react';
import { GripHorizontal } from 'lucide-react';
import type { GrooveDoc, PadConfig, ArrangeTrack } from '../../../../services/melos/beats/grooveDoc';
import { GROUP_NAMES, defaultSendBuses } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import MeterBridge from '../../../shared/MeterBridge';
import MusicCouncilPanel from '../../council/MusicCouncilPanel';
import { defaultSpectra, bandId, type SpectraState } from '../../../../services/melos/beats/fx/spectraEq';
import type { ApplyAction } from '../../../../services/melos/council/musicCouncilTypes';
import type { FxInstance, FxNode } from '../../../../services/melos/beats/fx/devices';
import { ChannelStrip } from '../shared/ChannelStrip';
import { FxRack } from '../project/FxRack';
import { GROUP_COLORS, PLAYHEAD, SELECT, SURFACE, SURFACE_RAISED, slabPanel } from '../theme';
import { PanelTitle } from '../machine/PanelTitle';
import { deviceByType } from '../../../../services/melos/beats/fx/devices';
import { MasterSection } from './MasterSection';
import { useStudioPrefs, setStudioPref } from '../shared/studioPrefs';
import { Knob } from '../shared/Knob';
import { spatialFromTrack } from '../../../../services/audio/immersive/ImmersiveBus';
import { sourceForInstrument } from '../../../../services/melos/beats/fx/recordingChains';
import { inModelMicSource } from '../../../../services/melos/beats/fx/inModelMic';
import { RECORDING_TEMPLATES, applyRecordingTemplate, recordingSource } from '../../../../services/melos/beats/fx/presetRecording';

/** 3D placement on a track strip (immersive mix on): direction, height, distance. */
const SpatialKnobs: React.FC<{ t: ArrangeTrack; onSet: (k: 'az' | 'el' | 'dist', v: number | undefined) => void }> = ({ t, onSet }) => {
  const sp = spatialFromTrack(t);
  const dir = (v: number) => (Math.abs(v) < 1 ? 'front' : Math.abs(v) >= 179 ? 'behind' : `${Math.round(Math.abs(v))}° ${v > 0 ? 'R' : 'L'}`);
  return (
    <div className="flex flex-col items-center gap-1 pt-0.5" onPointerDown={(e) => e.stopPropagation()}>
      <Knob label="Dir" value={-(sp.az ?? 0)} min={-180} max={180} defaultValue={0} color="#FFD166" size={18}
        format={dir} onChange={(v) => onSet('az', -v)} />
      <Knob label="Hgt" value={sp.el ?? 0} min={-30} max={90} defaultValue={0} color="#FFD166" size={18}
        format={(v) => `${Math.round(v)}°`} onChange={(v) => onSet('el', v)} />
      <Knob label="Dist" value={sp.dist ?? 2} min={0.5} max={30} defaultValue={2} color="#FFD166" size={18}
        format={(v) => `${v.toFixed(1)} m`} onChange={(v) => onSet('dist', v)} />
    </div>
  );
};

const GROUP_LABELS = ['Bus A', 'Bus B', 'Bus C', 'Bus D'];
const SEND_COLORS = ['#06D6A0', '#00DAF3'];

interface MixerViewProps {
  doc: GrooveDoc;
  meters: { groups: number[]; master: number; sends: number[] };
  limiterReduction: number;
  selectedPad: number;
  onSelectPad: (i: number) => void;
  onMutate: (fn: (d: GrooveDoc) => void) => void;
  /** Double-click a channel header: instrument → its window; synth/sample pad → its controls in
   *  MEKA; audio track → the Timeline where its clips/waveform live. */
  onOpenInstrument?: (trackId: string) => void;
  onFocusPad?: (padIdx: number) => void;
  onFocusTrack?: (trackId: string) => void;
}

/** What's open in the editor. Master isn't here — its full chain lives in the Project view. */
type Sel =
  | { kind: 'pad'; id: number }
  | { kind: 'group'; id: number }
  | { kind: 'track'; id: string }
  | { kind: 'send'; id: number };


export const MixerView: React.FC<MixerViewProps> = ({ doc, meters, limiterReduction, selectedPad, onSelectPad, onMutate, onOpenInstrument, onFocusPad, onFocusTrack }) => {
  const [sel, setSel] = useState<Sel>({ kind: 'group', id: 0 });
  const [tab, setTab] = useState<'inserts' | 'sends'>('inserts');
  const [panelH, setPanelH] = useState(240);
  const [recNote, setRecNote] = useState<string | null>(null);
  const resize = useRef<{ y: number; h: number } | null>(null);
  const sendBuses = doc.mixer.sendBuses ?? defaultSendBuses();
  const eng = BeatsEngine.get();
  const visibleTracks = doc.arrangement.filter((t) => !t.padOwned && (!t.folderId || !doc.arrangement.find((f) => f.id === t.folderId)?.collapsed));

  const prefs = useStudioPrefs();
  /** A Timeline folder's meter: the loudest of its child tracks. */
  const folderMeter = (folderId: string) => doc.arrangement.reduce((m, t) => (t.folderId === folderId ? Math.max(m, eng.trackMeter(t.id)) : m), 0);
  const selKey = `${sel.kind}:${sel.id}`;
  const isSel = (kind: Sel['kind'], id: number | string) => sel.kind === kind && sel.id === id;

  // ── read/write the selected channel's inserts + sends, wherever they live ──
  const findTrack = (d: GrooveDoc, id: string) => d.arrangement.find((t) => t.id === id);
  const getInserts = (): FxInstance[] => {
    if (sel.kind === 'pad') return doc.kit[sel.id]?.inserts ?? [];
    if (sel.kind === 'group') return doc.mixer.groups[sel.id]?.inserts ?? [];
    if (sel.kind === 'track') return findTrack(doc, sel.id)?.inserts ?? [];
    return sendBuses[sel.id]?.inserts ?? [];
  };
  const setInserts = (next: FxInstance[]) => onMutate((d) => {
    if (sel.kind === 'pad') { const p = d.kit[sel.id]; if (p) p.inserts = next; }
    else if (sel.kind === 'group') { d.mixer.groups[sel.id].inserts = next; }
    else if (sel.kind === 'track') { const t = findTrack(d, sel.id); if (t) t.inserts = next; }
    else { if (!d.mixer.sendBuses) d.mixer.sendBuses = defaultSendBuses(); d.mixer.sendBuses[sel.id] = { ...d.mixer.sendBuses[sel.id], inserts: next }; }
  });
  const insertNodeOf = (id: string): FxNode | undefined => {
    if (sel.kind === 'pad') return eng.padInsertNode(sel.id, id);
    if (sel.kind === 'group') return eng.groupInsertNode(sel.id, id);
    if (sel.kind === 'track') return eng.trackInsertNode(sel.id, id);
    return eng.sendInsertNode(sel.id, id);
  };
  const insertReductionOf = (id: string): number => {
    if (sel.kind === 'pad') return eng.padInsertReduction(sel.id, id);
    if (sel.kind === 'group') return eng.groupInsertReduction(sel.id, id);
    if (sel.kind === 'track') return eng.trackInsertReduction(sel.id, id);
    return eng.sendInsertReduction(sel.id, id);
  };
  const setSendLevel = (sendIdx: number, level: number) => onMutate((d) => {
    if (sel.kind === 'pad') { const p = d.kit[sel.id]; if (p) { const s = [...(p.sends ?? [0, 0])]; s[sendIdx] = level; p.sends = s; } }
    else if (sel.kind === 'group') { const g = d.mixer.groups[sel.id]; const s = [...(g.sends ?? [0, 0])]; s[sendIdx] = level; g.sends = s; }
    else if (sel.kind === 'track') { const t = findTrack(d, sel.id); if (t) { const s = [...(t.sends ?? [0, 0])]; s[sendIdx] = level; t.sends = s; } }
  });
  const getSends = (): number[] => {
    if (sel.kind === 'pad') return doc.kit[sel.id]?.sends ?? [];
    if (sel.kind === 'group') return doc.mixer.groups[sel.id]?.sends ?? [];
    if (sel.kind === 'track') return findTrack(doc, sel.id)?.sends ?? [];
    return [];
  };

  const selColor = sel.kind === 'group' ? GROUP_COLORS[sel.id] : sel.kind === 'send' ? SEND_COLORS[sel.id]
    : sel.kind === 'track' ? PLAYHEAD : (doc.kit[sel.id as number]?.color || '#D0BCFF');
  const selName = sel.kind === 'group' ? GROUP_LABELS[sel.id] : sel.kind === 'send' ? `${sendBuses[sel.id]?.name} return`
    : sel.kind === 'track' ? (findTrack(doc, sel.id)?.name ?? 'Track') : (doc.kit[sel.id as number]?.name ?? 'Pad');

  // The vertical send column beside each channel's fader — scales to any number of buses.
  const sendsFor = (sends: number[], write: (sendIdx: number, v: number) => void) =>
    sendBuses.map((b, s) => ({
      label: b.name.replace('FX ', 'S'),
      color: SEND_COLORS[s] ?? '#D0BCFF',
      value: sends[s] ?? 0,
      onChange: (v: number) => write(s, v),
    }));

  const onResizeDown = (e: React.PointerEvent) => { resize.current = { y: e.clientY, h: panelH }; (e.target as HTMLElement).setPointerCapture(e.pointerId); };
  const onResizeMove = (e: React.PointerEvent) => { const r = resize.current; if (r) setPanelH(Math.max(120, Math.min(560, r.h + (r.y - e.clientY)))); };

  // MEKA as one folder strip: the fader moves every pad together (relative, like a Timeline folder),
  // M/S switch them all, the meter shows the loudest pad.
  const livePads = doc.kit.map((pad, i) => ({ pad, i })).filter(({ pad }) => !pad.empty);
  const mekaMean = livePads.length ? livePads.reduce((a, { pad }) => a + pad.gainDb, 0) / livePads.length : 0;
  const mekaAllMuted = livePads.length > 0 && livePads.every(({ pad }) => pad.mute);
  const mekaAnySolo = livePads.some(({ pad }) => pad.solo);
  const mekaMeter = livePads.reduce((m, { i }) => Math.max(m, eng.padMeter(i)), 0);
  /** Insert slots as the strip lists them (device label, on/off). */
  const slotsOf = (list?: FxInstance[]) => (list ?? []).map((f) => ({ name: deviceByType(f.type)?.label ?? f.type, on: f.on }));
  const sectionRule = <div className="w-px bg-white/[0.16] flex-none" />;
  const showBtn = (on: boolean) => on ? { color: '#D0BCFF', background: 'rgba(208,188,255,0.15)' } : { color: 'rgba(255,255,255,0.4)' };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* ── SHOW bar: which channel sections the console shows (Bitwig mixer's section toggles) ── */}
      <div className="flex items-center gap-3 px-4 h-10 border-b border-white/10 flex-none text-[10px] overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
        <span className="text-[8.5px] uppercase tracking-[0.18em] text-white/30 font-semibold shrink-0">Show</span>
        <div className="flex items-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] p-0.5 shrink-0" title="MEKA pads: every pad, one folder strip, or hidden">
          <span className="px-2 text-white/50 font-semibold">MEKA</span>
          {([['open', 'All pads'], ['folded', 'Folded'], ['hidden', 'Hidden']] as const).map(([m, label]) => (
            <button key={m} onClick={() => setStudioPref('meka', m)} className="h-6 px-2 rounded-md transition-colors" style={showBtn(prefs.meka === m)}>{label}</button>
          ))}
        </div>
        <div className="flex items-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] p-0.5 shrink-0">
          <button onClick={() => setStudioPref('mixerTracks', !prefs.mixerTracks)} className="h-6 px-2 rounded-md" style={showBtn(prefs.mixerTracks)}>Tracks</button>
          <button onClick={() => setStudioPref('mixerBuses', !prefs.mixerBuses)} className="h-6 px-2 rounded-md" style={showBtn(prefs.mixerBuses)}>Buses</button>
          <button onClick={() => setStudioPref('mixerReturns', !prefs.mixerReturns)} className="h-6 px-2 rounded-md" style={showBtn(prefs.mixerReturns)}>Returns</button>
        </div>
        {sectionRule}
        <label className="flex items-center gap-1.5 shrink-0" title="Set up the mics on every recorded instrument at once. Your own devices stay; synths are left alone.">
          <span className="text-[8.5px] uppercase tracking-[0.18em] text-white/30 font-semibold">Recording</span>
          <select
            value=""
            disabled={!doc.arrangement.some((t) => t.kind === 'instrument' && recordingSource(t) !== null)}
            onChange={(e) => {
              const tpl = RECORDING_TEMPLATES.find((t) => t.id === e.target.value);
              if (!tpl) return;
              let n = 0;
              onMutate((d) => { n = applyRecordingTemplate(d.arrangement, tpl.id); });
              setRecNote(`${tpl.name}: ${n} track${n === 1 ? '' : 's'}. ${tpl.note}`);
            }}
            className="h-6 rounded-md border border-white/10 bg-white/[0.04] px-1.5 text-white/70 disabled:opacity-40"
          >
            <option value="" disabled>Template…</option>
            {RECORDING_TEMPLATES.map((t) => <option key={t.id} value={t.id} title={t.note}>{t.name}</option>)}
          </select>
        </label>
        {recNote && <span className="text-white/45 shrink-0 max-w-[420px] truncate" title={recNote}>{recNote}</span>}
        <span className="flex-1" />
        <span className="text-white/25 shrink-0 hidden lg:inline">click a strip to open its devices below · double-click to open its sound</span>
      </div>

      {/* Full Meter Bridge and the Council open above the console only when asked for. */}
      {(prefs.mixerBridgeOpen || prefs.mixerCouncil) && (
        <div className="flex-none max-h-[46vh] overflow-auto px-4 pt-3 border-b border-white/10">
          {prefs.mixerBridgeOpen && <div className={`${slabPanel} p-3 mb-3`}><MeterBridge tap={() => eng.masterMeterTap()} /></div>}
          {prefs.mixerCouncil && <div className="mb-3"><MusicCouncilPanel tap={() => eng.masterMeterTap()} onApply={(a: ApplyAction) => onMutate((d) => {
            if (a.kind === 'eq') {
              const cur = d.mixer.master.eq as unknown as SpectraState | undefined;
              const eq: SpectraState = cur && Array.isArray(cur.bands) ? cur : defaultSpectra();
              eq.on = true;
              eq.bands = [...eq.bands, { id: bandId(), freq: a.freq, gain: a.gainDb, q: a.q ?? 1, type: 'bell', on: true }];
              d.mixer.master.eq = eq as unknown as Record<string, unknown>;
            } else if (a.kind === 'loudness') {
              d.mixer.master.gainDb = (d.mixer.master.gainDb || 0) + a.trimDb;
            }
          })} /></div>}
        </div>
      )}

      <div className="flex-1 min-h-0 flex gap-3 p-3">
      <div className="flex-1 min-w-0 overflow-auto">
        <div className="rounded-[20px] border border-white/10 p-3 inline-flex flex-col gap-2.5 min-w-full min-h-full" style={{ background: SURFACE }}>
        <PanelTitle n={1}>Console</PanelTitle>
        <div className="inline-flex gap-2 items-stretch">

          {/* MEKA — every pad a channel, or one folder strip */}
          {prefs.meka === 'folded' && livePads.length > 0 && (
            <>
              <div className="rounded-[10px] cursor-pointer" onDoubleClick={() => setStudioPref('meka', 'open')} title="MEKA folder — double-click to unfold every pad">
                <ChannelStrip
                  tall
                  label="MEKA" color="#D0BCFF" routeTag={`${livePads.length} pads`}
                  gainDb={Math.round(mekaMean * 10) / 10} mute={mekaAllMuted} solo={mekaAnySolo}
                  meter={mekaMeter} meterColor="#D0BCFF"
                  onGain={(db) => onMutate((d) => { const delta = db - mekaMean; for (const pad of d.kit) if (!pad.empty) pad.gainDb = Math.max(-60, Math.min(12, pad.gainDb + delta)); })}
                  onMute={() => onMutate((d) => { for (const pad of d.kit) if (!pad.empty) pad.mute = !mekaAllMuted; })}
                  onSolo={() => onMutate((d) => { for (const pad of d.kit) if (!pad.empty) pad.solo = !mekaAnySolo; })}
                >
                  <button onClick={(e) => { e.stopPropagation(); setStudioPref('meka', 'open'); }} className="text-[8px] font-bold px-1 rounded mx-auto text-[#D0BCFF] border border-[#D0BCFF]/40">UNFOLD</button>
                </ChannelStrip>
              </div>
              {sectionRule}
            </>
          )}
          {prefs.meka === 'open' && livePads.length > 0 && (
            <>
              <div className="flex gap-1.5">
                {/* The folder's spine — click to fold MEKA to one strip (same as the Timeline). */}
                <button onClick={() => setStudioPref('meka', 'folded')} title="Fold MEKA to one strip"
                  className="w-5 flex-none rounded-[8px] border border-[#D0BCFF]/30 bg-[#D0BCFF]/[0.06] text-[#D0BCFF] text-[8px] font-bold tracking-[0.2em] flex items-center justify-center hover:bg-[#D0BCFF]/15"
                  style={{ writingMode: 'vertical-rl' }}>MEKA ◂</button>
                {livePads.map(({ pad, i }) => (
              <div
                key={pad.id}
                onPointerDown={() => { onSelectPad(i); setSel({ kind: 'pad', id: i }); }}
                onDoubleClick={() => {
                  // Instrument pad → its window; a synth/sample pad → its sound controls in MEKA.
                  if (pad.source === 'instrument' && pad.instrumentTrackId) onOpenInstrument?.(pad.instrumentTrackId);
                  else onFocusPad?.(i);
                }}
                className="rounded-[10px] cursor-pointer"
                title="Double-click to edit this channel's sound"
                style={isSel('pad', i) ? { outline: `1px solid ${SELECT}`, outlineOffset: 1 } : i === selectedPad ? { outline: '1px solid rgba(212,0,85,0.35)', outlineOffset: 1 } : undefined}
              >
                <ChannelStrip
                  tall
                  label={pad.name}
                  color={pad.color !== '#F5F0FA' ? pad.color : undefined}
                  routeTag={GROUP_NAMES[pad.group]}
                  gainDb={pad.gainDb}
                  pan={pad.pan}
                  mute={!!pad.mute}
                  meter={eng.padMeter(i)}
                  inserts={slotsOf(pad.inserts)} onInsertsClick={() => { onSelectPad(i); setSel({ kind: 'pad', id: i }); setTab('inserts'); }}
                  sends={sendsFor(pad.sends ?? [], (s, v) => onMutate((d) => { const p = d.kit[i]; if (p) { const arr = [...(p.sends ?? [])]; arr[s] = v; p.sends = arr; } }))}
                  onGain={(db) => onMutate((d) => { const p = d.kit[i]; if (p) p.gainDb = db; })}
                  onPan={(v) => onMutate((d) => { const p = d.kit[i]; if (p) p.pan = v; })}
                  onMute={() => onMutate((d) => { const p = d.kit[i]; if (p) p.mute = !p.mute; })}
                >
                  {/* Step-FX switch — mirrors Glass; the master bypass for this pad's step effects. */}
                  {(pad.stepFx?.length ?? 0) > 0 && (
                    <button
                      onClick={(e) => { e.stopPropagation(); onMutate((d) => { const p = d.kit[i]; if (p) p.stepFxOn = p.stepFxOn === false; }); }}
                      className="text-[6.5px] font-bold px-1 rounded mx-auto border"
                      style={pad.stepFxOn !== false ? { color: SELECT, borderColor: `${SELECT}66` } : { color: 'rgba(255,255,255,0.3)', borderColor: 'rgba(255,255,255,0.15)' }}
                      title="Step FX on/off — edit in Glass"
                    >STEP {pad.stepFxOn !== false ? 'ON' : 'OFF'}</button>
                  )}
                </ChannelStrip>
              </div>
                ))}
              </div>
              {sectionRule}
            </>
          )}

          {/* arrangement tracks — each a channel with sends + inserts. padOwned instrument
              tracks are already the PAD strip; showing them twice gave every pad instrument two
              mixer channels. Timeline folders keep their fold here. */}
          {prefs.mixerTracks && visibleTracks.length > 0 && (
            <>
          <div className="flex gap-1.5">
            {visibleTracks.map((t) => (
              <div
                key={t.id}
                onPointerDown={() => !t.foreign && setSel({ kind: 'track', id: t.id })}
                onDoubleClick={() => {
                  if (t.foreign) return;
                  // Instrument track → its window; audio track → the Timeline (its clips/waveform).
                  if (t.kind === 'instrument') onOpenInstrument?.(t.id);
                  else onFocusTrack?.(t.id);
                }}
                className="rounded-[10px] cursor-pointer"
                title={t.foreign ? undefined : 'Double-click to open this track'}
                style={isSel('track', t.id) ? { outline: `1px solid ${SELECT}`, outlineOffset: 1 } : undefined}
              >
                <ChannelStrip
                  tall
                  label={t.name} color={t.isFolder ? t.color : t.kind === 'audio' ? PLAYHEAD : '#B84DFF'} routeTag={t.isFolder ? (t.collapsed ? 'FOLDED' : 'GROUP') : undefined} gainDb={t.gainDb} pan={t.pan} mute={t.mute} solo={t.solo}
                  meter={t.isFolder ? folderMeter(t.id) : eng.trackMeter(t.id)} dimmed={!!t.foreign}
                  inserts={t.foreign ? undefined : slotsOf(t.inserts)} onInsertsClick={() => { setSel({ kind: 'track', id: t.id }); setTab('inserts'); }}
                  sends={t.foreign ? undefined : sendsFor(t.sends ?? [], (s, v) => onMutate((d) => { const x = findTrack(d, t.id); if (x) { const arr = [...(x.sends ?? [])]; arr[s] = v; x.sends = arr; } }))}
                  onGain={t.foreign ? undefined : (db) => onMutate((d) => { const x = findTrack(d, t.id); if (!x) return; if (x.isFolder) { const delta = db - x.gainDb; for (const child of d.arrangement) if (child.folderId === x.id) child.gainDb = Math.max(-60, Math.min(12, child.gainDb + delta)); } x.gainDb = db; })}
                  onPan={t.foreign || (doc.mixer.master.immersive?.on && !t.isFolder) ? undefined : (v) => onMutate((d) => { const x = findTrack(d, t.id); if (x) x.pan = v; })}
                  onMute={t.foreign ? undefined : () => onMutate((d) => { const x = findTrack(d, t.id); if (!x) return; const next = !x.mute; x.mute = next; if (x.isFolder) for (const child of d.arrangement) if (child.folderId === x.id) child.mute = next; })}
                  onSolo={t.foreign ? undefined : () => onMutate((d) => { const x = findTrack(d, t.id); if (!x) return; const next = !x.solo; x.solo = next; if (x.isFolder) for (const child of d.arrangement) if (child.folderId === x.id) child.solo = next; })}
                >
                  {t.isFolder && (
                    <button onClick={(e) => { e.stopPropagation(); onMutate((d) => { const x = findTrack(d, t.id); if (x) x.collapsed = !x.collapsed; }); }}
                      className="text-[7px] font-bold px-1 rounded mx-auto border" style={{ color: t.color, borderColor: `${t.color}66` }}
                    >{t.collapsed ? 'UNFOLD' : 'FOLD'}</button>
                  )}
                  {doc.mixer.master.immersive?.on && !t.foreign && !t.isFolder && (
                    <SpatialKnobs t={t} onSet={(k, v) => onMutate((d) => { const x = findTrack(d, t.id); if (x) x.spatial = { ...(x.spatial ?? {}), [k]: v }; })} />
                  )}
                  {!t.foreign && (t.inserts?.filter((f) => f.on).length ?? 0) > 0 && (
                    <span className="text-[7px] px-1 rounded mx-auto text-[#00DAF3] border border-[#00DAF3]/40">{t.inserts!.filter((f) => f.on).length} FX</span>
                  )}
                </ChannelStrip>
              </div>
            ))}
          </div>
          {sectionRule}
            </>
          )}

          {/* group buses */}
          {prefs.mixerBuses && (
            <>
          <div className="flex gap-1.5">
            {doc.mixer.groups.map((g, i) => (
              <div key={GROUP_LABELS[i]} onPointerDown={() => setSel({ kind: 'group', id: i })} className="rounded-[10px]" style={isSel('group', i) ? { outline: `1px solid ${SELECT}`, outlineOffset: 1 } : undefined}>
                <ChannelStrip
                  tall
                  label={GROUP_LABELS[i]} color={GROUP_COLORS[i]} gainDb={g.gainDb} mute={g.mute} solo={g.solo}
                  meter={meters.groups[i] || 0} meterColor={GROUP_COLORS[i]}
                  inserts={slotsOf(g.inserts)} onInsertsClick={() => { setSel({ kind: 'group', id: i }); setTab('inserts'); }}
                  sends={sendsFor(g.sends ?? [], (s, v) => onMutate((d) => { const arr = [...(d.mixer.groups[i].sends ?? [])]; arr[s] = v; d.mixer.groups[i].sends = arr; }))}
                  onGain={(db) => onMutate((d) => { d.mixer.groups[i].gainDb = db; })}
                  onMute={() => onMutate((d) => { d.mixer.groups[i].mute = !d.mixer.groups[i].mute; })}
                  onSolo={() => onMutate((d) => { d.mixer.groups[i].solo = !d.mixer.groups[i].solo; })}
                >
                </ChannelStrip>
              </div>
            ))}
          </div>
          {sectionRule}
            </>
          )}

          {/* FX return buses */}
          {prefs.mixerReturns && (
          <div className="flex gap-1.5">
            {sendBuses.map((b, i) => (
              <div key={i} onPointerDown={() => setSel({ kind: 'send', id: i })} className="rounded-[10px]" style={isSel('send', i) ? { outline: `1px solid ${SELECT}`, outlineOffset: 1 } : undefined}>
                <ChannelStrip
                  tall
                  label={b.name} color={SEND_COLORS[i]} routeTag="return" gainDb={b.gainDb}
                  meter={meters.sends?.[i] || 0} meterColor={SEND_COLORS[i]}
                  inserts={slotsOf(b.inserts)} onInsertsClick={() => { setSel({ kind: 'send', id: i }); setTab('inserts'); }}
                  onGain={(db) => onMutate((d) => { if (!d.mixer.sendBuses) d.mixer.sendBuses = defaultSendBuses(); d.mixer.sendBuses[i] = { ...d.mixer.sendBuses[i], gainDb: db }; })}
                >
                </ChannelStrip>
              </div>
            ))}
          </div>
          )}
        </div>
        </div>
      </div>

      {/* Master — pinned right, never scrolled away. */}
      <MasterSection
        doc={doc}
        meter={meters.master}
        limiterReduction={limiterReduction}
        onMutate={onMutate}
        onToggleBridge={() => setStudioPref('mixerBridgeOpen', !prefs.mixerBridgeOpen)}
      />
      </div>

      {/* ── Resizable channel editor — inserts + sends for the selected channel ── */}
      <div className="flex-none mx-3 mb-3 rounded-[20px] border border-white/10 overflow-hidden" style={{ height: panelH, background: SURFACE_RAISED }}>
        <div
          className="h-4 flex items-center justify-center cursor-ns-resize touch-none"
          onPointerDown={onResizeDown} onPointerMove={onResizeMove} onPointerUp={() => { resize.current = null; }}
        ><GripHorizontal size={13} className="text-white/25" /></div>
        <div className="px-4 pb-4 h-[calc(100%-16px)] overflow-auto">
          <div className="flex items-center gap-2 mb-2">
            <PanelTitle n={3}>Channel</PanelTitle>
            <span className="w-2.5 h-2.5 rounded-full ml-1" style={{ background: selColor }} />
            <span className="text-[12px] font-bold text-white">{selName}</span>
            <div className="flex gap-1 ml-2">
              <button onClick={() => setTab('inserts')} className="h-6 px-2.5 rounded-lg text-[10px] font-bold border"
                style={tab === 'inserts' ? { color: '#fff', borderColor: 'rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.08)' } : { color: 'rgba(255,255,255,0.4)', borderColor: 'rgba(255,255,255,0.12)' }}
              >Inserts</button>
              {sel.kind !== 'send' && (
                <button onClick={() => setTab('sends')} className="h-6 px-2.5 rounded-lg text-[10px] font-bold border"
                  style={tab === 'sends' ? { color: '#fff', borderColor: 'rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.08)' } : { color: 'rgba(255,255,255,0.4)', borderColor: 'rgba(255,255,255,0.12)' }}
                >Sends</button>
              )}
            </div>
            <span className="text-[9px] text-white/30 ml-auto">
              {sel.kind === 'send' ? 'the return the sends feed — usually a reverb or delay' : 'runs in this channel · prints in the bounce'}
            </span>
          </div>

          {tab === 'inserts' || sel.kind === 'send' ? (
            <FxRack
              key={selKey}
              horizontal
              instances={getInserts()}
              onChange={setInserts}
              accent={selColor}
              reductionOf={insertReductionOf}
              nodeOf={insertNodeOf}
              recordingSource={sel.kind === 'track' ? (() => { const t = findTrack(doc, sel.id); return inModelMicSource(t?.instrument) ?? sourceForInstrument(t?.instrument?.type, `${t?.instrument?.presetName ?? ''} ${t?.name ?? ''}`); })() : sel.kind === 'pad' ? sourceForInstrument(undefined, doc.kit[sel.id]?.name) : undefined}
              recordingInModel={sel.kind === 'track' && inModelMicSource(findTrack(doc, sel.id)?.instrument) !== null}
              emptyHint={sel.kind === 'send' ? 'Add a Reverb or Delay — this is what the sends land in.' : 'Add inserts to this channel — EQ, comp, saturation, amp rack, Pristine…'}
            />
          ) : (
            <div className="max-w-[420px]">
              <span className="text-[10px] font-extrabold tracking-[0.18em] uppercase text-white/35">Sends</span>
              <div className="mt-2 flex flex-col gap-3">
                {sendBuses.map((b, s) => {
                  const level = getSends()[s] ?? 0;
                  return (
                    <div key={s} className="flex items-center gap-2.5">
                      <span className="w-11 text-[10px] font-bold" style={{ color: SEND_COLORS[s] }}>{b.name}</span>
                      <input type="range" min={0} max={1.5} step={0.01} value={level}
                        onChange={(e) => setSendLevel(s, Number(e.target.value))} className="flex-1 accent-[#06D6A0]"
                        aria-label={`${selName} send to ${b.name}`} />
                      <span className="font-mono text-[9px] text-white/50 w-12 text-right">{level < 0.001 ? 'off' : `${(20 * Math.log10(level)).toFixed(1)} dB`}</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-[9px] text-white/25">Post-insert sends feed the FX 1 / FX 2 return buses — pick a return to give it a reverb or delay.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
