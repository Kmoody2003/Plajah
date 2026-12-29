// What a Compute block holds inside a Tutto document, and how to run one. No screen code.
import type { TelaComputeCell, TelaComputeDevice, TelaDoc } from '../../types';
import type { Around, Output } from './run';

const id = () => `c${Math.random().toString(36).slice(2, 9)}`;
export const codeCell = (text = ''): TelaComputeCell => ({ id: id(), kind: 'CODE', text });
export const noteCell = (text = ''): TelaComputeCell => ({ id: id(), kind: 'NOTE', text });
export const makeCompute = (deviceId: string, cells: TelaComputeCell[] = [codeCell()], name = 'Compute', project?: TelaComputeDevice['project']): TelaComputeDevice => ({ id: deviceId, type: 'COMPUTE', name, width: 760, height: 1000, cells, ...(project ? { project } : {}) });

/** A one-page Tutto document holding a Compute block. */
export function computeDoc(ownerId: string, title: string, cells?: TelaComputeCell[], project?: TelaComputeDevice['project'], now = Date.now()): TelaDoc {
  const k = `${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`, dev = makeCompute(`dev_${k}`, cells, 'Compute', project);
  return { id: `${COMPUTE_DOC}${project ? `${project.id}_` : ''}${k}`, ownerId, title, frames: [{ id: `frame_${k}`, kind: 'SCREEN', preset: 'FREE', x: 0, y: 0, w: dev.width, h: dev.height, deviceIds: [dev.id], label: 'Compute' }], devices: { [dev.id]: dev }, createdAt: now, updatedAt: now } as TelaDoc;
}
export const COMPUTE_DOC = 'tela_compute_';
export const computeOf = (d: TelaDoc) => Object.values(d.devices).find((x): x is TelaComputeDevice => x.type === 'COMPUTE');

/** A worker that finished cleanly waits for the next run, so moving a slider answers at once. */
let ready: Worker | null = null;
/** Runs the cells in a worker. Returns a way to stop. */
export function runBlock(cells: { id: string; text: string }[], around: Around, on: { cell: (id: string, out: Output[], ms: number) => void; done: (why?: string) => void }, limitMs = 60_000): () => void {
  const w = ready ?? new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); ready = null; let over = false;
  const end = (why?: string, fine = false) => { if (over) return; over = true; clearTimeout(t); if (fine && !ready) ready = w; else w.terminate(); on.done(why); }, t = setTimeout(() => end('Stopped after a minute. Look for a loop that never ends, or work on fewer numbers.'), limitMs);
  w.onmessage = e => { if (over) return; if (e.data.done) end(e.data.why, !e.data.why); else on.cell(e.data.id, e.data.out, e.data.ms); }; w.onerror = () => end('Compute could not start. Reload the page and try again.');
  w.postMessage({ cells: cells.map(({ id, text }) => ({ id, text })), around }); return () => end('Stopped.');
}

