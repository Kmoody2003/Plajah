// Parts lab: the code-built part service end to end in one page. Pick a family, move its sliders (or describe the
// part in words), watch the checks, look at LODs / collision / sockets, hold it on a stand-in character, and
// download the GLB + manifest. Rendering is three/webgpu with the TSL looks (WebGL2 fallback on its own).
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import '../../styles/plajah-ds.css';
import './lab.css';
import { FAMILIES, getFamily } from '../../playkit/parts/registry';
import { buildPart, normalizeParams, type BuiltPart } from '../../playkit/parts/build';
import { validatePart, type Report } from '../../playkit/parts/validate';
import { exportGlb, makeManifest } from '../../playkit/parts/export';
import { BUDGETS, LOD_SHARE, TIER_LABEL } from '../../playkit/parts/budget';
import { frameQuat } from '../../playkit/parts/math';
import { partObject, collisionHelper, socketHelper, attachToSocket, setGroupAngle } from '../../playkit/parts/three';
import { tslMaterial } from '../../playkit/parts/tsl';
import { parsePartRequest } from '../../services/make/parts';
import { localShelf } from '../../services/make/partShelf';
import { partId } from '../../playkit/parts/export';
import type { GpuTier, ParamValues, PartFamily, V3 } from '../../playkit/parts/types';

type View = 'part' | 'character';
type LodPick = 'auto' | 0 | 1 | 2;
const state = {
  family: 'blade', params: {} as ParamValues, seed: 1, tier: 'low' as GpuTier,
  view: 'part' as View, stowed: false, lod: 'auto' as LodPick, collision: false, sockets: true, wire: false, angle: 0, spin: true,
  notes: [] as string[],
};

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const h = (tag: string, attrs: Record<string, string> = {}, text?: string) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };

document.getElementById('app')!.innerHTML = `
  <header><div class="mark" aria-hidden="true"></div><h1>Parts Lab</h1><span class="sub">Game parts written as code · Vesselbound first</span><span class="grow"></span>
    <button class="btn" id="save">Save to shelf</button><a class="btn" href="/parts-shelf.html" style="display:inline-flex;align-items:center;text-decoration:none">Open shelf</a>
    <button class="btn" id="dl-glb">Download GLB</button><button class="btn" id="dl-json">Download manifest</button></header>
  <aside id="left">
    <section class="panel"><h2>Describe it</h2>
      <form class="ask" id="ask"><input id="ask-text" aria-label="Describe a part" placeholder="rune-etched bone dagger, 40 cm, Void Stalker tier" /><button class="btn primary" type="submit">Build</button></form>
      <div class="notes" id="notes"></div></section>
    <section class="panel"><h2>Family</h2><div id="families"></div></section>
    <section class="panel"><h2>Shape</h2><div id="params"></div>
      <div class="row"><span style="font-size:13px">Seed <b id="seed"></b></span><button class="btn" id="reseed">New take</button></div></section>
  </aside>
  <main><canvas id="view" aria-label="Part preview"></canvas>
    <div class="hud" role="toolbar" aria-label="View">
      <button class="chip" data-view="part">Part</button><button class="chip" data-view="character">On character</button>
      <button class="chip" id="stow">Stow</button>
      <button class="chip" data-lod="auto">LOD auto</button><button class="chip" data-lod="0">LOD0</button><button class="chip" data-lod="1">LOD1</button><button class="chip" data-lod="2">LOD2</button>
      <button class="chip" id="t-col">Collision</button><button class="chip" id="t-sock">Sockets</button><button class="chip" id="t-wire">Wireframe</button><button class="chip" id="t-spin">Turn</button>
    </div>
    <div class="badge" id="badge"></div></main>
  <aside id="right">
    <section class="panel"><div class="verdict" id="verdict"></div><ul class="checks" id="checks"></ul></section>
    <section class="panel"><h2>GPU tier</h2><div class="chips"><button class="chip" data-tier="low">Intel iGPU (baseline)</button><button class="chip" data-tier="high">Discrete</button></div>
      <div id="budget" style="margin-top:10px"></div></section>
    <section class="panel"><h2>Part</h2><div id="stats"></div></section>
    <section class="panel" id="moving" hidden><h2>Moving part</h2><div class="field"><label for="angle">Open</label><output id="angle-out"></output><input type="range" id="angle" min="0" max="1.6" step="0.01" value="0"></div></section>
  </aside>`;

