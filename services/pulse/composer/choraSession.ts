import { playerForRole, type BandRole, type PersonaTraits } from '../../melos/beats/band/roster';
import type { GuestMusician } from './influences';
import type { PulseSeatId } from '../algorithms';
import type { SeatRecipe } from '../styles';

type Chair = { id: string; name: string; persona: string; traits: PersonaTraits };
export type PulseSession = Record<Exclude<PulseSeatId, 'guest'> | 'drums' | 'percussion', Chair>;

function roleFor({ engine, preset }: SeatRecipe): BandRole {
  const sound = engine + ' ' + preset.toLowerCase();
  if (/sax/.test(sound)) return 'sax';
  if (/flute|clarinet|oboe|aulos/.test(sound)) return 'woodwinds';
  if (/ensemble|strings|quartet|orchestra/.test(sound)) return 'orchestra';
  if (/cello/.test(sound)) return 'cello';
  if (/violin|fiddle|arco/.test(sound)) return 'violin';
  if (/cornu|brass|trumpet/.test(sound)) return 'trumpet';
  if (/guitar|strat|fulgur/.test(sound)) return 'guitar';
  if (/organ|hammond|b3-/.test(sound)) return 'organ';
  if (/clavis|elektra|piano|rhodes|wurli/.test(sound)) return 'piano';
  return 'synth';
}

// Each musician has a stable personality for the entire take, even across seat changes.
export function castSession(seed: number, style: string, seats: Record<PulseSeatId, SeatRecipe>, guests: GuestMusician[]): PulseSession {
  const genre = /neo-soul/.test(style) ? 'neosoul' : /afro/.test(style) ? 'afrobeat'
    : /funk|disco/.test(style) ? 'funk' : /house/.test(style) ? 'house' : style;
  function cast(role: BandRole): Chair {
    const player = playerForRole(role);
    const booked = guests.find(g => g.player.id === player.id);
    const matches = player.personas.filter(p => p.affinity.genres?.includes(genre));
    const pool = [...player.personas, ...matches, ...matches];
    let hash = seed;
    for (const ch of player.id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    const persona = booked?.persona ?? pool[((hash ^ (hash >>> 16)) >>> 0) % pool.length];
    return { id: player.id, name: player.name, persona: persona.name, traits: persona.traits };
  }
  return {
    drums: cast('drums'), percussion: cast('percussion'), bass: cast('bass'),
    keys: cast(roleFor(seats.keys)), harmony: cast(roleFor(seats.harmony)),
    lead: cast(roleFor(seats.lead)), pad: cast(roleFor(seats.pad)), unique: cast(roleFor(seats.unique)),
  };
}
