// The six Opus 8.4 hosts: who they are, what each one says, and who is on air when.
//
// Every line is a self-contained sentence recorded once per host and stitched at playback. What the card shows is
// the same list of lines the voice plays, so text and audio cannot drift. `text` is what is shown; `say` is what is
// recorded, given only where it differs (numbers, names the engine misreads). Changing a line's spoken words
// orphans its recording on purpose: it stays silent until that line is recorded again.

export interface HostLine {
  text: string;
  say?: string;
}

export const spokenOf = (l: HostLine): string => (l.say ?? l.text).replace(/Plajah/g, 'Plah-yah');

export interface OpusHost {
  id: string;
  name: string;
  /** Magnific / ElevenLabs voice the host is recorded with */
  voiceId: number;
  /** how the recording is directed */
  direction: string;
  openers: HostLine[];
  /** completes "…{place}." into a hall line, in this host's manner */
  hall: (place: string) => string;
  comingUp: HostLine[];
  applause: HostLine[];
  thatWas: HostLine[];
  closers: HostLine[];
  venueSwitch: HostLine[];
}

const L = (...texts: (string | HostLine)[]): HostLine[] => texts.map((t) => (typeof t === 'string' ? { text: t } : t));
const channel = (before: string, after = '.'): HostLine => ({
  text: `${before} Opus, Plajah channel 8.4${after}`,
  say: `${before} Opus, Plajah channel eight point four${after}`,
});

export const OPUS_HOSTS: readonly OpusHost[] = [
  {
    // warm storyteller
    id: 'clara', name: 'Clara Vance', voiceId: 298,
    direction: 'warm, unhurried classical radio storyteller',
    openers: L(
      channel('Good to have you with us. This is'),
      'Come in and settle down. There is a good seat waiting for you.',
      'Hello again. Let the day go quiet for a little while.',
    ),
    hall: (p) => `Welcome to our live television broadcast from ${p}.`,
    comingUp: L('Coming to our cameras next.', 'And now, a piece to keep you company.', 'Next, something I think you will hold on to.'),
    applause: L('Listen to that applause.', 'Such warm applause in the hall.', 'The applause says it before I can.'),
    thatWas: L('You have been listening to this.', 'That was a lovely one to share with you.'),
    closers: L('Stay close. There is more music on the way.', 'Take a breath with me. We carry on in a moment.', channel('You are at home with')),
    venueSwitch: L('Gather your coat. We are travelling to a new hall.', 'A new room is opening its doors to us.'),
  },
  {
    // curious scholar
    id: 'julian', name: 'Julian Ashby', voiceId: 350,
    direction: 'curious, thoughtful documentary narrator, full of quiet wonder',
    openers: L(
      channel('Welcome to'),
      'Here is a thought to start with: every performance is a small experiment.',
      'Hello. Lend me your ears, and notice what changes as you listen.',
    ),
    hall: (p) => `Our television broadcast comes to you tonight from ${p}.`,
    comingUp: L('Coming to our cameras next, a work that rewards attention.', 'Now, listen for how this one is built.', 'Next on the stand is this.'),
    applause: L('Well earned applause.', 'And there is the applause.', 'Applause, and rightly so.'),
    thatWas: L('What we just heard was this.', 'There is a great deal in that one.'),
    closers: L('Hold on to the part that surprised you.', 'There is more to discover shortly.', channel('This has been another discovery on')),
    venueSwitch: L('Now for a change of acoustics, which changes everything.', 'We move to a different hall. Notice how the room answers.'),
  },
  {
    // relaxed and intimate
    id: 'elena', name: 'Elena Marsh', voiceId: 258,
    direction: 'relaxed, intimate late evening presenter, soft and clear',
    openers: L(
      channel('Hi there. You have found'),
      'No hurry here. Just you and the music.',
      'Wherever you are, I am glad you stopped by.',
    ),
    hall: (p) => `You are watching live television from ${p}.`,
    comingUp: L('Coming to our cameras now.', 'This next one is easy to love.', 'Let this one wash over you.'),
    applause: L('Hear that applause.', 'Gentle now, through the applause.', 'Lovely applause tonight.'),
    thatWas: L('That was this one.', 'Mmm. That one stays with you.'),
    closers: L('Stay as long as you like.', 'I will be right here with the next one.', channel('Easy listening, the classical way, on')),
    venueSwitch: L('Let us wander somewhere new.', 'Time for a change of scene.'),
  },
  {
    // grand and theatrical
    id: 'theodore', name: 'Theodore Hale', voiceId: 597,
    direction: 'grand, theatrical master of ceremonies with rich gravitas',
    openers: L(
      channel('Ladies and gentlemen, welcome to'),
      'The lamps are low, the players are ready, and the hour is yours.',
      'Good friends, take your places.',
    ),
    hall: (p) => `Live on television, from the splendid stage of ${p}.`,
    comingUp: L('And coming to our cameras next, with great pleasure.', 'Prepare yourselves for this.', 'The stage now belongs to a masterpiece of the programme.'),
    applause: L('What magnificent applause!', 'The house rises in applause.', 'Applause, thunderous and deserved.'),
    thatWas: L('You have just witnessed this.', 'A triumph, was it not?'),
    closers: L('The curtain has not fallen yet.', 'Remain seated. Greatness continues.', channel('Only here, on')),
    venueSwitch: L('The company now moves to another great stage.', 'New walls, new echoes, new grandeur.'),
  },
  {
    // precise, formal, dry wit
    id: 'beatrice', name: 'Beatrice Langford', voiceId: 1118,
    direction: 'precise, formal British presenter with a dry wit',
    openers: L(
      channel('Good day. This is'),
      'Phones away, please. Or at least turned face down.',
      'Welcome. Coughing is permitted between pieces.',
    ),
    hall: (p) => `This is a live television broadcast from ${p}.`,
    comingUp: L('Coming to our cameras next.', 'We proceed, in good order, to the following.', 'Do pay attention to this one.'),
    applause: L('Polite applause would not do. This is the real thing.', 'The applause is entirely justified.', 'Applause, on cue.'),
    thatWas: L('That, for the record, was this.', 'Very satisfactorily done.'),
    closers: L('We shall continue shortly.', 'Do not wander far.', channel('You remain with', ', where standards are kept.')),
    venueSwitch: L('We are relocating. The orchestra has packed with commendable speed.', 'A change of venue is now in order.'),
  },
  {
    // friendly guide for newcomers
    id: 'marcus', name: 'Marcus Bell', voiceId: 990,
    direction: 'friendly, upbeat television presenter welcoming newcomers',
    openers: L(
      channel('Hey, welcome in to'),
      'New to this music? Perfect. You are in the right place.',
      'No homework needed. Just listen and see what you like.',
    ),
    hall: (p) => `We are live on television from ${p}.`,
    comingUp: L('Coming to our cameras next.', 'You might know this one already.', 'Give this next piece a try.'),
    applause: L('Big applause for the players.', 'You can feel that applause.', 'Join the applause at home if you like.'),
    thatWas: L('You just heard this.', 'How good was that?'),
    closers: L('Stick around, there is plenty more.', 'Found a favourite yet? Keep listening.', channel('Thanks for spending time with')),
    venueSwitch: L('Road trip! We are off to another hall.', 'Same channel, brand new view.'),
  },
];

