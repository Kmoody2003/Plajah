// musicKnowledge — the grounded knowledge base behind the Music Council (and shared with the Meter
// Bridge "Studio School" + Mix Doctor). Real, typed facts — loudness targets, per-genre tonal/dynamics
// norms, and a technique library keyed to symptoms — so the council's advice cites numbers, not vibes.
// Pure data + query functions; no AI, no network.

import { edmCouncilGrounding } from './edmKnowledge';

export {
  EDM_ERA_LINEAGES,
  EDM_PRESET_VAULT,
  MIX_ENGINEER_PROFILES,
  edmCouncilGrounding,
  selectMixEngineer,
  type EdmEraId,
  type EdmEraLineage,
  type GenrePresetVault,
  type MixEngineerId,
  type MixEngineerProfile,
  type VaultPresetOption,
} from './edmKnowledge';

export interface LoudnessTarget { platform: string; lufs: number; truePeakDb: number; note: string; group: 'streaming' | 'broadcast' | 'physical' | 'stage'; }

/** Delivery loudness targets (integrated LUFS / true-peak ceiling). */
export const LOUDNESS_TARGETS: LoudnessTarget[] = [
  { platform: 'Spotify', lufs: -14, truePeakDb: -1, note: 'Normalizes to −14; masters hotter than this are turned down.', group: 'streaming' },
  { platform: 'Apple Music', lufs: -16, truePeakDb: -1, note: 'Sound Check target −16; a touch quieter than Spotify.', group: 'streaming' },
  { platform: 'YouTube', lufs: -14, truePeakDb: -1, note: 'Normalizes around −14 LUFS.', group: 'streaming' },
  { platform: 'Tidal', lufs: -14, truePeakDb: -1, note: 'Streaming loudness −14.', group: 'streaming' },
  { platform: 'Amazon Music', lufs: -14, truePeakDb: -2, note: 'Around −14; keep −2 dBTP for lossy safety.', group: 'streaming' },
  { platform: 'Deezer', lufs: -15, truePeakDb: -1, note: 'Slightly quieter reference.', group: 'streaming' },
  { platform: 'SoundCloud', lufs: -14, truePeakDb: -1, note: 'Loudness normalization ~−14.', group: 'streaming' },
  { platform: 'Podcast', lufs: -16, truePeakDb: -1, note: 'Spoken word −16 mono / −19 varies; dialogue-forward.', group: 'streaming' },
  { platform: 'Broadcast R128', lufs: -23, truePeakDb: -1, note: 'EBU R128 / ATSC A/85 (−24) broadcast standard.', group: 'broadcast' },
  { platform: 'Netflix', lufs: -27, truePeakDb: -2, note: 'Dialogue-anchored −27 LKFS.', group: 'broadcast' },
  { platform: 'Cinema', lufs: -27, truePeakDb: -3, note: 'Theatrical reference, wide dynamics.', group: 'broadcast' },
  { platform: 'CD / physical', lufs: -9, truePeakDb: -0.3, note: 'No normalization — loudness is your call.', group: 'physical' },
  { platform: 'Club / DJ', lufs: -7, truePeakDb: -0.5, note: 'Loud, punchy, big low end; system does the rest.', group: 'stage' },
];

export function loudnessTarget(platform: string): LoudnessTarget | undefined {
  return LOUDNESS_TARGETS.find((t) => t.platform.toLowerCase() === platform.toLowerCase());
}

export interface GenreProfile {
  genre: string;
  lufs: [number, number];      // typical integrated LUFS range of released masters
  plr: [number, number];       // peak-to-loudness ratio (dynamics) range
  /** Relative tonal energy by band, 0..1 — a rough target balance to compare a mix against. */
  tone: { sub: number; low: number; lowMid: number; mid: number; highMid: number; high: number };
  feel: string;
}

