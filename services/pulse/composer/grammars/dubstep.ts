// Dubstep grammar — 138–142 BPM halftime: snare on beat 3 of each bar, 2-bar kick patterns that
// push against it, 8th hats with 16th pickups. The drop is the bass; the lead answers it
// (call-and-response stabs). Drop 2 switches the groove and lifts the stabs an octave.
import type { GenreGrammar } from '../grammar';

export const DUBSTEP: GenreGrammar = {
  styleId: 'dubstep-wobble',
  swing: 0.12,
  swing8: 0.06,
  pocket: { snare: 0.006, hatC: -0.003, ghostSnare: 0.009, perc: 0.005 },
  backbeatVoice: 'snare',
  rollVoice: 'snareRoll',
  thinGroove: 'ds-thin',
  grooves: [
    {
      id: 'ds-a',
      lanes: {
        kick: 'x.........x.....x..x..........x.',
        snare: '........x...............x.......',
        hatC: '6.4.6.4.6.4.6.4.6.4.6.4.6.4.6.4.',
        ghostSnare: '.............3...........3...3..',
      },
    },
    {
      id: 'ds-b',
      lanes: {
        kick: 'x.....x...x.....x.........x...x.',
        snare: '........x...............x.....3.',
        hatC: '5.3.5.335.3.5.3.5.3.5.335.3.5.35',
        perc: '...4.......4.......4.......4....',
      },
    },
    {
      id: 'ds-thin',
      lanes: {
        kick: 'x...............x...............',
        hatC: '..4...4...4...4...4...4...4...4.',
      },
    },
  ],
  form: [
    {
      section: 'intro', label: 'intro', energy: [0.24, 0.44],
      phrases: [
        { bars: 8, groove: 'ds-thin', layers: { hats: 'thin', pad: 'on', chords: 'filtered', lead: 'tease' } },
        { bars: 8, groove: 'ds-a', layers: { kick: 'thin', backbeat: 'on', hats: 'on', pad: 'on', chords: 'filtered', lead: 'soft' }, fill: 'snare16', reverseCrashAtEnd: true },
      ],
    },
    {
      section: 'build', label: 'build 1', energy: [0.5, 0.98],
      phrases: [
        { bars: 8, groove: 'ds-a', layers: { kick: 'thin', backbeat: 'roll', hats: 'on', chords: 'rising', pad: 'on', lead: 'on' }, fill: 'kickDrop' },
      ],
    },
    {
      section: 'drop', label: 'drop 1', energy: [0.98, 1],
      phrases: [
        { bars: 8, groove: 'ds-a', crash: true, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', lead: 'answer' }, fill: 'snareFlam' },
        { bars: 8, groove: 'ds-b', layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', lead: 'on' }, fill: 'tom', throwAtEnd: true },
      ],
    },
    {
      section: 'breakdown', label: 'breakdown', energy: [0.26, 0.46],
      phrases: [
        { bars: 8, groove: 'ds-thin', layers: { hats: 'thin', bass: 'pedal', chords: 'swell', pad: 'on', lead: 'soft' }, reverseCrashAtEnd: true },
      ],
    },
    {
      section: 'build', label: 'build 2', energy: [0.54, 1],
      phrases: [
        { bars: 8, groove: 'ds-a', layers: { kick: 'thin', backbeat: 'roll', hats: 'on', chords: 'rising', pad: 'on', lead: 'on' }, fill: 'kickDrop' },
      ],
    },
    {
      section: 'drop', label: 'drop 2', energy: [1, 1],
      phrases: [
        { bars: 8, groove: 'ds-b', crash: true, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', lead: 'on' }, fill: 'snareFlam' },
        { bars: 8, groove: 'ds-a', layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', pad: 'on', lead: 'octave' }, fill: 'tom', throwAtEnd: true },
      ],
    },
    {
      section: 'outro', label: 'outro', energy: [0.46, 0.2],
      phrases: [
        { bars: 8, groove: 'ds-a', layers: { kick: 'thin', backbeat: 'on', hats: 'on', chords: 'filtered' }, fill: 'none' },
      ],
    },
  ],
};
