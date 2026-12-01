import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { newPlan, rectRoom, defaultBrief } from '../services/floorPlan/model';
import { fixture, matchFixture } from '../services/floorPlan/fixtures';
import { linenFor } from '../services/floorPlan/fabrics';
import { applyHomography, footprint, homography, rectifyFloorPoints, separation, stitchRooms, openingFrame, squareUp, polygonArea } from '../services/floorPlan/geometry';
import { autoLayout, nearestFree, seatsAt, keepPad } from '../services/floorPlan/layout';
import { checkPlan } from '../services/floorPlan/validate';
import { buildBom, budgetSwaps, bomCsv } from '../services/floorPlan/materials';
import { requiredExits, danceFloorSize } from '../services/floorPlan/knowledge';
import { applyOps, parseCommand, sanitizeOps, parseAgentJson } from '../services/floorPlan/agent';
import { parseGuestCsv, solveSeating, escortCards } from '../services/floorPlan/seating';
import { diffPlans, reviewState, type ReviewEntry } from '../services/floorPlan/review';
import { roomFromTrace, rescaleRoom, sanitizeVision, pickKeyframes, sharpness } from '../services/floorPlan/capture';
import { planToSvg, planToTelaDoc, chairPositions } from '../services/floorPlan/export';
import { decorPrompt, planFacts } from '../services/floorPlan/decor';
import type { FloorPlan } from '../services/floorPlan/model';

const ballroom = (guests = 150, over = {}) => autoLayout(newPlan('Test', rectRoom('Ballroom', 80, 60), { guestCount: guests, service: 'PLATED', ...over })).plan;

