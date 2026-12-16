// Pulse 8.3 — The gallery: the VJ council and the artist council design each song's show.
//
// For every section of the song the lead VJ writes a cue: which source plays (the note-seeded
// NoteField, or one of Pulse's own scenes), the look on it, how it arrives (a cut on the downbeat or
// a fade), and the intent behind it in a line. The lead artist sets the colour and the form. The
// show grammar keeps it on purpose: drops cut on the downbeat, builds stay on one source and
// intensify, breakdowns reduce to one form, the song's "only yours" moment is always NoteField.
// On a low-power screen every cue becomes NoteField at a light look; the show's timing and intent
// stay the same.
//
// Phase 2 adds library cues (signature shaders and flux scenes from the Pixels/Stage library).
// Original personas. Pure and deterministic from the song seed, so every screen sees the same show.

import { fnv1a, mulberry32 } from './algorithms';
import type { PulseSceneId } from './styles';
import type { PulseTrack } from './trackGenerator';
import type { TrackRole } from './djCouncil';
import type { NoteFieldLook } from '../visual/notefield/renderer';
import { LIBRARY_MOODS, type LibraryMood } from '../visual/notefield/library';
import type { PulseTaste } from './taste';

/** A weighted pick from one draw, so taste tilts the odds without shifting later draws. */
function pick<T extends { id: string }>(items: readonly T[], roll: number, w: (t: T) => number): T {
  const total = items.reduce((a, t) => a + w(t), 0);
  let x = roll * total;
  for (const t of items) { x -= w(t); if (x <= 0) return t; }
  return items[items.length - 1];
}

export type VjSource = 'notefield' | 'pulse-scene' | 'library';

export interface VjCue {
  startBeat: number;
  endBeat: number;
  source: VjSource;
  light?: 'bloom' | 'tide' | 'eclipse';
  /** The Pulse scene when source is 'pulse-scene'. */
  scene?: PulseSceneId;
  /** The library set and a 0..1 pick of a work in it, when source is 'library'. */
  library?: { set: string; mood: LibraryMood; pick: number };
  look: NoteFieldLook;
  /** How the cue arrives. */
  arrive: 'cut' | 'fade';
  /** Why, in the VJ's words. */
  intent: string;
}

export interface VjShow {
  vj: { id: string; name: string; title: string };
  artist: { id: string; name: string; title: string };
  /** The show's idea in one line. */
  statement: string;
  cues: VjCue[];
}

interface VjPersona {
  id: string; name: string; title: string;
  /** Chance a drop goes to one of Pulse's scenes rather than NoteField (spectacle vs the score). */
  sceneDrops: number;
  /** How much the notes lead, 0..1. */
  follow: number;
  /** Chance a groove, drop or breakdown plays a piece from the visualizer library. */
  library: number;
  statement: string;
}

interface ArtistPersona {
  id: string; name: string; title: string;
  forms: Array<0 | 1 | 2>;
  /** Palette rotation range, radians. */
  hue: [number, number];
  motion: number;
}

export const VJ_COUNCIL: readonly VjPersona[] = [
  { id: 'nyx-adair', name: 'Nyx Adair', title: 'The Score Reader', sceneDrops: 0.15, follow: 1, library: 0.05, statement: 'You should be able to see the song: every note has a place.' },
  { id: 'tomas-reyes-lund', name: 'Tomás Reyes-Lund', title: 'The Spectacle', sceneDrops: 0.7, follow: 0.85, library: 0.35, statement: 'Hold back until the drop, then give them everything.' },
  { id: 'ama-castell', name: 'Ama Castell', title: 'The Minimalist', sceneDrops: 0.2, follow: 0.7, library: 0.15, statement: 'One idea per section, and let it breathe.' },
  { id: 'jun-whitlock', name: 'Jun Whitlock', title: 'The Editor', sceneDrops: 0.5, follow: 0.9, library: 0.3, statement: 'Every cut lands on a downbeat. Rhythm is the picture too.' },
  { id: 'sela-moraes', name: 'Sela Moraes', title: 'The Dreamer', sceneDrops: 0.3, follow: 0.8, library: 0.4, statement: 'The picture should feel like the song remembered, not the song measured.' },
  { id: 'otto-vance', name: 'Otto Vance', title: 'The Engineer', sceneDrops: 0.45, follow: 0.95, library: 0.2, statement: 'Harmony is geometry. Show the chords turning.' },
];

