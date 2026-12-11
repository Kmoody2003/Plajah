import { FG, fulgurDefaults } from './params';

// Presets are named by sound, style and era, never by brand, model or artist.

export type FulgurCategory = 'clean' | 'funk' | 'jazz' | 'blues' | 'classic' | 'alt' | 'numetal' | 'metal' | 'lead' | 'studio';

export const FULGUR_CATEGORY_ORDER: FulgurCategory[] = ['clean', 'funk', 'jazz', 'blues', 'classic', 'alt', 'numetal', 'metal', 'lead', 'studio'];

export const FULGUR_CATEGORY_LABELS: Record<FulgurCategory, string> = {
  clean: 'Clean & Country',
  funk: 'Funk, Soul & R&B',
  jazz: 'Jazz',
  blues: 'Blues',
  classic: 'Classic Rock',
  alt: 'Grunge & Alternative',
  numetal: 'Nu-Metal & Drop-Tuned',
  metal: 'Metal & Industrial',
  lead: 'Lead Tones',
  studio: 'Studio & DI',
};

export type FulgurMacro = 'gain' | 'tone' | 'pick' | 'mute' | 'width' | 'room';

export const FULGUR_MACRO_ORDER: FulgurMacro[] = ['gain', 'tone', 'pick', 'mute', 'width', 'room'];

export const FULGUR_MACRO_LABELS: Record<FulgurMacro, string> = {
  gain: 'Amp Gain',
  tone: 'Bright',
  pick: 'Pick Attack',
  mute: 'Palm Mute',
  width: 'Stereo Width',
  room: 'Room Mic',
};

export interface FulgurPreset {
  id: string;
  name: string;
  category: FulgurCategory;
  description: string;
  params: Record<number, number>;
  macros: Record<FulgurMacro, number>;
}

const mk = (
  id: string,
  name: string,
  category: FulgurCategory,
  description: string,
  overrides: Record<number, number>,
): FulgurPreset => {
  const params = { ...fulgurDefaults(), ...overrides };
  return {
    id,
    name,
    category,
    description,
    params,
    macros: {
      gain: params[FG.GAIN]!,
      tone: 0.5,
      pick: 0.5,
      mute: params[FG.PALM]!,
      width: params[FG.WIDTH]!,
      room: params[FG.ROOM]!,
    },
  };
};

/** Macros move the rig, not a filter on top: gain is the amp's own gain pot, bright moves the
 *  amp's treble and presence (and the guitar's tone pot on the way down), pick moves the pick's
 *  hardness and where it strikes, mute is the palm on the strings, width is the stereo spread
 *  of the room and the double track, room is the room mic. */
export function expandFulgurMacros(base: Record<number, number>, m: Record<FulgurMacro, number>): Record<number, number> {
  const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const out = { ...fulgurDefaults(), ...base };
  out[FG.GAIN] = clamp(m.gain);
  const t = m.tone - 0.5;
  out[FG.TREBLE] = clamp((out[FG.TREBLE] ?? 0.5) + t * 0.7);
  out[FG.PRESENCE] = clamp((out[FG.PRESENCE] ?? 0.5) + t * 0.5);
  if (t < 0) out[FG.TONE] = clamp((out[FG.TONE] ?? 1) + t * 1.2);
  const k = m.pick - 0.5;
  out[FG.ATTACK] = clamp((out[FG.ATTACK] ?? 0.6) + k * 0.8);
  out[FG.PICK_POS] = clamp((out[FG.PICK_POS] ?? 0.35) - k * 0.4);
  out[FG.PALM] = clamp(m.mute);
  out[FG.WIDTH] = clamp(m.width);
  out[FG.ROOM] = clamp(m.room);
  return out;
}

