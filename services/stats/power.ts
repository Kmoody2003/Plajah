// "How many do I need?" Planning a study before it starts: how many, what chance, or the smallest difference it could find.
// t and F use the exact noncentral distributions, correlation the exact spread of r, as R does. Percentages and survival use the usual large-sample formulas.
import { StatsError, clamp1, fInv, integral, need, normCdf, normSInv, tInv } from './core';
import { gammaln, regIncBeta } from '../tela/sheet/functions/statcore';
import { f, type Fig } from './guide';

export type Design = 'two' | 'one' | 'many' | 'share' | 'link' | 'life';
export type Find = 'n' | 'power' | 'gap';
export const DESIGNS: { id: Design; title: string; line: string }[] = [
  { id: 'two', title: 'Two separate groups', line: 'Compare an average, such as treated against untreated' }, { id: 'one', title: 'Before and after, or one group', line: 'The same subjects twice, matched pairs, or one group against a known value' },
  { id: 'many', title: 'Three or more groups', line: 'Compare averages across all of them at once' }, { id: 'share', title: 'Two percentages', line: 'Yes or no answers, such as cured or not cured' },
  { id: 'link', title: 'Two things moving together', line: 'A correlation between two measurements' }, { id: 'life', title: 'Time until something happens', line: 'Survival, relapse or a part failing, in two groups' }];
export interface Plan {
  design: Design; find: Find; /** chance of a false alarm */ alpha: number; /** the chance of finding it, when that is not what is asked */ power: number;
  /** who starts, in each group (the first group when sizes differ, pairs or everyone when there is one group) */ n?: number; /** second group for each one in the first */ ratio?: number; /** share expected to drop out, 0 to 1 */ drop?: number;
  /** a difference and an SD in real units, or Cohen's d or f instead */ gap?: number; sd?: number; effect?: number; k?: number; means?: number[]; paired?: boolean;
  /** shares from 0 to 1 */ p1?: number; p2?: number; /** a correlation */ r?: number; /** the second group's rate against the first's */ hr?: number; /** for the smallest difference: which way the second group goes */ down?: boolean;
}
export interface Planned { answer: string; /** who has to finish, group by group */ finish: number[]; /** who has to start */ start: number[]; /** before rounding up */ exact: number; power: number; /** in the units asked for */ gap: number; effect: number; events?: number; notes: string[]; methods: string; r: string; fig: Fig }

