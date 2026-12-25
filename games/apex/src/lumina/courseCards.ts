// The courses added 2026-12-25, and what every menu needs to know about them (map card, briefing, map camera, weather plan). Their lines come from
// region/district_roads.json (street courses on Ironport's riverfront and harbour streets and on Belle Isle's park roads: tools/plan_street_districts.py)
// and region/track_roads.json (the three permanent tracks: tools/plan_tracks.py). Two new ids also run on the old street circuits' ids, so careers keep going.
export const ISLE = 'belle_isle_street_circuit', ISLE_HERITAGE = 'belle_isle_heritage_course';
export const VINTNER = 'vintners_vale_circuit', STRAIT = 'strait_point_circuit', FJORD = 'fjordgate_ring';
/** the permanent race tracks: their barriers, kerbs, stands and paddocks are always there */
export const TRACK_COURSES = [VINTNER, STRAIT, FJORD];
export interface CourseCard {
  key: string; id: string; tag: string; name: string; color: string; sub: string; lines: string[]; blurb: string;
  /** the map camera: its offset from the circuit's middle, the height it looks at, and the height the card pans to */
  cam: [number, number, number]; lookY: number; mapH: number;
  wx: { t: number; w: string }[];
}
export const NEW_COURSES: CourseCard[] = [
  { key: 'isle', id: ISLE, tag: 'STREET COURSE', name: 'Belle Isle Street Circuit', color: '#7bd8a8', sub: '3.8 km · island park · temporary course',
    lines: ['3.8 km  ·  14 corners  ·  clockwise', 'Past the Casino and the Scott Fountain, down the canal side, round by the Conservatory', 'The island\'s own park roads, walled off for the weekend'],
    blurb: 'Bumpy, narrow and lined with concrete. Trail the brake into Turn 3: it is the best place to pass, and the easiest place to hit a wall.',
    cam: [-700, 760, 900], lookY: 4, mapH: 1500, wx: [{ t: 0, w: 'partly' }, { t: 200, w: 'clear' }] },
  { key: 'isle_heritage', id: ISLE_HERITAGE, tag: 'STREET COURSE', name: 'Belle Isle Heritage Course', color: '#a4e0b8', sub: '3.4 km · the original island layout',
    lines: ['3.4 km  ·  16 corners  ·  clockwise', 'The shorter first layout: inside the long course, through Picnic Way', 'Shares the start, the fountain and the last sector with the long course'],
    blurb: 'The island course as it was first laid out. No long straight to rest on: rhythm and tidy exits make the lap.',
    cam: [-700, 760, 900], lookY: 4, mapH: 1500, wx: [{ t: 0, w: 'clear' }, { t: 220, w: 'partly' }] },
  { key: 'vintner', id: VINTNER, tag: 'ROAD COURSE', name: "Vintner's Vale Circuit", color: '#c98bd8', sub: '4.7 km · vineyards · rolling hills',
    lines: ['4.7 km  ·  9 corners  ·  clockwise', 'Up the estate straight to the blind crest at Press House, then the Trellis Esses down through the vines', 'The Cellar hairpin at the bottom of the hill, and a climb home through Oak Barrel'],
    blurb: 'Wide, quick and forgiving, with real run-off. Carry speed over Press House and the whole hill opens up below you.',
    cam: [-900, 620, 1000], lookY: 25, mapH: 1700, wx: [{ t: 0, w: 'clear' }, { t: 240, w: 'partly' }] },
  { key: 'strait', id: STRAIT, tag: 'ROAD COURSE', name: 'Strait Point Circuit', color: '#5fc8e8', sub: '5.7 km · lake bluffs · Signal Hill',
    lines: ['5.7 km  ·  9 corners  ·  anticlockwise', 'Flat out along the bluff with the strait on your right, then inland to Foghorn', 'Up Signal Hill, 45 m over the lake, and down the Plunge to Bluff Hairpin'],
    blurb: 'Two hard stops, one long climb and a downhill run that rewards commitment. Watch the crosswind on the bluff.',
    cam: [-1100, 760, 1100], lookY: 30, mapH: 2000, wx: [{ t: 0, w: 'partly' }, { t: 160, w: 'overcast' }, { t: 330, w: 'clear' }] },
  { key: 'fjord', id: FJORD, tag: 'MOUNTAIN TRACK', name: 'Fjordgate Ring', color: '#8fb4ff', sub: '10.3 km · 420 m of climbing · gorge and fjord',
    lines: ['10.3 km  ·  37 corners  ·  clockwise', 'From the canyon mouth over Glacier Pass to the head of the fjord', 'Up the Skywall to the summit, then 5 km downhill along the gorge rim'],
    blurb: 'The old mine haul road, one lap over the mountain. Save the brakes for the gorge: the last third falls 400 metres.',
    cam: [900, 1900, 2600], lookY: 330, mapH: 4800, wx: [{ t: 0, w: 'partly' }, { t: 200, w: 'clear' }, { t: 420, w: 'overcast' }] },
];
