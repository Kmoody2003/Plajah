// Compute's language: MATLAB-style, so notes, textbooks and old scripts mostly work as typed. This file only reads it.
export class ComputeError extends Error { constructor(message: string, public line = 0) { super(message); } }
type Tok = { t: 'num' | 'id' | 'str' | 'op' | 'nl' | 'kw' | 'eof'; v: string; n?: number; line: number; /** space before / after */ sb: boolean; sa: boolean };
export type Expr = { line: number } & (
  | { k: 'num'; n: number } | { k: 'str'; s: string } | { k: 'id'; name: string } | { k: 'all' } | { k: 'end' } | { k: 'skip' }
  | { k: 'bin'; op: string; a: Expr; b: Expr } | { k: 'un'; op: string; a: Expr } | { k: 'tr'; a: Expr }
  | { k: 'range'; a: Expr; step?: Expr; b: Expr } | { k: 'mat'; rows: Expr[][] } | { k: 'fn'; params: string[]; body: Expr } | { k: 'ref'; name: string }
  | { k: 'call'; f: Expr; args: Expr[]; named: [string, Expr][] } | { k: 'dot'; a: Expr; field: string });
export type Stmt = { line: number; quiet?: boolean } & (
  | { k: 'expr'; e: Expr } | { k: 'set'; to: Expr[]; e: Expr } | { k: 'if'; arms: [Expr | null, Stmt[]][] } | { k: 'for'; name: string; e: Expr; body: Stmt[] }
  | { k: 'while'; e: Expr; body: Stmt[] } | { k: 'break' } | { k: 'continue' } | { k: 'return' } | { k: 'func'; name: string; params: string[]; outs: string[]; body: Stmt[] });

