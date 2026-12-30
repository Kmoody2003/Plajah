import test from 'node:test';
import assert from 'node:assert/strict';
import { Session, dataNames, type Output } from '../services/compute/run';
const run = (src: string, around?: any) => new Session(around).run(src);
const last = (o: Output[]) => { const x = o[o.length - 1] as any; assert.notEqual(x?.kind, 'error', JSON.stringify(x)); return x; };
const val = (src: string, around?: any) => { const l = src.split('\n'); return Number(last(run([...l.slice(0, -1), `answer_ = ${l.at(-1)};`, `disp(sprintf('%.15g', answer_))`].join('\n'), around)).text); };
const text = (src: string) => { const x = last(run(src)); return x.text; };
const near = (src: string, want: number, tol = 1e-9) => { const v = val(src); assert.ok(Math.abs(v - want) <= tol * Math.max(1, Math.abs(want)), `${src} = ${v}, expected ${want}`); };
const fails = (src: string, re: RegExp, line?: number) => { const e = run(src).at(-1) as any; assert.equal(e?.kind, 'error', src); assert.match(e.text, re); if (line) assert.equal(e.line, line); };

test('reads like MATLAB: precedence, spacing in brackets, transpose, text', () => {
  near('-2^2', -4); near('2^-1', 0.5); near('2^3^2', 64); near('-3+4*2', 5); near('sum([1 -2])', -1); near('sum([1 - 2])', -1); near('numel([1 - 2])', 1); near('numel([1 -2])', 2); near('numel([1, -2 +3])', 3); near('all(3:-1:1 == [3 2 1])', 1); near('10 - 3 - 2', 5); near('~0 + 1', 2); near("numel([1 2]')", 2);
  assert.equal(text("x = [1 2; 3 4]'"), '1  3\n2  4'); assert.equal(text("disp(['it' 's ' 'ok'])"), 'its ok'); assert.equal(text("disp('it''s')"), "it's"); near("a.b = 3;\na.c.d = 4;\na.b + a.c.d", 7); near('sum(1:3 ~= [1 9 3])', 1); near('sum(0.1:0.1:0.5 > 0.45)', 1); near('numel(0:0.1:1)', 11);
  assert.equal(run('x = 3;').length, 0); assert.equal((run('x = 3') as any)[0].name, 'x'); near('x = [1, 2, ... more\n 3];\nsum(x)', 6); near('x = 5; % a note\nx', 5);
});
test('indexing, end, growing, deleting, logic', () => {
  near('x = 10:10:50;\nx(end)', 50); near('x = 10:10:50;\nx(end-1)', 40); near('x = 1:5;\nsum(x(x > 2))', 12); near('A = [1 2; 3 4];\nA(2, 1)', 3); near('A = [1 2; 3 4];\nA(3)', 2); near('A = [1 2; 3 4];\nsum(A(:, 2))', 6); near('x = [];\nx(3) = 7;\nnumel(x) + x(3)', 10); near('x = 1:5;\nx(2) = [];\nsum(x)', 13); near('A = zeros(2);\nA(:, 1) = [5; 6];\nsum(sum(A))', 11); near('x=1:5;\nx(x>3)=0;\nsum(x)', 6); near('x = 1:9;\nx(min(end, 20))', 9);
  fails('x = 1:3;\nx(5)', /past the end/, 2); fails('x = 1:3; x(0)', /Counting starts at 1/);
});
test('loops, functions, handles', () => {
  near('s = 0;\nfor k = 1:10\n if mod(k,2) == 0, continue, end\n if k > 7, break; end\n s = s + k;\nend\ns', 16); near('n = 0; while n < 5, n = n + 1; end\nn', 5); near('function y = fact(n)\n if n <= 1\n  y = 1;\n else\n  y = n * fact(n-1);\n end\nend\nfact(6)', 720); near('a = 2; f = @(x) a*x.^2; a = 9;\nf(3)', 18); near('[m, i] = max([3 9 4]);\nm*10 + i', 92); near('[~, i] = max([3 9 4]);\ni', 2);
  assert.match((new Session(undefined, 200_000).run("while true, end")[0] as any).text, /taking too long/);
});
test('linear algebra against known answers', () => {
  near('A = [2 1; 1 3];\nb = [3; 5];\nx = A \\ b;\nx(1)*100 + x(2)', 80 + 1.4); near('det([1 2 3; 4 5 6; 7 8 10])', -3); near('norm(inv([4 7; 2 6]) * [4 7; 2 6] - eye(2))', 0, 1e-14); near('p = polyfit(0:5, 3*(0:5).^2 - 2*(0:5) + 1, 2);\nnorm(p - [3 -2 1])', 0, 1e-11); near('max(eig([2 0; 0 3]))', 3); near('sum(eig([1 2; 3 4]))', 5); near('prod(eig([4 1 0; 2 3 1; 0 1 2]))', 16, 1e-9); near('norm(roots([1 -6 11 -6]) - [3; 2; 1])', 0, 1e-9); near('[re, im] = roots([1 0 1]);\nmax(im)', 1); near('A=[4 1 2;1 3 0;2 0 5];\n[V, D] = eig(A);\nnorm(A*V - V*D)', 0, 1e-12); near('rank([1 2; 2 4])', 1);
  fails('[1 2; 2 4] \\ [1; 2]', /no single answer/); fails('[1 2 3] * [4 5 6]', /inner sizes must match.*\.\*/);
});
test('calculus and signals against known answers', () => {
  near('integral(@(x) exp(-x.^2), -6, 6)', Math.sqrt(Math.PI), 1e-10); near('fzero(@(x) cos(x) - x, 0.5)', 0.7390851332151607, 1e-14); near('x = fminsearch(@(p) (1-p(1))^2 + 100*(p(2)-p(1)^2)^2, [-1.2 1]);\nnorm(x - [1 1])', 0, 1e-5);
  near('[t, y] = ode45(@(t, y) [y(2); -y(1)], [0 2*pi], [1; 0]);\nabs(y(end, 1) - 1) + abs(y(end, 2))', 0, 1e-5); near('fs = 100; t = (0:299)/fs;\n[f, a] = spectrum(3*sin(2*pi*7*t) + 5, fs);\n[m, i] = max(a(2:end));\nf(i + 1) + m', 10, 1e-9); near('trapz(0:0.5:1, [0 0.5 1])', 0.5);
});
test('statistics, and every Sheet function by name', () => {
  near('std([2 4 4 4 5 5 7 9])', 2.138089935299395); near('median([5 1 3])', 3); near('corr([1 2 3 4], [2 4 6 9])', 0.9943767126843690, 1e-9); near('norm_s_dist(1.96, true)', 0.9750021048517795, 1e-9); near('t_test([1 2 3 4 5], [2 4 6 8 10], 2, 2)', 0.0943497728424378, 1e-9); near('gcd(12, 18)', 6); near('rng(4); a = rand(1, 3); rng(4);\nsum(abs(a - rand(1, 3)))', 0); near('mean(rand(1, 20000))', 0.5, 0.01); near('std(randn(1, 20000))', 1, 0.02);
  assert.deepEqual(run('rand(1,3)'), run('rand(1,3)'));
});
test('charts, live data, sheets and Build come through', () => {
  const p = last(run("x = linspace(0, 1, 5000);\nplot(x, x.^2, x, x)\ntitle('Two lines')\nlegend('square', 'straight')\nhold on\nscatter(0.5, 0.25)")); assert.equal(p.kind, 'plot'); assert.equal(p.lines.length, 3); assert.equal(p.title, 'Two lines'); assert.equal(p.lines[0].name, 'square'); assert.ok(p.lines[0].x.length <= 802); assert.equal(p.lines[2].kind, 'dots');
  const around = { data: { 'Gauge 3': { t: [0, 3.6e6], v: [4, 6], unit: 'µε' } }, sheets: { budget: { A1: '1,200', A2: '$300', B1: 'name' } } };
  assert.equal(val("mean(data('gauge 3').v) + max(data('Gauge 3').t)", around), 6); assert.equal(val("sum(sheet('Budget', 'A1:A2'))", around), 1500); assert.deepEqual(dataNames("a = data('Gauge 3'); % data('no')\nb = data(\"Two\");"), ['Gauge 3', 'Two']);
  assert.match((run("data('x')", around).at(-1) as any).text, /This project has: Gauge 3/);
  near('a = bridge(load=40); b = bridge(load=40, size=400);\na.sag > b.sag', 1); assert.deepEqual(last(run("simulate('fabric', fabric='silk')")), { kind: 'sim', sim: 'fabric', settings: { fabric: 'silk' } });
});
test('mistakes are explained in plain words, with the line', () => {
  fails('x = 1;\ny = x +', /missing/, 2); fails('a = 1\nb = meen(3)', /Did you mean “mean”/, 2); fails("x = 'abc", /closing quote/); fails('x = (1 + 2', /missing/); fails('for k = 1:3\n k', /“end” is missing/); fails('zeros(1e5)', /limit is/); fails('sqrt(-1)', /not a real number/); fails('[1 2 3] + [1 2]', /sizes don’t match/); fails('x = {1}', /not supported/); fails('window', /has no value yet/); fails('constructor', /has no value yet/);
});

