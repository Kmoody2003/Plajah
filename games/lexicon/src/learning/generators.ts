// One generator per Lexicon skill. Each makes a four-choice challenge in Lexicon's rescue card, and every wrong choice carries
// the misconception that produces it (plan §5), a line of feedback for that slip, the worked steps of the item, and a first-
// step nudge (plan §7). Word weights always print the letter values: the player never memorises A=1…Z=26 (Kenne's rule).
// All content here is original to Plajah.
import { letterValue, wordValue, type Challenge, type ChallengeKind, type LexEntry, type Rng } from '../../../../playkit/learning/challenges';

export interface LearnChallenge extends Challenge {
  skill: string;
  /** per choice: the misconception tag that leads there (null on the right answer) */
  tags: (string | null)[];
  /** per choice: what to say when that choice is picked (null on the right answer) */
  why: (string | null)[];
  /** the worked solution of this item, step by step */
  steps: string[];
  /** a first-step nudge that doesn't give the answer away */
  nudge: string;
}

export interface GenCtx {
  rng: Rng;
  bank: readonly LexEntry[];
  /** content the story still needs (words for villagers and gates) */
  prefer?: (e: LexEntry) => boolean;
}

type Gen = (ctx: GenCtx) => LearnChallenge;
interface Wrong { v: string | number; tag: string; why: string }

const ri = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = <T,>(rng: Rng, a: readonly T[]): T => a[Math.floor(rng() * a.length)]!;

/** Assembles a challenge: dedupes distractors, tops up numeric ones with near misses, shuffles. */
function make(rng: Rng, skill: string, kind: ChallengeKind, prompt: string, sub: string, correct: string | number, wrongs: Wrong[], steps: string[], nudge: string, entry?: LexEntry): LearnChallenge {
  const c = String(correct);
  const used = new Set([c]);
  const ws: Wrong[] = [];
  for (const w of wrongs) {
    const v = String(w.v);
    if (used.has(v) || (typeof w.v === 'number' && (w.v < 0 || !Number.isInteger(w.v)))) continue;
    used.add(v); ws.push({ ...w, v });
    if (ws.length === 3) break;
  }
  if (typeof correct === 'number') {
    for (const d of [1, -1, 2, -2, 10, -10, 3, -3, 5]) {
      if (ws.length === 3) break;
      const v = correct + d;
      if (v < 0 || used.has(String(v))) continue;
      used.add(String(v));
      ws.push({ v: String(v), tag: Math.abs(d) <= 2 ? 'math.off_by_one' : Math.abs(d) === 10 ? 'math.place_value' : 'math.near_miss', why: Math.abs(d) <= 2 ? 'So close: check the last step again.' : Math.abs(d) === 10 ? 'Check the tens: is that digit in the right place?' : 'Not quite: work it through step by step.' });
    }
  }
  if (ws.length < 3) throw new Error(`${skill}: could not build three distractors for ${prompt}`);
  const all: { v: string; tag: string | null; why: string | null }[] = [{ v: c, tag: null, why: null }, ...ws.map((w) => ({ v: String(w.v), tag: w.tag, why: w.why }))];
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [all[i], all[j]] = [all[j]!, all[i]!]; }
  return { kind, skill, prompt, sub, choices: all.map((a) => a.v), answer: all.findIndex((a) => a.tag === null), tags: all.map((a) => a.tag), why: all.map((a) => a.why), steps, nudge, ...(entry ? { entry } : {}) };
}

function poolOf(ctx: GenCtx, ok: (e: LexEntry) => boolean): LexEntry[] {
  const base = ctx.bank.filter(ok);
  const pref = ctx.prefer ? base.filter(ctx.prefer) : [];
  return pref.length ? pref : base;
}

// ── maths ──

function add20({ rng }: GenCtx): LearnChallenge {
  const a = ri(rng, 3, 9), b = ri(rng, Math.max(2, 11 - a), 9), s = a + b;
  const fill = 10 - a, rest = b - fill;
  return make(rng, 'math.add20', 'arith', `${a} + ${b} = ?`, 'Numerals bind the word. Break the bond.', s, [
    { v: s - 1, tag: 'math.off_by_one', why: 'One short: count on from the bigger number, and say each step.' },
    { v: Math.abs(a - b), tag: 'math.sub_for_add', why: `That's the difference. "+" means put the two groups together.` },
    { v: s + 1, tag: 'math.off_by_one', why: 'One too many: start counting from the next number, not the first one.' },
  ], rest > 0 ? [`${a} + ${fill} = 10`, `${b} − ${fill} = ${rest} still to add`, `10 + ${rest} = ${s}`] : [`${a} + ${b} = ${s}`], `Make a ten first: what goes with ${a} to make 10?`);
}

function sub20({ rng }: GenCtx): LearnChallenge {
  const a = ri(rng, 11, 18), b = ri(rng, (a % 10) + 1, 9), d = a - b;
  const ones = a - 10;
  return make(rng, 'math.sub20', 'arith', `${a} − ${b} = ?`, 'Numerals bind the word. Break the bond.', d, [
    { v: a + b, tag: 'math.add_for_sub', why: `That's ${a} plus ${b}. Taking away makes it smaller.` },
    { v: 10 + Math.abs(b - ones), tag: 'math.smaller_from_larger', why: `You took ${ones} from ${b} instead. Take ${b} from ${a}: go back to 10 first.` },
    { v: d + 1, tag: 'math.off_by_one', why: 'One off: count back again, one jump per number.' },
  ], [`${a} − ${ones} = 10`, `${b} − ${ones} = ${b - ones} still to take`, `10 − ${b - ones} = ${d}`], `Go back to 10 first: ${a} − ${ones} = 10.`);
}