// ── scene ─────────────────────────────────────────────────────────────────────────────────────
const canvas = $('#view') as HTMLCanvasElement;
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07070a);
const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xdcd6ff, 0x1a1420, 0.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(2, 4, 3); scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 48), new THREE.MeshStandardNodeMaterial({ color: 0x0e0d12, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2; scene.add(floor);

// stand-in character (capsules): slots are where parts attach. Faces +Z; its left is +X.
function mannequin() {
  const g = new THREE.Group(); g.name = 'mannequin';
  const mat = new THREE.MeshStandardNodeMaterial({ color: 0x4a4656, roughness: 0.8 });
  const cap = (r: number, len: number, a: V3, rot: V3 = [0, 0, 0]) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 12), mat); m.position.set(...a); m.rotation.set(...rot); g.add(m); };
  cap(0.16, 0.42, [0, 1.25, 0]); cap(0.11, 0.06, [0, 1.66, 0.01]);
  for (const s of [1, -1]) { cap(0.065, 0.72, [s * 0.1, 0.48, 0]); cap(0.05, 0.28, [s * 0.24, 1.3, 0], [0, 0, s * 0.12]); }
  cap(0.045, 0.26, [0.3, 1.0, 0.02], [0, 0, 0.12]);                 // left forearm hanging
  cap(0.045, 0.26, [-0.27, 1.06, 0.14], [-1.1, 0, 0]);              // right forearm reaching forward
  const slot = (name: string, pos: V3, up: V3 = [0, 1, 0], fwd: V3 = [0, 0, 1], mirror = false) => {
    const o = new THREE.Object3D(); o.name = name; o.position.set(...pos); o.quaternion.set(...frameQuat(up, fwd)); if (mirror) o.scale.x = -1; g.add(o); return o;
  };
  const slots = {
    hand_r: slot('hand_r', [-0.27, 1.02, 0.3], [0, 0.6, 0.8], [0, -0.8, 0.6]),
    hand_l: slot('hand_l', [0.31, 0.86, 0.04]),
    hip_l: slot('hip_l', [0.21, 0.98, 0.06], [0.15, 1, 0], [0, 0, 1]),
    back: slot('back', [0, 1.3, -0.2], [0.45, 0.9, 0], [0, 0, -1]),
    shoulder_l: slot('shoulder_l', [0.19, 1.5, 0]),
    shoulder_r: slot('shoulder_r', [-0.19, 1.5, 0], [0, 1, 0], [0, 0, 1], true),
    chest: slot('chest', [0, 1.46, 0.135]),
    neck: slot('neck', [0, 1.58, 0.06]),
    ground: slot('ground', [0.75, 0, 0.35]),
  };
  return { g, slots };
}
const body = mannequin();
scene.add(body.g);

let part: BuiltPart | null = null;
let report: Report | null = null;
let objs: THREE.Object3D[] = [];
let overlays: THREE.Object3D[] = [];

function fitCamera(target: THREE.Object3D, near = false) {
  const box = new THREE.Box3().setFromObject(target);
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(0.08, box.getSize(new THREE.Vector3()).length() / 2);
  const d = r / Math.sin((camera.fov * Math.PI) / 360) * (near ? 1.1 : 1.25);
  camera.position.copy(c).add(new THREE.Vector3(0.55, 0.35, 1).normalize().multiplyScalar(d));
  camera.near = d / 100; camera.far = d * 20; camera.updateProjectionMatrix();
  controls.target.copy(c);
}

function applyLodAndWire(o: THREE.Object3D) {
  o.traverse((x: THREE.Object3D) => {
    const lod = x as THREE.LOD;
    if ((lod as unknown as { isLOD?: boolean }).isLOD) {
      lod.autoUpdate = state.lod === 'auto';
      if (state.lod !== 'auto') lod.levels.forEach((l, i) => { l.object.visible = i === state.lod; });
    }
    const m = x as THREE.Mesh;
    if (m.isMesh && m.material && !(m.parent?.name === 'mannequin')) (m.material as THREE.Material & { wireframe: boolean }).wireframe = state.wire;
  });
}