describe('linens', () => {
  test('60" round: floor-length → 120", lap → 85"/90" (industry chart)', () => {
    const r60 = fixture('round_60');
    assert.match(linenFor(r60, 'FLOOR', 'POLYESTER').label, /^120"/);
    assert.equal(linenFor(r60, 'FLOOR', 'POLYESTER').dropIn, 30);
    assert.ok(/^(85|90)"/.test(linenFor(r60, 'LAP', 'POLYESTER').label));
  });
  test('72" round floor-length → 132"; 8\' banquet floor → 90×156', () => {
    assert.match(linenFor(fixture('round_72'), 'FLOOR', 'POLYESTER').label, /^132"/);
    assert.match(linenFor(fixture('banquet_8'), 'FLOOR', 'POLYESTER').label, /^90"×156"/);
  });
  test('cloths never puddle (drop ≤ table height) and fabric scales price', () => {
    for (const id of ['round_48', 'round_60', 'round_66', 'round_72', 'banquet_6', 'banquet_8']) assert.ok(linenFor(fixture(id), 'FLOOR', 'POLYESTER').dropIn <= 30, id);
    assert.ok(linenFor(fixture('round_60'), 'FLOOR', 'SEQUIN').price[1] > linenFor(fixture('round_60'), 'FLOOR', 'POLYESTER').price[1] * 3);
  });
  test('farm tables go bare, highboys get spandex', () => {
    assert.equal(linenFor(fixture('farm_8'), 'FLOOR', 'POLYESTER').kind, 'NONE');
    assert.equal(linenFor(fixture('highboy_30'), 'FLOOR', 'POLYESTER').kind, 'SPANDEX');
  });
});

describe('geometry', () => {
  test('homography maps a perspective quad back to its true rectangle', () => {
    const img = [{ x: 210, y: 400 }, { x: 590, y: 410 }, { x: 700, y: 620 }, { x: 90, y: 600 }];
    const H = homography(img, [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }]);
    const back = img.map(p => applyHomography(H, p));
    [[0, 0], [3, 0], [3, 3], [0, 3]].forEach(([x, y], i) => { assert.ok(Math.abs(back[i].x - x) < 1e-6 && Math.abs(back[i].y - y) < 1e-6); });
    const mid = rectifyFloorPoints(img, 3, 3, [{ x: 400, y: 505 }])[0];
    assert.ok(mid.x > 0 && mid.x < 3 && mid.y > 0 && mid.y < 3);
  });
  test('collinear reference points are rejected with a planner-readable error', () => {
    assert.throws(() => homography([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }], [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]), /collinear/);
  });
  test('SAT separation: touching boxes = 0, rotated overlap < 0, circle/box gap', () => {
    const a = { shape: 'OBB' as const, c: { x: 0, y: 0 }, r: 0, hw: 1, hd: 1, rot: 0 };
    assert.ok(Math.abs(separation(a, { ...a, c: { x: 2, y: 0 } })) < 1e-9);
    assert.ok(separation(a, { ...a, c: { x: 2.2, y: 0 }, rot: 45 }) < 0);
    assert.ok(Math.abs(separation({ shape: 'CIRCLE', c: { x: 3, y: 0 }, r: 1, hw: 1, hd: 1, rot: 0 }, a) - 1) < 1e-9);
  });
  test('squareUp snaps a drifted trace to right angles', () => {
    const sq = squareUp([{ x: 0, y: 0 }, { x: 40, y: 1.5 }, { x: 39, y: 30 }, { x: -1, y: 29 }]);
    assert.ok(Math.abs(polygonArea(sq) - 40.03 * 28.5) / (40 * 28.5) < 0.05);
  });
  test('stitching aligns two rooms door-to-door with opposed normals', () => {
    const A = rectRoom('Ballroom', 60, 40, { id: 'A' }), B = rectRoom('Foyer', 30, 20, { id: 'B' });
    const { a, b } = stitchRooms(A, 'A_svc', B, 'B_main', 0.5);
    const fa = openingFrame(a, a.openings.find(o => o.id === 'A_svc')!), fb = openingFrame(b, b.openings.find(o => o.id === 'B_main')!);
    assert.ok(Math.hypot(fa.c.x - fb.c.x, fa.c.y - fb.c.y) < 0.6);
    assert.ok(fa.inward.x * fb.inward.x + fa.inward.y * fb.inward.y < -0.99);
    assert.equal(a.openings.find(o => o.id === 'A_svc')!.linksTo?.roomId, 'B');
  });
});

describe('knowledge', () => {
  test('exit counts follow NFPA 101 / IBC thresholds', () => {
    assert.deepEqual([49, 50, 500, 501, 1001].map(requiredExits), [1, 2, 2, 3, 4]);
  });
  test('dance floor rounds to 3 ft panels and grows with guests', () => {
    const s = danceFloorSize(200, 'WEDDING');
    assert.equal(s.side % 3, 0);
    assert.ok(s.sqft >= 200 * 0.45 * 4.5);
  });
});

describe('auto-layout', () => {
  test('seats every guest with no overlaps, numbers tables from the focal point', () => {
    const p = ballroom(150);
    const tables = p.items.filter(i => fixture(i.fixtureId).category === 'TABLE' && seatsAt(i) > 2);
    assert.ok(p.items.reduce((n, i) => n + seatsAt(i), 0) >= 150);
    for (let i = 0; i < p.items.length; i++) for (let j = i + 1; j < p.items.length; j++) {
      const a = p.items[i], b = p.items[j];
      if (a.fixtureId === 'uplight' || b.fixtureId === 'uplight') continue;
      assert.ok(separation(footprint(a), footprint(b)) > -0.05, `${a.fixtureId} overlaps ${b.fixtureId}`);
    }
    const t1 = tables.find(t => t.tableNumber === 1)!, last = tables.reduce((m, t) => ((t.tableNumber ?? 0) > (m.tableNumber ?? 0) ? t : m));
    assert.ok(t1.y < last.y, 'table 1 is nearer the focal wall (north) than the last table');
  });
  test('the generated plan passes life-safety and ADA checks', () => {
    const r = checkPlan(ballroom(150));
    assert.equal(r.issues.filter(i => i.severity === 'ERROR').length, 0, JSON.stringify(r.issues.filter(i => i.severity === 'ERROR')));
    assert.equal(r.stats.accessibleTables, r.stats.tables);
  });
  test('reports an honest shortfall when the room is too small', () => {
    const r = autoLayout(newPlan('Tiny', rectRoom('Salon', 30, 24), { guestCount: 150 }));
    assert.ok(r.capacityShortfall > 0);
    assert.ok(r.notes.some(n => /seats \d+ of 150/.test(n)));
  });
  test('every style produces seats', () => {
    for (const style of ['THEATER', 'CEREMONY', 'CLASSROOM', 'BANQUET_LONG', 'COCKTAIL', 'BOARDROOM', 'CONFERENCE_U', 'HOLLOW_SQUARE', 'CABARET'] as const) {
      const p = autoLayout(newPlan('S', rectRoom('Hall', 70, 50), { style, guestCount: style === 'BOARDROOM' ? 16 : 60, features: { danceFloor: false, headTable: 'NONE', cakeTable: false, giftTable: false } })).plan;
      assert.ok(p.items.some(i => seatsAt(i) > 0 || fixture(i.fixtureId).id === 'highboy_30'), style);
    }
  });
  test('locked items survive a re-layout', () => {
    const p = ballroom(120);
    const bar = p.items.find(i => i.fixtureId === 'bar_8')!;
    const locked = { ...p, items: p.items.map(i => (i.id === bar.id ? { ...i, locked: true, x: 10, y: 30 } : i)) };
    const again = autoLayout(locked).plan;
    const kept = again.items.find(i => i.id === bar.id)!;
    assert.equal(kept.x, 10); assert.equal(kept.y, 30);
  });
  test('nearestFree never returns a spot that collides', () => {
    const p = ballroom(60);
    const probe = { id: 'x', fixtureId: 'round_60', roomId: p.primaryRoomId, x: 0, y: 0, rot: 0, seats: 8 };
    const t = p.items.find(i => i.tableNumber === 3)!;
    const spot = nearestFree(p, probe, { x: t.x, y: t.y });
    assert.ok(spot, 'a 60-guest ballroom has room for another table');
    for (const o of p.items) assert.ok(separation(footprint({ ...probe, ...spot! }, keepPad(probe)), footprint(o, keepPad(o))) >= 0.99 || o.fixtureId === 'uplight');
  });
});

describe('checker', () => {
  test('flags a blocked exit, missing exits and over-capacity', () => {
    const p = ballroom(150);
    const room = p.rooms[0];
    const exit = openingFrame(room, room.openings.find(o => o.kind === 'EXIT')!);
    const blocked: FloorPlan = { ...p, items: [...p.items, { id: 'blk', fixtureId: 'bar_8', roomId: room.id, x: exit.c.x + exit.inward.x * 2, y: exit.c.y + exit.inward.y * 2, rot: 0 }] };
    assert.ok(checkPlan(blocked).issues.some(i => /blocks a door/.test(i.title)));
    const oneExit: FloorPlan = { ...p, rooms: [{ ...room, openings: room.openings.filter(o => o.kind !== 'EXIT') }] };
    assert.ok(checkPlan(oneExit).issues.some(i => i.title === 'Not enough exits'));
    const packed: FloorPlan = { ...p, brief: { ...p.brief, guestCount: 400 } };
    assert.ok(checkPlan(packed).issues.some(i => i.title === 'Guest count exceeds occupant load'));
  });
  test('the 36" route search finds a table walled in by others', () => {
    const p = ballroom(60);
    const t = p.items.find(i => i.tableNumber === 1)!;
    const ring = [0, 60, 120, 180, 240, 300].map((deg, k) => ({ id: `w${k}`, fixtureId: 'pipe_drape', roomId: p.primaryRoomId, x: t.x + Math.cos((deg * Math.PI) / 180) * 6, y: t.y + Math.sin((deg * Math.PI) / 180) * 6, rot: deg + 90 }));
    const r = checkPlan({ ...p, items: [...p.items, ...ring] });
    assert.ok(r.stats.accessibleTables < r.stats.tables);
  });
});

describe('materials & budget', () => {
  test('counts come from the layout: linens = tables + spares, napkins ≥ guests + 5%', () => {
    const p = ballroom(150);
    const bom = buildBom(p);
    const rounds = p.items.filter(i => i.fixtureId === 'round_60').length;
    const roundLinen = bom.lines.find(l => l.key.startsWith('linen_') && /120" round/.test(l.name) && !/48"/.test(l.name))!;
    assert.equal(roundLinen.qty, rounds + 1);
    assert.ok(bom.lines.find(l => l.key === 'napkins')!.qty >= Math.ceil(150 * 1.05));
    const chairs = bom.lines.find(l => l.key === 'chair_chair_chiavari')!;
    assert.ok(chairs.qty >= 150 && chairs.qty <= 160);
  });
  test('region and tier move the total the right way; swaps really save', () => {
    const p = ballroom(150);
    const atl = buildBom(p, { regionKey: 'ATLANTA' }).total, nyc = buildBom(p, { regionKey: 'NYC' }).total;
    assert.ok(nyc > atl);
    assert.ok(buildBom(p, { tier: 'ECONOMY' }).total < buildBom(p, { tier: 'PREMIUM' }).total);
    const swaps = budgetSwaps(p);
    assert.ok(swaps.length > 0 && swaps.every(s => s.saves > 0));
    assert.ok(buildBom(swaps[0].apply(p)).total < buildBom(p).total);
  });
  test('CSV is labelled as an estimate', () => { assert.match(bomCsv(ballroom(80)), /Planning estimate.*not a quote/); });
});

describe('agent', () => {
  test('rule parser handles the common planner commands', () => {
    const p = ballroom(150);
    const r = parseCommand('make it 180 guests with 72 inch rounds and gold chiavari chairs', p)!;
    const { plan } = applyOps(p, r.ops);
    assert.equal(plan.brief.guestCount, 180);
    assert.equal(plan.brief.tableFixtureId, 'round_72');
    assert.equal(plan.brief.chairFixtureId, 'chair_chiavari');
    assert.equal(plan.brief.style, p.brief.style, '"rounds" must not switch the layout style');
    assert.ok(plan.items.reduce((n, i) => n + seatsAt(i), 0) >= 180);
  });
  test('colour-only edits do not rebuild the layout', () => {
    const r = parseCommand('blush lamour linens floor length', ballroom(100))!;
    assert.ok(!r.ops.some(o => o.op === 'relayout'));
  });
  test('moves land on a clear spot', () => {
    const p = ballroom(150);
    const r = parseCommand('move the cake table to the back left', p)!;
    const { plan } = applyOps(p, r.ops);
    const cake = plan.items.find(i => i.fixtureId === 'cake_table')!;
    assert.ok(cake.locked);
    for (const o of plan.items) if (o.id !== cake.id && o.fixtureId !== 'uplight') assert.ok(separation(footprint(cake), footprint(o)) > 0);
  });
  test('model output is sanitised: unknown fixtures, wild numbers and bad colours dropped', () => {
    const ops = sanitizeOps([{ op: 'add', fixtureId: 'rocket', count: 5 }, { op: 'set_brief', patch: { guestCount: 1e9, linenColor: 'red;drop table', features: { bars: 99 } } }, { op: 'nuke' }]);
    assert.equal(ops.length, 1);
    const sb = ops[0] as any;
    assert.equal(sb.patch.guestCount, 5000); assert.equal(sb.patch.linenColor, undefined); assert.equal(sb.patch.features.bars, 20);
  });
  test('tolerant JSON parsing for local models', () => {
    const r = parseAgentJson('Sure! ```json\n{"reply":"Added a bar","ops":[{"op":"set_brief","patch":{"features":{"bars":2}}},{"op":"relayout"}]}\n```');
    assert.equal(r.ops.length, 2);
  });
  test('fixture matcher reads planner shorthand', () => {
    assert.equal(matchFixture('66" rounds')!.id, 'round_66');
    assert.equal(matchFixture('cross-back chairs')!.id, 'chair_crossback');
    assert.equal(matchFixture('highboys')!.id, 'highboy_30');
  });
});

describe('seating', () => {
  const CSV = `First,Last,Party,Group,Meal,VIP,Access,Avoid\nAva,Harper,H,Family,Beef,yes,,\nNoah,Harper,H,Family,Fish,yes,,\nGran,Harper,G,Family,Veg,yes,yes,\nEthan,Brooks,B,College,Beef,,,Jake Moore\nZoe,Brooks,B,College,Veg,,,\nJake,Moore,M,College,Beef,,,Ethan Brooks\n"Chen, Lily",,C,Work,Fish,,,`;
  test('CSV parsing handles quotes, avoid-by-name and flags', () => {
    const g = parseGuestCsv(CSV);
    assert.equal(g.length, 7);
    assert.equal(g[6].name, 'Chen, Lily');
    assert.ok(g[2].accessible && g[0].vip);
    assert.equal(g.find(x => x.name === 'Ethan Brooks')!.keepApartFrom![0], g.find(x => x.name === 'Jake Moore')!.id);
  });
  test('parties stay together, keep-apart pairs separate, VIPs up front', () => {
    const p = ballroom(60), g = parseGuestCsv(CSV), r = solveSeating(p, g);
    assert.equal(r.unseated.length, 0);
    const at = (n: string) => r.assign[g.find(x => x.name === n)!.id];
    assert.equal(at('Ava Harper'), at('Noah Harper'));
    assert.notEqual(at('Ethan Brooks'), at('Jake Moore'));
    const num = (id: string) => p.items.find(i => i.id === id)!.tableNumber!;
    assert.ok(num(at('Ava Harper')) <= 2);
    assert.equal(escortCards(p, g, r)[0].name, 'Ethan Brooks');
  });
});

describe('review', () => {
  test('diff explains changes in planner terms', () => {
    const a = ballroom(120), b = applyOps(a, parseCommand('add a photo booth', a)!.ops).plan;
    const d = diffPlans(a, b);
    assert.ok(d.lines.some(l => /photoBooth/.test(l)));
    assert.ok(d.added.some(x => x.fixture === 'photo_booth'));
    assert.ok(d.costDelta > 0);
  });
  test('approval status: latest decision per reviewer on the latest version wins', () => {
    const plan = ballroom(60);
    const e: ReviewEntry[] = [
      { kind: 'VERSION', id: 'v1', number: 1, note: '', authorUid: 'p', authorName: 'P', createdAt: 1, plan },
      { kind: 'DECISION', id: 'd1', versionId: 'v1', authorUid: 'c', authorName: 'Client', role: 'CLIENT', decision: 'CHANGES_REQUESTED', createdAt: 2 },
      { kind: 'DECISION', id: 'd2', versionId: 'v1', authorUid: 'c', authorName: 'Client', role: 'CLIENT', decision: 'APPROVED', createdAt: 3 },
    ];
    assert.equal(reviewState(e).status, 'APPROVED');
    assert.equal(reviewState([...e, { kind: 'VERSION', id: 'v2', number: 2, note: '', authorUid: 'p', authorName: 'P', createdAt: 4, plan }]).status, 'IN_REVIEW');
  });
});

describe('capture', () => {
  test('top-down trace scales from one known length', () => {
    const r = roomFromTrace({ mode: 'TOP_DOWN', scaleRef: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, ft: 80 }, corners: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }], doors: [{ a: { x: 180, y: 300 }, b: { x: 210, y: 300 }, kind: 'DOUBLE_DOOR', mainEntry: true }] });
    assert.ok(Math.abs(polygonArea(r.polygon) - 80 * 60) < 1);
    assert.equal(r.openings[0].wall, 2); assert.ok(Math.abs(r.openings[0].width - 6) < 0.01);
  });
  test('one tape measurement rescales everything', () => {
    const r = rescaleRoom(rectRoom('X', 50, 40), 0, 75);
    assert.ok(Math.abs(polygonArea(r.polygon) - 75 * 60) < 1e-6);
  });
  test('vision output is clamped and given a main entrance', () => {
    const v = sanitizeVision({ rooms: [{ name: 'Hall', widthFt: 9999, depthFt: 'abc', openings: [{ kind: 'WINDOW', wall: 'N' }], ceilingFt: 2, confidence: 7 }] });
    assert.equal(v.rooms[0].polygon[1].x, 400); assert.equal(v.rooms[0].ceilingFt, 7);
    assert.ok(v.rooms[0].openings.some(o => o.mainEntry)); assert.equal(v.rooms[0].source!.confidence, 1);
  });
  test('keyframes: one sharpest frame per segment; blur scores lower', () => {
    assert.deepEqual(pickKeyframes([{ t: 0, score: 1 }, { t: 1, score: 9 }, { t: 2, score: 2 }, { t: 3, score: 8 }], 2), [1, 3]);
    const w = 16, h = 16, sharp = new Uint8ClampedArray(w * h * 4), flat = new Uint8ClampedArray(w * h * 4).fill(128);
    for (let i = 0; i < w * h; i++) sharp.fill((i + Math.floor(i / w)) % 2 ? 255 : 0, i * 4, i * 4 + 3);
    assert.ok(sharpness(sharp, w, h) > sharpness(flat, w, h));
  });
});

describe('exports & decor', () => {
  test('crew SVG and Tela document carry the real plan', () => {
    const p = ballroom(100);
    const svg = planToSvg(p);
    assert.match(svg, /^<svg/); assert.match(svg, />1<\/text>/); assert.match(svg, /ENTRANCE/);
    const doc = planToTelaDoc(p, 'u');
    assert.equal(doc.frames.length, 3);
    assert.ok(JSON.stringify(doc).length < 600_000, 'fits an inline chat Tela snapshot');
  });
  test('chairs drawn = seats set', () => {
    const p = ballroom(100);
    for (const t of p.items.filter(i => i.tableNumber)) assert.equal(chairPositions(t).length, seatsAt(t));
  });
  test('decor prompt states real counts and keeps layout', () => {
    const p = ballroom(150);
    assert.match(planFacts(p), /\d+ 60" Round tables seating 14\d/);
    assert.match(planFacts(p), /chiavari chairs/);
    assert.match(decorPrompt(p, 'garden', { withReference: true }), /keep the room geometry/);
  });
  test('defaults are sane', () => { assert.equal(defaultBrief().linenDrop, 'FLOOR'); });
});