export const ARTIST_COUNCIL: readonly ArtistPersona[] = [
  { id: 'lior-asante', name: 'Lior Asante', title: 'The Colourist', forms: [0, 2], hue: [-0.5, 0.5], motion: 0.8 },
  { id: 'marguerite-oye', name: 'Marguerite Oye', title: 'The Sculptor', forms: [2, 0], hue: [-0.2, 0.2], motion: 0.6 },
  { id: 'dax-holloway', name: 'Dax Holloway', title: 'The Horizon Painter', forms: [1, 0], hue: [-0.3, 0.6], motion: 0.5 },
  { id: 'ren-kaito', name: 'Ren Kaito', title: 'The Kinetic', forms: [0, 1, 2], hue: [-0.4, 0.4], motion: 1.6 },
  { id: 'imani-roux', name: 'Imani Roux', title: 'The Light Weaver', forms: [2, 1], hue: [0, 0.8], motion: 1 },
  { id: 'piet-alvarez', name: 'Piet Alvarez', title: 'The Geometer', forms: [0], hue: [-0.15, 0.15], motion: 1.2 },
];

const INTENT: Record<string, string> = {
  intro: 'Start sparse: only the notes that are playing, nothing borrowed.',
  groove: 'Let the groove set the motion; the chords turn slowly underneath.',
  build: 'Stay with one picture and tighten it, so the drop has somewhere to land.',
  drop: 'Cut on the downbeat and open everything up.',
  breakdown: 'Pull back to one slow form: the chord shape alone.',
  unique: 'This part was written for this screen, so it is drawn from its own notes.',
  outro: 'Let it thin out the way it came in.',
};