/** Per-genre norms — a reference to compare the current mix against (not a rule). */
export const GENRE_PROFILES: GenreProfile[] = [
  { genre: 'edm', lufs: [-9, -6], plr: [6, 9], tone: { sub: 0.9, low: 0.85, lowMid: 0.55, mid: 0.6, highMid: 0.7, high: 0.8 }, feel: 'Big low end, bright top, controlled dynamics for the drop.' },
  { genre: 'hiphop', lufs: [-10, -7], plr: [7, 11], tone: { sub: 0.95, low: 0.8, lowMid: 0.5, mid: 0.55, highMid: 0.6, high: 0.7 }, feel: '808-forward low, vocal-forward mids, crisp but not harsh top.' },
  { genre: 'pop', lufs: [-11, -8], plr: [8, 12], tone: { sub: 0.6, low: 0.7, lowMid: 0.55, mid: 0.7, highMid: 0.75, high: 0.8 }, feel: 'Vocal is the star — clear mids, polished, present top.' },
  { genre: 'rock', lufs: [-11, -8], plr: [8, 13], tone: { sub: 0.4, low: 0.7, lowMid: 0.7, mid: 0.7, highMid: 0.65, high: 0.6 }, feel: 'Guitars in the low-mids, punchy drums, natural top.' },
  { genre: 'jazz', lufs: [-16, -12], plr: [12, 18], tone: { sub: 0.4, low: 0.6, lowMid: 0.6, mid: 0.65, highMid: 0.6, high: 0.55 }, feel: 'Wide dynamics, warm, natural — let it breathe.' },
  { genre: 'acoustic', lufs: [-15, -11], plr: [11, 16], tone: { sub: 0.35, low: 0.55, lowMid: 0.6, mid: 0.7, highMid: 0.65, high: 0.6 }, feel: 'Intimate, honest mids, gentle top, room to move.' },
  { genre: 'classical', lufs: [-20, -16], plr: [15, 25], tone: { sub: 0.5, low: 0.6, lowMid: 0.6, mid: 0.65, highMid: 0.6, high: 0.6 }, feel: 'Huge dynamic range — do not squeeze it.' },
  { genre: 'noir-rodeo', lufs: [-9, -6.5], plr: [6.5, 10], tone: { sub: 0.94, low: 0.84, lowMid: 0.54, mid: 0.66, highMid: 0.72, high: 0.76 }, feel: 'Velvet noir lush strings, woody upright bass & deep sultry post-grunge intimacy colliding with raw footwork/ghettotech sub pressure, silence pockets & brass braams.' },
  { genre: 'ritual-breakbeat', lufs: [-9, -6.5], plr: [6.5, 9.5], tone: { sub: 0.9, low: 0.85, lowMid: 0.52, mid: 0.64, highMid: 0.76, high: 0.8 }, feel: 'Ultra-dry front-plane Afro-Latin hand drums & 16th oud ostinatos colliding with wide cinema brass, spiccato strings, weeping jazz trumpet & gritty racing breakbeats.' },
  { genre: 'apex-club-anthem', lufs: [-9, -6.5], plr: [7, 10.5], tone: { sub: 0.94, low: 0.86, lowMid: 0.50, mid: 0.64, highMid: 0.76, high: 0.78 }, feel: 'Block-party commercial cinema-club benchmark (28-track Apex bar): tight 300–360 ms punch kick, dead-center mono portamento 808 sub with warm 2nd-harmonic edge, explosive 8-player brass section stabs, sweeping 220 Hz+ lush strings, stereo-bouncing dry handclaps/toms, and dead-air micro-silence drops.' },
];

/**
 * Staple production, mixing, and arrangement standard distilled from all 28 tracks of the
 * Apex Elohim / Noir Rodeo soundtrack (`public/games/apex/music`, `docs/pulse/APEX_ELOHIM_STUDY.md`).
 * Embedded directly into Chora Studio & Pulse 8.3 council grounding as our commercial quality bar.
 */
