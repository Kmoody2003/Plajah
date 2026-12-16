// Pulse 8.3 — The producer casts Chora's modular instruments and the Rig Rack into a song.
//
// Kenne (2026-12-11): "what about the chora modular instruments and guitar rig effects", then
// "merge and wire". Per song, from the shared seed (so every screen hears the same chairs):
//   • a modular ensemble takes the pad chair in about a third of the songs, picked from the
//     ensemble groups that fit the genre (EDM chords/pads for club, soundscapes and psychedelic
//     pads for the deep and melodic styles, the neo-soul pads for the band styles)
//   • the Rig Rack goes where there is no amp yet: a DI GRAVIS bass gets a bass rig; a Rhodes or
//     Wurli on the keys chair gets a clean or breakup amp; some club leads get a synth rig
//   • a modular FX ensemble colours one chair (the house-chord chain on house chords, a Leslie on
//     an organ, a phaser or flanger on a lead) in about a quarter of the songs
// Never cast: the modular FX that feed back on themselves (infinite drone, freeze, shimmer, the
// noise riser): a long self-sustaining wash is exactly the "white-noise runaway" Kenne heard.
// FULGUR guitars already carry their own lab amps, so they never get a second one.
// The rack and modular FX only render on the studio tier; lighter tiers play the chair dry
// (phraseRenderer skips those inserts) and the modular pad falls back to the style's pad.

import { mulberry32 } from '../algorithms';
import type { PulseFxInsert, PulseStyleDef, SeatRecipe } from '../styles';
import type { PulseSeatId } from '../algorithms';

export interface CastReport {
  modularPad: string | null;
  rigs: Array<{ seat: PulseSeatId; rig: string }>;
  modularFx: { seat: PulseSeatId; ensemble: string } | null;
  lines: string[];
}

/** Modular instrument ensembles for the pad chair, by style. */
const PAD_POOLS: Array<[RegExp, string[]]> = [
  [/^(melodic-techno|trance|vyra-melodic|liquid-dnb|organic-house|tokyo-deep)$/, ['scape-aurora', 'scape-northern-arp', 'scape-cathedral-light', 'psy-kaleido-pad', 'psy-fractal-bloom', 'edm-pumping-pad']],
  [/^(deep-house|dark-house|piano-house|afro-house|amapiano|latin-house|sa-3step|uk-garage)$/, ['edm-deep-house-chord', 'edm-detroit-chord', 'edm-pumping-pad', 'soul-velvet-pad', 'scape-desert-night']],
  [/^(future-bass|anime-jpop|kpop|trap-festival|hardstyle|glitchcore)$/, ['edm-future-chords', 'edm-supersaw-anthem', 'edm-pumping-pad', 'scape-starfield']],
  [/^(tech-house|peak-techno|tribal-techno|chicago-acid)$/, ['scape-rust-machines', 'scape-glacial-pulse', 'edm-pumping-pad', 'scape-monolith']],
  [/^(neo-soul|trap-soul|boom-bap|funk-disco|jazz-club)$/, ['soul-velvet-pad', 'soul-silk-strings', 'soul-lofi-haze', 'soul-vibes']],
  [/^(dubstep-wobble|riddim|uk-grime|brazilian-bass|booty-bass|footwork-ghettotech|apex-ritual)$/, ['scape-subterranean', 'scape-ghost-signal', 'soul-silk-strings', 'edm-pumping-pad']],
  [/^(reggaeton|afrobeats|french-house)$/, ['edm-future-chords', 'soul-velvet-pad', 'edm-deep-house-chord']],
];

