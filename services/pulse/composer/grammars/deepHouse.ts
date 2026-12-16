// Deep House grammar — 118–124 BPM, shuffled 16ths, open hat on the off-beat, laid-back clap,
// rim and percussion syncopations. Restraint: the hook answers in drop 1 and only sings in full on
// its second half; drop 2 is the full record. DJ-clean 16-bar intro and 8-bar outro.
import type { GenreGrammar } from '../grammar';

export const DEEP_HOUSE: GenreGrammar = {
  styleId: 'deep-house',
  swing: 0.26,
  swing8: 0.12,
  pocket: { clap: 0.014, hatC: -0.004, shaker: -0.006, rim: 0.006, perc: 0.005 },
  backbeatVoice: 'clap',
  rollVoice: 'snareRoll',
  thinGroove: 'dh-thin',
  grooves: [
    {
      id: 'dh-a',
      lanes: {
        kick: 'x...x...x...x...',
        clap: '....9.......9...',
        hatO: '..6...6...6...6.',
        hatC: '3..2.3..3..2.3.2',
        shaker: '2.2.2.2.2.2.2.2.',
        rim: '...5......4..5..',
      },
    },
    {
      id: 'dh-b',
      lanes: {
        kick: 'x...x...x...x...',
        clap: '....9.......9..3',
        hatO: '..6...6...6...7.',
        hatC: '3.33.3.33.33.3.3',
        shaker: '3232323232323232',
        rim: '..5...5..5....4.',
        perc: '.......4.......5',
      },
    },
    {
      id: 'dh-thin',
      lanes: {
        kick: 'x...x...x...x...',
        hatC: '..5...5...5...5.',
        shaker: '2.2.2.2.2.2.2.2.',
      },
    },
  ],
  form: [
    {
      section: 'intro', label: 'intro', energy: [0.3, 0.46],
      phrases: [
        { bars: 8, groove: 'dh-thin', layers: { kick: 'on', hats: 'thin', perc: 'on' }, fill: 'openHat' },
        { bars: 8, groove: 'dh-a', layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'tease', chords: 'filtered' }, fill: 'snareFlam', reverseCrashAtEnd: true },
      ],
    },
    {
      section: 'build', label: 'build 1', energy: [0.56, 0.95],
      phrases: [
        { bars: 8, groove: 'dh-a', layers: { kick: 'on', backbeat: 'on', hats: 'on', bass: 'on', chords: 'rising', pad: 'on', lead: 'tease' }, fill: 'kickDrop' },
      ],
    },
    {
      section: 'drop', label: 'drop 1', energy: [0.95, 1],
      phrases: [
        { bars: 8, groove: 'dh-a', crash: true, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', chords: 'on', lead: 'answer' }, fill: 'snareFlam' },
        { bars: 8, groove: 'dh-b', layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', chords: 'on', lead: 'on' }, fill: 'tom', throwAtEnd: true },
      ],
    },
    {
      section: 'breakdown', label: 'breakdown', energy: [0.3, 0.46],
      phrases: [
        { bars: 8, groove: 'dh-thin', layers: { hats: 'thin', bass: 'pedal', chords: 'swell', pad: 'on', lead: 'soft' }, reverseCrashAtEnd: true },
      ],
    },
    {
      section: 'build', label: 'build 2', energy: [0.56, 1],
      phrases: [
        { bars: 8, groove: 'dh-a', layers: { kick: 'thin', backbeat: 'roll', hats: 'on', chords: 'rising', pad: 'on', lead: 'tease' }, fill: 'kickDrop' },
      ],
    },
    {
      section: 'drop', label: 'drop 2', energy: [1, 1],
      phrases: [
        { bars: 8, groove: 'dh-a', crash: true, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', chords: 'on', pad: 'on', lead: 'on' }, fill: 'snareFlam' },
        { bars: 8, groove: 'dh-b', layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', chords: 'on', pad: 'on', lead: 'on' }, fill: 'tom', throwAtEnd: true },
      ],
    },
    {
      section: 'outro', label: 'outro', energy: [0.46, 0.22],
      phrases: [
        { bars: 8, groove: 'dh-a', layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', chords: 'filtered' }, fill: 'none' },
      ],
    },
  ],
};