function placeParts() {
  for (const o of objs) o.removeFromParent();
  for (const o of overlays) o.removeFromParent();
  objs = []; overlays = [];
  if (!part) return;
  const make = () => partObject(part!, THREE, { material: m => tslMaterial(m) });
  const fam = getFamily(part.family.id)!;
  body.g.visible = state.view === 'character';
  floor.visible = state.view === 'character' || fam.category === 'prop';
  if (state.view === 'part') {
    const o = make();
    if (fam.category === 'weapon') o.position.y = -part.bounds.min[1] + 0.02; // stand it on the floor line for scale
    scene.add(o); objs.push(o);
    if (state.collision) { const c = collisionHelper(part.collision, THREE); o.add(c); overlays.push(c); }
    if (state.sockets) { const s = socketHelper(part, THREE, Math.max(0.03, (part.bounds.max[1] - part.bounds.min[1]) * 0.08)); o.add(s); overlays.push(s); }
    setGroupAngle(o, part.groups[0] ?? '', -state.angle);
    applyLodAndWire(o);
    fitCamera(o);
    return;
  }
  // on the character
  const attach = (socket: string, slot: keyof typeof body.slots) => {
    const o = make();
    if (!attachToSocket(o, socket, body.slots[slot], THREE)) return null;
    objs.push(o);
    if (state.collision) { const c = collisionHelper(part!.collision, THREE); o.add(c); overlays.push(c); }
    if (state.sockets) { const s = socketHelper(part!, THREE, 0.04); o.add(s); overlays.push(s); }
    setGroupAngle(o, part!.groups[0] ?? '', -state.angle);
    applyLodAndWire(o);
    return o;
  };
  if (fam.category === 'weapon') {
    const stowSocket = part.sockets.find(s => s.kind === 'hip') ? 'hip' : 'back';
    if (state.stowed) attach(stowSocket, stowSocket === 'hip' ? 'hip_l' : 'back');
    else attach('grip', 'hand_r');
  } else if (fam.id === 'pauldron') { attach('shoulder', 'shoulder_l'); attach('shoulder', 'shoulder_r'); }
  else if (fam.id === 'clasp') attach(part.sockets.some(s => s.name === 'neck') ? 'neck' : 'chest', part.sockets.some(s => s.name === 'neck') ? 'neck' : 'chest');
  else if (fam.id === 'lantern') { if (state.stowed) attach('ground', 'ground'); else attach('handle', 'hand_l'); }
  else attach('ground', 'ground');
  fitCamera(body.g);
}

// ── build + UI ────────────────────────────────────────────────────────────────────────────────
function rebuild(refit = true) {
  const fam = getFamily(state.family)!;
  state.params = normalizeParams(fam, state.params);
  const t0 = performance.now();
  part = buildPart({ family: fam.id, params: state.params, seed: state.seed }, { tier: state.tier });
  report = validatePart(part);
  const ms = performance.now() - t0;
  if (refit) placeParts(); else placeParts();
  renderPanels(ms);
}

function renderFamilies() {
  const host = $('#families'); host.innerHTML = '';
  for (const cat of ['weapon', 'cosmetic', 'prop'] as const) {
    host.append(h('div', { class: 'cat' }, cat === 'weapon' ? 'Weapons' : cat === 'cosmetic' ? 'Cosmetics' : 'Props'));
    const row = h('div', { class: 'chips' });
    for (const f of FAMILIES.filter(x => x.category === cat)) {
      const b = h('button', { class: 'chip', 'aria-pressed': String(f.id === state.family), title: f.blurb }, f.label);
      b.onclick = () => { state.family = f.id; state.params = {}; state.angle = 0; state.notes = []; renderFamilies(); renderParams(); rebuild(); };
      row.append(b);
    }
    host.append(row);
  }
}

let pending = 0;
const soon = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => rebuild(false)); };

function renderParams() {
  const fam: PartFamily = getFamily(state.family)!;
  const host = $('#params'); host.innerHTML = '';
  state.params = normalizeParams(fam, state.params);
  for (const d of fam.params) {
    const f = h('div', { class: 'field' });
    const id = `p-${d.key}`;
    if (d.kind === 'bool') {
      const l = h('label', { class: 'toggle' });
      const cb = h('input', { type: 'checkbox', id }) as HTMLInputElement; cb.checked = Boolean(state.params[d.key]);
      cb.onchange = () => { state.params[d.key] = cb.checked; soon(); };
      l.append(cb, document.createTextNode(d.label)); f.append(l);
    } else if (d.kind === 'choice') {
      f.append(h('label', { for: id }, d.label));
      f.append(h('output'));
      const s = h('select', { id }) as HTMLSelectElement;
      for (const o of d.options) { const op = h('option', { value: o }, o.replace(/_/g, ' ')); s.append(op); }
      s.value = String(state.params[d.key]);
      s.onchange = () => { state.params[d.key] = s.value; soon(); };
      f.append(s);
    } else {
      const out = h('output', { for: id });
      const fmt = (v: number) => d.unit === 'm' ? `${Math.round(v * 1000) / 10} cm` : String(v);
      out.textContent = fmt(Number(state.params[d.key]));
      f.append(h('label', { for: id }, d.label), out);
      const r = h('input', { type: 'range', id, min: String(d.min), max: String(d.max), step: String(d.step), value: String(state.params[d.key]) }) as HTMLInputElement;
      r.oninput = () => { state.params[d.key] = Number(r.value); out.textContent = fmt(Number(r.value)); soon(); };
      f.append(r);
    }
    host.append(f);
  }
  $('#seed').textContent = String(state.seed);
}