// ── The mathematics ──
/** Chance that a noncentral t is above t. Averages the bell curve over the spread of the SD. */
export function tAbove(t: number, df: number, shift: number): number {
  const c = Math.log(2) + df / 2 * Math.log(df / 2) - gammaln(df / 2), w = 1 / Math.sqrt(2 * df), lo = Math.max(0, 1 - 9 * w), hi = 1 + 9 * w * (df < 5 ? 1.6 : 1), parts = 8; let s = 0;
  for (let i = 0; i < parts; i++) s += integral(x => (x <= 0 ? 0 : Math.exp(c + (df - 1) * Math.log(x) - df * x * x / 2) * normCdf(shift - t * x)), lo + (hi - lo) * i / parts, lo + (hi - lo) * (i + 1) / parts); return clamp1(s);
}
/** Power of a two-sided t test. */
export const tPower = (shift: number, df: number, alpha: number) => { const t = tInv(1 - alpha / 2, df); return clamp1(tAbove(t, df, shift) + tAbove(t, df, -shift)); };
/** Power of an F test, adding up the noncentral F. */
export function fPower(l: number, a: number, b: number, alpha: number): number {
  const q = fInv(1 - alpha, a, b), x = b / (b + a * q), m = l / 2; if (l + a - 12 * Math.sqrt(2 * a + 4 * l) > 4 * a * q) return 1; if (!(m > 0)) return alpha;
  let s = 0; for (let j = Math.max(0, Math.floor(m - 9 * Math.sqrt(m) - 5)), end = m + 9 * Math.sqrt(m) + 25; j <= end; j++) s += Math.exp(j * Math.log(m) - m - gammaln(j + 1)) * regIncBeta(x, b / 2, a / 2 + j); return clamp1(s);
}
/** Power of the test of a correlation in n bell-shaped pairs, from the exact spread of r (Hotelling 1953). */
export function rPower(rho: number, n: number, alpha: number): number {
  const t = tInv(1 - alpha / 2, n - 2), from = Math.atanh(t / Math.sqrt(t * t + n - 2)), c = Math.log(n - 2) + gammaln(n - 1) - gammaln(n - 0.5) - Math.log(2 * Math.PI) / 2 + (n - 1) / 2 * Math.log(1 - rho * rho);
  const tail = (p: number) => { const f1 = (z: number) => { const v = Math.tanh(z), x = (1 + p * v) / 2; let term = 1, s = 1; for (let k = 0; k < 2000 && term > 1e-16 * s; k++) { term *= (k + 0.5) ** 2 / ((n - 0.5 + k) * (k + 1)) * x; s += term; } return s * Math.exp(c - (n - 2) * Math.log(Math.cosh(z)) - (n - 1.5) * Math.log(1 - p * v)); }, w = 9 / Math.sqrt(Math.max(n - 3, 1)) + 36 / (n - 2), a = Math.max(from, Math.atanh(p) - w), b = Math.max(from, Math.atanh(p)) + w; let s = 0; for (let i = 0; i < 10; i++) s += integral(f1, a + (b - a) * i / 10, a + (b - a) * (i + 1) / 10); return s; };
  return clamp1(tail(rho) + tail(-rho));
}
const zPower = (z: number, alpha: number) => { const c = normSInv(1 - alpha / 2); return clamp1(normCdf(z - c) + normCdf(-z - c)); };
/** The same rule as power.prop.test in R, and its usual extension to unequal groups. */
export function sharePower(p1: number, p2: number, n: number, ratio: number, alpha: number): number { const m = (p1 + ratio * p2) / (1 + ratio), c = normSInv(1 - alpha / 2) * Math.sqrt(m * (1 - m) * (1 + 1 / ratio)), v = Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2) / ratio), d = Math.sqrt(n) * Math.abs(p1 - p2); return clamp1(normCdf((d - c) / v) + normCdf((-d - c) / v)); }
/** How many in the second group reach the event, if its rate is always hr times the first's. */
export const seenBy = (p1: number, hr: number) => 1 - (1 - p1) ** hr;
export const eventsIn = (p: Plan, n: number, hr = p.hr!) => n * (p.p1! + (p.ratio ?? 1) * seenBy(p.p1!, hr));
/** Schoenfeld's formula for the log-rank test, from the number of events. */
export const lifePower = (events: number, hr: number, ratio: number, alpha: number) => zPower(Math.abs(Math.log(hr)) * Math.sqrt(events * ratio) / (1 + ratio), alpha);
/** Cohen's f: how far group means spread, against the spread inside a group. */
export const cohenF = (means: number[], sd: number) => { const m = means.reduce((s, v) => s + v, 0) / means.length; return Math.sqrt(means.reduce((s, v) => s + (v - m) ** 2, 0) / means.length) / sd; };
/** The least number the test can work with. */
const least = (p: Plan) => (p.design === 'link' ? 4 : ['one', 'many'].includes(p.design) ? 2 : Math.max(2, 2 / (p.ratio ?? 1)));

