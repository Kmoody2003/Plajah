// Lines in a cell that people without code can use. They are ordinary comments, so the cell still runs as it is.
//   %% Moving energy            the title
//   %$ E = \tfrac12 mv^2        the formula, as LaTeX
//   m = 70; %? Mass | kg | 1 to 500      a number to change
//   where = 'northern'; %? Where | northern, southern      a choice
//   ages = [1 2 3]; %? Ages | years | list                 a list
//   E = 0.5*m*v^2 %= Energy | J          an answer with its name and unit
export type Input = { name: string; label: string; unit: string; line: number } & ({ kind: 'number'; value: number; min: number; max: number; step: number } | { kind: 'choice'; value: string; options: string[] } | { kind: 'list'; value: string } | { kind: 'text'; value: string });
export interface Card { title: string; tex: string; inputs: Input[]; answers: Record<string, { label: string; unit: string }> }
const IN = /^(\s*([A-Za-z]\w*)\s*=\s*)(.+?)(\s*;?\s*%\?\s*)(.*)$/, OUT = /^\s*([A-Za-z]\w*)\s*=.*?%=\s*(.*)$/, NUM = /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const nice = (lo: number, hi: number, v: number) => { const p = 10 ** Math.floor(Math.log10((hi - lo) / 100 || 1)), whole = Number.isInteger(lo) && Number.isInteger(hi) && Number.isInteger(v) && hi - lo >= 8; return whole ? Math.max(1, p) : p; };
export function readCard(text: string): Card | null {
  if (!/%[%?=]/.test(text)) return null; const c: Card = { title: '', tex: '', inputs: [], answers: {} };
  text.split('\n').forEach((l, line) => {
    if (l.startsWith('%%')) { c.title ||= l.slice(2).trim(); return; } if (l.startsWith('%$')) { c.tex = l.slice(2).trim(); return; }
    const o = OUT.exec(l); if (o) { const [label, unit = ''] = o[2].split('|').map(s => s.trim()); c.answers[o[1]] = { label, unit }; return; }
    const m = IN.exec(l); if (!m) return; const [label, a = '', b = ''] = m[5].split('|').map(s => s.trim()), raw = m[3].trim(), base = { name: m[2], label, line };
    if (/^'.*'$|^".*"$/.test(raw)) { const value = raw.slice(1, -1).replace(/''/g, "'"); c.inputs.push(a.includes(',') ? { ...base, unit: '', kind: 'choice', value, options: a.split(',').map(s => s.trim()) } : { ...base, unit: '', kind: 'text', value }); return; }
    if (b === 'list') { c.inputs.push({ ...base, unit: a, kind: 'list', value: raw.replace(/^\[|\]$/g, '').trim() }); return; }
    const r = /^(\S+)\s+to\s+(\S+)$/.exec(b); if (!NUM.test(raw) || !r) return; const min = Number(r[1]), max = Number(r[2]), value = Number(raw); if (max > min) c.inputs.push({ ...base, unit: a, kind: 'number', value, min, max, step: nice(min, max, value) });
  });
  return c.inputs.length || Object.keys(c.answers).length ? c : null;
}
/** The same cell with one input changed. Anything that could be read as code is refused, so the text stays as it was. */
export function setInput(text: string, i: Input, value: string): string {
  const lines = text.split('\n'), m = IN.exec(lines[i.line] ?? ''); if (!m || m[2] !== i.name) return text; let v = value.trim();
  if (i.kind === 'number') { if (!NUM.test(v)) return text; } else if (i.kind === 'list') { const n = v.split(/[\s,;]+/).filter(Boolean); if (!n.length || !n.every(x => NUM.test(x))) return text; v = `[${n.join(' ')}]`; }
  else if (i.kind === 'choice') { if (!i.options.includes(v)) return text; v = `'${v}'`; } else v = `'${v.replace(/[\n%]/g, ' ').replace(/'/g, "''")}'`;
  lines[i.line] = m[1] + v + m[4] + m[5]; return lines.join('\n');
}