function missingAddend({ rng }: GenCtx): LearnChallenge {
  const a = ri(rng, 3, 9), b = ri(rng, 2, 9), s = a + b;
  return make(rng, 'math.missing_addend', 'arith', `${a} + ? = ${s}`, 'One number has been unwritten. Find it.', b, [
    { v: a + s, tag: 'math.missing_add_inverse', why: `The missing part plus ${a} must make ${s}. What do you add to ${a} to reach ${s}?` },
    { v: s, tag: 'math.copied_total', why: `${s} is the total. The missing part is smaller than the total.` },
    { v: b + 1, tag: 'math.off_by_one', why: 'One off: count up from ' + a + ' to ' + s + ' again.' },
  ], [`Count up from ${a} to ${s}`, `${s} − ${a} = ${b}`, `Check: ${a} + ${b} = ${s}`], `Count up from ${a}. How many steps to ${s}?`);
}

function addsub100({ rng }: GenCtx): LearnChallenge {
  if (rng() < 0.5) {
    // addition with regrouping
    const ao = ri(rng, 1, 9), bo = ri(rng, 10 - ao, 9), at = ri(rng, 1, 6), bt = ri(rng, 1, 8 - at);
    const a = at * 10 + ao, b = bt * 10 + bo;
    const s = a + b;
    const noCarry = Math.floor(a / 10) * 10 + Math.floor(b / 10) * 10 + ((a % 10) + (b % 10)) % 10;
    const ones = (a % 10) + (b % 10);
    return make(rng, 'math.addsub100', 'arith', `${a} + ${b} = ?`, 'Numerals bind the word. Break the bond.', s, [
      { v: noCarry, tag: 'math.no_regroup', why: `The ones made ${ones}: that's a new ten to carry into the tens.` },
      { v: s + 10, tag: 'math.place_value', why: 'Check the tens: one ten too many.' },
      { v: s - 1, tag: 'math.off_by_one', why: 'One short: add the ones again.' },
    ], [`Ones: ${a % 10} + ${b % 10} = ${ones}, so write ${ones % 10} and carry 1 ten`, `Tens: ${Math.floor(a / 10)} + ${Math.floor(b / 10)} + 1 = ${Math.floor(s / 10)}`, `${a} + ${b} = ${s}`], `Add the ones first: ${a % 10} + ${b % 10}.`);
  }
  // subtraction with regrouping
  const ao = ri(rng, 0, 8), bo = ri(rng, ao + 1, 9), at = ri(rng, 3, 9), bt = ri(rng, 1, at - 1);
  const a = at * 10 + ao, b = bt * 10 + bo;
  const d = a - b;
  const swapped = (Math.floor(a / 10) - Math.floor(b / 10)) * 10 + Math.abs((a % 10) - (b % 10));
  return make(rng, 'math.addsub100', 'arith', `${a} − ${b} = ?`, 'Numerals bind the word. Break the bond.', d, [
    { v: swapped, tag: 'math.smaller_from_larger', why: `In the ones you took ${a % 10} from ${b % 10}. Borrow a ten: ${10 + (a % 10)} − ${b % 10}.` },
    { v: a + b, tag: 'math.add_for_sub', why: 'That added them. Taking away makes it smaller.' },
    { v: d + 10, tag: 'math.place_value', why: 'You borrowed a ten but kept it in the tens too. Cross it out.' },
  ], [`Ones: ${a % 10} is less than ${b % 10}, so borrow a ten: ${10 + (a % 10)} − ${b % 10} = ${(10 + (a % 10)) - (b % 10)}`, `Tens: ${Math.floor(a / 10) - 1} − ${Math.floor(b / 10)} = ${Math.floor(a / 10) - 1 - Math.floor(b / 10)}`, `${a} − ${b} = ${d}`], `Look at the ones: can you take ${b % 10} from ${a % 10}?`);
}

function mult({ rng }: GenCtx): LearnChallenge {
  const a = ri(rng, 3, 9), b = ri(rng, 3, 9), p = a * b;
  return make(rng, 'math.mult', 'arith', `${a} × ${b} = ?`, 'Numerals bind the word. Break the bond.', p, [
    { v: a + b, tag: 'math.mult_as_add', why: `That's ${a} + ${b}. Times means ${b} groups of ${a}.` },
    { v: p - a, tag: 'math.group_slip', why: `One group short: count ${b} groups of ${a}.` },
    { v: p + b, tag: 'math.group_slip', why: `One group too many: ${a} groups of ${b}, not ${a + 1}.` },
  ], [`${b} groups of ${a}`, Array.from({ length: b }, (_, i) => a * (i + 1)).join(', '), `${a} × ${b} = ${p}`], `Skip-count by ${a}, ${b} times.`);
}

function div({ rng }: GenCtx): LearnChallenge {
  const b = ri(rng, 2, 9), q = ri(rng, 3, 10), a = b * q;
  return make(rng, 'math.div', 'arith', `${a} ÷ ${b} = ?`, 'Share it fairly to break the bond.', q, [
    { v: a - b, tag: 'math.sub_for_div', why: `That took ${b} away once. Dividing asks how many groups of ${b} fit in ${a}.` },
    { v: q + 1, tag: 'math.fact_slip', why: `Check it: ${b} × ${q + 1} = ${b * (q + 1)}, not ${a}.` },
    { v: q - 1, tag: 'math.fact_slip', why: `Check it: ${b} × ${q - 1} = ${b * (q - 1)}, not ${a}.` },
  ], [`How many ${b}s make ${a}?`, `${b} × ${q} = ${a}`, `So ${a} ÷ ${b} = ${q}`], `Think of times: ${b} × ? = ${a}.`);
}

function missingFactor({ rng }: GenCtx): LearnChallenge {
  const a = ri(rng, 3, 9), b = ri(rng, 3, 9), p = a * b;
  return make(rng, 'math.missing_factor', 'arith', `${a} × ? = ${p}`, 'One number has been unwritten. Find it.', b, [
    { v: p - a, tag: 'math.missing_factor_as_sub', why: `That's ${p} − ${a}. The sign is ×: how many ${a}s make ${p}?` },
    { v: p, tag: 'math.copied_total', why: `${p} is the product. The missing factor is how many groups.` },
    { v: b + 1, tag: 'math.fact_slip', why: `Check it: ${a} × ${b + 1} = ${a * (b + 1)}.` },
  ], [`${p} ÷ ${a} = ?`, `${a} × ${b} = ${p}`, `The missing number is ${b}`], `Divide: ${p} ÷ ${a}.`);
}

