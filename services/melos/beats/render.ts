// Melos Beats — the offline bounce. Builds the IDENTICAL graph over an OfflineAudioContext
// (graph.ts is context-agnostic by construction) and enumerates every event through the same
// scheduler code path as live playback, with a SEEDED rng so probability steps render
// deterministically — render the same groove twice, get byte-identical files (quality gate #1).
// Pattern: components/spatialMixer/useSpatialAudioEngine.ts:185 renderMixToBlob.

import type { GrooveDoc } from './grooveDoc';
import { songTime } from './tempoMap';
import { isMessageTarget, laneValueAt } from './automation';
import type { ParamLock } from '../arp';
import { AutomationPlayer, applyMessage } from './engine/automationPlayer';
import { buildGraph } from './engine/graph';
import { MasteringChain, type MasteringState } from './fx/mastering';
import { FxChainHost } from './fx/devices';
import { airwindowsSettled } from './fx/airwindows';
import { VoiceBank } from './engine/voices';
import { StepScheduler, seededRng } from './engine/scheduler';
import { startAudioClipSource } from './engine/clips';
import { Instrument } from './engine/InstrumentHost';
import { applyPatch, deserializePatch } from '../instruments/onda/patch';
import { deserializeKeraProgram, type SerializedKeraProgram } from '../instruments/kera/persist';
import { trackNotesForRender } from './noteFx';
import { ModulationPlayer } from './engine/modulationPlayer';
import { overlayPadHit } from './modulators';
import { encodeWav } from '../../audio/wavEncode';
import { uploadFile } from '../../backendService';
import { auth } from '../../firebase';
import { MUSIC_ENGINE_BRAND } from '../../tela/telaBrand';

const SAMPLE_RATE = 48000;
const TAIL_SEC = 2; // let releases/reverbs ring out past the last step

