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

// ── Consistency, CAD interchange and generation lanes ─────────────────────────────────────────────────────────
import { parseLength, formatLength } from '../services/floorPlan/units';
import { normalizePlan, planFingerprintOf, reconcile, selfIntersects } from '../services/floorPlan/integrity';
import { planToDxf, dxfToRoom } from '../services/floorPlan/cad';

describe('units', () => {
  test('parses what planners type', () => {
    const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
    near(parseLength(`12' 6"`), 12.5); near(parseLength(`12'6`), 12.5); near(parseLength('12 ft 6 in'), 12.5); near(parseLength('150"'), 12.5);
    near(parseLength('12-6'), 12.5); near(parseLength('3.81 m'), 3.81 / 0.3048); near(parseLength('381cm'), 3.81 / 0.3048); near(parseLength('12.5'), 12.5);
    near(parseLength('4', 'METRIC'), 4 / 0.3048); assert.ok(Number.isNaN(parseLength('tall')));
  });
  test('formats to the half inch / centimetre', () => {
    assert.equal(formatLength(12.5), `12' 6"`); assert.equal(formatLength(6.29), `6' 3½"`); assert.equal(formatLength(80), `80'`);
    assert.equal(formatLength(12.5, 'METRIC'), '3.81 m');
  });
});

describe('integrity: one source of truth', () => {
  test('every artifact reconciles with the plan, for every layout style', () => {
    for (const style of ['RECEPTION', 'BANQUET', 'BANQUET_LONG', 'CABARET', 'THEATER', 'CEREMONY', 'CLASSROOM', 'CONFERENCE_U', 'BOARDROOM', 'HOLLOW_SQUARE', 'COCKTAIL'] as const) {
      const p = autoLayout(newPlan('S', rectRoom('Hall', 80, 60), { style, guestCount: style === 'BOARDROOM' ? 16 : 120 })).plan;
      assert.deepEqual(reconcile(p), [], style);
    }
  });
  test('reconcile catches a drifted artifact', () => {
    const p = autoLayout(newPlan('K', rectRoom('Hall', 80, 60), { style: 'BANQUET_LONG', guestCount: 80, tableFixtureId: 'king_8' })).plan;
    const t = p.items.find(i => i.fixtureId === 'king_8' && i.tableNumber)!;
    const drifted = { ...p, items: p.items.map(i => (i.id === t.id ? { ...i, seats: 14 } : i)) };
    // 14 at an 8' king can't be drawn (4 a side + ends): the crew sheet would disagree with the chair order.
    assert.ok(reconcile(drifted).some(m => m.artifact === 'Crew sheet / 3D'));
    assert.equal(normalizePlan(drifted).plan.items.find(i => i.id === t.id)!.seats, fixture(t.fixtureId).maxSeats);
  });
  test('normalizePlan repairs bad input from models/files and is idempotent', () => {
    const p = ballroom(60);
    const bad = { ...p, primaryRoomId: 'nope', items: [...p.items, { ...p.items[0] }, { id: 'z', fixtureId: 'teleporter', roomId: 'x', x: 1, y: 1, rot: 0 }, { id: 'n', fixtureId: 'round_60', roomId: 'ghost', x: NaN, y: 3, rot: 0 }] } as FloorPlan;
    bad.rooms = [{ ...p.rooms[0], openings: [...p.rooms[0].openings, { id: 'o', kind: 'DOOR', wall: 9, offset: 3, width: 3 }, { id: 'o2', kind: 'EXIT', wall: 0, offset: 500, width: 3 }] }];
    const n = normalizePlan(bad);
    assert.equal(n.plan.primaryRoomId, p.rooms[0].id);
    assert.equal(new Set(n.plan.items.map(i => i.id)).size, n.plan.items.length);
    assert.ok(!n.plan.items.some(i => i.fixtureId === 'teleporter' || Number.isNaN(i.x)));
    assert.ok(n.plan.rooms[0].openings.every(o => o.wall < 4 && o.offset <= 80));
    assert.ok(n.repairs.length >= 4);
    const again = normalizePlan(n.plan);
    assert.deepEqual(again.repairs, []); assert.equal(planFingerprintOf(again.plan), planFingerprintOf(n.plan));
  });
  test('a self-crossing room outline is reported, not silently accepted', () => {
    assert.ok(selfIntersects([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }]));
    const p = ballroom(40);
    const r = normalizePlan({ ...p, rooms: [{ ...p.rooms[0], polygon: [{ x: 0, y: 0 }, { x: 60, y: 40 }, { x: 60, y: 0 }, { x: 0, y: 30 }] }] });
    assert.ok(r.errors.some(e => /crosses itself/.test(e)));
  });
  test('fingerprint ignores timestamps and files, changes with what gets set up', () => {
    const p = ballroom(80), f = planFingerprintOf(p);
    assert.equal(planFingerprintOf({ ...p, updatedAt: 1, attachments: [], reviewRoomId: 'r' }), f);
    assert.notEqual(planFingerprintOf({ ...p, items: p.items.map((i, k) => (k === 0 ? { ...i, x: i.x + 0.5 } : i)) }), f);
    assert.notEqual(planFingerprintOf({ ...p, brief: { ...p.brief, linenColor: '#000000' } }), f);
  });
});