const WORDS = new Set(['hold', 'axis', 'grid', 'format', 'close', 'clear', 'clc', 'figure', 'warning']);
const KW = new Set(['if', 'elseif', 'else', 'end', 'for', 'while', 'break', 'continue', 'return', 'function']);
const OPS = ['...', '.^', '.*', './', '.\\', ".'", '==', '~=', '!=', '<=', '>=', '&&', '||', '+', '-', '*', '/', '\\', '^', '<', '>', '=', '&', '|', '~', '!', '(', ')', '[', ']', '{', '}', ',', ';', ':', '@', '.', "'"];
function lex(src: string): Tok[] {
  const out: Tok[] = [], nest: string[] = []; let i = 0, line = 1; const ws = (c: string) => c === ' ' || c === '\t';
  const push = (t: Tok['t'], v: string, from: number, n?: number) => out.push({ t, v, n, line, sb: from > 0 && ws(src[from - 1]), sa: ws(src[i] ?? ' ') || src[i] === '\n' });
  while (i < src.length) {
    const c = src[i], from = i;
    if (ws(c) || c === '\r') { i++; continue; }
    if (c === '%' || c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (src.startsWith('...', i)) { while (i < src.length && src[i] !== '\n') i++; i++; line++; continue; }
    if (c === '\n') { i++; push('nl', '\n', from); line++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(\d+(\.(?![*/^\\'])\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i, i + 40))!; i += m[0].length; push('num', m[0], from, Number(m[0])); continue;
    }
    if (/[A-Za-z_]/.test(c)) { while (/[A-Za-z0-9_]/.test(src[i] ?? '')) i++; const v = src.slice(from, i), inside = nest.length && nest[nest.length - 1] !== '{', field = out[out.length - 1]?.v === '.'; push(KW.has(v) && !field && !(v === 'end' && inside) ? 'kw' : 'id', v, from); continue; }
    const p = out[out.length - 1], value = !!p && (p.t === 'num' || p.t === 'id' || p.t === 'str' || p.v === ')' || p.v === ']' || p.v === "'" || p.v === ".'"), inMat = nest[nest.length - 1] === '[';
    if (c === '"' || (c === "'" && !(value && !(inMat && ws(src[i - 1]))))) {
      let s = ''; i++; for (;;) { if (i >= src.length || src[i] === '\n') throw new ComputeError('This text is missing its closing quote.', line); if (src[i] === c) { if (src[i + 1] === c) { s += c; i += 2; continue; } i++; break; } s += src[i++]; }
      push('str', s, from); continue;
    }
    const op = OPS.find(o => src.startsWith(o, i)); if (!op) throw new ComputeError(`I can’t read “${c}” here.`, line);
    if ('([{'.includes(op)) nest.push(op); if (')]}'.includes(op)) nest.pop();
    i += op.length; push('op', op === '!=' ? '~=' : op === '!' ? '~' : op, from);
  }
  push('nl', '\n', i); push('eof', '', i); return out;
}

export function parse(src: string): Stmt[] {
  const T = lex(src); let p = 0;
  const at = (v: string) => T[p].v === v && T[p].t !== 'str', eat = (v: string) => at(v) && !!++p;
  const need = (v: string, what = `“${v}”`) => { if (!eat(v)) throw new ComputeError(T[p].t === 'eof' || T[p].t === 'nl' ? `${what} is missing at the end of this line.` : `Expected ${what} before “${T[p].v}”.`, Math.min(T[p].line, T[Math.max(0, p - 1)].line)); };
  const LEVELS = [['||'], ['&&'], ['|'], ['&'], ['<', '<=', '>', '>=', '==', '~=']];
  let mat = false; // inside [ ], a space can separate two values
  const splits = () => mat && T[p].sb && !T[p].sa && (T[p].v === '+' || T[p].v === '-') && T[p].t === 'op';
  const binary = (l: number): Expr => { if (l === LEVELS.length) return range(); let a = binary(l + 1); while (T[p].t === 'op' && LEVELS[l].includes(T[p].v)) { const { v, line } = T[p++]; a = { k: 'bin', op: v, a, b: binary(l + 1), line }; } return a; };
  const range = (): Expr => { const a = sum(); if (!at(':') || [')', ','].includes(T[p + 1].v)) return a; const line = T[p++].line, b = sum(); if (at(':')) { p++; return { k: 'range', a, step: b, b: sum(), line }; } return { k: 'range', a, b, line }; };
  const sum = (): Expr => { let a = product(); while ((at('+') || at('-')) && !splits()) { const { v, line } = T[p++]; a = { k: 'bin', op: v, a, b: product(), line }; } return a; };
  const product = (): Expr => { let a = unary(); while (T[p].t === 'op' && ['*', '/', '.*', './', '\\', '.\\'].includes(T[p].v)) { const { v, line } = T[p++]; a = { k: 'bin', op: v, a, b: unary(), line }; } return a; };
  const unary = (): Expr => { const { v, line, t } = T[p]; if (t === 'op' && ['-', '+', '~'].includes(v)) { p++; if (v === '~' && (at(',') || at(']'))) return { k: 'skip', line }; return { k: 'un', op: v, a: unary(), line }; } return power(); };
  const power = (): Expr => { let a = postfix(); while (at('^') || at('.^')) { const { v, line } = T[p++]; let sign = 1; while (at('-') || at('+')) if (T[p++].v === '-') sign = -sign; const b = postfix(); a = { k: 'bin', op: v, a, b: sign < 0 ? { k: 'un', op: '-', a: b, line } : b, line }; } return a; };
  const args = () => { const list: Expr[] = [], named: [string, Expr][] = [], was = mat; mat = false; nls(); while (!at(')')) { nls(); if (at(':') && [',', ')'].includes(T[p + 1].v)) list.push({ k: 'all', line: T[p++].line }); else if (T[p].t === 'id' && T[p + 1].v === '=' && T[p + 1].t === 'op') { const n = T[p].v; p += 2; named.push([n, expr()]); } else list.push(expr()); nls(); if (!eat(',')) break; } need(')'); mat = was; return { list, named }; };
  const nls = () => { while (T[p].t === 'nl') p++; };
  const postfix = (): Expr => { let a = primary(); for (;;) { const { line, sb } = T[p]; if (at('(') && !(mat && sb)) { p++; const { list, named } = args(); a = { k: 'call', f: a, args: list, named, line }; } else if (at("'") || at(".'")) { p++; a = { k: 'tr', a, line }; } else if (at('.') && T[p + 1].t === 'id') { p += 2; a = { k: 'dot', a, field: T[p - 1].v, line }; } else return a; } };
  const primary = (): Expr => {
    const x = T[p], line = x.line;
    if (x.t === 'num') { p++; return { k: 'num', n: x.n!, line }; } if (x.t === 'str') { p++; return { k: 'str', s: x.v, line }; }
    if (x.t === 'id') { p++; return x.v === 'end' ? { k: 'end', line } : { k: 'id', name: x.v, line }; }
    if (eat('(')) { const was = mat; mat = false; const e = expr(); need(')'); mat = was; return e; }
    if (eat('[')) { const was = mat; mat = true; const rows: Expr[][] = []; let row: Expr[] = []; for (;;) { if (T[p].t === 'eof') throw new ComputeError('“]” is missing.', line); if (at(';') || T[p].t === 'nl') { p++; if (row.length) rows.push(row); row = []; continue; } if (eat(']')) break; if (eat(',')) continue; row.push(expr()); } if (row.length) rows.push(row); mat = was; return { k: 'mat', rows, line }; }
    if (eat('@')) { if (eat('(')) { const params: string[] = []; while (!at(')')) { if (T[p].t !== 'id' && !at('~')) throw new ComputeError('A function’s inputs must be names.', line); params.push(T[p++].v); if (!eat(',')) break; } need(')'); const was = mat; mat = false; const body = expr(); mat = was; return { k: 'fn', params, body, line }; } if (T[p].t !== 'id') throw new ComputeError('“@” needs a function name or inputs, like @(x) x.^2.', line); return { k: 'ref', name: T[p++].v, line }; }
    if (at('{')) throw new ComputeError('Lists in { } are not supported here. Use [ ] for numbers, or a name with fields, like a.b = 2.', line);
    throw new ComputeError(x.t === 'nl' || x.t === 'eof' ? 'Something is missing at the end of this line.' : `“${x.v}” is not expected here.`, x.t === 'nl' ? line : line);
  };
  const expr = () => binary(0);
  const finish = (): boolean => { if (eat(';')) { while (T[p].t === 'nl') p++; return true; } if (eat(',') || T[p].t === 'nl') { while (T[p].t === 'nl') p++; return false; } if (T[p].t === 'eof') return false; throw new ComputeError(`“${T[p].v}” is not expected here.`, T[p].line); };
  const block = (...stops: string[]): Stmt[] => { const out: Stmt[] = []; for (;;) { while (T[p].t === 'nl' || at(';') || at(',')) p++; if (T[p].t === 'eof') { if (stops.length) throw new ComputeError('An “end” is missing.', T[p].line); return out; } if (T[p].t === 'kw' && stops.includes(T[p].v)) return out; out.push(stmt()); } };
  const lvalue = (e: Expr): boolean => e.k === 'id' || e.k === 'skip' || ((e.k === 'call') && !e.named.length && lvalue(e.f)) || (e.k === 'dot' && lvalue(e.a));
  const stmt = (): Stmt => {
    const { line, v, t } = T[p];
    if (t === 'kw') {
      p++;
      if (v === 'if') { const arms: [Expr | null, Stmt[]][] = []; let c: Expr | null = expr(); for (;;) { const body = block('elseif', 'else', 'end'); arms.push([c, body]); const w = T[p++].v; if (w === 'end') break; c = w === 'elseif' ? expr() : null; } return { k: 'if', arms, line }; }
      if (v === 'while') { const e = expr(), body = block('end'); p++; return { k: 'while', e, body, line }; }
      if (v === 'for') { const par = eat('('); if (T[p].t !== 'id') throw new ComputeError('A for loop needs a name, like for k = 1:10.', line); const name = T[p++].v; need('='); const e = expr(); if (par) need(')'); const body = block('end'); p++; return { k: 'for', name, e, body, line }; }
      if (v === 'break' || v === 'continue' || v === 'return') return { k: v, line };
      if (v === 'function') { const outs: string[] = []; const id = () => { if (T[p].t !== 'id') throw new ComputeError('Write a function like: function y = f(x)', line); return T[p++].v; }; let name = ''; if (eat('[')) { while (!at(']')) { outs.push(id()); eat(','); } need(']'); need('='); name = id(); } else { name = id(); if (eat('=')) { outs.push(name); name = id(); } } const params: string[] = []; if (eat('(')) { while (!at(')')) { params.push(id()); if (!eat(',')) break; } need(')'); } const body = block('end'); p++; return { k: 'func', name, params, outs, body, line }; }
      throw new ComputeError(`This “${v}” has nothing to close.`, line);
    }
    // Words with no brackets: hold on, axis equal, format long.
    if (t === 'id' && WORDS.has(v) && T[p + 1].v !== '(' && T[p + 1].v !== '=') { p++; const list: Expr[] = []; while (T[p].t === 'id' || T[p].t === 'num') list.push({ k: 'str', s: T[p++].v, line }); return { k: 'expr', e: { k: 'call', f: { k: 'id', name: v, line }, args: list, named: [], line }, line, quiet: finish() }; }
    const e = expr();
    if (at('=')) { p++; const to = e.k === 'mat' && e.rows.length === 1 ? e.rows[0] : [e]; if (!to.length || !to.every(lvalue)) throw new ComputeError('The left side of “=” must be a name.', line); const r = expr(); return { k: 'set', to, e: r, line, quiet: finish() }; }
    return { k: 'expr', e, line, quiet: finish() };
  };
  return block();
}