function orderOps({ rng }: GenCtx): LearnChallenge {
  const b = ri(rng, 2, 6), c = ri(rng, 2, 6);
  if (rng() < 0.5) {
    const a = ri(rng, 2, 9), v = a + b * c;
    return make(rng, 'math.order_ops', 'arith', `${a} + ${b} × ${c} = ?`, 'The Numerals scrambled the order. Restore it.', v, [
      { v: (a + b) * c, tag: 'math.left_to_right', why: 'You went left to right. Multiply first, then add.' },
      { v: a + b + c, tag: 'math.mult_as_add', why: `× is not +: ${b} × ${c} = ${b * c}.` },
      { v: v + 1, tag: 'math.off_by_one', why: 'Nearly: check the last addition.' },
    ], [`Multiply first: ${b} × ${c} = ${b * c}`, `Then add: ${a} + ${b * c} = ${v}`], `Which comes first, × or +?`);
  }
  const a = b * c + ri(rng, 3, 20), v = a - b * c;
  return make(rng, 'math.order_ops', 'arith', `${a} − ${b} × ${c} = ?`, 'The Numerals scrambled the order. Restore it.', v, [
    { v: (a - b) * c, tag: 'math.left_to_right', why: 'You went left to right. Multiply first, then subtract.' },
    { v: a - b - c, tag: 'math.mult_as_add', why: `× is not +: ${b} × ${c} = ${b * c}.` },
    { v: v + 1, tag: 'math.off_by_one', why: 'Nearly: check the subtraction.' },
  ], [`Multiply first: ${b} × ${c} = ${b * c}`, `Then subtract: ${a} − ${b * c} = ${v}`], `Which comes first, × or −?`);
}

function algEval({ rng }: GenCtx): LearnChallenge {
  const m = ri(rng, 2, 7), n = ri(rng, 2, 9), k = ri(rng, 1, 12), v = m * n + k;
  return make(rng, 'alg.eval', 'arith', `${m}n + ${k}  when  n = ${n}`, 'Rune-math: put the number in for n.', v, [
    { v: m + n + k, tag: 'alg.juxtapose_add', why: `${m}n means ${m} × n, not ${m} + n.` },
    { v: m * 10 + n + k, tag: 'alg.juxtapose_digits', why: `${m}n is not the number ${m}${n}: it means ${m} × ${n}.` },
    { v: m * (n + k), tag: 'math.left_to_right', why: `Multiply ${m} × n first, then add ${k}.` },
  ], [`${m}n means ${m} × n`, `${m} × ${n} = ${m * n}`, `${m * n} + ${k} = ${v}`], `${m}n means ${m} × n. What is ${m} × ${n}?`);
}

function oneStep({ rng }: GenCtx): LearnChallenge {
  const n = ri(rng, 3, 15);
  if (rng() < 0.5) {
    const a = ri(rng, 4, 20), b = n + a;
    return make(rng, 'alg.one_step', 'arith', `n + ${a} = ${b}`, 'Find n to free the word.', n, [
      { v: b + a, tag: 'alg.inverse_skipped', why: `To undo +${a}, take ${a} away from both sides.` },
      { v: b, tag: 'math.copied_total', why: `${b} is n plus ${a}. n is ${a} less.` },
      { v: n + 1, tag: 'math.off_by_one', why: `Check: ${n + 1} + ${a} = ${n + 1 + a}.` },
    ], [`Undo +${a}: subtract ${a} from both sides`, `n = ${b} − ${a}`, `n = ${n}`], `What undoes "+${a}"?`);
  }
  const a = ri(rng, 2, 9), b = a * n;
  return make(rng, 'alg.one_step', 'arith', `${a}n = ${b}`, 'Find n to free the word.', n, [
    { v: b - a, tag: 'alg.wrong_inverse', why: `${a}n means ${a} × n. Undo × with ÷, not −.` },
    { v: b * a, tag: 'alg.inverse_skipped', why: `To undo × ${a}, divide both sides by ${a}.` },
    { v: n + 1, tag: 'math.fact_slip', why: `Check: ${a} × ${n + 1} = ${a * (n + 1)}.` },
  ], [`${a}n means ${a} × n`, `Undo × ${a}: divide both sides by ${a}`, `n = ${b} ÷ ${a} = ${n}`], `What undoes "× ${a}"?`);
}

function twoStep({ rng }: GenCtx): LearnChallenge {
  const a = ri(rng, 2, 6), n = ri(rng, 2, 12), b = ri(rng, 1, 15), c = a * n + b;
  const wrongs: Wrong[] = [];
  if ((c + b) % a === 0) wrongs.push({ v: (c + b) / a, tag: 'alg.sign_flip', why: `To undo +${b}, subtract ${b}; adding it moves the wrong way.` });
  const divFirst = Math.round(c / a) - b;
  wrongs.push({ v: divFirst, tag: 'alg.two_step_order', why: `Undo the +${b} first, then the × ${a}.` });
  wrongs.push({ v: c - b - a, tag: 'alg.wrong_inverse', why: `${a}n means ${a} × n: undo it by dividing, not subtracting.` });
  wrongs.push({ v: c - b, tag: 'alg.two_step_order', why: `That's ${a}n. One more step: divide by ${a}.` });
  return make(rng, 'alg.two_step', 'arith', `${a}n + ${b} = ${c}`, 'Two locks on this word. Open them in order.', n, wrongs,
    [`Undo +${b}: ${a}n = ${c} − ${b} = ${c - b}`, `Undo × ${a}: n = ${c - b} ÷ ${a}`, `n = ${n}`], `Peel the outside first: what undoes "+${b}"?`);
}

