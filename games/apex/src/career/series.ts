// Apex Career (the motorsport half of the game): the drivers, teams and championships the player races through. Pure data.
// Every name here is invented. The circuits are the game's own closed circuits; laps are set per round so a race runs ~8 to 20 minutes.

export type RivalStyle = 'clean' | 'aggressive' | 'qualifier' | 'racecraft' | 'wet';
export interface Rival { id: string; name: string; short: string; nation: string; team: string; paint: number; pace: number; style: RivalStyle; bio: string }

/** the career grid: sixteen drivers who race the player season after season. `pace` 0..1 is raw speed; the series lifts everyone (tier). */
export const RIVALS: Rival[] = [
  { id: 'halloran', name: 'Ines Halloran', short: 'I. Halloran', nation: 'IRL', team: 'halcyon', paint: 0xd92b2b, pace: 0.95, style: 'racecraft', bio: 'Three-time Apex champion. Never the fastest over one lap, almost never beaten over twenty.' },
  { id: 'brandt', name: 'Teodor Brandt', short: 'T. Brandt', nation: 'GER', team: 'kestrel', paint: 0x1e6bd6, pace: 0.93, style: 'qualifier', bio: 'Kestrel\'s factory driver. Lives on pole and hates traffic.' },
  { id: 'okafor', name: 'Amara Okafor', short: 'A. Okafor', nation: 'NGA', team: 'lumina', paint: 0xf0b429, pace: 0.89, style: 'clean', bio: 'The tidiest driver on the grid: no penalties in four seasons.' },
  { id: 'morioka', name: 'Kenji Morioka', short: 'K. Morioka', nation: 'JPN', team: 'superior', paint: 0x22a861, pace: 0.86, style: 'wet', bio: 'Mountain specialist. Give him rain on the Escarpment and he is untouchable.' },
  { id: 'ferrandiz', name: 'Lucía Ferrandiz', short: 'L. Ferrandiz', nation: 'ESP', team: 'chora', paint: 0xe66a19, pace: 0.83, style: 'aggressive', bio: 'Brakes later than anyone and apologises to no one.' },
  { id: 'sokolov', name: 'Dmitri Sokolov', short: 'D. Sokolov', nation: 'EST', team: 'halcyon', paint: 0x7b3fe4, pace: 0.79, style: 'racecraft', bio: 'Halloran\'s team-mate and the paddock\'s best tyre manager.' },
  { id: 'raman', name: 'Priya Raman', short: 'P. Raman', nation: 'IND', team: 'riverfront', paint: 0x0ea5e9, pace: 0.76, style: 'clean', bio: 'Engineer turned racer. Sets the car up herself.' },
  { id: 'rhys', name: 'Callum Rhys', short: 'C. Rhys', nation: 'WAL', team: 'ironport', paint: 0xec4899, pace: 0.72, style: 'aggressive', bio: 'Came up through Ironport club racing. Loud, quick, crashes a lot.' },
  { id: 'haddad', name: 'Noor Haddad', short: 'N. Haddad', nation: 'LBN', team: 'lumina', paint: 0x14b8a6, pace: 0.69, style: 'qualifier', bio: 'One-lap pace to spare; still learning to race wheel to wheel.' },
  { id: 'rautio', name: 'Felix Rautio', short: 'F. Rautio', nation: 'FIN', team: 'superior', paint: 0x94a3b8, pace: 0.65, style: 'wet', bio: 'Rally kid on tarmac. Happiest when nobody else has grip.' },
  { id: 'costa', name: 'Mariana Costa', short: 'M. Costa', nation: 'BRA', team: 'bluelantern', paint: 0x84cc16, pace: 0.61, style: 'racecraft', bio: 'Blue Lantern Racing\'s lead driver and its loudest fan of the house band.' },
  { id: 'whitaker', name: 'Jonah Whitaker', short: 'J. Whitaker', nation: 'USA', team: 'ironport', paint: 0xf97316, pace: 0.57, style: 'clean', bio: 'Ironport born. Works at his family\'s body shop between rounds.' },
  { id: 'tupou', name: 'Sione Tupou', short: 'S. Tupou', nation: 'TON', team: 'riverfront', paint: 0x6366f1, pace: 0.52, style: 'aggressive', bio: 'Former rugby player. Takes the inside line and keeps it.' },
  { id: 'kowalczyk', name: 'Hana Kowalczyk', short: 'H. Kowalczyk', nation: 'POL', team: 'chora', paint: 0xfacc15, pace: 0.47, style: 'qualifier', bio: 'Sim racer who won her seat online. Unbelievably consistent.' },
  { id: 'dumont', name: 'Rafael Dumont', short: 'R. Dumont', nation: 'FRA', team: 'bluelantern', paint: 0x0f766e, pace: 0.42, style: 'clean', bio: 'Gentleman racer and the paddock\'s best cook.' },
  { id: 'greaves', name: 'Tamsin Greaves', short: 'T. Greaves', nation: 'ENG', team: 'privateer', paint: 0xbe123c, pace: 0.37, style: 'aggressive', bio: 'Runs her own car out of a trailer. Everyone\'s favourite underdog.' },
];
export const RIVAL_BY_ID: Record<string, Rival> = Object.fromEntries(RIVALS.map((r) => [r.id, r]));

