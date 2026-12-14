// Pulse 8.3 — Genre Grammars for the 6 Modern 2020s EDM Styles (services/pulse/stylesModern.ts).
//
// Each grammar encodes the real rhythmic DNA documented in Volume 1:
//   • stutter-house  — emotional 4/4 house + 16th stutter feel + Pryda/Gospel fills
//   • hard-techno    — relentless 152 BPM warehouse hammer + offbeat industrial clangs + snare16/djentPoly
//   • psytrance      — hypnotic 142 BPM straight 4/4 + crisp offbeat 16th laser hats
//   • neurofunk      — 174 BPM surgical two-step DnB break + ghost snare webs + djentPoly switch
//   • jungle         — 166 BPM chopped syncopated Amen/Think breakbeat + pitched rim/snare rolls
//   • jersey-club    — 140 BPM signature 5-kick triplet bounce (`x.....x.x...x.x.`) + crisp claps

import type { GenreGrammar, GrooveTemplate, LayerMode, SectionSpec } from '../grammar';

type L = Partial<Record<'kick' | 'backbeat' | 'hats' | 'perc' | 'ride' | 'bass' | 'chords' | 'pad' | 'lead', LayerMode>>;
const ALL_DRUMS: L = { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', ride: 'on' };
const g = (id: string, lanes: GrooveTemplate['lanes']): GrooveTemplate => ({ id, lanes });

function modernClubForm(main: string, alt: string, thin: string, opts: {
  dropFillA?: GenreGrammar['form'][0]['phrases'][0]['fill'];
  dropFillB?: GenreGrammar['form'][0]['phrases'][0]['fill'];
  buildFill?: GenreGrammar['form'][0]['phrases'][0]['fill'];
} = {}): SectionSpec[] {
  return [
    {
      section: 'intro', label: 'intro', energy: [0.28, 0.48],
      phrases: [
        { bars: 8, groove: thin, layers: { kick: 'on', hats: 'thin', perc: 'on', pad: 'on' }, fill: 'openHat' },
        { bars: 8, groove: main, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'tease', chords: 'filtered', lead: 'tease' }, fill: 'snareFlam', reverseCrashAtEnd: true },
      ],
    },
    {
      section: 'build', label: 'build 1', energy: [0.54, 0.96],
      phrases: [{ bars: 8, groove: main, layers: { kick: 'thin', backbeat: 'roll', hats: 'on', perc: 'on', chords: 'rising', pad: 'on', lead: 'tease' }, fill: opts.buildFill ?? 'kickDrop' }],
    },
    {
      section: 'drop', label: 'drop 1', energy: [0.95, 1],
      phrases: [
        { bars: 8, groove: main, crash: true, layers: { ...ALL_DRUMS, bass: 'on', chords: 'on', lead: 'answer' }, fill: opts.dropFillA ?? 'prydaSnare' },
        { bars: 8, groove: alt, layers: { ...ALL_DRUMS, bass: 'on', chords: 'on', pad: 'on', lead: 'on' }, fill: opts.dropFillB ?? 'tom', throwAtEnd: true },
      ],
    },
    {
      section: 'breakdown', label: 'breakdown', energy: [0.28, 0.48],
      phrases: [{ bars: 8, groove: thin, layers: { hats: 'thin', perc: 'on', bass: 'pedal', chords: 'swell', pad: 'on', lead: 'soft' }, reverseCrashAtEnd: true }],
    },
    {
      section: 'build', label: 'build 2', energy: [0.58, 1],
      phrases: [{ bars: 8, groove: main, layers: { kick: 'thin', backbeat: 'roll', hats: 'on', perc: 'on', chords: 'rising', pad: 'on', lead: 'tease' }, fill: opts.buildFill ?? 'kickDrop' }],
    },
    {
      section: 'drop', label: 'drop 2', energy: [1, 1],
      phrases: [
        { bars: 8, groove: main, crash: true, layers: { ...ALL_DRUMS, bass: 'on', chords: 'on', pad: 'on', lead: 'on' }, fill: opts.dropFillA ?? 'prydaSnare' },
        { bars: 8, groove: alt, layers: { ...ALL_DRUMS, bass: 'on', chords: 'on', pad: 'on', lead: 'octave' }, fill: opts.dropFillB ?? 'tom', throwAtEnd: true },
      ],
    },
    {
      section: 'outro', label: 'outro', energy: [0.46, 0.20],
      phrases: [{ bars: 8, groove: main, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', chords: 'filtered' }, fill: 'none' }],
    },
  ];
}

export const STUTTER_HOUSE: GenreGrammar = {
  styleId: 'stutter-house',
  swing: 0.08,
  pocket: { clap: 0.008, hatO: 0.004, hatC: -0.003 },
  backbeatVoice: 'clap',
  rollVoice: 'snareRoll',
  thinGroove: 'sh-thin',
  grooves: [
    g('sh-a', {
      kick: 'x...x...x...x...',
      clap: '....9.......9...',
      hatO: '..7...7...7...7.',
      hatC: '4.454.454.454.45',
      shaker: '2425242524252425',
      rim: '......3.......4.',
    }),
    g('sh-b', {
      kick: 'x...x...x...x..4',
      clap: '....9.......9...',
      hatO: '..7...7...7...8.',
      hatC: '5353535353535353',
      ride: '4...4...4...4...',
      shaker: '3536353635363536',
    }),
    g('sh-thin', { kick: 'x...x...x...x...', hatC: '..5...5...5...5.', shaker: '2324232423242324' }),
  ],
  form: modernClubForm('sh-a', 'sh-b', 'sh-thin', { dropFillA: 'prydaSnare', dropFillB: 'gospelChops' }),
};

export const HARD_TECHNO: GenreGrammar = {
  styleId: 'hard-techno',
  swing: 0.0,
  pocket: { hatC: 0, clap: 0.002 },
  backbeatVoice: 'clap',
  rollVoice: 'snareRoll',
  thinGroove: 'ht-thin',
  grooves: [
    g('ht-a', {
      kick: 'x...x...x...x...',
      clap: '....8.......8...',
      hatO: '..8...8...8...8.',
      hatC: '6464646464646464',
      perc: '...5..4....5..4.',
    }),
    g('ht-b', {
      kick: 'x...x...x...x...',
      clap: '....9.......9...',
      hatO: '..9...9...9...9.',
      hatC: '7575757575757575',
      ride: '7.5.7.5.7.5.7.5.',
      perc: '...6..5....6.54.',
    }),
    g('ht-thin', { kick: 'x...x...x...x...', hatO: '..6...6...6...6.' }),
  ],
  form: modernClubForm('ht-a', 'ht-b', 'ht-thin', { dropFillA: 'snare16', dropFillB: 'djentPoly', buildFill: 'snare16' }),
};

export const PSYTRANCE: GenreGrammar = {
  styleId: 'psytrance',
  swing: 0.0,
  pocket: {},
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'psy-thin',
  grooves: [
    g('psy-a', {
      kick: 'x...x...x...x...',
      snare: '....7.......7...',
      hatO: '..7...7...7...7.',
      hatC: '.454.454.454.454',
      perc: '......4.......4.',
    }),
    g('psy-b', {
      kick: 'x...x...x...x...',
      snare: '....8.......8...',
      hatO: '..8...8...8...8.',
      hatC: '.565.565.565.565',
      shaker: '4343434343434343',
      perc: '...4..5....4..5.',
    }),
    g('psy-thin', { kick: 'x...x...x...x...', hatC: '.454.454.454.454' }),
  ],
  form: modernClubForm('psy-a', 'psy-b', 'psy-thin', { dropFillA: 'ratchet', dropFillB: 'simmons80s', buildFill: 'kickDrop' }),
};

export const NEUROFUNK: GenreGrammar = {
  styleId: 'neurofunk',
  swing: 0.04,
  pocket: { snare: 0.004, ghostSnare: 0.008 },
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'nf-thin',
  grooves: [
    // Two-bar surgical 174 BPM two-step DnB break: K on 1 & 10, cracking snare on 4 & 12
    g('nf-a', {
      kick: 'x.........x.....x.........x.....',
      snare: '....x.......x.......x.......x...',
      ghostSnare: '.......4.3.....3.......4.3....4.',
      hatC: '7.5.7.5.7.5.7.5.7.5.7.5.7.5.7.56',
      hatO: '..............5...............6.',
    }),
    g('nf-b', {
      kick: 'x.........x.....x.......x.x.....',
      snare: '....x.......x.......x.......x...',
      ghostSnare: '.......5.3....4........5.4...34.',
      hatC: '74647464746474647464746474647464',
      ride: '6...6...6...6...6...6...6...6...',
    }),
    g('nf-thin', { kick: 'x.........x.....', snare: '....7.......7...', hatC: '5.4.5.4.5.4.5.4.' }),
  ],
  form: modernClubForm('nf-a', 'nf-b', 'nf-thin', { dropFillA: 'ratchet', dropFillB: 'djentPoly', buildFill: 'snare16' }),
};

export const JUNGLE: GenreGrammar = {
  styleId: 'jungle',
  swing: 0.12,
  pocket: { snare: 0.010, ghostSnare: 0.014, hatC: 0.004 },
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'jg-thin',
  grooves: [
    // Authentic chopped Amen-inspired 2-bar Jungle breakbeat with syncopated bar-2 snare bounce!
    g('jg-a', {
      kick: 'x.x.......x.x...x.x.......x.....',
      snare: '....x.......x.......x.....x.....',
      ghostSnare: '.......4.4.....4.......4.4....4.',
      hatC: '7.5.7.5.7.5.7.5.7.5.7.5.7.5.7.5.',
      hatO: '..............6...........5.....',
      ride: '5.4.5.4.5.4.5.4.5.4.5.4.5.4.5.4.',
    }),
    g('jg-b', {
      kick: 'x.x.......x.....x.....x...x.x...',
      snare: '....x....x..x.......x.....x...x.',
      ghostSnare: '.......5.......5.......5....4...',
      hatC: '75657565756575657565756575657565',
      rim: '..............4...............5.',
    }),
    g('jg-thin', { kick: 'x.........x.....', ghostSnare: '....5..3....5..3', hatC: '5.4.5.4.5.4.5.4.' }),
  ],
  form: modernClubForm('jg-a', 'jg-b', 'jg-thin', { dropFillA: 'snare16', dropFillB: 'gospelChops', buildFill: 'snare16' }),
};

export const JERSEY_CLUB: GenreGrammar = {
  styleId: 'jersey-club',
  swing: 0.10,
  pocket: { clap: 0.006, perc: 0.004 },
  backbeatVoice: 'clap',
  rollVoice: 'snareRoll',
  thinGroove: 'jc-thin',
  grooves: [
    // Iconic Newark 5-kick Jersey Club pattern: steps 0, 6, 8, 12, 14 (1, 2&, 3, 4, 4&!)
    g('jc-a', {
      kick: 'x.....x.x...x.x.x.....x.x...x.x.',
      clap: '....9.......9.......9.......9...',
      hatC: '5.4.5.4.5.4.5.4.5.4.5.4.5.4.5.45',
      perc: '...5......5........5......5...4.',
      rim: '......4.......4.......4.......4.',
    }),
    g('jc-b', {
      kick: 'x.....x.x...x.x.x...x...x.x.x.x.',
      clap: '....9.......9.......9.......9..5',
      hatC: '64546454645464546454645464546454',
      hatO: '..............6...............6.',
      perc: '...6..4...6..4.....6..4...6..4..',
    }),
    g('jc-thin', { kick: 'x.....x.x...x.x.', clap: '....7.......7...' }),
  ],
  form: modernClubForm('jc-a', 'jc-b', 'jc-thin', { dropFillA: 'ratchet', dropFillB: 'kickDrop', buildFill: 'ratchet' }),
};

export const MODERN_EDM_GRAMMARS: readonly GenreGrammar[] = [
  STUTTER_HOUSE,
  HARD_TECHNO,
  PSYTRANCE,
  NEUROFUNK,
  JUNGLE,
  JERSEY_CLUB,
];
