/**
 * avatarDesigner.ts — the Plajah Character Designer (first home: Plajah Motorsport Apex).
 *
 * One live body: the neutral MakeHuman base on the Plajah body contract, carrying
 *   • body_<slider>_<min|max> blend shapes (scripts/avatar/makeShapeKit.ts) — the sliders reshape it live, and
 *   • the 37 ARKit face shapes — expressions, blinks and (later) the meeting camera drive the same face.
 * Save will hand the slider values to the export pipeline, which builds the exact body + VRM for Plajah ID.
 *
 * Served by the avatar lab: http://127.0.0.1:4397/avatar-designer.html
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SLIDERS, type SliderValues } from '../../../playkit/avatar/bodyContract';
import { BODY_PRESETS } from '../../../playkit/avatar/presets';
import { AVATAR_STORAGE_KEY, applyBodyShape, normaliseAvatar, type AvatarConfig } from '../../../playkit/avatar/bodyKit';

// ── state ─────────────────────────────────────────────────────────────────────────────────────────────────────────
type Tab = 'body' | 'face' | 'skin' | 'hair' | 'outfit' | 'gear';
const state = {
  tab: 'body' as Tab,
  sliders: Object.fromEntries(SLIDERS.map((s) => [s.id, s.default])) as Record<string, number>,
  preset: '' as string,
  skin: '#c68a64',
  iris: '#5a3a22',
  expression: 'neutral',
  view: 'full' as 'full' | 'face' | 'driver',
};

const SKIN_TONES = ['#f6dccb', '#eac3a6', '#dba987', '#c68a64', '#a86d4a', '#8d5638', '#6e3f27', '#55301e', '#3f2316', '#2c1810'];
const IRIS = ['#5a3a22', '#3b2414', '#6b5a2e', '#3d6b3a', '#3a5f7d', '#6f8fa8', '#4a4a4a', '#7a4b2a'];
const EXPRESSIONS: Record<string, Record<string, number>> = {
  neutral: {},
  smile: { mouthSmileLeft: 1, mouthSmileRight: 1, cheekSquintLeft: 0.5, cheekSquintRight: 0.5 },
  grin: { mouthSmileLeft: 1, mouthSmileRight: 1, jawOpen: 0.25, mouthUpperUpLeft: 0.4, mouthUpperUpRight: 0.4 },
  surprised: { eyeWideLeft: 1, eyeWideRight: 1, browInnerUp: 1, browOuterUpLeft: 0.8, browOuterUpRight: 0.8, jawOpen: 0.35 },
  focused: { browDownLeft: 0.6, browDownRight: 0.6, eyeSquintLeft: 0.5, eyeSquintRight: 0.5, mouthPressLeft: 0.5, mouthPressRight: 0.5 },
  angry: { browDownLeft: 1, browDownRight: 1, noseSneerLeft: 0.6, noseSneerRight: 0.6, mouthFrownLeft: 0.5, mouthFrownRight: 0.5 },
  sad: { browInnerUp: 0.9, mouthFrownLeft: 0.8, mouthFrownRight: 0.8 },
  ooh: { mouthPucker: 1, mouthFunnel: 0.5, jawOpen: 0.15 },
  wink: { eyeBlinkLeft: 1, mouthSmileLeft: 0.6, cheekSquintLeft: 0.5 },
};

// ── layout ────────────────────────────────────────────────────────────────────────────────────────────────────────
const ICONS: Record<Tab, string> = {
  body: '<circle cx="12" cy="4.5" r="2.2"/><path d="M8 9.5h8l-1 6h-2l-.6 6h-.8l-.6-6H9z"/>',
  face: '<circle cx="12" cy="12" r="8.5"/><path d="M8.6 14.2c1.8 2 5 2 6.8 0"/><path d="M9 9.6h.01M15 9.6h.01"/>',
  skin: '<path d="M12 3c3.5 4.2 6 7.4 6 10.4A6 6 0 0 1 6 13.4C6 10.4 8.5 7.2 12 3z"/>',
  hair: '<path d="M5 14c0-6 3.2-9.5 7-9.5s7 3.5 7 9.5"/><path d="M5 14c0 3 1 5.5 2.5 6.5M19 14c0 3-1 5.5-2.5 6.5"/><path d="M8 8.5c2 1.6 6 1.6 8 0"/>',
  outfit: '<path d="M8.5 3.5 12 6l3.5-2.5L20 7l-2.2 3.6L16 9.6V20.5H8V9.6l-1.8 1L4 7z"/>',
  gear: '<circle cx="7.5" cy="14" r="3.2"/><circle cx="16.5" cy="14" r="3.2"/><path d="M10.7 14h2.6M4.3 13l1.5-4h12.4l1.5 4"/>',
};
const TAB_LABEL: Record<Tab, string> = { body: 'Body', face: 'Face', skin: 'Skin', hair: 'Hair', outfit: 'Outfit', gear: 'Gear' };
const FIGURE = '<svg viewBox="0 0 40 80"><circle cx="20" cy="9" r="7"/><path d="M9 20h22l-3 26h-4l-1.5 30h-5L16 46h-4z"/></svg>';

const app = document.getElementById('app')!;
app.innerHTML = `
<svg width="0" height="0" style="position:absolute"><defs><linearGradient id="ad-brand" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#b44ad9"/><stop offset="1" stop-color="#ff2f7d"/></linearGradient></defs></svg>
<div class="ad">
  <div class="ad-viewport" id="vp"><div class="ad-glow"></div><div class="ad-loading" id="loading">Building your body…</div></div>
  <div class="ad-top">
    <div class="ad-mark"></div>
    <div class="ad-title"><small>Plajah Motorsport Apex</small><strong>Character Designer</strong></div>
    <div class="ad-spacer"></div>
    <input class="ad-name" id="name" value="Driver" maxlength="24" aria-label="Character name" />
  </div>
  <nav class="ad-rail" role="tablist">${(Object.keys(ICONS) as Tab[]).map((t) =>
    `<button class="ad-tab" role="tab" data-tab="${t}" aria-selected="${t === state.tab}"><svg viewBox="0 0 24 24">${ICONS[t]}</svg>${TAB_LABEL[t]}</button>`).join('')}
  </nav>
  <section class="ad-panel"><header id="ph"></header><div class="ad-scroll" id="pb"></div></section>
  <div class="ad-bottom">
    <div class="ad-views">${[['full', 'Full body'], ['face', 'Face'], ['driver', 'Driver']].map(([v, l]) =>
      `<button class="ad-view" data-view="${v}" aria-pressed="${v === state.view}">${l}</button>`).join('')}</div>
    <div class="ad-spacer"></div><span class="ad-stat" id="stat"></span>
  </div>
  <div class="ad-cta">
    <button class="ad-btn" id="save">Save avatar</button>
    <button class="ad-btn ad-btn--brand" id="drive">Drive in Apex</button>
  </div>
</div>
<div class="ad-toast" id="toast"></div>`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let toastTimer = 0;
function toast(msg: string) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => t.classList.remove('show'), 3800);
}

// ── 3D ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const vp = $('vp');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
vp.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020202);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const key = new THREE.DirectionalLight(0xfff1e6, 2.4);
key.position.set(1.6, 3.2, 2.4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -1.2; key.shadow.camera.right = 1.2; key.shadow.camera.top = 2.2; key.shadow.camera.bottom = -0.2;
key.shadow.bias = -0.0004; key.shadow.radius = 4;
scene.add(key);
const rimL = new THREE.DirectionalLight(0xb44ad9, 2.2); rimL.position.set(-2.5, 2.2, -2.2); scene.add(rimL);
const rimR = new THREE.DirectionalLight(0xff2f7d, 1.4); rimR.position.set(2.6, 1.4, -2.4); scene.add(rimR);

// floor: a soft spotlit disc and a thin brand ring
const floorTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  grd.addColorStop(0, 'rgba(60,46,72,1)'); grd.addColorStop(0.55, 'rgba(22,16,28,1)'); grd.addColorStop(1, 'rgba(2,2,2,1)');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const floor = new THREE.Mesh(new THREE.CircleGeometry(2.4, 96), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.92 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.635, 128), new THREE.MeshBasicMaterial({ color: 0xd40055, transparent: true, opacity: 0.55 }));
ring.rotation.x = -Math.PI / 2; ring.position.y = 0.002; scene.add(ring);

const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 50);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
controls.minDistance = 0.35; controls.maxDistance = 6; controls.maxPolarAngle = Math.PI * 0.62;

const VIEWS = {
  full: { target: new THREE.Vector3(0, 0.92, 0), pos: new THREE.Vector3(0.9, 1.25, 4.1) },
  face: { target: new THREE.Vector3(0, 1.6, 0), pos: new THREE.Vector3(0.18, 1.63, 0.72) },
  driver: { target: new THREE.Vector3(0, 1.3, 0), pos: new THREE.Vector3(-0.95, 1.35, 1.25) },
};
let camGoal: { target: THREE.Vector3; pos: THREE.Vector3 } | null = null;
function setView(v: keyof typeof VIEWS, instant = false) {
  state.view = v;
  const head = headHeight();
  const goal = { target: VIEWS[v].target.clone(), pos: VIEWS[v].pos.clone() };
  if (v === 'face') { goal.target.y = head; goal.pos.y = head + 0.03; }
  if (instant) { controls.target.copy(goal.target); camera.position.copy(goal.pos); camGoal = null; } else camGoal = goal;
  document.querySelectorAll<HTMLButtonElement>('.ad-view').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
}

function resize() {
  const w = vp.clientWidth, h = vp.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // keep the figure centred in the space left of the panel
  camera.setViewOffset(w, h, w > 900 ? 150 : 0, 0, w, h);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ── the body ─────────────────────────────────────────────────────────────────────────────────────────────────────
let morphMeshes: THREE.Mesh[] = [];
let eyeMeshes: THREE.Mesh[] = [];
let skinMat: THREE.MeshPhysicalMaterial | null = null;
let shapeNames: string[] = [];
const faceNow: Record<string, number> = {};
let blinkT = 0, nextBlink = 2.5;

function setMorph(name: string, v: number) {
  for (const m of morphMeshes) {
    const i = m.morphTargetDictionary![name];
    if (i !== undefined) m.morphTargetInfluences![i] = v;
  }
}

function applyBody() {
  applyBodyShape(morphMeshes as any, state.sliders);   // playkit/avatar/bodyKit: the same mapping the games use
}

/** Eye height of the body as it is now shaped. The sliders are blend shapes and the bones stay at the neutral body,
 *  so measure the (morphed, skinned) eyeball itself rather than the eye bone. */
