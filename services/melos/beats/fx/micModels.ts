// The microphone locker and the sources it can be placed on — the TypeScript mirror of the MICS,
// PATTERNS and SOURCES tables in rust/plajah-fx/src/studio.rs (Pressing kind 64, "micsim").
// ORDER IS PERMANENT: saved projects store these as indices. Append only, in both files.
//
// Names are Plajah's own. `lineage` says what class of real microphone each model studies, in
// generic terms; it never names a maker or a model number.

export interface MicModel {
  name: string;
  kind: 'tube' | 'fet' | 'dynamic' | 'ribbon' | 'measurement';
  /** Fixed pattern ('multi' = the Pattern knob decides). */
  pattern: 'multi' | 'cardioid' | 'figure-8' | 'omni' | 'supercardioid';
  lineage: string;
  uses: string;
}

export const MIC_MODELS: readonly MicModel[] = [
  { name: 'Tube LDC · Velvet', kind: 'tube', pattern: 'multi', lineage: '1950s large-diaphragm tube condenser, the classic warm vocal mic', uses: 'Lead vocal, upright bass, sax, room' },
  { name: 'Tube LDC · Silk', kind: 'tube', pattern: 'multi', lineage: '1960s large-diaphragm tube condenser with an open top', uses: 'Vocal, strings, piano, overheads' },
  { name: 'FET LDC · Studio', kind: 'fet', pattern: 'multi', lineage: 'Solid-state studio large-diaphragm condenser, the workhorse', uses: 'Anything: vocal, acoustic, guitar cab, room' },
  { name: 'Tube LDC · Bright', kind: 'tube', pattern: 'multi', lineage: 'Bright brass-capsule tube condenser, airy and detailed', uses: 'Vocal air, acoustic guitar, strings' },
  { name: 'FET LDC · Multi', kind: 'fet', pattern: 'multi', lineage: 'Modern multi-pattern large-diaphragm condenser', uses: 'Overheads, piano, toms, choir' },
  { name: 'SDC · Pencil', kind: 'fet', pattern: 'cardioid', lineage: 'Small-diaphragm cardioid condenser, true off-axis response', uses: 'Acoustic guitar, hi-hat, overheads, strings' },
  { name: 'Dynamic · Snare/Amp', kind: 'dynamic', pattern: 'cardioid', lineage: 'The ubiquitous instrument dynamic with a presence peak', uses: 'Snare, guitar cab, live vocal, horns' },
  { name: 'Dynamic · Broadcast', kind: 'dynamic', pattern: 'cardioid', lineage: 'End-address broadcast dynamic, smooth and close', uses: 'Rock and hip-hop vocal, podcast, bass cab' },
  { name: 'Dynamic · Tom/Guitar', kind: 'dynamic', pattern: 'cardioid', lineage: 'Large-capsule moving-coil dynamic, chunk and bite', uses: 'Toms, guitar cab, kick outside, brass' },
  { name: 'Dynamic · Variable-D', kind: 'dynamic', pattern: 'supercardioid', lineage: 'Variable-D broadcast dynamic with almost no proximity effect', uses: 'Kick, bass cab, voice-over, trombone' },
  { name: 'Ribbon · Vintage', kind: 'ribbon', pattern: 'figure-8', lineage: '1930s–40s large ribbon, dark with a huge close-up low end', uses: 'Vocal (crooner), horns, strings, room' },
  { name: 'Ribbon · Modern', kind: 'ribbon', pattern: 'figure-8', lineage: 'Modern offset ribbon that handles high SPL', uses: 'Guitar cab, overheads, brass, piano' },
  { name: 'Dynamic · Kick', kind: 'dynamic', pattern: 'cardioid', lineage: 'Egg-shaped kick-drum dynamic: low bump, scoop, beater click', uses: 'Kick inside, bass cab, floor tom' },
  { name: 'Omni · Measurement', kind: 'measurement', pattern: 'omni', lineage: 'Pressure omni measurement capsule: flat, no proximity', uses: 'Reference, room, spaced pair, choir' },
];

export const MIC_PATTERNS = ['Omni', 'Wide cardioid', 'Cardioid', 'Supercardioid', 'Hypercardioid', 'Figure-8'] as const;

export interface MicSource {
  name: string;
  /** The four placements this source offers, in Rust order (index = the "Placement" knob). */
  places: readonly [string, string, string, string];
  /** Where an engineer would start the main mic (cm) at each placement. */
  startCm: readonly [number, number, number, number];
}

