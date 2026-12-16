// Melodic Techno grammar — 120–126 BPM, near-straight 16th hats with off-beat accents, a light clap,
// rolling percussion, ride on the peaks. Hypnotic: a long "lock" groove before the first peak, a
// short breakdown, and a peak 2 where the hook lifts an octave.
import type { GenreGrammar } from '../grammar';

export const MELODIC_TECHNO: GenreGrammar = {
  styleId: 'melodic-techno',
  swing: 0.10,
  swing8: 0.05,
  pocket: { clap: 0.007, hatC: -0.003, perc: 0.005 },
  backbeatVoice: 'clap',
  rollVoice: 'snareRoll',
  thinGroove: 'mt-thin',
  grooves: [
    {
      id: 'mt-a',
      lanes: {
        kick: 'x...x...x...x...',
        clap: '....7.......7...',
        hatC: '22.222.222.222.2',
        hatO: '..5...5...5...5.',
        perc: '.....3.....4..3.',
      },
    },
    {
      id: 'mt-b',
      lanes: {
        kick: 'x...x...x...x...',
        clap: '....7.......7...',
        hatC: '22.222.222.222.2',
        hatO: '..6...6...6...6.',
        ride: '6.4.6.4.6.4.6.4.',
        perc: '...4......4.3...',
      },
    },
    {
      id: 'mt-thin',
      lanes: {
        kick: 'x...x...x...x...',
        hatC: '..4...4...4...4.',
      },
    },
  ],
  form: [
    {
      section: 'intro', label: 'intro', energy: [0.32, 0.5],
      phrases: [
        { bars: 8, groove: 'mt-thin', layers: { kick: 'on', hats: 'thin' }, fill: 'ratchet' },
        { bars: 8, groove: 'mt-a', layers: { kick: 'on', hats: 'on', perc: 'on', bass: 'tease' }, fill: 'ratchet', reverseCrashAtEnd: true },
      ],
    },
    {
      section: 'groove', label: 'lock', energy: [0.58, 0.72],
      phrases: [
        { bars: 8, groove: 'mt-a', layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', chords: 'filtered', lead: 'tease' }, fill: 'tom' },
      ],
    },
    {
      section: 'build', label: 'tension', energy: [0.65, 0.97],
      phrases: [
        { bars: 8, groove: 'mt-a', layers: { kick: 'on', backbeat: 'roll', hats: 'on', bass: 'filtered', chords: 'rising', pad: 'on', lead: 'tease' }, fill: 'kickDrop' },
      ],
    },
    {
      section: 'drop', label: 'peak 1', energy: [0.96, 1],
      phrases: [
        { bars: 8, groove: 'mt-a', crash: true, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', chords: 'on', lead: 'on' }, fill: 'ratchet' },
        { bars: 8, groove: 'mt-b', layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', ride: 'on', bass: 'on', chords: 'on', pad: 'on', lead: 'on' }, fill: 'tom', throwAtEnd: true },
      ],
    },
    {
      section: 'breakdown', label: 'breakdown', energy: [0.32, 0.5],
      phrases: [
        { bars: 8, groove: 'mt-thin', layers: { bass: 'pedal', chords: 'swell', pad: 'on', lead: 'soft' }, reverseCrashAtEnd: true },
      ],
    },
    {
      section: 'drop', label: 'peak 2', energy: [1, 1],
      phrases: [
        { bars: 8, groove: 'mt-b', crash: true, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', ride: 'on', bass: 'on', chords: 'on', pad: 'on', lead: 'on' }, fill: 'ratchet' },
        { bars: 8, groove: 'mt-b', layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', ride: 'on', bass: 'on', chords: 'on', pad: 'on', lead: 'octave' }, fill: 'tom', throwAtEnd: true },
      ],
    },
    {
      section: 'outro', label: 'outro', energy: [0.48, 0.24],
      phrases: [
        { bars: 8, groove: 'mt-a', layers: { kick: 'on', hats: 'on', perc: 'on' }, fill: 'none' },
      ],
    },
  ],
};