function renderPanels(ms: number) {
  if (!part || !report) return;
  const passed = report.checks.filter(c => c.ok).length;
  $('#verdict').textContent = report.ok ? `${part.name} · all ${passed} checks pass` : `${part.name} · ${report.checks.length - passed} check${report.checks.length - passed > 1 ? 's' : ''} failing`;
  const ul = $('#checks'); ul.innerHTML = '';
  for (const c of report.checks) {
    const li = h('li');
    li.append(h('span', { class: c.ok ? 'ok' : 'bad', 'aria-label': c.ok ? 'passed' : 'failed' }, c.ok ? '✓' : '✗'), h('span', {}, c.label), h('small', {}, c.detail));
    ul.append(li);
  }
  const b = BUDGETS[part.budgetClass][state.tier];
  const bud = $('#budget'); bud.innerHTML = '';
  bud.append(h('div', { class: 'notes' }, `${TIER_LABEL[state.tier]} · ${part.budgetClass} budget`));
  part.lods.forEach((l, i) => {
    const lim = Math.round(b.triangles * LOD_SHARE[i]);
    bud.append(h('div', { class: 'stat' }, ''));
    const s = bud.lastElementChild!; s.append(h('span', {}, `LOD${i}`), h('span', {}, `${l.triangles} / ${lim} tris · ${l.draws} draw${l.draws > 1 ? 's' : ''}`));
    const bar = h('div', { class: `bar${l.triangles > lim ? ' over' : ''}` }); const fill = h('i'); fill.style.width = `${Math.min(100, (l.triangles / lim) * 100)}%`; bar.append(fill); bud.append(bar);
  });
  const st = $('#stats'); st.innerHTML = '';
  const row = (k: string, v: string) => { const d = h('div', { class: 'stat' }); d.append(h('span', {}, k), h('span', {}, v)); st.append(d); };
  const size = [0, 1, 2].map(k => part!.bounds.max[k] - part!.bounds.min[k]);
  row('Family', `${part.family.label} v${part.family.version}`);
  row('Size', size.map(v => `${Math.round(v * 100)}`).join(' × ') + ' cm');
  row('Materials', part.materials.map(m => m.label).join(', '));
  if (Object.keys(part.remaps).length) row('Folded to fit', Object.entries(part.remaps).map(([a, c]) => `${a} → ${c}`).join(', '));
  row('Sockets', part.sockets.map(s => s.name).join(', '));
  row('Collision', part.collision.map(c => c.type).join(' + '));
  row('Hash', part.hash);
  row('Built + checked in', `${ms.toFixed(0)} ms`);
  $('#moving').hidden = !part.groups.length;
  ($('#angle-out') as HTMLOutputElement).textContent = `${Math.round((state.angle * 180) / Math.PI)}°`;
  $('#notes').textContent = state.notes.join(' ');
  for (const el of document.querySelectorAll<HTMLElement>('[data-view]')) el.setAttribute('aria-pressed', String(el.dataset.view === state.view));
  for (const el of document.querySelectorAll<HTMLElement>('[data-lod]')) el.setAttribute('aria-pressed', String(el.dataset.lod === String(state.lod)));
  for (const el of document.querySelectorAll<HTMLElement>('[data-tier]')) el.setAttribute('aria-pressed', String(el.dataset.tier === state.tier));
  $('#t-col').setAttribute('aria-pressed', String(state.collision));
  $('#t-sock').setAttribute('aria-pressed', String(state.sockets));
  $('#t-wire').setAttribute('aria-pressed', String(state.wire));
  $('#t-spin').setAttribute('aria-pressed', String(state.spin));
  $('#stow').setAttribute('aria-pressed', String(state.stowed));
  $('#stow').textContent = getFamily(state.family)!.category === 'prop' ? 'Set down' : 'Stow';
}