/** Modular instrument ensembles for the harmony/lead chairs, by style. */
const LEAD_MODULAR_POOLS: Array<[RegExp, string[]]> = [
  [/^(melodic-techno|trance|vyra-melodic|psytrance)$/, ['edm-trance-pluck', 'psy-acid-sunrise', 'psy-spiral-arp', 'edm-supersaw-anthem']],
  [/^(deep-house|dark-house|tech-house|chicago-acid|hard-techno|peak-techno|tribal-techno)$/, ['edm-acid-303', 'edm-detroit-chord', 'edm-deep-house-chord', 'edm-hoover']],
  [/^(future-bass|anime-jpop|kpop|glitchcore|stutter-house|jersey-club)$/, ['edm-future-chords', 'edm-big-room', 'psy-mirror-lead', 'ens-fm-bells']],
  [/^(dubstep-wobble|riddim|neurofunk|uk-grime|booty-bass|footwork-ghettotech|apex-ritual)$/, ['hvy-industrial-scream', 'hvy-grunge-fuzz', 'hvy-numetal-wobble', 'ens-fold-lead']],
  [/^(neo-soul|trap-soul|boom-bap|funk-disco|jazz-club|organic-house|afro-house|amapiano|latin-house|sa-3step|uk-garage|reggaeton|afrobeats|french-house)$/, ['soul-dilla-keys', 'soul-smoky-square', 'soul-clav', 'soul-flute']],
];

/** Modular FX ensembles a chair may wear. None of them feed back on themselves. */
const FX_FOR: Array<{ seat: PulseSeatId; styles: RegExp; ids: string[] }> = [
  { seat: 'harmony', styles: /house|garage|amapiano|sa-3step/, ids: ['club-house-chord', 'soul-slow-phase', 'fx-swirl-phaser'] },
  { seat: 'lead', styles: /techno|trance|acid|dnb|vyra/, ids: ['fx-jet-flanger', 'fx-swirl-phaser', 'club-acid-filter', 'fx-sh-filter'] },
  { seat: 'lead', styles: /dubstep|riddim|grime|glitch|trap-festival|booty|brazilian|footwork|ghettotech|apex-ritual/, ids: ['fx-bit-rot', 'fx-glitch-chop', 'fx-ring-scifi'] },
  { seat: 'keys', styles: /soul|funk|boom-bap|jazz|disco/, ids: ['soul-rhodes-room', 'soul-warm-tape', 'soul-dusty-vinyl', 'soul-leslie-organ'] },
  { seat: 'pad', styles: /./, ids: ['fx-wide-haas', 'fx-cassette', 'fx-envelope-tremolo'] },
];
const NEVER_FX = /infinite|freeze|shimmer|noise-riser|canyon|reverse-bloom|stutter-pad/;

const RHODES = /rhodes|wurli|pianet|cp70/;
const ORGAN = /b3|organ/;

export interface CastDeps {
  /** Modular FX preset params by ensemble id (fx/presets.ts FX_PRESETS.modular), or null. */
  modularFxParams: (ensembleId: string) => Record<string, number> | null;
  /** Rig Rack preset params by rig id (fx/rigPresets.ts), or null. */
  rigParams: (rigId: string) => Record<string, number> | null;
  /** Modular instrument ensemble ids that exist in this build. */
  hasEnsemble: (id: string) => boolean;
}

