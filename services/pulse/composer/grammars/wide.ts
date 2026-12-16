// Genre grammars for the wider palette (services/pulse/stylesWide.ts).
//
// Club genres (dark house, tribal techno) keep the club form: intro, build, drop, breakdown, drop,
// outro. Everything else is written as a song, with the section kinds the arranger already knows:
//   intro → 'intro', verse → 'groove', pre-chorus → 'build', chorus → 'drop', bridge → 'breakdown'
// (the listener's own section lands on the bridge), outro → 'outro'. Jazz reads the same shape as
// head, solos, shout chorus, head out.
//
// Lanes read like a drum machine: x = full hit, 1–9 = velocity 0.1–0.9, '.' = rest; 16 steps = one
// bar, 32 = a two-bar loop. Triplet swing (`swing8`) moves the off-beat 8ths late for jazz, shuffles
// and boom-bap.

import type { FillId, GenreGrammar, GrooveTemplate, LayerMode, PhraseSpec, SectionSpec } from '../grammar';

type L = Partial<Record<'kick' | 'backbeat' | 'hats' | 'perc' | 'ride' | 'bass' | 'chords' | 'pad' | 'lead', LayerMode>>;

const ALL_DRUMS: L = { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', ride: 'on' };

interface SongShape {
  verse: string;
  chorus: string;
  thin: string;
  /** Groove for the pre-chorus (defaults to the verse). */
  pre?: string;
  /** Bridge groove (defaults to thin). */
  bridge?: string;
  /** Labels, for jazz. */
  labels?: Partial<Record<'intro' | 'verse' | 'pre' | 'chorus' | 'bridge' | 'final' | 'outro', string>>;
  verseLead?: LayerMode;
  verseFill?: FillId;
  chorusFill?: FillId;
  preFill?: FillId;
  /** Pad under the verses too (R&B, neo-soul). */
  versePad?: boolean;
  /** Pre-chorus drums: 'roll' builds a snare roll (pop), 'on' keeps the groove (jazz, soul). */
  preBackbeat?: LayerMode;
}

/** Verse / pre-chorus / chorus / bridge, 112 bars before fitting (fitForm trims to the slot). */
function songForm(s: SongShape): SectionSpec[] {
  const lb = s.labels ?? {};
  const verse = (n: number): PhraseSpec => ({
    bars: 8, groove: s.verse,
    layers: { ...ALL_DRUMS, ride: 'off', bass: 'on', chords: 'on', pad: s.versePad ? 'on' : 'off', lead: s.verseLead ?? 'answer' },
    fill: n === 1 ? (s.verseFill ?? 'snareFlam') : 'none',
  });
  const pre = (): PhraseSpec => ({
    bars: 8, groove: s.pre ?? s.verse,
    layers: { kick: 'on', backbeat: s.preBackbeat ?? 'on', hats: 'on', perc: 'on', bass: 'on', chords: 'rising', pad: 'on', lead: 'tease' },
    fill: s.preFill ?? 'snare16', reverseCrashAtEnd: true,
  });
  const chorus = (last: boolean, octave = false): PhraseSpec => ({
    bars: 8, groove: s.chorus, crash: true, // every chorus phrase opens on a crash, so a trimmed one-phrase chorus keeps it
    layers: { ...ALL_DRUMS, bass: 'on', chords: 'on', pad: 'on', lead: octave ? 'octave' : 'on' },
    fill: last ? (s.chorusFill ?? 'tom') : 'none',
  });
  return [
    {
      section: 'intro', label: lb.intro ?? 'intro', energy: [0.32, 0.5],
      phrases: [{ bars: 8, groove: s.thin, layers: { kick: 'thin', hats: 'on', perc: 'on', chords: 'filtered', pad: 'on', lead: 'tease' }, fill: 'snareFlam' }],
    },
    { section: 'groove', label: lb.verse ?? 'verse 1', energy: [0.58, 0.7], phrases: [verse(0), verse(1)] },
    { section: 'build', label: lb.pre ?? 'pre-chorus', energy: [0.7, 0.86], phrases: [pre()] },
    { section: 'drop', label: lb.chorus ?? 'chorus', energy: [0.95, 1], phrases: [{ ...chorus(false) }, { ...chorus(true) }] },
    { section: 'groove', label: (lb.verse ?? 'verse 1').replace(/1$/, '2'), energy: [0.6, 0.72], phrases: [verse(1)] },
    { section: 'build', label: lb.pre ?? 'pre-chorus', energy: [0.72, 0.88], phrases: [pre()], optional: true },
    { section: 'drop', label: lb.chorus ?? 'chorus', energy: [0.96, 1], phrases: [chorus(false), chorus(true)] },
    {
      section: 'breakdown', label: lb.bridge ?? 'bridge', energy: [0.4, 0.56],
      phrases: [{ bars: 8, groove: s.bridge ?? s.thin, layers: { hats: 'thin', perc: 'on', bass: 'pedal', chords: 'swell', pad: 'on', lead: 'soft' }, reverseCrashAtEnd: true }],
    },
    { section: 'drop', label: lb.final ?? 'final chorus', energy: [1, 1], phrases: [chorus(false), chorus(true, true)] },
    {
      section: 'outro', label: lb.outro ?? 'outro', energy: [0.5, 0.24],
      phrases: [{ bars: 8, groove: s.verse, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', chords: 'filtered', pad: 'on' }, fill: 'none' }],
    },
  ];
}

/** Intro, build, drop, breakdown, build, drop, outro: the club form for dark house and tribal techno. */
function clubForm(main: string, alt: string, thin: string): SectionSpec[] {
  return [
    {
      section: 'intro', label: 'intro', energy: [0.3, 0.48],
      phrases: [
        { bars: 8, groove: thin, layers: { kick: 'on', hats: 'thin', perc: 'on' }, fill: 'openHat' },
        { bars: 8, groove: main, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'tease', chords: 'filtered' }, fill: 'snareFlam', reverseCrashAtEnd: true },
      ],
    },
    { section: 'build', label: 'build 1', energy: [0.56, 0.95], phrases: [{ bars: 8, groove: main, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', chords: 'rising', pad: 'on', lead: 'tease' }, fill: 'kickDrop' }] },
    {
      section: 'drop', label: 'drop 1', energy: [0.95, 1],
      phrases: [
        { bars: 8, groove: main, crash: true, layers: { ...ALL_DRUMS, bass: 'on', chords: 'on', lead: 'answer' }, fill: 'ratchet' },
        { bars: 8, groove: alt, layers: { ...ALL_DRUMS, bass: 'on', chords: 'on', lead: 'on' }, fill: 'tom', throwAtEnd: true },
      ],
    },
    { section: 'breakdown', label: 'breakdown', energy: [0.3, 0.46], phrases: [{ bars: 8, groove: thin, layers: { hats: 'thin', perc: 'on', bass: 'pedal', chords: 'swell', pad: 'on', lead: 'soft' }, reverseCrashAtEnd: true }] },
    { section: 'build', label: 'build 2', energy: [0.56, 1], phrases: [{ bars: 8, groove: main, layers: { kick: 'thin', backbeat: 'roll', hats: 'on', perc: 'on', chords: 'rising', pad: 'on', lead: 'tease' }, fill: 'kickDrop' }] },
    {
      section: 'drop', label: 'drop 2', energy: [1, 1],
      phrases: [
        { bars: 8, groove: main, crash: true, layers: { ...ALL_DRUMS, bass: 'on', chords: 'on', pad: 'on', lead: 'on' }, fill: 'ratchet' },
        { bars: 8, groove: alt, layers: { ...ALL_DRUMS, bass: 'on', chords: 'on', pad: 'on', lead: 'on' }, fill: 'tom', throwAtEnd: true },
      ],
    },
    { section: 'outro', label: 'outro', energy: [0.46, 0.22], phrases: [{ bars: 8, groove: main, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', chords: 'filtered' }, fill: 'none' }] },
  ];
}

const g = (id: string, lanes: GrooveTemplate['lanes']): GrooveTemplate => ({ id, lanes });

// ── Hip-hop / R&B ──────────────────────────────────────────────────────────────────────────────

export const BOOM_BAP: GenreGrammar = {
  styleId: 'boom-bap',
  swing: 0.16,
  swing8: 0.32,
  pocket: { snare: 0.018, hatC: 0.006, ghostSnare: 0.012, kick: 0 },
  dillaPocket: true,
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'bb-thin',
  grooves: [
    g('bb-verse', {
      kick: 'x.........x.....x.....x...x.....',
      snare: '....x.......x.......x.......x...',
      hatC: '7.5.7.5.7.5.7.5.7.5.7.5.7.5.7.56',
      ghostSnare: '.......3......2........3......3.',
    }),
    g('bb-chorus', {
      kick: 'x.........x.....x.....x.x.x.....',
      snare: '....x.......x.......x.......x...',
      hatC: '7.5.7.5.7.5.7.5.7.5.7.5.7.5.7.5.',
      hatO: '..............5...............6.',
      ghostSnare: '.......3......2........3......3.',
      shaker: '2.2.2.2.2.2.2.2.',
    }),
    g('bb-thin', { hatC: '5.3.5.3.5.3.5.3.', rim: '....4.......4...' }),
  ],
  form: songForm({ verse: 'bb-verse', chorus: 'bb-chorus', thin: 'bb-thin', verseLead: 'off', preBackbeat: 'on', preFill: 'snareFlam', chorusFill: 'kickDrop' }),
};

export const TRAP_SOUL: GenreGrammar = {
  styleId: 'trap-soul',
  swing: 0.15,
  swing8: 0.14,
  pocket: { snare: 0.014, hatC: -0.002 },
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'ts-thin',
  grooves: [
    g('ts-verse', {
      kick: 'x.........x.....x......x...x....',
      snare: '........x...............x.......',
      hatC: '7.4.6.4.7.4.6.4.7.4.6.4.7.4.6464',
      rim: '..............3...........3.....',
    }),
    g('ts-chorus', {
      kick: 'x.........x.....x......x..x.x...',
      snare: '........x...............x.......',
      clap: '........6...............6.......',
      hatC: '7.4.6.4.7.4.64647.4.6.4.7.4.6464',
      hatO: '..............5.................',
      perc: '......3...........3.............',
    }),
    g('ts-thin', { hatC: '5.3.5.3.5.3.5.3.', rim: '........4.......' }),
  ],
  form: songForm({ verse: 'ts-verse', chorus: 'ts-chorus', thin: 'ts-thin', versePad: true, preBackbeat: 'on', preFill: 'ratchet', chorusFill: 'ratchet', verseFill: 'ratchet' }),
};

export const NEO_SOUL: GenreGrammar = {
  styleId: 'neo-soul',
  swing: 0.22,
  swing8: 0.24,
  pocket: { snare: 0.024, hatC: 0.008, kick: -0.004, ghostSnare: 0.016 },
  dillaPocket: true,
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'ns-thin',
  grooves: [
    g('ns-verse', {
      kick: 'x......x..x.....x.......x.x.....',
      snare: '....x.......x.......x.......x...',
      ghostSnare: '..2....3.2....3...2....3.2...3..',
      hatC: '6.4.6.4.6.4.6.4.6.4.6.4.6.4.6.45',
    }),
    g('ns-chorus', {
      kick: 'x......x..x.....x.......x.x..x..',
      snare: '....x.......x.......x.......x...',
      ghostSnare: '..2....3.2....3...2....3.2...3..',
      ride: '6.4.6.4.6.4.6.4.',
      hatO: '..............4.',
    }),
    g('ns-thin', { hatC: '4.3.4.3.4.3.4.3.', rim: '....4.......4...' }),
  ],
  form: songForm({ verse: 'ns-verse', chorus: 'ns-chorus', thin: 'ns-thin', versePad: true, preBackbeat: 'on', preFill: 'snareFlam' }),
};

// ── Rock / jazz / funk ─────────────────────────────────────────────────────────────────────────

export const ROCK_DRIVE: GenreGrammar = {
  styleId: 'rock-drive',
  swing: 0,
  pocket: { snare: 0.006, hatC: -0.002 },
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'rk-thin',
  grooves: [
    g('rk-verse', {
      kick: 'x.......x.x.....x.....x.x.......',
      snare: '....x.......x.......x.......x...',
      hatC: '8.5.7.5.8.5.7.5.8.5.7.5.8.5.7.5.',
    }),
    g('rk-chorus', {
      kick: 'x.....x.x.x.....x.....x.x...x...',
      snare: '....x.......x.......x.......x...',
      ride: 'x.6.x.6.x.6.x.6.',
      hatO: '..............6.',
    }),
    g('rk-thin', { hatC: '6.4.6.4.6.4.6.4.', kick: 'x.......x.......' }),
  ],
  form: songForm({ verse: 'rk-verse', chorus: 'rk-chorus', thin: 'rk-thin', verseLead: 'off', preBackbeat: 'on', preFill: 'tom', chorusFill: 'tom', verseFill: 'snare16' }),
};

export const JAZZ_CLUB: GenreGrammar = {
  styleId: 'jazz-club',
  swing: 0,
  swing8: 1,
  pocket: { ride: -0.006, hatC: 0, ghostSnare: 0.01 },
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'jz-brush',
  grooves: [
    // "Ding, ding-a ding, ding-a": quarter notes on the ride with the skip on the swung 8th of 2 and 4;
    // the hi-hat foot on 2 and 4; a feathered kick; snare comping in conversation.
    g('jz-ride', {
      ride: 'x...x.6.x...x.6.',
      hatC: '....6.......6...',
      kick: '2...2...2...2...',
      ghostSnare: '......3.........2.....4.....3...',
    }),
    g('jz-shout', {
      ride: 'x...x.7.x...x.7.',
      hatC: '....7.......7...',
      kick: '3...3...3...3..5',
      snare: '..........6.............5.......',
      ghostSnare: '......4...3.....2.....4.....3...',
    }),
    g('jz-brush', { snare: '4...4...4...4...', hatC: '....5.......5...' }),
  ],
  form: songForm({
    verse: 'jz-ride', chorus: 'jz-shout', thin: 'jz-brush', bridge: 'jz-brush',
    labels: { intro: 'intro', verse: 'head 1', pre: 'turnaround', chorus: 'solos', bridge: 'bass solo', final: 'shout chorus', outro: 'head out' },
    verseLead: 'on', preBackbeat: 'on', preFill: 'snareFlam', verseFill: 'none', chorusFill: 'snareFlam',
  }),
};

export const FUNK_DISCO: GenreGrammar = {
  styleId: 'funk-disco',
  swing: 0.16,
  swing8: 0.11,
  pocket: { snare: 0.009, hatC: -0.004, ghostSnare: 0.011 },
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'fd-thin',
  grooves: [
    g('fd-verse', {
      kick: 'x..x..x...x.....x.....x...x..x..',
      snare: '....x.......x.......x.......x...',
      ghostSnare: '.2.....2.2.....2.2.....2.2...2..',
      hatC: '7575757575757575',
    }),
    g('fd-chorus', {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hatO: '..x...x...x...x.',
      hatC: '6.4.6.4.6.4.6.4.',
      perc: '...4......4.....',
    }),
    g('fd-thin', { hatC: '5.3.5.3.5.3.5.3.', kick: 'x...x...x...x...' }),
  ],
  form: songForm({ verse: 'fd-verse', chorus: 'fd-chorus', thin: 'fd-thin', verseLead: 'answer', preBackbeat: 'on', preFill: 'snare16' }),
};

// ── Pop ────────────────────────────────────────────────────────────────────────────────────────

export const ANIME_JPOP: GenreGrammar = {
  styleId: 'anime-jpop',
  swing: 0,
  pocket: { snare: 0.002 },
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'jp-thin',
  grooves: [
    g('jp-verse', {
      kick: 'x.......x.x.....x.....x.x.....x.',
      snare: '....x.......x.......x.......x...',
      hatC: '8.5.7.5.8.5.7.5.8.5.7.5.8.5.7.5.',
    }),
    g('jp-chorus', {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hatO: '..7...7...7...7.',
      ride: 'x.......x.......',
    }),
    g('jp-thin', { hatC: '6.4.6.4.6.4.6.4.' }),
  ],
  form: songForm({ verse: 'jp-verse', chorus: 'jp-chorus', thin: 'jp-thin', verseLead: 'answer', preBackbeat: 'roll', preFill: 'snare16', chorusFill: 'tom', verseFill: 'snare16' }),
};

export const KPOP: GenreGrammar = {
  styleId: 'kpop',
  swing: 0.09,
  swing8: 0.05,
  pocket: { clap: 0.005 },
  backbeatVoice: 'clap',
  rollVoice: 'snareRoll',
  thinGroove: 'kp-thin',
  grooves: [
    // Verse: half-time trap pocket (clap on 3, rolling hats). Chorus: four-on-the-floor house.
    g('kp-verse', {
      kick: 'x.........x.....x......x..x.....',
      clap: '........x...............x.......',
      hatC: '7.4.6.4.7.4.64647.4.6.4.7.4.6464',
      perc: '..............4.................',
    }),
    g('kp-chorus', {
      kick: 'x...x...x...x...',
      clap: '....x.......x...',
      hatO: '..7...7...7...7.',
      hatC: '4.4.4.4.4.4.4.4.',
      snare: '....5.......5...',
    }),
    g('kp-thin', { hatC: '5.3.5.3.5.3.5.3.' }),
  ],
  form: songForm({ verse: 'kp-verse', chorus: 'kp-chorus', thin: 'kp-thin', verseLead: 'answer', preBackbeat: 'roll', preFill: 'kickDrop', chorusFill: 'ratchet', verseFill: 'ratchet' }),
};

// ── Latin / global ─────────────────────────────────────────────────────────────────────────────

export const REGGAETON: GenreGrammar = {
  styleId: 'reggaeton',
  swing: 0.11,
  swing8: 0.08,
  pocket: { snare: 0.007 },
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'rg-thin',
  grooves: [
    // The dembow: kick on every beat, snare on the "a" of one and the "and" of two, twice a bar.
    g('rg-verse', {
      kick: 'x...x...x...x...',
      snare: '...x..x....x..x.',
      hatC: '4.3.4.3.4.3.4.3.',
      rim: '..........3.....',
    }),
    g('rg-chorus', {
      kick: 'x...x...x...x...',
      snare: '...x..x....x..x.',
      clap: '...6..6....6..6.',
      hatC: '6.4.6.4.6.4.6.4.',
      hatO: '..............5.',
      perc: '.....3.......3..',
    }),
    g('rg-thin', { snare: '...4..4....4..4.', hatC: '3.3.3.3.3.3.3.3.' }),
  ],
  form: songForm({ verse: 'rg-verse', chorus: 'rg-chorus', thin: 'rg-thin', versePad: true, preBackbeat: 'on', preFill: 'snareFlam', chorusFill: 'kickDrop' }),
};

export const AFROBEATS: GenreGrammar = {
  styleId: 'afrobeats',
  swing: 0.18,
  swing8: 0.12,
  pocket: { clap: 0.010, shaker: -0.004, rim: 0.005 },
  backbeatVoice: 'clap',
  rollVoice: 'snareRoll',
  thinGroove: 'ab-thin',
  grooves: [
    g('ab-verse', {
      kick: 'x.......x.......x.....x.x.......',
      clap: '....6.......6...',
      rim: 'x..x..x...x..x..',
      shaker: '3232323232323232',
      perc: '..5.....5..5....',
    }),
    g('ab-chorus', {
      kick: 'x.....x.x.......x.....x.x...x...',
      clap: '....8.......8...',
      rim: 'x..x..x...x..x..',
      shaker: '4343434343434343',
      perc: '..5.....5..5..4.',
      hatO: '..............5.',
    }),
    g('ab-thin', { shaker: '3232323232323232', rim: 'x..x..x...x..x..' }),
  ],
  form: songForm({ verse: 'ab-verse', chorus: 'ab-chorus', thin: 'ab-thin', verseLead: 'answer', preBackbeat: 'on', preFill: 'tom' }),
};

// ── Club ───────────────────────────────────────────────────────────────────────────────────────

export const DARK_HOUSE: GenreGrammar = {
  styleId: 'dark-house',
  swing: 0.17,
  swing8: 0.10,
  pocket: { clap: 0.011, hatC: -0.004, rim: 0.007 },
  backbeatVoice: 'clap',
  rollVoice: 'snareRoll',
  thinGroove: 'dk-thin',
  grooves: [
    g('dk-a', {
      kick: 'x...x...x...x...',
      clap: '....8.......8...',
      hatO: '..6...6...6...6.',
      hatC: '3.3.3.3.3.3.3.3.',
      rim: '...4.....4....3.',
      perc: '......3.........',
    }),
    g('dk-b', {
      kick: 'x...x...x...x...',
      clap: '....8.......8..3',
      hatO: '..6...6...6...7.',
      hatC: '3333333333333333',
      rim: '...4..4..4....3.',
      perc: '......3.......3.',
    }),
    g('dk-thin', { kick: 'x...x...x...x...', hatC: '..5...5...5...5.' }),
  ],
  form: clubForm('dk-a', 'dk-b', 'dk-thin'),
};

export const TRIBAL_TECHNO: GenreGrammar = {
  styleId: 'tribal-techno',
  swing: 0.15,
  swing8: 0.08,
  pocket: { tom: 0.005, perc: 0.007, rim: -0.002 },
  backbeatVoice: 'clap',
  rollVoice: 'tom',
  thinGroove: 'tt-thin',
  grooves: [
    // Toms in threes against the four: 3+3+3+3+4.
    g('tt-a', {
      kick: 'x...x...x...x...',
      clap: '....6.......6...',
      tom: 'x..x..x..x..x...',
      perc: '..5..5..5...5.5.',
      shaker: '3232323232323232',
      rim: '.......4.......4',
    }),
    g('tt-b', {
      kick: 'x...x...x...x...',
      clap: '....7.......7...',
      tom: 'x..x..x..x..x.x.x..x..x..x..x.6.',
      perc: '..5..5..5...5.5...5..5..5..5.5..',
      shaker: '4343434343434343',
      cowbell: '......4.......4.',
      hatO: '..5...5...5...5.',
    }),
    g('tt-thin', { kick: 'x...x...x...x...', shaker: '3232323232323232', tom: 'x..x..x..x..x...' }),
  ],
  form: clubForm('tt-a', 'tt-b', 'tt-thin'),
};

export const WIDE_GRAMMARS: readonly GenreGrammar[] = [
  BOOM_BAP, TRAP_SOUL, NEO_SOUL, ROCK_DRIVE, JAZZ_CLUB, FUNK_DISCO,
  ANIME_JPOP, KPOP, REGGAETON, AFROBEATS, DARK_HOUSE, TRIBAL_TECHNO,
];