export const APEX_PRODUCTION_BAR: readonly string[] = [
  '1. Three-Plane Depth Mix: Front plane dead-dry (<8% verb) for kick, stereo-bouncing handclaps, laughing rimshots, congas, booming floor toms & plucked oud; Mid plane tactile (8–18% verb) for lead/vocal, woody upright bass (140–380 Hz) & muted jazz horn; Rear plane wide cinema (24–40% verb, HPF >= 220 Hz) for lush strings, big-band brass stabs & low braams.',
  '2. Micro-Silence Pockets ("Hold Still—Then Move"): Carve 1/2 to 2 beats of true dead air right before chorus/drop downbeats and phrase turns so returns hit with 2x physical pressure while preserving PLR >= 7 dB.',
  '3. Tight Kick + Translating Mono Sub: Keep club/808 kicks tight (260–360 ms) with 95–135 Hz round chest thump & 3 kHz beater click so they never smear separate mono portamento 808 subs (<135 Hz mono + warm 2nd/3rd tube edge at 95–240 Hz).',
  '4. Architectural Horns & Strings: Use razor-tight flared-bell brass section stabs (2.5–4.5 kHz bite) to answer vocal/melodic breath gaps, soaring wide lush strings (>= 220 Hz) to lift pre-choruses/choruses, and dry spiccato runs or chamber quartets for dramatic pivots.',
  '5. 4+4 Groove Trading & Percussion Choreography: Alternate 4 bars of grounded pocket/stomp with 4 bars of escalated broken fills, L/R bouncing claps & rolling floor-tom breakdowns, colliding both at full force in the final chorus.',
  '6. Cinema Cold-Open & Signature Outro: Hook the listener in the first 8 bars with a decisive signature gesture (never meandering loops) and resolve with a memorable signature outro (chamber strings/piano or bare dry percussion circle).',
];

export function genreProfile(genre: string): GenreProfile | undefined {
  return GENRE_PROFILES.find((g) => g.genre === genre.toLowerCase());
}

export interface Technique { symptom: string; move: string; where: string; school?: string; }

/** Technique library — a symptom → a concrete move, with the frequency/where. The Mix Doctor + Council
 *  both draw on this so a recommendation is actionable ("−2 dB around 300 Hz"), never vague. */
