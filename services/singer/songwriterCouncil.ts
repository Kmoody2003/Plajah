// The Songwriter Council: original lyricist personas who write Vesper's songs, and an editor who
// sends weak ones back.
//
// Like the Composer and Producer councils (services/melos/council/signatureCouncils.ts), each seat
// has an original name and voice; `inspiredBy` is an internal note only, never shown and never sent
// to a model. A song is drafted by one writer to a brief, checked by the deterministic gates
// (lyricGates.ts), judged by the editor seat, and rewritten until both pass or the rounds run out.
// The text model is passed in (the platform's default text lane), so this file has no keys.

import { AABA_BALLAD, checkLyrics, type FormSpec, type GateReport, type SongLyrics } from './lyricGates';
import type { Pronouncer } from './pronounce';

export type LaneFn = (system: string, user: string, maxTokens?: number, opts?: { json?: boolean; temperature?: number }) => Promise<string>;

export interface LyricistSeat {
  id: string;
  name: string;
  title: string;
  /** Internal reference only: never shown, never sent to a model. */
  inspiredBy: string;
  craft: string;
  rules: string[];
  avoids: string[];
}

export const LYRICISTS: LyricistSeat[] = [
  {
    id: 'cole-marrow', name: 'Cole Marrow', title: 'The Wit', inspiredBy: 'Cole Porter',
    craft: 'Urbane, playful wordplay; internal rhymes; a sly turn of phrase in the last line of each section.',
    rules: ['Plant one internal rhyme per section.', 'Let the last line twist the meaning of the title.'],
    avoids: ['sentimentality without a wink'],
  },
  {
    id: 'ida-fairweather', name: 'Ida Fairweather', title: 'The Torch Writer', inspiredBy: 'Dorothy Fields',
    craft: 'Plain, warm, conversational English that sounds sung, not written; small real-life details that ache.',
    rules: ['Every verse needs one concrete object you could hold.', 'Say the feeling through the object, never name it outright.'],
    avoids: ['abstract nouns like love, heart, soul standing alone'],
  },
  {
    id: 'hollis-grey', name: 'Hollis Grey', title: 'The Plainspoken', inspiredBy: 'Johnny Mercer',
    craft: 'American vernacular, weather and roads and rivers; images from a particular town; easy swing in the vowels.',
    rules: ['Name a place or a time of day.', 'Favour open vowels on the long notes (low, home, day, blue).'],
    avoids: ['fancy words a singer would trip on'],
  },
  {
    id: 'mae-lindqvist', name: 'Mae Lindqvist', title: 'The Storyteller', inspiredBy: 'Joni Mitchell',
    craft: 'A little story with a before and after; the bridge changes the point of view.',
    rules: ['Something must change between the first A and the last A.', 'The bridge looks at the story from somewhere else.'],
    avoids: ['lists of feelings with no event'],
  },
  {
    id: 'theo-banks', name: 'Theo Banks', title: 'The Hook Maker', inspiredBy: 'Max Martin',
    craft: 'Melodic math: a title phrase that lands on the strongest beat and returns where the ear expects it.',
    rules: ['The title closes the first, second and last A sections.', 'Keep line lengths matched across the A sections.'],
    avoids: ['a title that never comes back'],
  },
  {
    id: 'sable-mercer', name: 'Sable Mercer', title: 'The Velvet Scar', inspiredBy: 'Mark Lanegan',
    craft: 'Sultry, seductive, primal and scarred post-grunge club-noir poetry: intimate whispered verses over upright bass and lush strings, breathless silence-pocket turnarounds, and physical call-and-response rodeo chants whose final syllables can be chopped into footwork hooks.',
    rules: [
      'Contrast nocturnal, tactile intimacy (velvet, dust, pulse, scar, breath) against raw dance-floor command phrases.',
      'Write one stripped two-to-four-word tension command right before the chorus turn so the beat can cut to dead air behind it.',
      'End chorus peaks on open, resonant syllables that survive chopped-and-screwed pitch drops and rhythmic stutter repeats.',
    ],
    avoids: ['polite pop clichés', 'over-crowded tongue-twisters that fight fast footwork or breakbeat pockets'],
  },
];

export const EDITOR = {
  id: 'ruth-calder', name: 'Ruth Calder', title: 'The Editor', inspiredBy: 'Stephen Sondheim',
  rules: [
    'Clarity first: every line must be understood the first time it is sung.',
    'True rhymes on the rhyme lines; no padding words to fill a beat.',
    'Content dictates form: each line earns its place.',
    'Fresh images over stock phrases; one clear story or feeling per song.',
    'Nothing borrowed: no line, title or hook from an existing song.',
  ],
};

export interface SongBrief {
  /** The jazz stop or style it is for (8.9 style id, or "pulse", "kids", ...). */
  style: string;
  mood: string;
  theme: string;
  /** Who sings it, in a phrase ("a low, smoky contralto, late at night"). */
  voice: string;
  form?: FormSpec;
  /** Titles already in her bank (don't repeat). */
  avoidTitles?: string[];
  /** Family-safe daytime audience (default true). */
  daytime?: boolean;
}

export interface CriticVerdict { score: number; images: number; story: number; freshness: number; singability: number; borrowed: boolean; notes: string[] }

export interface WrittenSong {
  song: SongLyrics;
  seat: string;
  gates: GateReport;
  critic: CriticVerdict;
  rounds: number;
  accepted: boolean;
  history: Array<{ round: number; gateScore: number; criticScore: number }>;
}

