// The pre-race broadcast intro's words: who presents it and what they say. Pure (no three.js, no DOM), so it is tested on its own.
//
// Two formats:
//  - 'festival': a Chora Fest / venue event, presented as a Plajah FM radio break by the host on the air (an existing Plajah FM persona).
//  - 'circuit':  a circuit race, presented as a race-day news broadcast by an anchor (a NEW persona: a proposal until Kenne approves it).
// Lines are templates filled ONLY with facts the race carries (circuit, its briefing lines, the grid, the car, the weather); nothing is invented,
// the same rule festRadio.ts follows. The player's name is always shown on screen; it is said aloud only when speakableName() passes, otherwise the
// spoken line uses a generic phrase ("our driver in car 12").

export type IntroFormat = 'festival' | 'circuit';
export type IntroBeat = 'open' | 'track' | 'scenic' | 'lineup' | 'hero' | 'filler' | 'garage' | 'sky' | 'clouds';

export interface IntroHost {
  id: string;
  name: string;
  /** the strap under the name: "Race Day anchor", "Plajah FM · Morning Drive" */
  role: string;
  /** the bug in the corner: "APEX RACE DAY", "PLAJAH FM" */
  station: string;
  kind: 'news' | 'radio';
  catchphrase: string | null;
  /** true while the persona is a proposal: shown as-is in the game but listed for approval */
  proposal: boolean;
}

/** what a Plajah FM host looks like to this module (services/onair/hosts.ts PersonaSheet fits) */
export interface RadioHostLike { stageName: string; personality: { catchphrases: string[] }; show?: { name: string } | null }

/**
 * PROPOSAL (not approved): the circuit-race anchor. Fictional, labelled virtual like the Plajah FM staff.
 * Rhea Castellanos: a former pit-lane reporter who now anchors Apex Race Day; calm, quick, precise, likes a stat.
 */
export const RACE_DAY_ANCHOR: IntroHost = {
  id: 'rhea-castellanos', name: 'Rhea Castellanos', role: 'Apex Race Day · anchor', station: 'APEX RACE DAY', kind: 'news',
  catchphrase: 'Lights out is only the beginning.', proposal: true,
};

export function radioHost(h: RadioHostLike, station = 'Plajah FM'): IntroHost {
  return {
    id: h.stageName.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: h.stageName, role: `${station}${h.show?.name ? ' · ' + h.show.name : ''}`,
    station: station.toUpperCase(), kind: 'radio', catchphrase: h.personality.catchphrases[0] ?? null, proposal: false,
  };
}

export interface IntroFacts {
  format: IntroFormat;
  circuit: string;
  /** the briefing's tag: "CITY CIRCUIT", "RALLY STAGE" */
  tag: string;
  /** the briefing's fact lines ("4.2 km · 13 corners · clockwise", ...) */
  facts: string[];
  laps: number;
  /** grid order, pole first */
  grid: { name: string; car: string; isPlayer: boolean }[];
  player: { name: string; car: string; slot: number; carNumber: number };
  /** "light rain", "clear skies"; null when unknown */
  weather: string | null;
}

export interface IntroLine {
  beat: IntroBeat;
  /** the caption, with the player's real name */
  caption: string;
  /** what the voice says: the caption, or the caption with the name replaced by a generic phrase */
  spoken: string;
}

/**
 * Can a speech engine be trusted to say this name? 1-3 words of letters (accents allowed), each with a vowel, nothing longer than 14 letters,
 * no digits or symbols, not shouty initials. Anything else is shown but not said.
 */