// events
for (const el of document.querySelectorAll<HTMLElement>('[data-view]')) el.onclick = () => { state.view = el.dataset.view as View; rebuild(); };
for (const el of document.querySelectorAll<HTMLElement>('[data-lod]')) el.onclick = () => { state.lod = el.dataset.lod === 'auto' ? 'auto' : Number(el.dataset.lod) as 0 | 1 | 2; for (const o of objs) applyLodAndWire(o); renderPanels(0); };
for (const el of document.querySelectorAll<HTMLElement>('[data-tier]')) el.onclick = () => { state.tier = el.dataset.tier as GpuTier; rebuild(); };
$('#t-col').onclick = () => { state.collision = !state.collision; rebuild(); };
$('#t-sock').onclick = () => { state.sockets = !state.sockets; rebuild(); };
$('#t-wire').onclick = () => { state.wire = !state.wire; for (const o of objs) applyLodAndWire(o); renderPanels(0); };
$('#t-spin').onclick = () => { state.spin = !state.spin; renderPanels(0); };
$('#stow').onclick = () => { state.stowed = !state.stowed; if (state.view !== 'character') state.view = 'character'; rebuild(); };
$('#reseed').onclick = () => { state.seed = (state.seed + 1) >>> 0; renderParams(); rebuild(false); };
($('#angle') as HTMLInputElement).oninput = e => { state.angle = Number((e.target as HTMLInputElement).value); for (const o of objs) setGroupAngle(o, part?.groups[0] ?? '', -state.angle); ($('#angle-out') as HTMLOutputElement).textContent = `${Math.round((state.angle * 180) / Math.PI)}°`; };
($('#ask') as HTMLFormElement).onsubmit = e => {
  e.preventDefault();
  const text = ($('#ask-text') as HTMLInputElement).value.trim();
  const req = text && parsePartRequest(text);
  if (!req) { state.notes = [text ? 'That doesn\'t name a part family yet: try a dagger, axe, bow, staff, pauldron, amulet, chest or lantern.' : '']; renderPanels(0); return; }
  state.family = req.family.id; state.params = { ...req.recipe.params }; state.seed = req.recipe.seed; state.angle = 0;
  state.notes = [`Read as: ${req.label}.`, ...req.notes];
  renderFamilies(); renderParams(); rebuild();
};
const download = (name: string, data: BlobPart, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
const shelf = localShelf();
$('#save').onclick = () => {
  if (!part || !report?.ok) return;
  shelf.put({ id: partId(part), name: part.name, family: part.family.id, category: part.family.category, updatedAt: Date.now(), recipe: part.recipe });
  $('#save').textContent = 'Saved'; setTimeout(() => { $('#save').textContent = 'Save to shelf'; }, 1200);
};
$('#dl-glb').onclick = () => { if (!part || !report) return; const m = makeManifest(part, report); download(`${m.id}.glb`, exportGlb(part, m) as BlobPart, 'model/gltf-binary'); };
$('#dl-json').onclick = () => { if (!part || !report) return; const m = makeManifest(part, report); download(`${m.id}.json`, JSON.stringify(m, null, 1), 'application/json'); };

function resize() {
  const r = canvas.parentElement!.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas.parentElement!);

function frame() {
  if (state.spin && state.view === 'part') for (const o of objs) o.rotation.y += 0.006;
  controls.update();
  renderer.render(scene, camera);
  const lod = objs[0] as THREE.LOD | undefined;
  const lvl = lod && (lod as unknown as { isLOD?: boolean }).isLOD ? (state.lod === 'auto' ? lod.getCurrentLevel() : state.lod) : '-';
  $('#badge').textContent = `${renderer.backend?.constructor?.name?.replace('Backend', '') ?? ''} · showing LOD${lvl}`;
}

await renderer.init();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.7;
resize();
renderFamilies(); renderParams(); rebuild();
renderer.setAnimationLoop(frame);

// for checks from the browser pane / scripts
(window as unknown as { __parts: unknown }).__parts = {
  state, get part() { return part; }, get report() { return report; }, frame,
  ask(text: string) { ($('#ask-text') as HTMLInputElement).value = text; ($('#ask') as HTMLFormElement).requestSubmit(); },
  set(p: Partial<typeof state>) { Object.assign(state, p); renderFamilies(); renderParams(); rebuild(); },
};