test('notebooks from Jupyter and Matlab open, run what they can and keep the rest word for word', async () => {
  const { importNotebook, toJupyter } = await import('../services/compute/importNotebook');
  const py = importNotebook('Growth.ipynb', JSON.stringify({ nbformat: 4, metadata: { language_info: { name: 'python' } }, cells: [{ cell_type: 'markdown', source: ['# Growth\n', 'Six weeks.'] }, { cell_type: 'code', source: 'x = 3\nprint(x)', outputs: [{ output_type: 'stream', text: ['3\n'] }, { output_type: 'display_data', data: { 'image/png': 'AAAA' } }] }, { cell_type: 'code', source: '', outputs: [] }] }));
  assert.equal(py.cells.length, 2); assert.equal(py.runs, 1); assert.equal(py.kept, 0); assert.equal(py.pictures, 0); assert.equal(py.cells[1].lang, 'python'); assert.equal(py.cells[1].text, 'x = 3\nprint(x)');
  assert.deepEqual(py.cells[1].out?.map((o: any) => o.kind), ['text', 'picture']); assert.match(py.notes[0], /earlier results/);
  const again = importNotebook('Growth.ipynb', toJupyter('Growth', py.cells)); assert.equal(again.language, 'Python'); assert.equal(again.cells[1].text, py.cells[1].text);
  const r = importNotebook('r.ipynb', JSON.stringify({ metadata: { kernelspec: { name: 'ir', language: 'R' } }, cells: [{ cell_type: 'code', source: "d <- read.csv('a.csv')" }] })); assert.equal(r.cells[0].lang, 'r'); assert.ok(r.notes.some(n => /opens files/.test(n)));
  const jl = importNotebook('j.ipynb', JSON.stringify({ metadata: { language_info: { name: 'julia' } }, cells: [{ cell_type: 'code', source: 'x = 1', outputs: [{ output_type: 'stream', text: '1' }] }] })); assert.equal(jl.kept, 1); assert.match(jl.cells[0].text, /Its result\n\n1/); assert.match(jl.notes[0], /doesn’t run Julia/);
  const m = importNotebook('beam.m', '%% Beam\n% A shelf arm\nE = 200e9;\nx = E / 2\n%% Later\nclassdef Foo\n'); assert.equal(m.runs, 1); assert.equal(m.cells[0].text, 'Beam\nA shelf arm'); assert.equal(m.cells[1].text, 'E = 200e9;\nx = E / 2');
  const back = importNotebook('beam.ipynb', toJupyter('beam', m.cells)); assert.equal(back.runs, 1); assert.equal(back.cells[1].text, m.cells[1].text);
  assert.throws(() => importNotebook('x.ipynb', '{oops'), /could not be read/); assert.throws(() => importNotebook('x.ipynb', '{}'), /No cells/);
});

