// palmares.html: walk the opening place of Ashes of the Free. ?q=low|medium|high · ?at=<place id> · ?hour=dawn|day|dusk|night · ?raid
import * as THREE from 'three/webgpu';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { initKTX2 } from '../core/ktx2';
import { setReflectEnabled, setSurfaceDetail, setTextureTier } from '../core/materials';
import { CollisionWorld } from '../core/collision';
import { PlayerController } from '../core/player';
import { loadJack, type Character } from '../core/character';
import { seeRigShadows } from '../core/mergeRig';
import { buildPost } from '../core/post';
import { setCoverage } from '../core/lodFade';
import { GpuDynamicResolution } from '../core/perfKit';
import * as fastCompile from '../core/fastCompile';
import { buildLight, HOURS, type Hour } from './light';
import { buildPalmares } from './world';
import { HillAudio } from './audio';
import { TRAIL, VILLAGE } from './land';

const q = new URLSearchParams(location.search), $ = (id: string) => document.getElementById(id)!;
const progress = (k: number, s: string) => { ($('bar').firstElementChild as HTMLElement).style.width = `${Math.round(k * 100)}%`; $('msg').textContent = s; };
const info = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).then((a) => (a as unknown as { info?: { vendor?: string; architecture?: string } } | null)?.info).catch(() => undefined);
const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent), integrated = !info || /intel|qualcomm|apple|arm/i.test(info.vendor ?? '');
const quality = (q.get('q') as 'low' | 'medium' | 'high' | null) ?? (mobile || integrated ? 'low' : 'high');
setTextureTier('1k', integrated ? 4 : 8); setSurfaceDetail(quality === 'high'); setReflectEnabled(false);
const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true });
await renderer.init(); (fastCompile as { installAsyncPipelines?: (r: THREE.WebGPURenderer) => void }).installAsyncPipelines?.(renderer); initKTX2(renderer);
renderer.setPixelRatio(quality === 'high' ? Math.min(devicePixelRatio, 1.5) : 1); renderer.setSize(innerWidth || 1280, innerHeight || 720);
renderer.toneMapping = THREE.AgXToneMapping; renderer.shadowMap.enabled = quality !== 'low'; renderer.shadowMap.type = THREE.PCFSoftShadowMap; $('view').append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, (innerWidth || 16) / (innerHeight || 9), 0.12, 9000); camera.rotation.order = 'YXZ';
progress(0.05, 'Finding the morning');
const [hdr, hero] = [await new HDRLoader().loadAsync('/games/era-clash/3d/assets/hdri/spruit_sunrise-2k.hdr'), loadJack('haru', q.has('haru') ? {} : { url: `/games/era-clash/3d/assets/characters/${q.get('walker') ?? 'tf-labourer-rig'}.glb` })]; void hero.catch(() => {});
const light = buildLight(scene, renderer, hdr);
let csm: CSMShadowNode | null = null;
if (quality !== 'low') { const s = light.sun; seeRigShadows(s); s.castShadow = true; s.shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1536); s.shadow.bias = -0.0006; s.shadow.normalBias = 0.05; const r = 42; Object.assign(s.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 420 }); if (quality === 'high') { const c = new CSMShadowNode(s, { cascades: 3, maxFar: 170, mode: 'practical', lightMargin: 120 }); c.fade = true;
  // three's cascades read near and far off the projection matrix and don't know reversed depth: they would size every layer
  // to the far plane (kilometres, so no usable shadow map). Give them an ordinary projection while they measure.
  const inner = c as unknown as { camera: THREE.PerspectiveCamera; breaks: number[]; frustums: unknown[]; mainFrustum: { setFromProjectionMatrix(m: THREE.Matrix4, far: number): void; split(b: number[], f: unknown[]): void }; _initCascades(): void };
  inner._initCascades = () => { const cam = inner.camera, t = new THREE.PerspectiveCamera(cam.fov, cam.aspect, cam.near, cam.far); t.coordinateSystem = THREE.WebGPUCoordinateSystem; t.updateProjectionMatrix(); inner.mainFrustum.setFromProjectionMatrix(t.projectionMatrix, c.maxFar); inner.mainFrustum.split(inner.breaks, inner.frustums); };
  s.shadow.shadowNode = c as never; csm = c; } }
