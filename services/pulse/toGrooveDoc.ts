// Pulse 8.3 — the song on air as a Chora Studio project (spec §9.3 "Take this track"), and as a
// Standard MIDI File. The project is built for Chora's workflow by services/fast/choraHandoff.ts:
// drums and percussion as MEKA Groups A/B with per-section patterns and scenes, the club bass as a
// pad instrument in Group C, the song form as sections (→ Timeline), every other seat as an
// instrument track with the preset that aired, Group buses and Reverb/Delay returns.

import { serializeGroove, type GrooveDoc, type InstrumentType, type TrackAutomationLane } from '../melos/beats/grooveDoc';
import { exportProjectMidi } from '../melos/beats/midiExport';
import {
  buildChoraHandoff,
  type ChannelDrumVoice, type ChannelInstrument, type ChannelOrigin, type ChannelPart, type ChannelSong, type HandoffOptions, type PartFolder,
} from '../fast/choraHandoff';
import { playerById } from '../melos/beats/band/roster';
import { INFLUENCES } from './composer/influences';
import { buildPulseGrooveModulators } from './parameterAnimator';
import type { PulseDrumVoice } from './pulseKit';
import type { PulseSeatId } from './algorithms';
import type { SeatRecipe } from './styles';
import type { PulseTrack } from './trackGenerator';

// Pulse's drum voices on MEKA's drummer layout (Group A) and the percussion Group (B).
const DRUM_VOICE: Record<PulseDrumVoice, Omit<ChannelDrumVoice, 'patch' | 'gainDb' | 'pan'>> = {
  kick: { bus: 'drums', role: 'kick', name: 'Kick' },
  subKick: { bus: 'drums', role: 'sub', name: '808 Sub Kick' },
  snare: { bus: 'drums', role: 'snare', name: 'Snare' },
  clap: { bus: 'drums', role: 'clap', name: 'Clap' },
  ghostSnare: { bus: 'drums', role: 'snare2', name: 'Ghost Snare 2' },
  rim: { bus: 'drums', role: 'rim', name: 'Rim' },
  hatC: { bus: 'drums', role: 'chat', name: 'Closed Hat', choke: 1 },
  hatO: { bus: 'drums', role: 'ohat', name: 'Open Hat', choke: 1 },
  ride: { bus: 'drums', role: 'ride', name: 'Ride' },
  crash: { bus: 'drums', role: 'crash', name: 'Crash' },
  tom: { bus: 'drums', role: 'tomMid', name: 'Tom Mid' },
  snareRoll: { bus: 'drums', slot: 10, name: 'Snare Roll' },
  perc: { bus: 'perc', name: 'Perc' },
  shaker: { bus: 'perc', name: 'Shaker' },
  cowbell: { bus: 'perc', name: 'Cowbell' },
};

const SEAT_META: Record<PulseSeatId, { label: string; color: string; gainDb: number; folder: PartFolder }> = {
  bass: { label: 'Bass', color: '#D40055', gainDb: 0, folder: 'Bass' },
  harmony: { label: 'Harmony / Chords', color: '#00DAF3', gainDb: -2.5, folder: 'Keys & Pads' },
  lead: { label: 'Lead / Hook', color: '#FF8C00', gainDb: -2.0, folder: 'Leads & Solos' },
  pad: { label: 'Pad / Atmosphere', color: '#8B5CF6', gainDb: -3.5, folder: 'Keys & Pads' },
  unique: { label: 'Only Yours (Solo)', color: '#FFD166', gainDb: -1.5, folder: 'Leads & Solos' },
  guest: { label: 'Guest Musician', color: '#34D399', gainDb: -3, folder: 'Leads & Solos' },
  keys: { label: 'Piano / Keys', color: '#38BDF8', gainDb: -2.5, folder: 'Keys & Pads' },
};

/** A Pulse seat as a Chora instrument: the same engine and preset that aired. The physical upright
 *  has no Chora track of its own yet, so it lands on GRAVIS's upright-ish fretless flats (or LYRA's
 *  plucked bass); GRAVIS/KLASMA fall back to the style's own seat in builds without them. */
export function seatInstrument(recipe: SeatRecipe): ChannelInstrument {
  const fb = recipe.fallback ? { type: recipe.fallback.engine as InstrumentType, preset: recipe.fallback.preset } : undefined;
  if (recipe.engine === 'upright') return { type: 'gravis', preset: 'fusion-fretless-flats', fallback: { type: 'lyra', preset: 'lyra-pizzicato' } };
  return { type: recipe.engine, preset: recipe.preset, fallback: fb, ...(recipe.engineParams?.length ? { params: recipe.engineParams } : {}) };
}

/** Club basses (808s, wobbles, reese, acid) play from a MEKA pad; played basses get a track. */
export const pulseBassIsPad = (track: PulseTrack): boolean =>
  (track.style.mix ?? 'club') !== 'band' && !['upright', 'gravis'].includes(track.seats.bass.engine);