/** Power with n finishing in each group, for an effect: d, f, the second share, r, or the rate ratio. */
export function powerOf(p: Plan, n: number, e: number): number {
  const r = p.ratio ?? 1; switch (p.design) {
    case 'two': return tPower(e * Math.sqrt(n * r / (1 + r)), n * (1 + r) - 2, p.alpha); case 'one': return tPower(e * Math.sqrt(n), n - 1, p.alpha);
    case 'many': return fPower(p.k! * n * e * e, p.k! - 1, p.k! * (n - 1), p.alpha); case 'share': return sharePower(p.p1!, e, n, r, p.alpha);
    case 'link': return rPower(e, n, p.alpha); default: return lifePower(eventsIn(p, n, e), e, r, p.alpha); }
}
const halve = (up: (x: number) => boolean, a: number, b: number) => { for (let i = 0; i < 80 && Math.abs(b - a) > 1e-11 * Math.max(Math.abs(a), Math.abs(b)); i++) { const m = (a + b) / 2; if (up(m)) b = m; else a = m; } return (a + b) / 2; };
export function solveN(p: Plan, e: number): number { let a = least(p), b = a; const ok = (n: number) => powerOf(p, n, e) >= p.power; if (ok(a)) return a; while (!ok(b)) { a = b; b *= 2; need(b < 2e6, 'That difference is so small that this would take more than a million. Aim for a bigger one.'); } return halve(ok, a, b); }
export function solveGap(p: Plan, n: number): number {
  const ok = (e: number) => powerOf(p, n, e) >= p.power;
  if (p.design === 'share') { const end = p.down ? 0 : 1; need(ok(end), `Even a change to ${end * 100}% would be missed too often with this few. Plan for more.`); return halve(ok, p.p1!, end); }
  if (p.design === 'link') { need(ok(0.9999), 'Even a perfect link could be missed with this few. Plan for more.'); return halve(ok, 0, 0.9999); }
  if (p.design === 'life') { const s = p.down === false ? 1 : -1; let b = 0.1; while (!ok(Math.exp(s * b))) { b *= 2; need(b < 7, 'With this few events, even a huge difference would be missed. Plan for more, or follow them for longer.'); } return Math.exp(s * halve(x => ok(Math.exp(s * x)), 0, b)); }
  let b = 0.05; while (!ok(b)) { b *= 2; need(b < 1e6, 'Plan for more.'); } return halve(ok, 0, b);
}

