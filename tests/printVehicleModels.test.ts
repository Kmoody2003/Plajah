import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VEHICLE_MODELS, SOURCES, buildModelWrap, searchVehicleModels, yearFits, scaleSurface, templateFromSurfaces, trustBadge,
} from '../services/print/vehicleModels';
import { scaleFromReference, silhouetteMask, traceOutline, photoSurface, mirrorSurface, mirrorPath } from '../services/print/vehiclePhoto';
import { memoryShopLibrary, shopTemplateDoc } from '../services/print/shopLibrary';
import { tilePanels, wrapPreflight, wrapTemplateSvg, printableWidthIn } from '../services/print/wrap';

const near = (a: number, b: number, eps = 1e-3, msg?: string) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≉ ${b}`);
const PATH = /^[MLCZ0-9 .\-]+$/;
const byId = (id: string) => { const t = VEHICLE_MODELS.find(m => m.id === id); assert.ok(t, `missing ${id}`); return t!; };

test('seeded families and configurations are all there', () => {
  const fams = new Set(VEHICLE_MODELS.map(t => `${t.make} ${t.model}`));
  for (const f of ['Ford Transit', 'Ram ProMaster', 'Mercedes-Benz Sprinter', 'Chevrolet Express Cargo', 'Ford F-150 SuperCrew']) assert.ok(fams.has(f), f);
  assert.equal(new Set(VEHICLE_MODELS.map(t => t.id)).size, VEHICLE_MODELS.length, 'ids are unique');
});

test('Ford Transit numbers match Ford\'s 2025 spec sheet and are verified', () => {
  const t = byId('ford-transit-148-wb-extended-high-roof');
  assert.equal(t.dims.lengthIn.in, 263.9); assert.equal(t.dims.heightIn.in, 110.4); assert.equal(t.dims.wheelbaseIn.in, 147.6);
  assert.equal(t.dims.widthIn.in, 81.3); assert.equal(t.dims.frontOverhangIn.in, 40.3); assert.equal(t.dims.rearOverhangIn.in, 76.0);
  assert.equal(t.verified, true); assert.equal(t.trust, 'verified'); assert.equal(t.sources[0].kind, 'oem');
  assert.match(t.sources[0].url, /fromtheroad\.ford\.com/);
  assert.equal(byId('ford-transit-130-wb-regular-length-low-roof').dims.lengthIn.in, 219.9);
});

test('verified means OEM source and overhangs + wheelbase = length; others stay estimated with marked estimates', () => {
  for (const t of VEHICLE_MODELS) {
    const d = t.dims;
    assert.ok(t.sources.length && t.sources.every(s => /^https:\/\//.test(s.url)), `${t.id} cites a source URL`);
    if (t.verified) {
      assert.equal(t.sources[0].kind, 'oem', t.id);
      assert.ok(!d.frontOverhangIn.est && !d.rearOverhangIn.est, t.id);
      near(d.frontOverhangIn.in + d.wheelbaseIn.in + d.rearOverhangIn.in, d.lengthIn.in, 0.15, `${t.id} sums`);
    } else {
      assert.equal(t.trust, 'estimated', t.id);
      assert.notEqual(t.sources[0].kind, 'oem', t.id);
    }
    // An estimated front overhang must still add up with the published length.
    near(d.frontOverhangIn.in + d.wheelbaseIn.in + d.rearOverhangIn.in, d.lengthIn.in, 0.15, `${t.id} overhang split`);
    assert.ok(t.outlineEstimated, `${t.id}: seeded outlines are derived, never claimed as measured`);
    assert.ok(t.notes.some(n => /estimated/.test(n)), t.id);
  }
  assert.ok(byId('mercedes-benz-sprinter-144-wb-standard-roof').dims.widthIn.est, 'Sprinter width is estimated (source gives mirrors only)');
  assert.ok(VEHICLE_MODELS.filter(t => t.make === 'Ford').every(t => t.verified));
  assert.ok(VEHICLE_MODELS.filter(t => t.make !== 'Ford').every(t => !t.verified));
  assert.equal(Object.values(SOURCES).filter(s => s.kind === 'oem').length, 2);
});

test('side outlines are closed M/L/C/Z paths inside the trim box, with wheel arches on the wheelbase', () => {
  for (const t of VEHICLE_MODELS) {
    for (const s of t.surfaces.filter(x => x.id === 'driver-side' || x.id === 'passenger-side')) {
      assert.ok(s.outline, `${t.id} ${s.id} outline`);
      assert.match(s.outline!, PATH); assert.match(s.outline!, /^M .* Z$/);
      const nums = s.outline!.match(/-?\d+(\.\d+)?/g)!.map(Number);
      nums.forEach((v, i) => assert.ok(v >= -0.01 && v <= (i % 2 ? s.h : s.w) + 0.01, `${t.id} ${s.id} coord ${v}`));
      assert.equal(s.w, t.dims.lengthIn.in);
      const wells = s.zones.filter(z => z.kind === 'wheel-well');
      assert.equal(wells.length, 2);
      const centres = wells.map(z => z.rect.x + z.rect.w / 2).sort((a, b) => a - b);
      near(centres[1] - centres[0], t.dims.wheelbaseIn.in, 1e-3, `${t.id} ${s.id} wheelbase`);
    }
    const ds = t.surfaces.find(x => x.id === 'driver-side')!, ps = t.surfaces.find(x => x.id === 'passenger-side')!;
    const front = ds.zones.filter(z => z.kind === 'wheel-well').map(z => z.rect.x + z.rect.w / 2).sort((a, b) => a - b)[0];
    near(front, t.dims.frontOverhangIn.in, 1e-3, `${t.id} front wheel on the overhang (driver side, front at left)`);
    const pFront = ps.zones.filter(z => z.kind === 'wheel-well').map(z => z.rect.x + z.rect.w / 2).sort((a, b) => b - a)[0];
    near(ps.w - pFront, t.dims.frontOverhangIn.in, 1e-3, `${t.id} passenger side is mirrored`);
  }
});

test('a model job tiles, preflights and renders with the outline and the measure-before-print note', () => {
  const t = byId('ford-transit-148-wb-extended-high-roof');
  const job = buildModelWrap(t, { bleedIn: 3 });
  assert.equal(job.model?.trust, 'verified'); assert.equal(job.model?.verified, true);
  assert.match(job.notes[0], /Measure before print/);
  assert.ok(job.notes.some(n => n.includes('fromtheroad.ford.com')));
  for (const s of job.surfaces) {
    const tile = tilePanels(s, job.material, job.bleedIn);
    assert.ok(tile.panels.every(p => p.printW <= printableWidthIn(job.material) + 1e-6));
  }
  assert.ok(wrapPreflight(job).some(f => f.code === 'wrap-area'));
  const svg = wrapTemplateSvg(job);
  assert.match(svg, /data-role="body-outline"/);
  // Jobs are copies: mutating one never edits the seed.
  job.surfaces[0].zones[0].rect.x = -999;
  assert.notEqual(t.surfaces[0].zones[0].rect.x, -999);
});

test('search by make/model/config words and by year', () => {
  const r = searchVehicleModels('transit 148 high');
  assert.deepEqual(r.map(t => t.id).sort(), ['ford-transit-148-wb-extended-high-roof', 'ford-transit-148-wb-long-high-roof']);
  assert.ok(searchVehicleModels('sprinter 170').every(t => t.model === 'Sprinter' && t.config.label.includes('170')));
  assert.ok(searchVehicleModels('promaster 2025').length === 4);
  assert.ok(searchVehicleModels('promaster 2019').length === 4, 'same generation still matches');
  assert.equal(searchVehicleModels('promaster 2010').length, 0);
  assert.equal(yearFits(byId('ram-promaster-136-wb-low-roof'), 2019), 'generation');
  assert.equal(yearFits(byId('ram-promaster-136-wb-low-roof'), 2025), 'exact');
  const job = buildModelWrap(byId('ram-promaster-136-wb-low-roof'), { year: 2019 });
  assert.ok(job.notes.some(n => /2019 shares the body generation/.test(n)));
  assert.equal(trustBadge(byId('ram-promaster-136-wb-low-roof')), 'Estimated');
  assert.equal(trustBadge(byId('ford-transit-148-wb-long-low-roof')), 'Verified dims · estimated outline');
});

test('measured panel sizes stretch outline and zones', () => {
  const s = byId('ford-transit-130-wb-regular-length-low-roof').surfaces[0];
  const m = scaleSurface(s, s.w * 1.1, s.h);
  near(m.w, s.w * 1.1); assert.match(m.outline!, PATH);
  near(m.zones[0].rect.x, s.zones[0].rect.x * 1.1, 1e-3);
  assert.equal(scaleSurface(s, s.w, s.h), s);
});

// A synthetic "photo": grey wall, a white box body (x 100–500, y 50–200) and two dark tyres of radius 30.
function fakePhoto(w = 640, h = 280) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let c = [140, 150, 160];
    if (x >= 100 && x < 500 && y >= 50 && y < 200) c = [245, 245, 240];
    if (x >= 140 && x < 200 && y >= 70 && y < 110) c = [140, 150, 160]; // a window that matches the wall (a hole)
    for (const cx of [170, 430]) if ((x - cx) ** 2 + (y - 200) ** 2 <= 30 ** 2) c = [20, 20, 20];
    if (x === 600 && y === 20) c = [0, 0, 0]; // a speck
    data.set([...c, 255], i);
  }
  return { width: w, height: h, data };
}

test('photo silhouette: largest blob, holes filled, specks dropped, ground line respected', () => {
  const img = fakePhoto();
  const m = silhouetteMask(img);
  assert.equal(m[20 * img.width + 600], 0, 'speck dropped');
  assert.equal(m[90 * img.width + 170], 1, 'window hole filled');
  assert.equal(m[225 * img.width + 170], 1, 'tyre included');
  const cut = silhouetteMask(img, { groundY: 210 });
  assert.equal(cut[225 * img.width + 170], 0, 'below the ground line removed');
  const pts = traceOutline(m, img.width, img.height);
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  near(Math.min(...xs), 100.5, 0.01); near(Math.max(...xs), 499.5, 0.01);
  near(Math.min(...ys), 50.5, 0.01); near(Math.max(...ys), 230.5, 0.01);
});

test('photo surface is scaled by the reference and mirrors correctly', () => {
  const img = fakePhoto();
  const pts = traceOutline(silhouetteMask(img, { groundY: 200 }), img.width, img.height);
  // Reference: 400 px of body = 200 in → 0.5 in/px.
  const k = scaleFromReference({ x: 100, y: 0 }, { x: 500, y: 0 }, 200);
  near(k, 0.5);
  const s = photoSurface({ outlinePx: pts, inPerPx: k, side: 'driver-side', frontAt: 'left', wheels: [{ cx: 170, cy: 200, r: 30 }, { cx: 430, cy: 200, r: 30 }] });
  near(s.w, 199.5, 0.6); near(s.h, 74.5, 0.6);
  assert.match(s.outline!, PATH);
  const wells = s.zones.map(z => z.rect.x + z.rect.w / 2);
  near(wells[1] - wells[0], 130, 0.6, 'wheel spacing 260 px = 130 in');
  const flipped = photoSurface({ outlinePx: pts, inPerPx: k, side: 'driver-side', frontAt: 'right', wheels: [{ cx: 170, cy: 200, r: 30 }] });
  near(flipped.zones[0].rect.x + flipped.zones[0].rect.w / 2, s.w - (s.zones[0].rect.x + s.zones[0].rect.w / 2), 0.6);
  const p = mirrorSurface(s);
  assert.equal(p.id, 'passenger-side');
  assert.equal(mirrorPath('M 0 1 L 10 2 C 1 1 2 2 3 3 Z', 10), 'M 10 1 L 0 2 C 9 1 8 2 7 3 Z');
  assert.throws(() => scaleFromReference({ x: 0, y: 0 }, { x: 1, y: 0 }, 10));
  const tpl = templateFromSurfaces({ make: 'Photo', model: 'x', years: [2026, 2026], configLabel: 'side', surfaces: [s, p], trust: 'photo-traced' });
  const job = buildModelWrap(tpl);
  assert.equal(job.model?.trust, 'photo-traced'); assert.equal(job.model?.verified, false);
  assert.match(job.notes[0], /Measure before print/);
});

test('shop library: validated docs, owner stamped, flagged shop-measured', async () => {
  const s = byId('ford-transit-130-wb-regular-length-low-roof').surfaces;
  const d = shopTemplateDoc({ make: ' Ford ', model: 'Transit Connect', years: [2019, 2023], configLabel: 'LWB', surfaces: s }, 'u1', 5);
  assert.equal(d.ownerUid, 'u1'); assert.equal(d.trust, 'shop-measured'); assert.equal(d.make, 'Ford'); assert.equal(d.makeKey, 'ford');
  assert.ok(!('lengthIn' in d), 'no undefined fields for Firestore');
  assert.throws(() => shopTemplateDoc({ make: '', model: 'x', years: [2020, 2020], configLabel: '', surfaces: s }, 'u1'));
  assert.throws(() => shopTemplateDoc({ make: 'a', model: 'x', years: [2022, 2020], configLabel: '', surfaces: s }, 'u1'));
  const lib = memoryShopLibrary('u1');
  const t = await lib.save({ make: 'Ford', model: 'Transit Connect', years: [2019, 2023], configLabel: 'LWB', surfaces: s, shopName: 'Wraps R Us' });
  assert.equal(t.trust, 'shop-measured'); assert.equal(t.outlineEstimated, false); assert.equal(trustBadge(t), 'Shop-measured');
  assert.equal((await lib.list('ford')).length, 1); assert.equal((await lib.list('ram')).length, 0);
  assert.equal(searchVehicleModels('connect 2021', [t]).length, 1);
  await assert.rejects(() => memoryShopLibrary(null).save({ make: 'a', model: 'b', years: [2020, 2020], configLabel: '', surfaces: s }));
});
