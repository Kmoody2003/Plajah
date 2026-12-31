// Plajah Plan — work intent. Reads a calendar event, a meeting action item or a task and works out what
// real work it means on Plajah ("write the story and develop the characters" → a Tela script + a character
// bible + a Fabula project; "album session" → a Chora album production with song ideas already started).
//
// Pure: no Firebase, no DOM. The launcher (components/plan/workLauncher.ts) turns a WorkKit into a Plan
// project, its tasks and the app projects; the scout (services/plan/scout.ts) decides when to do it.

import type { PlanColor } from './model';
import { CANVAS_BRAND } from '../tela/telaBrand';

export type WorkApp = 'tela' | 'fabula' | 'chora' | 'build' | 'academia' | 'business' | 'stage' | 'newsstand';
export type KitId = 'story' | 'song' | 'album' | 'sermon' | 'video' | 'podcast' | 'build' | 'lesson' | 'business' | 'print' | 'deck';

export const WORK_APP_LABEL: Record<WorkApp, string> = {
  tela: CANVAS_BRAND, fabula: 'Fabula', chora: 'Chora', build: 'Plajah Build', academia: 'Academia', business: 'Business', stage: 'Stage', newsstand: 'Newsstand',
};

/** One thing to start in another app. `kind` is the adapter key in components/plan/workAdapters.ts. */
export interface WorkLaunch {
  app: WorkApp;
  kind: 'tela-screenplay' | 'tela-manuscript' | 'tela-characters' | 'tela-sermon' | 'tela-lesson' | 'tela-business-plan' | 'tela-show-notes'
    | 'tela-flyer' | 'tela-deck' | 'fabula-project' | 'chora-song' | 'chora-album' | 'build-project' | 'academia-lesson' | 'business-workspace';
  /** Name of the thing being made ("Night Harbor — Script"). */
  title: string;
  /** Content to pre-fill (lyrics, characters, song ideas, key/tempo…). Adapters read what they understand. */
  seed: WorkSeed;
}

export interface WorkSeed {
  workTitle: string;
  notes?: string;
  characters?: string[];
  songs?: string[];
  lyrics?: string;
  key?: string;
  tempo?: number;
  timeSignature?: string;
  genre?: string;
  dueDate?: string | null;
}

export interface WorkKitTask { title: string; checklist?: string[]; /** days before the event/due date (0 = that day) */ before?: number; app?: WorkApp }

export interface WorkKit {
  id: KitId;
  confidence: number;            // 0..1 — the scout only sets things up by itself above AUTO_SETUP_CONFIDENCE
  why: string;                   // shown to the person: what was understood
  projectName: string;
  color: PlanColor;
  launches: WorkLaunch[];
  tasks: WorkKitTask[];
  seed: WorkSeed;
}

export const AUTO_SETUP_CONFIDENCE = 0.75;

export interface IntentInput { title: string; notes?: string; dueDate?: string | null }

// ── reading the words ──────────────────────────────────────────────────────────────────────────────
const ACTION = /\b(write|writing|work(?:ing)? on|develop|draft|outline|record|recording|produce|producing|finish|start|create|compose|composing|edit|editing|shoot|shooting|film|design|plan|prep|prepare|build|rehears(?:e|al)|arrange|track|tracking|mix|block out|sketch|brainstorm|session|deadline|due)\b/i;

