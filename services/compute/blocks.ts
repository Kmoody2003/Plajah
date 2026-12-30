// Block diagrams: boxes joined by wires, run through time. A diagram is kept as plain lines of text inside a Compute cell,
// one line for each block, so it saves, syncs and opens like any other cell. No screen code.
import { evaluator } from './algebra';
import { ComputeError } from './parse';

export type Kind = 'step' | 'constant' | 'sine' | 'ramp' | 'pulse' | 'table' | 'sum' | 'gain' | 'product' | 'integrator' | 'transfer' | 'pid' | 'limit' | 'deadzone' | 'delay' | 'switch' | 'relay' | 'function' | 'scope';
type Param = { key: string; label: string; hint?: string } & ({ type: 'number'; value: number; min?: number; max?: number; /** can be left empty */ open?: boolean } | { type: 'list'; value: number[] } | { type: 'signs'; value: string } | { type: 'rule'; value: string });
export interface KindInfo { kind: Kind; name: string; group: 'Sources' | 'Maths' | 'Change over time' | 'Limits and choices' | 'See the result'; line: string; /** names of the inputs; “many” takes one to eight */ ins: string[] | 'many' | 'signs'; params: Param[] }
const n = (key: string, label: string, value: number, more: { min?: number; max?: number; open?: boolean; hint?: string } = {}): Param => ({ type: 'number', key, label, value, ...more });
export const KINDS: KindInfo[] = [
  { kind: 'step', name: 'Step', group: 'Sources', line: 'Jumps from one number to another', ins: [], params: [n('before', 'Before', 0), n('after', 'After', 1), n('at', 'Jumps at', 1)] },
  { kind: 'constant', name: 'Constant', group: 'Sources', line: 'One number that never changes', ins: [], params: [n('value', 'Value', 1)] },
  { kind: 'sine', name: 'Wave', group: 'Sources', line: 'Swings smoothly up and down', ins: [], params: [n('size', 'Height', 1), n('every', 'Time for one wave', 5, { min: 1e-9 }), n('middle', 'Middle', 0), n('shift', 'Starts later by', 0)] },
  { kind: 'ramp', name: 'Ramp', group: 'Sources', line: 'Climbs steadily', ins: [], params: [n('slope', 'Climbs each unit of time', 1), n('at', 'Starts at', 0), n('before', 'Before', 0)] },
  { kind: 'pulse', name: 'Pulses', group: 'Sources', line: 'Switches on and off again and again', ins: [], params: [n('high', 'On', 1), n('low', 'Off', 0), n('every', 'Time between starts', 10, { min: 1e-9 }), n('width', 'Percent of the time on', 50, { min: 0, max: 100 }), n('at', 'Starts at', 0)] },
  { kind: 'table', name: 'Table', group: 'Sources', line: 'Follows numbers you type', ins: [], params: [{ type: 'list', key: 'times', label: 'Times', value: [0, 5, 10] }, { type: 'list', key: 'values', label: 'Values', value: [0, 1, 0] }] },
  { kind: 'sum', name: 'Add and subtract', group: 'Maths', line: 'Adds its inputs, or takes them away', ins: 'signs', params: [{ type: 'signs', key: 'signs', label: 'Signs', value: '+-', hint: 'One + or - for each input' }] },
  { kind: 'gain', name: 'Multiply by a number', group: 'Maths', line: 'Makes a signal larger or smaller', ins: ['in'], params: [n('by', 'Multiply by', 2)] },
  { kind: 'product', name: 'Multiply together', group: 'Maths', line: 'Multiplies or divides its inputs', ins: 'signs', params: [{ type: 'signs', key: 'signs', label: 'Signs', value: '**', hint: 'One * or / for each input' }] },
  { kind: 'function', name: 'Formula', group: 'Maths', line: 'Any formula of its input, called u', ins: ['u'], params: [{ type: 'rule', key: 'rule', label: 'Formula of u', value: 'sqrt(u)' }] },
  { kind: 'integrator', name: 'Build-up', group: 'Change over time', line: 'Adds up its input over time (an integrator)', ins: ['in'], params: [n('start', 'Starts at', 0), n('low', 'Never below', NaN, { open: true }), n('high', 'Never above', NaN, { open: true })] },
  { kind: 'transfer', name: 'Transfer function', group: 'Change over time', line: 'How a system answers, as one polynomial over another', ins: ['in'], params: [{ type: 'list', key: 'top', label: 'Top, highest power of s first', value: [1] }, { type: 'list', key: 'bottom', label: 'Bottom, highest power of s first', value: [1, 1] }] },
  { kind: 'pid', name: 'PID controller', group: 'Change over time', line: 'Pushes an error towards zero', ins: ['error'], params: [n('p', 'Push now (P)', 1), n('i', 'Push for what has built up (I)', 0), n('d', 'Push against change (D)', 0), n('filter', 'Smoothing of D', 100, { min: 1e-9, hint: 'Higher reacts faster' }), n('low', 'Never below', NaN, { open: true }), n('high', 'Never above', NaN, { open: true })] },
  { kind: 'delay', name: 'Delay', group: 'Change over time', line: 'Gives its input later', ins: ['in'], params: [n('by', 'Later by', 1, { min: 0 }), n('start', 'Until then', 0)] },
  { kind: 'limit', name: 'Limit', group: 'Limits and choices', line: 'Keeps a signal between two numbers', ins: ['in'], params: [n('low', 'Never below', -1), n('high', 'Never above', 1)] },
  { kind: 'deadzone', name: 'Dead zone', group: 'Limits and choices', line: 'Ignores small signals', ins: ['in'], params: [n('low', 'Ignores from', -0.5), n('high', 'to', 0.5)] },
  { kind: 'switch', name: 'Switch', group: 'Limits and choices', line: 'Passes one of two signals', ins: ['deciding input', 'when at or above', 'when below'], params: [n('above', 'Changes over at', 0)] },
  { kind: 'relay', name: 'Thermostat', group: 'Limits and choices', line: 'Turns on at one level and off at another', ins: ['in'], params: [n('on', 'Turns on at', 1), n('off', 'Turns off at', -1), n('high', 'Gives when on', 1), n('low', 'Gives when off', 0)] },
  { kind: 'scope', name: 'Chart', group: 'See the result', line: 'Draws what comes in', ins: 'many', params: [] },
];
export const KIND = Object.fromEntries(KINDS.map(k => [k.kind, k])) as Record<Kind, KindInfo>;
export interface Block { name: string; kind: Kind; p: Record<string, number | number[] | string>; /** the block feeding each input, or '' */ ins: string[]; x: number; y: number }
export interface Diagram { title: string; run: number; step: number; unit: string; blocks: Block[] }
export interface Problem { block?: string; text: string }