const {
  PICKUP, COILS, BODY, TONE, ATTACK, PICK_POS, PALM, BUZZ, SUSTAIN, STRINGS, FINGERS, VIBRATO, DEAD,
  PEDAL, PEDAL_DRIVE, PEDAL_LEVEL, AMP, GAIN, BASS, MID, TREBLE, PRESENCE, MASTER, CUT, GATE,
  CAB, MIC, MIC_POS, ROOM, DOUBLE, WIDTH, OUTPUT, LOW_CUT, HIGH_CUT, PINCH,
} = FG;

// Pickup switch: 0 neck, 1 neck+mid, 2 mid, 3 mid+bridge, 4 bridge, 5 neck+bridge.
// Coils: 0 single, 1 wide single, 2 humbucker, 3 hot humbucker. Body: 0 bolt-on, 1 set neck, 2 semi, 3 archtop.
// Amps: 0 American clean, 1 British stack, 2 British chime, 3 modern high gain, 4 tweed, 5 direct.
// Cabs: 0 4x12 modern, 1 4x12 vintage, 2 2x12 alnico, 3 1x12 open, 4 4x10 open, 5 1x15 jazz.
// Mics: 0 dynamic, 1 ribbon, 2 condenser, 3 dynamic+ribbon. Pedal: 0 none, 1 overdrive, 2 fuzz.
// OUTPUT is calibrated per preset (scripts/audio/fulgurPresetLevels) so every preset plays at the
// same loudness.

