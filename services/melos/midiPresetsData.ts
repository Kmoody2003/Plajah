// Curated 138-entry MIDI Scoring & Rock/Metal/Nu-Metal/Jazz/Blues/Cinema Chord Progression Catalog.
// Every chordId is validated against CHORDS in services/melos/theory.ts.

export type MidiEmotion =
  | 'heroic'
  | 'dark'
  | 'melancholic'
  | 'aggressive'
  | 'tense'
  | 'euphoric'
  | 'dreamy'
  | 'romantic'
  | 'groovy'
  | 'mysterious'
  | 'rebellious'
  | 'bittersweet'
  | 'haunting'
  | 'triumphant'
  | 'chill';

export type MidiGenre =
  | 'numetal'
  | 'metal'
  | 'rock'
  | 'cinema'
  | 'jazz'
  | 'blues'
  | 'edm'
  | 'hiphop'
  | 'rnb'
  | 'classical';

export type MidiEra =
  | '1930s-40s'
  | '1950s'
  | '1960s'
  | '1970s'
  | '1980s'
  | '1990s'
  | '2000s'
  | '2010s'
  | '2020s'
  | 'timeless';

export type MidiRhythmPattern =
  | 'sustain'
  | 'chug-8th'
  | 'numetal-sync'
  | 'gallop'
  | 'power-stab'
  | 'djent-poly'
  | 'ostinato-16th'
  | 'arpeggio-8th'
  | 'arpeggio-16th'
  | 'jazz-comp'
  | 'blues-shuffle'
  | 'bossa-clave'
  | 'waltz-34'
  | 'epic-swell'
  | 'broken-ballad';

export interface MidiChordStep {
  /** Chromatic semitone offset from the chosen key root (0..11 or negative/octave). */
  offsetSemis: number;
  /** Chord id from CHORDS in theory.ts. */
  chordId: string;
  /** Duration in beats (default 4 = 1 bar in 4/4). */
  beats: number;
  /** Optional chromatic slash bass offset from key root. */
  bassOffset?: number;
}

export interface MidiScoringPreset {
  id: string;
  name: string;
  genre: MidiGenre;
  style: string;
  era: MidiEra;
  emotions: MidiEmotion[];
  bpm: number;
  pattern: MidiRhythmPattern;
  /** Default MIDI root octave (e.g. 36=C2 for drop-tuned metal, 48=C3 for cinema/jazz). */
  baseOctave: number;
  description: string;
  steps: MidiChordStep[];
}

const s = (offsetSemis: number, chordId: string, beats = 4, bassOffset?: number): MidiChordStep =>
  bassOffset === undefined ? { offsetSemis, chordId, beats } : { offsetSemis, chordId, beats, bassOffset };

const p = (
  id: string,
  name: string,
  genre: MidiGenre,
  style: string,
  era: MidiEra,
  emotions: MidiEmotion[],
  bpm: number,
  pattern: MidiRhythmPattern,
  baseOctave: number,
  description: string,
  steps: MidiChordStep[],
): MidiScoringPreset => ({
  id, name, genre, style, era, emotions, bpm, pattern, baseOctave, description, steps,
});