describe('CAD interchange (DXF)', () => {
  test('plan → DXF → room round-trips geometry, doors, exits and columns exactly', () => {
    const room = rectRoom('Ballroom', 80, 60); room.features.push({ id: 'c', kind: 'COLUMN', x: 20, y: 20, w: 2, d: 2 });
    const p = autoLayout(newPlan('R', room, { guestCount: 120 })).plan;
    const dxf = planToDxf(p);
    assert.match(dxf, /\$INSUNITS\n70\n2/); assert.match(dxf, /A-WALL/); assert.match(dxf, /I-FURN-TABL/);
    const r = dxfToRoom(dxf).room;
    assert.equal(polygonArea(r.polygon), 4800);
    const key = (o: { kind: string; wall: number; offset: number; width: number }) => `${o.kind}:${o.wall}:${o.offset}:${o.width}`;
    assert.deepEqual(r.openings.map(key).sort(), p.rooms[0].openings.map(key).sort());
    assert.equal(r.features.length, 1, 'tables on furniture layers are not mistaken for columns');
  });
  test('reads millimetre drawings and chained LINE walls', () => {
    const L = (x1: number, y1: number, x2: number, y2: number) => `0\nLINE\n8\nWALLS\n10\n${x1}\n20\n${y1}\n11\n${x2}\n21\n${y2}\n`;
    const dxf = `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${L(0, 0, 12192, 0)}${L(12192, 0, 12192, 9144)}${L(0, 9144, 12192, 9144)}${L(0, 9144, 0, 0)}0\nENDSEC\n0\nEOF\n`;
    const r = dxfToRoom(dxf);
    assert.ok(Math.abs(polygonArea(r.room.polygon) - 40 * 30) < 0.5, String(polygonArea(r.room.polygon)));
    assert.match(r.unitsNote, /millimetres/);
  });
  test('a file with no closed outline gives a planner-readable error', () => {
    assert.throws(() => dxfToRoom('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n'), /No closed room outline/);
  });
});

describe('cloud renders route through GenCloud', () => {
  test('layout-keeping edit engine with a reference, text-to-image without; both exist in the GenCloud catalog', async () => {
    const { decorEngineFor } = await import('../services/floorPlan/client');
    const { ENGINES } = await import('../services/genCloud/catalog');
    assert.equal(decorEngineFor(true), 'edit-image'); assert.equal(decorEngineFor(false), 'pro-image');
    for (const id of [decorEngineFor(true), decorEngineFor(false)]) assert.ok(ENGINES.some((e: any) => e.id === id && e.kind === 'image'), id);
  });
});

// ── Live feed (evite + ticketing) and vendor quote requests ───────────────────────────────────────────────────
import { computeLiveMetrics, guestsFromFeed, needsResync, type EviteSnapshot, type TicketSnapshot } from '../services/floorPlan/liveFeed';
import { artistBookVendors, buildQuoteRequest, categoriesNeeded, categoryForLine, mailtoFor, quoteRequestCsv, quoteRequestText } from '../services/floorPlan/vendors';

const EVITE: EviteSnapshot = {
  id: 'ev1', title: 'Harper & Lee', startsAt: Date.UTC(2027, 5, 12, 22), venueName: 'The Grand', address: '1 Main St, Atlanta, GA', capacity: null,
  questions: [{ id: 'q1', label: 'Meal choice' }, { id: 'q2', label: 'Dietary restrictions' }],
  rsvps: [
    { id: 'r1', name: 'Ava Harper', status: 'yes', adults: 2, kids: 1, answers: { q1: 'Beef', q2: 'Gluten-free' } },
    { id: 'r2', name: 'Liam Lee', status: 'yes', adults: 1, kids: 0, answers: { q1: 'Fish', q2: 'None' }, note: 'uses a wheelchair' },
    { id: 'r3', name: 'Zoe Brooks', status: 'maybe', adults: 2, kids: 0 },
    { id: 'r4', name: 'Jake Moore', status: 'no', adults: 1, kids: 0 },
  ],
};
const TICKETS: TicketSnapshot = {
  id: 't1', title: 'Gala', totalSold: 3, capacity: 200,
  tiers: [{ id: 'vip', name: 'VIP Table', quantity: 20, sold: 2, priceCents: 25000 }, { id: 'ga', name: 'General', quantity: 180, sold: 1, priceCents: 9000 }],
  attendees: [{ id: 'a1', name: 'Omar Diaz', tierName: 'VIP Table', quantity: 2, status: 'USED', checkedInAt: 1 }, { id: 'a2', name: 'Lily Chen', tierName: 'General', quantity: 1, status: 'VALID' }],
};