// ── words ──

const SHORT_VOWEL_WORDS: { w: string; def: string }[] = [
  { w: 'MEND', def: 'to heal what was torn' }, { w: 'INK', def: 'dark pigment meant to write' },
  { w: 'LOG', def: 'a fallen tree, cut to burn' }, { w: 'HUT', def: 'a small, simple house' },
  { w: 'MAP', def: 'a drawing that shows the way' }, { w: 'PEN', def: 'a tool that leaves words behind' },
  { w: 'SUN', def: 'the day-star' }, { w: 'WEB', def: 'silk a spider spins' },
  { w: 'FOX', def: 'a quick red animal with a bushy tail' }, { w: 'HILL', def: 'land that rises gently' },
  { w: 'LAMP', def: 'it holds a flame or a glow' }, { w: 'DRUM', def: 'you strike it and it answers' },
  { w: 'BELL', def: 'it rings when it swings' }, { w: 'RAFT', def: 'logs tied together to float' },
  { w: 'POND', def: 'a small, still water' }, { w: 'NEST', def: 'a home of twigs for eggs' },
];
const VOWEL_SOUND: Record<string, string> = { A: '"a" as in apple', E: '"e" as in egg', I: '"i" as in ink', O: '"o" as in otter', U: '"u" as in up' };

function shortVowel({ rng }: GenCtx): LearnChallenge {
  const it = pick(rng, SHORT_VOWEL_WORDS);
  const i = [...it.w].findIndex((c) => 'AEIOU'.includes(c));
  const v = it.w[i]!;
  const others = [...'AEIOU'].filter((c) => c !== v);
  const wrongs = others.map((o) => ({ v: o, tag: 'spell.vowel_swap', why: `Say it slowly: ${[...it.w].join('-').toLowerCase()}. The middle sound is ${VOWEL_SOUND[v]}.` }));
  for (let k = wrongs.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [wrongs[k], wrongs[j]] = [wrongs[j]!, wrongs[k]!]; }
  return make(rng, 'phon.short_vowel', 'letter', [...it.w].map((c, k) => (k === i ? '_' : c)).join(' '), `“${it.def}”`, v, wrongs,
    [`Say each sound: ${[...it.w].join('-').toLowerCase()}`, `The vowel sound is ${VOWEL_SOUND[v]}`, `${it.w}`], 'Say the word slowly, one sound at a time.');
}

const TEAM_WORDS: { w: string; team: string; def: string }[] = [
  { w: 'RAIN', team: 'AI', def: 'water falling from clouds' }, { w: 'TRAIL', team: 'AI', def: 'a path worn by feet' },
  { w: 'GROW', team: 'OW', def: 'to reach up from a seed' }, { w: 'SNOW', team: 'OW', def: 'frozen rain, soft and white' },
  { w: 'DREAM', team: 'EA', def: 'a story your sleep tells you' }, { w: 'LEAF', team: 'EA', def: 'a green hand on a branch' },
  { w: 'SEED', team: 'EE', def: 'a tree, folded small' }, { w: 'GREEN', team: 'EE', def: 'the colour of spring grass' },
  { w: 'BOAT', team: 'OA', def: 'it carries you over water' }, { w: 'CLOAK', team: 'OA', def: 'a long coat without sleeves' },
];
const TEAM_ALTS: Record<string, Wrong[]> = {
  AI: [{ v: 'AY', tag: 'spell.team_swap', why: '"ay" usually ends a word (DAY); in the middle it is "ai".' }, { v: 'A', tag: 'spell.team_split', why: 'Two letters, one sound: "ai" as in RAIN.' }, { v: 'IA', tag: 'spell.team_order', why: 'Right letters, wrong order: "a" leads, "i" follows.' }],
  OW: [{ v: 'OA', tag: 'spell.team_swap', why: '"oa" sits inside a word (BOAT); at the end it is "ow".' }, { v: 'O', tag: 'spell.team_split', why: 'Two letters, one sound: "ow" as in GROW.' }, { v: 'WO', tag: 'spell.team_order', why: 'Right letters, wrong order: "o" leads, "w" follows.' }],
  EA: [{ v: 'EE', tag: 'spell.team_swap', why: 'Same sound, different team: this word uses "ea". Read it with your eyes as well as your ears.' }, { v: 'E', tag: 'spell.team_split', why: 'Two letters, one sound: "ea" as in DREAM.' }, { v: 'AE', tag: 'spell.team_order', why: 'Right letters, wrong order: "e" leads, "a" follows.' }],
  EE: [{ v: 'EA', tag: 'spell.team_swap', why: 'Same sound, different team: this word uses "ee".' }, { v: 'E', tag: 'spell.team_split', why: 'Two letters, one sound: "ee" as in SEED.' }, { v: 'IE', tag: 'spell.team_swap', why: '"ie" sounds different (as in PIE). This word uses "ee".' }],
  OA: [{ v: 'OW', tag: 'spell.team_swap', why: '"ow" usually ends a word (SNOW); in the middle it is "oa".' }, { v: 'O', tag: 'spell.team_split', why: 'Two letters, one sound: "oa" as in BOAT.' }, { v: 'AO', tag: 'spell.team_order', why: 'Right letters, wrong order: "o" leads, "a" follows.' }],
};

function vowelTeam({ rng }: GenCtx): LearnChallenge {
  const it = pick(rng, TEAM_WORDS);
  const i = it.w.indexOf(it.team);
  const prompt = [...it.w].map((c, k) => (k === i || k === i + 1 ? '_' : c)).join(' ');
  return make(rng, 'spell.vowel_team', 'letter', prompt, `“${it.def}” · two letters, one sound`, it.team, TEAM_ALTS[it.team]!,
    [`Listen for the long vowel sound in ${it.w.toLowerCase()}`, `Here two letters make it: "${it.team.toLowerCase()}"`, it.w], 'Two letters work together to make one long sound.');
}