export const words = (name: string) => name.replace(/_/g, ' ');
export const newBlock = (kind: Kind, name: string, x = 0, y = 0): Block => { const p: Block['p'] = {}; for (const a of KIND[kind].params) if (!(a.type === 'number' && a.open)) p[a.key] = Array.isArray(a.value) ? [...a.value] : a.value; const b: Block = { name, kind, p, ins: [], x, y }; b.ins = Array(inputs(b)).fill(''); return b; };
/** How many inputs a block has now. */
export function inputs(b: Pick<Block, 'kind' | 'p' | 'ins'>): number { const k = KIND[b.kind].ins; return k === 'signs' ? String(b.p.signs ?? '').length : k === 'many' ? Math.min(8, Math.max(1, b.ins.length)) : k.length; }
export const inputName = (b: Block, i: number): string => { const k = KIND[b.kind].ins; return k === 'signs' ? `input ${i + 1} (${String(b.p.signs)[i]})` : k === 'many' ? `line ${i + 1}` : k[i]; };
/** A name that isn't taken, safe to use as a variable. */
export function freeName(d: Diagram, want: string): string { let base = want.trim().replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'n$1') || 'block'; if (['t', 'title', 'run'].includes(base)) base += '_'; let name = base; for (let i = 2; d.blocks.some(b => b.name === name); i++) name = `${base}${i}`; return name; }

