// One place that knows how to make an instrument track. Every view — Machine, Glass, Timeline,
// Mixer — adds instruments through this, so "add an instrument" means the same thing everywhere
// and a new instrument type is registered once rather than in four places.

import { grooveUid, firstEmptyPadIndex, addPadBank, type ArrangeTrack, type InstrumentType, type GrooveDoc } from './grooveDoc';
import { newPatch, serializePatch } from '../instruments/onda/patch';
import { newVelaPatch, serializeVelaPatch } from '../instruments/vela/patch';
import { newBajoPatch, serializeBajoPatch } from '../instruments/bajo/patch';
import { newAuraPatch, serializeAuraPatch } from '../instruments/aura/patch';
import { newVoltaPatch, serializeVoltaPatch } from '../instruments/volta/patch';
import { newClavisPatch, serializeClavisPatch } from '../instruments/clavis/patch';
import { newElektraPatch, serializeElektraPatch } from '../instruments/elektra/patch';
import { newFulgurPatch, serializeFulgurPatch } from '../instruments/fulgur/patch';
import { newKlasmaPatch, serializeKlasmaPatch } from '../instruments/klasma/patch';
import { newGravisPatch, serializeGravisPatch } from '../instruments/gravis/patch';
import { newSomaPatch, serializeSomaPatch } from '../instruments/soma/patch';
import { newLyraPatch, serializeLyraPatch } from '../instruments/lyra/patch';
import { newTonosPatch, serializeTonosPatch } from '../instruments/tonos/patch';
import { newOrchestraPatch, serializeOrchestraPatch } from '../instruments/orchestra/patch';
import type { OrchestraFamily } from '../instruments/orchestra/params';
import { SUITE, SUITE_ORDER, presetsFor } from '../instruments/vela/suite';
import { newVoxPatch, serializeVoxPatch } from '../instruments/voice/voxStudio';
import { newModularPatch, serializeModularPatch } from '../instruments/modular/host';

/** True for any member of the meditation suite — they share a patch shape and an editor. */
export function isSuite(type: InstrumentType): type is 'vela' | 'cantus' | 'ison' | 'pneuma' {
  return type === 'vela' || type === 'cantus' || type === 'ison' || type === 'pneuma';
}

/** True for any member of the orchestral family (ARCO strings, CORNU brass, AULOS woodwinds). */
export function isOrchestra(type: InstrumentType): type is OrchestraFamily {
  return type === 'arco' || type === 'cornu' || type === 'aulos';
}

export interface InstrumentDef {
  type: InstrumentType | 'kera';
  name: string;
  /** One line under the name — what it is, in plain terms. */
  blurb: string;
  color: string;
  /** Built and playable now, vs announced but not yet. */
  ready: boolean;
}

/** The instrument choices shown FIRST — before any preset. Adding an instrument is choosing
 *  what kind of thing you want, not scrolling a preset list. */