function wholeWord(ctx: GenCtx): LearnChallenge {
  const { rng } = ctx;
  const pool = poolOf(ctx, (e) => e.w.length >= 4);
  const entry = pick(rng, pool.length ? pool : ctx.bank);
  const w = entry.w.toUpperCase();
  const i = ri(rng, 0, w.length - 1);
  const missing = w[i]!;
  const vowel = 'AEIOU'.includes(missing);
  const src = vowel ? 'AEIOU' : 'BCDFGHKLMNPRSTW';
  const wrongs: Wrong[] = [];
  for (const c of src) if (c !== missing) wrongs.push({ v: c, tag: vowel ? 'spell.vowel_swap' : 'spell.consonant_swap', why: `Say ${w.toLowerCase()} slowly and listen for each sound. The missing letter is "${missing}".` });
  for (let k = wrongs.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [wrongs[k], wrongs[j]] = [wrongs[j]!, wrongs[k]!]; }
  return make(rng, 'spell.whole_word', 'letter', [...w].map((c, k) => (k === i ? '_' : c)).join(' '), `“${entry.def}”`, missing, wrongs,
    [`Read the clue: ${entry.def}`, `The word is ${w}`, `${w.slice(0, i)}[${missing}]${w.slice(i + 1)}`], 'Read the clue, then say the whole word in your head.', entry);
}

const CAST = ['Tolo', 'Lyra', 'Oren', 'Mira', 'Bram', 'Zora'];
const SUFFIX_VERBS: { base: string; obj: string }[] = [
  { base: 'MEND', obj: 'torn banner' }, { base: 'PAINT', obj: 'faded sign' }, { base: 'WALK', obj: 'old bridge' },
  { base: 'PLANT', obj: 'herb garden' }, { base: 'CLIMB', obj: 'bell tower' }, { base: 'HUNT', obj: 'lost scroll' },
  { base: 'PAINT', obj: 'lantern' }, { base: 'MEND', obj: 'fishing net' },
];

function suffix({ rng }: GenCtx): LearnChallenge {
  const it = pick(rng, SUFFIX_VERBS), who = pick(rng, CAST), b = it.base;
  const forms = { s: `${b}S`, ed: `${b}ED`, ing: `${b}ING`, er: `${b}ER` };
  const frames: { k: keyof typeof forms; line: string; cue: string }[] = [
    { k: 'ed', line: `Yesterday, ${who} ____ the ${it.obj}.`, cue: '"Yesterday" means it already happened: -ed.' },
    { k: 'ing', line: `Right now, ${who} is ____ the ${it.obj}.`, cue: '"is … right now" means it is happening: -ing.' },
    { k: 's', line: `Every morning, ${who} ____ the ${it.obj}.`, cue: '"Every morning" means it happens again and again: -s.' },
  ];
  const f = pick(rng, frames);
  const wrongs: Wrong[] = (Object.keys(forms) as (keyof typeof forms)[]).filter((k) => k !== f.k).map((k) => ({
    v: forms[k], tag: 'morph.tense_cue',
    why: k === 'er' ? `-er makes a person (a ${forms.er.toLowerCase()}). ${f.cue}` : `Look for the time word. ${f.cue}`,
  }));
  return make(rng, 'morph.suffix', 'letter', f.line, 'Choose the ending that fits the sentence.', forms[f.k], wrongs,
    [`Find the time clue in the sentence`, f.cue, `${b} + ${f.k.toUpperCase()} → ${forms[f.k]}`], 'Which word in the sentence tells you WHEN?');
}

const DOUBLING: { base: string; suf: 'ED' | 'ING'; right: string; wrong: Wrong[]; steps: string[] }[] = [
  { base: 'STOP', suf: 'ED', right: 'STOPPED', wrong: [{ v: 'STOPED', tag: 'spell.no_double', why: 'One vowel then one consonant at the end? Double it: STOP → STOPPED.' }, { v: 'STOPT', tag: 'spell.ed_sound', why: 'It sounds like "t", but the ending is spelled -ed.' }, { v: 'STOPING', tag: 'spell.no_double', why: 'Wrong ending, and the P needs doubling.' }], steps: ['STOP ends in one vowel + one consonant', 'Double the P', 'STOP + P + ED = STOPPED'] },
  { base: 'PLAN', suf: 'ED', right: 'PLANNED', wrong: [{ v: 'PLANED', tag: 'spell.no_double', why: 'PLANED is a different word (smoothed wood). Double the N: PLANNED.' }, { v: 'PLANND', tag: 'spell.ed_sound', why: 'The ending is spelled -ed, even when it sounds like "d".' }, { v: 'PLANNNED', tag: 'spell.over_double', why: 'Double means two, not three.' }], steps: ['PLAN ends in one vowel + one consonant', 'Double the N', 'PLAN + N + ED = PLANNED'] },
  { base: 'DRUM', suf: 'ING', right: 'DRUMMING', wrong: [{ v: 'DRUMING', tag: 'spell.no_double', why: 'One vowel then one consonant at the end? Double it: DRUMMING.' }, { v: 'DRUMMMING', tag: 'spell.over_double', why: 'Double means two, not three.' }, { v: 'DRUMMIN', tag: 'spell.ed_sound', why: 'Say the ending fully: -ing.' }], steps: ['DRUM ends in one vowel + one consonant', 'Double the M', 'DRUM + M + ING = DRUMMING'] },
  { base: 'SPIN', suf: 'ING', right: 'SPINNING', wrong: [{ v: 'SPINING', tag: 'spell.no_double', why: 'SPINING would rhyme with "shining". Double the N: SPINNING.' }, { v: 'SPINNIN', tag: 'spell.ed_sound', why: 'Say the ending fully: -ing.' }, { v: 'SPINNNING', tag: 'spell.over_double', why: 'Double means two, not three.' }], steps: ['SPIN ends in one vowel + one consonant', 'Double the N', 'SPIN + N + ING = SPINNING'] },
  { base: 'MEND', suf: 'ED', right: 'MENDED', wrong: [{ v: 'MENDDED', tag: 'spell.over_double', why: 'MEND ends in two consonants (N, D): no doubling.' }, { v: 'MENDD', tag: 'spell.ed_sound', why: 'The ending is spelled -ed.' }, { v: 'MENTED', tag: 'spell.consonant_swap', why: 'Keep the base word whole: MEND + ED.' }], steps: ['MEND ends in two consonants (N, D)', 'No doubling', 'MEND + ED = MENDED'] },
  { base: 'HUNT', suf: 'ING', right: 'HUNTING', wrong: [{ v: 'HUNTTING', tag: 'spell.over_double', why: 'HUNT ends in two consonants (N, T): no doubling.' }, { v: 'HUNTIN', tag: 'spell.ed_sound', why: 'Say the ending fully: -ing.' }, { v: 'HUNNTING', tag: 'spell.over_double', why: 'Never double inside the word; only the last letter can double, and here it doesn\'t.' }], steps: ['HUNT ends in two consonants', 'No doubling', 'HUNT + ING = HUNTING'] },
  { base: 'WEAVE', suf: 'ING', right: 'WEAVING', wrong: [{ v: 'WEAVEING', tag: 'spell.keep_e', why: 'Drop the silent e before -ing: WEAVE → WEAVING.' }, { v: 'WEAVVING', tag: 'spell.over_double', why: 'No doubling after a vowel team; just drop the e.' }, { v: 'WEVING', tag: 'spell.team_split', why: 'Keep the "ea" team: only the final e goes.' }], steps: ['WEAVE ends in a silent e', 'Drop the e before -ing', 'WEAV + ING = WEAVING'] },
  { base: 'GLOW', suf: 'ING', right: 'GLOWING', wrong: [{ v: 'GLOWWING', tag: 'spell.over_double', why: 'Never double a final W.' }, { v: 'GLOWIN', tag: 'spell.ed_sound', why: 'Say the ending fully: -ing.' }, { v: 'GLOING', tag: 'spell.team_split', why: 'Keep the "ow" team whole.' }], steps: ['GLOW ends in the "ow" team', 'No doubling, nothing to drop', 'GLOW + ING = GLOWING'] },
];