interface Rule { id: KitId; re: RegExp; weight: number }
// Order matters only for ties; the strongest match wins and compatible kits merge (story + video).
const RULES: Rule[] = [
  { id: 'album',    re: /\b(album|ep\b|e\.p\.|mixtape|lp\b|record project|tracklist|track list)\b/i, weight: 0.6 },
  { id: 'song',     re: /\b(song|single|lyrics?|hook|chorus|verse|melody|beat|demo|songwrit\w*|cowrit\w*|co-writ\w*|staff ?pad|sheet music|arrangement)\b/i, weight: 0.55 },
  { id: 'story',    re: /\b(story|stories|novel|novella|short story|screenplay|script|teleplay|stage play|play\b|book|chapter|manuscript|characters?|world ?building|plot|treatment|logline|comic|graphic novel)\b/i, weight: 0.55 },
  { id: 'video',    re: /\b(video|vlog|music video|short film|film|documentary|episode|reel|trailer|b-roll|edit day|footage|youtube)\b/i, weight: 0.5 },
  { id: 'podcast',  re: /\b(podcast|episode recording|interview recording|show notes)\b/i, weight: 0.55 },
  { id: 'sermon',   re: /\b(sermon|homily|preach\w*|message prep|bible study|devotional|teaching series)\b/i, weight: 0.6 },
  { id: 'lesson',   re: /\b(lesson|lesson plan|class prep|curriculum|syllabus|lecture|course|unit plan|teach(?:ing)?\b|workshop)\b/i, weight: 0.5 },
  { id: 'build',    re: /\b(floor ?plan|blueprint|renovat\w*|remodel|cad\b|bim\b|addition|deck build|site plan|permit drawings?|kitchen|basement|garage|construction|elevation drawings?)\b/i, weight: 0.55 },
  { id: 'business', re: /\b(business plan|start(?:ing)? a business|llc|launch (?:my|the|our) (?:business|store|shop|brand)|marketing plan|pitch to investors|go-to-market|bookkeeping|budget plan|grand opening)\b/i, weight: 0.55 },
  { id: 'print',    re: /\b(flyer|poster|bulletin|program booklet|brochure|postcard|invitation|banner|menu design)\b/i, weight: 0.5 },
  { id: 'deck',     re: /\b(presentation|slide ?deck|slides|pitch deck|keynote)\b/i, weight: 0.5 },
];

/** Words that mean "go and consume" rather than "go and make" — never set up work for these. */
const CONSUME = /\b(listen(?:ing)? (?:to|party)|album release|release party|premiere of|watch(?:ing)?|movie night|concert|show at|tickets?|book club|read(?:ing)? (?:the|a)\b|attend\w*|birthday)\b/i;

const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15 };

/** The name of the work: a quoted title, "called X", or the event title without the verbs. */
export function workTitle(text: string, kit: KitId): string {
  const q = text.match(/["“'‘]([^"”'’]{2,80})["”'’]/);
  if (q) return tidy(q[1]);
  const called = text.match(/\b(?:called|titled|named|for)\s+([A-Z][\w'’-]*(?:\s+(?:[A-Z][\w'’-]*|of|the|and|in|a|on|to)){0,6})/);
  if (called && !/^(The|A)$/.test(called[1].trim())) return tidy(called[1]);
  const firstLine = text.split(/\n/)[0].trim();
  const colon = firstLine.match(/^[^:]{2,40}:\s*(.{2,80})$/);   // "Album session: Kingdom Come" → "Kingdom Come"
  let base = colon ? colon[1] : firstLine;
  base = base
    .replace(/\b(write|writing|work(?:ing)? on|develop(?:ing)?|draft(?:ing)?|outline|record(?:ing)?|produce|producing|finish|start|create|compose|edit(?:ing)?|shoot(?:ing)?|design|plan|prep(?:are)?|build|rehearse|session|deadline|due|the|my|our|a|an|new)\b/gi, ' ')
    .replace(/\b(and|&|\+)\s*(develop\w*\s+)?characters?\b.*/i, ' ')
    .replace(/\s{2,}/g, ' ').trim();
  const generic: Record<KitId, string> = {
    story: 'New story', song: 'New song', album: 'New album', sermon: 'Sermon', video: 'New video', podcast: 'Podcast episode',
    build: 'Build project', lesson: 'Lesson', business: 'Business plan', print: 'Print piece', deck: 'Presentation',
  };
  if (!base || base.length < 2 || RULES.find(r => r.id === kit)?.re.test(base) && base.split(' ').length <= 2) return generic[kit];
  return tidy(base);
}
const tidy = (s: string) => s.trim().replace(/[.,;:!?-]+$/, '').replace(/^\w/, c => c.toUpperCase()).slice(0, 80);