export function castChairs(style: PulseStyleDef, seats: Record<PulseSeatId, SeatRecipe>, seed: number, deps: CastDeps): CastReport {
  const r = mulberry32((seed ^ 0x6c1a_55e3) >>> 0);
  // Every coin drawn up front: what the build holds never shifts the other draws.
  const coin = { pad: r(), padPick: r(), keysRig: r(), keysPick: r(), bassRig: r(), leadRig: r(), leadPick: r(), fx: r(), fxPick: r(), fxSeat: r() };
  const rep: CastReport = { modularPad: null, rigs: [], modularFx: null, lines: [] };
  const club = (style.mix ?? 'club') === 'club';

  // ── The pad chair, played by a lush genre-matched modular ensemble (~28% of tracks) ──
  // Never hijack `harmony` away from a curated genre ensemble (especially our "Discovered by Pulse"
  // and physical CLAVIS/ELEKTRA/TONOS/VOLTA/ONDA harmony voices!).
  const pool = (PAD_POOLS.find(([re]) => re.test(style.id))?.[1] ?? []).filter(deps.hasEnsemble);
  if (pool.length && coin.pad < 0.28 && seats.pad.level > 0 && seats.pad.engine !== 'modular') {
    const id = pool[Math.floor(coin.padPick * pool.length) % pool.length];
    const prev = seats.pad;
    seats.pad = { ...prev, engine: 'modular', preset: id, credit: `MODULAR (${titleOf(id)})`, fx: prev.fx, fallback: prev.fallback ?? prev };
    rep.modularPad = id;
    rep.lines.push(`Pad: Chora Modular "${titleOf(id)}"`);
  }

  const addInsert = (seat: PulseSeatId, ins: PulseFxInsert) => {
    const s = seats[seat];
    seats[seat] = { ...s, fx: [...(s.fx ?? []), ins] };
  };

  // ── Rig Rack where an amp is missing ──
  const keys = seats.keys;
  if (keys.level > 0 && RHODES.test(keys.preset) && coin.keysRig < 0.45) {
    const rig = coin.keysPick < 0.5 ? 'tweed-breakup' : coin.keysPick < 0.8 ? 'glass-clean' : 'surf-spring';
    const p = deps.rigParams(rig);
    if (p) { addInsert('keys', { type: 'rigrack', params: p }); rep.rigs.push({ seat: 'keys', rig }); }
  }
  if (seats.bass.engine === 'gravis' && /-di$|active/.test(seats.bass.preset) && coin.bassRig < 0.5) {
    const rig = /rock|grime|dubstep|riddim/.test(style.id) ? 'bass-grind' : 'bass-vintage';
    const p = deps.rigParams(rig);
    if (p) { addInsert('bass', { type: 'rigrack', params: p }); rep.rigs.push({ seat: 'bass', rig }); }
  }
  // Only put aggressive synth amps on genuinely heavy/industrial genres (never crush warm house/soul melodies!).
  const heavySynth = /dubstep|riddim|glitch|hard-techno|neurofunk|hardstyle/.test(style.id);
  if (heavySynth && seats.lead.engine !== 'fulgur' && coin.leadRig < 0.18) {
    const rigs = ['synth-stack', 'synth-crushed-gate'];
    const rig = rigs[Math.floor(coin.leadPick * rigs.length) % rigs.length];
    const p = deps.rigParams(rig);
    if (p) { addInsert('lead', { type: 'rigrack', params: p }); rep.rigs.push({ seat: 'lead', rig }); }
  }
  for (const g of rep.rigs) rep.lines.push(`Rig Rack: ${titleOf(g.rig)} on the ${g.seat === 'keys' ? 'keys' : g.seat}`);

  // ── One modular FX ensemble on one chair ──
  if (coin.fx < 0.26) {
    const opts = FX_FOR.filter((f) => f.styles.test(style.id) && seats[f.seat].level > 0 && !rep.rigs.some((g) => g.seat === f.seat));
    // An organ on the keys chair wants the Leslie, nothing else.
    const organ = seats.keys.level > 0 && ORGAN.test(seats.keys.preset);
    const pickFrom = organ ? [{ seat: 'keys' as PulseSeatId, styles: /./, ids: ['soul-leslie-organ'] }] : opts;
    if (pickFrom.length) {
      const f = pickFrom[Math.floor(coin.fxSeat * pickFrom.length) % pickFrom.length];
      const ids = f.ids.filter((id) => !NEVER_FX.test(id));
      const id = ids[Math.floor(coin.fxPick * ids.length) % ids.length];
      const p = id ? deps.modularFxParams(id) : null;
      if (p) {
        addInsert(f.seat, { type: 'modular', params: { ...p, mix: Math.min(p.mix ?? 1, f.seat === 'pad' ? 0.6 : 0.8) } });
        rep.modularFx = { seat: f.seat, ensemble: id };
        rep.lines.push(`Modular FX: ${titleOf(id)} on the ${f.seat}`);
      }
    }
  }
  return rep;
}

function titleOf(id: string): string {
  return id.replace(/^(edm|scape|psy|soul|club|fx|med|hvy|ens|vox|voc|amp)-/, '').split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}
