// The pure helpers behind the Parlor's movement: piece identities, the snaking domino chain, trick frames.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitChain, layChain, trackPieces } from '../playkit/tabletop/pieceMotion';
import { ParticleField, MAX_PARTICLES } from '../playkit/tabletop/particles';
import { MOMENTS } from '../playkit/tabletop/moments';
import { tableCues } from '../services/gamerNet/sfx/tableCues';
import { tableGame } from '../services/gamerNet/games/table';
import * as CK from '../services/gamerNet/games/checkers';
import { trickSteps } from '../playkit/tabletop/trickMotion';

const cells = (o: Record<number, string>) => Array.from({ length: 64 }, (_, i) => o[i] ?? '');
const colour = (a: string, b: string) => a[0] === b[0];
const at = (ps: ReturnType<typeof trackPieces>, cell: number) => ps.find(p => p.cell === cell && !p.gone);

test('a moved piece keeps its identity and a captured one leaves a ghost', () => {
  const a = trackPieces(null, cells({ 0: 'wr', 8: 'bp' }), [], colour);
  const b = trackPieces(a, cells({ 8: 'wr' }), [0, 8], colour);
  assert.equal(at(b, 8)!.id, at(a, 0)!.id);
  assert.deepEqual(b.filter(p => p.gone).map(p => p.id), [at(a, 8)!.id]);
});

test('castling keeps the rook, promotion keeps the pawn', () => {
  const a = trackPieces(null, cells({ 60: 'wk', 63: 'wr', 9: 'wp' }), [], colour);
  const b = trackPieces(a, cells({ 62: 'wk', 61: 'wr', 9: 'wp' }), [60, 62], colour);
  assert.equal(at(b, 61)!.id, at(a, 63)!.id);
  const c = trackPieces(b, cells({ 62: 'wk', 61: 'wr', 1: 'wq' }), [9, 1], colour);
  assert.equal(at(c, 1)!.id, at(a, 9)!.id);
  assert.equal(c.some(p => p.gone), false);
});

/** A legal random line of the double-six set, played from both ends. */
function randomLine(seed: number): { line: [number, number][]; anchor: number } {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const bag: [number, number][] = []; for (let a = 0; a < 7; a++) for (let b = a; b < 7; b++) bag.push([a, b]);
  bag.sort(() => rnd() - 0.5);
  const line = [bag.pop()!]; let anchor = 0;
  for (;;) {
    const L = line[0][0], R = line[line.length - 1][1], left = rnd() < 0.5;
    const end = left ? L : R, i = bag.findIndex(t => t.includes(end));
    if (i < 0) { const o = left ? R : L; if (!bag.some(t => t.includes(o))) return { line, anchor }; continue; }
    const [t] = bag.splice(i, 1), far = t[0] === end ? t[1] : t[0];
    if (left) { line.unshift([far, end]); anchor++; } else line.push([end, far]);
  }
}

test('domino chains never overlap, lose a tile or leave their felt', () => {
  let worst = 1e9;
  for (let seed = 1; seed <= 400; seed++) {
    const { line, anchor } = randomLine(seed);
    for (const [w, h] of [[1040, 420], [340, 420]]) {
      const { layout, unit } = fitChain(line, anchor, w, h, 26);
      assert.equal(new Set(layout.tiles.map(t => t.key)).size, line.length);
      assert.ok((layout.maxX - layout.minX) * unit <= w + 1e-6 && (layout.maxY - layout.minY) * unit <= h + 1e-6);
      const box = layout.tiles.map(t => ({ k: t.key, x: t.x, y: t.y, hx: t.upright ? 0.5 : 1, hy: t.upright ? 1 : 0.5 }));
      for (let i = 0; i < box.length; i++) for (let j = 0; j < i; j++) {
        const p = box[i], q = box[j];
        assert.ok(Math.abs(p.x - q.x) >= p.hx + q.hx - 1e-6 || Math.abs(p.y - q.y) >= p.hy + q.hy - 1e-6, `seed ${seed} ${w}x${h}: ${p.k} overlaps ${q.k}`);
      }
      worst = Math.min(worst, unit);
    }
  }
  assert.ok(worst >= 9, `smallest half-tile ${worst.toFixed(1)}px`);
});

test('an empty line lays out to nothing', () => assert.deepEqual(layChain([], 0, 5).tiles, []));

const P = (...cs: string[]) => cs.map((c, p) => ({ p, c }));
test('a finished trick is shown card by card, held, swept, then the next lead lands', () => {
  const steps = trickSteps(P('AS'), P('2H'), P('AS', '3S', '4S', '5S'), 0);
  assert.deepEqual(steps.map(s => s.frame.cards.length), [2, 3, 4, 4, 4, 0, 1]);
  assert.deepEqual(steps.map(s => s.frame.sweep), [false, false, false, false, true, false, false]);
  assert.equal(steps[3].frame.winner, 0);
  assert.ok(steps.reduce((n, s) => n + s.wait, 0) < 3000);
});
test('a table that did not just grow is not animated', () => assert.deepEqual(trickSteps(P('AS', '3S'), P('2H'), null, 0), []));

test('the particle pool never grows past its cap and empties itself', () => {
  const f = new ParticleField(() => 0.5);
  for (let i = 0; i < 40; i++) for (const m of Object.values(MOMENTS)) for (const b of m.bursts ?? []) f.emit(100, 100, b, 2, i % 2 ? { x: 400, y: 50 } : undefined);
  assert.equal(f.live.length, MAX_PARTICLES);
  for (let i = 0; i < 60 * 5; i++) { f.step(1 / 60); for (const p of f.live) assert.ok(Number.isFinite(p.x + p.y + p.size)); }
  assert.equal(f.live.length, 0);
});

test('a jump is felt when the piece lands, a chain climbs in pitch, rhythm play answers at once', () => {
  const b = '.'.repeat(64).split(''); b[61] = 'b'; b[52] = 'r'; b[34] = 'r'; b[1] = 'r';
  const s: CK.CheckersState = { b: b.join(''), t: 0, q: 0, plies: 4 }, after = CK.play(s, [61, 43, 25])!;
  const cues = tableCues('checkers', JSON.stringify(s), JSON.stringify(after), 0);
  const caps = cues.filter(c => c.moment === 'capture');
  assert.equal(caps.length, 2); assert.ok(caps[0].at > 100 && caps[1].at > caps[0].at && caps[1].pitch! > caps[0].pitch!);
  assert.equal(cues.find(c => c.text)?.text, 'Double jump');
  assert.equal(tableCues('checkers', JSON.stringify(s), JSON.stringify(after), 0, true)[0].at, 0);
});

test('every game: a whole CPU match gives only known, finite cues, and never doubles the trick sounds', () => {
  for (const id of ['chess', 'checkers', 'dominoes', 'spades', 'euchre', 'bidwhist', 'hearts', 'tunk', 'holdem']) {
    const g = tableGame(id)!; let st = g.initial(); let n = 0;
    for (let i = 0; i < 60 && !g.outcome(st); i++) {
      const seat = g.seatToMove(st), next = g.apply(st, seat, g.botMove(st, seat)); if (!next) break;
      for (const c of tableCues(id, st, next, 0)) {
        n++; assert.ok(c.at >= 0 && c.at < 5000, `${id} ${c.at}`); assert.ok(c.moment || c.sound); if (c.moment) assert.ok(MOMENTS[c.moment]);
        if (['spades', 'euchre', 'bidwhist', 'hearts'].includes(id)) assert.ok(c.sound !== 'card' && c.sound !== 'sweep');
      }
      st = next;
    }
    assert.ok(n > 0, `${id} made no cue`);
  }
});