function doubleFinal({ rng }: GenCtx): LearnChallenge {
  const it = pick(rng, DOUBLING);
  return make(rng, 'spell.double_final', 'letter', `${it.base} + ${it.suf} = ?`, 'Spell the new word to bind it back together.', it.right, it.wrong, it.steps,
    'Look at the end of the base word: one vowel + one consonant? Silent e? Two consonants?');
}

const PREFIXES: { word: string; meaning: string; wrong: string[]; parts: [string, string, string] }[] = [
  { word: 'UNWRITTEN', meaning: 'not written', wrong: ['written again', 'written before', 'written badly'], parts: ['UN', 'not', 'WRITTEN'] },
  { word: 'REWRITE', meaning: 'write again', wrong: ['not write', 'write before', 'stop writing'], parts: ['RE', 'again', 'WRITE'] },
  { word: 'PREVIEW', meaning: 'see before', wrong: ['see again', 'not see', 'see wrongly'], parts: ['PRE', 'before', 'VIEW'] },
  { word: 'UNLOCK', meaning: 'undo the lock', wrong: ['lock again', 'lock before', 'lock tightly'], parts: ['UN', 'undo', 'LOCK'] },
  { word: 'RETELL', meaning: 'tell again', wrong: ['not tell', 'tell before', 'tell wrongly'], parts: ['RE', 'again', 'TELL'] },
  { word: 'DISAGREE', meaning: 'not agree', wrong: ['agree again', 'agree before', 'agree loudly'], parts: ['DIS', 'not', 'AGREE'] },
  { word: 'UNSEEN', meaning: 'not seen', wrong: ['seen again', 'seen before', 'seen clearly'], parts: ['UN', 'not', 'SEEN'] },
  { word: 'REBUILD', meaning: 'build again', wrong: ['not build', 'build before', 'build badly'], parts: ['RE', 'again', 'BUILD'] },
  { word: 'PREHEAT', meaning: 'heat before', wrong: ['heat again', 'not heat', 'heat too much'], parts: ['PRE', 'before', 'HEAT'] },
  { word: 'DISAPPEAR', meaning: 'stop being seen', wrong: ['appear again', 'appear before', 'appear slowly'], parts: ['DIS', 'the opposite of', 'APPEAR'] },
];
const PREFIX_SENSE: Record<string, string> = { UN: 'un- means not, or undo', RE: 're- means again', PRE: 'pre- means before', DIS: 'dis- means not, or the opposite of' };

function prefix({ rng }: GenCtx): LearnChallenge {
  const it = pick(rng, PREFIXES);
  const [pre, sense, root] = it.parts;
  return make(rng, 'morph.prefix', 'letter', it.word, 'What does the word mean? Split it into its parts.', it.meaning,
    it.wrong.map((v) => ({ v, tag: 'morph.prefix_meaning', why: `${PREFIX_SENSE[pre]}. ${it.word} = ${pre}- (${sense}) + ${root}.` })),
    [`Split it: ${pre}- + ${root}`, `${PREFIX_SENSE[pre]}`, `${it.word} means ${it.meaning}`], `Cover the front: what is left? What does ${pre}- add?`);
}