/** "characters: Mara, Eli and the Warden" / "develop Mara and Eli" → names. */
export function characterNames(text: string): string[] {
  const m = text.match(/characters?\s*(?::|—|-|like|named|incl(?:uding)?\.?)\s*([^\n.;]+)/i)
    ?? text.match(/develop(?:ing)?\s+((?:[A-Z][a-z'’]+)(?:\s*(?:,|and|&)\s*(?:the\s+)?[A-Z][a-z'’]+)+)/);
  if (!m) return [];
  return m[1].split(/\s*(?:,|\band\b|&)\s*/).map(s => s.trim()).filter(s => s && s.length <= 40 && /^[\p{L}'’ -]+$/u.test(s)).slice(0, 12);
}

/** "8 songs", "ten tracks" → 8 / 10. */
export function songCount(text: string): number | null {
  const m = text.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)[- ](?:new\s+)?(songs?|tracks?|cuts|records)\b/i);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUM_WORDS[m[1].toLowerCase()];
  return n >= 1 && n <= 30 ? n : null;
}

/** Song titles written in the notes: "songs: Rise, Undertow, Glass House" or a dashed list. */
export function songTitles(text: string): string[] {
  const line = text.match(/(?:songs?|tracks?|tracklist|track list)\s*:\s*([^\n]+)/i);
  if (line) return line[1].split(/\s*[,;|]\s*/).map(tidy).filter(Boolean).slice(0, 30);
  const bullets = [...text.matchAll(/^\s*(?:[-*•]|\d+[.)])\s+(.{2,60})$/gm)].map(m => tidy(m[1]));
  return bullets.length >= 2 ? bullets.slice(0, 30) : [];
}