export const HOST_SHIFT_MS = 2 * 3_600_000;

/** Hosts alternate every two hours; the day offset stops each one from owning the same hours every day. */
export function opusHostAt(nowMs: number): OpusHost {
  const shift = Math.floor(nowMs / HOST_SHIFT_MS);
  const day = Math.floor(nowMs / 86_400_000);
  return OPUS_HOSTS[(shift + day) % OPUS_HOSTS.length]!;
}

/** Concert halls as spoken inside each host's hall line. Keys are ConcertHallId. */
export const HALL_PLACES: Record<string, string> = {
  'orchestra-hall-detroit': 'historic Orchestra Hall in Iron Port',
  'musikverein-goldener-saal': 'the Amber Hall in Valmora',
  'suntory-vineyard-tokyo': 'the Cedar Terraces in Kiyora',
  'palais-garnier-paris': 'the Velvet Salon in Belcourte',
  'elbtower-glass-hamburg': 'the Tidewave Hall in Greywater Quay',
  'cathedral-nave-salzburg': 'the Abbey Nave in Saint Aurel',
  'hollywood-bowl-shell': 'the Halfmoon Shell in Solvara Hills',
  'tanglewood-shed-berkshires': 'the Timber Shed in Fernhollow',
  'verona-roman-arena': 'the Old Stone Ring in Castellume',
  'red-rocks-canyon': 'the Redrock Bowl in Ember Mesa',
  'sydney-harbor-pavilion': 'the Sail Pavilion in Pearlwater Bay',
  'waldbuhne-forest-berlin': 'the Forest Stage in Thornwald',
};

export interface WorkLines {
  name: HostLine;
  about: HostLine;
}