export const INSTRUMENTS: InstrumentDef[] = [
  { type: 'onda', name: 'ONDA', blurb: 'Wavetable synth. Basses, leads, pads — anything you can shape.', color: '#B84DFF', ready: true },
  { type: 'aura', name: 'AURA', blurb: "Vintage '60s & '70s voltage-controlled analogue synth. 70 classic hardware templates, BBD string ensemble, and tape warmth.", color: '#E59A38', ready: true },
  { type: 'volta', name: 'VOLTA', blurb: "Dual-era circuit-modeled Super-Synth: 1974 discrete BJT transistor ladder & diode clip morphing into 2026 Cytomic ZDF & Buchla wavefolder — buildable for real in Plajah Builder.", color: '#06B6D4', ready: true },
  { type: 'clavis', name: 'CLAVIS', blurb: 'Flagship physically-modeled Concert & Classical Pianos (Steinway D, Bösendorfer, Fazioli, Fortepiano, Felt Upright, Harpsichord), Cathedral & Baroque Pipe Organs, and Hammond B3 / Vox / Farfisa Organs with Leslie 122.', color: '#EAB308', ready: true },
  { type: 'elektra', name: 'ELEKTRA', blurb: 'Dedicated physically-modeled Classic Electric Keys: Fender Rhodes Mk I / Suitcase 73, Wurlitzer 200A, Hohner Clavinet D6, Yamaha CP-70 Electric Grand & Hohner Pianet N with Auto-Wah, Phaser & Stereo Autopan.', color: '#38BDF8', ready: true },
  { type: 'fulgur', name: 'FULGUR', blurb: 'Physically modeled electric guitar: single coils to hot humbuckers, solid to hollow bodies, palm mutes, pinch harmonics and fret-hand scratches, into an overdrive or fuzz and five tube amps simulated from their real schematics, miked cabinets, room and double tracking — clean, funk and jazz to classic rock, grunge and nu-metal.', color: '#EF4444', ready: true },
  { type: 'klasma', name: 'KLASMA', blurb: 'Glitch and bass machine for dubstep, drum and bass and EDM: FM and wavetable growls, talking vowels, reese, neuro, tempo-synced and stepped wobbles, stabs and ear candy through a multiband up/down compressor, plus a sample-accurate slicer for stutters, tape stops, freezes and re-chops.', color: '#A3E635', ready: true },
  { type: 'gravis', name: 'GRAVIS', blurb: 'Physically modeled electric bass: steel strings, frets and fretless, fingers, pick, slap and pop, magnetic pickups and their circuit, active preamp, compressor, drive, tube or solid-state amp and cabinets.', color: '#F97316', ready: true },
  { type: 'soma', name: 'SOMA', blurb: 'Real-time physical-modeling acoustic percussion & chamber simulator. Timpani, West African Djembe & Talking Drum, Congas, Taiko & Frame drums.', color: '#E86A33', ready: true },
  { type: 'lyra', name: 'LYRA', blurb: 'Physical-model guitar, piano, violin, sax, trumpet and tine electric piano — real strings, bows, reeds and lips, no samples.', color: '#D9B36C', ready: true },
  { type: 'tonos', name: 'TONOS', blurb: 'World strings, physically modelled: 52 instruments from Asia, India, the Middle East, Europe and Africa — sitar, guzheng, oud, kora, erhu, hurdy-gurdy — real string length, tension and material, jawari bridges, bows and hammers, skin and gourd bodies, sympathetic strings.', color: '#C98B4A', ready: true },
  { type: 'arco', name: 'ARCO', blurb: 'Orchestral strings — Solo Violin, Viola, Cello, Double Bass, Quartet & Full String Orchestra with physical bow dynamics and articulations.', color: '#E8B86D', ready: true },
  { type: 'cornu', name: 'CORNU', blurb: 'Orchestral brass — French Horn, Trumpet, Trombone, Tuba, Brass Quintet & Big Band Horn sections with lip tension, bell brilliance & mutes.', color: '#F29F4B', ready: true },
  { type: 'aulos', name: 'AULOS', blurb: 'Orchestral woodwinds — Flute, Oboe, Clarinet, Bassoon, Saxophones & Woodwind Choir with reed hardness, embouchure & tone-hole lattice.', color: '#6EE7B7', ready: true },
  { type: 'vox', name: 'VOX', blurb: 'Physical-model human voice: singers built from a body (voice type, age, height, lungs, training), from solo to a 48-voice choir — chant, overtone singing, maqam and raga runs, hymns.', color: '#F472B6', ready: true },
  { type: 'modular', name: 'MODULAR', blurb: 'Build your own instrument from modules: oscillators, FM operators, filters, envelopes, LFOs, sequencers and effects, patched with cables. Starts from five playable ensembles; every one opens up on the patch canvas.', color: '#14B8A6', ready: true },
  { type: 'kera', name: 'KERA', blurb: 'Sampler. Play SoundFonts, SFZ and your own recordings across the keys.', color: '#00DAF3', ready: true },
  // The meditation suite. Four entries because they are four instruments, even though they
  // share an engine — what makes an instrument an instrument is what you reach for it FOR.
  ...SUITE_ORDER.map((id) => ({
    type: id as InstrumentType,
    name: SUITE[id].name,
    blurb: SUITE[id].blurb,
    color: SUITE[id].accent,
    ready: true,
  })),
  { type: 'bajo', name: 'BAJO', blurb: 'Bass engine. Per-step wobble, four-band gate, and a plucked upright at the other end.', color: '#FF4B1C', ready: true },
];

/** What an instrument is called, wherever it needs a name. */
export function instrumentLabel(type: InstrumentType): string {
  if (type === 'kera') return 'KERA';
  if (type === 'bajo') return 'BAJO';
  if (type === 'aura') return 'AURA';
  if (type === 'volta') return 'VOLTA';
  if (type === 'clavis') return 'CLAVIS';
  if (type === 'elektra') return 'ELEKTRA';
  if (type === 'fulgur') return 'FULGUR';
  if (type === 'klasma') return 'KLASMA';
  if (type === 'gravis') return 'GRAVIS';
  if (type === 'soma') return 'SOMA';
  if (type === 'lyra') return 'LYRA';
  if (type === 'tonos') return 'TONOS';
  if (type === 'arco') return 'ARCO';
  if (type === 'cornu') return 'CORNU';
  if (type === 'aulos') return 'AULOS';
  if (type === 'vox') return 'VOX';
  if (type === 'modular') return 'MODULAR';
  if (isSuite(type)) return SUITE[type].name;
  return 'ONDA';
}

