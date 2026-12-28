// Rhea Castellanos' lines for the race-day show. Each is a finished sentence, so every one can be recorded once and used for any driver: she says "our driver" and the caption
// shows the player's name and car number. Only things that are true of the race may be said: a line that depends on something (the weather, the grid slot, the course) says so in
// `when` or `course`, and a course line uses only what its briefing and its map say. A line's id is also its recording's file name.
import type { IntroFacts } from './introScript';

export type RheaBeat = 'open' | 'track' | 'lineup' | 'hero' | 'filler' | 'garage' | 'sky';
export interface RheaLine { id: string; beat: RheaBeat; text: string; course?: RegExp; when?: (f: IntroFacts) => boolean }

const slot = (f: IntroFacts): number => f.player.slot, field = (f: IntroFacts): number => f.grid.length;
const pole = (f: IntroFacts): boolean => slot(f) === 1, front = (f: IntroFacts): boolean => slot(f) === 2, last = (f: IntroFacts): boolean => field(f) > 2 && slot(f) === field(f);
const back = (f: IntroFacts): boolean => slot(f) > Math.ceil(field(f) / 2) && !last(f), middle = (f: IntroFacts): boolean => slot(f) > 2 && slot(f) <= Math.ceil(field(f) / 2);
const wx = (re: RegExp) => (f: IntroFacts): boolean => re.test(f.weather ?? '');
const wet = wx(/rain|storm|wet|shower|drizzle/i), fog = wx(/fog|mist/i), snow = wx(/snow/i), dry = wx(/clear|sun|fair|partly/i), grey = wx(/overcast|cloud/i);
const chasing = (f: IntroFacts): boolean => slot(f) > 1, oneLap = (f: IntroFacts): boolean => f.laps === 1, laps = (f: IntroFacts): boolean => f.laps > 1;

const L = (beat: RheaBeat, prefix: string, rows: (string | [string, (f: IntroFacts) => boolean])[], course?: RegExp): RheaLine[] =>
  rows.map((r, i) => ({ id: `${prefix}-${String(i + 1).padStart(2, '0')}`, beat, text: typeof r === 'string' ? r : r[0], when: typeof r === 'string' ? undefined : r[1], course }));
/** a course: how the show opens there, what the lap is, and what she adds while the grid waits */
const C = (key: string, course: RegExp, open: string[], track: string[], filler: string[]): RheaLine[] => [...L('open', `${key}-open`, open, course), ...L('track', `${key}-track`, track, course), ...L('filler', `${key}-more`, filler, course)];