function meaning(ctx: GenCtx): LearnChallenge {
  const { rng } = ctx;
  const entry = pick(rng, poolOf(ctx, () => true));
  const others = ctx.bank.filter((e) => e.w !== entry.w);
  const same = others.filter((e) => e.tier === entry.tier);
  const chosen: LexEntry[] = [];
  for (const src of [same, others]) {
    const p = [...src];
    while (chosen.length < 3 && p.length) { const k = Math.floor(rng() * p.length); const e = p.splice(k, 1)[0]!; if (!chosen.includes(e)) chosen.push(e); }
  }
  return make(rng, 'vocab.meaning', 'letter', `“${entry.def}”`, 'Which word does the Unwriting hide behind this meaning?', entry.w.toUpperCase(),
    chosen.map((e) => ({ v: e.w.toUpperCase(), tag: 'vocab.near_meaning', why: `${e.w.toUpperCase()} is “${e.def}”.` })),
    [`Read the meaning: ${entry.def}`, `Picture it; which word names that?`, `${entry.w.toUpperCase()}`], 'Read the last words of the meaning again: they carry the clue.', entry);
}

const ANTONYMS: { w: string; opp: string; syn: string; other: string[] }[] = [
  { w: 'OPEN', opp: 'SHUT', syn: 'UNLOCKED', other: ['GREEN', 'RIVER'] },
  { w: 'LIGHT', opp: 'DARK', syn: 'BRIGHT', other: ['SONG', 'BREAD'] },
  { w: 'SILENCE', opp: 'NOISE', syn: 'HUSH', other: ['BRIDGE', 'HERB'] },
  { w: 'MEND', opp: 'BREAK', syn: 'FIX', other: ['STAR', 'WINTER'] },
  { w: 'GROW', opp: 'SHRINK', syn: 'SPROUT', other: ['LANTERN', 'INK'] },
  { w: 'WINTER', opp: 'SUMMER', syn: 'FROST', other: ['COMPASS', 'SHIELD'] },
  { w: 'TOMORROW', opp: 'YESTERDAY', syn: 'LATER', other: ['FORGE', 'MIRROR'] },
  { w: 'COURAGE', opp: 'FEAR', syn: 'BRAVERY', other: ['GARDEN', 'SCROLL'] },
  { w: 'HARMONY', opp: 'DISCORD', syn: 'AGREEMENT', other: ['CANOPY', 'RAPIDS'] },
  { w: 'REMEMBER', opp: 'FORGET', syn: 'RECALL', other: ['THUNDER', 'PRISM'] },
];

function antonym({ rng }: GenCtx): LearnChallenge {
  const it = pick(rng, ANTONYMS);
  return make(rng, 'vocab.antonym', 'letter', `The opposite of ${it.w}`, 'The Unwriting flips words. Flip this one back.', it.opp, [
    { v: it.syn, tag: 'vocab.synonym_for_antonym', why: `${it.syn} means nearly the SAME as ${it.w}. Opposite means as different as can be.` },
    ...it.other.map((v) => ({ v, tag: 'vocab.guess', why: `${v} isn't the opposite of ${it.w}; it's about something else.` })),
  ], [`${it.w}: what is it like?`, `Now picture the reverse`, `${it.w} ↔ ${it.opp}`], `Think: what is as far from ${it.w} as you can get?`);
}

const CONTEXT: { line: string; w: string; wrong: string[]; clue: string }[] = [
  { line: 'Bram lifted his ____ so the arrows struck wood, not him.', w: 'SHIELD', wrong: ['LANTERN', 'SCROLL', 'COMPASS'], clue: '"so the arrows struck wood, not him"' },
  { line: 'Lost in the Wilds, Zora checked her ____ and turned north.', w: 'COMPASS', wrong: ['MIRROR', 'SHIELD', 'HERB'], clue: '"turned north"' },
  { line: 'Oren unrolled the ____ carefully; it was older than the village.', w: 'SCROLL', wrong: ['BRIDGE', 'LANTERN', 'FORGE'], clue: '"unrolled"' },
  { line: 'Night fell, so Pip carried a ____ down the dark lane.', w: 'LANTERN', wrong: ['COMPASS', 'MIRROR', 'SCROLL'], clue: '"night fell … dark lane"' },
  { line: 'Tolo hammered the hot iron at the ____ until it rang.', w: 'FORGE', wrong: ['GARDEN', 'RIVER', 'LIBRARY'], clue: '"hammered the hot iron"' },
  { line: 'The ____ split the white beam into every colour.', w: 'PRISM', wrong: ['CRYSTAL', 'LANTERN', 'SHIELD'], clue: '"split the white beam into every colour"' },
  { line: 'Selene crossed the river on the old stone ____.', w: 'BRIDGE', wrong: ['FORGE', 'CANOPY', 'GARDEN'], clue: '"crossed the river"' },
  { line: 'Mira keeps every story in her ____, so none are forgotten.', w: 'MEMORY', wrong: ['WINTER', 'SILENCE', 'JOURNEY'], clue: '"so none are forgotten"' },
  { line: 'High above, the forest ____ hid the sky in green.', w: 'CANOPY', wrong: ['RAPIDS', 'BRIDGE', 'GARDEN'], clue: '"high above … hid the sky in green"' },
  { line: 'The boat bucked and spun as it shot through the ____.', w: 'RAPIDS', wrong: ['GARDEN', 'CANOPY', 'LIBRARY'], clue: '"bucked and spun … shot through"' },
];

function context({ rng }: GenCtx): LearnChallenge {
  const it = pick(rng, CONTEXT);
  return make(rng, 'vocab.context', 'letter', it.line, 'Use the clues around the gap.', it.w,
    it.wrong.map((v) => ({ v, tag: 'vocab.near_meaning', why: `${v} doesn't fit ${it.clue}. Read the clue words again.` })),
    [`Find the clue: ${it.clue}`, `Which word fits that clue?`, it.line.replace('____', it.w)], 'Find the words around the gap that tell you what it must be.');
}

// ── word weights (always printed: no memorising A=1…Z=26) ──

export const letterSum = (w: string) => [...w.toUpperCase()].filter((c) => c >= 'A' && c <= 'Z').map((c) => `${c}(${letterValue(c)})`).join(' + ');
const plainSum = (w: string) => [...w.toUpperCase()].filter((c) => c >= 'A' && c <= 'Z').map((c) => letterValue(c)).join('+');