export const MIDI_PRESETS: MidiScoringPreset[] = [
  // ═══════════════════════════════════════════════════════════════════════════
  // 1. NU-METAL (22 Presets — Drop-D/C/B/A, Phrygian Crush, Deftones, Linkin, Korn, Slipknot, SOAD)
  // ═══════════════════════════════════════════════════════════════════════════
  p('nm-hybrid-anthem', 'Hybrid Theory Drop Chorus', 'numetal', 'Linkin Atmospheric', '2000s', ['aggressive', 'melancholic', 'heroic'], 105, 'power-stab', 36,
    'Massive 2000s drop-tuned nu-metal chorus blending soaring power-add9 walls with angsty minor drive.',
    [s(0, 'drop5'), s(8, 'pow-add9'), s(3, 'drop5'), s(10, 'pow-add9')]),
  p('nm-meteora-clean-arp', 'Meteora Clean Intro Arp', 'numetal', 'Linkin Atmospheric', '2000s', ['melancholic', 'bittersweet', 'haunting'], 96, 'arpeggio-8th', 48,
    'Brooding clean guitar/piano nu-metal intro arpeggiating open m(add9) and power-9 shapes before the drop.',
    [s(0, 'numetal-m9-no5'), s(8, 'pow-add9'), s(5, 'numetal-m9-no5'), s(10, 'pow-add9')]),
  p('nm-deftones-white-pony', 'White Pony Shoegaze Drop', 'numetal', 'Deftones Dream-Metal', '2000s', ['dreamy', 'dark', 'haunting'], 92, 'power-stab', 36,
    'Lush floating maj7-no3 and power-maj7 drop-C chords colliding ethereal shoegaze with crushing distortion.',
    [s(0, 'deftones-maj7no3'), s(5, 'pow-maj7'), s(3, 'deftones-maj7no3'), s(1, 'pow-b2-8')]),
  p('nm-deftones-fur-grind', 'Around the Fur Phrygian Drop', 'numetal', 'Deftones Dream-Metal', '1990s', ['aggressive', 'rebellious', 'tense'], 112, 'numetal-sync', 36,
    'Heavy syncopated drop-C# Phrygian half-step crushes snapping between root and flat-second dissonance.',
    [s(0, 'drop5', 2), s(1, 'pow-b2', 2), s(0, 'drop5', 2), s(3, 'pow-maj7', 2), s(0, 'drop5', 2), s(1, 'pow-b2-8', 2), s(10, 'drop5', 4)]),
  p('nm-korn-7string-bounce', '7-String Drop-A Bounce', 'numetal', 'Korn / 7-String Groove', '1990s', ['dark', 'aggressive', 'groovy'], 98, 'numetal-sync', 33,
    'Bouncy hip-hop-influenced 7-string nu-metal groove slamming low A-string octaves and tritone accents.',
    [s(0, 'pow-sub', 2), s(1, 'pow-b2-8', 2), s(0, 'drop5', 2), s(6, 'pow-b5', 2), s(0, 'pow-sub', 2), s(1, 'pow-b2', 2), s(3, 'pow48', 4)]),
  p('nm-korn-blind-dissonance', 'Dissonant Creep Arpeggio', 'numetal', 'Korn / 7-String Groove', '1990s', ['haunting', 'tense', 'dark'], 94, 'arpeggio-8th', 45,
    'Sinister high-string nu-metal dissonant chord voicings stacking flat-9s and tritones for eerie verses.',
    [s(0, 'numetal-tritone9'), s(1, 'numetal-mb9'), s(0, 'numetal-tritone9'), s(6, 'numetal-b2-b5')]),
  p('nm-slipknot-iowa-dropb', 'Iowa Drop-B Assault', 'numetal', 'Slipknot Heavy Drop', '2000s', ['aggressive', 'dark', 'rebellious'], 136, 'numetal-sync', 35,
    'Relentless Drop-B syncopated riff hammering semitone crushes, diminished stabs, and low-string chugs.',
    [s(0, 'drop5', 2), s(1, 'pow-b2-8', 2), s(3, 'drop5', 2), s(1, 'numetal-b2-b5', 2), s(0, 'drop5', 2), s(6, 'pow-b5-8', 2), s(1, 'pow-b2-8', 4)]),
  p('nm-slipknot-duality-hook', 'Duality Melodic Rage', 'numetal', 'Slipknot Heavy Drop', '2000s', ['aggressive', 'rebellious', 'heroic'], 144, 'chug-8th', 35,
    'Driving aggressive verse-to-chorus nu-metal riff with evil power-♭9 and dark ♭6 tension lifts.',
    [s(0, 'drop5'), s(1, 'pow-addb9'), s(8, 'pow-addb6'), s(7, 'pow-b5-8')]),
  p('nm-soad-phrygian-chop', 'Armenian Phrygian Chop', 'numetal', 'SOAD Harmonic-Metal', '2000s', ['rebellious', 'tense', 'aggressive'], 128, 'numetal-sync', 36,
    'Exotic harmonic-minor & Phrygian Dominant drop-C progression flipping wildly between Eastern drama and fury.',
    [s(0, 'drop5', 2), s(1, 'metal-phryg-dom', 2), s(4, 'pow-addb6', 2), s(1, 'pow-b2', 2), s(0, 'drop5', 4), s(7, 'metal-phryg-dom', 4)]),
  p('nm-soad-aerials-soar', 'Aerials Hypnotic Arpeggio', 'numetal', 'SOAD Harmonic-Metal', '2000s', ['melancholic', 'haunting', 'heroic'], 82, 'arpeggio-8th', 48,
    'Sweeping hypnotic 6/8-feel clean arpeggios gliding through open Drop-C voicings.',
    [s(0, 'numetal-m9-no5'), s(10, 'pow-add9'), s(8, 'pow-add9'), s(7, 'pow-addb9')]),
  p('nm-bizkit-bounce-groove', 'Bounce Rap-Metal Groove', 'numetal', 'Rap-Metal Bounce', '1990s', ['groovy', 'rebellious', 'aggressive'], 96, 'numetal-sync', 36,
    'Head-nodding boom-bap-meets-drop-guitar bounce locking inverted fourths and octave stabs.',
    [s(0, 'drop5', 2), s(0, 'pow4', 2), s(3, 'drop5', 2), s(1, 'pow-b2', 2), s(0, 'drop5', 2), s(5, 'pow48', 2), s(6, 'pow-b5', 4)]),
  p('nm-evanescence-gothic-piano', 'Gothic Nu-Metal Tragedy', 'numetal', 'Gothic Nu-Metal', '2000s', ['melancholic', 'haunting', 'romantic'], 94, 'broken-ballad', 48,
    'Dramatic piano-and-drop-guitar progression weaving tragic minor chords with power-add9 choruses.',
    [s(0, 'min'), s(8, 'pow-add9'), s(5, 'grunge-mb6'), s(7, 'metal-phryg-dom')]),
  p('nm-breaking-benjamin-9', 'Post-Grunge Power-9 Anthem', 'numetal', 'Alt-Metal / Post-Grunge', '2000s', ['heroic', 'melancholic', 'aggressive'], 118, 'chug-8th', 38,
    'Soaring Drop-C/Drop-D stacked power-add9 anthem built for huge vocal hooks and stadium choruses.',
    [s(0, 'pow-add9-8'), s(8, 'pow-add9'), s(3, 'pow-add9-8'), s(10, 'drop5')]),
  p('nm-tool-quartal-spiral', 'Lateralus Dark Quartal', 'numetal', 'Prog Alt-Metal', '2000s', ['mysterious', 'dark', 'tense'], 110, 'power-stab', 38,
    'Hypnotic Drop-D quartal and power-add11 drone progression rotating around dark minor intervals.',
    [s(0, 'pow-add11'), s(3, 'prog-quartal'), s(5, 'pow-add11'), s(10, 'drop5')]),
  p('nm-chevelle-dropc-drive', 'Drop-C Red Tension', 'numetal', 'Alt-Metal / Post-Grunge', '2000s', ['tense', 'aggressive', 'melancholic'], 124, 'chug-8th', 36,
    'Relentless brooding Drop-C alt-metal cadence contrasting dark ♭6 stabs with wide add11 chords.',
    [s(0, 'drop5'), s(8, 'pow-addb6'), s(5, 'pow-add11'), s(3, 'pow-add9')]),
  p('nm-mudvayne-math-tritone', 'Math-Nu Tritone Snap', 'numetal', 'Technical Nu-Metal', '2000s', ['aggressive', 'tense', 'dark'], 132, 'djent-poly', 36,
    'Angular syncopated nu-metal riff firing tritone-add9 and flat-2 power clusters.',
    [s(0, 'numetal-tritone9', 2), s(0, 'drop5', 2), s(1, 'pow-b2-8', 2), s(6, 'pow-b5-8', 2), s(3, 'drop5', 4), s(1, 'numetal-b2-b5', 4)]),
  p('nm-disturbed-staccato-chug', 'Staccato Sickness Chug', 'numetal', 'Groove Nu-Metal', '2000s', ['aggressive', 'groovy', 'rebellious'], 106, 'numetal-sync', 36,
    'Tightly muted rhythmic drop-tuned staccato gallop hitting root, ♭2, and ♭3 power walls.',
    [s(0, 'drop5', 2), s(3, 'drop5', 2), s(1, 'pow-b2', 2), s(0, 'drop5', 2), s(5, 'drop5', 2), s(6, 'pow-b5', 2), s(3, 'drop5', 4)]),
  p('nm-paparoach-dropd-hook', 'Last Resort Drop-D Riff', 'numetal', 'Nu-Metal / Rap-Rock', '2000s', ['rebellious', 'aggressive', 'heroic'], 116, 'chug-8th', 38,
    'Catchy descending bassline Drop-D progression uniting punk urgency with nu-metal heaviness.',
    [s(0, 'drop5'), s(11, 'pow-addb6', 4, 11), s(9, 'pow-add9'), s(7, 'drop5')]),
  p('nm-staticx-industrial-disco', 'Evil Industrial Nu-Pulse', 'numetal', 'Industrial Nu-Metal', '1990s', ['aggressive', 'groovy', 'dark'], 128, 'ostinato-16th', 36,
    'Machine-locked 16th-note industrial nu-metal synth & drop-guitar pulse pounding 1–♭2–♭5.',
    [s(0, 'drop5', 2), s(1, 'pow-b2', 2), s(0, 'drop5', 2), s(6, 'pow-b5', 2), s(0, 'drop5', 2), s(1, 'pow-b2-8', 2), s(3, 'drop5', 4)]),
  p('nm-incubus-funk-alt', 'Morning View Alt-Funk', 'numetal', 'Funk Alt-Metal', '2000s', ['dreamy', 'groovy', 'bittersweet'], 102, 'arpeggio-8th', 48,
    'Sophisticated extended alt-metal voicings pairing djent-style m11 chords with dreamy maj7s.',
    [s(0, 'djent-m11-no5'), s(8, 'deftones-maj7no3'), s(5, 'pow-add9'), s(10, 'maj9')]),
  p('nm-sevendust-melodic-drop', 'Drop-B Melodic Groove', 'numetal', 'Heavy Melodic Nu-Metal', '2000s', ['aggressive', 'heroic', 'groovy'], 108, 'numetal-sync', 35,
    'Crushing low Drop-B chug verses opening into soaring minor-to-major stadium hooks.',
    [s(0, 'drop5'), s(3, 'pow-add9'), s(8, 'pow-add11'), s(10, 'drop5')]),
  p('nm-bmth-cyber-numetal', '2020s Cyber Nu-Metal', 'numetal', 'Modern Nu-Metalcore', '2020s', ['aggressive', 'euphoric', 'dark'], 140, 'power-stab', 35,
    'Hyper-modern hybrid metalcore/nu-metal progression contrasting neon synth-friendly maj7s with Drop-B slams.',
    [s(0, 'drop5'), s(8, 'pow-maj7'), s(3, 'pow-add9-8'), s(1, 'pow-b2-8')]),

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. METAL (22 Presets — Sabbath Doom, Maiden Gallop, Thrash, Melodeath, Metalcore, Djent, Black, Prog)
  // ═══════════════════════════════════════════════════════════════════════════
  p('mt-sabbath-doom-tritone', 'Sabbath 1970 Doom Tritone', 'metal', 'Classic Doom Metal', '1970s', ['dark', 'haunting', 'tense'], 68, 'power-stab', 36,
    'The birth of heavy metal: ominous slow octaves collapsing onto the devil’s tritone and diminished power.',
    [s(0, 'pow8', 4), s(6, 'pow-b5-8', 4), s(0, 'doom-dim-oct', 4), s(10, 'pow8', 2), s(11, 'pow8', 2)]),
  p('mt-maiden-gallop-anthem', 'Iron Maiden Twin Gallop', 'metal', 'NWOBHM / Heavy Metal', '1980s', ['heroic', 'triumphant', 'aggressive'], 160, 'gallop', 40,
    'Relentless galloping E-standard heavy metal battle progression i–♭VI–♭VII–i.',
    [s(0, 'pow8'), s(8, 'pow8'), s(10, 'pow8'), s(0, 'pow8')]),
  p('mt-metallica-thrash-climb', 'Master Thrash Chromatic', 'metal', '80s Bay Area Thrash', '1980s', ['aggressive', 'rebellious', 'tense'], 176, 'chug-8th', 40,
    'Razor-sharp down-picked chromatic thrash riff descending from the octave through the tritone.',
    [s(0, 'pow8', 2), s(10, 'pow8', 2), s(9, 'pow8', 2), s(8, 'pow8', 2), s(7, 'pow8', 2), s(6, 'pow-b5', 2), s(1, 'pow-b2', 2), s(0, 'pow8', 2)]),
  p('mt-fade-to-black-arp', 'Thrash Ballad Clean Arp', 'metal', 'Metal Ballad', '1980s', ['melancholic', 'bittersweet', 'haunting'], 112, 'arpeggio-8th', 45,
    'Iconic clean electric metal ballad arpeggio shifting from brooding minor power-9 into tragic open chords.',
    [s(0, 'pow-add9'), s(3, 'rock-stadium-maj'), s(10, 'pow-add9'), s(7, 'rock-stadium-min')]),
  p('mt-slayer-evil-phrygian', 'Reign in Thrash Evil', 'metal', 'Extreme Thrash', '1980s', ['aggressive', 'dark', 'tense'], 188, 'chug-8th', 39,
    'Atrociously fast dissonant half-step and tritone power crushes built for chaotic thrash assaults.',
    [s(0, 'pow8', 2), s(1, 'pow-b2', 2), s(6, 'pow-b5', 2), s(5, 'pow4', 2), s(1, 'numetal-b2-b5', 4), s(0, 'pow8', 4)]),
  p('mt-megadeth-spider-riff', 'Chromatic Thrash Spider', 'metal', 'Technical Thrash', '1990s', ['tense', 'aggressive', 'rebellious'], 168, 'chug-8th', 40,
    'Angular chromatic power chords and Phrygian dominant stabs inspired by classic technical thrash.',
    [s(0, 'pow8', 2), s(1, 'pow-b2', 2), s(2, 'pow8', 2), s(3, 'pow-b5', 2), s(7, 'metal-phryg-dom', 4), s(0, 'pow8', 4)]),
  p('mt-pantera-groove-crush', 'Southern Groove Metal', 'metal', '90s Groove Metal', '1990s', ['aggressive', 'groovy', 'rebellious'], 116, 'numetal-sync', 38,
    'Swaggering heavy groove-metal stomp hammering inverted 4th chords, blues tritones, and drop chugs.',
    [s(0, 'drop5', 2), s(3, 'pow4', 2), s(5, 'pow4', 2), s(6, 'pow-b5', 2), s(0, 'drop5', 4), s(10, 'pow-addb7', 4)]),
  p('mt-priest-arena-steel', 'British Steel Anthem', 'metal', 'Classic Heavy Metal', '1980s', ['heroic', 'rebellious', 'triumphant'], 136, 'chug-8th', 40,
    'Fist-pumping leather-and-studs arena metal combining driving power-6 boogie chugs and big anthemic turns.',
    [s(0, 'pow8'), s(0, 'pow-add6'), s(8, 'pow8'), s(10, 'pow-addb7')]),
  p('mt-gothenburg-melodeath', 'Gothenburg Melodeath Epic', 'metal', 'Melodic Death Metal', '2000s', ['heroic', 'dark', 'melancholic'], 154, 'gallop', 36,
    'Soaring Swedish melodeath progression built for harmonized twin-guitar leads and double-kick fury.',
    [s(0, 'drop5'), s(8, 'pow-addb6'), s(3, 'rock-stadium-maj'), s(10, 'pow-add9')]),
  p('mt-metalcore-chorus', 'Metalcore Soaring Chorus', 'metal', '2000s Metalcore', '2000s', ['heroic', 'aggressive', 'bittersweet'], 146, 'power-stab', 36,
    'Explosive Drop-C metalcore chorus jumping from ♭VI to ♭VII into emotional minor-add9 euphoria.',
    [s(8, 'drop5'), s(10, 'pow-add9'), s(0, 'rock-stadium-min'), s(3, 'pow-add9-8')]),
  p('mt-metalcore-breakdown', '0-0-0 Breakdown Slaughter', 'metal', 'Modern Metalcore / Deathcore', '2010s', ['aggressive', 'dark', 'tense'], 126, 'djent-poly', 33,
    'Brutal chugging breakdown hammering root drop-5s against dissonant minor-2nd and tritone stabs.',
    [s(0, 'drop5', 2), s(0, 'drop5', 2), s(1, 'numetal-b2-b5', 2), s(0, 'drop5', 2), s(0, 'pow-b2-8', 4), s(6, 'pow-b5-8', 4)]),
  p('mt-djent-periphery-atmo', 'Djent Atmospheric Prog', 'metal', 'Modern Djent / Prog', '2010s', ['dreamy', 'heroic', 'tense'], 130, 'djent-poly', 36,
    'Polyrhythmic modern prog-metal pairing glistening m11/maj9 extended voicings with tight synced hits.',
    [s(0, 'djent-m11-no5'), s(8, 'djent-maj9-no5'), s(5, 'pow-add11'), s(10, 'pow-add9-8')]),
  p('mt-djent-meshuggah-grind', 'Meshuggah 8-String Polymeter', 'metal', 'Extreme Djent', '2010s', ['dark', 'tense', 'aggressive'], 118, 'djent-poly', 30,
    'Hypnotic 8-string dissonant grind locking flat-2 and tritone-add9 clusters into odd accent groupings.',
    [s(0, 'pow-b2-8', 2), s(0, 'numetal-tritone9', 2), s(1, 'numetal-b2-b5', 2), s(0, 'pow-sub', 2), s(6, 'pow-b5-8', 4), s(1, 'pow-b2-8', 4)]),
  p('mt-black-metal-frost', 'Norwegian Tremolo Frost', 'metal', 'Atmospheric Black Metal', '1990s', ['haunting', 'dark', 'melancholic'], 162, 'ostinato-16th', 45,
    'Bleak freezing minor and m(♭6) tremolo progression cycling through desolate Nordic dissonance.',
    [s(0, 'min'), s(8, 'grunge-mb6'), s(1, 'numetal-mb9'), s(11, 'doom-dim-oct')]),
  p('mt-gothic-tragedy', 'Gothic Cathedral Metal', 'metal', 'Gothic / Doom Metal', '1990s', ['haunting', 'romantic', 'melancholic'], 84, 'epic-swell', 40,
    'Lush velvet-and-iron gothic metal chord sequence combining m(♭2), harmonic minor, and deep power bass.',
    [s(0, 'min'), s(1, 'cine-gothic-minor'), s(8, 'pow-maj7'), s(7, 'metal-phryg-dom')]),
  p('mt-power-metal-dragon', 'Power Metal Dragon Quest', 'metal', 'Symphonic Power Metal', '2000s', ['triumphant', 'heroic', 'euphoric'], 178, 'gallop', 40,
    'Blazing neo-classical power metal gallop launching from heroic minor into triumphant stadium major.',
    [s(0, 'pow8'), s(10, 'pow-add9'), s(8, 'pow8'), s(3, 'rock-stadium-maj'), s(5, 'pow8'), s(0, 'pow8'), s(8, 'pow8'), s(10, 'cine-heroic-sus2')]),
  p('mt-stoner-doom-monolith', 'Desert Fuzz Doom Monolith', 'metal', 'Stoner / Sludge Doom', '1990s', ['dark', 'groovy', 'mysterious'], 74, 'power-stab', 36,
    'Hypnotic C-standard fuzz-wall monolith rumbling through blues-tritone and flat-7 power grooves.',
    [s(0, 'drop5'), s(10, 'pow-addb7'), s(6, 'pow-b5-8'), s(5, 'pow48')]),
  p('mt-opeth-prog-melancholy', 'Swedish Prog Acoustic-Metal', 'metal', 'Progressive Death / Prog', '2000s', ['melancholic', 'mysterious', 'haunting'], 92, 'arpeggio-8th', 45,
    'Haunting dark progressive harmony shifting from minor-add9 through diminished tension and add11 sorrow.',
    [s(0, 'madd9'), s(8, 'maj7'), s(6, 'dim7'), s(7, '7b9')]),
  p('mt-dream-theater-prog', 'Prog Metal Odd Lift', 'metal', 'Progressive Metal', '1990s', ['heroic', 'mysterious', 'tense'], 134, 'power-stab', 40,
    'Virtuosic progressive metal harmonic climb weaving quartal stacks and Lydian brightness.',
    [s(0, 'prog-quartal'), s(2, 'pow-add9'), s(8, 'maj7s11'), s(10, 'cine-heroic-sus2')]),
  p('mt-post-metal-quintal', 'Post-Metal Tidal Wall', 'metal', 'Post-Metal / Atmospheric', '2010s', ['bittersweet', 'dreamy', 'heroic'], 88, 'epic-swell', 36,
    'Colossal slow-building post-metal crescendo stacking ringing open fifths (quintals) over brooding minor bass.',
    [s(0, 'post-metal-quintal'), s(8, 'pow-add11'), s(3, 'rock-stadium-maj'), s(5, 'rock-stadium-min')]),
  p('mt-symphonic-opera', 'Symphonic Metal Overture', 'metal', 'Symphonic Metal', '2000s', ['heroic', 'triumphant', 'dark'], 138, 'epic-swell', 40,
    'Operatic orchestra-meets-metal overture surging through Neapolitan drama and Phrygian dominant fire.',
    [s(0, 'min'), s(8, 'maj'), s(1, 'maj'), s(7, 'metal-phryg-dom')]),
  p('mt-industrial-march', 'Industrial Stomp March', 'metal', 'Neue Deutsche Härte / Industrial', '2000s', ['aggressive', 'dark', 'rebellious'], 122, 'chug-8th', 36,
    'Teutonic heavy mechanical march pounding relentless Drop-D/Drop-C semitone stabs.',
    [s(0, 'drop5'), s(1, 'pow-b2-8'), s(0, 'drop5'), s(10, 'drop5')]),

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. ROCK (20 Presets — 60s Psych/British, 70s Classic/Arena/Prog/Punk, 80s Glam/Post-Punk, 90s Grunge/Britpop/Shoegaze, 00s-20s)
  // ═══════════════════════════════════════════════════════════════════════════
  p('rk-60s-british-jangle', '1960s British Invasion Jangle', 'rock', 'Classic 60s Rock', '1960s', ['euphoric', 'groovy', 'bittersweet'], 128, 'chug-8th', 48,
    'Bright jangling Merseybeat chord turn jumping from major tonic to flat-VII rock lift.',
    [s(0, 'maj'), s(10, 'maj'), s(5, 'maj'), s(0, 'maj')]),
  p('rk-60s-hendrix-psych', '1967 Psychedelic 7♯9', 'rock', 'Psychedelic Rock', '1960s', ['rebellious', 'groovy', 'mysterious'], 112, 'power-stab', 40,
    'Purple-haze dominant 7♯9 swagger resolving through heavy blues-rock flat-III and IV.',
    [s(0, 'blues-hendrix-wide'), s(3, 'rock-stadium-maj'), s(5, 'pow-addb7'), s(0, 'blues-hendrix-wide')]),
  p('rk-70s-zeppelin-hard', '1970s Classic Hard Rock', 'rock', 'Hard Rock', '1970s', ['heroic', 'rebellious', 'groovy'], 114, 'power-stab', 40,
    'Roaring tube-stack hard rock riff pairing ringing inverted 4ths, sus4 suspensions, and blues power.',
    [s(0, 'pow8', 2), s(3, 'pow48', 2), s(5, 'sus4', 2), s(5, 'maj', 2), s(10, 'pow-addb7', 4), s(0, 'pow8', 4)]),
  p('rk-70s-arena-anthem', '1970s Stadium Anthem', 'rock', 'Arena Rock', '1970s', ['triumphant', 'heroic', 'euphoric'], 126, 'chug-8th', 45,
    'Fist-in-the-air classic arena rock progression lifting off ♭VI–♭VII into a glorious major chorus.',
    [s(0, 'rock-stadium-maj'), s(7, 'pow-add9'), s(8, 'pow8'), s(10, 'cine-heroic-sus2')]),
  p('rk-70s-southern-mixo', 'Southern Rock Mixolydian', 'rock', 'Southern Rock', '1970s', ['groovy', 'triumphant', 'chill'], 104, 'chug-8th', 45,
    'Warm sun-drenched Mixolydian I–♭VII–IV–I rock vamp laced with boogie power-6 bounce.',
    [s(0, 'maj', 2), s(0, 'pow-add6', 2), s(10, 'rock-stadium-maj', 4), s(5, 'sus4', 2), s(5, 'maj', 2), s(0, 'maj', 4)]),
  p('rk-70s-pink-floyd-space', 'Dark Side Prog Space', 'rock', 'Progressive Rock', '1970s', ['dreamy', 'melancholic', 'mysterious'], 76, 'epic-swell', 48,
    'Slow hypnotic Dorian rock drift oscillating between lush Em9 and bright A13/A9 warmth.',
    [s(0, 'min9'), s(5, 'dom9'), s(0, 'min9'), s(3, 'maj7'), s(8, 'maj9'), s(7, '7sus4')]),
  p('rk-70s-punk-ramones', '1977 NYC Punk Downstroke', 'rock', 'Classic Punk Rock', '1970s', ['rebellious', 'aggressive', 'euphoric'], 176, 'chug-8th', 45,
    'Blistering fast all-downstroke punk power-chord barrage — pure three-chord raw energy.',
    [s(0, 'pow8'), s(5, 'pow8'), s(7, 'pow8'), s(5, 'pow8')]),
  p('rk-80s-glam-sunset', '1980s Sunset Strip Arena', 'rock', 'Glam / Hair Rock', '1980s', ['euphoric', 'heroic', 'rebellious'], 132, 'chug-8th', 45,
    'Big-hair 80s rock anthem pairing gleaming chorus-drenched add9s with roaring stadium power chords.',
    [s(0, 'pow-add9'), s(7, 'rock-stadium-maj'), s(9, 'pow-add9'), s(5, 'rock-stadium-maj')]),
  p('rk-80s-postpunk-goth', '1980s Post-Punk Dark Chorus', 'rock', 'Post-Punk / New Wave', '1980s', ['melancholic', 'dark', 'dreamy'], 138, 'arpeggio-8th', 48,
    'Shimmering chorus-laden post-punk bass and minor-add9 arpeggios echoing Joy Division and The Cure.',
    [s(0, 'madd9'), s(8, 'maj7'), s(5, 'min7'), s(10, 'sus2')]),
  p('rk-80s-heartland-stadium', 'Heartland Arena Ballad', 'rock', '80s Heart-Rock', '1980s', ['romantic', 'triumphant', 'bittersweet'], 92, 'broken-ballad', 48,
    'Sweeping open-hearted stadium rock ballad climbing through suspended chords and warm slash basses.',
    [s(0, 'add9'), s(7, 'maj', 4, 11), s(9, 'min7'), s(5, 'add9')]),
  p('rk-90s-nirvana-grunge', 'Seattle 1991 Grunge Drop-D', 'rock', '90s Grunge', '1990s', ['rebellious', 'melancholic', 'aggressive'], 118, 'chug-8th', 38,
    'Raw angst-soaked Seattle grunge power progression jumping unpredictably across non-diatonic roots.',
    [s(0, 'drop5'), s(5, 'drop5'), s(8, 'drop5'), s(1, 'drop5')]),
  p('rk-90s-aic-sludge', 'Alice Dirt Dark Sludge', 'rock', '90s Grunge / Sludge', '1990s', ['dark', 'haunting', 'melancholic'], 94, 'power-stab', 38,
    'Brooding Eb-standard/Drop-D sludge grunge weaving tritone bends and eerie m(♭6) shadows.',
    [s(0, 'drop5'), s(1, 'pow-b2'), s(6, 'grunge-sus4b5'), s(0, 'grunge-mb6')]),
  p('rk-90s-soundgarden-odd', 'Black Hole Grunge Modal', 'rock', '90s Grunge', '1990s', ['mysterious', 'melancholic', 'haunting'], 102, 'arpeggio-8th', 45,
    'Chromatic descending grunge harmony mixing sus4♭5 tension with lush psychedelic major lifts.',
    [s(0, 'maj'), s(11, 'min7'), s(10, 'maj7'), s(8, 'grunge-mb6'), s(7, '7sus4'), s(6, 'grunge-sus4b5')]),
  p('rk-90s-britpop-oasis', '1995 Manchester Britpop', 'rock', '90s Britpop', '1990s', ['bittersweet', 'triumphant', 'euphoric'], 90, 'chug-8th', 48,
    'Sing-along Manchester acoustic-and-wall-of-guitars anthem anchored by ringing top-string pedal notes.',
    [s(0, 'min7'), s(3, 'add9'), s(10, 'sus4'), s(5, 'add9')]),
  p('rk-90s-shoegaze-dream', 'Shoegaze Loveless Wash', 'rock', 'Shoegaze / Dream Rock', '1990s', ['dreamy', 'romantic', 'bittersweet'], 116, 'epic-swell', 48,
    'Hazy swirling fuzz-and-reverb chord drift glowing with maj9 and add9+11 shoegaze voicings.',
    [s(0, 'maj9'), s(4, 'cine-shimmer-add911'), s(9, 'min9'), s(5, 'maj7s11')]),
  p('rk-00s-poppunk-drive', '2000s Pop-Punk Anthem', 'rock', 'Pop-Punk / Skate', '2000s', ['euphoric', 'rebellious', 'heroic'], 172, 'chug-8th', 45,
    'High-energy California pop-punk octave-and-power-chord chorus built for palm-muted verses.',
    [s(0, 'pow8'), s(7, 'pow8'), s(9, 'pow8'), s(5, 'pow-add9')]),
  p('rk-00s-garage-revival', '2000s NYC Garage Indie', 'rock', 'Garage / Indie Rock', '2000s', ['groovy', 'rebellious', 'chill'], 134, 'chug-8th', 48,
    'Crisp overdriven indie-rock circle progression bouncing tightly between minor 7ths and driving dominants.',
    [s(2, 'min7'), s(7, 'dom7'), s(0, 'maj7'), s(9, 'min7')]),
  p('rk-00s-postrock-build', 'Post-Rock Tremolo Horizon', 'rock', 'Post-Rock', '2000s', ['bittersweet', 'heroic', 'dreamy'], 84, 'arpeggio-16th', 48,
    'Shimmering delayed guitar arpeggios rising slowly into a cathartic cinematic wall of sound.',
    [s(0, 'rock-stadium-min'), s(8, 'add9'), s(3, 'maj7'), s(5, 'post-metal-quintal')]),
  p('rk-10s-alt-indie', '2010s Modern Alt-Rock', 'rock', 'Alt-Rock / Indie', '2010s', ['bittersweet', 'dreamy', 'groovy'], 118, 'broken-ballad', 48,
    'Warm modern alternative progression blending lush maj9 shimmer with intimate minor-7 tension.',
    [s(0, 'maj9'), s(9, 'min9'), s(4, 'min7'), s(5, 'maj7')]),
  p('rk-20s-desert-stoner', 'Desert Highway Fuzz Rock', 'rock', 'Desert / Stoner Rock', '2020s', ['groovy', 'rebellious', 'dark'], 112, 'numetal-sync', 40,
    'Sun-baked Queens-of-the-Stone-Age fuzz groove snapping across Phrygian and blues-rock power hits.',
    [s(0, 'pow8', 2), s(3, 'pow-addb7', 2), s(5, 'pow8', 2), s(6, 'pow-b5', 2), s(10, 'pow-addb7', 4), s(0, 'pow8', 4)]),

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. CINEMA & FILM SCORING (24 Presets — Trailer, Sci-Fi, Noir, Horror, Fantasy, Drama, Action, Anime)
  // ═══════════════════════════════════════════════════════════════════════════
  p('cn-epic-trailer-brass', 'Epic Trailer Chromatic Brass', 'cinema', 'Epic Trailer', '2010s', ['heroic', 'triumphant', 'dark'], 88, 'epic-swell', 48,
    'Hollywood blockbuster chromatic mediant progression (i–♭VI–♭III–V) engineered for horns, strings, and braams.',
    [s(0, 'min'), s(8, 'cine-heroic-sus2'), s(3, 'rock-stadium-maj'), s(7, 'sus4', 2), s(7, 'maj', 2)]),
  p('cn-interstellar-time', 'Time / Interstellar Swell', 'cinema', 'Emotional Sci-Fi', '2010s', ['melancholic', 'heroic', 'bittersweet'], 72, 'epic-swell', 48,
    'Hypnotic slow-building Zimmer-inspired cycle growing from intimate felt piano into cosmic pipe organ.',
    [s(0, 'min'), s(3, 'rock-stadium-maj'), s(10, 'cine-heroic-sus2'), s(5, 'maj')]),
  p('cn-dark-knight-ostinato', 'Dark Knight Action 16th', 'cinema', 'Action Ostinato', '2000s', ['tense', 'dark', 'aggressive'], 128, 'ostinato-16th', 45,
    'Relentless 16th-note spiccato string and analog synth chase ostinato shifting darkly by semitone and minor third.',
    [s(0, 'min'), s(1, 'cine-gothic-minor'), s(3, 'min'), s(0, 'grunge-mb6')]),
  p('cn-scifi-lydian-wonder', 'Sci-Fi Lydian Starflight', 'cinema', 'Sci-Fi Adventure', '1980s', ['dreamy', 'triumphant', 'euphoric'], 84, 'epic-swell', 48,
    'John Williams-style floating Lydian major-to-major-II progression evoking awe, flight, and alien wonder.',
    [s(0, 'cine-lydian-wonder'), s(2, 'maj', 4, 0), s(0, 'maj7s11'), s(8, 'maj9')]),
  p('cn-scifi-space-quartal', 'Deep Space Quartal Drift', 'cinema', 'Sci-Fi Ambient', '2020s', ['mysterious', 'dreamy', 'haunting'], 66, 'sustain', 48,
    'Weightless harmonic space bed gliding across McCoy quartals and Lydian augmented clouds.',
    [s(0, 'cine-dream-quartal4'), s(4, 'jazz-lydian-aug'), s(2, 'cine-dream-quartal4'), s(9, 'maj7s11')]),
  p('cn-blade-runner-rain', 'Blade Runner Neo-Noir Rain', 'cinema', 'Cyberpunk / Sci-Fi Noir', '1980s', ['melancholic', 'dreamy', 'mysterious'], 74, 'epic-swell', 48,
    'Iconic rain-soaked futuristic synth brass sighing through minor-9ths, maj7s, and aching mMaj7.',
    [s(0, 'min9'), s(0, 'minmaj7'), s(8, 'maj9'), s(7, '7b9')]),
  p('cn-1940s-noir-smoke', '1940s Film Noir Detective', 'cinema', 'Classic Film Noir', '1930s-40s', ['mysterious', 'dark', 'melancholic'], 72, 'jazz-comp', 48,
    'Smoky black-and-white detective score dripping with m6(maj7), half-diminished 11ths, and dark ♭9 dominants.',
    [s(0, 'jazz-min6add9-noir'), s(2, 'jazz-min9b5'), s(7, '7b9'), s(0, 'min6')]),
  p('cn-horror-psych-dread', 'Horror Psychological Dread', 'cinema', 'Horror / Thriller', '2020s', ['haunting', 'tense', 'dark'], 64, 'sustain', 48,
    'Unsettling A24 thriller harmony locking chromatic clusters against diminished and mM♭6 polychords.',
    [s(0, 'cine-horror-cluster'), s(6, 'dim7'), s(1, 'cine-polychord-dark'), s(0, 'cine-horror-cluster')]),
  p('cn-horror-gothic-vampire', 'Gothic Castle Vampire', 'cinema', 'Gothic Horror', 'timeless', ['haunting', 'dark', 'mysterious'], 78, 'arpeggio-8th', 48,
    'Pipe-organ and harpsichord gothic terror descending through m(♭2), mMaj7♭6, and Phrygian dominants.',
    [s(0, 'min'), s(1, 'cine-gothic-minor'), s(8, 'cine-polychord-dark'), s(7, 'metal-phryg-dom')]),
  p('cn-fantasy-heroic-mediant', 'Fantasy Heroic Quest', 'cinema', 'Fantasy Adventure', '2000s', ['heroic', 'triumphant', 'euphoric'], 100, 'epic-swell', 48,
    'Sweeping Lord-of-the-Rings chromatic mediant journey (I–♭VI–IV–I) soaring across orchestral horns.',
    [s(0, 'cine-heroic-sus2'), s(8, 'maj'), s(5, 'add9'), s(10, 'maj', 2), s(0, 'maj', 2)]),
  p('cn-fantasy-enchanted-harp', 'Enchanted Forest Harp', 'cinema', 'Fantasy Wonder', 'timeless', ['dreamy', 'mysterious', 'romantic'], 86, 'arpeggio-16th', 52,
    'Glistening orchestral harp and celesta arpeggios wandering through major-9th and Lydian colors.',
    [s(0, 'maj9'), s(4, 'min9'), s(8, 'maj7s11'), s(10, 'add9')]),
  p('cn-romantic-drama-strings', 'Romantic Cinema Strings', 'cinema', 'Romantic Drama', 'timeless', ['romantic', 'bittersweet', 'melancholic'], 74, 'broken-ballad', 48,
    'Heartfelt sweeping cinema love theme with smooth stepwise slash-bass voice leading.',
    [s(0, 'maj7'), s(7, 'maj', 4, 11), s(9, 'min9'), s(5, 'maj7', 2), s(5, 'min6', 2)]),
  p('cn-coming-of-age-piano', 'Bittersweet Indie Cinema', 'cinema', 'Emotional Underscore', '2010s', ['bittersweet', 'dreamy', 'chill'], 82, 'broken-ballad', 52,
    'Tender intimate felt-piano score suspended in add9 and sus2 nostalgia.',
    [s(0, 'add9'), s(4, 'min7'), s(9, 'min9'), s(5, 'sus2')]),
  p('cn-tragic-lament-bass', 'Tragic Descending Lament', 'cinema', 'Tragic Drama', 'timeless', ['melancholic', 'haunting', 'bittersweet'], 68, 'epic-swell', 48,
    'Classic Baroque-to-cinema chromatic lament bassline weeping downward from tonic to dominant.',
    [s(0, 'min'), s(0, 'minmaj7', 4, 11), s(0, 'min7', 4, 10), s(0, 'min6', 4, 9), s(8, 'maj7'), s(7, '7b9')]),
  p('cn-spy-bond-thriller', 'Espionage Spy Chromatic', 'cinema', 'Spy Thriller', '1960s', ['mysterious', 'tense', 'groovy'], 108, 'jazz-comp', 48,
    'Sleek 007 espionage vamp creeping through the legendary 5–♯5–6–♯5 chromatic inner voice.',
    [s(0, 'min', 2), s(0, 'grunge-mb6', 2), s(0, 'min6', 2), s(0, 'grunge-mb6', 2), s(0, 'minmaj7', 4), s(1, 'maj7', 2), s(0, 'minmaj9', 2)]),
  p('cn-cyberpunk-neon-chase', 'Cyberpunk 2077 Neon Chase', 'cinema', 'Cyberpunk Action', '2020s', ['tense', 'aggressive', 'dark'], 134, 'ostinato-16th', 36,
    'Dystopian synth-bass action cue blasting Phrygian crushes and altered tension at high velocity.',
    [s(0, 'drop5'), s(1, 'pow-b2-8'), s(8, 'pow-addb6'), s(7, 'alt')]),
  p('cn-historical-war-elegy', 'Noble War Elegy Brass', 'cinema', 'Historical Epic', '1990s', ['heroic', 'melancholic', 'triumphant'], 76, 'epic-swell', 48,
    'Solemn golden French-horn progression capturing sacrifice, duty, and dawn after battle.',
    [s(0, 'min'), s(5, 'cine-heroic-sus2'), s(10, 'maj'), s(3, 'add9'), s(8, 'maj7'), s(7, 'sus4')]),
  p('cn-mystery-puzzle-box', 'Mystery Detective Puzzle', 'cinema', 'Mystery / Crime', '2010s', ['mysterious', 'tense', 'haunting'], 96, 'arpeggio-8th', 48,
    'Clever enigmatic strings-and-marimba motif circling through augmented-add9 and half-diminished turns.',
    [s(0, 'minmaj7'), s(4, 'cine-mystery-aug'), s(2, 'hdim7'), s(6, 'dim7')]),
  p('cn-ghibli-nostalgic-waltz', 'Studio Nostalgic Waltz', 'cinema', 'Fantasy / Anime Waltz', '1990s', ['romantic', 'bittersweet', 'dreamy'], 108, 'waltz-34', 48,
    'Joe Hisaishi-inspired magical 3/4 cinema waltz gliding warmly through secondary dominants and minor-4th sigh.',
    [s(5, 'maj7', 3), s(7, 'dom7', 3), s(4, 'min7', 3), s(9, 'min7', 3), s(2, 'min9', 3), s(5, 'min6', 3), s(0, 'maj9', 6)]),
  p('cn-triumphant-finale', 'Triumphant Curtain Call', 'cinema', 'Blockbuster Finale', 'timeless', ['triumphant', 'heroic', 'euphoric'], 104, 'epic-swell', 48,
    'Glorious chromatic-mediant ascent (I–♭III–IV–♭VI–♭VII–I) built to carry end credits and victory themes.',
    [s(0, 'maj', 2), s(3, 'maj', 2), s(5, 'maj', 2), s(8, 'maj', 2), s(10, 'cine-heroic-sus2', 4), s(0, 'cine-heroic-sus2', 4)]),
  p('cn-minimalist-glass-pulse', 'Minimalist Glass Pulse', 'cinema', 'Documentary / Prestige', '1980s', ['mysterious', 'bittersweet', 'chill'], 124, 'arpeggio-16th', 52,
    'Mesmerizing rippling 16th-note arpeggio cycle shifting subtly from minor to chromatic major mediant.',
    [s(0, 'min'), s(8, 'maj'), s(0, 'min'), s(4, 'maj')]),
  p('cn-anime-royal-road', 'Anime Shonen Climax', 'cinema', 'Anime / J-Rock Score', '2010s', ['euphoric', 'heroic', 'bittersweet'], 142, 'power-stab', 48,
    'Beloved Japanese "Royal Road" (IV–V–iii–vi) supercharged with dramatic secondary dominant turnaround.',
    [s(5, 'maj7'), s(7, 'dom9'), s(4, 'min7'), s(9, 'min9'), s(2, 'min7', 2), s(4, '7b9', 2), s(9, 'min9', 4)]),
  p('cn-western-spaghetti-duel', 'Spaghetti Western Standoff', 'cinema', 'Western Cinema', '1960s', ['tense', 'mysterious', 'heroic'], 86, 'power-stab', 45,
    'Sun-scorched Morricone desert standoff contrasting minor tonic with dramatic ♭II and IV major swings.',
    [s(0, 'min'), s(5, 'maj'), s(1, 'metal-phryg-dom'), s(0, 'min')]),
  p('cn-arrival-ethereal', 'Ethereal First Contact', 'cinema', 'Sci-Fi Atmospheric', '2010s', ['dreamy', 'mysterious', 'haunting'], 62, 'sustain', 48,
    'Otherworldly suspended harmonic field blending Lydian augmented shimmer with wide quartal chords.',
    [s(0, 'cine-lydian-wonder'), s(6, 'jazz-lydian-aug'), s(3, 'cine-dream-quartal4'), s(0, 'cine-shimmer-add911')]),

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. JAZZ (20 Presets — 1930s Swing/Gypsy, 40s Bebop, 50s Cool/Hard Bop/Ballad, 60s Coltrane/Bossa/Modal, 70s Fusion/Steely, 90s-20s Neo-Soul/Lo-Fi)
  // ═══════════════════════════════════════════════════════════════════════════
  p('jz-30s-rhythm-changes', '1930s Swing Rhythm Changes', 'jazz', 'Swing / Big Band', '1930s-40s', ['groovy', 'euphoric', 'triumphant'], 168, 'jazz-comp', 48,
    'Classic Harlem swing A-section turnaround cycling I6–VI7–ii7–V9 with crisp buoyant comping.',
    [s(0, 'maj6', 2), s(9, 'dom7', 2), s(2, 'min7', 2), s(7, 'dom9', 2), s(4, 'min7', 2), s(9, '7b9', 2), s(2, 'min9', 2), s(7, 'dom13', 2)]),
  p('jz-40s-bebop-2516', '1940s Bebop ii–V–I–VI', 'jazz', 'Bebop', '1930s-40s', ['groovy', 'euphoric', 'chill'], 184, 'jazz-comp', 48,
    'Essential 52nd Street bebop harmonic backbone spiced with altered VI7♭9 back-cycling.',
    [s(2, 'min9'), s(7, 'dom13'), s(0, 'maj9'), s(9, '7b9')]),
  p('jz-40s-bird-blues', 'Charlie Parker Bird Blues', 'jazz', 'Bebop', '1930s-40s', ['groovy', 'mysterious', 'euphoric'], 160, 'jazz-comp', 48,
    'Sophisticated descending chromatic ii–V bebop blues progression from "Blues for Alice".',
    [s(0, 'maj7', 4), s(11, 'hdim7', 2), s(4, '7b9', 2), s(9, 'min7', 2), s(2, 'dom7', 2), s(7, 'min7', 2), s(0, 'dom7', 2), s(5, 'dom9', 4), s(5, 'min7', 2), s(10, 'dom9', 2), s(4, 'min7', 2), s(9, '7b9', 2), s(2, 'min9', 2), s(7, 'dom13', 2)]),
  p('jz-50s-sowhat-modal', '1959 Kind of Blue Modal', 'jazz', 'Cool / Modal Jazz', '1950s', ['chill', 'mysterious', 'groovy'], 126, 'jazz-comp', 48,
    'Iconic Bill Evans "So What" 5-note quartal voicings floating across serene Dorian half-step shifts.',
    [s(0, 'jazz-so-what'), s(0, 'jazz-so-what'), s(1, 'jazz-so-what'), s(0, 'jazz-so-what')]),
  p('jz-50s-hardbop-minor251', 'Hard Bop Minor ii–V–i', 'jazz', 'Hard Bop', '1950s', ['dark', 'groovy', 'mysterious'], 148, 'jazz-comp', 48,
    'Punchy Blue Note minor cadence resolving ø7 → 7alt into rich minor 6/9 tonic.',
    [s(2, 'hdim7'), s(7, 'alt'), s(0, 'min69'), s(0, 'min9')]),
  p('jz-50s-ballad-misty', 'Late-Night Jazz Ballad', 'jazz', 'Jazz Ballad', '1950s', ['romantic', 'dreamy', 'bittersweet'], 66, 'broken-ballad', 48,
    'Lush cocktail-piano romantic standard weaving maj9, minor-iv, and tender ♭VII9 backdoor resolution.',
    [s(0, 'maj9'), s(7, 'min9', 2), s(0, 'dom13', 2), s(5, 'maj9'), s(5, 'min9', 2), s(10, 'dom13', 2), s(0, 'maj69', 4)]),
  p('jz-60s-coltrane-changes', 'Coltrane Giant Steps Matrix', 'jazz', 'Post-Bop / Coltrane', '1960s', ['euphoric', 'tense', 'triumphant'], 196, 'jazz-comp', 48,
    'Legendary three-tonic major-third modulation cycle leaping effortlessly across distant keys.',
    [s(0, 'maj7', 2), s(3, 'dom7', 2), s(8, 'maj7', 2), s(11, 'dom7', 2), s(4, 'maj7', 4), s(9, 'min7', 2), s(2, 'dom7', 2), s(7, 'maj7', 2), s(10, 'dom7', 2), s(3, 'maj7', 2), s(6, 'dom7', 2), s(11, 'maj7', 4)]),
  p('jz-60s-bossa-ipanema', 'Copacabana Bossa Nova', 'jazz', 'Bossa Nova', '1960s', ['chill', 'romantic', 'dreamy'], 128, 'bossa-clave', 48,
    'Sun-warmed Brazilian bossa harmony gliding from maj9 into Lydian dominant II9♯11 and soft ii–V.',
    [s(0, 'maj9'), s(2, '9s11'), s(2, 'min9'), s(7, '7b13')]),
  p('jz-60s-mccoy-quartal', 'McCoy Tyner Quartal Fire', 'jazz', 'Modal / Post-Bop', '1960s', ['mysterious', 'heroic', 'tense'], 144, 'jazz-comp', 48,
    'Open muscular fourth-stack piano voicings climbing through Dorian and Mixolydian modal planes.',
    [s(0, 'cine-dream-quartal4'), s(2, 'cine-dream-quartal4'), s(5, 'cine-dream-quartal4'), s(10, '7sus4')]),
  p('jz-60s-soul-jazz-organ', '60s B3 Soul Jazz Groove', 'jazz', 'Soul Jazz', '1960s', ['groovy', 'euphoric', 'chill'], 114, 'jazz-comp', 48,
    'Greasy Jimmy Smith organ-trio shuffle grooving over crunchy 13♯9 and bluesy dominant 9th stabs.',
    [s(0, 'dom9'), s(5, 'dom13'), s(0, 'jazz-dom13s9'), s(7, 'dom9', 2), s(5, 'dom9', 2)]),
  p('jz-70s-fusion-herbie', '70s Jazz Fusion Electric', 'jazz', 'Jazz Fusion', '1970s', ['groovy', 'dreamy', 'mysterious'], 116, 'jazz-comp', 48,
    'Rhodes-and-synth fusion harmony jumping across non-functional maj7♯11, 13sus4, and min11 islands.',
    [s(0, 'min11'), s(5, '13sus4'), s(3, 'maj7s11'), s(8, 'jazz-lydian-aug')]),
  p('jz-70s-steely-mu', 'Steely Dan Mu Sophistication', 'jazz', 'Jazz-Rock / Yacht', '1970s', ['groovy', 'bittersweet', 'chill'], 112, 'jazz-comp', 48,
    'Gleaming West-Coast studio precision featuring signature Mu-major chords and sleek sus9 slash moves.',
    [s(0, 'jazz-mu-major'), s(10, '9sus4'), s(8, 'maj9'), s(7, '9sus4')]),
  p('jz-30s-django-gypsy', '1937 Parisian Gypsy Swing', 'jazz', 'Gypsy Jazz / Manouche', '1930s-40s', ['groovy', 'melancholic', 'romantic'], 172, 'jazz-comp', 48,
    'Acoustic Paris café minor-swing vamp firing crisp m6 and diminished passing turns.',
    [s(0, 'min6'), s(5, 'min6'), s(7, '7b9'), s(0, 'min6'), s(8, 'dom9', 2), s(7, '7b9', 2), s(0, 'min6', 2), s(11, 'dim7', 2)]),
  p('jz-50s-autumn-leaves', 'Autumn Leaves Full Standard', 'jazz', 'Jazz Standard', '1950s', ['bittersweet', 'romantic', 'melancholic'], 132, 'jazz-comp', 48,
    'Eight-bar golden standard journeying gracefully from major ii–V–I into relative minor ii–V–i.',
    [s(2, 'min9'), s(7, 'dom13'), s(0, 'maj9'), s(5, 'maj7s11'), s(11, 'hdim7'), s(4, '7b9'), s(9, 'min9'), s(9, 'min6')]),
  p('jz-50s-tritone-sub', 'Chromatic Tritone Sub Cycle', 'jazz', 'Modern Jazz', '1950s', ['mysterious', 'chill', 'groovy'], 124, 'jazz-comp', 48,
    'Silky chromatic bass descent replacing every V7 with its lush ♭II7♯11 tritone substitute.',
    [s(2, 'min9'), s(1, '9s11'), s(0, 'maj9'), s(11, '7b5b9'), s(10, 'min9'), s(9, '7b13'), s(8, 'maj9'), s(7, 'alt')]),
  p('jz-80s-smooth-midnight', '80s Smooth Jazz Midnight', 'jazz', 'Smooth Jazz', '1980s', ['romantic', 'chill', 'dreamy'], 96, 'broken-ballad', 48,
    'Glossy late-night soprano-sax and chorus-Rhodes bed floating on 13sus4 and major-9th sheen.',
    [s(0, 'maj9'), s(9, 'min11'), s(2, 'min9'), s(7, '13sus4')]),
  p('jz-90s-acid-jazz', '90s London Acid Jazz', 'jazz', 'Acid Jazz', '1990s', ['groovy', 'euphoric', 'chill'], 108, 'jazz-comp', 48,
    'Funky Rhodes-and-horn vamp cycling sleek minor-11ths into punchy Hendrix-tinged dominant lifts.',
    [s(0, 'min11'), s(5, 'dom13'), s(3, 'maj9'), s(7, '7s9')]),
  p('jz-00s-glasper-neosoul', 'Glasper Neo-Soul Jazz', 'jazz', 'Neo-Soul Jazz', '2000s', ['chill', 'dreamy', 'romantic'], 84, 'jazz-comp', 48,
    'Hypnotic Dilla-pocket jazz-R&B chords swimming through lush m11s and crunchy gospel 13♯9 turns.',
    [s(0, 'min11'), s(8, 'maj9'), s(5, 'min11'), s(7, 'jazz-dom13s9')]),
  p('jz-10s-contemporary-nyc', 'NYC Contemporary Jazz', 'jazz', 'Modern Jazz', '2010s', ['mysterious', 'bittersweet', 'dreamy'], 118, 'jazz-comp', 48,
    'Crisp modern conservatory harmony mixing ø11, Lydian augmented 9, and minor-major 9th reflections.',
    [s(0, 'minmaj9'), s(5, '9s11'), s(2, 'jazz-min9b5'), s(8, 'jazz-lydian-aug')]),
  p('jz-20s-lofi-cafe', 'Lo-Fi Study Jazz Café', 'jazz', 'Lo-Fi Jazz', '2020s', ['chill', 'dreamy', 'bittersweet'], 78, 'broken-ballad', 48,
    'Warm dusty tape-chord loop cycling nostalgic ii9–V13–Imaj9–VI7♭13 for rainy-window beats.',
    [s(2, 'min9'), s(7, 'dom13'), s(0, 'maj9'), s(9, '7b13')]),

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. BLUES (14 Presets — Delta, Chicago, Jump/Swing, Minor Slow, British Blues-Rock, Texas SRV, Jazz Blues, Boogie)
  // ═══════════════════════════════════════════════════════════════════════════
  p('bl-30s-delta-12bar', '1930s Delta Acoustic 12-Bar', 'blues', 'Delta Blues', '1930s-40s', ['melancholic', 'rebellious', 'groovy'], 92, 'blues-shuffle', 45,
    'Earthy Mississippi crossroads 12-bar shuffle rolling through classic raw dominant 7ths.',
    [s(0, 'dom7'), s(0, 'dom7'), s(0, 'dom7'), s(0, 'dom7'), s(5, 'dom7'), s(5, 'dom7'), s(0, 'dom7'), s(0, 'dom7'), s(7, 'dom7'), s(5, 'dom7'), s(0, 'dom7'), s(7, 'dom7')]),
  p('bl-50s-chicago-electric', '1950s Chicago Electric Shuffle', 'blues', 'Chicago Blues', '1950s', ['groovy', 'rebellious', 'triumphant'], 114, 'blues-shuffle', 40,
    'Amplified Chess Records 12-bar quick-change shuffle mixing raw 6-no5 riffs with biting 9ths.',
    [s(0, 'blues-boogie6'), s(5, 'dom9'), s(0, 'blues-boogie6'), s(0, 'dom7'), s(5, 'dom9'), s(5, 'dom9'), s(0, 'blues-boogie6'), s(0, 'dom7'), s(7, 'dom9'), s(5, 'dom9'), s(0, 'blues-boogie6'), s(7, 'dom9')]),
  p('bl-50s-jump-swing', '1950s Jump & Swing Blues', 'blues', 'Jump Blues', '1950s', ['euphoric', 'groovy', 'triumphant'], 152, 'jazz-comp', 45,
    'Horn-driven dancehall jump blues featuring the sparkling IV–♯IV°7 diminished climb.',
    [s(0, 'maj6'), s(5, 'dom9'), s(0, 'maj6'), s(0, 'dom13'), s(5, 'dom9'), s(6, 'dim7'), s(0, 'maj6'), s(9, 'dom9'), s(2, 'min7'), s(7, 'dom13'), s(0, 'maj6'), s(7, 'aug7')]),
  p('bl-60s-minor-thrill', 'Slow Minor Blues ("Thrill")', 'blues', 'Minor Slow Blues', '1960s', ['melancholic', 'haunting', 'bittersweet'], 76, 'blues-shuffle', 45,
    'Weeping 12-bar slow minor blues culminating in the iconic dramatic ♭VI7–V7♯9 turnaround.',
    [s(0, 'min7'), s(0, 'min7'), s(0, 'min7'), s(0, 'min9'), s(5, 'min7'), s(5, 'min9'), s(0, 'min7'), s(0, 'min7'), s(8, 'maj7'), s(7, '7s9'), s(0, 'min7'), s(7, '7b9')]),
  p('bl-60s-british-bluesrock', '1967 British Blues-Rock', 'blues', 'British Blues-Rock', '1960s', ['rebellious', 'groovy', 'aggressive'], 118, 'chug-8th', 40,
    'Cranked Marshall blues-rock riffing combining Hendrix 7♯9 grit with classic boogie power-6.',
    [s(0, 'blues-hendrix-wide'), s(5, 'pow-add6'), s(0, 'pow-addb7'), s(7, 'blues-hendrix-wide', 2), s(5, 'pow-add6', 2), s(0, 'pow8', 4)]),
  p('bl-60s-gospel-8bar', '8-Bar Gospel & Soul Blues', 'blues', '8-Bar Blues', '1960s', ['bittersweet', 'romantic', 'triumphant'], 84, 'broken-ballad', 48,
    'Soulful Ray Charles / Key to the Highway 8-bar church-inflected blues with passing diminished lift.',
    [s(0, 'maj6'), s(7, 'dom9'), s(5, 'dom7'), s(6, 'dim7'), s(0, 'maj6'), s(7, 'dom9'), s(0, 'maj6'), s(7, 'aug7')]),
  p('bl-70s-texas-srv', 'Texas Flood SRV Shuffle', 'blues', 'Texas Blues', '1970s', ['groovy', 'rebellious', 'heroic'], 124, 'blues-shuffle', 40,
    'Hard-driving Austin shuffle slamming thick 9ths, Texas 6ths, and screaming 7♯9 turnarounds.',
    [s(0, 'dom9'), s(5, 'dom9'), s(0, 'blues-boogie6'), s(0, 'blues-hendrix-wide'), s(5, 'dom9'), s(5, 'blues-boogie6'), s(0, 'dom9'), s(0, 'dom13'), s(7, 'dom13'), s(5, 'dom9'), s(0, 'blues-boogie6'), s(7, 'blues-hendrix-wide')]),
  p('bl-50s-jazz-blues-12', '12-Bar Classic Jazz Blues', 'blues', 'Jazz Blues', '1950s', ['groovy', 'chill', 'euphoric'], 136, 'jazz-comp', 48,
    'Swinging 12-bar jazz-blues standard with IV–♯IV°7 passing harmony and crisp ii–V–I–VI turnaround.',
    [s(0, 'dom13'), s(5, 'dom9'), s(0, 'dom13'), s(7, 'min7', 2), s(0, '7b9', 2), s(5, 'dom9'), s(6, 'dim7'), s(0, 'dom13'), s(9, '7b9'), s(2, 'min9'), s(7, 'dom13'), s(0, 'dom13', 2), s(9, '7b9', 2), s(2, 'min9', 2), s(7, 'dom13', 2)]),
  p('bl-60s-memphis-soul', 'Memphis Stax Soul Blues', 'blues', 'Soul Blues', '1960s', ['romantic', 'groovy', 'bittersweet'], 88, 'broken-ballad', 48,
    'Warm horn-and-organ Southern soul blues easing gracefully through 9sus4 and smooth 6th grooves.',
    [s(0, 'maj6'), s(4, 'min7'), s(5, 'maj6'), s(7, '9sus4')]),
  p('bl-70s-swamp-rock', 'Louisiana Swamp Blues-Rock', 'blues', 'Swamp Blues', '1970s', ['dark', 'groovy', 'rebellious'], 102, 'numetal-sync', 40,
    'Greasy hypnotic minor-pentatonic swamp stomp locked around flat-7 and boogie power grit.',
    [s(0, 'pow-addb7'), s(3, 'pow8', 2), s(5, 'pow-add6', 2), s(0, 'pow-addb7'), s(10, 'pow8', 2), s(7, 'dom7', 2)]),
  p('bl-40s-boogie-woogie', '1940s Boogie-Woogie Piano', 'blues', 'Boogie-Woogie', '1930s-40s', ['euphoric', 'groovy', 'triumphant'], 156, 'blues-shuffle', 45,
    'Infectious rolling left-hand boogie shuffle pulsing joyfully across I6–IV9–V9 changes.',
    [s(0, 'blues-boogie6'), s(0, 'dom7'), s(5, 'blues-boogie6'), s(0, 'blues-boogie6'), s(7, 'dom9'), s(5, 'dom9'), s(0, 'blues-boogie6'), s(7, 'dom7')]),
  p('bl-90s-modern-ballad', 'Modern Electric Blues Ballad', 'blues', 'Contemporary Blues', '1990s', ['melancholic', 'romantic', 'bittersweet'], 68, 'broken-ballad', 45,
    'Weeping slow 6/8-feel electric blues ballad leaning into lush minor-9ths and altered dominant ache.',
    [s(0, 'min9'), s(5, 'min9'), s(8, 'maj9'), s(7, 'alt')]),
  p('bl-60s-stormy-monday', 'Stormy Monday Chromatic Walk', 'blues', 'Jazz-Soul Blues', '1960s', ['melancholic', 'groovy', 'bittersweet'], 74, 'jazz-comp', 45,
    'Iconic T-Bone Walker / Allman Brothers slow blues climbing chromatically I–ii–iii–♭iii–ii–V.',
    [s(0, 'dom9'), s(5, 'dom9'), s(0, 'dom9'), s(0, 'aug7'), s(5, 'dom9'), s(5, 'dom9'), s(0, 'maj6', 2), s(2, 'min7', 2), s(4, 'min7', 2), s(3, 'min7', 2), s(2, 'min7'), s(5, 'min7', 2), s(7, 'aug7', 2), s(0, 'dom9', 2), s(5, 'dom9', 2), s(0, 'dom9', 2), s(7, 'aug7', 2)]),
  p('bl-00s-garage-stomp', '2000s Garage Blues Stomp', 'blues', 'Garage Blues-Rock', '2000s', ['rebellious', 'aggressive', 'groovy'], 126, 'power-stab', 40,
    'Fuzzy duo-guitar garage blues slamming octave power riffs and snarling 7♯9 hooks.',
    [s(0, 'pow8'), s(3, 'pow8', 2), s(5, 'pow8', 2), s(0, 'pow-addb7'), s(7, 'blues-hendrix-wide', 2), s(5, 'pow8', 2)]),

  // ═══════════════════════════════════════════════════════════════════════════
  // 7. EDM, HIP-HOP, R&B & CLASSICAL SCORING ESSENTIALS (16 Presets)
  // ═══════════════════════════════════════════════════════════════════════════
  p('ed-trance-euphoria', 'Euphoric Trance Anthem', 'edm', 'Uplifting Trance', '2000s', ['euphoric', 'triumphant', 'heroic'], 138, 'arpeggio-16th', 48,
    'Hands-in-the-air festival trance breakdown soaring through vi–IV–I–V supersaw harmony.',
    [s(0, 'min'), s(8, 'add9'), s(3, 'maj'), s(10, 'sus4', 2), s(10, 'maj', 2)]),
  p('ed-future-bass-swell', 'Future Bass Supersaw Swell', 'edm', 'Future Bass', '2010s', ['euphoric', 'dreamy', 'bittersweet'], 150, 'power-stab', 48,
    'Lush wide seventh-and-ninth melodic bass chords built to pump with sidechain or LFO cutoff.',
    [s(5, 'maj9'), s(7, 'add9'), s(9, 'min9'), s(4, 'min7')]),
  p('ed-deep-house-m9', 'Deep House Velvet Minor 9', 'edm', 'Deep House', '1990s', ['groovy', 'chill', 'dreamy'], 122, 'jazz-comp', 48,
    'Hypnotic Chicago/London deep-house chord stabs floating smoothly across lush minor 9ths.',
    [s(0, 'min9'), s(5, 'min9'), s(10, 'maj9'), s(7, 'min11')]),
  p('ed-melodic-techno-dark', 'Afterlife Dark Melodic Techno', 'edm', 'Melodic Techno', '2020s', ['dark', 'mysterious', 'euphoric'], 126, 'ostinato-16th', 45,
    'Brooding dark warehouse minor sequence building hypnotic tension with Phrygian & ♭VI lifts.',
    [s(0, 'min'), s(8, 'maj7'), s(5, 'madd9'), s(1, 'maj7')]),
  p('ed-synthwave-84', '1984 Neon Retrowave Drive', 'edm', 'Synthwave', '1980s', ['dreamy', 'heroic', 'bittersweet'], 114, 'chug-8th', 45,
    'Gleaming midnight-highway analog synth progression driving smoothly through i–♭VII–♭VI–♭VII.',
    [s(0, 'min7'), s(10, 'add9'), s(8, 'maj7'), s(10, 'sus2')]),
  p('hh-atlanta-dark-trap', 'Atlanta Dark Haunted Trap', 'hiphop', 'Dark Trap', '2020s', ['dark', 'haunting', 'tense'], 140, 'arpeggio-8th', 48,
    'Sinister minor-to-♭VI-to-V7♭9 dark piano/bell loop engineered for hard 808s and rolling hi-hats.',
    [s(0, 'min'), s(8, 'maj7'), s(5, 'min'), s(7, '7b9')]),
  p('hh-uk-drill-slide', 'UK / NY Drill Sinister Loop', 'hiphop', 'Drill', '2020s', ['dark', 'aggressive', 'tense'], 142, 'arpeggio-8th', 48,
    'Cold sparse half-step-clashing drill piano progression leaving lethal room for gliding 808s.',
    [s(0, 'min'), s(0, 'grunge-mb6'), s(8, 'maj7'), s(7, 'metal-phryg-dom')]),
  p('hh-boombap-90s-dust', '90s Boom Bap Dusty Jazz', 'hiphop', 'Boom Bap', '1990s', ['chill', 'groovy', 'bittersweet'], 90, 'jazz-comp', 48,
    'Golden-era NYC dusty Rhodes/sample-chop progression cycling melancholic m9 and lush maj7s.',
    [s(0, 'min9'), s(8, 'maj9'), s(2, 'hdim7'), s(7, '7b13')]),
  p('hh-gfunk-westcoast', '1993 West Coast G-Funk', 'hiphop', 'G-Funk', '1990s', ['groovy', 'chill', 'triumphant'], 94, 'jazz-comp', 48,
    'Cruising California sunset minor-7th funk bounce built for high portamento sine worms.',
    [s(0, 'min7'), s(5, 'dom9'), s(8, 'maj7'), s(7, '7s9')]),
  p('rb-90s-quiet-storm', '90s Quiet Storm Slow Jam', 'rnb', '90s R&B', '1990s', ['romantic', 'chill', 'dreamy'], 76, 'broken-ballad', 48,
    'Silky velvet candlelit 90s R&B progression glowing with maj9, min11, and sweet gospel passing chords.',
    [s(0, 'maj9'), s(4, 'min9'), s(5, 'maj9'), s(7, '13sus4')]),
  p('rb-neosoul-gospel', 'Neo-Soul Gospel 13th Flow', 'rnb', 'Neo-Soul / Gospel', '2000s', ['romantic', 'groovy', 'euphoric'], 86, 'jazz-comp', 48,
    'Rich church-meets-neo-soul progression resolving through crunchy 13♯9 and lush minor 11ths.',
    [s(5, 'maj9'), s(4, 'jazz-dom13s9'), s(9, 'min11'), s(2, 'dom13', 2), s(7, '13sus4', 2)]),
  p('rb-trapsoul-midnight', 'Trap Soul Late-Night Pad', 'rnb', 'Trap Soul', '2010s', ['melancholic', 'romantic', 'dreamy'], 118, 'sustain', 48,
    'Submerged nocturnal minor-9th chord wash designed for OVO/Toronto late-night R&B.',
    [s(0, 'min9'), s(8, 'maj9'), s(5, 'min11'), s(3, 'maj9')]),
  p('rb-80s-boogie-funk', '80s Boogie Electro-Funk', 'rnb', '80s Funk / Boogie', '1980s', ['groovy', 'euphoric', 'triumphant'], 114, 'jazz-comp', 48,
    'Punchy Minneapolis/LA funk synth chord groove dancing across crisp min9 and 9sus4 stabs.',
    [s(0, 'min9'), s(5, 'dom13'), s(10, 'maj9'), s(7, '9sus4')]),
  p('cl-baroque-pachelbel', 'Baroque Pachelbel Canon', 'classical', 'Baroque', 'timeless', ['triumphant', 'romantic', 'heroic'], 84, 'arpeggio-16th', 48,
    'Immortal 8-chord Baroque canon progression arranged in flowing 16th-note string/harp arpeggios.',
    [s(0, 'maj'), s(7, 'maj'), s(9, 'min'), s(4, 'min'), s(5, 'maj'), s(0, 'maj'), s(5, 'maj'), s(7, 'maj')]),
  p('cl-romantic-nocturne', 'Romantic Chopin Nocturne', 'classical', 'Romantic Era', 'timeless', ['romantic', 'melancholic', 'bittersweet'], 68, 'waltz-34', 48,
    'Poetic 19th-century piano nocturne swaying gently in 3/4 through minor-6th sighs and poignant ♭9 tension.',
    [s(0, 'min', 3), s(5, 'min6', 3), s(7, '7b9', 3), s(0, 'min', 3), s(8, 'maj7', 3), s(2, 'hdim7', 3), s(7, 'dom7', 3), s(0, 'min', 3)]),
  p('cl-debussy-impressionist', 'Impressionist Debussy Clouds', 'classical', 'Impressionist', 'timeless', ['dreamy', 'mysterious', 'chill'], 72, 'arpeggio-8th', 52,
    'Floating French Impressionist piano colors sliding freely across parallel maj9, 9♯11, and whole-tone hues.',
    [s(0, 'maj9'), s(2, 'maj9'), s(4, '9s11'), s(8, 'maj7s11')]),
];