export interface Team { id: string; name: string; base: string; color: string; tier: number; salary: number; bio: string }
/** teams that sign the player. `tier`: the first series they run in; `salary`: credits per round started (paid straight to the player). */
export const TEAMS: Team[] = [
  { id: 'ironport', name: 'Ironport Motor Club', base: 'Downtown Ironport', color: '#ff8c00', tier: 1, salary: 600, bio: 'The club that runs half of the city\'s amateur racing. Pays your entry and a little more.' },
  { id: 'bluelantern', name: 'Blue Lantern Racing', base: 'The Blue Cellar, Ironport', color: '#4f7cff', tier: 1, salary: 750, bio: 'Backed by the jazz channel. Their cars wear the lantern; their drivers get free seats at the club.' },
  { id: 'riverfront', name: 'Riverfront Racing', base: 'Civic Riverfront', color: '#e8b04a', tier: 2, salary: 1100, bio: 'A touring-car outfit with a long memory and a short temper.' },
  { id: 'chora', name: 'Chora Fest Racing', base: 'Halcyon Shores', color: '#ff2d9a', tier: 2, salary: 1300, bio: 'The festival\'s own team. Every podium is played on Plajah FM.' },
  { id: 'lumina', name: 'Lumina Bay Motorsport', base: 'Lumina Bay', color: '#00daf3', tier: 3, salary: 2000, bio: 'A GT team with a glass workshop on the quay and very high standards.' },
  { id: 'superior', name: 'Superior Peak Racing', base: 'Superior Range', color: '#7fd1ff', tier: 4, salary: 3000, bio: 'Mountain endurance specialists. Long days, cold mornings, big results.' },
  { id: 'halcyon', name: 'Halcyon Works', base: 'Port Halcyon', color: '#d0bcff', tier: 4, salary: 3600, bio: 'The champions\' team. They only call the best.' },
  { id: 'kestrel', name: 'Kestrel Factory Team', base: 'Kestrel, Ironport', color: '#ffffff', tier: 5, salary: 5000, bio: 'The manufacturer\'s own works team, built round the Sovereign GT-R.' },
];
export const TEAM_BY_ID: Record<string, Team> = Object.fromEntries(TEAMS.map((t) => [t.id, t]));

export interface Round { circuit: string; laps: number }
export interface LicenceTest { name: string; circuit: string; /** best lap must reach this medal (time vs the circuit's ideal-line par) */ medal: 'bronze' | 'silver' | 'gold'; maxHits: number }
export interface Series {
  id: string; name: string; tier: number; color: string; blurb: string;
  /** the entry car's PI must be in [minPi, maxPi] */
  minPi: number; maxPi: number;
  licence: LicenceTest;
  rounds: Round[];
  /** credits to enter as a privateer (a contracted team pays it) */
  entry: number;
  /** prize money by finishing position, P1 first */
  prize: number[];
  champBonus: number;
}

export const CIRCUIT_NAMES: Record<string, string> = {
  ironport_grand_circuit: 'Ironport Grand Circuit',
  great_lakes_cliff_raceway: 'Great Lakes Cliff Raceway',
  ironworks_industrial_circuit: 'Ironworks Industrial Circuit',
  harbor_district_circuit: 'Harbor District Circuit',
  civic_riverfront_circuit: 'Civic Riverfront Circuit',
  riverwalk_arts_short_course: 'Riverwalk Arts Short Course',
  superior_range_circuit: 'Superior Range Circuit',
  escarpment_circuit: 'Escarpment Circuit',
  pinewood_rally_stage: 'Pinewood Rally Stage',
  lumina_night_street_circuit: 'Lumina Night Street Circuit',
  lumina_bay_bridge_loop: 'Lumina Bay Bridge Loop',
  belle_isle_street_circuit: 'Belle Isle Street Circuit',
  belle_isle_heritage_course: 'Belle Isle Heritage Course',
  vintners_vale_circuit: 'Vintner\'s Vale Circuit',
  strait_point_circuit: 'Strait Point Circuit',
  fjordgate_ring: 'Fjordgate Ring',
};

const prize = (p1: number): number[] => [1, 0.7, 0.55, 0.42, 0.34, 0.28, 0.23, 0.19, 0.16, 0.13, 0.1, 0.08].map((k) => Math.round((p1 * k) / 50) * 50);