export function speakableName(name: string): boolean {
  const n = name.trim();
  if (n.length < 2 || n.length > 28) return false;
  const words = n.split(/\s+/);
  if (words.length > 3) return false;
  return words.every((w) => {
    const core = w.replace(/^[.'-]+|[.'-]+$/g, '');
    if (!/^[\p{L}][\p{L}'.-]*$/u.test(core) || core.length > 14) return false;
    if (core.length >= 2 && !/[aeiouyàáâãäåèéêëìíîïòóôõöùúûüýÿæøœ]/i.test(core)) return false;
    return !(core.length > 3 && core === core.toUpperCase() && /[A-Z]{4,}/.test(core));
  });
}

const ord = (n: number): string => { const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'th', 'th'][n % 10]; return `${n}${s}`; };
const pick = <T>(xs: T[], seed: number): T => xs[((seed % xs.length) + xs.length) % xs.length];

/** fills {driver} with the real name in the caption, and with the name or a generic phrase in the spoken line */
function fill(t: string, f: IntroFacts, beat: IntroBeat): IntroLine {
  const p = f.player, say = speakableName(p.name);
  const generic = `our driver in car ${p.carNumber}`;
  const base = t
    .replace(/\{circuit\}/g, f.circuit).replace(/\{tag\}/g, f.tag.toLowerCase()).replace(/\{laps\}/g, String(f.laps))
    .replace(/\{lapWord\}/g, f.laps === 1 ? 'lap' : 'laps').replace(/\{count\}/g, String(f.grid.length))
    .replace(/\{car\}/g, p.car).replace(/\{slot\}/g, ord(p.slot)).replace(/\{num\}/g, String(p.carNumber))
    .replace(/\{pole\}/g, f.grid[0]?.name ?? 'the pole sitter').replace(/\{poleCar\}/g, f.grid[0]?.car ?? '')
    .replace(/\{fact0\}/g, f.facts[0] ?? '').replace(/\{fact1\}/g, f.facts[1] ?? '').replace(/\{weather\}/g, f.weather ?? '');
  const caption = base.replace(/\{driver\}/g, p.name).replace(/\s+·\s+/g, ', ');
  const spoken = base.replace(/\{driver\}/g, say ? p.name : generic).replace(/\s+·\s+/g, ', ');
  return { beat, caption, spoken: spoken.charAt(0).toUpperCase() + spoken.slice(1) };
}

// ---------- the scripts ----------
// {weather} lines are only used when the weather is known; {pole} lines only when the player is not on pole.

const NEWS: Record<Exclude<IntroBeat, 'sky' | 'clouds' | 'scenic'>, string[]> = {
  open: [
    'Good afternoon and welcome to Apex Race Day, live from the {circuit}.',
    'It is race day at the {circuit}, and we are live on Apex Race Day.',
  ],
  track: [
    'The {tag}: {fact0}. {fact1}.',
    'Today it is {laps} {lapWord} of the {circuit}: {fact0}.',
  ],
  lineup: [
    '{count} cars on the grid today, and {pole} leads them away from pole in the {poleCar}.',
    'Here is your starting grid: {count} cars, with {pole} on pole.',
  ],
  hero: [
    'And all eyes on car {num}: {driver}, starting {slot} in the {car}.',
    'Starting {slot}, car {num}, {driver} in the {car}. Plenty of work to do from there.',
  ],
  filler: [
    'Conditions at the {circuit}: {weather}.',
    'The crews are making their final checks along the grid.',
    '{fact1}.',
  ],
  garage: [
    'We will be right back with the start. This is Apex Race Day.',
    'Down in pit lane, the crew of car {num} have done their work. Now it is up to {driver}. Stay with us.',
  ],
};

const RADIO: Record<Exclude<IntroBeat, 'sky' | 'clouds' | 'scenic'>, string[]> = {
  open: [
    'You are locked in to {station}, live from the {circuit}! {catch}',
    '{station}, coming to you from the {circuit}, and it is race time. {catch}',
  ],
  track: [
    'Here is what they are up against: {fact0}. {fact1}.',
    '{laps} {lapWord} of the {circuit} today. {fact0}.',
  ],
  lineup: [
    '{count} drivers lined up, and {pole} has the front spot in the {poleCar}.',
    'Let me run you down this grid: {count} cars, {pole} out front.',
  ],
  hero: [
    'And give it up for {driver}! Car {num}, the {car}, rolling off {slot}.',
    'Shout-out to {driver} in car {num}, the {car}, starting {slot}. Let us see what you have got!',
  ],
  filler: [
    'Out here at the {circuit} it is {weather}.',
    'The crowd is up, the engines are warm, and so is this studio.',
    '{fact1}.',
  ],
  garage: [
    'One more track before the lights, then it is all {driver}. Stay tuned to {station}!',
    'That is the call from the garage. {station} will see you at the start line!',
  ],
};

/** the full script for one intro; `seed` picks between the variants so two races in a row don't sound the same */
export function introLines(f: IntroFacts, host: IntroHost, seed = 0): Record<IntroBeat, IntroLine[]> {
  const set = f.format === 'circuit' ? NEWS : RADIO;
  const usable = (t: string): boolean => !(t.includes('{weather}') && !f.weather) && !(t.includes('{pole}') && f.player.slot === 1)
    && !(t.includes('{fact0}') && !f.facts[0]) && !(t.includes('{fact1}') && !f.facts[1]);
  const station = host.station === 'PLAJAH FM' ? 'Plajah FM' : host.station.charAt(0) + host.station.slice(1).toLowerCase();
  const one = (beat: Exclude<IntroBeat, 'sky' | 'clouds' | 'scenic'>, k: number): IntroLine | null => {
    const opts = set[beat].filter(usable);
    if (!opts.length) return null;
    const t = pick(opts, seed + k).replace(/\{station\}/g, station).replace(/\{catch\}/g, host.catchphrase ?? '').trim();
    return fill(t, f, beat);
  };
  const fillers = set.filler.filter(usable).map((t) => fill(t.replace(/\{station\}/g, station), f, 'filler'));
  const out: Record<IntroBeat, IntroLine[]> = { open: [], track: [], scenic: fillers.slice().reverse(), lineup: [], hero: [], filler: fillers, garage: [], sky: [], clouds: [] };
  for (const [i, b] of (['open', 'track', 'lineup', 'hero', 'garage'] as const).entries()) { const l = one(b, i); if (l) out[b].push(l); }
  if (/ironport|ironworks|harbor district|civic riverfront/i.test(f.circuit)) {
    out.open = [fill((host.kind === 'radio' ? station + ' is live in Ironport, the Motor City. ' : 'Welcome to Ironport, the Motor City. ') + 'Apex organizes the Festival and the Circuit Series.', f, 'open')];
    out.track = [fill('From the river docks to the assembly lines, generations of Ironport workers built the cars that put this city on the map.', f, 'track')];
  }
  // the courses with a story of their own: [the place the show opens in, the course in one sentence]
  const place = ([
    [/belle.?isle.*heritage/i, 'Belle Isle', 'This is the first layout ever run here: the short way round, inside the long course, on the same park roads.'],
    [/belle.?isle/i, 'Belle Isle', 'On Monday these are park roads again. This weekend they are walled in, from the Casino to the Scott Fountain and round by the Conservatory.'],
    [/vintner/i, "Vintner's Vale", 'The estate laid this track through its own vines: up to the blind crest at Press House, then down the Trellis Esses to the Cellar.'],
    [/strait.?point/i, 'Strait Point', 'Along the bluff beside the lake, up Signal Hill to the old light, and down the Plunge to Bluff Hairpin.'],
    [/fjordgate/i, 'Fjordgate', 'Miners cut this road to haul ore over the mountain. It climbs the Skywall to the summit, then falls along the gorge back to the fjord.'],
  ] as [RegExp, string, string][]).find((q) => q[0].test(f.circuit));
  if (place) {
    out.open = [fill((host.kind === 'radio' ? station + ' is live at ' + place[1] + '. ' : 'Welcome to ' + place[1] + '. ') + 'Apex organizes the Festival and the Circuit Series.', f, 'open')];
    out.track = [fill(place[2], f, 'track')];
  }
  if (/lumina/i.test(f.circuit)) {
    out.open = [fill((host.kind === 'radio' ? station + ' is live in Lumina Bay. ' : 'Welcome to Lumina Bay. ') + 'Apex organizes the Festival and the Circuit Series.', f, 'open')];
    out.track = [fill(/bridge/i.test(f.circuit)
      ? 'Tonight the race takes the Lumina Bay Bridge: Bayfront Drive, the upper deck across the bay, and back along the Corniche and the seawall.'
      : 'Tonight the streets of the city of lights are closed: down the seawall, through the towers of the downtown, and back to the bay.', f, 'track')];
  }
  return out;
}