function wvSum(ctx: GenCtx): LearnChallenge {
  const { rng } = ctx;
  const entry = pick(rng, poolOf(ctx, (e) => e.w.length <= 6).length ? poolOf(ctx, (e) => e.w.length <= 6) : [...ctx.bank]);
  const w = entry.w.toUpperCase(), v = wordValue(w);
  const lastV = letterValue(w[w.length - 1]!);
  let run = 0;
  const steps = [...w].map((c) => { run += letterValue(c); return `+ ${c}(${letterValue(c)}) → ${run}`; });
  return make(rng, 'wv.sum', 'value', `${w}  =  ?`, `${letterSum(w)}  =  ?   (“${entry.def}”)`, v, [
    { v: v - lastV, tag: 'wv.skipped_letter', why: `You left out the last letter, ${w[w.length - 1]} (${lastV}).` },
    { v: v + 10, tag: 'math.place_value', why: 'A ten crept in: re-add the tens.' },
    { v: v - 1, tag: 'wv.letter_value', why: 'One off: check each letter\'s number as you add.' },
  ], steps, `Add two at a time and keep a running total: ${w[0]}(${letterValue(w[0]!)}) + ${w[1]}(${letterValue(w[1]!)}) = ?`, entry);
}

function wvCompare(ctx: GenCtx): LearnChallenge {
  const { rng } = ctx;
  const pool = ctx.bank.filter((e) => e.w.length <= 6);
  const picked: LexEntry[] = [];
  const vals = new Set<number>();
  const p = [...pool];
  while (picked.length < 4 && p.length) {
    const e = p.splice(Math.floor(rng() * p.length), 1)[0]!;
    const v = wordValue(e.w);
    if (vals.has(v)) continue;
    vals.add(v); picked.push(e);
  }
  const heaviest = picked.reduce((a, b) => (wordValue(b.w) > wordValue(a.w) ? b : a));
  const longest = picked.reduce((a, b) => (b.w.length > a.w.length ? b : a));
  const fmt = (e: LexEntry) => `${e.w.toUpperCase()} (${plainSum(e.w)})`;
  return make(rng, 'wv.compare', 'value', 'Which word weighs the most?', 'Every letter\'s number is written out. Add each word.', fmt(heaviest),
    picked.filter((e) => e !== heaviest).map((e) => ({
      v: fmt(e),
      tag: e === longest ? 'wv.longest_not_heaviest' : 'wv.letter_value',
      why: e === longest ? `${e.w.toUpperCase()} is the longest, but long isn't heavy: it weighs ${wordValue(e.w)}; ${heaviest.w.toUpperCase()} weighs ${wordValue(heaviest.w)}.` : `${e.w.toUpperCase()} weighs ${wordValue(e.w)}; ${heaviest.w.toUpperCase()} weighs ${wordValue(heaviest.w)}.`,
    })),
    picked.map((e) => `${e.w.toUpperCase()} = ${wordValue(e.w)}`).concat([`Heaviest: ${heaviest.w.toUpperCase()}`]), 'Add up each word, then compare the totals; length can fool you.', heaviest);
}

function wvTarget(ctx: GenCtx): LearnChallenge {
  const { rng } = ctx;
  const pool = ctx.bank.filter((e) => e.w.length <= 5);
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!]; }
  const [a, b] = [shuffled[0]!, shuffled[1]!];
  const target = wordValue(a.w) + wordValue(b.w);
  const fmt = (x: LexEntry, y: LexEntry) => `${x.w.toUpperCase()} (${wordValue(x.w)}) + ${y.w.toUpperCase()} (${wordValue(y.w)})`;
  const wrongs: Wrong[] = [];
  for (let i = 0; i < shuffled.length && wrongs.length < 8; i++) for (let j = i + 1; j < shuffled.length && wrongs.length < 8; j++) {
    const x = shuffled[i]!, y = shuffled[j]!;
    const s = wordValue(x.w) + wordValue(y.w);
    if (s === target) continue;
    wrongs.push({ v: fmt(x, y), tag: Math.abs(s - target) <= 3 ? 'wv.near_sum' : 'wv.guess', why: `${wordValue(x.w)} + ${wordValue(y.w)} = ${s}, not ${target}.` });
  }
  // prefer near misses: they are the diagnostic ones
  wrongs.sort((p, q) => (p.tag === 'wv.near_sum' ? 0 : 1) - (q.tag === 'wv.near_sum' ? 0 : 1));
  return make(rng, 'wv.target', 'value', `Which two words weigh ${target}?`, 'Each word\'s weight is written beside it. Add each pair.', fmt(a, b), wrongs,
    [`${wordValue(a.w)} + ${wordValue(b.w)} = ${target}`, `${a.w.toUpperCase()} and ${b.w.toUpperCase()} balance the gate`], 'Add the tens first, then the ones, for each pair.');
}

export const GENERATORS: Record<string, Gen> = {
  'phon.short_vowel': shortVowel,
  'spell.vowel_team': vowelTeam,
  'spell.whole_word': wholeWord,
  'morph.suffix': suffix,
  'spell.double_final': doubleFinal,
  'morph.prefix': prefix,
  'vocab.meaning': meaning,
  'vocab.antonym': antonym,
  'vocab.context': context,
  'math.add20': add20,
  'math.sub20': sub20,
  'math.missing_addend': missingAddend,
  'math.addsub100': addsub100,
  'math.mult': mult,
  'math.div': div,
  'math.missing_factor': missingFactor,
  'math.order_ops': orderOps,
  'alg.eval': algEval,
  'alg.one_step': oneStep,
  'alg.two_step': twoStep,
  'wv.sum': wvSum,
  'wv.compare': wvCompare,
  'wv.target': wvTarget,
};

export function generate(skill: string, ctx: GenCtx): LearnChallenge {
  const g = GENERATORS[skill];
  if (!g) throw new Error(`no generator for skill ${skill}`);
  return g(ctx);
}