export const TECHNIQUES: Technique[] = [
  { symptom: 'muddy / boxy', move: 'Cut a dB or two of the build-up', where: '250–500 Hz', school: 'clarity-first' },
  { symptom: 'boomy / one-note bass', move: 'High-pass non-bass tracks; tighten the sub', where: 'HPF 30–40 Hz + control 60–120 Hz' },
  { symptom: 'harsh / fatiguing', move: 'Dip the harsh band, or de-ess the top', where: '2–4 kHz (harsh) · 6–9 kHz (sibilance)' },
  { symptom: 'dull / no air', move: 'Gentle high shelf for air', where: '10 kHz+ shelf' },
  { symptom: 'thin vocal', move: 'Small low-mid lift + presence', where: '200 Hz warmth · 3–5 kHz presence' },
  { symptom: 'narrow / mono', move: 'Widen sides / pan supporting parts; keep bass mono', where: 'M/S — sides up, low kept centered' },
  { symptom: 'loud but flat', move: 'Back off the limiter; parallel-compress the bus for punch', where: 'master bus · −2 dB less limiting' },
  { symptom: 'no punch / weak transients', move: 'Slower comp attack, add transient snap', where: 'drum bus attack 20–40 ms' },
  { symptom: 'clipping / over true-peak', move: 'Lower the ceiling; catch inter-sample peaks', where: 'true-peak limiter at −1 dBTP' },
  { symptom: 'over-compressed / pumping', move: 'Raise threshold, faster release, or less ratio', where: 'bus comp — 1–2 dB GR max' },
  { symptom: 'flat front/rear depth', move: 'Keep hand drums, rimshots, plucked oud & upright attack dead-dry (<8% verb) in front of wide reverberant lush strings & brass braams', where: '1–6 kHz front dry · 220 Hz+ HPF rear wet', school: 'noir-rodeo' },
  { symptom: 'dual-bass mud (upright vs sub)', move: 'Let woody upright bass own noir intros/verses/breakdowns (130–380 Hz) and hand off cleanly to mono portamento rubber sub (<135 Hz) on drops; keep club bass to 1–3 notes', where: '38–115 Hz mono sub · 130–380 Hz upright wood', school: 'noir-rodeo' },
  { symptom: 'drops lack physical impact', move: 'Carve 1/2 to 2-beat dead-air silence pockets before turns/drops and trade 4 bars straight stomp with 4 bars broken rhythm instead of slamming the limiter', where: 'bar-4 turn & pre-drop air pocket', school: 'noir-rodeo' },
  { symptom: 'white-noise build fatigue', move: 'Sweep filter cutoff & resonance on a hypnotic 16th plucked oud/synth ostinato while layering dry hand percussion and spiccato strings', where: '600 Hz–6 kHz resonant sweep · zero hiss', school: 'ritual-breakbeat' },
  { symptom: 'brass lacks punch or bite', move: 'Use tight multi-horn section stabs with high bell flare & fast tongue (CORNU cornu-pulse-apex-horn-stabs / cornu-pulse-rodeo-braam), lift +2.5–3 dB around 2.8 kHz and +1.5 dB chest at 420 Hz', where: '420 Hz chest · 2.5–4.5 kHz flared-bell bite', school: 'apex-club-anthem' },
  { symptom: 'strings cloud bass or sub', move: 'High-pass lush cinema strings cleanly at 210–240 Hz, widen stereo >= 85% and add +2 dB Cremonese Bridge-Hill sheen at 2.5 kHz (ARCO arco-pulse-apex-lush-strings / arco-pulse-noir-quartet)', where: 'HPF 220 Hz · 2.5 kHz Bridge Hill · 8 kHz rosin air', school: 'apex-club-anthem' },
  { symptom: 'kick smears 808 sub', move: 'Tighten club/808 kick decay to 260–360 ms with 95–135 Hz chest knock and crisp 3.2 kHz beater click, duck mono sub (<135 Hz) cleanly under kick and keep subtle 2nd-harmonic tube warmth at 95–240 Hz', where: '50–60 Hz tight sub · 95–135 Hz chest · 3.2 kHz click', school: 'apex-club-anthem' },
  { symptom: 'static percussion or flat drum fills', move: 'Keep claps, laughing rimshots, congas and booming floor toms dead-dry (<8% verb), bounce offbeat claps L/R across stereo and anchor breakdowns with pitched 2-mode membrane tom rolls (SOMA pulse-apex-rodeo-tom)', where: '1.8–4.4 kHz dry transient snap · L/R stereo bounce', school: 'apex-club-anthem' },
];

export function techniquesFor(query: string): Technique[] {
  const q = query.toLowerCase();
  return TECHNIQUES.filter((t) => t.symptom.includes(q) || t.move.toLowerCase().includes(q) || t.where.toLowerCase().includes(q));
}

/** A compact, model-ready grounding string: targets + the genre norm + technique cues. Fed to the
 *  Council's persona prompts so their advice is anchored to real numbers. */
export function knowledgeGrounding(genre?: string, platform?: string): string {
  const t = platform ? loudnessTarget(platform) : loudnessTarget('Spotify');
  const g = genre ? genreProfile(genre) : undefined;
  const parts: string[] = [];
  if (t) parts.push(`Delivery target (${t.platform}): ${t.lufs} LUFS integrated, true-peak ≤ ${t.truePeakDb} dBTP. ${t.note}`);
  if (g) parts.push(`Genre norm (${g.genre}): masters usually ${g.lufs[0]}…${g.lufs[1]} LUFS, PLR ${g.plr[0]}–${g.plr[1]}. ${g.feel}`);
  parts.push('Apex Commercial Production & Mix Bar (Staple Standard): ' + APEX_PRODUCTION_BAR.join(' | '));
  parts.push('Technique cues: ' + TECHNIQUES.map((x) => `${x.symptom} → ${x.move} (${x.where})`).join('; '));
  parts.push('Master Composer Scoring School: ' + MASTER_COMPOSER_LINEAGES.map((c) => `${c.composer} (${c.signature}) → Melos Presets: ${c.melosPresets.join(', ')}`).join(' | '));
  parts.push(edmCouncilGrounding(genre));
  return parts.join('\n');
}

export interface MasterComposerLineage {
  id: string;
  composer: string;
  era: string;
  signature: string;
  harmonicLanguage: string;
  orchestrationRules: string[];
  melosPresets: string[];
}