function formText(form: FormSpec): string {
  const pairs = form.rhymePairs.map(([a, b]) => `lines ${a + 1} and ${b + 1}`).join(', ');
  return `${form.shape.join('')} form: ${form.shape.length} sections (${form.shape.join(', ')}), ${form.linesPerSection} lines each, `
    + `${form.syllables[0]}–${form.syllables[1]} syllables a line (A sections share one tune, so their matching lines must have nearly the same syllable count), `
    + `${pairs} rhyme in every section (true rhymes).`;
}

function parseJson<T>(text: string): T {
  const m = text.match(/\{[\s\S]*\}/);
  return JSON.parse(m ? m[0] : text) as T;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export async function writeSong(brief: SongBrief, lane: LaneFn, pron: Pronouncer, opts: { bank?: SongLyrics[]; maxRounds?: number; seatId?: string } = {}): Promise<WrittenSong> {
  const form = brief.form ?? AABA_BALLAD;
  const seat = LYRICISTS.find((s) => s.id === opts.seatId) ?? LYRICISTS[hash(brief.theme + brief.mood) % LYRICISTS.length];
  const maxRounds = opts.maxRounds ?? 4;
  const system = [
    `You are ${seat.name}, ${seat.title}, a lyricist on Plajah's Songwriter Council writing original songs for Vesper Hale, Plajah's virtual jazz singer.`,
    `Your craft: ${seat.craft}`,
    `Your rules: ${seat.rules.join(' ')}`,
    `You avoid: ${seat.avoids.join('; ')}.`,
    `House rules: ${EDITOR.rules.join(' ')}`,
    brief.daytime === false ? '' : 'It airs in the daytime to all ages: no drinking, drugs, swearing or sexual content.',
    'Write only original words. Reply with JSON only: {"title": string, "sections": [{"label": "A"|"B", "lines": string[]}]}.',
  ].filter(Boolean).join('\n');
  const ask = [
    `Brief: a ${brief.mood} song for the ${brief.style} set. Theme: ${brief.theme}. Sung by ${brief.voice}.`,
    formText(form),
    'The title must come back at least twice (it closes A sections). Plain words a singer can sing; no hyphens, no stage directions.',
    brief.avoidTitles?.length ? `Do not reuse these titles: ${brief.avoidTitles.join('; ')}.` : '',
  ].filter(Boolean).join('\n');

  const history: WrittenSong['history'] = [];
  let song: SongLyrics | null = null;
  let gates: GateReport | null = null;
  let critic: CriticVerdict = { score: 0, images: 0, story: 0, freshness: 0, singability: 0, borrowed: false, notes: [] };
  let feedback = '';
  let round = 0;
  for (round = 1; round <= maxRounds; round++) {
    const user = song
      ? `${ask}\n\nYour last draft:\n${JSON.stringify(song)}\n\nRevise it. Fix every point:\n${feedback}\nKeep what works; reply with the whole song as JSON.`
      : ask;
    try {
      song = parseJson<SongLyrics>(await lane(system, user, 1200, { json: true, temperature: round === 1 ? 0.9 : 0.6 }));
      song.sections = (song.sections ?? []).map((s) => ({ label: s.label, lines: (s.lines ?? []).map((l) => String(l).replace(/[-–—]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\bi\b/g, 'I').replace(/^./, (c) => c.toUpperCase())) }));
    } catch {
      feedback = 'Your reply was not valid JSON in the required shape.';
      continue;
    }
    gates = checkLyrics(song, form, pron, opts.bank);
    critic = await judge(song, brief, lane);
    history.push({ round, gateScore: gates.score, criticScore: critic.score });
    if (gates.pass && critic.score >= 7 && !critic.borrowed) break;
    feedback = [
      ...gates.issues.map((i) => `- ${i.text}`),
      ...critic.notes.map((n) => `- (editor) ${n}`),
      critic.borrowed ? '- (editor) a line or hook sounds borrowed from an existing song: replace it.' : '',
    ].filter(Boolean).join('\n');
  }
  const accepted = !!gates?.pass && critic.score >= 7 && !critic.borrowed;
  return { song: song ?? { title: '', sections: [] }, seat: seat.id, gates: gates ?? checkLyrics({ title: '', sections: [] }, form, pron), critic, rounds: Math.min(round, maxRounds), accepted, history };
}

/** The editor's read: scores 1–10 and specific notes. */
export async function judge(song: SongLyrics, brief: SongBrief, lane: LaneFn): Promise<CriticVerdict> {
  const system = [
    `You are ${EDITOR.name}, ${EDITOR.title} of Plajah's Songwriter Council. You are exacting and kind.`,
    `Your standards: ${EDITOR.rules.join(' ')}`,
    'Score honestly; 7 means good enough for broadcast, 9 means a standard people would hum.',
    'Reply with JSON only: {"score": 1-10, "images": 1-10, "story": 1-10, "freshness": 1-10, "singability": 1-10, "borrowed": boolean, "notes": string[] (at most 5, each a specific fix naming the line)}.',
  ].join('\n');
  const user = `Brief: ${brief.mood}, ${brief.style}, theme "${brief.theme}", for ${brief.voice}.\nSong:\n${song.title}\n\n${song.sections.map((s) => `[${s.label}]\n${s.lines.join('\n')}`).join('\n\n')}`;
  try {
    const v = parseJson<CriticVerdict>(await lane(system, user, 600, { json: true, temperature: 0.2 }));
    return { score: Number(v.score) || 0, images: Number(v.images) || 0, story: Number(v.story) || 0, freshness: Number(v.freshness) || 0, singability: Number(v.singability) || 0, borrowed: !!v.borrowed, notes: (v.notes ?? []).slice(0, 5).map(String) };
  } catch {
    return { score: 0, images: 0, story: 0, freshness: 0, singability: 0, borrowed: false, notes: ['The editor could not read the song (model reply unreadable).'] };
  }
}
