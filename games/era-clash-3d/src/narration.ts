// The spoken script for Chapter I. Two voices:
//  · Narrator: the tale's teller. A Japanese woman, soft, wise and unhurried; warm, never theatrical.
//  · Haru: the Crimson Blade. A Japanese man about thirty; low, calm, few words; steel under courtesy.
// Each line's id is its clip name (public/games/era-clash/3d/assets/voice/<id>.mp3). The intro lines are the
// story card's own paragraphs (tale.ts), read aloud. New story text (not the tale's) is marked as proposed in
// docs/era-clash-3d-narration.md for Kenne to approve or rewrite; re-record a line after changing it here.
import { FALLING_PETAL } from './tale';

export interface Line { id: string; who: 'Narrator' | 'Haru'; text: string; /** a short fight call (may be dropped) */ bark?: boolean }

/**
 * The narrator is a person in the tale (proposed, docs/era-clash-3d-narration.md): Lord Takamine's daughter, who
 * kept his castle while he was at the war inland, and who sent for help by his hawk. She tells it years later.
 */
export const NARRATOR = {
  name: 'Sayo', full: 'Lady Sayo of Takamine', age: 17,
  father: 'Lord Takamine, lord of Otsu-no-ura, away inland with his army',
  hawk: { name: 'Hayate', kind: 'northern goshawk (ōtaka), her father\'s hunting hawk' },
  letter: 'one sheet of washi, folded small, sealed with the Takamine crest and tied to the hawk\'s jess',
  /** Kenne's canon (2026-12-13). Her brother fell in the raiders' first wave; she is now her father's only blood heir. */
  brother: 'her brother, killed in the first wave of the attack',
  heir: 'her father\'s only blood heir since her brother\'s death',
  /** Said in the tale: her father taught both his children to lead, and to think tactically in politics and in war. */
  schooling: 'leadership, politics and warfare, taught by her father to both his children',
  /** HIDDEN until later in the campaign: she is a skilled fighter, trained by her father. No line hints at it yet. */
  hidden: 'a skilled fighter, trained by her father (revealed later in the campaign)',
} as const;

const N = (id: string, text: string): Line => ({ id, who: 'Narrator', text });
const H = (id: string, text: string, bark = false): Line => ({ id, who: 'Haru', text, bark });
const ch1 = FALLING_PETAL.chapters[0];

