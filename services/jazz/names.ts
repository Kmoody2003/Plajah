// Channel 8.9 — invented bands, players and tune titles. No real people, bands, songs or venues
// (the same rule as the Opus venues): every name is assembled from period words.

import type { JazzStyleId } from './styles';

type Rng = () => number;
const pick = <T,>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length];

const FIRST = ['Clement', 'Ottilie', 'Rufus', 'Delphine', 'Amos', 'Josephine', 'Lucius', 'Hattie', 'Silas', 'Beatrice',
  'Augustin', 'Minnie', 'Cyril', 'Odessa', 'Wendell', 'Viola', 'Thaddeus', 'Lorraine', 'Ambrose', 'Estelle',
  'Percival', 'Mabel', 'Horace', 'Della', 'Ezra', 'Pearl', 'Lionel', 'Irma', 'Booker', 'Celestine'];
const LAST = ['Fontaine', 'Marchand', 'Pettiford', 'Lavalle', 'Whitcombe', 'Delacroix', 'Ashby', 'Broussard', 'Tillery',
  'Carrow', 'Beaumont', 'Gaspard', 'Hollins', 'Rideau', 'Sorrell', 'Vance-Holt', 'Merriweather', 'Castile', 'Darrow', 'Lemoyne'];
const NICK = ['“Slim”', '“Sugar”', '“Doc”', '“Kid”', '“Red”', '“Sweets”', '“Cap”', '“Lady”', '“Pops”', '“Dizzy Bell”'];

export function playerName(r: Rng): string {
  const nick = r() < 0.28 ? ` ${pick(r, NICK)}` : '';
  return `${pick(r, FIRST)}${nick} ${pick(r, LAST)}`;
}

const BAND: Record<JazzStyleId, (r: Rng, leader: string) => string> = {
  nola: (r) => `The ${pick(r, ['Crescent', 'Magnolia', 'Levee', 'Cypress', 'Bayou', 'Riverboat'])} ${pick(r, ['Stompers', 'Syncopators', 'Rhythm Kings', 'Jazz Band', 'Ramblers'])}`,
  'classic-blues': (r, l) => `${l.split(' ').slice(-1)[0]}’s ${pick(r, ['Blue Five', 'Jug Band', 'Tent Show Orchestra', 'Blues Serenaders'])}`,
  kc: (r) => `The ${pick(r, ['Bluff City', 'Twelfth Street', 'Prairie', 'Union Station', 'Riverside'])} ${pick(r, ['Rockets', 'Swingers', 'Riff Kings', 'Night Hawks', 'Eight'])}`,
  'big-band': (r, l) => `${l.replace(/ “[^”]+”/, '')} and ${pick(r, ['His Orchestra', 'Her Orchestra', 'the Starlight Sixteen', 'the Ballroom Kings', 'the Moonbeam Orchestra'])}`,
  broadway: (r) => `The ${pick(r, ['Marquee', 'Gaslight', 'Footlight', 'Curtain Call', 'Opening Night'])} Pit Orchestra`,
  bebop: (r, l) => `The ${l.split(' ').slice(-1)[0]} ${pick(r, ['Quintet', 'Five', 'Group', 'Messengers of Tempo'])}`,
  cool: (r, l) => `${l.split(' ').slice(-1)[0]} ${pick(r, ['Octet', 'Tentet', 'Quartet', 'Pacific Six'])}`,
  'hard-bop': (r, l) => `The ${l.split(' ').slice(-1)[0]} ${pick(r, ['Organ Trio', 'Messengers', 'Soul Quintet', 'Avenue Four'])}`,
  modal: (r, l) => `The ${l.split(' ').slice(-1)[0]} ${pick(r, ['Quartet', 'Sextet', 'Modal Five', 'Midtown Unit'])}`,
  bossa: (r, l) => `${l.split(' ').slice(-1)[0]} & ${pick(r, ['Bossa Quatro', 'Conjunto do Mar', 'Rio Quartet', 'Copacabana Trio'])}`,
  spiritual: (r, l) => `${l.split(' ').slice(-1)[0]} ${pick(r, ['Cosmic Ensemble', 'Arkestra', 'Astral Quartet', 'Dawn Collective'])}`,
  fusion: (r) => `${pick(r, ['Magnetic', 'Solar', 'Electric', 'Copper', 'Volt'])} ${pick(r, ['Circuit', 'Headwind', 'Syndicate', 'Pulse', 'Horizon'])}`,
  'modern-jazz': (r, l) => `${pick(r, [l.split(' ').slice(-1)[0], 'Southbank', 'Crown Heights', 'Velvet', 'Kinfolk'])} ${pick(r, ['Collective', 'Experiment', 'Trio', 'Ensemble', 'Project'])}`,
  'after-hours': (r) => `The ${pick(r, ['Velvet Room', 'Last Call', 'Midnight Lounge', 'Lantern Light'])} ${pick(r, ['Trio', 'Quartet', 'Players'])}`,
};