/** The far shadow layers are redrawn in turn, not every frame: only the nearest holds anything that moves fast. */
function shadowTurn(n: number) { const L = (csm as unknown as { lights?: { shadow?: THREE.LightShadow }[] } | null)?.lights; L?.forEach((l, i) => { if (!l.shadow) return; const every = [1, 3, 6][i] ?? 6; l.shadow.autoUpdate = every === 1; if (every > 1 && (n % every === i || n < 12)) l.shadow.needsUpdate = true; }); }
const MSAA = q.has('msaa') ? Number(q.get('msaa')) : quality === 'high' ? 4 : 0; setCoverage(MSAA > 1);
const world = await buildPalmares({ renderer, quality, progress }); scene.add(world.group);
// nothing here moves as a whole: settle every matrix once instead of walking the tree each frame
world.group.updateMatrixWorld(true); world.group.traverse((o) => { if (!(o as THREE.Mesh).isMesh && !(o as THREE.Group).isGroup) return; if (o.name.startsWith('gate-leaf') || o.parent?.name === 'gate-leaf') return; o.matrixAutoUpdate = false; });
progress(0.88, 'Clearing the trail'); const collision = new CollisionWorld(scene); collision.rebuild();
const post = buildPost(renderer, scene, camera, { ssr: false, ssrScale: 0.5, bloom: quality === 'low' ? false : 'lean', taa: false, smaa: false, upscale: true, msaa: MSAA, ao: quality !== 'low', aoSamples: 6, screenShafts: quality === 'high' ? { sun: light.sun, reversedDepth: true } : undefined });
const player = new PlayerController(renderer.domElement); player.world = collision; player.camDist = 4.1; player.turnAboutKey = null; player.teleport(world.spawn.position, world.spawn.yaw); scene.add(player.object);
player.water = (x, z) => { const s = world.waterAt(x, z); return s !== null && s - world.heightAt(x, z) > 1.25 ? s : null; };
let body: Character | null = null; progress(0.92, 'Waiting for the walker');
await hero.then((c) => { body = c; player.character = c; player.object.add(c.root); }).catch((e) => console.warn('[palmares] stand-in', e));

// ── resolution follows the GPU ──
const MINH = integrated ? 400 : 540; let resH = integrated && !q.has('fixed') ? 540 : 0; const applyRes = () => { const h = renderer.getDrawingBufferSize(new THREE.Vector2()).y; post.setInternalScale(Math.min(1, (resH || h) / h)); };
const bufH = () => renderer.getDrawingBufferSize(new THREE.Vector2()).y, dyn = q.has('fixed') ? null : new GpuDynamicResolution(renderer, { start: integrated ? Math.min(540, bufH()) : bufH(), min: Math.min(MINH, bufH()), max: bufH(), targetMs: integrated ? 33.3 : 16.7, apply: (h) => { resH = h; applyRes(); } });
const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); dyn?.setBounds(Math.min(MINH, bufH()), bufH(), Math.min(resH || bufH(), bufH())); applyRes(); if (csm?.camera) csm.updateFrustums(); }; addEventListener('resize', resize);

// ── hours, the raid, places ──
const NAME: Record<Hour, string> = { dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' };
const setHour = (h: Hour) => { light.setHour(h); world.setNight(light.night); $('bT').textContent = NAME[h]; };
const setRaid = (on: boolean) => { light.setRaid(on ? 1 : 0); world.setRaid(on); $('bR').textContent = on ? 'After the raid' : 'Before the raid'; };
const go = (id: string) => { const p = world.places.find((a) => a.id === id); if (!p) return; const y = collision.groundAt(p.x, p.z, world.heightAt(p.x, p.z) + (id === 'watch' ? 1 : 1.8), 6) ?? world.heightAt(p.x, p.z); player.teleport(new THREE.Vector3(p.x, y + 0.05, p.z), p.yaw); player.update(0.001, camera); seen = ''; };
let seen = '', placeT = 0, audio: HillAudio | null = null; const found = new Set<string>();
let musicOn = localStorage.getItem('palmares-music') !== 'off'; const setMusic = (on: boolean) => { musicOn = on; localStorage.setItem('palmares-music', on ? 'on' : 'off'); $('bS').textContent = on ? 'Music on' : 'Music off'; audio?.drums.enable(on); };
for (const p of world.places) { const b = document.createElement('button'); b.innerHTML = `${p.name}<small>${p.note}</small>`; b.onclick = () => { go(p.id); $('menu').classList.remove('on'); }; $('menu').append(b); }
const nextHour = () => setHour(HOURS[(HOURS.indexOf(light.hour) + 1) % 4]), menu = () => $('menu').classList.toggle('on');
const leave = () => { location.href = '/games/era-clash/index.html#campaigns'; }; $('bX').onclick = leave; $('bT').onclick = nextHour; $('bR').onclick = () => setRaid(!light.raid); $('bM').onclick = menu; $('bS').onclick = () => setMusic(!musicOn); setMusic(musicOn); document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => b.blur()));
addEventListener('keydown', (e) => { if (e.repeat) return; if (e.code === 'Space') { e.preventDefault(); player.jump(); } if (e.code === 'KeyM') { menu(); document.exitPointerLock?.(); } if (e.code === 'KeyT') nextHour(); if (e.code === 'KeyN') setMusic(!musicOn); if (e.code === 'KeyR') setRaid(!light.raid); });
const wake = () => { if (!audio) { audio = new HillAudio(); audio.drums.enable(musicOn); } audio.resume(); }; document.addEventListener('visibilitychange', () => audio?.mute(document.hidden)); addEventListener('pointerdown', wake); addEventListener('keydown', wake);
// touch: a stick on the left, drag anywhere else to look; a full push runs
{ const st = $('stick'), nub = st.firstElementChild as HTMLElement; let id = -1, lk = -1, lx = 0, ly = 0; addEventListener('touchstart', () => document.body.classList.add('touch'), { once: true, passive: true });
  const mv = (e: PointerEvent) => { const r = st.getBoundingClientRect(); let x = (e.clientX - r.left) / 59 - 1, y = (e.clientY - r.top) / 59 - 1; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } player.stick.set(x, -y); player.stickRun = l > 0.92; nub.style.transform = `translate(${x * 35}px,${y * 35}px)`; };
  st.addEventListener('pointerdown', (e) => { id = e.pointerId; st.setPointerCapture(id); mv(e); }); st.addEventListener('pointermove', (e) => { if (e.pointerId === id) mv(e); }); for (const n of ['pointerup', 'pointercancel']) st.addEventListener(n, () => { id = -1; player.stick.set(0, 0); player.stickRun = false; nub.style.transform = ''; });
  const cv = renderer.domElement; cv.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; lk = t.identifier; lx = t.clientX; ly = t.clientY; }, { passive: true }); cv.addEventListener('touchmove', (e) => { for (const t of e.changedTouches) if (t.identifier === lk) { player.look((t.clientX - lx) * 0.006, (t.clientY - ly) * 0.0045); lx = t.clientX; ly = t.clientY; } }, { passive: true }); }