const ALL: Line[] = [
  // ── the story card, read aloud ──
  N('n-intro-0', FALLING_PETAL.intro[0]),
  N('n-intro-1', FALLING_PETAL.intro[1]),
  N('n-ch1-0', ch1.story[0]),
  N('n-ch1-1', ch1.story[1]),

  // ── the opening (opening.ts): Sayo at the castle, the letter, the hawk, the coast, the ships, the boat ──
  N('n-open-castle', 'My name is Sayo. I was seventeen the spring the sea opened. My father, Lord Takamine, had taken his spears inland to the war, and left me his castle above the bay.'),
  N('n-open-letter', 'On the third night the fog came in, and the watch bell rang and did not stop. I wrote to him by one lamp. I did not write that I was afraid. I wrote how many ships, and where they beached, and what they burned.'),
  N('n-open-hawk', 'Hayate was his hawk, not mine. But she knew the way to him, and she would not wait for the dawn.'),
  N('n-open-coast', 'She flew the coast north, over the burning boats, over a fog that lay on the sea like a held breath.'),
  N('n-open-ships', 'Under the fog, more were coming. Long hulls, striped sails, men in fur and iron at the oars. They had been told our city was theirs.'),
  N('n-open-boat', 'My father could not turn an army. He sent three men in one small boat: his sword-arm, Haru, and the two strangers the sea had already given us. The war would be fought on the water first.'),

  // ── at sea: the fog, the three ships, the harbour (PROPOSED — docs/era-clash-3d-narration.md) ──
  N('n-sea-open', 'You came. My hawk found you, and you came. But the fog has come in with them: three wakō ships are feeling their way toward the harbour. Stop them on the water, Haru, before they reach the town.'),
  H('h-sea-open', 'Chen. Roland. Quiet oars. We find them in the fog, we board them, and we burn them.'),
  N('n-ship-sighted', 'There. A hull in the mist, and lanterns at her stern. They have not seen you yet.'),
  N('n-captain', 'The largest of them. Their captain’s ship. He will not give her up lightly.'),
  H('h-board', 'Up. Over the side.', true),
  H('h-fire', 'Let her burn.', true),
  N('n-ship-burn-1', 'One ship burns. Two more are somewhere in the grey.'),
  N('n-ship-burn-2', 'Two burn. The last will be the captain’s.'),
  N('n-ships-done', 'Three fires on the water. Now row for the harbour. Some of them were already ashore before the fog came in.'),
  N('n-fishers', 'Fishing boats in the fog, taken with their crews still aboard. The raiders mean to use them. Free them, if you can.'),
  H('h-freed-fisher', 'Take your boat home. Keep close to the shore.', true),
  N('n-fishers-done', 'Every fishing boat is free. The harbour will remember who brought them home.'),
  N('n-mist-lift', 'The mist thins. The quay, the warehouses, and raiders on the piers.'),
  H('h-land', 'Bring us in. Chen, take the steps. Roland, the pier.'),
  N('n-port-ship', 'One of their ships is already in, moored at the west pier. Burn her where she lies, and they have no way home.'),
  N('n-port-burnt', 'Their last ship burns at her mooring. The road runs north through the old forest to the Outer Wall, and the raiders have gone before you.'),
  N('n-hint-sea', 'Look for lanterns in the fog. Bring the boat alongside a hull, and board her.'),

  // ── the beach and the forest road ──
  N('n-beach', 'The tide brought them, and the tide will not take them back. First, the beach. Drive them into the sea, Haru.'),
  H('h-beach', 'Chen. Roland. With me. Not one of them reaches the road.'),
  N('n-road', 'The fleet burns behind you. The road runs north through the old forest, to the Outer Wall, and the raiders have gone before you.'),
  H('h-road', 'They are making for the city. We go through the trees, and we go fast.'),
  N('n-bridge', 'At the river, voices. A merchant and his family, and blades at their throats.'),
  H('h-bridge', 'Let them go. Your fight is with me.'),
  H('h-merchant', 'Keep to the road and go north to the wall. We will clear the way ahead of you.'),
  N('n-glade-rumor', 'The merchant’s wife remembers her grandmother’s pilgrim road. Past the river bridge, on the east side of the road, moss-grown lanterns lead into the trees, to a glade where a winged guardian keeps a spring. They say it shows the lost their way.'),
  N('n-camp', 'Smoke between the trees, away from the road. The raiders have made a camp in the forest. Burn it, and they have nowhere to fall back to.'),
  N('n-glade-near', 'The birds have gone quiet. Old stone lanterns, green with moss, lead away from the road.'),
  N('n-glade-find', 'In the glade stands a stone guardian with wings, his sword raised over a spring that has never run dry. Kneel, Haru, and drink.'),
  H('h-glade', 'I do not know your name, guardian. But I know a sentry when I see one. Lend me your sight.'),
  N('n-blessing', 'The water is cold as first snow. From now on, when the way is unclear, the petals will guide you. Call them, and follow.'),

  // ── the city ──
  N('n-wall', 'The Outer Wall. Beyond it, the city burns. The gatehouse must fall.'),
  H('h-wall', 'Otsu-no-ura. I swore to keep these streets. Today I keep that oath.'),
  N('n-market', 'The raiders hold the Grand Marketplace. Clear the square, and the people will find their courage.'),
  N('n-magistrate', 'Magistrate Kuroda holds the seal that opens the castle gate. Find him in the Samurai District, past the canal.'),
  N('n-deeds', 'The magistrate trusts deeds, not words. The city has many wounds. Heal two of them, and he will listen.'),
  N('n-seal', 'The seal is yours. The castle’s great gate waits at the end of the avenue.'),
  N('n-forecourt', 'The gate swings open. In the forecourt, the last of them stand their ground.'),
  N('n-castle', 'No banner flies over the keep. The road climbs the hill. Go, and see what the raiders left behind.'),
  N('n-temple', 'Below the castle, the temple bell is silent. Someone there saw what happened.'),
  N('n-act-end', 'Into the night, toward the mountain. The witch’s dawn is coming, and the Crimson Blade rides to meet it.'),

  // ── guidance, when the player has been a while without progress ──
  N('n-hint-lost', 'When the way is unclear, open the map, or follow the mark on the compass.'),
  N('n-hint-petals', 'Call the petals. They know the way.'),
  N('n-hint-shrine', 'Pilgrims once left the road past the river bridge, on the east side, where moss-grown lanterns lead into the trees.'),
  N('n-hint-block', 'Guard as the blow comes, not before. A perfect guard leaves a man open to the counter.'),
  N('n-hint-deeds', 'Look for the city’s wounds: the burning boats, the hidden children, the stolen strongbox, the signal fire on the hill.'),

  // ── Haru in the fight ──
  H('h-fight-1', 'Come, then.', true),
  H('h-fight-2', 'Stay behind me.', true),
  H('h-fight-3', 'Too slow.', true),
  H('h-low', 'Not yet. Not here.', true),
  H('h-clear', 'The way is clear. Keep moving.', true),
  H('h-super', 'Falling petal.', true),
  H('h-freed', 'You are free. Run for the castle road.', true),
  H('h-deed', 'One more wound bound.', true),
];

export const LINES: Record<string, Line> = Object.fromEntries(ALL.map((l) => [l.id, l]));
export const LINE_LIST = ALL;
/** The story card, in reading order. */
export const INTRO_IDS = ['n-intro-0', 'n-intro-1', 'n-ch1-0', 'n-ch1-1'];
/** The opening's lines, one per shot group, in order (opening.ts). */
export const OPENING_IDS = ['n-open-castle', 'n-open-letter', 'n-open-hawk', 'n-open-coast', 'n-open-ships', 'n-open-boat'];