export function bandName(style: JazzStyleId, r: Rng, leader: string): string {
  return BAND[style](r, leader);
}

const T: Record<JazzStyleId, { a: string[]; b: string[]; shapes: Array<(a: string, b: string) => string> }> = {
  nola: {
    a: ['Levee', 'Magnolia', 'Riverboat', 'Crescent', 'Cypress', 'Gumbo', 'Mardi', 'Ferryboat', 'Parade', 'Bayou'],
    b: ['Stomp', 'Rag', 'Shuffle', 'Strut', 'Drag', 'Jubilee', 'Wobble', 'Two-Step', 'Romp', 'Shake'],
    shapes: [(a, b) => `${a} ${b}`, (a, b) => `${a} Street ${b}`, (a, b) => `Down at the ${a} ${b}`],
  },
  'classic-blues': {
    a: ['Lonesome', 'Midnight', 'Railroad', 'Lantern', 'Empty Pocket', 'Rainy Day', 'Lowdown', 'Long Road', 'Whistle Stop', 'Riverside'],
    b: ['Blues', 'Moan', 'Lament', 'Blues', 'Wail', 'Blues'],
    shapes: [(a, b) => `${a} ${b}`, (a, b) => `${a} Station ${b}`, (a) => `Goin’ Down ${a} Way`],
  },
  kc: {
    a: ['Twelfth Street', 'Bluff City', 'Prairie', 'Jump', 'Riff', 'Union', 'Stockyard', 'Wheatfield', 'Night Train', 'Boogie'],
    b: ['Jump', 'Riff', 'Shout', 'Ride', 'Romp', 'Express', 'Jamboree', 'Shuffle'],
    shapes: [(a, b) => `${a} ${b}`, (a, b) => `One More ${b} at ${a}`, (a, b) => `${b} for ${a}`],
  },
  'big-band': {
    a: ['Starlight', 'Moonbeam', 'Boulevard', 'Skyline', 'Ballroom', 'Satin', 'Silver', 'Penthouse', 'Rooftop', 'Pullman'],
    b: ['Swing', 'Serenade', 'Jump', 'Fling', 'Promenade', 'Holiday', 'Special', 'Rendezvous', 'Express', 'Stomp'],
    shapes: [(a, b) => `${a} ${b}`, (a, b) => `${b} at the ${a}`, (a, b) => `${a} ${b} No. ${1 + (a.length % 4)}`],
  },
  broadway: {
    a: ['Somebody', 'Tonight', 'Spring', 'You', 'The Corner of Tomorrow', 'Your Window', 'A Little Song', 'Lucky Stars', 'Main Street', 'The Moon'],
    b: ['Again', 'Was Made for Me', 'I Can’t Forget', 'Over Broadway', 'Is Calling', 'Says Hello', 'and Me', 'Comes True'],
    shapes: [(a, b) => `${a} ${b}`, (a) => `I’ll Meet You at ${a}`, (a) => `Whistle for ${a}`],
  },
  bebop: {
    a: ['Quasar', 'Fifty-Second', 'Overtone', 'Dime', 'Tritone', 'Flatted', 'Lexington', 'Bluebird', 'Ornithopter', 'Ozone'],
    b: ['Bop', 'Flight', 'Changes', 'Ride', 'Dance', 'Tempo', 'Shift', 'Fifth'],
    shapes: [(a, b) => `${a} ${b}`, (a, b) => `${b}-a-${a.toLowerCase()}`, (a) => `${a}ology`],
  },
  cool: {
    a: ['Pacific', 'Seabreeze', 'Gray Morning', 'Harbor', 'Driftwood', 'Low Tide', 'Fog', 'Palm', 'Twilight', 'Coastline'],
    b: ['Mood', 'Walk', 'Nocturne', 'Waltz for Nobody', 'Line', 'Light', 'Drift', 'Song'],
    shapes: [(a, b) => `${a} ${b}`, (a) => `Something About ${a}`, (a, b) => `${b} in ${a}`],
  },
  'hard-bop': {
    a: ['Blue Note', 'Sunday', 'Preacher', 'Sidewalk', 'Backbeat', 'Hammond', 'Midnight', 'Cornerstone', 'Avenue', 'Gravy'],
    b: ['Sermon', 'Strut', 'Groove', 'Message', 'Bounce', 'Shout', 'Shuffle', 'Cooker'],
    shapes: [(a, b) => `${a} ${b}`, (a) => `Song for the ${a}`, (a, b) => `The ${a} ${b}`],
  },
  modal: {
    a: ['Dorian', 'Maiden', 'Silver', 'Indigo', 'Quiet', 'Miles Away', 'Open Sky', 'Drift', 'Mirror', 'Horizon'],
    b: ['Sketches', 'Voyage', 'Impressions', 'Mode', 'Steps', 'Horizon', 'Meditation', 'Prelude'],
    shapes: [(a, b) => `${a} ${b}`, (a, b) => `${b} in ${a}`, (a) => `All ${a}`],
  },
  bossa: {
    a: ['Ipanema', 'Saudade', 'Corcovado', 'Verão', 'Brisa', 'Lagoa', 'Maré', 'Sol', 'Copacabana', 'Bossa'],
    b: ['Nova', 'Samba', 'Onda', 'Tarde', 'Vento', 'Serenata', 'Noite', 'Caminho'],
    shapes: [(a, b) => `${a} ${b}`, (a) => `Manhã de ${a}`, (a, b) => `${b} de ${a}`],
  },
  spiritual: {
    a: ['Astral', 'Sacred', 'Solar', 'A Love', 'Lotus', 'Equinox', 'Solstice', 'Pilgrimage', 'Ascension', 'Dawn'],
    b: ['Offering', 'Chant', 'Psalm', 'Hymn', 'Invocation', 'Radiance', 'Awakening', 'Suite'],
    shapes: [(a, b) => `${a} ${b}`, (a, b) => `Part I: ${a} ${b}`, (a) => `The ${a} Path`],
  },
  fusion: {
    a: ['Headhunter', 'Bitches', 'Chameleon', 'Electric', 'Thermometer', 'Turbine', 'Fretless', 'Skyway', 'Stratus', 'Ozone'],
    b: ['Funk', 'Circuit', 'Express', 'Weather', 'Glide', 'Drive', 'Vamp', 'Velocity'],
    shapes: [(a, b) => `${a} ${b}`, (a) => `${a} 74`, (a, b) => `${a} on the ${b}`],
  },
  'modern-jazz': {
    a: ['Black Radio', 'Southbank', 'Brooklyn', 'Kinfolk', 'Velvet', 'Amber', 'Rainy', 'Glass', 'Golden Hour', 'Still'],
    b: ['Session', 'Tape', 'Cipher', 'Vignette', 'Interlude', 'Movement', 'Groove', 'Reflection'],
    shapes: [(a, b) => `${a} ${b}`, (a) => `${a} (Live)`, (a, b) => `${b} for ${a}`],
  },
  'after-hours': {
    a: ['Last Call', 'Velvet', 'Two A.M.', 'Neon', 'Slow Dance', 'Candlelight', 'Lantern', 'Rain on the Glass', 'Satin Night', 'Closing Time'],
    b: ['Serenade', 'Groove', 'Glow', 'Lullaby', 'Ballad', 'Reverie'],
    shapes: [(a, b) => `${a} ${b}`, (a) => `${a}`, (a, b) => `${b} for ${a}`],
  },
};

export function tuneTitle(style: JazzStyleId, r: Rng): string {
  const t = T[style];
  return pick(r, t.shapes)(pick(r, t.a), pick(r, t.b));
}