const LIBRARY_INTENT: Record<LibraryMood, string> = {
  fierce: 'played by the notes so the drop still belongs to this song',
  flowing: 'moving with the groove the score is playing',
  calm: 'held still and led by the chords',
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Design the show for one song. `lowPower` turns every cue into NoteField at a light look. */
export function designShow(track: PulseTrack, opts: { role?: TrackRole; lowPower?: boolean; taste?: PulseTaste | null; library?: boolean; liveLight?: boolean } = {}): VjShow {
  const r = mulberry32(fnv1a(`pulse:gallery:${track.seed}`));
  // Listeners' thumbs tilt who designs the show (the day's shared snapshot, so every screen agrees).
  const vj = pick(VJ_COUNCIL, r(), (p) => (opts.taste ? opts.taste.w(`vj:${p.id}`) : 1));
  const artist = pick(ARTIST_COUNCIL, r(), (p) => (opts.taste ? opts.taste.w(`artist:${p.id}`) : 1));
  const baseHue = artist.hue[0] + r() * (artist.hue[1] - artist.hue[0]);
  const peak = opts.role === 'peak' ? 1.15 : opts.role === 'breather' ? 0.85 : 1;
  const light: VjCue['light'] = ['dax-holloway','lior-asante'].includes(artist.id) ? 'tide'
    : ['piet-alvarez','ren-kaito'].includes(artist.id) ? 'eclipse' : 'bloom';
  const cues: VjCue[] = [];
  let prev: VjCue | null = null;
  for (let i = 0; i < track.sections.length; i++) {
    const s = track.sections[i];
    const kind = s.isUnique ? 'unique' : s.section;
    const form = artist.forms[(i + Math.floor(r() * 2)) % artist.forms.length];
    const look: NoteFieldLook = { form, density: 1, follow: vj.follow, hue: baseHue, motion: artist.motion };
    let source: VjSource = 'notefield';
    let scene: PulseSceneId | undefined;
    let library: VjCue['library'];
    // A library piece, when the mood fits: fierce for drops, flowing for grooves, calm for breakdowns.
    const libRoll = r(), libPick = r(), libSet = r();
    const fromLibrary = (mood: LibraryMood) => {
      const sets = LIBRARY_MOODS[mood];
      source = 'library'; scene = undefined;
      library = { mood, set: sets[Math.floor(libSet * sets.length)], pick: libPick };
    };
    let arrive: VjCue['arrive'] = 'fade';
    switch (kind) {
      case 'intro': look.density = 0.75; look.follow = Math.max(0.8, vj.follow); break;
      case 'groove':
        if (r() < vj.sceneDrops * 0.5) { source = 'pulse-scene'; scene = s.scene; }
        else if (libRoll < vj.library) fromLibrary('flowing');
        break;
      case 'build':
        // Stay on what was playing and tighten it.
        if (prev) { source = prev.source; scene = prev.scene; library = prev.library; look.form = prev.look.form; }
        look.density = 1.1; look.motion = artist.motion * 1.3;
        break;
      case 'drop':
        arrive = 'cut';
        look.density = 1.25 * peak;
        if (r() < vj.sceneDrops) { source = 'pulse-scene'; scene = s.scene; }
        else if (libRoll < vj.library * 0.8) fromLibrary('fierce');
        break;
      case 'breakdown':
        look.density = 0.7; look.follow = vj.follow * 0.7; look.motion = artist.motion * 0.5;
        // Breakdowns go hypnotic: half the time the sacred mandala (the section's scene) holds the room.
        if (libRoll < 0.5) { source = 'pulse-scene'; scene = s.scene; }
        else if (libRoll < 0.5 + vj.library * 0.3) fromLibrary('calm');
        break;
      case 'unique':
        look.form = 2; look.follow = 1; look.density = 1.05;
        if (s.section === 'drop') arrive = 'cut';
        // The listener's own section: their mandala most of the time, NoteField otherwise.
        if (libRoll < 0.6) { source = 'pulse-scene'; scene = s.scene; }
        break;
      case 'outro': look.density = 0.7; look.motion = artist.motion * 0.7; break;
    }
    look.density = clamp(look.density, 0.4, 1.4);
    if (opts.lowPower) { source = 'notefield'; scene = undefined; library = undefined; look.density = Math.min(look.density, 1); }
    else if (source === 'library' && opts.library === false) { source = 'notefield'; library = undefined; }
    let intent = INTENT[kind] ?? INTENT.groove;
    if (source === 'library' && library) intent = `${intent} From the library: the ${library.set} set, ${LIBRARY_INTENT[library.mood]}.`;
    const cue: VjCue = { startBeat: s.startBar * 4, endBeat: (s.startBar + s.bars) * 4, source, scene, library, look, arrive, intent };
    // A recurring visual motif, held through the build. Keep the other VJs' drop choices.
    if ((opts.liveLight ?? !opts.lowPower) && (kind === 'intro' || kind === 'breakdown' ||
        (kind === 'build' && prev?.light) || (kind === 'groove' && vj.id === 'sela-moraes'))) {
      cue.source = 'pulse-scene';
      cue.light = light;
      cue.scene = undefined;
      cue.library = undefined;
      cue.arrive = 'fade';
      cue.intent = INTENT[kind] ?? INTENT.groove;
    }
    cues.push(cue);
    prev = cue;
  }
  return {
    vj: { id: vj.id, name: vj.name, title: vj.title },
    artist: { id: artist.id, name: artist.name, title: artist.title },
    statement: vj.statement,
    cues,
  };
}

/** The cue playing at `beat`. */
export function cueAt(show: VjShow, beat: number): VjCue {
  let cur = show.cues[0];
  for (const c of show.cues) if (c.startBeat <= beat) cur = c; else break;
  return cur;
}
