// Preset cover art + curated notes — the "a sound has a face and a story" layer, shared by every
// instrument (ONDA, KERA, FONDO).
//
// Real cover images would be megabytes of shipped assets that go stale; instead a cover is
// GENERATED deterministically from the preset's name, so the same sound always wears the same
// face, it costs nothing to ship, and a brand-new user preset gets art for free. The notes are the
// teaching hook the platform keeps asking for: a one-liner from an engineer's head about WHY the
// sound works, not just what it's called.

const CATEGORY_ACCENT: Record<string, string> = {
  Bass: '#FF2E88', Lead: '#00DAF3', Pad: '#B84DFF', Keys: '#57E389',
  Pluck: '#FFC24B', Atmosphere: '#7C86FF', FX: '#FF8C00', Arp: '#00DAF3',
  Gated: '#F43F5E', 'Arp & Seq': '#06B6D4', 'Crazy & FX': '#F97316',
  // AURA categories
  "'60s Modular": '#E07A3C',
  "'70s Mono Lead": '#E59A38',
  "'70s Analog Bass": '#D96B43',
  "'70s Bass": '#D96B43',
  "'70s Poly & Brass": '#F0B849',
  'Strings & Tape': '#5CC9A7',
  'Vintage Keys': '#C89B54',
  'Cosmic & Seq': '#63B8DE',
  'EDM & Club': '#06B6D4',
  'Hip-Hop & R&B': '#F472B6',
  'Cinematic & Score': '#8B5CF6',
  'Arp & 960 Seq': '#22D3EE',
  'Gated & Pulse': '#FB7185',
  modular60s: '#E07A3C',
  lead70s: '#E59A38',
  bass70s: '#D96B43',
  poly70s: '#F0B849',
  strings70s: '#5CC9A7',
  keys60s70s: '#C89B54',
  cosmic70s: '#63B8DE',
  edmClub: '#06B6D4',
  hiphopRnb: '#F472B6',
  cinematic: '#8B5CF6',
  arpSeq: '#22D3EE',
  gatedPulse: '#FB7185',
  crazyFx: '#F97316',
  // VOLTA & Orchestra categories
  "Vintage '74 Analog": '#F59E0B',
  'West-Coast & TZ-FM': '#A855F7',
  'Modern Cytomic Hybrid': '#06B6D4',
  'Super-Synth Morph': '#34D399',
  'ARCO Strings': '#E8B86D',
  'CORNU Brass': '#F29F4B',
  'AULOS Woodwinds': '#6EE7B7',
  'Rock & Metal': '#EF4444',
  // sampler / other
  Sampler: '#00DAF3', Drums: '#FF8C00', Vocal: '#FF6E9E', Default: '#B84DFF',
  // Discovered by Pulse
  'Discovered by Pulse': '#FF2E88',
  pulseDiscovered: '#FF2E88',
  pulse_discovered: '#FF2E88',
  'pulse-discovered': '#FF2E88',
  pulse: '#FF2E88',
};

export const accentFor = (category?: string): string => CATEGORY_ACCENT[category || 'Default'] || CATEGORY_ACCENT.Default;

/** Cheap deterministic string hash (FNV-1a) → 32-bit unsigned. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Shift a hex colour's hue by generating a companion from the seed — keeps covers in-family but
 *  never identical. Returns an `hsl()` string. */
function companion(seed: number, baseHex: string): string {
  // derive an hsl from the accent, then rotate hue by a seed-driven amount
  const r = parseInt(baseHex.slice(1, 3), 16), g = parseInt(baseHex.slice(3, 5), 16), b = parseInt(baseHex.slice(5, 7), 16);
  const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, l = (max + min) / 2;
  const d = max - min; let hh = 0;
  if (d) {
    const rr = r / 255, gg = g / 255, bb = b / 255;
    hh = max === rr ? ((gg - bb) / d) % 6 : max === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4;
    hh *= 60; if (hh < 0) hh += 360;
  }
  const rot = (seed % 80) - 40; // ±40°, in-family
  return `hsl(${Math.round((hh + rot + 360) % 360)} 70% ${Math.round((0.32 + (l * 0.3)) * 100)}%)`;
}

/**
 * A CSS `background` string for a cover: a matte base, a seed-placed accent glow, a companion hue,
 * and a fine hatch — the same visual family as the design review, generated per preset.
 */
export function coverCss(seed: string, category?: string): string {
  const h = hash(seed);
  const accent = accentFor(category);
  const comp = companion(h, accent);
  const ang = h % 360;
  const px = 25 + (h % 50), py = 25 + ((h >> 8) % 50);
  return [
    `radial-gradient(120% 90% at ${px}% ${py}%, ${accent}cc, transparent 60%)`,
    `conic-gradient(from ${ang}deg at 60% 40%, ${comp}, #0b0b12 55%, ${comp})`,
    `linear-gradient(135deg, #0c0c11, #101018)`,
  ].join(',');
}