/**
 * Grounded Film & Classical Master Composer Knowledge Base used by the Composer Council
 * when writing, orchestrating, and building multi-track scores in Melos / Chora Studio.
 */
export const MASTER_COMPOSER_LINEAGES: MasterComposerLineage[] = [
  {
    id: 'john-williams',
    composer: 'John Williams',
    era: 'Neo-Romantic Symphonic Cinema',
    signature: 'Leitmotif transformation, intervallic heroism (rising 5ths/6ths), contrapuntal horn counter-lines & celesta/woodwind filigree',
    harmonicLanguage: 'Chromatic mediant planing, Lydian wonder, half-diminished dramatic suspensions, and Wagnerian thematic metamorphosis.',
    orchestrationRules: [
      'State the primary leitmotif with a clear intervallic silhouette (leap of a 5th or 6th followed by stepwise resolution).',
      'Weave a lyrical French horn or oboe/flute obligato counter-melody during sustained melody notes.',
      'Double upper-register magical/intimate motifs with Celesta (aura-celesta-bell-69) and Concert Harp arpeggios (aura-harpsichord-68).',
    ],
    melosPresets: ['f_aura-celesta-bell-69', 'f_aura-mellotron-flute', 'f_aura-mellotron-violins', 'f_pneuma-ney'],
  },
  {
    id: 'hans-zimmer',
    composer: 'Hans Zimmer',
    era: 'Modern Hybrid Symphonic & Ostinato Architecture',
    signature: 'Relentless 16th-note spiccato/synth ostinatos over slow cathedral pedal points, ticking clockwork pulse, bowed cello menace & sub-bass braaams',
    harmonicLanguage: 'Dorian and Aeolian harmonic gravity (i – VI – III – VII or i – iv – V7), sustained tonic/dominant drones under building dynamic walls.',
    orchestrationRules: [
      'Anchor tension with a continuous 16th-note ostinato that shifts chord voicings every 2 to 4 bars.',
      'Drive low-end weight with physical Bowed Cello Menace (bajo: f_cello-menace), Braam impacts (bajo: f_braam), and Clockwork Timpani (aura: f_aura-clockwork-timpani).',
      'Layer analog CS-80 brass swells (aura: f_aura-cs80-bladerunner) with deep cathedral pipe organ pedals (ison: f_ison-bourdon).',
    ],
    melosPresets: ['f_cello-menace', 'f_braam', 'f_dune-drone', 'f_aura-cs80-bladerunner', 'f_aura-clockwork-timpani', 'f_ison-bourdon'],
  },
  {
    id: 'howard-shore',
    composer: 'Howard Shore',
    era: 'Mythic & Gothic Wagnerian Worldbuilding',
    signature: 'Ancient modal worldbuilding, dark low brass, monastic stone-crypt choirs & chromatic third-related tragedy',
    harmonicLanguage: 'Phrygian, Dorian, and Aeolian modes; minor-third chromatic mediants (Dm → Fm → C#m → A7); pedal-point fatalism.',
    orchestrationRules: [
      'Ground mythic and Gothic darkness in immovable 32ft organ bourdon drones (ison: f_ison-bourdon) and monastic voices (cantus: f_cantus-vault, f_cantus-byzantine).',
      'Transform character leitmotifs through modal darkening (Ionian → Dorian → Phrygian) as narrative stakes escalate.',
    ],
    melosPresets: ['f_cantus-vault', 'f_cantus-byzantine', 'f_cantus-plainsong', 'f_ison-bourdon', 'f_reliquary'],
  },
  {
    id: 'don-davis',
    composer: 'Don Davis',
    era: 'Avant-Garde & Minimalist Action Symphonism',
    signature: 'Polytonal brass cluster swells, mirror-canon counterpoint & kinetic minimalist ostinatos',
    harmonicLanguage: 'Bitonal triad superimpositions (e.g., Eb minor over D minor), interlocking rhythmic cells, and pyramid brass entries.',
    orchestrationRules: [
      'Superimpose interlocking rhythmic ostinatos in contrasting registers to create kinetic forward momentum.',
      'Use mirror-inversion counterpoint between high strings/woodwinds and low brass/basses.',
    ],
    melosPresets: ['f_aura-modular-brass-69', 'f_aura-clockwork-timpani', 'f_tremolo-strings', 'f_ferrous'],
  },
  {
    id: 'danny-elfman',
    composer: 'Danny Elfman',
    era: 'Gothic Waltz Macabre & Storybook Chiaroscuro',
    signature: '3/4 and 6/8 Gothic waltzes, crystalline Celesta & Music Box over pizzicato bass, wordless soprano choir & #4 Lydian-minor twists',
    harmonicLanguage: 'Harmonic minor with raised 4th (Hungarian minor), alternating i – V7/iv – iv – V7b9 waltz cadences, tritone bell inflections.',
    orchestrationRules: [
      'Lead intimate or uncanny openings with fragile Celesta/Music Box (aura: f_aura-celesta-bell-69, vela: f_vitreous) over plucked upright contrabass (bajo: f_upright-jazz).',
      'Float wordless Gothic choir (aura: f_aura-mellotron-choir, cantus: f_cantus-vault) over waltz-time string counter-lines.',
    ],
    melosPresets: ['f_aura-celesta-bell-69', 'f_vitreous', 'f_aura-mellotron-choir', 'f_upright-jazz'],
  },
  {
    id: 'ludwig-goransson',
    composer: 'Ludwig Göransson',
    era: 'Organic Solo Woodwind, Bowed Bass Pulse & Analog Hybrid (Mandalorian / Oppenheimer)',
    signature: 'Stark breath-forward solo woodwind call in open space, physical bowed bass guitar/contrabass pulse & vintage analog synth brass',
    harmonicLanguage: 'Stark Dorian/Aeolian open fifths, metric modulation, and visceral acoustic-electronic timbral fusion.',
    orchestrationRules: [
      'Open with an exposed, breath-heavy solo reed/flute call (pneuma: f_pneuma-ney or f_pneuma-shakuhachi) drenched in chamber/spring space.',
      'Answer the solo woodwind with a physical bowed contrabass/cello pulse (bajo: f_bowed-contrabass, f_cello-menace) and vintage analog brass/tape echo (aura: f_aura-cs80-bladerunner, f_aura-bbc-radiophonic).',
    ],
    melosPresets: ['f_pneuma-ney', 'f_pneuma-shakuhachi', 'f_bowed-contrabass', 'f_cello-menace', 'f_aura-cs80-bladerunner', 'f_aura-bbc-radiophonic'],
  },
  {
    id: 'marianelli-classical-regency',
    composer: 'Dario Marianelli, Beethoven, Schubert & Chopin',
    era: 'Classical & Regency Chamber Virtuosity (Pride & Prejudice)',
    signature: 'Flowing 3-octave fortepiano broken-chord waves, cantabile right-hand melody with Regency turns, pastoral woodwinds & divisi string quartet',
    harmonicLanguage: 'Luminous Classical-Romantic diatonicism (G major, D major, F major, E minor) with 4–3 and 9–8 voice-led suspensions and first-inversion bass walks.',
    orchestrationRules: [
      'Write continuous left-hand 16th/triplet broken-chord waves spanning a 10th (root–fifth–tenth–octave–third) underneath a lyrical right-hand cantabile melody.',
      'Dialog the fortepiano with pastoral flute/oboe (pneuma: f_pneuma-ney, aura: f_aura-mellotron-flute) and warm 4-voice divisi strings (aura: f_aura-mellotron-violins, f_aura-solina-74) over bowed cello continuo (bajo: f_bowed-contrabass).',
    ],
    melosPresets: ['f_aura-celesta-bell-69', 'f_aura-harpsichord-68', 'f_pneuma-ney', 'f_aura-mellotron-violins', 'f_bowed-contrabass'],
  },
  {
    id: 'kilar-liszt-gothic',
    composer: 'Wojciech Kilar, Franz Liszt, Berlioz & Bartók',
    era: 'Carpathian Gothic Romanticism (Bram Stoker’s Dracula)',
    signature: 'Hypnotic unison low cello/contrabass ostinatos, soaring tragic violin cantilena in D harmonic minor, Dies Irae brass/organ & Sanctus choir',
    harmonicLanguage: 'D Harmonic Minor & Phrygian Dominant (D–Eb–F#–G–A–Bb–C#), chromatic appoggiaturas, and Dies Irae plainsong cells.',
    orchestrationRules: [
      'Build hypnotic forward dread with unison bowed cellos and contrabasses (bajo: f_cello-menace, f_bowed-contrabass) repeating a tight minor-second / fifth ostinato.',
      'Soar above the ostinato with an aching, octave-doubled solo violin & string melody (aura: f_aura-mellotron-violins, vela: f_tremolo-strings) supported by stone-vault choir (cantus: f_cantus-vault) and 32ft organ pedal (ison: f_ison-bourdon).',
    ],
    melosPresets: ['f_aura-mellotron-violins', 'f_tremolo-strings', 'f_cantus-vault', 'f_cello-menace', 'f_ison-bourdon', 'f_braam'],
  },
  {
    id: 'apex-noir-rodeo',
    composer: 'Apex Elohim & Noir Rodeo Hybrid School (Discovered by Pulse)',
    era: 'Cinema-Club Fusion · High-Speed Ritual & Sultry Underground Rodeo',
    signature: 'Three-plane depth staging: dead-dry Afro-Latin hand drums, plucked 16th oud & woody upright bass in front; sultry post-grunge vocal grit & weeping muted jazz trumpet in the middle; lush velvet strings, urgent spiccato chases & huge horn braams in the rear',
    harmonicLanguage: 'Phrygian / Dorian / Aeolian noir tension with sultry minor-9th string voicings, stark 1–3 note portamento sub anchors, and chromatic brass warning stabs.',
    orchestrationRules: [
      'Open intros and stripped breakdowns with lush velvet strings (ARCO: f_arco-pulse-apex-lush-strings / f_arco-pulse-noir-quartet, AURA: f_aura-pulse-velvet-strings), woody upright bass (GRAVIS: f_pulse-sultry-upright, LYRA: f_lyra-pulse-velvet-upright), or weeping muted trumpet (LYRA: f_lyra-pulse-noir-trumpet).',
      'Hand off seamlessly from upright bass to dead-center mono 808 portamento sub (BAJO: f_pulse-apex-808-slide / f_pulse-rubber-rodeo-sub) and flared-bell horn section stabs/braams (CORNU: f_cornu-pulse-apex-horn-stabs / f_cornu-pulse-rodeo-braam, VOLTA: f_volta-pulse-elohim-braam) on drops while trading 4 bars straight stomp with 4 bars frantic footwork/breakbeat.',
      'Carve 1/2–2 beat dead-air micro-silence pockets ("Hold Still—Then Move") before drops and punctuate breath gaps with dry stereo-bouncing handclaps, laughing rimshots, booming floor-tom rolls (SOMA: f_pulse-apex-rodeo-tom, f_pulse-heckler-conga-slap), and urgent spiccato runs (ARCO: f_arco-pulse-apex-spiccato).',
    ],
    melosPresets: [
      'f_pulse-apex-808-slide', 'f_pulse-rubber-rodeo-sub', 'f_pulse-ritual-brass-bass', 'f_pulse-sultry-upright',
      'f_cornu-pulse-apex-horn-stabs', 'f_cornu-pulse-rodeo-braam', 'f_cornu-pulse-horn-riser-swell',
      'f_arco-pulse-apex-lush-strings', 'f_arco-pulse-apex-spiccato', 'f_arco-pulse-noir-quartet',
      'f_aura-pulse-velvet-strings', 'f_volta-pulse-elohim-braam', 'f_Pulse Phrygian Oud Arp',
      'f_lyra-pulse-noir-trumpet', 'f_lyra-pulse-apex-brass-fanfare', 'f_lyra-pulse-spiccato-chase',
      'f_pulse-apex-rodeo-tom', 'f_pulse-heckler-conga-slap', 'f_vela-pulse-temple-oud',
    ],
  },
];