function headHeight() {
  const eye = eyeMeshes[0] as THREE.SkinnedMesh | undefined;
  if (!eye) return 1.6;
  const p = new THREE.Vector3(), sum = new THREE.Vector3();
  const n = eye.geometry.getAttribute('position').count;
  for (let i = 0; i < n; i += 97) { (eye as any).getVertexPosition(i, p); sum.add(p); }
  sum.divideScalar(Math.ceil(n / 97));
  eye.localToWorld(sum);
  return sum.y - 0.02;
}

function applySkin() {
  skinMat?.color.set(state.skin);
  skinMat?.sheenColor.set(state.skin).offsetHSL(0, 0.1, 0.12);
}

function applyIris() {
  const c = new THREE.Color(state.iris);
  for (const m of eyeMeshes) {
    const col = m.geometry.getAttribute('color') as THREE.BufferAttribute;
    const orig = m.userData.origColor as Float32Array;
    for (let i = 0; i < col.count; i++) {
      const r = orig[i * col.itemSize], g = orig[i * col.itemSize + 1], b = orig[i * col.itemSize + 2];
      const isIris = r > 0.05 && r < 0.6 && r > g && g > b; // the exported iris band (warm brown)
      if (isIris) { const k = r / 0.29; col.setXYZ(i, c.r * k, c.g * k, c.b * k); }
    }
    col.needsUpdate = true;
  }
}