/** The channel-neutral song (services/fast/choraHandoff.ts) for a Pulse track. */
export function pulseTrackToChannelSong(track: PulseTrack): ChannelSong {
  const drumVoices: Record<string, ChannelDrumVoice> = {};
  for (const [voice, meta] of Object.entries(DRUM_VOICE) as Array<[PulseDrumVoice, (typeof DRUM_VOICE)[PulseDrumVoice]]>) {
    const kv = track.kit[voice];
    if (!kv) continue;
    drumVoices[voice] = {
      ...meta,
      name: voice === 'kick' ? `Kick (${track.kickHz.toFixed(0)} Hz)` : meta.name,
      patch: kv.patch,
      pan: kv.pan,
      gainDb: Math.round(20 * Math.log10(Math.max(0.05, kv.level)) * 10) / 10,
    };
  }
  const seatOrder: PulseSeatId[] = ['bass', 'harmony', 'keys', 'pad', 'lead', 'guest', 'unique'];
  const parts: ChannelPart[] = [];
  // The melodic Session Band guest owns the 'guest' seat: in Chora it is their seat track.
  const guest = track.guests?.find((g) => g.kind === 'melodic');
  const guestPlayer = guest ? playerById(guest.id) : undefined;
  for (const seatId of seatOrder) {
    const notes = track.notes.filter((n) => n.seat === seatId);
    if (!notes.length) continue;
    const recipe = track.seats[seatId];
    const meta = SEAT_META[seatId];
    const cutoff = track.automation
      .filter((a) => a.seat === seatId && a.target === 'cutoff')
      .map((a) => ({ beat: a.beat, value: a.value, curve: 'linear' as const }));
    const automation: TrackAutomationLane[] = cutoff.length ? [{ id: `cut_${seatId}`, target: { kind: 'mod-wheel' }, points: cutoff }] : [];
    const player = seatId === 'guest' ? guestPlayer : undefined;
    parts.push({
      id: seatId,
      // The guest's credit already names them ("Rosa Alvarado (Guitar)") → "Guest — Rosa Alvarado (Guitar)".
      label: player ? 'Guest' : meta.label,
      credit: recipe.credit || undefined,
      color: player?.color ?? meta.color,
      player: player?.id,
      instrument: seatInstrument(recipe),
      notes: notes.map((n) => ({ beat: n.beat, len: n.len, midi: n.midi, vel: n.vel })),
      gainDb: meta.gainDb,
      pan: recipe.pan ?? 0,
      reverb: recipe.verbSend,
      delay: recipe.delaySend,
      automation,
      padBased: seatId === 'bass' && pulseBassIsPad(track),
      folder: meta.folder,
    });
  }
  return {
    channel: '8.3',
    channelName: 'Pulse 8.3',
    title: track.title,
    bpm: track.bpm,
    swing: track.style.swing,
    key: { tonic: track.keyPc, scale: track.scaleId },
    bars: track.bars,
    sections: track.sections.map((s) => ({ label: s.label, startBar: s.startBar, bars: s.bars, energy: (s.energyStart + s.energyEnd) / 2 })),
    drumVoices,
    hits: track.hits.map((h) => ({ beat: h.beat, voice: h.drum, vel: h.vel, semis: h.semis, pan: h.pan })),
    parts,
    masterPreset: `Pulse 8.3 · ${track.mixEngineer.name} (${track.mixEngineer.moniker}) · ${track.mixEngineer.pressingEraId}`,
    targetLufs: -9,
    bandGenre: guest ? INFLUENCES[guest.influence]?.guests.find((o) => o.player === guest.id)?.genre : undefined,
    origin: pulseOrigin(track),
  };
}

/** Who made it on air: the council room, what it changed, and the band players who sat in. */
export function pulseOrigin(track: PulseTrack): ChannelOrigin {
  const council = track.council;
  return {
    channel: '8.3',
    channelName: 'Pulse 8.3',
    title: track.title,
    styleId: track.style.id,
    producer: council?.lead ? { name: council.lead.name, title: council.lead.title } : null,
    council: (council?.seats ?? [])
      .slice()
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 8)
      .map((s) => ({ name: s.name, title: s.title, council: s.council, weight: Math.round(s.weight * 100) / 100, stance: s.stance })),
    changes: (council?.changes ?? []).slice(0, 12).map((c) => ({ what: c.what, by: c.by.slice(0, 3) })),
    guests: (track.guests ?? []).map((g) => ({ id: g.id, name: g.name, instrument: g.instrument })),
    credits: track.creditsLine,
  };
}

/**
 * Compile a `PulseTrack` into a structured, editable Chora Studio project: MEKA Groups with
 * per-section patterns and scenes, the song form as sections, instrument tracks with their real
 * presets in folders, Group buses and FX returns (services/fast/choraHandoff.ts).
 * Pure & deterministic — no audio/DOM imports required.
 */
export function pulseTrackToGrooveDoc(track: PulseTrack, ownerId = 'pulse-8.3', opts?: HandoffOptions): GrooveDoc {
  const doc = buildChoraHandoff(pulseTrackToChannelSong(track), ownerId, opts);
  const anims = buildPulseGrooveModulators(track, doc);
  if (anims.length) {
    doc.modulators = [...(doc.modulators ?? []), ...anims];
  }
  return doc;
}

/** Export any `PulseTrack` to a Standard MIDI File (SMF Type-1, 480 PPQ) via Plajah's MIDI engine. */
export function exportPulseTrackMidi(track: PulseTrack): Uint8Array {
  const doc = pulseTrackToGrooveDoc(track);
  return exportProjectMidi(doc);
}

/** Serialize a `PulseTrack` into a JSON-ready Chora GrooveDoc bundle for "Open in Chora". */
export function serializePulseGrooveDoc(track: PulseTrack): string {
  return JSON.stringify(serializeGroove(pulseTrackToGrooveDoc(track)), null, 2);
}