/** ...and its colour. Both were inlined in three places, which is why a BAJO or a CANTUS
 *  dropped on a pad came out labelled "ONDA" in ONDA's purple. */
export function instrumentColor(type: InstrumentType): string {
  if (type === 'kera') return '#00DAF3';
  if (type === 'bajo') return '#FF4B1C';
  if (type === 'aura') return '#E59A38';
  if (type === 'volta') return '#06B6D4';
  if (type === 'clavis') return '#EAB308';
  if (type === 'elektra') return '#38BDF8';
  if (type === 'fulgur') return '#EF4444';
  if (type === 'klasma') return '#A3E635';
  if (type === 'gravis') return '#F97316';
  if (type === 'soma') return '#E86A33';
  if (type === 'lyra') return '#D9B36C';
  if (type === 'tonos') return '#C98B4A';
  if (type === 'arco') return '#E8B86D';
  if (type === 'cornu') return '#F29F4B';
  if (type === 'aulos') return '#6EE7B7';
  if (type === 'vox') return '#F472B6';
  if (type === 'modular') return '#14B8A6';
  if (isSuite(type)) return SUITE[type].accent;
  return '#B84DFF';
}

/**
 * Build an instrument track. Defaults to a fresh Init patch — the user asked to choose the
 * INSTRUMENT first, so a preset is an optional later step inside the panel, not a gate on
 * creation. Armed immediately because you want to play what you just added.
 */
export function makeInstrumentTrack(type: InstrumentType, count: number, presetPatch?: ReturnType<typeof serializePatch>, presetName?: string): ArrangeTrack {
  const label = presetName || `${instrumentLabel(type)} ${count + 1}`;
  return {
    id: grooveUid(),
    kind: 'instrument',
    name: label,
    color: instrumentColor(type),
    mute: false, solo: false, gainDb: 0, pan: 0,
    clips: [],
    instrument: {
      type,
      // KERA ignores the patch (it plays a loaded program), but a valid ONDA patch keeps the
      // shared filter/envelope defaults sane and the serialize path uniform. VELA has its own
      // patch shape — the two instruments share the engine and the id space but not a single
      // patch field beyond the envelope.
      patch: presetPatch || (isSuite(type)
        ? (serializeVelaPatch(newVelaPatch(presetsFor(type)[0])) as ReturnType<typeof serializePatch>)
        : type === 'bajo'
          ? (serializeBajoPatch(newBajoPatch()) as ReturnType<typeof serializePatch>)
          : type === 'aura'
            ? (serializeAuraPatch(newAuraPatch()) as ReturnType<typeof serializePatch>)
            : type === 'volta'
              ? (serializeVoltaPatch(newVoltaPatch()) as ReturnType<typeof serializePatch>)
            : type === 'clavis'
              ? (serializeClavisPatch(newClavisPatch()) as ReturnType<typeof serializePatch>)
            : type === 'elektra'
              ? (serializeElektraPatch(newElektraPatch()) as ReturnType<typeof serializePatch>)
            : type === 'fulgur'
              ? (serializeFulgurPatch(newFulgurPatch()) as ReturnType<typeof serializePatch>)
            : type === 'klasma'
              ? (serializeKlasmaPatch(newKlasmaPatch()) as ReturnType<typeof serializePatch>)
            : type === 'gravis'
              ? (serializeGravisPatch(newGravisPatch()) as ReturnType<typeof serializePatch>)
            : type === 'soma'
              ? (serializeSomaPatch(newSomaPatch()) as ReturnType<typeof serializePatch>)
            : type === 'lyra'
              ? (serializeLyraPatch(newLyraPatch()) as ReturnType<typeof serializePatch>)
            : type === 'tonos'
              ? (serializeTonosPatch(newTonosPatch()) as ReturnType<typeof serializePatch>)
            : type === 'vox'
              ? (serializeVoxPatch(newVoxPatch()) as ReturnType<typeof serializePatch>)
            : type === 'modular'
              ? (serializeModularPatch(newModularPatch()) as ReturnType<typeof serializePatch>)
            : isOrchestra(type)
              ? (serializeOrchestraPatch(newOrchestraPatch(type)) as ReturnType<typeof serializePatch>)
            : serializePatch(newPatch(label))),
      presetName,
    },
    armed: true,
    position: [0, 0, -1],
  };
}

/**
 * Make a pad's instrument a real instrument track, flagged `padOwned` so the arranger hides it and
 * the pad sequencer — not clips — drives it. The pad then plays this instrument at its base note;
 * every instrument surface (editor panels, arp, offline render, patch persistence) is reused as-is.
 * Returns the new track id; the caller links it onto the pad.
 */
