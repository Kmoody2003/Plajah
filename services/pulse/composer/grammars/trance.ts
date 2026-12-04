// Trance grammar — 134–140 BPM, straight, open hat on every off-beat, 16th closed hats between,
// ride on the big drop. The long breakdown is the moment: pad and chords, then the hook alone with
// no drums. Build 2 rolls straight into drop 2, where the hook lifts an octave.
import type { GenreGrammar } from '../grammar';

export const TRANCE: GenreGrammar = {
  styleId: 'trance',
  swing: 0,
  pocket: { clap: 0.003, hatO: -0.002 },
  backbeatVoice: 'clap',
  rollVoice: 'snareRoll',
  thinGroove: 'tr-thin',
  grooves: [
    {
      id: 'tr-a',
      lanes: {
        kick: 'x...x...x...x...',
        clap: '....x.......x...',
        hatO: '..8...8...8...8.',
        hatC: '.3.3.3.3.3.3.3.3',
      },
    },
    {
      id: 'tr-b',
      lanes: {
        kick: 'x...x...x...x...',
        clap: '....x.......x...',
        hatO: '..8...8...8...8.',
        hatC: '.4.3.4.3.4.3.4.3',
        ride: '6...6...6...6...',
      },
    },
    {
      id: 'tr-thin',
      lanes: {
        kick: 'x...x...x...x...',
        hatC: '..5...5...5...5.',
      },
    },
  ],
  form: [
    {
      section: 'intro', label: 'intro', energy: [0.28, 0.46],
      phrases: [
        { bars: 8, groove: 'tr-thin', layers: { kick: 'on', hats: 'thin', pad: 'on' }, fill: 'openHat' },
        { bars: 8, groove: 'tr-a', layers: { kick: 'on', backbeat: 'on', hats: 'on', bass: 'tease', chords: 'filtered' }, fill: 'snare16', reverseCrashAtEnd: true },
      ],
    },
    {
      section: 'build', label: 'build 1', energy: [0.5, 0.95],
      phrases: [
        { bars: 8, groove: 'tr-a', layers: { kick: 'on', backbeat: 'roll', hats: 'on', bass: 'on', chords: 'rising', pad: 'on', lead: 'tease' }, fill: 'kickDrop' },
      ],
    },
    {
      section: 'drop', label: 'drop 1', energy: [0.96, 1],
      phrases: [
        { bars: 8, groove: 'tr-a', crash: true, layers: { kick: 'on', backbeat: 'on', hats: 'on', bass: 'on', chords: 'on', lead: 'on' }, fill: 'snare16' },
        { bars: 8, groove: 'tr-b', layers: { kick: 'on', backbeat: 'on', hats: 'on', ride: 'on', bass: 'on', chords: 'on', pad: 'on', lead: 'on' }, fill: 'snare16', throwAtEnd: true },
      ],
    },
    {
      section: 'breakdown', label: 'breakdown', energy: [0.3, 0.5],
      phrases: [
        { bars: 4, groove: 'tr-thin', layers: { chords: 'swell', pad: 'on', bass: 'pedal' } },
        { bars: 8, groove: 'tr-thin', layers: { chords: 'swell', pad: 'on', bass: 'pedal', lead: 'soft' }, reverseCrashAtEnd: true },
      ],
    },
    {
      section: 'build', label: 'build 2', energy: [0.56, 0.99],
      phrases: [
        { bars: 4, groove: 'tr-a', layers: { kick: 'on', backbeat: 'roll', hats: 'on', chords: 'rising', pad: 'on', lead: 'on' }, fill: 'kickDrop' },
      ],
    },
    {
      section: 'drop', label: 'drop 2', energy: [1, 1],
      phrases: [
        { bars: 8, groove: 'tr-b', crash: true, layers: { kick: 'on', backbeat: 'on', hats: 'on', ride: 'on', bass: 'on', chords: 'on', pad: 'on', lead: 'octave' }, fill: 'snare16' },
        { bars: 8, groove: 'tr-b', layers: { kick: 'on', backbeat: 'on', hats: 'on', ride: 'on', bass: 'on', chords: 'on', pad: 'on', lead: 'octave' }, fill: 'snare16', throwAtEnd: true },
      ],
    },
    {
      section: 'outro', label: 'outro', energy: [0.46, 0.22],
      phrases: [
        { bars: 8, groove: 'tr-a', layers: { kick: 'on', backbeat: 'on', hats: 'on', chords: 'filtered' }, fill: 'none' },
      ],
    },
  ],
};