export interface RenderResult {
  blob: Blob;
  buffer: AudioBuffer;
  seconds: number;
  /** Instrument tracks that could not be rendered (engine failed to load). Normally 0. */
  skippedInstruments: number;
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** An arp step's parameter locks, on the engine's own frames: set for the note, then back. */
function printLocks(inst: Instrument, track: GrooveDoc['arrangement'][number], locks: ParamLock[], onFrame: number, offFrame: number): void {
  const params = (track.instrument?.patch as { params?: Record<number, number> } | undefined)?.params;
  inst.paramsAt(onFrame, locks.map((l) => [l.paramId, l.value]));
  inst.paramsAt(offFrame, locks.map((l) => [l.paramId, params?.[l.paramId] ?? 0]));
}

export async function renderGroove(
  doc: GrooveDoc,
  buffers: [string, AudioBuffer][],
  opts: { range: 'pattern' | 'song'; patternId?: string; loops?: number; bitDepth?: 16 | 24 } = { range: 'song' },
): Promise<RenderResult | null> {
  const spb = 60 / (doc.bpm || 120);
  // The bounce walks the same tempo track the transport does — a ritardando prints as one.
  const { tempo } = songTime(doc);
  let endBeats: number;
  if (opts.range === 'pattern') {
    const pattern = doc.patterns.find((p) => p.id === opts.patternId) || doc.patterns[0];
    if (!pattern) return null;
    endBeats = (pattern.length / 4) * Math.max(1, opts.loops ?? 2);
  } else {
    endBeats = Math.max(4, ...doc.arrangement.flatMap((t) => t.clips.map((c) => c.startBeats + c.lengthBeats)));
  }
  const seconds = tempo.beatToSec(endBeats) + TAIL_SEC;
  const offline = new OfflineAudioContext(2, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  const anchor = 0.05; // tiny lead-in so t=0 events get their attack ramp

  const graph = buildGraph(offline, 16);
  // Automation prints too: param lanes are scheduled on the offline graph below, so applyDoc
  // leaves the params they own alone.
  const automation = new AutomationPlayer();
  automation.refresh(doc);
  graph.applyDoc(doc, automation.automated);
  await graph.immersiveReady(); // the 3D room (if on) must exist before the first frame renders
  // The Pressing renders too — the bounce must sound like the room did (quality gate #1 again).
  // MasteringChain is context-agnostic (the Rust device, or its Web Audio fallback), so the
  // identical device rebuilds offline; airwindowsSettled below waits for it to come up.
  const masteringState = doc.mixer.master.mastering as unknown as MasteringState | undefined;
  if (masteringState?.on) {
    const chain = new MasteringChain(offline);
    chain.setState(masteringState);
    graph.setMasterChain(chain.input, chain.output);
    graph.setGlueOn(!!masteringState.glue);
  }
  // The mixer's inserts + aux sends print too — FxChainHost is context-agnostic, so the bounce
  // is the same board the live room heard (BeatsEngine.syncMixerFx, offline). Every channel.
  // Tempo-synced devices (Gater, Beatmasher) need the song's BPM before the chain builds.
  const fxHosts = new Map<string, FxChainHost>(); // `${scope}:${owner}` → host, for modulators
  const chain = (instances: Parameters<FxChainHost['setChain']>[0], scope = '') => {
    const h = new FxChainHost(offline);
    h.setTempo(doc.bpm || 120);
    h.setChain(instances);
    if (scope) fxHosts.set(scope, h);
    return h;
  };
  doc.kit.forEach((pad, i) => {
    const inserts = (pad.inserts ?? []).filter((f) => f.on);
    if (inserts.length) { const h = chain(pad.inserts ?? [], `pad:${i}`); graph.setPadInsert(i, h.input, h.output); }
    const sends = pad.sends ?? [];
    for (let s = 0; s < 2; s++) graph.setPadSend(i, s, sends[s] ?? 0);
  });
  for (const t of doc.arrangement) {
    // Audio AND instrument tracks print their inserts/sends (instrument tracks used to be skipped
    // here, so a synth's channel FX were heard live but missing from the bounce).
    if (t.kind !== 'audio' && t.kind !== 'instrument') continue;
    if (t.foreign) continue;
    graph.trackDestination(t); // ensure the strip exists before wiring its insert/sends
    const inserts = (t.inserts ?? []).filter((f) => f.on);
    if (inserts.length) { const h = chain(t.inserts ?? [], `track:${t.id}`); graph.setTrackInsert(t.id, h.input, h.output); }
    const sends = t.sends ?? [];
    for (let s = 0; s < 2; s++) graph.setTrackSend(t.id, s, sends[s] ?? 0);
  }
  doc.mixer.groups.forEach((ch, i) => {
    const inserts = (ch.inserts ?? []).filter((f) => f.on);
    if (inserts.length) { const h = chain(ch.inserts ?? [], `group:${i}`); graph.setGroupInsert(i, h.input, h.output); }
    const sends = ch.sends ?? [];
    for (let s = 0; s < 2; s++) graph.setGroupSend(i, s, sends[s] ?? 0);
  });
  (doc.mixer.sendBuses ?? []).forEach((b, s) => {
    graph.setSendReturnGain(s, b.gainDb ?? 0);
    const inserts = (b.inserts ?? []).filter((f) => f.on);
    if (inserts.length) { const h = chain(b.inserts ?? [], `send:${s}`); graph.setSendInsert(s, h.input, h.output); }
  });
  const voices = new VoiceBank(graph);
  for (const [key, buf] of buffers) voices.setBuffer(key, buf);

  // ── Instruments ───────────────────────────────────────────────────────────
  // Worklet nodes work in an OfflineAudioContext, but rendering outruns message delivery — so
  // every note is queued at an ABSOLUTE sample frame BEFORE startRendering(), and the engine's
  // own frame counter fires it. That's what pa_schedule_note_* exists for.
  // Tracks that back an instrument pad have no clips but must still be created — the pad sequencer
  // drives them (via the trigger() dep below), not the arranger.
  const padInstrumentTrackIds = new Set(
    doc.kit.filter((p) => p.source === 'instrument' && p.instrumentTrackId).map((p) => p.instrumentTrackId!),
  );
  const instrumentTracks = doc.arrangement.filter(
    (t) => t.kind === 'instrument' && !t.mute && !t.foreign &&
      (t.clips.some((c) => c.notes?.length) || padInstrumentTrackIds.has(t.id)),
  );
  const anySolo = doc.arrangement.some((t) => t.solo);
  const instByTrackId = new Map<string, Instrument>();
  // KERA tracks play sampled voices — their notes go through keraScheduleNote, not the synth path.
  const keraTrackIds = new Set<string>();
  let skippedInstruments = 0;

  for (const track of instrumentTracks) {
    if (anySolo && !track.solo) continue;
    // VOX clips print as whole rendered phrases (voxClips.ts, below), not through a synth voice
    if (track.instrument?.type === 'vox') continue;
    try {
      const inst = await Instrument.create(offline, {
        onError: (m) => console.warn('[beats] offline instrument error', track.name, m),
      });
      await inst.whenReady();
      inst.output.connect(graph.trackDestination(track));
      inst.setTempo(1 / spb);
      inst.trackId = track.id;
      if (track.position) inst.setSpatial({ position: track.position });
      if (track.instrument?.patch) {
        const tType = track.instrument.type;
        if (tType === 'modular') {
          // Chora Modular: the same compiled graph as live, so the bounce matches what was heard.
          const { deserializeModularPatch, applyModularPatch } = await import('../instruments/modular/host');
          const p = deserializeModularPatch(track.instrument.patch);
          if (p) applyModularPatch(inst, p);
        } else if (tType === 'vela' || tType === 'cantus' || tType === 'ison' || tType === 'pneuma') {
          const { deserializeVelaPatch, applyVelaPatch } = await import('../instruments/vela/patch');
          const p = deserializeVelaPatch(track.instrument.patch);
          if (p) applyVelaPatch(inst, p);
        } else if (tType === 'aura') {
          const { deserializeAuraPatch, applyAuraPatch } = await import('../instruments/aura/patch');
          const p = deserializeAuraPatch(track.instrument.patch);
          if (p) applyAuraPatch(inst, p);
        } else if (tType === 'volta') {
          const { deserializeVoltaPatch, applyVoltaPatch } = await import('../instruments/volta/patch');
          const p = deserializeVoltaPatch(track.instrument.patch);
          if (p) applyVoltaPatch(inst, p);
        } else if (tType === 'clavis') {
          const { deserializeClavisPatch, applyClavisPatch } = await import('../instruments/clavis/patch');
          const p = deserializeClavisPatch(track.instrument.patch);
          if (p) applyClavisPatch(inst, p);
        } else if (tType === 'klasma') {
          const { deserializeKlasmaPatch, applyKlasmaPatch } = await import('../instruments/klasma/patch');
          applyKlasmaPatch(inst, deserializeKlasmaPatch(track.instrument.patch));
        } else if (tType === 'elektra') {
          const { deserializeElektraPatch, applyElektraPatch } = await import('../instruments/elektra/patch');
          const p = deserializeElektraPatch(track.instrument.patch);
          if (p) applyElektraPatch(inst, p);
        } else if (tType === 'fulgur') {
          const { deserializeFulgurPatch, applyFulgurPatch } = await import('../instruments/fulgur/patch');
          const p = deserializeFulgurPatch(track.instrument.patch);
          if (p) applyFulgurPatch(inst, p);
        } else if (tType === 'gravis') {
          const { deserializeGravisPatch, applyGravisPatch } = await import('../instruments/gravis/patch');
          const p = deserializeGravisPatch(track.instrument.patch);
          if (p) applyGravisPatch(inst, p);
        } else if (tType === 'soma') {
          const { deserializeSomaPatch, applySomaPatch } = await import('../instruments/soma/patch');
          const p = deserializeSomaPatch(track.instrument.patch);
          if (p) applySomaPatch(inst, p);
        } else if (tType === 'lyra') {
          const { deserializeLyraPatch, applyLyraPatch } = await import('../instruments/lyra/patch');
          const p = deserializeLyraPatch(track.instrument.patch);
          if (p) applyLyraPatch(inst, p);
        } else if (tType === 'tonos') {
          const { deserializeTonosPatch, applyTonosPatch } = await import('../instruments/tonos/patch');
          const p = deserializeTonosPatch(track.instrument.patch);
          if (p) applyTonosPatch(inst, p);
        } else if (tType === 'arco' || tType === 'cornu' || tType === 'aulos') {
          // the orchestral family (same branch as the live engine); without it a bounce played them as ONDA
          const { deserializeOrchestraPatch, applyOrchestraPatch } = await import('../instruments/orchestra/patch');
          const p = deserializeOrchestraPatch(tType, track.instrument.patch);
          if (p) applyOrchestraPatch(inst, p);
        } else if (tType === 'bajo') {
          const { deserializeBajoPatch, applyBajoPatch } = await import('../instruments/bajo/patch');
          const p = deserializeBajoPatch(track.instrument.patch);
          if (p) applyBajoPatch(inst, p);
        } else {
          const patch = deserializePatch(track.instrument.patch);
          if (patch) applyPatch(inst, patch);
        }
        // In-model mics print in the bounce exactly as they play live.
        const { inModelMicEntries } = await import('./fx/inModelMic');
        inst.setParams(inModelMicEntries(track.inserts, track.instrument));
      }
      if (track.instrument?.type === 'kera') {
        // The program's PCM comes back from the owner's OPFS/locker, exactly as the live engine
        // hydrates it; nothing to load = an empty sampler, counted rather than bounced as silence.
        const sp = track.instrument.kera as unknown as SerializedKeraProgram | undefined;
        const prog = sp ? await deserializeKeraProgram(sp) : null;
        if (!prog) { inst.dispose(); skippedInstruments++; continue; }
        inst.loadKeraProgram(prog);
        keraTrackIds.add(track.id);
      }
      inst.resetTransport(0);
      inst.clearSchedule();
      instByTrackId.set(track.id, inst);
      const kera = keraTrackIds.has(track.id);
      if (track.instrument?.type === 'soma') {
        // SOMA deep skin: render the GPU layers for every note this bounce strikes first, so the
        // print gets them on the first hit (scheduleNoteOn falls back to the CPU cloud per note).
        const notes: number[] = [];
        for (const n of trackNotesForRender(doc, track)) notes.push(n.key);
        for (const pad of doc.kit) if (pad?.source === 'instrument' && pad.instrumentTrackId === track.id) notes.push(Math.max(0, Math.min(127, (pad.instrumentNote ?? 60) + (pad.pitchSemis || 0))));
        await inst.warmSomaDeep(notes);
      }
      if (track.instrument?.type === 'tonos') {
        // TONOS deep body: the same for plucked/struck strings — every note's GPU body first.
        await inst.warmTonosDeep(trackNotesForRender(doc, track).map((n) => ({ key: n.key, velocity: Math.max(0.05, n.vel / 127) })));
      }

      // Same window (slip offset + loop), sustain-pedal rules and note FX as the live scheduler.
      for (const n of trackNotesForRender(doc, track)) {
        if (n.beat >= endBeats) continue;
        // anchor mirrors the drum scheduler's lead-in so both land on the same grid.
        const onFrame = Math.round((anchor + tempo.beatToSec(n.beat)) * SAMPLE_RATE);
        const offFrame = Math.round((anchor + tempo.beatToSec(n.beat + n.len)) * SAMPLE_RATE);
        if (n.locks?.length) printLocks(inst, track, n.locks, onFrame, offFrame);
        if (kera) { inst.keraScheduleNote(n.key, n.vel, onFrame, offFrame); continue; }
        const voiceId = inst.scheduleNoteOn(n.key, Math.max(0.05, n.vel / 127), onFrame);
        inst.scheduleNoteOff(voiceId, offFrame);
      }
    } catch (e) {
      console.warn('[beats] offline instrument failed', track.name, e);
      skippedInstruments++;
    }
  }

  // ── VOX: every clip rendered whole first (the same renders the live transport plays) ──
  let voxClips: import('../instruments/voice/voxClips').VoxClipCache | null = null;
  let voxMod: typeof import('../instruments/voice/voxClips') | null = null;
  if (doc.arrangement.some((t) => t.kind === 'instrument' && t.instrument?.type === 'vox' && !t.mute && t.clips.some((c) => c.notes?.length))) {
    try {
      voxMod = await import('../instruments/voice/voxClips');
      voxClips = new voxMod.VoxClipCache(1000);
      await voxClips.prepare(offline, doc, (b) => tempo.beatToSec(b));
    } catch (e) {
      console.warn('[beats] VOX clips failed to render', e);
      voxClips = null;
      skippedInstruments++;
    }
  }

  const scheduler = new StepScheduler({
    doc: () => doc,
    toTime: (beats) => anchor + tempo.beatToSec(beats),
    secBetween: (a, b) => tempo.secBetween(a, b),
    rng: seededRng(hashSeed(doc.id || 'groove')),
    trigger: (padIdx, vel, when, gateSec, semiOffset, pan, _stepFx, skipChoke, mods) => {
      const pad = doc.kit[padIdx];
      if (pad?.empty || pad?.mute) return; // placeholder / muted pad prints nothing
      if (pad?.source === 'instrument' && pad.instrumentTrackId) {
        // Instrument pad: pre-schedule at absolute frames, the same path clip notes use.
        const inst = instByTrackId.get(pad.instrumentTrackId);
        if (!inst) return;
        const note = Math.max(0, Math.min(127, (pad.instrumentNote ?? 60) + (pad.pitchSemis || 0) + (semiOffset || 0)));
        const onFrame = Math.round(when * SAMPLE_RATE);
        const gate = gateSec ?? 0.25; // one-shot instrument pads get a short articulating gate
        const offFrame = Math.round((when + gate) * SAMPLE_RATE);
        if (keraTrackIds.has(pad.instrumentTrackId)) { inst.keraScheduleNote(note, vel, onFrame, offFrame); return; }
        const voiceId = inst.scheduleNoteOn(note, Math.max(0.05, vel / 127), onFrame);
        inst.scheduleNoteOff(voiceId, offFrame);
        return;
      }
      // Per-step pan prints in the bounce; Step-FX offline routing is a follow-up.
      const hitBeat = tempo.secToBeat(when - anchor);
      const undoHit = overlayPadHit(doc, padIdx, hitBeat, tempo.beatToSec(hitBeat));
      voices.trigger(doc, padIdx, vel, when, gateSec, semiOffset, pan, undefined, skipChoke, mods);
      undoHit?.();
    },
    startAudioClip: (track, clip, when, offset) => {
      if (track.kind === 'instrument') {
        const a = voxClips?.get(offline, track, clip, (b) => tempo.beatToSec(b));
        if (a && voxMod) voxMod.startVoxClipSource(offline, graph.trackDestination(track), a, when, offset, tempo.secBetween(clip.startBeats, clip.startBeats + clip.lengthBeats));
        return;
      }
      void startAudioClipSource(offline, graph, (k) => voices.getBuffer(k), track, clip, when, offset,
        tempo.secBetween(clip.startBeats, clip.startBeats + clip.lengthBeats));
    },
    startInstrumentNote: () => { /* see RenderResult.skippedInstruments */ },
    paramLocks: (trackId, when, until, locks) => {
      const inst = instByTrackId.get(trackId);
      const track = doc.arrangement.find((t) => t.id === trackId);
      if (inst && track) printLocks(inst, track, locks, Math.round(when * SAMPLE_RATE), Math.round(until * SAMPLE_RATE));
    },
  });
  if (opts.range === 'pattern') {
    scheduler.start('pattern', 0, opts.patternId);
    scheduler.scheduleAll(endBeats);
  } else {
    scheduler.start('song', 0);
    scheduler.scheduleAll(endBeats);
  }

  // Drain every instrument's message queue before rendering. Wavetable/sample uploads are async
  // postMessage with a synchronous mip build on the far side; the OfflineAudioContext renders
  // faster than messages deliver, so without this flush a bounce can read an uncommitted table and
  // go silent (live playback is unaffected — it always has real time between load and note).
  // Track automation: AudioParam lanes as sample-accurate ramps; instrument-message lanes (macros,
  // mod wheel, pitch bend) by suspending the render at each change and posting the message.
  const QUANTUM = 128 / SAMPLE_RATE;
  const events = new Map<number, (() => void)[]>();
  // Modulators print on every bounce, a pattern's as well as a song's.
  if (doc.modulators?.some((m) => m.on)) {
    new ModulationPlayer().print(doc, {
      graph,
      inst: (id) => instByTrackId.get(id) ?? null,
      fxNode: (t) => fxHosts.get(`${t.scope}:${t.owner}`)?.nodeOf(t.fxId),
    }, endBeats, (b) => anchor + tempo.beatToSec(b), (b) => tempo.beatToSec(b), SAMPLE_RATE, (time, act) => {
      const q = Math.floor(time / QUANTUM) * QUANTUM;
      if (q <= 0) { act(); return; }
      const list = events.get(q) ?? [];
      list.push(act);
      events.set(q, list);
    });
  }
  if (opts.range === 'song') {
    automation.scheduleParams(doc, graph, 0, 0, endBeats, (b) => anchor + tempo.beatToSec(b));
    const MAX_EVENTS = 4000;
    let count = 0;
    for (const [trackId, inst] of instByTrackId) {
      const lanes = automation.lanesFor(trackId);
      if (!lanes) continue;
      for (const lane of lanes.values()) {
        if (!isMessageTarget(lane.target)) continue;
        let last: number | undefined;
        for (let b = 0; b <= endBeats + 1e-9 && count < MAX_EVENTS; b += 1 / 16) {
          const v = laneValueAt(lane, b);
          if (v === undefined) break;
          if (last !== undefined && Math.abs(v - last) < 0.002) continue;
          last = v;
          const q = Math.floor((anchor + tempo.beatToSec(b)) / QUANTUM) * QUANTUM;
          const target = lane.target;
          const act = () => applyMessage(inst, target, v);
          if (q <= 0) { act(); continue; } // initial values: before the first sample
          const list = events.get(q) ?? [];
          list.push(act);
          events.set(q, list);
          count++;
        }
      }
    }
  }
  const insts = [...instByTrackId.values()];
  for (const [q, acts] of events) {
    if (q >= seconds) continue;
    void offline.suspend(q).then(async () => {
      for (const a of acts) a();
      await Promise.all(insts.map((i) => i.flush()));
      await offline.resume();
    });
  }

  await Promise.all([...instByTrackId.values()].map((i) => i.flush()));
  // Worklet-hosted inserts (Airwindows) join the path asynchronously — wait, or they print dry.
  await airwindowsSettled(offline);

  const rendered = await offline.startRendering();
  voxClips?.dispose();
  return { blob: encodeWav(rendered, opts.bitDepth ?? 24), buffer: rendered, seconds, skippedInstruments };
}

/** Bounce → locker upload → seed the Album Creator (the Spatial Mixer publish flow, verbatim shape). */
export async function publishGroove(doc: GrooveDoc, buffers: [string, AudioBuffer][]): Promise<'ok' | 'no-auth' | 'failed'> {
  const user = auth.currentUser;
  if (!user) return 'no-auth';
  const result = await renderGroove(doc, buffers, { range: 'song', bitDepth: 24 });
  if (!result) return 'failed';
  const safe = (doc.name || 'Groove').replace(/[^a-zA-Z0-9._ -]/g, '').trim() || 'Groove';
  const file = new File([result.blob], `${safe}.wav`, { type: 'audio/wav' });
  try { void uploadFile(`personal/${user.uid}/melos/beats/renders/${doc.id}-${Date.now()}.wav`, result.blob); } catch { /* best-effort archive copy */ }
  const artist = user.displayName || '';
  const seed = {
    id: `album_${Math.random().toString(36).slice(2, 11)}`,
    title: doc.name || 'Groove',
    artist,
    type: 'MUSIC',
    subType: 'SINGLE',
    genre: 'Beats',
    coverImage: '',
    description: `Made in ${MUSIC_ENGINE_BRAND} Beats.`,
    createdAt: Date.now(),
    tracks: [{
      id: `t_${Math.random().toString(36).slice(2, 9)}`,
      title: doc.name || 'Groove',
      artist,
      file,
      url: URL.createObjectURL(result.blob),
      price: 0,
      isPaywalled: false,
      genre: 'Beats',
      mediaKind: 'AUDIO',
    }],
  };
  window.dispatchEvent(new CustomEvent('OPEN_ALBUM_CREATOR', { detail: { album: seed } }));
  return 'ok';
}

export function downloadBlob(blob: Blob, filename: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