export const MIC_SOURCES: readonly MicSource[] = [
  { name: 'Any source', places: ['Close', 'Near', 'Mid', 'Far'], startCm: [5, 20, 60, 200] },
  { name: 'Acoustic guitar (steel)', places: ['12th fret', 'Soundhole', 'Bridge', 'Lower bout'], startCm: [15, 20, 15, 25] },
  { name: 'Nylon guitar', places: ['Neck join', 'Soundhole', 'Bridge', 'Body'], startCm: [20, 25, 20, 30] },
  { name: 'Grand piano', places: ['Hammers', 'Mid strings', 'Bend', 'Lid opening'], startCm: [20, 30, 30, 150] },
  { name: 'Upright piano', places: ['Open top', 'Soundboard (back)', 'Keyboard', 'Toe board'], startCm: [20, 30, 40, 25] },
  { name: 'Violin / viola', places: ['Above the bridge', 'F-hole', 'Over the top', 'Scroll side'], startCm: [30, 25, 100, 50] },
  { name: 'Cello', places: ['F-hole', 'Bridge', 'Fingerboard', 'Floor / endpin'], startCm: [30, 30, 40, 50] },
  { name: 'Upright bass', places: ['F-hole', 'Bridge', 'Fingerboard', 'Body / floor'], startCm: [20, 20, 25, 40] },
  { name: 'Kick drum', places: ['Inside, at the beater', 'Inside, middle', 'Port', 'Outside front'], startCm: [5, 20, 3, 40] },
  { name: 'Snare', places: ['Top, at the rim', 'Top, centre', 'Bottom (wires)', 'Shell side'], startCm: [4, 6, 8, 10] },
  { name: 'Toms', places: ['Rim', 'Centre', 'Under (reso head)', 'Shell'], startCm: [4, 6, 10, 10] },
  { name: 'Drum kit (overheads)', places: ['Spaced pair', 'X/Y above', 'Over-and-side trio', 'Room'], startCm: [100, 90, 120, 350] },
  { name: 'Hand drums', places: ['Top, at the rim', 'Top, centre', 'Below / port', 'Room'], startCm: [8, 15, 10, 150] },
  { name: 'Trumpet / flugelhorn', places: ['On the bell axis', 'Off-axis', 'Above the bell', 'Section distance'], startCm: [30, 40, 50, 200] },
  { name: 'Trombone / horn / tuba', places: ['Bell', 'Off-axis', 'Behind (horn)', 'Section distance'], startCm: [40, 50, 100, 250] },
  { name: 'Saxophone', places: ['Bell', 'Keys / body', 'Above (bell + keys)', 'Distance'], startCm: [15, 20, 40, 150] },
  { name: 'Flute / woodwinds', places: ['Embouchure', 'Keys', 'Above', 'Distance'], startCm: [20, 25, 50, 150] },
  { name: 'Lead vocal', places: ['Lips (5 cm)', 'Pop distance (15 cm)', 'Arm’s length (30 cm)', 'Distant'], startCm: [5, 15, 30, 120] },
  { name: 'Choir / ensemble', places: ['Front row', 'Above the section', 'Pair at the conductor', 'Hall'], startCm: [80, 150, 300, 800] },
  { name: 'Guitar cab', places: ['Dust cap', 'Cap edge', 'Cone', 'Off-axis edge'], startCm: [2, 2, 3, 5] },
  { name: 'Mallets / harp', places: ['Bars / strings', 'Resonators / soundboard', 'Mid', 'Distance'], startCm: [40, 30, 80, 200] },
  { name: 'World plucked (oud, kora, sitar, banjo)', places: ['Neck', 'Soundhole / skin', 'Bridge', 'Body'], startCm: [20, 20, 15, 30] },
];

const pick = <T,>(list: readonly T[]) => (v: number): T => list[Math.max(0, Math.min(list.length - 1, Math.round(v)))];
export const micModelName = (v: number) => (Math.round(v) < 0 ? 'None' : pick(MIC_MODELS)(v).name);
export const micPatternName = pick(MIC_PATTERNS);
export const micSourceName = (v: number) => pick(MIC_SOURCES)(v).name;
/** The placement name for a source (the Placement knob reads as e.g. "Soundhole"). */
export const micPlaceName = (source: number, place: number) => pick(MIC_SOURCES)(source).places[Math.max(0, Math.min(3, Math.round(place)))];