export const RHEA_LINES: RheaLine[] = [
  // ---- any race ----
  ...L('open', 'open', [
    'Good afternoon and welcome to Apex Race Day. The grid is forming, and we are live.',
    'Hello again, everyone. This is Apex Race Day, and today somebody goes home with this one.',
    "Engines are warm, the track is ours, and you're right on time. This is Apex Race Day.",
    "From the start line, this is Apex Race Day. I'm Rhea Castellanos. Let's go racing.",
    "You can feel it from here. It's race day, and the grid is coming together behind me.",
    "Welcome in. I'm Rhea Castellanos, this is Apex Race Day, and there is a race to run.",
  ]),
  ...L('lineup', 'grid', [
    'Here they come. The whole field, drawn on the grid in light, and built where it stands.',
    'Watch the grid. Line by line, car by car, this field is taking shape.',
    'That glow is your starting grid. First the drawing, then the machine.',
    'From blueprint to bodywork, right there on the start line. This is your field today.',
    'Every car on this grid begins as a line of light. Here is how they line up.',
    'The pens are moving, and the grid is filling up. Take a look at who is out there.',
    ['Front to back, this is your grid, and it is the pole sitter everyone has to catch.', chasing],
    ['There is nobody ahead of car one on this grid today. That one is ours.', pole],
    'No two of these cars want the same thing from the first corner. Here is the order they take to it.',
    'The order was settled before today. The result was not. Here is your grid.',
  ]),
  ...L('hero', 'hero-pole', [
    ['On pole, our driver. Clear road ahead, and everybody else in the mirrors.', pole],
    ['The best seat on the grid belongs to our driver. Now it has to be defended.', pole],
    ['Nothing in front but the track. Our driver starts from pole.', pole],
  ]),
  ...L('hero', 'hero-front', [
    ['Our driver, on the front row. One good launch from the lead.', front],
    ['Second on the grid, our driver. Close enough to hear the pole sitter breathe.', front],
    ['Our driver has one car to beat to the first corner. Just the one.', front],
  ]),
  ...L('hero', 'hero-mid', [
    ['Our driver, right in the thick of it. The first corner is going to be busy.', middle],
    ['Cars ahead, cars behind, and our driver in between. Pick a lane and mean it.', middle],
    ['Our driver starts in striking distance. That is all anybody can ask for.', middle],
  ]),
  ...L('hero', 'hero-back', [
    ['Our driver has traffic to clear. Every pass from here is earned.', back],
    ['From the second half of the grid, our driver. The long way round to the front.', back],
    ['Our driver can see the whole field from there. The plan is to stop seeing it.', back],
  ]),
  ...L('hero', 'hero-last', [
    ['Last on the grid, our driver. The only way from here is forward.', last],
    ['Our driver starts at the very back. Nobody to defend from, and everybody to pass.', last],
    ['Every car on this grid is ahead of our driver. Count them, because that is the job.', last],
    ['Watch the back of the grid. Our driver has nothing to protect and a whole field to hunt.', last],
  ]),
  ...L('filler', 'wait', [
    'Out of light, into metal. The last of the bodywork is going on now.',
    'Look at the edge of that light as it moves down the car. In front of it, a drawing. Behind it, a race car.',
    'The crews are stepping back. When the grid clears, it is only the drivers and the lights.',
    'Cold brakes, cold tyres, first corner. The oldest trap in racing, and it still works.',
    'You do not win it at the first corner. You can certainly lose it there.',
    'Listen to the grid for a second. That is what we came for.',
    'Clean hands, patient feet. That is how you are still here at the finish.',
    'The gap you leave is the gap somebody takes. Remember that one.',
    ['This one is a single lap. There is no next time by.', oneLap],
    ['There are laps to use today. The clever ones will use all of them.', laps],
    ['Everybody behind the pole sitter is thinking about the same piece of road.', chasing],
    'Mirrors, brakes, exit. Say it three times and you are a racing driver.',
  ]),
  ...L('filler', 'wx-wet', [['It is wet out there. Smooth on the brakes, and gentle on the way out.', wet], ['Rain on the road. The dry line is a memory, so go and find the grip.', wet], ['Watch the spray. The car in front is about to become a cloud.', wet], ['Painted lines and rain do not mix. Keep the tyres off them.', wet]]),
  ...L('filler', 'wx-fog', [['The fog is down. You brake by memory today, not by sight.', fog], ['Not much to see out there. Trust the road you learned.', fog]]),
  ...L('filler', 'wx-snow', [['There is snow about. Whatever you thought the braking point was, it is earlier.', snow]]),
  ...L('filler', 'wx-dry', [['A dry track and a good sky. No excuses today.', dry], ['Dry road, clear view. This is going to be quick.', dry]]),
  ...L('filler', 'wx-grey', [['Cloud overhead, and a dry road for now. Keep one eye up.', grey]]),
  ...L('garage', 'pit', [
    'The work in pit lane is done. From here it belongs to our driver.',
    'The tools are down and the garage door is open. Next time you see me, we are racing.',
    "That's everything we can tell you. The rest, our driver has to show you.",
    'Pit lane has gone quiet. That only ever means one thing. Stay with us.',
  ]),
  ...L('sky', 'bye', ['Up we go. The start is next.', 'Eyes on the lights.', "Let's go racing.", 'This is Apex Race Day.']),

  // ---- the courses ----
  ...C('city', /ironport grand/i,
    ['Welcome to Ironport, the Motor City. Downtown is closed to traffic and open to racing.', 'Live from downtown Ironport, where the streets have been handed over to the Grand Circuit.', 'This is Ironport. They built the cars here. Today they race them past the front doors.'],
    ['Four point two kilometres, thirteen corners, and a wall beside every one of them.', 'The riverside straight is where you make your time. The hairpin at the end is where you give it back.', 'From the river it climbs to the crest at Campus Martius, forty-three metres above the lake, and then it drops.'],
    ['There is no run-off on this circuit. The city did not leave room for it.', 'Brake late at turn one if you like. The wall will be there either way.']),
  ...C('cliff', /cliff raceway/i,
    ['Welcome to the western bluff and the Great Lakes Cliff Raceway. The start is on the beach. It does not stay there.'],
    ['It starts at the water and it finishes a hundred and thirty-five metres above it. In between, switchbacks and a tunnel.', 'Out of the tunnel you get the whole lake at once. Do not look at it.'],
    ['The climb rewards patience. Hold the line, and let the hill do the arguing.']),
  ...C('rally', /pinewood/i,
    ['Welcome to the pines. No walls today, just trees, and they do not move either.', 'Live from the service park at Otter Creek, this is the Pinewood Rally Stage.'],
    ['Eleven kilometres of gravel and forest trail, with a creek to ford on the way.', 'Gravel, a ford, the lighthouse point, and a trail cut straight through the forest.'],
    ['Short on grip, long on speed. That is this stage in six words.', 'On gravel you turn before the corner. After the corner is too late.']),
  ...C('ironworks', /ironworks/i,
    ['This is the Ironworks, where Ironport goes to work. Today the shift is racing.', 'Live from the warehouse district, with the container port on one side and the freight yard on the other.'],
    ['Five point three kilometres and twenty turns: through the refinery, over the freight yard, and under the railway.', 'The harbour hairpin sits right on the river, and it is every bit as tight as it looks.'],
    ['Concrete on both sides, the whole way round. Bring the paint home if you can.']),
  ...C('harbor', /harbor district/i,
    ['Welcome to the harbour. The ships are in, the trucks are out, and the road is ours.', 'Live from the port of Ironport, where the freight can wait until we are finished.'],
    ['Up Harbor Boulevard to the breakwater, and then the whole length of Wharf Road beside the ships.', 'Four point nine kilometres of the port\'s own truck roads, and home through the terminal gates.'],
    ['Those ships are the biggest crowd we have had all season. They are very quiet.']),
  ...C('civic', /civic riverfront/i,
    ['Welcome to the riverfront. The opera, the museums, the beach, and a race through the middle of it.', 'Live from Riverwalk Drive, where the walls went up for the weekend.'],
    ['South past the marina, the opera and the beach, then back up Civic Boulevard and over the hill on Crown Avenue.', 'Five point six kilometres, anticlockwise, with palms on one side and concrete on the other.'],
    ['It is the prettiest street in the city. At this speed, it is mostly a blur.']),
  ...C('arts', /riverwalk arts/i,
    ['Welcome to the short course on the riverfront. It is small, and it is not gentle.', 'Live from the Riverwalk, where today\'s lap is over almost before I can describe it.'],
    ['Two point one kilometres and four corners. That is the whole lap, so none of them can go wrong.', 'Two long straights, four square corners, and back to the river on Amphitheatre Way.'],
    ['On a lap this short, one mistake is a quarter of your corners.']),
  ...C('lumina', /lumina night/i,
    ['Welcome to Lumina Bay, the city of lights, and tonight the lights are for us.', 'Live from the seawall in Lumina Bay, where the downtown is closed and the racing is open.'],
    ['Down the seawall on the Esplanade, round the Southgate hook, and in among the towers of the downtown.', 'Four point eight kilometres, eight corners, and glass on every side of you.'],
    ['Reflections in the windows, headlights in the mirrors. Trust the road and ignore the rest.']),
  ...C('bridge', /lumina bay bridge/i,
    ['Welcome to Lumina Bay. Tonight we are taking the bridge.', 'Live from Bayfront Drive, with the lit deck of the Lumina Bay Bridge waiting for us.'],
    ['Along Bayfront Drive, over the bay on the upper deck, and home by the Corniche and the seawall.', 'Eight point four kilometres, and a good part of it has nothing underneath but water.'],
    ['Up on the deck there is no scenery to brake by. Pick your marker early.']),
  ...C('superior', /superior range/i,
    ['Welcome to the Superior Range. Twenty-three kilometres, one lap, and a mountain in the middle.', 'Live from the cliff highway, where the road goes north and does not come back the easy way.'],
    ['North over the three fjord bridges, then home across Glacier Pass, four hundred and thirty metres up.', 'Fast and open on the coast. Tight and steep on the pass. You need a car that can do both.'],
    ['Save something for the descent. The forest at the bottom arrives quickly.']),
  ...C('escarpment', /escarpment/i,
    ['Welcome to the Escarpment. That cliff behind the grid is not the view. It is the course.', 'Live from the finger lakes, at the foot of the climb they call the Stair.'],
    ['Six legs and five hairpins up the cliff face, then east along the crest with the whole country below.', 'Up the Stair, over a hundred-and-twenty-metre viaduct, and down the eastern gap to the lake.'],
    ['Climb hard. Then hold your nerve, because the skyline does not have a run-off.']),
  ...C('isle-short', /belle.?isle.*heritage/i,
    ['Welcome to Belle Isle, and to the first layout ever run here.'],
    ['This is the short way round, inside the long course, on the same park roads.'],
    ['Short lap, park roads, no time to settle. It has always been like this here.']),
  ...C('isle', /belle.?isle(?!.*heritage)/i,
    ['Welcome to Belle Isle. On Monday these are park roads again.', 'Live from Belle Isle, where the park has put its walls up for the weekend.'],
    ['From the Casino to the Scott Fountain, and round by the Conservatory, with walls the whole way.'],
    ['Somebody will picnic on this corner on Monday. Today, I would not.']),
  ...C('vintner', /vintner/i,
    ["Welcome to Vintner's Vale, where the track was laid through the vines.", 'Live from the estate, with the vines in rows and the cars in rows in front of them.'],
    ['Up to the blind crest at Press House, then down the Trellis Esses to the Cellar.'],
    ['You cannot see over Press House. You have to know what is there before you get there.']),
  ...C('strait', /strait.?point/i,
    ['Welcome to Strait Point, on the bluff beside the lake.', 'Live from Strait Point, with the old light up on Signal Hill keeping watch.'],
    ['Along the bluff, up Signal Hill to the old light, and down the Plunge to Bluff Hairpin.'],
    ['They named it the Plunge for a reason. Brake before you agree with them.']),
  ...C('fjord', /fjordgate/i,
    ['Welcome to Fjordgate. Miners cut this road, and we are going to race on it.', 'Live from the fjord, at the foot of the Skywall.'],
    ['It climbs the Skywall to the summit, then falls along the gorge all the way back to the fjord.'],
    ['This road was made to haul ore over a mountain. It was never meant to be quick. Watch.']),
];