describe('live feed', () => {
  test('applies planner rules: yes counts kids, maybes at 50%, no-shows, buffer', () => {
    const m = computeLiveMetrics(ballroom(60), EVITE, TICKETS);
    assert.equal(m.confirmed, 4 + 3);
    assert.equal(m.maybes, 2); assert.equal(m.declined, 1); assert.equal(m.kids, 1);
    assert.equal(m.expected, Math.round(4 * 0.88 + 2 * 0.5 * 0.88 + 3 * 0.95));
    assert.ok(m.seatTarget >= m.expected + 2 && m.seatTarget >= m.ticketsSold);
    assert.equal(m.checkedIn, 2);
    assert.deepEqual(m.meals, { Beef: 2, Fish: 1 });
    assert.deepEqual(m.dietary, { 'Gluten-free': 1 });
    assert.equal(m.byTier[0].sold, 2);
  });
  test('only resyncs on a real drift', () => {
    const p = ballroom(60);
    assert.equal(needsResync(computeLiveMetrics(p, EVITE, null), p), true);
    const near = { ...p, brief: { ...p.brief, guestCount: computeLiveMetrics(p, EVITE, null).seatTarget + 1 } };
    assert.equal(needsResync(computeLiveMetrics(near, EVITE, null), near), false);
  });
  test('guests for seating keep parties, flag VIP tiers, kids and access needs', () => {
    const g = guestsFromFeed(EVITE, TICKETS);
    assert.equal(g.filter(x => x.party === 'e_r1').length, 3);
    assert.ok(g.find(x => x.party === 'e_r1' && x.child));
    assert.ok(g.find(x => x.name === 'Liam Lee')!.accessible);
    assert.ok(g.filter(x => x.party === 't_a1').every(x => x.vip));
    assert.equal(g.length, 4 + 3);
    const r = solveSeating(ballroom(60), g);
    assert.equal(r.unseated.length, 0);
  });
});

describe('vendor quote requests', () => {
  const plan = ballroom(150);
  const facts = { title: 'Harper & Lee', startsAt: EVITE.startsAt, venueName: 'The Grand', address: '1 Main St, Atlanta, GA', plannerName: 'Plan Co' };
  test('every priced line belongs to a vendor category (fees aside)', () => {
    const bom = buildBom(plan);
    for (const l of bom.lines) if (l.category !== 'FEES') assert.ok(categoryForLine(l), l.name);
    const cats = categoriesNeeded(plan).map(c => c.category);
    for (const c of ['RENTALS', 'LINEN', 'FLORAL', 'CATERING'] as const) assert.ok(cats.includes(c), c);
  });
  test('linen RFQ carries exact sizes, counts, colour and the plan fingerprint', () => {
    const q = buildQuoteRequest(plan, 'LINEN', facts);
    const rounds = plan.items.filter(i => i.fixtureId === 'round_60').length;
    assert.ok(q.lines.some(l => /120" round/.test(l.item) && l.qty === rounds + 1));
    assert.ok(q.lines.some(l => /napkin/i.test(l.item)));
    const text = quoteRequestText(q, 'BBJ Linen');
    assert.match(text, /Guests: 150/); assert.match(text, /The Grand, 1 Main St/); assert.match(text, new RegExp(`#${planFingerprintOf(plan)}`));
    assert.match(quoteRequestCsv(q), /^Qty,Unit,Item/);
    assert.match(mailtoFor(q, { name: 'BBJ', email: 'quotes@example.com' })!, /^mailto:quotes%40example\.com\?subject=Quote%20request/);
    assert.equal(mailtoFor(q, { name: 'No email' }), null);
  });
  test('reply-by lands before the event; load-in earlier for staging', () => {
    const now = Date.UTC(2027, 0, 1);
    const q = buildQuoteRequest(plan, 'STAGING_AV', facts, buildBom(plan), now);
    assert.ok(new Date(q.facts.replyBy).getTime() < facts.startsAt!);
  });
  test('the music-artist vendor book feeds the planner (incl. new event categories)', () => {
    const v = artistBookVendors(JSON.stringify([{ id: '1', name: 'Soundworks', category: 'SOUND', email: 'a@b.co', rating: 5 }, { id: '2', name: 'Linen Lux', category: 'LINEN' }, { name: '' }]));
    assert.deepEqual(v.map(x => x.category), ['STAGING_AV', 'LINEN']);
    assert.equal(v[0].source, 'ARTIST_BOOK');
    assert.deepEqual(artistBookVendors('not json'), []);
  });
});
