import test from 'node:test'; import assert from 'node:assert/strict'; import { FaceMuscles } from './faceMuscles';
const run = (m: FaceMuscles, now: Record<string, number>, want: Record<string, number>, s: number, fps = 60, see?: (t: number) => void): void => { for (let i = 1; i <= Math.round(s * fps); i++) { m.step(now, want, 1 / fps); see?.(i / fps); } };
test('a pull starts gently, never passes its mark, and is the same at any frame rate', () => {
  const at = (fps: number): number[] => { const m = new FaceMuscles(0), n: Record<string, number> = {}, o: number[] = []; run(m, n, { browInnerUp: 0.8 }, 0.5, fps, (t) => { if (Math.abs(t * 10 - Math.round(t * 10)) < 1e-6) o.push(n.browInnerUp); assert.ok(n.browInnerUp <= 0.8 + 1e-9); }); return o; };
  const a = at(30), b = at(120); assert.equal(a.length, 5); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${v} ${b[i]}`)); assert.ok(a[4] > 0.78);
  const m = new FaceMuscles(0), n: Record<string, number> = {}; m.step(n, { browInnerUp: 1 }, 1 / 120); const one = n.browInnerUp; m.step(n, { browInnerUp: 1 }, 1 / 120); assert.ok(n.browInnerUp - one > one);     // still gathering speed
});
test('lids are quicker than brows, brows than cheeks; letting go is slower than pulling', () => {
  const m = new FaceMuscles(0), n: Record<string, number> = {}; run(m, n, { eyeBlinkLeft: 1, browInnerUp: 1, cheekPuff: 1 }, 0.06); assert.ok(n.eyeBlinkLeft > n.browInnerUp && n.browInnerUp > n.cheekPuff);
  run(m, n, { browInnerUp: 1 }, 1); const up = new FaceMuscles(0), u: Record<string, number> = {}; run(up, u, { browInnerUp: 1 }, 0.1); run(m, n, {}, 0.1); assert.ok(1 - n.browInnerUp < u.browInnerUp);
  run(m, n, {}, 2); assert.deepEqual(n, {});
});
test('the two sides differ a little and end the same; closed lips hold before they part', () => {
  const m = new FaceMuscles(), n: Record<string, number> = {}; run(m, n, { mouthSmileLeft: 0.7, mouthSmileRight: 0.7 }, 0.06); assert.ok(n.mouthSmileRight - n.mouthSmileLeft > 0.01, JSON.stringify(n)); run(m, n, { mouthSmileLeft: 0.7, mouthSmileRight: 0.7 }, 1.5); assert.ok(Math.abs(n.mouthSmileRight - n.mouthSmileLeft) < 0.002, JSON.stringify(n));
  const j = new FaceMuscles(), k: Record<string, number> = {}; run(j, k, {}, 0.1); let most = 0; run(j, k, { jawOpen: 0.5 }, 0.5, 60, () => { most = Math.max(most, j.stick); }); assert.ok(most > 0.03 && j.stick < 0.002, String([most, j.stick]));
});