/** every line that is true of this race, for a beat; a course's own lines come first */
export function rheaFor(beat: RheaBeat, f: IntroFacts): RheaLine[] {
  const ok = RHEA_LINES.filter((l) => l.beat === beat && (!l.when || l.when(f)) && (!l.course || l.course.test(f.circuit)));
  return [...ok.filter((l) => l.course), ...ok.filter((l) => !l.course)];
}

const SAID = 'apex.rhea.said', KEEP = 90;
type Store = Pick<Storage, 'getItem' | 'setItem'> | null | undefined;
export function rheaSaid(store: Store): string[] { try { const a = JSON.parse(store?.getItem(SAID) ?? '[]') as unknown; return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } }
export function markRheaSaid(ids: string[], store: Store): void { try { store?.setItem(SAID, JSON.stringify([...rheaSaid(store).filter((x) => !ids.includes(x)), ...ids].slice(-KEEP))); } catch { /* storage blocked: she may repeat herself */ } }
/** `n` lines from `from`, those not said lately first, the longest ago after them; `random` settles ties */
export function freshest<T extends { id: string }>(from: T[], n: number, said: string[], random: () => number): T[] {
  return from.map((l) => ({ l, k: said.lastIndexOf(l.id), r: random() })).sort((a, b) => a.k - b.k || a.r - b.r).slice(0, n).map((x) => x.l);
}
/** what the screen shows for a line: the player's own name and number where she says "our driver" */
export function lineCaption(text: string, name: string, carNumber: number): string {
  return text.replace('the crew of our driver', `the crew of car ${carNumber}`).replace(/\b(o)ur driver\b(,?)/i, (_m, o: string, comma: string) => `${name}, car ${carNumber}${comma || o === 'O' ? ',' : ''}`);
}
/** about how long a line takes to say (or read), where there is no recording to measure */
export const sayingSec = (text: string): number => Math.max(2.2, text.split(/\s+/).length / 2.7 + 0.5);