async function loadBody() {
  const kit = await (await fetch('/__kit/kit.json')).json();
  const gltf = await new GLTFLoader().loadAsync(`/__kit/${kit.body}`);
  const root = gltf.scene;
  root.traverse((o: any) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    if (/^Eye/.test(o.name) || o.parent?.name?.startsWith?.('Eye')) {
      const col = o.geometry.getAttribute('color');
      if (col) { o.userData.origColor = Float32Array.from(col.array as ArrayLike<number>); eyeMeshes.push(o); }
      o.material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
    } else {
      skinMat ??= new THREE.MeshPhysicalMaterial({ color: state.skin, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.6, specularIntensity: 0.45 });
      o.material = skinMat;
    }
    if (o.morphTargetDictionary) { o.morphTargetInfluences.fill(0); morphMeshes.push(o); }
  });
  scene.add(root);
  shapeNames = kit.shapes;
  applyBody(); applySkin(); applyIris();
  root.updateMatrixWorld(true);
  const verts = morphMeshes.reduce((a, m) => a + m.geometry.getAttribute('position').count, 0);
  const faceCount = Object.keys(morphMeshes[0]?.morphTargetDictionary ?? {}).filter((n) => !n.startsWith('body_')).length;
  $('stat').textContent = `${verts.toLocaleString()} vertices · ${shapeNames.length} body shapes · ${faceCount} face shapes`;
  $('loading').remove();
}