// Reading and writing
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/, bad = (line: number, t: string): never => { throw new ComputeError(`Line ${line} of the diagram: ${t}`); };
export function readBlocks(text: string): Diagram {
  const d: Diagram = { title: '', run: 10, step: 0.01, unit: 'seconds', blocks: [] }, placed = new Set<string>(); text.split('\n').forEach((raw, i) => {
    const l = raw.trim(), at = i + 1; if (!l || l.startsWith('%')) return; let m = /^title\s+(.*)$/.exec(l); if (m) { d.title = m[1]; return; }
    if ((m = /^run\s+(\S+)(?:\s+step\s+(\S+))?(?:\s+in\s+(.+))?$/.exec(l)) && NUM.test(m[1])) { d.run = Number(m[1]); if (m[2]) { if (!NUM.test(m[2])) bad(at, `“${m[2]}” is not a number.`); d.step = Number(m[2]); } if (m[3]) d.unit = m[3].trim(); return; }
    m = /^([A-Za-z]\w*)\s*:\s*([a-z]+)\b(.*)$/.exec(l); if (!m) return bad(at, 'write a block like “speed: gain by 2 <- engine”.'); const [, name, kind] = m; let rest = m[3]; const K = Object.hasOwn(KIND, kind) ? KIND[kind as Kind] : bad(at, `there is no block called “${kind}”. Use ${KINDS.map(k => k.kind).join(', ')}.`); if (d.blocks.some(b => b.name === name)) bad(at, `there are two blocks called “${name}”.`); if (name === 't') bad(at, '“t” is kept for time. Use another name.');
    const b = newBlock(K.kind, name); const pos = /@\s*(-?[\d.]+)\s+(-?[\d.]+)\s*$/.exec(rest); if (pos) { b.x = Number(pos[1]); b.y = Number(pos[2]); placed.add(name); rest = rest.slice(0, pos.index); } const w = rest.indexOf('<-'), wires = w < 0 ? [] : rest.slice(w + 2).split(',').map(s => s.trim().replace(/^\?$/, '')); if (w >= 0) rest = rest.slice(0, w);
    const T = rest.trim().split(/\s+/).filter(Boolean); for (let j = 0; j < T.length; ) { const a = K.params.find(q => q.key === T[j]) ?? bad(at, `“${T[j]}” is not a setting of this block.${K.params.length ? ` It has: ${K.params.map(q => q.key).join(', ')}.` : ''}`); j++; if (a.type === 'rule') { b.p[a.key] = T.slice(j).join(' '); break; } if (a.type === 'signs') { b.p[a.key] = T[j++] ?? ''; continue; } if (a.type === 'number') { if (!NUM.test(T[j] ?? '')) bad(at, `“${a.key}” needs a number.`); b.p[a.key] = Number(T[j++]); continue; } const v: number[] = []; while (NUM.test(T[j] ?? '')) v.push(Number(T[j++])); if (!v.length) bad(at, `“${a.key}” needs numbers.`); b.p[a.key] = v; }
    for (const s of wires) if (s && !/^[A-Za-z]\w*$/.test(s)) bad(at, `“${s}” is not the name of a block.`); b.ins = K.ins === 'many' ? (wires.length ? wires.slice(0, 8) : ['']) : Array.from({ length: inputs(b) }, (_, k) => wires[k] ?? ''); if (wires.length > b.ins.length) bad(at, `this block takes ${b.ins.length || 'no'} input${b.ins.length === 1 ? '' : 's'}, not ${wires.length}.`); d.blocks.push(b);
  }); if (d.blocks.some(b => !placed.has(b.name))) arrange(d); return d;
}
const num = (v: number) => String(Number(v.toPrecision(12)));
export function writeBlocks(d: Diagram): string {
  const o = [`title ${d.title.replace(/\n/g, ' ')}`.trimEnd(), `run ${num(d.run)} step ${num(d.step)} in ${d.unit.replace(/\n/g, ' ') || 'seconds'}`]; if (!d.title.trim()) o.shift();
  for (const b of d.blocks) { const p = KIND[b.kind].params.flatMap(a => { const v = b.p[a.key]; return v === undefined || (typeof v === 'number' && !Number.isFinite(v)) || v === '' ? [] : [`${a.key} ${Array.isArray(v) ? v.map(num).join(' ') : typeof v === 'number' ? num(v) : v}`]; }); o.push([`${b.name}: ${b.kind}`, ...p, ...(b.ins.length ? [`<- ${b.ins.map(s => s || '?').join(', ')}`] : []), `@ ${Math.round(b.x)} ${Math.round(b.y)}`].join(' ')); } return o.join('\n');
}
/** Sources on the left, charts on the right, each block after what feeds it. */
export function arrange(d: Diagram): void { const level = new Map<string, number>(), by = new Map(d.blocks.map(b => [b.name, b])), go = (b: Block, seen: Set<string>): number => { const had = level.get(b.name); if (had !== undefined) return had; if (seen.has(b.name)) return 0; const v = b.ins.reduce((m, s) => { const f = by.get(s); return f && !seen.has(s) ? Math.max(m, go(f, new Set(seen).add(b.name)) + 1) : m; }, 0); if (!seen.size) level.set(b.name, v); return v; }; d.blocks.forEach(b => go(b, new Set())); const rows = new Map<number, number>(); for (const b of d.blocks) { const c = level.get(b.name) ?? 0, r = rows.get(c) ?? 0; rows.set(c, r + 1); b.x = 20 + c * 200; b.y = 40 + r * 110; } }