export const SERIES: Series[] = [
  {
    id: 'club', name: 'Ironport Club Cup', tier: 1, color: '#7bd88f', minPi: 100, maxPi: 599, entry: 1500, prize: prize(4000), champBonus: 8000,
    blurb: 'Classes D and C on the city\'s street courses. Where everybody starts.',
    licence: { name: 'Club Licence', circuit: 'riverwalk_arts_short_course', medal: 'bronze', maxHits: 4 },
    rounds: [{ circuit: 'riverwalk_arts_short_course', laps: 6 }, { circuit: 'civic_riverfront_circuit', laps: 3 }, { circuit: 'harbor_district_circuit', laps: 3 }, { circuit: 'ironworks_industrial_circuit', laps: 3 }],
  },
  {
    id: 'touring', name: 'Forth Touring Championship', tier: 2, color: '#4cc9f0', minPi: 500, maxPi: 699, entry: 4000, prize: prize(7000), champBonus: 15000,
    blurb: 'Class B touring cars, door to door. Six rounds: five in the city and a finale among the lagoons of Belle Isle.',
    licence: { name: 'National Licence', circuit: 'harbor_district_circuit', medal: 'silver', maxHits: 3 },
    rounds: [{ circuit: 'ironport_grand_circuit', laps: 4 }, { circuit: 'harbor_district_circuit', laps: 3 }, { circuit: 'civic_riverfront_circuit', laps: 3 }, { circuit: 'ironworks_industrial_circuit', laps: 3 }, { circuit: 'riverwalk_arts_short_course', laps: 8 },
      { circuit: 'belle_isle_heritage_course', laps: 5 }],   // (new rounds go last: seasons under way keep their round numbers)
  },
  {
    id: 'gt', name: 'GT National', tier: 3, color: '#ffd166', minPi: 600, maxPi: 799, entry: 9000, prize: prize(12000), champBonus: 30000,
    blurb: 'Class A GT cars. The championship leaves the city for the cliff and the Escarpment, goes under the lights of Lumina Bay, and finishes on Belle Isle.',
    licence: { name: 'GT Licence', circuit: 'great_lakes_cliff_raceway', medal: 'silver', maxHits: 2 },
    rounds: [{ circuit: 'great_lakes_cliff_raceway', laps: 2 }, { circuit: 'ironport_grand_circuit', laps: 4 }, { circuit: 'ironworks_industrial_circuit', laps: 3 }, { circuit: 'escarpment_circuit', laps: 1 }, { circuit: 'harbor_district_circuit', laps: 3 }, { circuit: 'civic_riverfront_circuit', laps: 3 },
      { circuit: 'lumina_bay_bridge_loop', laps: 2 }, { circuit: 'lumina_night_street_circuit', laps: 4 },
      { circuit: 'vintners_vale_circuit', laps: 4 }, { circuit: 'strait_point_circuit', laps: 4 }, { circuit: 'belle_isle_street_circuit', laps: 5 }],   // Lumina last (12-22): seasons under way keep their round numbers
  },
  {
    id: 'endurance', name: 'Mountain Endurance Series', tier: 4, color: '#ff9f1c', minPi: 700, maxPi: 899, entry: 16000, prize: prize(20000), champBonus: 50000,
    blurb: 'Class S1, long races in the mountains. Brakes, tyres and patience.',
    licence: { name: 'Endurance Licence', circuit: 'escarpment_circuit', medal: 'silver', maxHits: 2 },
    rounds: [{ circuit: 'great_lakes_cliff_raceway', laps: 4 }, { circuit: 'escarpment_circuit', laps: 2 }, { circuit: 'superior_range_circuit', laps: 1 }, { circuit: 'ironport_grand_circuit', laps: 8 }, { circuit: 'fjordgate_ring', laps: 3 }, { circuit: 'strait_point_circuit', laps: 8 }],
  },
  {
    id: 'apex', name: 'Apex Championship', tier: 5, color: '#ff5d73', minPi: 800, maxPi: 989, entry: 30000, prize: prize(40000), champBonus: 120000,
    blurb: 'Class S2. Fourteen rounds, every great circuit in Forth America. The title the game is named for.',
    licence: { name: 'Apex Super Licence', circuit: 'superior_range_circuit', medal: 'gold', maxHits: 1 },
    rounds: [{ circuit: 'ironport_grand_circuit', laps: 5 }, { circuit: 'great_lakes_cliff_raceway', laps: 3 }, { circuit: 'ironworks_industrial_circuit', laps: 4 }, { circuit: 'harbor_district_circuit', laps: 4 }, { circuit: 'escarpment_circuit', laps: 2 }, { circuit: 'civic_riverfront_circuit', laps: 4 }, { circuit: 'riverwalk_arts_short_course', laps: 10 }, { circuit: 'superior_range_circuit', laps: 1 },
      { circuit: 'lumina_bay_bridge_loop', laps: 3 }, { circuit: 'lumina_night_street_circuit', laps: 5 },
      { circuit: 'vintners_vale_circuit', laps: 5 }, { circuit: 'strait_point_circuit', laps: 5 }, { circuit: 'belle_isle_street_circuit', laps: 6 }, { circuit: 'fjordgate_ring', laps: 2 }],
  },
];
export const SERIES_BY_ID: Record<string, Series> = Object.fromEntries(SERIES.map((s) => [s.id, s]));

/** championship points, P1 first; P11 and lower score nothing */
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
/** grid size of a career race (11 rivals + the player); a lean race view puts only some of them on track and the rest are simulated */
export const FIELD = 12;