// ── panels ────────────────────────────────────────────────────────────────────────────────────────────────────────
let refs: string[] = [];
const REF_GROUPS: Record<'hair' | 'outfit' | 'gear', { re: RegExp; title: string; blurb: string }> = {
  hair: { re: /hair|haircut|dread|braid|updo|bob|shag|lob|afro|ponytail|crew|beard/i, title: 'Hair', blurb: 'Cuts, curls, locs, braids and beards from your reference sheets.' },
  outfit: { re: /tops|bottom|pants|trouser|outerwear|jacket|coat|footwear|formal|activewear|workwear|wardrobe/i, title: 'Outfit', blurb: 'Tops, bottoms, outerwear, footwear and race-day wear.' },
  gear: { re: /accessor|eyewear|jewel|bag|headwear/i, title: 'Gear', blurb: 'Glasses, jewellery, hats and bags — they attach to the body contract sockets.' },
};
const nice = (f: string) => f.replace(/_[0-9a-f]{8}\.(jpg|png)$/i, '').replace(/…/g, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

function slider(id: string, label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, ends: [string, string]) {
  const fill = ((value - min) / (max - min)) * 100;
  return `<div class="ad-slider"><label for="s-${id}">${label}<output id="o-${id}">${fmt(value)}</output></label>
    <input type="range" id="s-${id}" data-slider="${id}" min="${min}" max="${max}" step="${step}" value="${value}" style="--fill:${fill}%"/>
    <div class="ad-ends"><span>${ends[0]}</span><span>${ends[1]}</span></div></div>`;
}
const pct = (v: number) => `${Math.round(v * 100)}`;

function renderPanel() {
  const ph = $('ph'), pb = $('pb');
  const t = state.tab;
  if (t === 'body') {
    ph.innerHTML = '<h2>Body</h2><p>Start from a base, then shape it. Every body fits the same clothes, hair and car seat.</p>';
    const fm = (v: number) => (v < 0.34 ? 'Feminine' : v > 0.66 ? 'Masculine' : 'Between');
    pb.innerHTML = `<div class="ad-eyebrow">Start from</div><div class="ad-presets">${BODY_PRESETS.map((p) => {
      const sx = p.id.endsWith('full') ? 1.3 : p.id.endsWith('athletic') ? 1.1 : p.id.endsWith('elder') ? 0.95 : 1;
      return `<button class="ad-preset" data-preset="${p.id}" aria-pressed="${state.preset === p.id}">
        <span style="display:contents">${FIGURE.replace('<svg', `<svg style="transform:scaleX(${sx})"`)}</span>${p.id.startsWith('f') ? 'F' : 'M'} · ${p.label}</button>`;
    }).join('')}</div>
    <div class="ad-eyebrow">Shape</div>
    ${slider('sex', 'Body type', 0, 1, 0.01, state.sliders.sex, fm, ['Feminine', 'Masculine'])}
    ${slider('age', 'Age', 16, 90, 1, state.sliders.age, (v) => `${Math.round(v)} yrs`, ['16', '90'])}
    ${slider('height', 'Height', 0, 1, 0.01, state.sliders.height, pct, ['Shorter', 'Taller'])}
    ${slider('mass', 'Weight', 0, 1, 0.01, state.sliders.mass, pct, ['Slim', 'Heavy'])}
    ${slider('muscle', 'Muscle', 0, 1, 0.01, state.sliders.muscle, pct, ['Soft', 'Toned'])}
    ${slider('proportions', 'Proportions', 0, 1, 0.01, state.sliders.proportions, pct, ['Stylised', 'Natural'])}
    <div class="ad-eyebrow">Features</div>
    ${slider('blendA', 'Feature blend A', 0, 1, 0.01, state.sliders.blendA, pct, ['', ''])}
    ${slider('blendB', 'Feature blend B', 0, 1, 0.01, state.sliders.blendB, pct, ['', ''])}
    ${slider('blendC', 'Feature blend C', 0, 1, 0.01, state.sliders.blendC, pct, ['', ''])}
    <div class="ad-note"><b>Live preview.</b> Sliders blend between measured bodies in real time; Save builds your exact body on the Plajah body contract.</div>`;
  } else if (t === 'face') {
    ph.innerHTML = '<h2>Face</h2><p>Your avatar\'s face is fully rigged — the same 52-channel face drives meetings and streams.</p>';
    pb.innerHTML = `<div class="ad-eyebrow">Try an expression</div><div class="ad-chips">${Object.keys(EXPRESSIONS).map((e) =>
      `<button class="ad-chip" data-expr="${e}" aria-pressed="${state.expression === e}">${e[0].toUpperCase()}${e.slice(1)}</button>`).join('')}</div>
    <div class="ad-eyebrow">Eyes</div><div class="ad-swatches">${IRIS.map((c) =>
      `<button class="ad-swatch" data-iris="${c}" style="background:radial-gradient(circle,#050505 22%,${c} 24%,${c} 62%,#eee 64%)" aria-pressed="${state.iris === c}" aria-label="Eye colour ${c}"></button>`).join('')}</div>
    <div class="ad-note"><b>Coming next:</b> face sculpt (jaw, cheeks, nose, brows) and "copy my face" from your camera.</div>`;
  } else if (t === 'skin') {
    ph.innerHTML = '<h2>Skin</h2><p>Pick a tone. Freckles, texture and makeup layers come with the skin painter.</p>';
    pb.innerHTML = `<div class="ad-eyebrow">Tone</div><div class="ad-swatches">${SKIN_TONES.map((c) =>
      `<button class="ad-swatch" data-skin="${c}" style="background:${c}" aria-pressed="${state.skin === c}" aria-label="Skin tone ${c}"></button>`).join('')}</div>`;
  } else {
    const g = REF_GROUPS[t];
    const list = refs.filter((f) => g.re.test(f));
    ph.innerHTML = `<h2>${g.title}</h2><p>${g.blurb}</p>`;
    pb.innerHTML = `<div class="ad-eyebrow">Library · ${list.length} reference sheets</div><div class="ad-library">${list.map((f) =>
      `<div class="ad-ref"><img loading="lazy" src="/__refs/${encodeURIComponent(f)}" alt=""/><em>Modelling next</em><span>${nice(f)}</span></div>`).join('')}</div>
    <div class="ad-note"><b>Being built:</b> each sheet becomes wearable pieces fitted to the body contract, so they suit every body shape.</div>`;
  }
}

app.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!el) return;
  const d = el.dataset;
  if (d.tab) { state.tab = d.tab as Tab; document.querySelectorAll('.ad-tab').forEach((b) => b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === d.tab))); renderPanel(); }
  else if (d.view) setView(d.view as keyof typeof VIEWS);
  else if (d.preset) {
    const p = BODY_PRESETS.find((x) => x.id === d.preset)!;
    state.preset = p.id;
    state.sliders = { ...Object.fromEntries(SLIDERS.map((s) => [s.id, s.default])), ...(p.sliders as Record<string, number>) };
    applyBody(); renderPanel();
  } else if (d.expr) { state.expression = d.expr; renderPanel(); if (state.view === 'full') setView('face'); }
  else if (d.skin) { state.skin = d.skin; applySkin(); renderPanel(); }
  else if (d.iris) { state.iris = d.iris; applyIris(); renderPanel(); }
  else if (el.id === 'save') void save().then((ok) => toast(ok ? `Saved ${currentConfig().name}. Apex will use this character next time it loads.` : 'Saved to this device.'));
  else if (el.id === 'drive') void save().then(() => { location.href = `http://${location.hostname}:4332/region.html`; });
});
app.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  const id = el.dataset.slider;
  if (!id) return;
  const v = parseFloat(el.value);
  state.sliders[id] = v; state.preset = '';
  el.style.setProperty('--fill', `${((v - parseFloat(el.min)) / (parseFloat(el.max) - parseFloat(el.min))) * 100}%`);
  const out = document.getElementById(`o-${id}`);
  const s = SLIDERS.find((x) => x.id === id)!;
  if (out) out.textContent = id === 'age' ? `${Math.round(v)} yrs` : id === 'sex' ? (v < 0.34 ? 'Feminine' : v > 0.66 ? 'Masculine' : 'Between') : `${Math.round(v * 100)}`;
  document.querySelectorAll('.ad-preset').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  void s;
  applyBody();
});