export function addPadInstrument(
  doc: { arrangement: ArrangeTrack[] },
  padIdx: number,
  type: InstrumentType,
  presetPatch?: ReturnType<typeof serializePatch>,
  presetName?: string,
): string {
  const count = doc.arrangement.filter((t) => t.kind === 'instrument').length;
  const track = makeInstrumentTrack(type, count, presetPatch, presetName);
  track.armed = false;          // pads are triggered, never the armed keyboard target
  track.padOwned = true;
  track.padIndex = padIdx;
  track.name = presetName || `Pad ${padIdx + 1} · ${instrumentLabel(type)}`;
  doc.arrangement.push(track);
  return track.id;
}

/**
 * Maschine "Groups" fill rule: put a new instrument on the FIRST empty pad, creating a new bank of
 * 16 when the current banks are full — so instruments fill pads consecutively and a full Group
 * spawns the next. Returns the pad it landed on + the padOwned track id.
 */
export function addInstrumentToNextPad(
  doc: GrooveDoc,
  type: InstrumentType,
  presetPatch?: ReturnType<typeof serializePatch>,
  presetName?: string,
): { padIdx: number; trackId: string } {
  let padIdx = firstEmptyPadIndex(doc.kit);
  if (padIdx < 0) padIdx = addPadBank(doc.kit); // every pad full → open a new Group, take its first pad
  const trackId = addPadInstrument(doc, padIdx, type, presetPatch, presetName);
  const pad = doc.kit[padIdx];
  if (pad) {
    pad.source = 'instrument';
    pad.instrumentTrackId = trackId;
    pad.empty = false;
    pad.name = presetName || instrumentLabel(type);
    pad.color = instrumentColor(type);
    if (pad.instrumentNote === undefined) pad.instrumentNote = 60;
  }
  return { padIdx, trackId };
}

/**
 * Keep a pad's label in step with its instrument track. Preset changes rename the TRACK; the
 * pad is what MEKA, Glass and the Timeline pad lanes actually display, so without this the
 * rack shows a stale name forever.
 */
export function syncPadWithTrack(doc: GrooveDoc, trackId: string): void {
  const track = doc.arrangement.find((t) => t.id === trackId && t.kind === 'instrument');
  if (!track) return;
  const pad = doc.kit.find((p) => p.instrumentTrackId === trackId);
  if (!pad) return;
  pad.name = track.name.slice(0, 18);
  if (track.instrument) pad.color = instrumentColor(track.instrument.type);
}

// Pad clearing lives with the other channel operations (pure, engine-free); re-exported here
// so existing callers keep importing it from the factory.
export { clearPad, detachPadInstrument } from './channelOps';

/**
 * Give an EXISTING independent (clip-driven) instrument track a MEKA pad — and therefore a Glass step
 * lane — WITHOUT making it padOwned. The track stays in the arranger and clip-driven; the pad triggers
 * the SAME instrument, so you can both draw MIDI clips on its lane AND step-sequence it in Glass. This
 * is the "send to MEKA / Glass" action on an independent MIDI track. Returns the pad index, or -1 if
 * the track is missing or already linked to a pad.
 */
export function sendInstrumentTrackToPad(doc: GrooveDoc, trackId: string): number {
  const track = doc.arrangement.find((t) => t.id === trackId && t.kind === 'instrument');
  if (!track || !track.instrument || track.padOwned) return -1;
  if (doc.kit.some((p) => p.instrumentTrackId === trackId)) return -1; // already has a pad
  let padIdx = firstEmptyPadIndex(doc.kit);
  if (padIdx < 0) padIdx = addPadBank(doc.kit);
  const pad = doc.kit[padIdx];
  if (!pad) return -1;
  pad.source = 'instrument';
  pad.instrumentTrackId = trackId;
  pad.empty = false;
  pad.name = track.name.slice(0, 18);
  pad.color = instrumentColor(track.instrument.type);
  if (pad.instrumentNote === undefined) pad.instrumentNote = 60;
  return padIdx;
}

/** Add an instrument track to the doc, disarming whatever was armed before. Returns its id. */
export function addInstrument(
  doc: { arrangement: ArrangeTrack[] },
  type: InstrumentType,
  presetPatch?: ReturnType<typeof serializePatch>,
  presetName?: string,
): string {
  for (const t of doc.arrangement) if (t.kind === 'instrument') t.armed = false;
  const count = doc.arrangement.filter((t) => t.kind === 'instrument').length;
  const track = makeInstrumentTrack(type, count, presetPatch, presetName);
  doc.arrangement.push(track);
  return track.id;
}