/** Piece names and facts, recorded separately from the host's own patter. Keys are masterwork ids. */
export const WORK_LINES: Record<string, WorkLines> = {
  'pd-mozart-k525': {
    name: { text: 'Mozart: Eine kleine Nachtmusik.' },
    about: { text: 'A sparkling serenade for strings, written in Vienna in 1787.', say: 'A sparkling serenade for strings, written in Vienna in seventeen eighty-seven.' },
  },
  'pd-beethoven-5': {
    name: { text: 'Beethoven: Symphony No. 5 in C minor.', say: 'Beethoven: Symphony number five, in C minor.' },
    about: { text: 'Four famous notes, and a whole symphony grows out of them.' },
  },
  'pd-bach-bwv1007': {
    name: { text: 'Bach: Cello Suite No. 1 in G major.', say: 'Bach: Cello Suite number one, in G major.' },
    about: { text: 'A single cello, suggesting many voices at once.' },
  },
  'pd-mozart-k550': {
    name: { text: 'Mozart: Symphony No. 40 in G minor.', say: 'Mozart: Symphony number forty, in G minor.' },
    about: { text: 'Urgent and restless, from the summer of 1788.', say: 'Urgent and restless, from the summer of seventeen eighty-eight.' },
  },
  'pd-beethoven-moonlight': {
    name: { text: 'Beethoven: the Moonlight Sonata.' },
    about: { text: 'Quiet rolling triplets for solo piano, in C sharp minor.' },
  },
  'pd-vivaldi-spring': {
    name: { text: 'Vivaldi: Spring, from The Four Seasons.' },
    about: { text: 'A solo violin plays the birds, with strings and harpsichord around it.' },
  },
  'pd-pachelbel-canon': {
    name: { text: 'Pachelbel: Canon in D major.' },
    about: { text: 'Three violins follow one another over a bass line that never stops circling.' },
  },
  'pd-chopin-op9-2': {
    name: { text: 'Chopin: Nocturne in E flat major.' },
    about: { text: 'The piano sings here, like a voice in a Paris drawing room.' },
  },
  'pd-bach-bwv846': {
    name: { text: 'Bach: Prelude No. 1, from The Well-Tempered Clavier.', say: 'Bach: Prelude number one, from The Well-Tempered Clavier.' },
    about: { text: 'Simple broken chords in C major, heard tonight on piano and harp.' },
  },
  'pd-debussy-clair-de-lune': {
    name: { text: 'Debussy: Clair de lune.' },
    about: { text: 'Moonlight in sound, from his Suite bergamasque.' },
  },
  'pd-beethoven-9-ode': {
    name: { text: 'Beethoven: Ode to Joy, from the Ninth Symphony.' },
    about: { text: 'It begins in a whisper from the cellos and ends with full orchestra and choir.' },
  },
  'pd-mozart-k622-adagio': {
    name: { text: 'Mozart: the Adagio from the Clarinet Concerto.' },
    about: { text: 'Written in 1791, the last year of his life.', say: 'Written in seventeen ninety-one, the last year of his life.' },
  },
  'pd-bach-air': {
    name: { text: 'Bach: the Air from the Third Orchestral Suite.' },
    about: { text: 'A long violin melody floating over a steady, stepping bass.' },
  },
  'pd-haydn-emperor': {
    name: { text: 'Haydn: the Emperor Quartet.' },
    about: { text: 'One hymn tune, handed in turn to each of the four players.' },
  },
  'pd-satie-gymnopedie-1': {
    name: { text: 'Satie: Gymnopédie No. 1.', say: 'Satie: Gymnopédie number one.' },
    about: { text: 'Plain, calm piano music from Paris in 1888.', say: 'Plain, calm piano music from Paris in eighteen eighty-eight.' },
  },
  'pd-beethoven-fur-elise': {
    name: { text: 'Beethoven: Für Elise.' },
    about: { text: 'A small, intimate piece in A minor that almost everyone knows.' },
  },
  'pd-mozart-k467-andante': {
    name: { text: 'Mozart: the Andante from Piano Concerto No. 21.', say: 'Mozart: the Andante from Piano Concerto number twenty-one.' },
    about: { text: 'The piano floats a long melody over plucked strings.' },
  },
  'pd-beethoven-emperor': {
    name: { text: 'Beethoven: the Emperor Concerto.' },
    about: { text: 'Hushed strings, then the piano answers, and leads straight into the finale.' },
  },
  'pd-rachmaninoff-pc2': {
    name: { text: 'Rachmaninoff: Piano Concerto No. 2.', say: 'Rachmaninoff: Piano Concerto number two.' },
    about: { text: 'It opens with tolling chords, like great bells, before the strings surge in.' },
  },
  'pd-chopin-prelude-15': {
    name: { text: 'Chopin: the Raindrop Prelude.' },
    about: { text: 'One repeated note falls like rain through a storm and out the other side.' },
  },
  'pd-rachmaninoff-op3-2': {
    name: { text: 'Rachmaninoff: Prelude in C sharp minor.' },
    about: { text: 'Written when he was nineteen, with deep chords that toll like bells.' },
  },
};

/** Works composed on the fly have new titles every time, so the voice names the kind and the screen names the title. */
export const GENERATED_LINES: Record<'symphony' | 'concerto' | 'premiere', WorkLines> = {
  symphony: {
    name: { text: 'An original symphony from the Opus orchestra.' },
    about: { text: 'It was composed for this broadcast. You will find its title on screen.' },
  },
  concerto: {
    name: { text: 'An original piano concerto from the Opus orchestra.' },
    about: { text: 'It was composed for this broadcast. You will find its title on screen.' },
  },
  premiere: {
    name: { text: 'A premiere composed for your viewing room.' },
    about: { text: 'No one has heard it before. Its title is on screen.' },
  },
};

/** Every line one host has to record. */
export function allLinesFor(host: OpusHost): HostLine[] {
  const lines = [
    ...host.openers,
    ...Object.values(HALL_PLACES).map((p) => ({ text: host.hall(p) })),
    ...host.comingUp, ...host.applause, ...host.thatWas, ...host.closers, ...host.venueSwitch,
    ...[...Object.values(WORK_LINES), ...Object.values(GENERATED_LINES)].flatMap((w) => [w.name, w.about]),
  ];
  return [...new Map(lines.map((l) => [spokenOf(l), l])).values()];
}
