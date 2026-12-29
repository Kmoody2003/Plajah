// Ready-made formulas and simulations for every field. Each one is an ordinary Compute cell.
import dating from './dating';
import life from './life';
import made from './made';
import physical from './physical';
import world from './world';

export interface Template { id: string; fields: string[]; level: 'common' | 'advanced'; title: string; line: string; /** the Compute cell */ code: string; /** draws in 3D or plays */ moves: boolean; dating: boolean; /** known answers, for the tests: name, value, tolerance in percent */ known: [string, number, number][] }
const read = (src: string, isDating: boolean): Template[] => src.trim().split(/\n\n(?=# )/).map(b => {
  const [head, ...rest] = b.split('\n'), [f, level, title, line] = head.slice(2).split('|').map(s => s.trim()), body: string[] = [], known: Template['known'] = [];
  for (const l of rest) { if (l.startsWith('! ')) { const [n, v, t = '0.1'] = l.slice(2).split(' '); known.push([n, Number(v), Number(t)]); } else body.push(l.startsWith('$ ') ? `%${l}` : l); }
  const code = [`%% ${title}`, ...body].join('\n').trimEnd();
  return { id: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), fields: f.split(','), level: level as Template['level'], title, line, code, moves: /^\s*(play|animate|simulate)\(/m.test(code), dating: isDating, known };
});
export const TEMPLATES: Template[] = [...read(dating, true), ...read(physical, false), ...read(life, false), ...read(made, false), ...read(world, false)];
/** A field's own templates first, then those it shares. */
export const templatesOf = (field: string) => TEMPLATES.filter(t => t.fields.includes(field)).sort((a, b) => a.fields.indexOf(field) - b.fields.indexOf(field));
