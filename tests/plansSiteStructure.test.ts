import test from 'node:test';
import assert from 'node:assert/strict';
import { FIR, LVL, LOADS, SPF, TWO_BY, WIDE, longestSpan, looseWalls, lookAtStructure, narrowWay, postCan, solidLengths, steelBeam, windKz, windPush, woodBeam } from '../services/plans/site/structure';
import { SKIN_ASSUMED, glaser, heatLoss, lightOf, soaked, sunPlace } from '../services/plans/site/warmth';
import { placeBuilding } from '../services/plans/site/place';
import { snowOn } from '../services/plans/site/snow';
import { siteIssues, study } from '../services/plans/site/checks';
import { exampleFacts } from '../services/plans/site/example';

const near = (a: number, b: number, t: number, w = '') => assert.ok(Math.abs(a - b) <= t, `${w}: got ${a}, expected ${b}`);
const FT = 0.3048, IN = 0.0254, PSF = 47.8803, LB = 4.44822;
test('floor joists reach exactly as far as the 2021 IRC table says', () => {
  // Table R502.3.1(2), 40 live and 10 dead, 16 inches apart, No. 2. Feet and inches.
  const sp = 16 * IN, span = (wood: typeof SPF, n: string) => longestSpan({ wood, b: 1.5, d: TWO_BY[n], repeat: true }, 10 * PSF * sp, 40 * PSF * sp) / IN;
  for (const [wood, n, ft, inch] of [[SPF, '2x6', 9, 4], [SPF, '2x8', 12, 3], [SPF, '2x10', 15, 5], [SPF, '2x12', 17, 10], [FIR, '2x10', 15, 7], [FIR, '2x12', 18, 1]] as Array<[typeof SPF, string, number, number]>) near(span(wood, n), ft * 12 + inch, 1.01, `${wood.name} ${n}`);
});
test('beams match bending, shear and sag worked by hand', () => {
  const L = 10 * FT, w = 300 * LB / FT, r = woodBeam({ wood: LVL, b: 3.5, d: 12 }, L, 0, w); near(r.bend, 300 * 100 / 8 * 12 / (3.5 * 144 / 6) / 2600, 1e-4); near(r.shear, 1.5 * 300 * (5 - 1) / (3.5 * 12) / 285, 1e-4); near(r.dip / IN, 5 * 25 * 120 ** 4 / (384 * 2e6 * 3.5 * 1728 / 12), 1e-4);
  const s = steelBeam(WIDE[1], 20 * FT, 500 * LB / FT, 500 * LB / FT); near(s.bend, 1000 * 400 / 8 * 12 / 27.5 / 33000, 1e-4); near(s.dip / IN, 5 * (500 / 12) * 240 ** 4 / (384 * 29e6 * 110), 1e-4);
});
test('a stocky post is crushed and a slender one buckles, as NDS 3.7 has it', () => { near(postCan(SPF, 5.5, 5.5, 0.05) / LB, 1150 * 30.25, 40); const r = 40, b = 1.5, tall = r * b * IN, e = 0.822 * 510e3 / 1600, F = 1150, k = e / F, cp = (1 + k) / 1.6 - Math.sqrt(((1 + k) / 1.6) ** 2 - k / 0.8); near(postCan(SPF, b, 7, tall) / LB, F * cp * b * 7, 1); assert.equal(postCan(SPF, 1.5, 3.5, 51 * 1.5 * IN), 0); });
test('wind pressure matches ASCE 7-16 figures', () => { near(windKz(15 * FT), 0.85, 0.005); near(windKz(30 * FT), 0.98, 0.005); near(windKz(15 * FT, 'B'), 0.575, 0.005); near(windPush(115 * 0.44704, 15 * FT) / PSF, 0.00256 * 0.849 * 0.85 * 115 ** 2, 0.06); });
test('walls with nothing below, solid pieces and the narrow way across', () => { const p = placeBuilding(exampleFacts()), l = looseWalls(p); assert.equal(l.length, 1); near(l[0].bare, 7.6, 0.3); assert.equal(l[0].wall.outside, false); const door = p.walls.find(w => w.openings.some(o => o.width === 4.9))!; near(solidLengths(door).reduce((a, b) => a + b, 0), door.len - 4.9, 1e-9); const n = narrowWay([[0, 0], [8, 0], [8, 5], [0, 5]]); near(n.span, 5, 1e-9); near(Math.abs(n.dir[1]), 1, 1e-9); near(n.at[0], 4, 1e-9); });
test('the whole building: loads add up, it leans the way it is pushed, and its rhythm is that of a house', () => {
  const f = exampleFacts(), p = placeBuilding(f), s = lookAtStructure(p, f.climate, snowOn(p, f.climate))!; const living = s.spans.find(q => q.room === 'Living')!; assert.equal(living.size, null); near(living.span, 6.38, 0.01);
  // The front wall: half the roof, one upstairs floor across the short way of each room, and two storeys of wall. Rooms span east to west here, so no floor load reaches it.
  const g = s.headers.find(h => h.wall.level === 1)!; near(g.line, LOADS.roofDead * 4.4 + 924 * 4.4, 1, 'roof line load'); assert.ok(s.sway && s.sway.period > 0.08 && s.sway.period < 0.5); assert.ok(s.sway!.lean[1] > s.sway!.lean[0], 'more push and less wall one way'); const w = s.wind!.ways[1]; near(w.push, s.wind!.q * 0.85 * 1.3 * w.area, 1e-6);
});
test('saturated vapour and a wall worked by hand', () => {
  near(soaked(0), 610.5, 1e-9); near(soaked(20), 2337, 2); near(soaked(-10), 260, 1);
  const dry = glaser([{ name: 'brick', d: 0.2, k: 0.8, mu: 10 }], { inside: 20, outside: 0, rhIn: 0.5, rhOut: 0.8 }); near(dry.u, 1 / (0.17 + 0.25), 1e-12); near(dry.temp[0], 20 - 20 / 0.42 * 0.13, 1e-9); assert.equal(dry.wet.length, 0);
  // Insulation indoors of a vapour-tight skin: water settles on the skin's inner face. Flow in less flow out, by hand.
  const L = [{ name: 'wool', d: 0.1, k: 0.04, mu: 1 }, { name: 'sheathing', d: 0.01, k: 0.13, mu: 200 }], w = glaser(L, { inside: 20, outside: -10, rhIn: 0.5, rhOut: 0.8 }); assert.equal(w.wet.length, 1); assert.equal(w.wet[0].between, 'wool and sheathing'); const q = 30 / (0.17 + 2.5 + 0.01 / 0.13), T = -10 + q * (0.04 + 0.01 / 0.13), pw = soaked(T), into = 2e-10 * (soaked(20) * 0.5 - pw) / 0.1, out = 2e-10 * (pw - soaked(-10) * 0.8) / 2; near(w.wet[0].gramsDay, (into - out) * 86.4e6, 1e-6);
});
test('heat loss is the sum of its parts', () => { const f = exampleFacts(), p = placeBuilding(f), h = heatLoss(p, f.climate)!, k = SKIN_ASSUMED; near(h.parts.reduce((s, q) => s + q.ua, 0), h.ua, 1e-9); near(h.parts.reduce((s, q) => s + q.share, 0), 1, 1e-12); near(h.peak, h.ua * 34, 1e-9); near(h.year!, h.ua * 3400 * 0.024, 1e-6); const roof = h.parts.find(q => q.name === 'Roof')!; near(roof.ua, (10 * 8 + 6.5 * 6.5) * k.roof, 1e-6); });
test('a south room gets winter sun, and its window area adds up', () => { const f = exampleFacts(), p = placeBuilding(f), at = sunPlace(f); assert.ok(at.known); near(at.lat, 42.3, 1e-9); const l = lightOf(p, at); assert.ok(l.find(r => r.name === 'Living')!.winter > 5); near(l.find(r => r.name === 'Living')!.glass, 2 * 2.4 * 1.2, 1e-9, 'front and back windows'); });