export const FULGUR_PRESETS: FulgurPreset[] = [
  // ── Clean & Country ─────────────────────────────────────────────────────────────────────
  mk('clean-glass-single', 'Glassy Single-Coil Clean', 'clean',
    'Bolt-on single coils in the in-between position, into a big American clean amp and an open 2×12: bell-like, scooped and sparkling.',
    { [COILS]: 0, [PICKUP]: 3, [BODY]: 0, [ATTACK]: 0.55, [AMP]: 0, [GAIN]: 0.3, [BASS]: 0.45, [MID]: 0.4, [TREBLE]: 0.6, [CAB]: 2, [MIC]: 2, [MIC_POS]: 0.35, [ROOM]: 0.4, [WIDTH]: 0.9, [OUTPUT]: 0.93 }),
  mk('clean-arpeggio-shimmer', 'Wide Arpeggio Clean', 'clean',
    'Neck-and-middle single coils, condenser on an open 2×12 and a roomy pair of mics: ringing arpeggios with the strings spread across the stereo field.',
    { [COILS]: 0, [PICKUP]: 1, [BODY]: 0, [ATTACK]: 0.5, [AMP]: 0, [GAIN]: 0.3, [TREBLE]: 0.6, [CAB]: 2, [MIC]: 2, [ROOM]: 0.5, [WIDTH]: 1, [OUTPUT]: 0.78 }),
  mk('clean-country-twang', 'Country Twang Bridge', 'clean',
    'Wide single coil at the bridge, picked hard and close to the saddle with fresh strings, into a clean amp and an open 1×12: snap, spank and quack.',
    { [COILS]: 1, [PICKUP]: 4, [BODY]: 0, [ATTACK]: 0.85, [PICK_POS]: 0.15, [STRINGS]: 1, [AMP]: 0, [GAIN]: 0.35, [BASS]: 0.4, [MID]: 0.45, [TREBLE]: 0.65, [CAB]: 3, [MIC]: 0, [MIC_POS]: 0.3, [ROOM]: 0.25, [SUSTAIN]: 0.5, [OUTPUT]: 0.60 }),
  mk('clean-alt-verse', 'Quiet Verse Clean', 'clean',
    'Humbucker on the neck, clean American amp, room mic up: the hushed, chorus-free clean verse before the loud chorus kicks in.',
    { [COILS]: 2, [PICKUP]: 0, [BODY]: 1, [ATTACK]: 0.45, [AMP]: 0, [GAIN]: 0.3, [BASS]: 0.5, [TREBLE]: 0.5, [CAB]: 2, [MIC]: 3, [ROOM]: 0.45, [WIDTH]: 0.9, [OUTPUT]: 0.57 }),

  // ── Funk, Soul & R&B ────────────────────────────────────────────────────────────────────
  mk('funk-scratch', 'Funk Scratch Rhythm', 'funk',
    'Single coils between middle and bridge, the fret hand half-muting for the scratches, into a clean amp and an open 4×10: tight sixteenths with a percussive chank.',
    { [COILS]: 0, [PICKUP]: 3, [BODY]: 0, [ATTACK]: 0.6, [PICK_POS]: 0.3, [DEAD]: 0.25, [AMP]: 0, [GAIN]: 0.3, [BASS]: 0.45, [MID]: 0.55, [TREBLE]: 0.5, [CAB]: 4, [MIC]: 3, [MIC_POS]: 0.55, [ROOM]: 0.25, [SUSTAIN]: 0.4, [OUTPUT]: 0.97 }),
  mk('funk-chicken-pick', 'Sixties Soul Chicken-Pick', 'funk',
    'Bridge single coil, picked short and close to the bridge with the palm resting, into a small tweed combo just clean: the stabbing rhythm parts of 60s soul records.',
    { [COILS]: 0, [PICKUP]: 4, [BODY]: 0, [ATTACK]: 0.75, [PICK_POS]: 0.2, [PALM]: 0.3, [AMP]: 4, [GAIN]: 0.3, [BASS]: 0.45, [TREBLE]: 0.6, [CAB]: 3, [MIC]: 0, [ROOM]: 0.3, [SUSTAIN]: 0.35, [OUTPUT]: 0.88 }),
  mk('funk-neosoul-neck', 'Neo-Soul Neck Chords', 'funk',
    'Neck single coil, played with the thumb and fingers, warm clean amp and a ribbon: soft, round extended chords and double-stop fills.',
    { [COILS]: 0, [PICKUP]: 0, [BODY]: 0, [FINGERS]: 0.8, [ATTACK]: 0.4, [TONE]: 0.8, [AMP]: 0, [GAIN]: 0.3, [BASS]: 0.5, [TREBLE]: 0.45, [CAB]: 2, [MIC]: 1, [ROOM]: 0.35, [VIBRATO]: 0.35, [OUTPUT]: 0.68 }),
  mk('funk-rock-purple', 'Funk-Rock Screamer', 'funk',
    'Bridge single coil through an overdrive into the chiming British combo: funky rhythm one moment, a screaming, vibrato-soaked solo the next.',
    { [COILS]: 0, [PICKUP]: 4, [BODY]: 0, [ATTACK]: 0.7, [PEDAL]: 1, [PEDAL_DRIVE]: 0.55, [PEDAL_LEVEL]: 0.7, [AMP]: 2, [GAIN]: 0.6, [CUT]: 0.45, [MASTER]: 0.85, [CAB]: 2, [MIC]: 3, [ROOM]: 0.35, [VIBRATO]: 0.85, [OUTPUT]: 0.80 }),

  // ── Jazz ────────────────────────────────────────────────────────────────────────────────
  mk('jazz-archtop', 'Hollow Archtop Jazz', 'jazz',
    'Full-hollow archtop, neck humbucker with the tone rolled back, flatwound-feel strings and the thumb, into a clean amp and a 1×15: warm, woody comping and lines.',
    { [COILS]: 2, [PICKUP]: 0, [BODY]: 3, [TONE]: 0.65, [ATTACK]: 0.35, [FINGERS]: 1, [STRINGS]: 0.3, [PICK_POS]: 0.7, [BUZZ]: 0, [AMP]: 0, [GAIN]: 0.3, [BASS]: 0.5, [MID]: 0.55, [TREBLE]: 0.5, [CAB]: 5, [MIC]: 3, [MIC_POS]: 0.35, [ROOM]: 0.35, [OUTPUT]: 0.43 }),
  mk('jazz-semi-warm', 'Semi-Hollow Warm Lines', 'jazz',
    'Semi-hollow with a neck humbucker, picked lightly, into a tweed combo on the edge: the warm, slightly hairy tone of soul-jazz and fusion lines.',
    { [COILS]: 2, [PICKUP]: 0, [BODY]: 2, [TONE]: 0.75, [ATTACK]: 0.45, [STRINGS]: 0.5, [AMP]: 4, [GAIN]: 0.4, [BASS]: 0.5, [TREBLE]: 0.45, [CAB]: 3, [MIC]: 1, [ROOM]: 0.35, [VIBRATO]: 0.3, [OUTPUT]: 0.56 }),

  // ── Blues ───────────────────────────────────────────────────────────────────────────────
  mk('blues-chime-lead', 'Chime Combo Blues Lead', 'blues',
    'Neck single coil into the chiming British combo turned up, alnico 2×12: bends and vibrato that bloom into the amp.',
    { [COILS]: 0, [PICKUP]: 0, [BODY]: 0, [ATTACK]: 0.6, [AMP]: 2, [GAIN]: 0.65, [BASS]: 0.45, [TREBLE]: 0.55, [CUT]: 0.4, [MASTER]: 0.9, [CAB]: 2, [MIC]: 3, [ROOM]: 0.35, [VIBRATO]: 0.8, [OUTPUT]: 0.81 }),
  mk('blues-tweed-breakup', 'Tweed Breakup Blues', 'blues',
    'Set-neck humbuckers into a cranked tweed combo: clean when you play soft, gritty when you dig in — the amp does the dynamics.',
    { [COILS]: 2, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.6, [AMP]: 4, [GAIN]: 0.65, [BASS]: 0.45, [TREBLE]: 0.55, [MASTER]: 0.9, [CAB]: 3, [MIC]: 0, [ROOM]: 0.35, [VIBRATO]: 0.7, [OUTPUT]: 0.53 }),
  mk('blues-texas-single', 'Texas Single-Coil Lead', 'blues',
    'Heavy strings, single coil at the neck through an overdrive into a clean amp and 4×10: fat, stinging, behind-the-beat blues rock.',
    { [COILS]: 0, [PICKUP]: 0, [BODY]: 0, [ATTACK]: 0.8, [STRINGS]: 0.85, [PEDAL]: 1, [PEDAL_DRIVE]: 0.35, [PEDAL_LEVEL]: 0.8, [AMP]: 0, [GAIN]: 0.5, [MID]: 0.6, [CAB]: 4, [MIC]: 0, [ROOM]: 0.3, [VIBRATO]: 0.9, [OUTPUT]: 0.49 }),

  // ── Classic Rock ────────────────────────────────────────────────────────────────────────
  mk('classic-crunch-stack', 'Classic Crunch Stack', 'classic',
    'Bridge humbucker into a British stack with the master up and a vintage 4×12, double-tracked: the open-chord crunch of 70s rock.',
    { [COILS]: 2, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.65, [AMP]: 1, [GAIN]: 0.7, [BASS]: 0.45, [MID]: 0.65, [TREBLE]: 0.6, [PRESENCE]: 0.55, [MASTER]: 0.85, [CAB]: 1, [MIC]: 0, [MIC_POS]: 0.3, [ROOM]: 0.3, [DOUBLE]: 1, [WIDTH]: 0.85, [OUTPUT]: 0.71 }),
  mk('classic-chime-jangle', 'Chime Jangle Rock', 'classic',
    'Single coils into the chiming British combo, strummed: the bright, jangling rhythm guitar of 60s British pop and rock.',
    { [COILS]: 0, [PICKUP]: 1, [BODY]: 0, [ATTACK]: 0.6, [AMP]: 2, [GAIN]: 0.45, [TREBLE]: 0.65, [CUT]: 0.3, [CAB]: 2, [MIC]: 0, [ROOM]: 0.35, [DOUBLE]: 1, [WIDTH]: 0.8, [OUTPUT]: 0.82 }),
  mk('classic-heavy-riff', 'Seventies Heavy Riff', 'classic',
    'Set-neck humbuckers, British stack fully cranked, a ribbon and a dynamic on a vintage 4×12: the doom-laden riffs of early heavy rock.',
    { [COILS]: 2, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.7, [AMP]: 1, [GAIN]: 0.85, [BASS]: 0.55, [MID]: 0.6, [MASTER]: 0.9, [CAB]: 1, [MIC]: 3, [ROOM]: 0.3, [DOUBLE]: 1, [WIDTH]: 0.9, [OUTPUT]: 0.67 }),
  mk('classic-hot-rod-80s', 'Eighties Hot-Rodded Stack', 'classic',
    'Hot bridge humbucker, an overdrive pushing the British stack harder, modern 4×12: the tight, saturated rhythm and lead tone of 80s hard rock.',
    { [COILS]: 3, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.75, [PEDAL]: 1, [PEDAL_DRIVE]: 0.2, [PEDAL_LEVEL]: 0.85, [AMP]: 1, [GAIN]: 0.8, [MID]: 0.55, [PRESENCE]: 0.6, [CAB]: 0, [MIC]: 0, [ROOM]: 0.25, [GATE]: 0.25, [DOUBLE]: 1, [OUTPUT]: 0.71 }),

  // ── Grunge & Alternative ────────────────────────────────────────────────────────────────
  mk('alt-fuzz-wall', 'Grunge Fuzz Wall', 'alt',
    'Humbucker into a germanium fuzz into a British stack, double-tracked: the thick, woolly wall of the loud choruses.',
    { [COILS]: 2, [PICKUP]: 4, [PEDAL]: 2, [PEDAL_DRIVE]: 0.85, [PEDAL_LEVEL]: 0.45, [AMP]: 1, [GAIN]: 0.35, [MID]: 0.45, [CAB]: 1, [ROOM]: 0.35, [DOUBLE]: 1, [WIDTH]: 0.9, [OUTPUT]: 0.67 }),
  mk('alt-dropd-crunch', 'Nineties Drop-D Crunch', 'alt',
    'Bridge humbucker on the British stack with the mids up, played in drop D: sludgy, mid-heavy 90s alternative riffs.',
    { [COILS]: 2, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.7, [AMP]: 1, [GAIN]: 0.75, [BASS]: 0.6, [MID]: 0.7, [MASTER]: 0.85, [CAB]: 1, [MIC]: 3, [ROOM]: 0.3, [DOUBLE]: 1, [OUTPUT]: 0.69 }),
  mk('alt-sludge-doom', 'Sludge Fuzz Doom', 'alt',
    'Fuzz flat out into the high-gain amp with the bass up and the room mic open: slow, enormous, down-tuned sludge.',
    { [COILS]: 3, [PICKUP]: 4, [BODY]: 1, [PEDAL]: 2, [PEDAL_DRIVE]: 0.95, [PEDAL_LEVEL]: 0.4, [AMP]: 3, [GAIN]: 0.45, [BASS]: 0.65, [MID]: 0.5, [CAB]: 1, [MIC]: 3, [ROOM]: 0.45, [DOUBLE]: 1, [OUTPUT]: 0.62 }),

  // ── Nu-Metal & Drop-Tuned ───────────────────────────────────────────────────────────────
  mk('numetal-chug', 'Drop-Tuned Nu-Metal Chug', 'numetal',
    'Hot humbucker, overdrive as a tight boost into the modern high-gain amp, modern 4×12, gate on, double-tracked hard left and right: huge, bouncy down-tuned chugs.',
    { [COILS]: 3, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.8, [PICK_POS]: 0.2, [PALM]: 0.35, [PEDAL]: 1, [PEDAL_DRIVE]: 0.1, [PEDAL_LEVEL]: 0.9, [AMP]: 3, [GAIN]: 0.75, [BASS]: 0.55, [MID]: 0.4, [TREBLE]: 0.6, [PRESENCE]: 0.6, [GATE]: 0.55, [CAB]: 0, [MIC]: 3, [MIC_POS]: 0.35, [ROOM]: 0.1, [DOUBLE]: 1, [WIDTH]: 1, [LOW_CUT]: 0.45, [HIGH_CUT]: 0.2, [OUTPUT]: 0.74 }),
  mk('numetal-open', 'Nu-Metal Open Chords', 'numetal',
    'The same rig with the palm off the strings: the ringing, detuned power chords of the chorus.',
    { [COILS]: 3, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.75, [PICK_POS]: 0.25, [PEDAL]: 1, [PEDAL_DRIVE]: 0.1, [PEDAL_LEVEL]: 0.9, [AMP]: 3, [GAIN]: 0.7, [BASS]: 0.55, [MID]: 0.45, [TREBLE]: 0.55, [PRESENCE]: 0.55, [GATE]: 0.45, [CAB]: 0, [MIC]: 3, [ROOM]: 0.2, [DOUBLE]: 1, [WIDTH]: 1, [LOW_CUT]: 0.4, [HIGH_CUT]: 0.2, [OUTPUT]: 0.70 }),
  mk('numetal-staccato', 'Staccato Odd-Meter Riffs', 'numetal',
    'Tight, gated and palm-muted with the mids pushed: fast, choppy, stop-start riffing that cuts off dead between notes.',
    { [COILS]: 3, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.85, [PICK_POS]: 0.2, [PALM]: 0.5, [PEDAL]: 1, [PEDAL_DRIVE]: 0.15, [PEDAL_LEVEL]: 0.85, [AMP]: 3, [GAIN]: 0.65, [MID]: 0.6, [GATE]: 0.75, [SUSTAIN]: 0.4, [CAB]: 0, [MIC]: 0, [ROOM]: 0.1, [DOUBLE]: 1, [WIDTH]: 1, [LOW_CUT]: 0.45, [OUTPUT]: 0.74 }),
  mk('numetal-clean-verse', 'Nu-Metal Eerie Clean', 'numetal',
    'Neck humbucker, clean American amp, condenser and a big room: the creepy clean verse arpeggios before the drop.',
    { [COILS]: 2, [PICKUP]: 0, [BODY]: 1, [ATTACK]: 0.5, [AMP]: 0, [GAIN]: 0.3, [BASS]: 0.5, [MID]: 0.4, [TREBLE]: 0.55, [CAB]: 2, [MIC]: 2, [ROOM]: 0.6, [WIDTH]: 1, [OUTPUT]: 0.54 }),

  // ── Metal & Industrial ──────────────────────────────────────────────────────────────────
  mk('metal-industrial-grind', 'Industrial Shock-Rock Grind', 'metal',
    'Hot humbucker into the high-gain amp, mids scooped, heavy gate: the grinding, mechanical chug of industrial shock-rock.',
    { [COILS]: 3, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.8, [PALM]: 0.3, [PEDAL]: 1, [PEDAL_DRIVE]: 0.2, [PEDAL_LEVEL]: 0.8, [AMP]: 3, [GAIN]: 0.85, [BASS]: 0.6, [MID]: 0.3, [TREBLE]: 0.65, [PRESENCE]: 0.65, [GATE]: 0.7, [CAB]: 0, [MIC]: 0, [ROOM]: 0.15, [DOUBLE]: 1, [WIDTH]: 1, [LOW_CUT]: 0.45, [OUTPUT]: 0.74 }),
  mk('metal-modern-tight', 'Modern Metal Rhythm', 'metal',
    'Boosted high-gain amp, tight low end, dynamic and ribbon on a modern 4×12: precise, articulate metal rhythm.',
    { [COILS]: 3, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.85, [PICK_POS]: 0.15, [PALM]: 0.25, [PEDAL]: 1, [PEDAL_DRIVE]: 0.05, [PEDAL_LEVEL]: 1, [AMP]: 3, [GAIN]: 0.7, [BASS]: 0.5, [MID]: 0.5, [TREBLE]: 0.6, [PRESENCE]: 0.55, [GATE]: 0.6, [CAB]: 0, [MIC]: 3, [ROOM]: 0.1, [DOUBLE]: 1, [WIDTH]: 1, [LOW_CUT]: 0.5, [HIGH_CUT]: 0.25, [OUTPUT]: 0.72 }),
  mk('metal-thrash-stack', 'Eighties Thrash Stack', 'metal',
    'Overdrive slamming the British stack, mids scooped, vintage 4×12: fast, galloping 80s thrash.',
    { [COILS]: 3, [PICKUP]: 4, [BODY]: 1, [ATTACK]: 0.85, [PALM]: 0.35, [PEDAL]: 1, [PEDAL_DRIVE]: 0.25, [PEDAL_LEVEL]: 0.9, [AMP]: 1, [GAIN]: 0.9, [BASS]: 0.6, [MID]: 0.35, [TREBLE]: 0.65, [GATE]: 0.5, [CAB]: 1, [MIC]: 0, [ROOM]: 0.15, [DOUBLE]: 1, [OUTPUT]: 0.71 }),

  // ── Lead Tones ──────────────────────────────────────────────────────────────────────────
  mk('lead-pinch-squeal', 'Pinch-Harmonic Squeal Lead', 'lead',
    'Hot bridge humbucker, boosted high-gain amp and wide vibrato, pinch harmonics on: squealing artificial harmonics over a heavy rhythm.',
    { [COILS]: 3, [PICKUP]: 4, [PINCH]: 0.6, [PEDAL]: 1, [PEDAL_DRIVE]: 0.2, [PEDAL_LEVEL]: 0.85, [AMP]: 3, [GAIN]: 0.8, [MID]: 0.6, [CAB]: 0, [MIC]: 3, [ROOM]: 0.3, [VIBRATO]: 1, [GATE]: 0.35, [OUTPUT]: 0.71 }),
  mk('lead-singing-neck', 'Singing Neck Lead', 'lead',
    'Neck humbucker, tone a touch down, overdrive into the British stack: smooth, vocal, endlessly sustaining melodies.',
    { [COILS]: 2, [PICKUP]: 0, [BODY]: 1, [TONE]: 0.8, [ATTACK]: 0.55, [SUSTAIN]: 0.9, [PEDAL]: 1, [PEDAL_DRIVE]: 0.5, [PEDAL_LEVEL]: 0.75, [AMP]: 1, [GAIN]: 0.75, [MID]: 0.65, [MASTER]: 0.85, [CAB]: 1, [MIC]: 3, [ROOM]: 0.4, [VIBRATO]: 0.9, [OUTPUT]: 0.71 }),
  mk('lead-fuzz-psych', 'Psychedelic Fuzz Lead', 'lead',
    'Single coil at the neck, fuzz into the chiming combo with the cut low: wild, octave-y 60s psychedelic leads.',
    { [COILS]: 0, [PICKUP]: 0, [BODY]: 0, [ATTACK]: 0.7, [PEDAL]: 2, [PEDAL_DRIVE]: 0.75, [PEDAL_LEVEL]: 0.5, [AMP]: 2, [GAIN]: 0.5, [CUT]: 0.2, [CAB]: 2, [MIC]: 3, [ROOM]: 0.4, [VIBRATO]: 1, [OUTPUT]: 0.79 }),

  // ── Studio & DI ─────────────────────────────────────────────────────────────────────────
  mk('studio-di', 'Direct Guitar DI', 'studio',
    'The guitar straight into the desk, no amp and no cabinet: the clean pickup signal, for re-amping or for a glassy direct sound.',
    { [COILS]: 0, [PICKUP]: 3, [BODY]: 0, [AMP]: 5, [ROOM]: 0, [OUTPUT]: 0.79, [LOW_CUT]: 0.1, [HIGH_CUT]: 0 }),
];

export const DEFAULT_FULGUR_PRESET = FULGUR_PRESETS.find((p) => p.id === 'classic-crunch-stack')!;