test('Python and R cells: what they ask for, what may be shown, and sheets as tables', async () => {
  const { asks, fitPictures } = await import('../services/compute/langs'); const { clean, sheetCsv } = await import('../services/compute/box');
  assert.deepEqual(asks({ lang: 'python', text: "a = readings('Gauge 3')\nb = readings(\"Gauge 3\")\n# readings('no')\nc = sheet('Sheet 1')" }), { readings: ['Gauge 3'], sheets: ['Sheet 1'] });
  assert.deepEqual(asks({ text: "x = data('Gauge 3') % data('no')" }), { readings: ['Gauge 3'], sheets: [] });
  const out = JSON.stringify(clean([{ kind: 'picture', src: 'https://elsewhere.example/x.png', alt: '' }, { kind: 'html', text: '<script>' }, { kind: 'text', text: 'ok' }])); assert.doesNotMatch(out, /elsewhere|script/); assert.match(out, /ok/); assert.deepEqual(clean('junk'), []);
  assert.match(sheetCsv({ A1: 'name', B1: 'n', A2: 'a, "b"', B2: 2 }), /"a, ""b""",2/);
  const pic = { kind: 'picture', src: `data:image/png;base64,${'A'.repeat(80)}`, alt: '' } as any, two = fitPictures([{ id: '1', kind: 'CODE', text: '', out: [pic, pic] } as any], 150); assert.deepEqual(two[0].out!.map(o => o.kind), ['picture', 'text']);
});