test('the example\'s planted problems are all found, each with its reason', () => {
  const s = study(exampleFacts()), ids = s.findings.map(f => f.issue.id), has = (r: RegExp, level?: string) => assert.ok(s.findings.some(f => r.test(f.issue.id) && (!level || f.issue.level === level)), `${r} in ${ids}`);
  has(/^water-fall-north/, 'stop'); has(/^water-flat-3$/, 'stop'); has(/^water-pond-1$/, 'stop'); has(/^water-floor$/, 'stop'); has(/^snow-ice-1$/, 'look'); has(/^snow-drift-3$/, 'look'); has(/^snow-slide-north$/, 'look'); has(/^structure-span$/); has(/^structure-loose$/); has(/^site-size$/, 'ok'); assert.equal(new Set(ids).size, ids.length); assert.ok(!ids.some(i => /water-fall-south/.test(i)), 'the front yard is fine');
  for (const { issue: i } of s.findings) { assert.ok(i.title && i.says && i.why, i.id); assert.ok(!/undefined|NaN|Infinity|null|\u2014/.test(JSON.stringify([i.title, i.says, i.why, i.fix, i.rule, i.assumed].filter(Boolean))), `${i.id}: ${i.says}`); }
});
test('with nothing to go on, it says what is missing and claims nothing', () => { const none = siteIssues({ climate: exampleFacts().climate }); assert.ok(none.length >= 3 && none.every(i => i.level === 'note' && i.id.startsWith('need-'))); const f = exampleFacts(), noFloor = siteIssues({ ...f, site: { ...f.site!, floor: undefined } }); assert.ok(noFloor.some(i => i.id === 'need-floor')); assert.ok(!noFloor.some(i => i.id === 'water-floor')); });
test('a missing climate value is named as assumed, and a stale site plan is caught', () => { const f = exampleFacts(); f.climate.snow.from = 'assumed'; const a = siteIssues(f).find(i => i.id === 'snow-load')!; assert.ok(a.assumed!.some(x => /ground snow load is assumed/.test(x))); f.site!.building = [[14, 14], [24, 14], [24, 22], [14, 22]]; assert.equal(siteIssues(f).find(i => i.id === 'site-size')!.level, 'stop'); });
test('without a floor height the walls stand under the roof and nothing is claimed about heights; a roof that misses its walls is reported', () => { const f = exampleFacts(), known = placeBuilding(f), p = placeBuilding({ ...f, site: undefined }); near(p.floor, known.floor, 0.35); assert.equal(p.floorKnown, false); const ids = siteIssues({ ...f, site: undefined }).map(i => i.id); assert.ok(!ids.some(i => /^structure-tip|^heights/.test(i))); assert.ok(!siteIssues(f).some(i => i.id === 'heights-roof')); f.roof!.planes.forEach(q => q.pts.forEach(v => { v[2] += 2; })); assert.equal(siteIssues(f).find(i => i.id === 'heights-roof')?.level, 'stop'); });
test('land with no building still says where its water goes', () => { const f = exampleFacts(), s = study({ climate: f.climate, site: { ...f.site!, building: undefined } }); assert.ok(s.flow && s.terrain); assert.ok(s.findings.some(q => q.issue.id === 'need-outline')); });