const padWas: Record<number, boolean> = {}; let padOn = false;
function pad(dt: number) { const p = [...(navigator.getGamepads?.() ?? [])].find((g) => g?.connected); if (!p) return; const z = (v: number) => (Math.abs(v) < 0.16 ? 0 : v), x = z(p.axes[0]), y = z(p.axes[1]); if (x || y || padOn) { player.stick.set(x, -y); player.stickRun = Math.hypot(x, y) > 0.95 || p.buttons[10]?.pressed; padOn = !!(x || y); } if (z(p.axes[2]) || z(p.axes[3])) player.look(z(p.axes[2]) * dt * 2.7, z(p.axes[3]) * dt * 1.8, true); const hit = (i: number) => { const d = !!p.buttons[i]?.pressed, r = d && !padWas[i]; padWas[i] = d; return r; }; if (hit(0)) player.jump(); if (hit(11)) player.recenter(); if (hit(9)) leave(); if (hit(8)) menu(); if (hit(3)) nextHour(); if (hit(2)) setRaid(!light.raid); }

setHour((q.get('hour') as Hour) ?? 'dawn'); if (q.has('raid')) setRaid(true); if (q.get('at')) go(q.get('at')!); resize();
let free: { eye: THREE.Vector3; look: THREE.Vector3; fov: number } | null = null, run: { i: number; t: number; d: number; stuck: number; done: boolean; log: string[] } | null = null, last = performance.now(), frames = 0;
const stat = { ms: 0, cpu: 0 };
function step(dt: number) {
  pad(dt);
  if (run && !run.done) { // the run home, by itself: steer for the trail ahead, as a player would, and time it
    const at = player.object.position; while (run.i < TRAIL.length - 1 && Math.hypot(TRAIL[run.i].x - at.x, TRAIL[run.i].z - at.z) < 4) run.i++; const g = TRAIL[run.i]; player.yaw = Math.atan2(g.x - at.x, g.z - at.z); player.keys.add('KeyW'); player.keys.add('ShiftLeft'); run.t += dt; const v = Math.hypot(player.velocity.x, player.velocity.z); run.d += v * dt; if (v < 1 && run.t > 1) { run.stuck += dt; if (run.log.length < 20) run.log.push(`slow at ${at.x.toFixed(1)},${at.z.toFixed(1)}`); }
    if (run.i >= TRAIL.length - 1 || run.t > 200) { run.done = true; player.keys.clear(); } }
  player.update(dt, camera); body?.mixer.update(dt);
  if (free) { camera.position.copy(free.eye); camera.up.set(0, 1, 0); camera.lookAt(free.look); camera.fov = free.fov; camera.updateProjectionMatrix(); }
  camera.updateMatrixWorld(); const p = player.object.position; light.follow(free ? free.eye.clone().lerp(free.look, 0.15) : p); world.update(dt, camera);
  const at = world.places.filter((a) => Math.hypot(a.x - p.x, a.z - p.z) < a.r).sort((a, b) => a.r - b.r)[0];
  if (at && at.id !== seen) { if (seen !== at.id && !found.has(at.id)) { found.add(at.id); audio?.drums.arrive(); } seen = at.id; $('place').children[0].textContent = at.name; $('place').children[1].textContent = at.note; $('place').classList.add('on'); placeT = 3.6; } if (placeT > 0 && (placeT -= dt) <= 0) $('place').classList.remove('on');
  audio?.update(dt, { x: p.x, z: p.z, fire: light.raid > 0 ? 0.36 / (1 + (Math.max(0, Math.hypot(p.x - VILLAGE.x, p.z - VILLAGE.z) - 28) / 22) ** 2) : 0, river: world.land.riverAt(p.x, p.z), falls: p.distanceTo(world.falls), open: 1 - world.land.canopyAt(p.x, p.z), night: light.night > 0.5, raid: light.raid > 0, speed: Math.hypot(player.velocity.x, player.velocity.z), surface: world.surfaceAt(p.x, p.z) });
}
progress(0.95, 'Bringing up the sun'); step(0.016); await post.warm(scene); post.pipeline.render();
const loop = () => { const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); stat.ms += (now - last - stat.ms) * 0.05; last = now; step(dt); shadowTurn(frames); post.pipeline.render(); dyn?.afterRender(dt); stat.cpu += (performance.now() - now - stat.cpu) * 0.05; frames++; }; renderer.setAnimationLoop(loop);
progress(1, ''); $('load').classList.add('gone');
Object.assign(window, { palmares: { world, player, camera, scene, light, renderer, collision, post, THREE, go, setHour, setRaid, setMusic, get audio() { return audio; }, stat, get frames() { return frames; }, get dyn() { return dyn; },
  view(e: number[] | null, l: number[] = [0, 0, 0], fov = 46) { free = e ? { eye: new THREE.Vector3(...(e as [number, number, number])), look: new THREE.Vector3(...(l as [number, number, number])), fov } : null; player.object.visible = !e; if (!e) { camera.fov = 50; camera.updateProjectionMatrix(); } else { camera.fov = fov; camera.updateProjectionMatrix(); } if (csm?.camera) csm.updateFrustums(); },
  /** Run the trail home without drawing: how long it takes, how far, and where it snags. */
  runHome() { player.teleport(world.spawn.position, 0); run = { i: 0, t: 0, d: 0, stuck: 0, done: false, log: [] }; for (let i = 0; i < 9000 && !run.done; i++) step(1 / 30); const r = run; run = null; return { seconds: +r.t.toFixed(1), metres: Math.round(r.d), slow: +r.stuck.toFixed(1), end: player.object.position.toArray().map((v) => +v.toFixed(1)), log: r.log }; },
  /** GPU cost of the frame, and of the frame without each part (ms, averaged over n draws). */
  async cost(n = 6) { const one = async () => { const Q = (renderer.backend as unknown as { device: GPUDevice }).device.queue, nf = (renderer as unknown as { _nodes: { nodeFrame: { update(): void } } })._nodes.nodeFrame; await Q.onSubmittedWorkDone(); const t = performance.now(); for (let i = 0; i < n; i++) { nf.update(); post.pipeline.render(); } await Q.onSubmittedWorkDone(); return +((performance.now() - t) / n).toFixed(1); }; renderer.setAnimationLoop(null); await one(); const out: Record<string, number> = { all: await one() }; const parts: [string, THREE.Object3D[]][] = [['flora', [world.flora.group]], ['trees', world.flora.group.children.filter((c) => /tree|palm/.test(c.name))], ['turf', [world.grass.group]], ['village', [world.village.group]], ['water', [world.water.group]], ['land', [world.land.group]]]; for (const [k, l] of parts) { const w = l.map((c) => c.visible); l.forEach((c) => (c.visible = false)); await one(); out['-' + k] = await one(); l.forEach((c, i) => (c.visible = w[i])); } const c = light.sun.castShadow; light.sun.shadow.autoUpdate = false; out['-shadowDraw'] = (await one(), await one()); light.sun.shadow.autoUpdate = c; renderer.setAnimationLoop(loop); return { ...out, calls: renderer.info.render.drawCalls, tris: renderer.info.render.triangles, buf: bufH() }; },
  async shot(name: string, w = 1600, h = 900) { const pr = renderer.getPixelRatio(), old = resH; renderer.setPixelRatio(1); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); resH = h; applyRes(); for (let i = 0; i < 6; i++) { step(1 / 60); (renderer as unknown as { _nodes?: { nodeFrame?: { update(): void } } })._nodes?.nodeFrame?.update(); post.pipeline.render(); await new Promise((r) => setTimeout(r, 40)); } step(1 / 60); post.pipeline.render(); const u = renderer.domElement.toDataURL('image/jpeg', 0.9); await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: u }); renderer.setPixelRatio(pr); resH = old; resize(); return u.length; } } });
