// Seats for the session band: the real Chora instrument and preset each player sits down at
// (BAJO for Dwayne and Ingrid, LYRA's physical models for Rosie, Theo, Priya, Corny and Lena,
// AURA for the organ, woodwinds and section, SOMA for Amara, ONDA for Nova…), chosen per genre where the player would reach for a different sound. Kept out of the
// pure band/ core because the patch factories pull in the instrument modules.

import type { ArrangeTrack, GrooveDoc, InstrumentType } from '../../../../services/melos/beats/grooveDoc';
import { addInstrument } from '../../../../services/melos/beats/instrumentFactory';
import { applyPresetToDoc } from '../../../../services/melos/beats/presetHub';
import { LY } from '../../../../services/melos/instruments/lyra/params';
import { resolveSeat, type BandPlayer } from '../../../../services/melos/beats/band/roster';
export { SEAT_ENGINES, parseSeatId } from '../../../../services/melos/beats/band/roster';
import { findPreset } from '../../../../services/melos/instruments/onda/presets';
import { serializePatch } from '../../../../services/melos/instruments/onda/patch';
import { AURA_PRESETS, newAuraPatch, serializeAuraPatch } from '../../../../services/melos/instruments/aura/patch';
import { BAJO_PRESETS, newBajoPatch, serializeBajoPatch } from '../../../../services/melos/instruments/bajo/patch';
import { SOMA_PRESETS, newSomaPatch, serializeSomaPatch } from '../../../../services/melos/instruments/soma/patch';
import { lyraPresetById } from '../../../../services/melos/instruments/lyra/presets';
import { newLyraPatch, serializeLyraPatch } from '../../../../services/melos/instruments/lyra/patch';
import { newVelaPatch, serializeVelaPatch } from '../../../../services/melos/instruments/vela/patch';
import { presetsFor } from '../../../../services/melos/instruments/vela/suite';

export interface SeatSoundChoice { type: InstrumentType; presetId: string; patch?: Record<string, unknown>; presetName?: string }

/** The instrument + preset a player sits at for a genre. */
export function seatSound(player: BandPlayer, genre: string): SeatSoundChoice | null {
  const parsed = resolveSeat(player, genre);
  if (!parsed) return null;
  const id = parsed.preset;
  const seatType = parsed.type;
  if (id.startsWith('pneuma-')) {
    const p = presetsFor('pneuma').find((x) => x.id === id);
    return { type: 'pneuma', presetId: id, patch: p ? serializeVelaPatch(newVelaPatch(p)) : undefined, presetName: p?.name };
  }
  if (id.startsWith('lyra-') && seatType !== 'lyra') return lyraSeat(id);
  switch (seatType) {
    case 'aura': { const p = AURA_PRESETS.find((x) => x.id === id); return { type: 'aura', presetId: id, patch: p ? serializeAuraPatch(newAuraPatch(p)) : undefined, presetName: p?.name }; }
    case 'bajo': { const p = BAJO_PRESETS.find((x) => x.id === id); return { type: 'bajo', presetId: id, patch: p ? serializeBajoPatch(newBajoPatch(p)) : undefined, presetName: p?.name }; }
    case 'soma': { const p = SOMA_PRESETS.find((x) => x.id === id); return { type: 'soma', presetId: id, patch: p ? serializeSomaPatch(newSomaPatch(p)) : undefined, presetName: p?.name }; }
    case 'lyra': return lyraSeat(id);
    case 'onda': { const p = findPreset(id); return { type: 'onda', presetId: id, patch: p ? serializePatch(p) : undefined, presetName: p?.name }; }
    // Every other engine (GRAVIS, KLASMA, FULGUR, CLAVIS, ELEKTRA, VOLTA, TONOS, VOX, ARCO,
    // CORNU, AULOS…): the factory preset is applied by the preset hub when the track is made,
    // so the seat never falls back to a default patch.
    default: return { type: seatType, presetId: id };
  }
}

/** A LYRA seat. Trumpet and brass chairs play the physical brass engine (bore, lips, mutes). */
function lyraSeat(id: string): SeatSoundChoice {
  const p = lyraPresetById(id);
  if (!p) return { type: 'lyra', presetId: id };
  const patch = newLyraPatch(p);
  if (p.model === 'trumpet' || p.model === 'brass') patch.params = { ...patch.params, [LY.PHYS]: 1 };
  return { type: 'lyra', presetId: id, patch: serializeLyraPatch(patch), presetName: p.name };
}

/** Make a player's seat track (pushed onto the doc, after `after` when given). */
export function createSeatTrack(doc: GrooveDoc, player: BandPlayer, genre: string, name: string, after?: ArrangeTrack): ArrangeTrack {
  const s = seatSound(player, genre) ?? { type: 'onda' as InstrumentType, presetId: '' };
  const id = addInstrument(doc, s.type, s.patch as Parameters<typeof addInstrument>[2], s.presetName);
  const idx = doc.arrangement.findIndex((t) => t.id === id);
  // Engines without a hand-built patch above: apply the factory preset through the preset hub.
  if (!s.patch && s.presetId) applyPresetToDoc(doc, id, `f_${s.presetId}`);
  const track = doc.arrangement[idx];
  track.name = name;
  track.color = player.color;
  track.armed = false;
  if (after) {
    doc.arrangement.splice(idx, 1);
    doc.arrangement.splice(doc.arrangement.findIndex((t) => t.id === after.id) + 1, 0, track);
  }
  return track;
}