/** The cell a diagram lives in: `loop = diagram([ 'line' 'line' ])`, with anything before and after left alone. */
export interface DiagramCell { before: string; name: string; text: string; /** other inputs, like wind=[t v] */ more: string; after: string }
const CELL = /^([\s\S]*?)(?:^|\n)[ \t]*(?:([A-Za-z]\w*)[ \t]*=[ \t]*)?diagram\(\s*(?:\[\s*((?:'(?:[^'\n]|'')*'[ \t]*;?[ \t]*(?:%[^\n]*)?\n?\s*)*)\]|'((?:[^'\n]|'')*)')\s*(,[^\n]*?)?\)[ \t]*;?[ \t]*(?:\n|$)([\s\S]*)$/;
export function readCell(cell: string): DiagramCell | null { if (!/\bdiagram\(/.test(cell)) return null; const m = CELL.exec(cell); if (!m || /%[^\n]*$/.test(m[1].split('\n').at(-1)!) && !m[1].includes('\n')) { if (!m) return null; } const q = m![3] ?? (m![4] !== undefined ? `'${m![4]}'` : ''); return { before: m![1], name: m![2] ?? '', text: [...q.matchAll(/'((?:[^'\n]|'')*)'/g)].map(x => x[1].replace(/''/g, "'")).join('\n'), more: m![5] ?? '', after: m![6] }; }
export const writeCell = (c: DiagramCell): string => `${c.before ? `${c.before.replace(/\n$/, '')}\n` : ''}${c.name || 'result'} = diagram([\n${c.text.split('\n').map(l => `  '${l.replace(/'/g, "''")}'`).join('\n')}\n]${c.more});${c.after ? `\n${c.after}` : ''}`;

// Checking
const P = (b: Block, k: string, or = 0): number => { const v = b.p[k]; return typeof v === 'number' && !Number.isNaN(v) ? v : or; }, L = (b: Block, k: string): number[] => (Array.isArray(b.p[k]) ? (b.p[k] as number[]) : []), strip = (a: number[]) => { let i = 0; while (i < a.length - 1 && !a[i]) i++; return a.slice(i); };
/** Does the output move at once when the input does? */
const atOnce = (b: Block): boolean => (b.kind === 'integrator' || b.kind === 'delay' || b.kind === 'relay' ? false : b.kind === 'transfer' ? strip(L(b, 'top')).length === strip(L(b, 'bottom')).length : true);
const list = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
export function problems(d: Diagram, feeds: Record<string, unknown> = {}): Problem[] {
  const o: Problem[] = [], by = new Map(d.blocks.map(b => [b.name, b])), say = (b: Block, text: string) => o.push({ block: b.name, text: `${words(b.name)}: ${text}` });
  if (!d.blocks.length) return [{ text: 'Add a block to begin.' }]; if (!(d.run > 0)) o.push({ text: 'The running time must be above zero.' }); if (!(d.step > 0) || d.step > d.run) o.push({ text: 'The step must be above zero and shorter than the running time.' }); else if (d.run / d.step > 100_000) o.push({ text: 'That is over 100,000 steps. Use a longer step or a shorter time.' });
  if (d.blocks.length > 200) o.push({ text: 'A diagram can hold 200 blocks.' }); if (!d.blocks.some(b => b.kind === 'scope')) o.push({ text: 'Add a chart and connect something to it, to see a result.' });
  for (const b of d.blocks) {
    b.ins.forEach((s, i) => { if (!s) say(b, b.ins.length > 1 ? `nothing is connected to its ${inputName(b, i)}.` : 'nothing is connected to its input.'); else if (!by.has(s)) say(b, `“${s}” is not in the diagram.`); else if (by.get(s)!.kind === 'scope') say(b, 'a chart has no output to connect from.'); });
    for (const a of KIND[b.kind].params) { if (a.type !== 'number') continue; const v = b.p[a.key]; if (v === undefined) { if (!a.open) say(b, `“${a.label}” needs a number.`); continue; } if (typeof v !== 'number' || !Number.isFinite(v)) { if (!a.open) say(b, `“${a.label}” needs a number.`); } else if (a.min !== undefined && v < a.min) say(b, `“${a.label}” must be ${a.min ? 'above 0' : '0 or more'}.`); else if (a.max !== undefined && v > a.max) say(b, `“${a.label}” must be ${a.max} or less.`); }
    if ('low' in b.p && 'high' in b.p && b.kind !== 'pulse' && b.kind !== 'relay' && P(b, 'low', -Infinity) > P(b, 'high', Infinity)) say(b, 'the lower number is above the higher one.'); if (b.kind === 'relay' && P(b, 'on') === P(b, 'off')) say(b, 'it needs a gap between turning on and turning off.');
    if (b.kind === 'delay' && P(b, 'by') > 0 && P(b, 'by') < d.step) say(b, `the delay is shorter than one step (${num(d.step)}). Use a shorter step.`);
    if (b.kind === 'sum' && !/^[+-]{1,8}$/.test(String(b.p.signs ?? ''))) say(b, 'its signs must be + or -, one for each input, up to 8.'); if (b.kind === 'product' && !/^[*/]{1,8}$/.test(String(b.p.signs ?? ''))) say(b, 'its signs must be * or /, one for each input, up to 8.');
    if (b.kind === 'transfer') { const t = strip(L(b, 'top')), w = strip(L(b, 'bottom')); if (!w.length || !w[0]) say(b, 'the bottom can’t be zero.'); else if (t.length > w.length) say(b, 'the top has a higher power of s than the bottom, which would need to know the future.'); else if (w.length > 13) say(b, 'the bottom can have 12 powers of s at most.'); }
    if (b.kind === 'table' && !feeds[b.name]) { const t = L(b, 'times'), v = L(b, 'values'); if (t.length !== v.length) say(b, `there are ${t.length} times but ${v.length} values.`); else if (t.some((x, i) => i && x < t[i - 1])) say(b, 'its times must go upwards.'); }
    if (b.kind === 'function') { try { const e = evaluator(String(b.p.rule ?? '')), x = e.vars.filter(v => v !== 'u'); if (x.length) say(b, `its formula can only use u, not ${list(x)}.`); } catch (e: any) { say(b, e?.message ?? 'its formula could not be read.'); } }
  }
  if (!o.length) { const loop = order(d).loop; if (loop) o.push({ block: loop[0], text: `${list(loop.map(words))} ${loop.length > 1 ? 'feed each other in a circle' : 'feeds itself'}, so each needs the answer before it can be worked out. Put a build-up, a delay or a transfer function in the circle.` }); } return o;
}
/** Blocks in the order they can be worked out, or the circle that prevents it. */
function order(d: Diagram): { list: Block[]; loop?: string[] } { const by = new Map(d.blocks.map(b => [b.name, b])), state = new Map<string, 1 | 2>(), out: Block[] = [], path: string[] = []; let loop: string[] | undefined; const go = (b: Block): void => { if (loop || state.get(b.name) === 2) return; if (state.get(b.name) === 1) { loop = path.slice(path.indexOf(b.name)); return; } state.set(b.name, 1); path.push(b.name); if (atOnce(b)) for (const s of b.ins) { const f = by.get(s); if (f) go(f); } path.pop(); state.set(b.name, 2); out.push(b); }; d.blocks.forEach(go); return { list: out, loop }; }

// Running
export interface Result { t: number[]; /** every block's output at each time */ signal: Record<string, number[]>; charts: { name: string; lines: { name: string; y: number[] }[] }[]; notes: string[] }
type Feed = { t: number[]; v: number[] };
/** Runs a diagram. Steps are halved until halving again changes nothing you could see. */
export function runBlocks(d: Diagram, feeds: Record<string, Feed> = {}, tick: () => void = () => {}, /** most steps in one go */ budget = 1_500_000): Result {
  const p = problems(d, feeds); if (p.length) throw new ComputeError(p.slice(0, 3).map(x => x.text).join(' ')); const notes: string[] = []; let a = pass(d, feeds, 1, tick), k = 1; const room = budget / (d.run / d.step), finish = (warn?: string): Result => { if (warn) notes.push(warn); else if (k > 2) notes.push(`Smaller steps of ${num(d.step / k)} were used to keep this accurate.`); if (a.wild) notes.push(`The numbers grow without end, so this stops at ${num(a.t.at(-1)!)} ${d.unit}.`); return { t: a.t, signal: a.signal, charts: d.blocks.filter(b => b.kind === 'scope').map(b => ({ name: b.name, lines: b.ins.map(s => ({ name: words(s), y: a.signal[s] })) })), notes }; };
  for (;;) { if (k * 2 > Math.min(64, room)) { return finish('This moves too fast for the step, so treat the numbers with care. A shorter step may help.'); } const b = pass(d, feeds, k * 2, tick), off = gap(a, b); a = b; k *= 2; if (off < 1e-3) return finish(); }
}
type Pass = { t: number[]; signal: Record<string, number[]>; wild: boolean };
/** The largest typical difference between two runs, as a share of how much each signal moves. */
function gap(a: Pass, b: Pass): number { if (a.wild !== b.wild) return a.wild && !b.wild ? 1 : Math.abs(a.t.length - b.t.length) < 3 ? 0 : 1; let worst = 0; for (const k of Object.keys(a.signal)) { const x = a.signal[k], y = b.signal[k], m = Math.min(x.length, y.length); let s = 0, lo = Infinity, hi = -Infinity, big = 0; for (let i = 0; i < m; i++) { s += (x[i] - y[i]) ** 2; lo = Math.min(lo, y[i]); hi = Math.max(hi, y[i]); big = Math.max(big, Math.abs(y[i])); } worst = Math.max(worst, Math.sqrt(s / m) / Math.max(hi - lo, big * 1e-6, 1e-12)); } return worst; }
function pass(d: Diagram, feeds: Record<string, Feed>, split: number, tick: () => void): Pass {
  const { list: seq } = order(d), at = new Map(seq.map((b, i) => [b.name, i])), N = seq.length, from = seq.map(b => b.ins.map(s => at.get(s)!)), out = new Float64Array(N), end = d.run, h = d.step / split;
  // Moments when a source jumps. Steps begin and end there, so no step ever runs across a jump.
  const jumps: number[] = []; for (const b of seq) { if (b.kind === 'step' || b.kind === 'ramp') jumps.push(P(b, 'at')); if (b.kind === 'pulse') { const w = P(b, 'width') / 100, e = P(b, 'every'); for (let k = 0; k < 20000 && P(b, 'at') + k * e < end; k++) jumps.push(P(b, 'at') + k * e, P(b, 'at') + (k + w) * e); } if (b.kind === 'table') jumps.push(...(feeds[b.name]?.t ?? L(b, 'times')).slice(0, 20000)); }
  const late = [...new Set(seq.filter(b => b.kind === 'delay').map(b => P(b, 'by')))]; let wave = [0, ...jumps]; for (let k = 0; k < 4 && late.length; k++) { wave = [...new Set(wave.flatMap(j => late.map(x => j + x)))].filter(j => j < end).slice(0, 5000); jumps.push(...wave); }
  const n = Math.max(1, Math.round(end / d.step)), marks: number[] = [], keep = new Set<number>(); { const j = [...new Set(jumps)].filter(x => x > 0 && x < end).sort((x, y) => x - y); let q = 0; const push = (x: number, k: boolean) => { const last = marks.at(-1); if (last !== undefined && x - last < h * 1e-6) { if (k) { marks[marks.length - 1] = marks.length === 1 ? last : x; keep.add(marks.length - 1); } return; } marks.push(x); if (k) keep.add(marks.length - 1); }; for (let i = 0; i <= n * split; i++) { const x = i * end / (n * split); while (q < j.length && j[q] < x - h * 1e-6) push(j[q++], false); push(x, i % split === 0); } }
  // Where each block keeps what it remembers
  const st = seq.map(() => 0); let S = 0; const den = seq.map(b => (b.kind === 'transfer' ? strip(L(b, 'bottom')) : [])), nu = seq.map((b, i) => { if (b.kind !== 'transfer') return []; const t = strip(L(b, 'top')); return [...Array(den[i].length - t.length).fill(0), ...t].map(v => v / den[i][0]); }); seq.forEach((b, i) => { st[i] = S; S += b.kind === 'integrator' ? 1 : b.kind === 'transfer' ? den[i].length - 1 : b.kind === 'pid' ? 2 : 0; }); den.forEach((v, i) => { if (v.length) den[i] = v.map(x => x / v[0]); });
  const x = new Float64Array(S), rule = seq.map(b => (b.kind === 'function' ? evaluator(String(b.p.rule)).at : null)), on = seq.map(() => false), modal = seq.some(b => b.kind === 'relay' || b.kind === 'switch'), past = seq.map(b => (b.kind === 'delay' ? { t0: [] as number[], t1: [] as number[], a: [] as number[], b: [] as number[] } : null)); seq.forEach((b, i) => { if (b.kind === 'integrator') x[st[i]] = Math.min(P(b, 'high', Infinity), Math.max(P(b, 'low', -Infinity), P(b, 'start'))); });
  const tab = seq.map(b => (b.kind === 'table' ? feeds[b.name] ?? { t: L(b, 'times'), v: L(b, 'values') } : null));
  /** All outputs at a time. “mid” is a moment inside the current step, which decides which side of a jump we are on. */
  const work = (t: number, mid: number, y: Float64Array) => { for (let i = 0; i < N; i++) { const b = seq[i], f = from[i], u = f.length ? out[f[0]] : 0; switch (b.kind) {
    case 'step': out[i] = mid >= P(b, 'at') ? P(b, 'after') : P(b, 'before'); break; case 'constant': out[i] = P(b, 'value'); break; case 'sine': out[i] = P(b, 'middle') + P(b, 'size') * Math.sin(2 * Math.PI * (t - P(b, 'shift')) / P(b, 'every')); break; case 'ramp': out[i] = P(b, 'before') + (mid >= P(b, 'at') ? P(b, 'slope') * (t - P(b, 'at')) : 0); break;
    case 'pulse': { const z = (mid - P(b, 'at')) / P(b, 'every'); out[i] = z >= 0 && z - Math.floor(z) < P(b, 'width') / 100 ? P(b, 'high') : P(b, 'low'); break; }
    case 'table': { const { t: q, v } = tab[i]!; let k = 0, g = q.length - 1; if (mid <= q[0]) out[i] = v[0] ?? 0; else if (mid >= q[g]) out[i] = v[g]; else { while (g - k > 1) { const m = (k + g) >> 1; if (q[m] <= mid) k = m; else g = m; } out[i] = v[k] + (v[g] - v[k]) * (t - q[k]) / (q[g] - q[k]); } break; }
    case 'sum': { const s = b.p.signs as string; let r = 0; for (let k = 0; k < f.length; k++) r += s[k] === '-' ? -out[f[k]] : out[f[k]]; out[i] = r; break; } case 'product': { const s = b.p.signs as string; let r = 1; for (let k = 0; k < f.length; k++) r = s[k] === '/' ? r / out[f[k]] : r * out[f[k]]; out[i] = r; break; } case 'gain': out[i] = P(b, 'by') * u; break; case 'function': out[i] = rule[i]!({ u }); break;
    case 'integrator': out[i] = Math.min(P(b, 'high', Infinity), Math.max(P(b, 'low', -Infinity), y[st[i]])); break;
    case 'transfer': { const m = den[i].length - 1, s = st[i], thru = nu[i][0]; let r = thru ? thru * u : 0; for (let k = 0; k < m; k++) r += (nu[i][m - k] - thru * den[i][m - k]) * y[s + k]; out[i] = r; break; }
    case 'pid': { const s = st[i]; out[i] = Math.min(P(b, 'high', Infinity), Math.max(P(b, 'low', -Infinity), P(b, 'p') * u + y[s] + (P(b, 'd') ? P(b, 'd') * P(b, 'filter') * (u - y[s + 1]) : 0))); break; }
    case 'limit': out[i] = Math.min(P(b, 'high'), Math.max(P(b, 'low'), u)); break; case 'deadzone': out[i] = u > P(b, 'high') ? u - P(b, 'high') : u < P(b, 'low') ? u - P(b, 'low') : 0; break; case 'switch': out[i] = on[i] ? out[f[1]] : out[f[2]]; break; case 'relay': out[i] = P(b, on[i] ? 'high' : 'low'); break;
    case 'delay': { const by = P(b, 'by'), H = past[i]!, m = mid - by; if (m < 0 || !H.t0.length) { out[i] = P(b, 'start'); break; } let k = 0, g = H.t0.length; while (g - k > 1) { const c = (k + g) >> 1; if (H.t0[c] <= m) k = c; else g = c; } const t0 = H.t0[k], t1 = H.t1[k]; out[i] = t1 > t0 ? H.a[k] + (H.b[k] - H.a[k]) * Math.min(1, (t - by - t0) / (t1 - t0)) : H.a[k]; break; } case 'scope': out[i] = u; break; } } };
  /** How fast everything remembered is changing. Call after work. */
  const rates = (y: Float64Array, r: Float64Array) => { for (let i = 0; i < N; i++) { const b = seq[i], s = st[i]; if (b.kind === 'integrator') { const u = out[from[i][0]], v = y[s], hi = P(b, 'high', Infinity), lo = P(b, 'low', -Infinity); r[s] = (v >= hi && x0[s] >= hi && u > 0) || (v <= lo && x0[s] <= lo && u < 0) ? 0 : u; } else if (b.kind === 'transfer') { const m = den[i].length - 1; if (!m) continue; let top = out[from[i][0]]; for (let k = 0; k < m; k++) { top -= den[i][m - k] * y[s + k]; if (k < m - 1) r[s + k] = y[s + k + 1]; } r[s + m - 1] = top; } else if (b.kind === 'pid') { const u = out[from[i][0]], raw = P(b, 'p') * u + y[s] + (P(b, 'd') ? P(b, 'd') * P(b, 'filter') * (u - y[s + 1]) : 0), push = P(b, 'i') * u; r[s] = (raw > P(b, 'high', Infinity) && push > 0) || (raw < P(b, 'low', -Infinity) && push < 0) ? 0 : push; r[s + 1] = P(b, 'd') ? P(b, 'filter') * (u - y[s + 1]) : 0; } } };
  /** Which way each switch and thermostat should be, from what reaches it now. They only change between steps, and a step ends where one changes. */
  const want = (i: number): boolean => { const b = seq[i], u = out[from[i][0]]; if (b.kind === 'switch') return u >= P(b, 'above'); const a = P(b, 'on'), z = P(b, 'off'); return a > z ? (u >= a ? true : u <= z ? false : on[i]) : u <= a ? true : u >= z ? false : on[i]; }, flips = () => { for (let i = 0; i < N; i++) if ((seq[i].kind === 'relay' || seq[i].kind === 'switch') && want(i) !== on[i]) return true; return false; };
  const look = (t: number, mid: number) => { work(t, mid, x); for (let k = 0; modal && k < 8 && flips(); k++) { for (let i = 0; i < N; i++) if (seq[i].kind === 'relay' || seq[i].kind === 'switch') on[i] = want(i); work(t, mid, x); } };
  const res: Pass = { t: [], signal: Object.fromEntries(seq.map(b => [b.name, []])), wild: false }, k1 = new Float64Array(S), k2 = new Float64Array(S), k3 = new Float64Array(S), k4 = new Float64Array(S), y = new Float64Array(S), x0 = new Float64Array(S), put = () => { for (let i = 0; i < N; i++) res.signal[seq[i].name].push(out[i]); };
  // The D part starts at rest, as if the first error had always been there.
  look(0, marks[1] / 2); for (let g = 0; g < 2; g++) { seq.forEach((b, i) => { if (b.kind === 'pid') x[st[i] + 1] = out[from[i][0]]; }); look(0, marks[1] / 2); }
  /** One Runge-Kutta step from x0. Leaves the end in x. */
  const stride = (t: number, dt: number, mid: number) => { x.set(x0); work(t, mid, x); rates(x, k1); for (let j = 0; j < S; j++) y[j] = x[j] + dt / 2 * k1[j]; work(t + dt / 2, mid, y); rates(y, k2); for (let j = 0; j < S; j++) y[j] = x[j] + dt / 2 * k2[j]; work(t + dt / 2, mid, y); rates(y, k3); for (let j = 0; j < S; j++) y[j] = x[j] + dt * k3[j]; work(t + dt, mid, y); rates(y, k4); for (let j = 0; j < S; j++) x[j] += dt / 6 * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]); seq.forEach((b, i) => { if (b.kind === 'integrator') x[st[i]] = Math.min(P(b, 'high', Infinity), Math.max(P(b, 'low', -Infinity), x[st[i]])); }); };
  for (let m = 0; m < marks.length; m++) {
    tick(); const t = marks[m], next = marks[m + 1] ?? t + h, mid = (t + next) / 2; look(t, mid); if (keep.has(m)) { res.t.push(t); put(); let big = 0; for (let i = 0; i < N; i++) { const v = out[i]; if (Number.isNaN(v)) { const b = seq[i], why = b.kind === 'function' ? `its formula has no value when u is ${num(out[from[i][0]])}` : b.kind === 'product' ? 'it divides zero by zero' : 'its value is not a number'; if (!res.t.length || !['function', 'product'].includes(b.kind)) continue; throw new ComputeError(`${words(b.name)}: at time ${num(t)}, ${why}.`); } big = Math.max(big, Math.abs(v)); } if (!(big < 1e12)) { res.wild = true; res.t.pop(); for (const b of seq) res.signal[b.name].pop(); break; } } if (m === marks.length - 1) break;
    for (let a = t, turns = 0; a < next; ) {
      let dt = next - a; if (a > t) look(a, mid); for (let i = 0; i < N; i++) if (past[i]) { past[i]!.t0.push(a); past[i]!.a.push(out[from[i][0]]); } x0.set(x); stride(a, dt, mid); work(a + dt, mid, x);
      if (modal && turns < 40 && flips()) { let lo = 0, hi = dt; for (let k = 0; k < 40 && hi - lo > dt * 1e-10; k++) { const c = (lo + hi) / 2; stride(a, c, mid); work(a + c, mid, x); if (flips()) hi = c; else lo = c; } dt = Math.max(hi, dt * 1e-8); stride(a, dt, mid); work(a + dt, mid, x); turns++; }
      for (let i = 0; i < N; i++) if (past[i]) { past[i]!.t1.push(a + dt); past[i]!.b.push(out[from[i][0]]); } a = next - a - dt < h * 1e-9 ? next : a + dt;
    }
  }
  if (!res.t.length) throw new ComputeError('The numbers are too large from the start.'); return res;
}

// Ready-made diagrams
export interface DiagramExample { id: string; title: string; line: string; name: string; text: string }
export const DIAGRAMS: DiagramExample[] = [
  { id: 'cruise', title: 'Cruise control', line: 'A controller holds a car’s speed when it meets a hill.', name: 'drive', text: `title Cruise control
run 60 step 0.05 in seconds
target: step before 20 after 25 at 5 @ 20 40
error: sum signs +- <- target, car @ 220 30
engine: pid p 900 i 60 d 0 filter 100 low 0 high 4000 <- error @ 420 40
hill: step before 0 after 800 at 30 @ 420 170
push: sum signs +- <- engine, hill @ 620 30
car: transfer top 1 bottom 1200 40 <- push @ 820 40
speed: scope <- car, target @ 1020 30` },
  { id: 'room', title: 'Room thermostat', line: 'A heater turns on and off while the night gets cold.', name: 'room', text: `title Room thermostat
run 24 step 0.02 in hours
outside: sine size 6 every 24 middle 4 shift 12 @ 20 170
heater: relay on 19 off 21 high 9 low 0 <- inside @ 220 40
leaving: sum signs +- <- inside, outside @ 220 160
loss: gain by 0.25 <- leaving @ 420 170
change: sum signs +- <- heater, loss @ 620 30
inside: integrator start 15 <- change @ 820 40
temperature: scope <- inside, outside @ 1020 30` },
  { id: 'car', title: 'Car suspension', line: 'The same bump with a good damper and a worn one.', name: 'ride', text: `title Car suspension
run 4 step 0.005 in seconds
bump: step before 0 after 5 at 0.5 @ 20 110
good_damper: transfer top 1800 16000 bottom 320 1800 16000 <- bump @ 240 40
worn_damper: transfer top 300 16000 bottom 320 300 16000 <- bump @ 240 180
body_height: scope <- good_damper, worn_damper, bump @ 460 78` },
  { id: 'tank', title: 'Water tank', line: 'A pump fills a tank that leaks faster the fuller it is.', name: 'tank', text: `title Water tank
run 120 step 0.05 in minutes
pump: pulse high 0.5 low 0 every 40 width 60 at 0 @ 20 40
net: sum signs +- <- pump, leak @ 220 30
fill: gain by 0.4 <- net @ 420 40
level: integrator start 0.5 low 0 high 3 <- fill @ 620 40
leak: function rule 0.25 sqrt(u) <- level @ 420 170
water_level: scope <- level @ 820 40
flow: scope <- pump, leak @ 820 180` },
];
export const diagramCode = (e: Pick<DiagramExample, 'name' | 'text'>): string => writeCell({ before: '', name: e.name, text: e.text, more: '', after: '' });
