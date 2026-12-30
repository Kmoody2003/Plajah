// One 3D stage for every live simulation: Playkit's finish and surfaces, and the Plajah renderer for everything that stands still.
import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPlaykitPostPipeline, type PlaykitPostHandle } from '../../../playkit/render/unifiedPost';
import { createPlajahScenery, type PlajahScenery } from '../../../playkit/render/plajahScenery';
import type { Shape, Tick } from '../../../services/build/sims/live';
import type { Settings, SimId } from '../../../services/build/sims/catalog';
import { buildRig, type Rig } from './rigs';

export interface Stage { show(id: SimId, shape: Shape): void; /** a scene made elsewhere; `id` tells whether to keep the view */ showRig(id: string, make: () => Rig): void; /** what is under a point of the view, 0 to 1 from the top left, among the moving things */ under(x: number, y: number): THREE.Intersection | null; tick(t: Tick, s: Settings): void; render(dt: number): void; turn(dx: number, dy: number): void; zoom(k: number): void; size(): void; info(): { webgpu: boolean; plajah: number; refused?: Record<string, number>; waiting?: number; draws: number; fps: number; scale: number }; dispose(): void }
export async function openStage(el: HTMLElement, onLost: () => void): Promise<Stage> {
  const phone = Math.min(innerWidth, innerHeight) < 620 || (navigator.maxTouchPoints > 1 && innerWidth < 900), make = async (forceWebGL: boolean) => { const r = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance', forceWebGL }); await r.init(); return r; };
  let R: THREE.WebGPURenderer; try { R = await make(false); } catch { R = await make(true); } const gpu = !!(R.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend;
  let scale = Math.min(devicePixelRatio || 1, phone ? 1.5 : 2), rig: Rig | null = null, post: PlaykitPostHandle | null = null, pj: PlajahScenery | null = null, frames = 0, loaded = false, scene = new THREE.Scene(), gone = false, yaw = 0, pitch = 0, dist = 10, avg = 16, slowFor = 0, lastAt = 0, env: THREE.RenderTarget | null = null;
  R.setPixelRatio(scale); R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 0.82; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.domElement.style.cssText = 'width:100%;height:100%;display:block'; R.domElement.setAttribute('aria-hidden', 'true'); el.appendChild(R.domElement); (R as unknown as { onDeviceLost?: () => void }).onDeviceLost = () => { if (!gone) onLost(); };
  const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 4000), pmrem = new THREE.PMREMGenerator(R);
  const size = () => { const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight); R.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < h ? 48 : 36; cam.updateProjectionMatrix(); };
  const clear = () => { scene.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const a = m.material; for (const x of Array.isArray(a) ? a : a ? [a] : []) x.dispose(); }); env?.dispose(); env = null; rig = null; post = null; pj = null; scene = new THREE.Scene(); };
  const aim = () => { if (!rig) return; const v = rig.view, k = cam.aspect < 1 ? 1.25 : cam.aspect < 1.4 ? 1.1 : 1, d = dist * k; cam.position.set(v.at[0] + Math.sin(yaw) * Math.cos(pitch) * d, Math.max(rig.outdoors ? -5 : 0.3, v.at[1] + Math.sin(pitch) * d), v.at[2] + Math.cos(yaw) * Math.cos(pitch) * d); cam.lookAt(...v.at); };
  size();
  return {
    size, turn(dx, dy) { yaw -= dx; pitch = Math.max(-0.12, Math.min(1.35, pitch + dy)); }, zoom(k) { if (rig) dist = Math.max(rig.view.min ?? rig.view.dist * 0.3, Math.min(rig.view.max ?? rig.view.dist * 2, dist * k)); },
    under(x, y) { if (!rig) return null; aim(); cam.updateMatrixWorld(); const c = new THREE.Raycaster(); c.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), cam); return c.intersectObject(rig.moving, true).find(h => !h.object.userData.through) ?? null; },
    show(id, shape) { this.showRig(id, () => buildRig(id, shape)); },
    showRig(id, make) {
      const same = rig && (scene.userData.id === id), keep = [yaw, pitch, dist / (rig?.view.dist ?? 1)]; clear(); rig = make(); const me = rig; scene.userData.id = id; loaded = false; frames = 0; avg = 16; slowFor = 0; void me.ready.then(() => { if (rig === me) { loaded = true; frames = 0; } });
      ({ yaw, pitch, dist } = me.view); if (same) { yaw = keep[0]; pitch = keep[1]; dist = me.view.dist * keep[2]; }
      const dir = new THREE.Vector3(...(me.outdoors ? [0.62, 0.52, 0.58] : [0.45, 0.8, 0.5])).normalize(), sun = new THREE.DirectionalLight(me.outdoors ? '#ffe9c9' : '#fff1de', me.outdoors ? 3 : 2.5), hemi = new THREE.HemisphereLight(me.outdoors ? '#bcd6f2' : '#cfd3ff', me.outdoors ? '#5d5a45' : '#3b3440', me.outdoors ? 0.18 : 0.35), r = me.reach, sh = sun.shadow;
      sun.position.copy(dir).multiplyScalar(r * 3).add(new THREE.Vector3(...me.view.at)); sun.target.position.set(...me.view.at); sun.castShadow = true; sh.mapSize.setScalar(phone ? 1024 : 2048); Object.assign(sh.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: r * 6 }); sh.camera.updateProjectionMatrix(); sh.bias = -0.0004; sh.normalBias = r / 900; sh.radius = 3; scene.add(sun, sun.target, hemi, me.fixed, me.moving);
      if (me.outdoors) { const sky = (clouds: number, disc: number) => { const k = new SkyMesh(); k.scale.setScalar(3000); k.turbidity.value = 3.2; k.rayleigh.value = 1.1; k.mieCoefficient.value = 0.005; k.mieDirectionalG.value = 0.85; k.sunPosition.value.copy(dir); k.cloudCoverage.value = clouds; k.showSunDisc.value = disc; (k.material as unknown as { fog: boolean }).fog = false; return k; }; const e = new THREE.Scene(); e.add(sky(0, 0)); env = pmrem.fromScene(e, 0, 0.1, 9000); const k = sky(0.42, 1); k.frustumCulled = false; scene.add(k); scene.environment = env.texture; scene.environmentIntensity = 0.16; scene.fog = new THREE.Fog('#a9bccb', me.view.dist * 2.2, me.view.dist * 14); }
      else { env = pmrem.fromScene(new RoomEnvironment(), 0.03); scene.environment = env.texture; scene.environmentIntensity = 0.9; scene.background = new THREE.Color('#2b2831'); }
      scene.userData.lights = { sun, hemi }; post = createPlaykitPostPipeline(R, scene, cam, { ao: !phone && gpu, bloom: 'lean', lut: false, fxaa: true }); aim();
    },
    tick(t, s) { rig?.draw(t, 1 / 60, s); },
    render(dt) {
      if (!rig || gone) return; frames++; aim();
      // Playkit's pictures are on the card after a few frames; then the Plajah renderer takes whatever stands still.
      if (gpu && loaded && !pj && frames === 24) try { const l = scene.userData.lights as { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight }; pj = createPlajahScenery({ renderer: R, scene, ...l, pictureSize: phone ? 512 : 1024 }); pj.take(rig.fixed); } catch (e) { console.warn('[sims] the scenery stays with three', e); }
      pj?.update(); if (post) post.render(); else R.render(scene, cam);
      // A gap this long means the tab is in the background, not that the picture is slow.
      const at = performance.now(), gap = at - lastAt; lastAt = at; if (gap > 300) return;
      avg += (Math.min(100, dt * 1000) - avg) * 0.05; slowFor = avg > 21 && frames > 150 && loaded ? slowFor + 1 : 0; if (slowFor > 90 && scale > 0.8) { scale *= 0.82; slowFor = 0; avg = 16; R.setPixelRatio(scale); size(); }
    },
    info: () => ({ webgpu: gpu, plajah: pj?.stats.taken ?? 0, refused: pj?.stats.refused, waiting: pj?.stats.waiting, draws: R.info.render.drawCalls, fps: 1000 / avg, scale }),
    dispose() { gone = true; clear(); pmrem.dispose(); R.dispose(); R.domElement.remove(); },
  };
}