/**
 * Curated engineer notes for the ONDA factory bank — the teaching hooks. Keyed by preset name; the
 * gallery falls back to a preset's own `description`, then its tags. Kept here (not inline in the
 * bank) so the *why* of every sound lives in one reviewable place — the seed of Melos's ambient
 * teaching layer.
 */
export const PRESET_NOTES: Record<string, string> = {
  '808 Deep': 'A sine sub with just enough drive to survive small speakers. The pitch glide is what makes it read as an 808 and not just a low note.',
  'Reese Wide': 'Two detuned saws beating against each other — the movement is the unison, not an LFO. Mono the lows before you widen the top.',
  'Sub Bass': 'Almost a pure sine. Keep it centred and mono below 90 Hz; a panned sub disappears on a club system.',
  'Acid 303': 'A ladder filter with high resonance and envelope on the cutoff — the squelch is the filter self-oscillating as it opens.',
  'Supersaw': 'Seven saws spread in unison. Width comes from detune, not stereo tricks, so it stays powerful in mono and huge in surround.',
  'Hoover': 'The rave stab: detuned saws through a fast filter sweep. Best played as short stabs, not held.',
  'Pluck Bright': 'A short, filtered decay with the amp and filter envelopes moving together — the "pluck" is the two envelopes agreeing.',
  'Warm Keys': 'Gentle wavetable motion under a soft filter. The slight detune is what stops it sounding sterile and digital.',
  'Glass Pad': 'High harmonics under a slow LFO on the wavetable — evolving, never static. Hold a chord and let it move.',
  'Cinematic Swell': 'A long attack and a slow filter open — the tension is all in the envelope times. Automate the macro for a riser.',
  'Formant Vox': 'A vowel wavetable swept by the morph knob mimics a mouth opening. Small morph moves read as words.',
  'Noise Riser': 'Filtered noise with an upward pitch and filter ramp — the classic transition FX. Time it to land on the downbeat.',
  'Pulse Phrygian Oud Arp': 'Discovered by Pulse from high-speed ritual studies: tight zero-noise plucked 16ths build racing tension via filter cutoff sweep rather than white-noise hiss.',
  'Pulse Rodeo Warning Stabs': 'Discovered by Pulse: sharp 2–4.5 kHz brass-synth stabs timed to slice across micro-silence pockets and stereo-bouncing handclaps.',
  'Pulse Velvet Noir Strings': 'Discovered by Pulse: seductive slow-bloom cinema strings voiced warmly in the upper-mid lane so upright bass and mono club sub stay crystal-clear.',
  'Pulse Apex Brass Section Stabs': 'Discovered by Pulse from the 28-track Apex study: 8-player flared-bell big-band punches with fast tongue attack built to answer breath gaps and slice through micro-silence stops.',
  'Pulse Apex Subterranean Braam': 'Discovered by Pulse: physical bass trombone and tuba wall roaring with non-linear wave steepening in the wide rear cinema plane behind dry front percussion.',
  'Pulse Apex Cinema Horn Fanfare': 'Discovered by Pulse: 8-player French horn swell calibrated for heroic pre-drop builds and block-party anthem rises.',
  'Pulse Apex Lush Cinema Strings': 'Discovered by Pulse: sweeping 16-player silky string orchestra tuned to float cleanly above 220 Hz so mono 808 sub and woody upright bass never cloud.',
  'Pulse Apex Spiccato Chase': 'Discovered by Pulse: razor-tight 12-player bouncing 16th-note spiccato strings with rosin bite for high-speed racing builds and urgent pivots.',
  'Pulse Apex Noir Chamber Quartet': 'Discovered by Pulse: close-miked 4-player scoring string quartet for breathtaking stripped-back noir breakdowns and unforgettable acoustic outros.',
  'Pulse Apex 808 Portamento Sub': 'Discovered by Pulse: dead-center mono sine 808 with quick rubbery portamento slides and subtle 2nd-harmonic tube warmth (95–260 Hz) so it translates on earbuds and club rigs alike.',
  'Pulse Apex Booming Rodeo Tom': 'Discovered by Pulse: tight 18-inch rawhide physical floor tom tuned ultra-dry on the front plane to carry stripped breakdowns and bar-4 collision rolls.',
  'Pulse Apex Brass Fanfare': 'Discovered by Pulse: physical lip-valve solo/lead brass horn with crisp bright bell projection for racing themes and salsa/club horn hooks.',
};