// ── Words ──
const VER = 'Plajah Museion statistics 1', pc = (v: number, d = 0) => `${Number((100 * v).toFixed(d))}%`, chance = (v: number) => (v > 0.995 ? 'over 99%' : v < 0.01 ? 'under 1%' : pc(v)), an = (v: number) => (/^(8|11%|18%)/.test(chance(v)) ? 'an' : 'a'), num = (v: number) => v.toLocaleString('en-US'), R = (v: number) => String(Number(v.toPrecision(12)));
function check(p: Plan): void {
  need(p.alpha > 0 && p.alpha <= 0.5, 'The chance of a false alarm must be between 0 and 50%.'); need(p.find === 'power' || (p.power > p.alpha && p.power < 1), 'The chance of finding it must be below 100% and above the chance of a false alarm.'); need((p.drop ?? 0) >= 0 && (p.drop ?? 0) < 0.95, 'Dropouts must be between 0 and 95%.'); need((p.ratio ?? 1) >= 0.05 && (p.ratio ?? 1) <= 20, 'One group can be up to 20 times the size of the other.');
  if (p.find !== 'n') need(Number.isFinite(p.n) && p.n! >= 1 && p.n! <= 1e6, 'Enter how many you can include, up to a million.');
  if (p.design === 'many') need(Number.isInteger(p.k) && p.k! >= 3 && p.k! <= 40, 'Enter 3 to 40 groups.'); if (['two', 'one', 'many'].includes(p.design) && p.effect === undefined) need(p.sd! > 0, 'Enter how much subjects vary (the SD). It must be above 0.');
  if (p.design === 'share' || p.design === 'life') need(p.p1! > 0 && p.p1! < 1, 'The first group’s percentage must be between 0 and 100.');
}
/** The size of the difference as the formulas want it. */
function effectOf(p: Plan): number {
  if (p.design === 'share') { need(p.p2! >= 0 && p.p2! <= 1, 'The second group’s percentage must be from 0 to 100.'); need(p.p1 !== p.p2, 'The two percentages are the same, so there is nothing to find.'); return p.p2!; }
  if (p.design === 'link') { need(Math.abs(p.r!) > 0 && Math.abs(p.r!) < 1, 'The correlation must be between −1 and 1, and not 0.'); return Math.abs(p.r!); }
  if (p.design === 'life') { need(p.hr! > 0 && p.hr !== 1, 'Enter how fast it happens in the second group: above 0, and not 1.'); return p.hr!; }
  const e = p.effect !== undefined ? Math.abs(p.effect) : p.design === 'many' ? (need((p.means?.length ?? 0) === p.k, 'Enter the average you expect in each group, with commas between them.'), cohenF(p.means!, p.sd!)) : Math.abs(p.gap!) / p.sd!; need(e > 0 && Number.isFinite(e), 'Enter the difference you want to find. It can’t be 0.'); return e;
}
export function plan(p: Plan): Planned {
  check(p); const ratio = ['two', 'share', 'life'].includes(p.design) ? p.ratio ?? 1 : 1, drop = p.drop ?? 0, q: Plan = { ...p, ratio }, groups = p.design === 'many' ? p.k! : ['one', 'link'].includes(p.design) ? 1 : 2, keep = (n: number) => Math.floor(n * (1 - drop) + 1e-9), begin = (n: number) => Math.ceil(n / (1 - drop) - 1e-9), all = (n: number) => (groups === 2 ? [n, Math.ceil(n * ratio - 1e-9)] : Array<number>(groups).fill(n));
  let n: number, e: number, exact: number, start: number[], finish: number[];
  if (p.find === 'n') { e = effectOf(q); exact = solveN(q, e); finish = all(Math.ceil(exact - 1e-9)); start = finish.map(begin); n = finish[0]; } else { start = all(Math.floor(p.n!)); finish = start.map(keep); n = finish[0]; exact = n; need(n >= (p.design === 'link' ? 4 : 2) && finish.at(-1)! >= 2, `That leaves too few to test. Plan for at least ${p.design === 'link' ? 4 : 2}${groups > 1 ? ' in each group' : ''} after dropouts.`); e = p.find === 'gap' ? 0 : effectOf(q); }
  const real: Plan = { ...q, ratio: groups === 2 ? finish[1] / n : 1 }; if (p.find === 'gap') e = solveGap(real, n); const power = powerOf(real, n, e), cohen = p.effect !== undefined, paired = p.design === 'one' && p.paired !== false;
  // Three or more groups: the hardest pattern to notice for a given gap is one high, one low and the rest halfway.
  const gap = p.design === 'many' && !cohen ? (p.find === 'gap' ? e * p.sd! * Math.sqrt(2 * p.k!) : Math.max(...p.means!) - Math.min(...p.means!)) : ['two', 'one'].includes(p.design) && !cohen ? e * p.sd! : e, events = p.design === 'life' ? eventsIn(real, n, e) : undefined;
  const who = (a: number[]) => (groups === 1 ? `${num(a[0])} ${p.design === 'link' ? 'subjects, each measured on both' : paired ? 'pairs' : 'subjects'}` : a[0] === a.at(-1) ? `${num(a[0])} in each group, ${num(a[0] * groups)} in all` : `${num(a[0])} in the first group and ${num(a[1])} in the second, ${num(a[0] + a[1])} in all`);
  const test = { two: 't test', one: paired ? 'paired t test' : 'one-sample t test', many: 'one-way ANOVA', share: 'z test for two proportions', link: 'test of Pearson’s correlation', life: 'log-rank test' }[p.design];
  const what = p.design === 'share' ? `a change from ${pc(p.p1!, 1)} to ${pc(e, 1)}` : p.design === 'link' ? `a correlation of ${f(e, 2)}` : p.design === 'life' ? `the second group reaching it at ${f(e, 3)} times the rate of the first` : cohen || (p.design === 'many' && p.find !== 'gap' && !p.means) ? `an effect size of ${f(e, 3)} (Cohen’s ${p.design === 'many' ? 'f' : 'd'})` : p.design === 'many' ? `a gap of ${f(gap)} between the highest and lowest group` : `a difference of ${f(gap)}`;
  const begins = drop > 0 ? ` Start with ${who(start)}, to allow for ${pc(drop, 1)} dropping out.` : '', left = drop > 0 ? ` That counts on ${who(finish)} staying to the end.` : '';
  const answer = p.find === 'n' ? `You need ${who(finish)}${groups === 1 && p.design !== 'link' ? '' : ','} for ${an(p.power)} ${chance(p.power)} chance of finding ${what}.${begins}` : p.find === 'power' ? `With ${who(start)}, you have ${an(power)} ${chance(power)} chance of finding ${what}.${left}` : `With ${who(start)}, the smallest you can count on finding is ${what}.${left}`;
  const notes: string[] = []; if (p.find === 'power' && power < 0.5) notes.push('A study this size would miss it more often than find it.'); else if (p.find === 'power' && power < 0.795) notes.push('Most funders and journals look for at least 80%.');
  if (p.find === 'n' && !cohen && ['two', 'one', 'many'].includes(p.design)) { let more = 0; try { more = Math.ceil(solveN(q, e / 1.2) - 1e-9); } catch { /* too many to say */ } if (more > n) notes.push(`The SD is the shakiest guess. If it turns out 20% bigger, you would need ${num(more)}${groups > 1 ? ` in ${ratio === 1 ? 'each' : 'the first'} group` : ''}.`); }
  if (p.design === 'one' && !cohen) notes.push(paired ? 'The SD here is of the changes from first to second, not of the measurements themselves.' : 'The difference here is between your group’s average and the known value.');
  if (p.design === 'two' && !cohen) notes.push('This assumes both groups vary by about the same amount.');
  if (p.design === 'many') notes.push(`This is the chance of noticing that the groups differ at all. Showing which pairs differ takes more.${p.find === 'gap' && !cohen ? ' It assumes the other groups fall halfway between, which is the hardest case.' : ''}`);
  if (p.design === 'share') { const few = Math.min(...[p.p1!, e].flatMap((v, i) => [v * finish[i], (1 - v) * finish[i]])); notes.push(few < 5 ? 'Some answers would come up fewer than 5 times. This estimate is rough there, so plan for more than it says.' : 'If you will use Fisher’s exact test, add a few more. It is stricter.'); }
  if (p.design === 'link') notes.push('A link that goes the other way needs the same number. This assumes both measurements are roughly bell-shaped.');
  if (events !== undefined) notes.push(`What counts is how often it happens, not how many you watch: this plan expects about ${num(Math.round(events))} events, ${pc(p.p1!, 1)} of the first group and ${pc(seenBy(p.p1!, e), 1)} of the second.`, 'It assumes one group’s rate stays the same number of times the other’s, and that everyone is watched for the whole study.');
  const small = `at a ${p.design === 'many' ? '' : 'two-sided '}significance level of ${R(p.alpha)}`, by = p.design === 'share' ? ' (normal approximation)' : p.design === 'life' ? ` (Schoenfeld’s formula, ${num(Math.round(events!))} expected events)` : p.design === 'link' ? ' (exact distribution of r)' : p.design === 'many' ? ' (noncentral F distribution)' : ' (noncentral t distribution)', sds = ['two', 'one', 'many'].includes(p.design) && !cohen ? ` with a standard deviation ${paired ? 'of the changes ' : ''}of ${f(p.sd!)}` : '', formal = p.design === 'life' ? `a hazard ratio of ${f(e, 3)}, with ${pc(p.p1!, 1)} of the first group reaching the event` : p.design === 'many' && p.means && !cohen && p.find !== 'gap' ? `group means of ${p.means.map(v => f(v)).join(', ')}` : what;
  const methods = `${p.find === 'n' ? `A sample of ${who(finish)}, was planned to give ${pc(power, 0)} power to detect ${formal}${sds}` : p.find === 'power' ? `A sample of ${who(finish)}, gives ${chance(power)} power to detect ${formal}${sds}` : `A sample of ${who(finish)}, has ${pc(p.power)} power to detect ${formal}${sds}`}, using a ${test} ${small}${by}.${drop > 0 ? ` Allowing for ${pc(drop, 1)} dropout, ${who(start)}, ${p.find === 'n' ? 'will be recruited' : 'start the study'}.` : ''} Calculated with ${VER}.`.replace(/(pairs|subjects), (was|gives|has|will|start)/g, '$1 $2').replace('using a one-way', 'using one-way');
  // Dots at round numbers along the way, and the answer on its own.
  const top = Math.max(n * 2, least(real) + 8), low = least(real), xs = Array.from({ length: 49 }, (_, i) => low + (top - low) * i / 48), at = (x: number): [number, number] => [x, 100 * powerOf(real, x, e)], dots = [...new Set(Array.from({ length: 9 }, (_, i) => Math.round(low + (top - low) * i / 8)))].filter(x => x >= low && Math.abs(x - n) > (top - low) / 25), goal = p.find === 'power' ? 80 : 100 * p.power;
  const fig: Fig = { kind: 'curve', log: false, x: groups === 1 ? (paired ? 'Pairs who finish' : 'Subjects who finish') : finish[0] === finish.at(-1) ? 'How many finish, in each group' : 'How many finish, in the first group', y: 'Chance of finding it (%)', hint: 'The more you include, the better the chance of finding it.', sets: [{ name: 'Chance of finding it', points: dots.map(at), line: xs.map(at), band: [] }, { name: `${p.find === 'power' ? 'The usual goal' : 'Your goal'}, ${Number(goal.toFixed(1))}%`, points: [], line: [[low, goal], [top, goal]], band: [] }, { name: 'This plan', points: [at(n)], line: [], band: [] }] };
  return { answer, finish, start, exact, power, gap, effect: e, events, notes, methods, r: code(p, q, real, n, e, drop), fig };
}
/** The same sum in R. Base R only, so it runs anywhere. */
function code(p: Plan, q: Plan, real: Plan, n: number, e: number, drop: number): string {
  const a = `sig.level = ${R(p.alpha)}`, ratio = p.find === 'n' ? q.ratio! : real.ratio!, even = ratio === 1, cohen = p.effect !== undefined, sd = cohen ? 1 : p.sd!, pw = `power = ${R(p.power)}`, end = p.find === 'n' && drop > 0 ? `\n# then divide by ${R(1 - drop)} to allow for dropouts` : '', ask = (known: string) => (p.find === 'n' ? `${known}, ${pw}` : p.find === 'power' ? `n = ${n}, ${known}` : `n = ${n}, ${pw}`);
  // For designs base R has no function for: write the power down, then ask uniroot for whatever is missing.
  const solve = (nHigh: number, span: string, given: string) => (p.find === 'power' ? `pw(${n}, ${given})` : p.find === 'n' ? `uniroot(function(n) pw(n, ${given}) - ${R(p.power)}, c(${R(least(q))}, ${nHigh}), tol = 1e-8)$root${end}` : `uniroot(function(e) pw(${n}, e) - ${R(p.power)}, ${span}, tol = 1e-8)$root`), high = Math.ceil(n * 3 + 10);
  if (p.design === 'one') return `power.t.test(${ask(`delta = ${R(e * sd)}`)}, sd = ${R(sd)}, ${a},\n  type = "${p.paired === false ? 'one.sample' : 'paired'}", strict = TRUE)${end}`;
  if (p.design === 'two' && even) return `power.t.test(${ask(`delta = ${R(e * sd)}`)}, sd = ${R(sd)}, ${a}, strict = TRUE)${end}`;
  if (p.design === 'two') return `# n is the first group, the second has ${R(ratio)} times as many\npw <- function(n, delta, sd = ${R(sd)}, ratio = ${R(ratio)}, a = ${R(p.alpha)}) {\n  df <- n * (1 + ratio) - 2; t <- qt(1 - a / 2, df)\n  shift <- delta / sd * sqrt(n * ratio / (1 + ratio))\n  pt(t, df, shift, lower.tail = FALSE) + pt(-t, df, shift)\n}\n${solve(high, `c(0, ${R(e * sd * 2)})`, R(e * sd))}`;
  if (p.design === 'many') { const v = p.means && !cohen && p.find !== 'gap' ? `var(c(${p.means.map(R).join(', ')}))` : R(e * e * sd * sd * p.k! / (p.k! - 1)); return p.find === 'gap' ? `m <- power.anova.test(groups = ${p.k}, n = ${n}, within.var = ${R(sd * sd)},\n  ${a}, ${pw})\nm\n${cohen ? `sqrt(m$between.var * ${p.k! - 1} / ${p.k})  # Cohen's f` : `sqrt(2 * ${p.k! - 1} * m$between.var)  # highest group minus lowest, others halfway`}` : `power.anova.test(groups = ${p.k}, ${ask(`between.var = ${v}`)},\n  within.var = ${R(sd * sd)}, ${a})${end}`; }
  if (p.design === 'share' && even && !(p.find === 'gap' && p.down)) return `power.prop.test(p1 = ${R(p.p1!)}, ${ask(`p2 = ${R(e)}`)}, ${a}, strict = TRUE)${end}`;
  if (p.design === 'share') return `# n is the first group, the second has ${R(ratio)} times as many\npw <- function(n, p2, p1 = ${R(p.p1!)}, ratio = ${R(ratio)}, a = ${R(p.alpha)}) {\n  m <- (p1 + ratio * p2) / (1 + ratio)\n  need <- qnorm(1 - a / 2) * sqrt(m * (1 - m) * (1 + 1 / ratio))\n  v <- sqrt(p1 * (1 - p1) + p2 * (1 - p2) / ratio)\n  pnorm((sqrt(n) * abs(p1 - p2) - need) / v) + pnorm((-sqrt(n) * abs(p1 - p2) - need) / v)\n}\n${solve(high, p.down ? `c(0, ${R(p.p1!)})` : `c(${R(p.p1!)}, 1)`, R(e))}`;
  if (p.design === 'link') return `# averages the t test's power over every way the first measurement could spread\npw <- function(n, r, a = ${R(p.alpha)}) {\n  t <- qt(1 - a / 2, n - 2); d <- r / sqrt(1 - r^2)\n  integrate(function(u) dchisq(u, n - 1) * (pt(t, n - 2, d * sqrt(u), lower.tail = FALSE) + pt(-t, n - 2, d * sqrt(u))),\n    qchisq(1e-13, n - 1), qchisq(1e-13, n - 1, lower.tail = FALSE), rel.tol = 1e-8)$value\n}\n${solve(high, 'c(0, 0.9999)', R(e))}`;
  return `# Schoenfeld's formula. n is the first group, the second has ${R(ratio)} times as many\npw <- function(n, hr, p1 = ${R(p.p1!)}, ratio = ${R(ratio)}, a = ${R(p.alpha)}) {\n  events <- n * (p1 + ratio * (1 - (1 - p1)^hr))\n  z <- abs(log(hr)) * sqrt(events * ratio) / (1 + ratio)\n  pnorm(z - qnorm(1 - a / 2)) + pnorm(-z - qnorm(1 - a / 2))\n}\n${solve(high, p.down === false ? `c(1, ${R(e * 3)})` : `c(${R(e / 3)}, 1)`, R(e))}`;
}
export { StatsError };