// ── save ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function currentConfig(): AvatarConfig {
  return normaliseAvatar({ version: 1, name: ($('name') as HTMLInputElement).value, sliders: state.sliders, skin: state.skin, iris: state.iris, preset: state.preset || undefined });
}
async function save(): Promise<boolean> {
  const cfg = currentConfig();
  localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(cfg));
  try { return (await fetch('/__player', { method: 'POST', body: JSON.stringify(cfg) })).ok; } catch { return false; }
}
function restore() {
  try {
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (!raw) return false;
    const cfg = normaliseAvatar(JSON.parse(raw));
    Object.assign(state.sliders, cfg.sliders); state.skin = cfg.skin; state.iris = cfg.iris; state.preset = cfg.preset ?? '';
    ($('name') as HTMLInputElement).value = cfg.name;
    return true;
  } catch { return false; }
}

// ── loop ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  if (camGoal) {
    controls.target.lerp(camGoal.target, 1 - Math.exp(-dt * 6));
    camera.position.lerp(camGoal.pos, 1 - Math.exp(-dt * 6));
    if (camera.position.distanceTo(camGoal.pos) < 0.002) camGoal = null;
  }
  // expression easing + idle blinks
  const want = EXPRESSIONS[state.expression] ?? {};
  blinkT += dt;
  const blinkPhase = blinkT > nextBlink ? Math.min(1, (blinkT - nextBlink) / 0.16) : 0;
  const blink = blinkPhase > 0 ? Math.sin(blinkPhase * Math.PI) : 0;
  if (blinkPhase >= 1) { blinkT = 0; nextBlink = 2 + Math.random() * 3.5; }
  const names = new Set([...Object.keys(faceNow), ...Object.keys(want), 'eyeBlinkLeft', 'eyeBlinkRight']);
  for (const n of names) {
    let target = want[n] ?? 0;
    if (n === 'eyeBlinkLeft' || n === 'eyeBlinkRight') target = Math.max(target, blink);
    const cur = faceNow[n] ?? 0;
    const next = n.startsWith('eyeBlink') ? target : cur + (target - cur) * (1 - Math.exp(-dt * 10));
    faceNow[n] = next;
    setMorph(n, next);
  }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// Open on the saved character, else a real body (the first preset) rather than the in-between neutral of the kit.
if (!restore()) {
  state.preset = BODY_PRESETS[0].id;
  Object.assign(state.sliders, BODY_PRESETS[0].sliders);
}
resize();
setView('full', true);
renderPanel();
fetch('/__refs/').then((r) => r.json()).then((list: string[]) => { refs = list; if (['hair', 'outfit', 'gear'].includes(state.tab)) renderPanel(); }).catch(() => {});
loadBody().catch((e) => { $('loading').textContent = `Could not load the body kit: ${e?.message ?? e}`; });
requestAnimationFrame(frame);
(window as any).designer = { state, setView, applyBody, renderPanel, headHeight, camera, controls, select: (tab: Tab) => { state.tab = tab; renderPanel(); } };