export function musicFacts(text: string): Pick<WorkSeed, 'key' | 'tempo' | 'timeSignature' | 'genre' | 'lyrics'> {
  const key = text.match(/\b(?:in(?: the key of)?|key(?: of)?:?)\s+([A-G](?:#|♯|b|♭)?)\s*(major|minor|maj|min|m\b)?/);
  const tempo = text.match(/\b(\d{2,3})\s*bpm\b/i);
  const ts = text.match(/\b([2-9]|1[0-2])\/(2|4|8|16)\b/);
  const genre = text.match(/\b(gospel|worship|hip[- ]?hop|r&b|rnb|soul|jazz|rock|pop|country|folk|classical|orchestral|lo-?fi|afrobeats?|reggae|trap|deep house|house music|edm|blues|ambient)\b/i);   // never bare "house" — song titles
  const lyr = text.match(/lyrics?\s*:\s*([\s\S]{2,2000})$/i);
  const mode = key?.[2] ? (/^m(in(or)?)?$/i.test(key[2]) ? ' minor' : ' major') : '';
  return {
    ...(key ? { key: `${key[1].replace('♯', '#').replace('♭', 'b')}${mode}` } : {}),
    ...(tempo && Number(tempo[1]) >= 30 && Number(tempo[1]) <= 300 ? { tempo: Number(tempo[1]) } : {}),
    ...(ts ? { timeSignature: `${ts[1]}/${ts[2]}` } : {}),
    ...(genre ? { genre: genre[1].toLowerCase().replace(' music', '') } : {}),
    ...(lyr ? { lyrics: lyr[1].trim() } : {}),
  };
}

// ── kits ───────────────────────────────────────────────────────────────────────────────────────────
function build(id: KitId, conf: number, input: IntentInput, text: string): WorkKit {
  const title = workTitle(input.title + (input.notes ? `\n${input.notes}` : ''), id);
  const seed: WorkSeed = { workTitle: title, notes: input.notes?.slice(0, 4000), dueDate: input.dueDate ?? null };
  const L = (app: WorkApp, kind: WorkLaunch['kind'], suffix: string): WorkLaunch => ({ app, kind, title: suffix ? `${title} — ${suffix}` : title, seed });
  switch (id) {
    case 'story': {
      const chars = characterNames(text);
      const screen = /\b(screenplay|script|teleplay|film|short film|movie|episode|series|pilot|stage play|play)\b/i.test(text);
      Object.assign(seed, chars.length ? { characters: chars } : {});
      return {
        id, confidence: conf, color: 'purple', seed, projectName: title,
        why: `${screen ? 'A script' : 'A story'}${chars.length ? ` with ${chars.length} character${chars.length > 1 ? 's' : ''}` : ''} to write`,
        launches: [
          L('tela', screen ? 'tela-screenplay' : 'tela-manuscript', screen ? 'Script' : 'Manuscript'),
          L('tela', 'tela-characters', 'Characters'),
          L('fabula', 'fabula-project', ''),
        ],
        tasks: [
          { title: `Logline + outline for ${title}`, before: 5, app: 'tela', checklist: ['One-sentence logline', 'Beginning / middle / end', 'Scene list'] },
          { title: `Develop the characters`, before: 4, app: 'tela', checklist: chars.length ? chars.map(c => `${c}: want, wound, voice`) : ['Lead: want, wound, voice', 'Opponent', 'Supporting cast'] },
          { title: `First draft of ${title}`, before: 1, app: 'tela' },
          { title: `Board the story in Fabula`, before: 0, app: 'fabula', checklist: ['Import the script', 'Scene cards', 'Temp shots / reference'] },
        ],
      };
    }
    case 'song': {
      Object.assign(seed, musicFacts(text));
      return {
        id, confidence: conf, color: 'magenta', seed, projectName: title,
        why: `A song to write${seed.key ? ` in ${seed.key}` : ''}${seed.tempo ? ` at ${seed.tempo} bpm` : ''}`,
        launches: [L('chora', 'chora-song', '')],
        tasks: [
          { title: `Lyrics + melody for ${title}`, before: 1, app: 'chora', checklist: ['Hook', 'Verse 1', 'Chorus', 'Verse 2', 'Bridge'] },
          { title: `Chart it on the staff pad`, before: 0, app: 'chora' },
          { title: `Demo ${title}`, before: 0, app: 'chora' },
        ],
      };
    }
    case 'album': {
      const named = songTitles(input.notes ?? '');
      const n = named.length || songCount(text) || (/\bep\b|e\.p\./i.test(text) ? 5 : 10);
      const songs = named.length ? named : Array.from({ length: n }, (_, i) => `Song idea ${i + 1}`);
      Object.assign(seed, musicFacts(text), { songs });
      return {
        id, confidence: conf, color: 'magenta', seed, projectName: title,
        why: `An album production with ${songs.length} song${songs.length > 1 ? 's' : ''} started`,
        launches: [L('chora', 'chora-album', '')],
        tasks: [
          { title: `Write the songs for ${title}`, before: 14, app: 'chora', checklist: songs.slice(0, 30) },
          { title: `Pick the tracklist + order`, before: 7, app: 'chora' },
          { title: `Record + produce`, before: 3, app: 'chora', checklist: ['Scratch vocals', 'Arrangements', 'Final takes'] },
          { title: `Mix + master`, before: 0, app: 'chora' },
        ],
      };
    }
    case 'video':
      return {
        id, confidence: conf, color: 'cyan', seed, projectName: title, why: 'A video to make',
        launches: [L('fabula', 'fabula-project', ''), L('tela', 'tela-screenplay', 'Shot list + script')],
        tasks: [
          { title: `Script + shot list for ${title}`, before: 3, app: 'tela' },
          { title: `Shoot`, before: 1, app: 'fabula', checklist: ['Gear check', 'Locations', 'Talent call times'] },
          { title: `Edit ${title}`, before: 0, app: 'fabula' },
        ],
      };
    case 'podcast':
      return {
        id, confidence: conf, color: 'orange', seed, projectName: title, why: 'A podcast episode to record',
        launches: [L('tela', 'tela-show-notes', 'Show notes'), L('fabula', 'fabula-project', 'Edit')],
        tasks: [
          { title: `Run-of-show + questions`, before: 2, app: 'tela' },
          { title: `Record ${title}`, before: 0 },
          { title: `Edit + show notes`, before: -2, app: 'fabula' },
        ],
      };
    case 'sermon':
      return {
        id, confidence: conf, color: 'lilac', seed, projectName: title, why: 'A message to prepare',
        launches: [L('tela', 'tela-sermon', '')],
        tasks: [
          { title: `Study the passage`, before: 4, app: 'tela' },
          { title: `Outline ${title}`, before: 3, app: 'tela', checklist: ['Big idea', 'Points', 'Illustrations', 'Application'] },
          { title: `Final manuscript + slides`, before: 1, app: 'tela' },
        ],
      };
    case 'lesson':
      return {
        id, confidence: conf, color: 'green', seed, projectName: title, why: 'A lesson to prepare',
        launches: [L('tela', 'tela-lesson', 'Lesson plan'), L('academia', 'academia-lesson', '')],
        tasks: [
          { title: `Objectives + plan for ${title}`, before: 3, app: 'tela' },
          { title: `Build materials in Academia`, before: 1, app: 'academia', checklist: ['Slides / handout', 'Practice', 'Check for understanding'] },
        ],
      };
    case 'build':
      return {
        id, confidence: conf, color: 'orange', seed, projectName: title, why: 'Something to design and build',
        launches: [L('build', 'build-project', '')],
        tasks: [
          { title: `Measure + site notes`, before: 7, app: 'build' },
          { title: `Draw the plan for ${title}`, before: 3, app: 'build' },
          { title: `Materials + budget`, before: 1, app: 'build' },
        ],
      };
    case 'business':
      return {
        id, confidence: conf, color: 'green', seed, projectName: title, why: 'A business step to plan',
        launches: [L('tela', 'tela-business-plan', 'Plan'), L('business', 'business-workspace', '')],
        tasks: [
          { title: `Write the plan for ${title}`, before: 5, app: 'tela', checklist: ['Customer', 'Offer + price', 'Money: costs and first 90 days'] },
          { title: `Set up the business stack`, before: 2, app: 'business' },
        ],
      };
    case 'print':
      return {
        id, confidence: conf, color: 'cyan', seed, projectName: title, why: 'A print piece to design',
        launches: [L('tela', 'tela-flyer', '')],
        tasks: [{ title: `Design ${title}`, before: 3, app: 'tela' }, { title: `Proof + approve`, before: 2, app: 'tela' }, { title: `Send to print`, before: 1, app: 'tela' }],
      };
    case 'deck':
      return {
        id, confidence: conf, color: 'purple', seed, projectName: title, why: 'A presentation to build',
        launches: [L('tela', 'tela-deck', '')],
        tasks: [{ title: `Story + outline for ${title}`, before: 3, app: 'tela' }, { title: `Build the slides`, before: 1, app: 'tela' }, { title: `Rehearse`, before: 0 }],
      };
  }
}

/** Every kit the text could mean, strongest first. Empty when it is not work Plajah can start. */
export function inferWorkKits(input: IntentInput): WorkKit[] {
  const text = `${input.title}\n${input.notes ?? ''}`.trim();
  if (!text || CONSUME.test(input.title) && !ACTION.test(input.title)) return [];
  const action = ACTION.test(text) ? 0.25 : 0;
  const inTitle = (r: Rule) => (r.re.test(input.title) ? 0.1 : 0);
  let hits = RULES.filter(r => r.re.test(text)).map(r => ({ id: r.id, conf: Math.min(0.98, r.weight + action + inTitle(r)) }));
  // An album already covers its songs; a story with a film word stays a story (it carries the Fabula project).
  if (hits.some(h => h.id === 'album')) hits = hits.filter(h => h.id !== 'song');
  if (hits.some(h => h.id === 'story')) hits = hits.filter(h => h.id !== 'video');
  if (hits.some(h => h.id === 'podcast')) hits = hits.filter(h => h.id !== 'video');
  if (hits.some(h => h.id === 'sermon')) hits = hits.filter(h => h.id !== 'lesson');
  return hits.sort((a, b) => b.conf - a.conf).map(h => build(h.id, h.conf, input, text));
}

/** The one kit to act on, if any. */
export function inferWorkKit(input: IntentInput): WorkKit | null { return inferWorkKits(input)[0] ?? null; }