export interface Example { id: string; title: string; line: string; field: string[]; cells: () => TelaComputeCell[] }
export const EXAMPLES: Example[] = [
  { id: 'bridge', title: 'How heavy a lorry can a bridge take?', line: 'Runs Plajah Build’s structural solver 9 times and charts the answer.', field: ['engineering', 'architecture'], cells: () => [
    noteCell('Try each lorry weight on a 48-metre steel bridge. When the hardest-working part passes 1, it has reached its limit.'), codeCell("loads = 20:30:290;\nuse = arrayfun(@(t) bridge(span=48, load=t).use, loads);\nplot(loads, use)\ntitle('Hardest-working part of the bridge')\nxlabel('Lorry, tonnes')\nylabel('Share of its limit')\nlimit = interp1(use, loads, 1)"), codeCell("simulate('bridge', span=48, load=40)")] },
  { id: 'quake', title: 'Why does one tower sway and another not?', line: 'Shakes a tower at different rhythms to find the one it can’t stand.', field: ['earth', 'architecture', 'physics'], cells: () => [
    noteCell('Every building has its own rhythm. Shaking near that rhythm moves it most.'), codeCell("rhythm = 0.2:0.1:1.2;\nsway = arrayfun(@(r) tower(storeys=10, rhythm=r).sway, rhythm);\nplot(rhythm, sway)\ntitle('How far the roof moves')\nxlabel('Shakes per second')\nylabel('Millimetres')\nown = tower(storeys=10).frequency"), codeCell("simulate('tower', storeys=10)")] },
  { id: 'spring', title: 'A swing that dies away', line: 'Solves a differential equation and finds its rhythm.', field: ['physics', 'mathematics', 'engineering'], cells: () => [
    codeCell("k = 40;  m = 2;  drag = 0.6;\n[t, y] = ode45(@(t, y) [y(2); -(k*y(1) + drag*y(2))/m], linspace(0, 12, 600), [1; 0]);\nplot(t, y(:, 1))\ntitle('Swing')\nxlabel('Seconds')\nylabel('Metres')"), codeCell("[f, a] = spectrum(y(:, 1), 1/(t(2) - t(1)));\n[big, i] = max(a(2:end));\nmeasured = f(i + 1)\nexpected = sqrt(k/m)/(2*pi)")] },
  { id: 'outbreak', title: 'How an outbreak spreads', line: 'The classic infection model, with and without fewer contacts.', field: ['medicine', 'biology', 'data', 'mathematics'], cells: () => [
    codeCell("function d = spread(y, contacts)\n  new = contacts * y(1) * y(2);\n  d = [-new; new - y(2)/7; y(2)/7];\nend\nstart = [0.999; 0.001; 0];\n[t, a] = ode45(@(t, y) spread(y, 0.40), 0:120, start);\n[t, b] = ode45(@(t, y) spread(y, 0.22), 0:120, start);\nplot(t, 100*a(:, 2), t, 100*b(:, 2))\nlegend('Usual contacts', 'Fewer contacts')\ntitle('People ill at once')\nxlabel('Days')\nylabel('Percent')"), codeCell("worst_day = max(100*a(:, 2))\nworst_day_fewer = max(100*b(:, 2))")] },
  { id: 'fit', title: 'Fit a line and ask if it is real', line: 'A fit, how strong it is, and the chance of seeing it by luck.', field: ['data', 'psychology', 'economics', 'chemistry'], cells: () => [
    codeCell("dose = [1 2 3 4 5 6 7 8];\nyield = [2.1 2.9 4.2 4.8 6.3 6.6 8.1 8.7];\np = polyfit(dose, yield, 1);\nscatter(dose, yield)\nhold on\nplot(dose, polyval(p, dose))\nlegend('Measured', 'Fit')\ntitle('Dose and yield')"), codeCell("r = corr(dose, yield);\nn = numel(dose);\nt = r*sqrt((n - 2)/(1 - r^2));\nslope = p(1)\nr\nchance = t_dist_2t(t, n - 2)")] },
  { id: 'matrix', title: 'Solve equations with matrices', line: 'Systems of equations, eigenvalues and a check.', field: ['mathematics', 'physics', 'cs', 'chemistry'], cells: () => [codeCell('A = [4 -1 0; -1 4 -1; 0 -1 4];\nb = [2; 6; 2];\nx = A \\ b\nleft_over = norm(A*x - b)'), codeCell('[V, D] = eig(A);\nstrengths = diag(D)')] },
];
export const liveExample = (name: string, unit: string): TelaComputeCell[] => { const q = name.replace(/'/g, "''"); return [codeCell(`d = data('${q}');\nplot(d.t, d.v)\ntitle('${q}')\nxlabel('Hours since the first reading')\nylabel('${unit.replace(/'/g, "''")}')`), codeCell("average = mean(d.v)\nspread = std(d.v)\np = polyfit(d.t, d.v, 1);\nchange_per_hour = p(1)")]; };
