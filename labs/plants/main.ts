// Playkit plants: the test field for playkit/render/plantField.ts. A million places on hills between houses, driven by labs/plants/run.mjs.
import * as THREE from 'three/webgpu';
import { cameraViewMatrix, cos, positionLocal, sin, vec3, fract, dot, screenCoordinate, vec2, float } from 'three/tsl';
import { buildCurvedBladeClusterGeo } from '../../services/realtimeSim/strandFurEngine';
import { PlantField, pickedPlant, SEED } from '../../playkit/render/plantField';
import { Skyline, type Solid } from '../../playkit/render/hiddenBehind';

const W = 1600, H = 900, SQ = 32, HALF = 12, N = 43;                                              // 24 x 24 squares of 43 x 43 places: 1.06 million
const ground = (x: number, z: number): number => 7 * Math.sin(x * 0.031 + 1) * Math.cos(z * 0.027) + 1.5 * Math.sin(x * 0.11) * Math.sin(z * 0.09);
let seedN = 7; const rnd = (): number => (seedN = (seedN * 16807) % 2147483647) / 2147483647;
const solids: Solid[] = Array.from({ length: 26 }, () => { const x = (rnd() - 0.5) * 500, z = (rnd() - 0.5) * 500; return { x, z, hw: 5 + rnd() * 9, hd: 5 + rnd() * 9, rot: rnd() * 3, top: ground(x, z) + 9 + rnd() * 14 }; }).filter((s) => Math.hypot(s.x, s.z) > 30);
const views: Record<string, [number, number, number, number, number]> = { low: [0, 0, 1.6, 0.4, -0.06], valley: [70, -40, 1.4, 2.2, 0.02], hill: [-60, 60, 6, 4.4, -0.12], air: [30, 120, 45, 5.4, -0.45] };   // x, z, height over ground, heading, pitch

async function main(): Promise<void> {
  const r = new THREE.WebGPURenderer({ antialias: false, powerPreference: new URLSearchParams(location.search).has('intel') ? 'low-power' : 'high-performance', trackTimestamp: true } as never); r.setSize(W, H, false); r.domElement.width = W; document.body.append(r.domElement); await r.init(); r.setClearColor(0x9fb8d0);
  const errors: string[] = [], dev = (r.backend as unknown as { device: GPUDevice }).device; dev.addEventListener('uncapturederror', (e) => errors.push((e as GPUUncapturedErrorEvent).error.message.slice(0, 900)));
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(62, W / H, 0.2, 1500); scene.add(new THREE.HemisphereLight(0xffffff, 0x556644, 2)); const sun = new THREE.DirectionalLight(0xfff0d0, 3); sun.position.set(4, 6, 3); scene.add(sun);
  { const g = new THREE.PlaneGeometry(800, 800, 640, 640).rotateX(-Math.PI / 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), p.getZ(i))); g.computeVertexNormals(); scene.add(new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ color: 0x4a5a30 }))); }
  for (const s of solids) { const m = new THREE.Mesh(new THREE.BoxGeometry(s.hw * 2, 40, s.hd * 2), new THREE.MeshStandardNodeMaterial({ color: 0xa08870 })); m.position.set(s.x, s.top - 20, s.z); m.rotation.y = s.rot; scene.add(m); }
  const field = new PlantField(r, { square: SQ, ground }), look = (): THREE.MeshStandardNodeMaterial => {
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.7 }), p = pickedPlant(), c = cos(p.turn), s = sin(p.turn), v = positionLocal.mul(vec3(2.4, 1, 2.4)).mul(p.size);
    m.positionNode = vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))).add(p.pos); m.colorNode = p.tint; m.normalNode = vec3(0, 1, 0).transformDirection(cameraViewMatrix) as never;
    m.opacityNode = p.fade.greaterThan(0.995).select(float(1), fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))))).lessThanEqual(p.fade).select(float(1), float(0))); return m;
  };
  const kind = { name: 'grass', material: look(), many: 10, thin: [14, 60] as [number, number], patch: SQ / N / 2, tall: 1.2, wide: 0.75, fade: new THREE.Vector4(-1, 0, 220, 290), places: N * N, room: 520000,
    shapes: [{ geometry: buildCurvedBladeClusterGeo(9, 3, true), upTo: 14 }, { geometry: buildCurvedBladeClusterGeo(5, 2, true), upTo: 34 }, { geometry: buildCurvedBladeClusterGeo(3, 1), upTo: 1e9 }] };
  scene.add(field.add(kind)); const all: Float32Array[] = []; let places = 0;
  for (let i = -HALF; i < HALF; i++) for (let j = -HALF; j < HALF; j++) {
    const a = new Float32Array(N * N * SEED); let n = 0; const step = SQ / N;
    for (let k = 0; k < N * N; k++) { const x = i * SQ + ((k % N) + rnd()) * step, z = j * SQ + (Math.floor(k / N) + rnd()) * step, y = ground(x, z); a.set([x, y - 0.02, z, rnd() * 6.28, 0.12 + rnd() * 0.14, 0.2 + rnd() * 0.15, 0.36 + rnd() * 0.15, 0.1, (ground(x + 1, z) - y), (ground(x, z + 1) - y), rnd() < 0.05 ? 0.2 : 1, 0], n++ * SEED); }
    field.put('grass', (i + 100) * 1000 + j + 100, i * SQ, j * SQ, a); all.push(a); places += n;
  }
  const ring = new Skyline(); let looks = 0;
  const stand = (v: string): void => { const [x, z, up, way, pitch] = views[v]; cam.position.set(x, ground(x, z) + up, z); cam.rotation.set(pitch, way, 0, 'YXZ'); cam.updateMatrixWorld(); ring.look(solids, x + 1.2, cam.position.y + 0.5, z - 1.2, 2.5, 700); looks++; };   // (the ring made a step aside, as in a game)
  const step = (): void => { field.update(cam, { ring, looks }); r.render(scene, cam); }, rt = new THREE.RenderTarget(W, H, { depthBuffer: true });

  // the same rules, worked out here (WGSL in plantField.ts)
  const mixed = (h: number): number => { h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b); return (h ^ (h >>> 16)) >>> 0; }, F = new Float32Array(1), U = new Uint32Array(F.buffer), bits = (x: number): number => { F[0] = x; return U[0]; }, fr = Math.fround;
  const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const expected = (hide: boolean): Map<string, number> => {
    const out = new Map<string, number>(), fr3 = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem), e = cam.position, ball = new THREE.Sphere(), K = kind, h5 = (x: number, z: number): number => { const i = Math.floor(x / 5), j = Math.floor(z / 5); return Math.min(...[0, 1, 2, 3].map((q) => ground((i + (q & 1)) * 5, (j + (q >> 1)) * 5))); };
    for (const a of all) for (let i = 0; i < a.length; i += SEED) {
      const [x, y, z, , size] = a.subarray(i, i + 5), gx = a[i + 8], gz = a[i + 9], away = Math.hypot(x - e.x, z - e.z), pr = K.patch * a[i + 10], rad = pr + K.wide * size * 1.2, tall = K.tall * size * 1.2 + pr * Math.max(Math.abs(gx), Math.abs(gz)), top = y + tall;
      if (away - rad > K.fade.w || !fr3.intersectsSphere(ball.set(ball.center.set(x, y + tall / 2, z), Math.hypot(rad, tall)))) continue;
      if (hide) { if (ring.hides(x - rad, z - rad, x + rad, z + rad, top)) continue; if (away >= 14 && away <= 308) { const n = Math.min(20, Math.ceil(away / 6)); let over = false; for (let q = 1; q < n && !over; q++) { const t = q / n; over = h5(x + (e.x - x) * t, z + (e.z - z) * t) - 0.7 > top + (e.y - top) * t; } if (over) continue; } }
      for (let k = 0; k < K.many; k++) {
        let s = mixed((bits(x) ^ mixed((bits(z) + Math.imul(k, 7919)) >>> 0)) >>> 0); const next = (): number => (s = mixed((s + 0x9e3779b9) >>> 0), (s >>> 8) / 16777216), luck = next(); let px = x, pz = z; if (k) { px = fr(x + (next() * 2 - 1) * pr); pz = fr(z + (next() * 2 - 1) * pr); }
        const d = Math.hypot(px - e.x, pz - e.z), n = 10 + (1 - 10) * smooth(K.thin[0], K.thin[1], d), keep = k ? Math.min(1, Math.max(0, (n - k - luck) * 5)) : 1, fade = keep * (1 - smooth(K.fade.z, K.fade.w, d)); if (fade > 0.004) out.set(px.toFixed(2) + ' ' + pz.toFixed(2), fade);
      }
    }
    return out;
  };
  const picked = async (): Promise<{ map: Map<string, number>; steps: number[] }> => { const { plants, steps } = await field.read('grass'), map = new Map<string, number>(); for (let i = 0; i < plants.length; i += 8) map.set(plants[i].toFixed(2) + ' ' + plants[i + 2].toFixed(2), (plants[i + 3] % 1) / 0.998); return { map, steps }; };
  const lab = {
    ready: true, errors, places, card: (dev as unknown as { adapterInfo?: GPUAdapterInfo }).adapterInfo?.description ?? '',
    async agree(v: string): Promise<unknown> { stand(v); field.buildings = field.hills = true; field.update(cam, { ring, looks }); const { map, steps } = await picked(), want = expected(true), open = expected(false).size; let missing = 0, extra = 0, fade = 0; for (const [k, f] of want) { const g = map.get(k); if (g === undefined) missing++; else if (Math.abs(g - f) > 0.03) fade++; } for (const k of map.keys()) if (!want.has(k)) extra++; return { card: map.size, here: want.size, missing, extra, fadeOff: fade, hidden: open - want.size, steps }; },
    async same(v: string): Promise<unknown> { stand(v); const shot = async (on: boolean): Promise<Uint8Array> => { field.buildings = field.hills = on; r.setRenderTarget(rt); step(); step(); const a = await r.readRenderTargetPixelsAsync(rt, 0, 0, W, H) as unknown as Uint8Array; r.setRenderTarget(null); return a.slice(); }, n = (a: Uint8Array, b: Uint8Array): number => { let c = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 9) c++; return c; }; const a = await shot(false), b = await shot(true), c = await shot(false); return { differ: n(a, b), noise: n(a, c), of: W * H }; },
    async time(v: string, many: number): Promise<unknown> {
      stand(v); field.buildings = field.hills = true; field.amount = (many - 1) / 9; const wait = (): Promise<void> => dev.queue.onSubmittedWorkDone() as Promise<void>, run = async (f: () => void, n: number): Promise<number> => { await wait(); const t = performance.now(); for (let i = 0; i < n; i++) f(); await wait(); return (performance.now() - t) / n; }, md = (a: number[]): number => +a.sort((x, y) => x - y)[a.length >> 1].toFixed(2), P: number[] = [], A: number[] = [], B: number[] = [];
      for (let i = 0; i < 7; i++) { P.push(await run(() => field.update(cam, { ring, looks }), 30)); A.push(await run(step, 12)); field.enabled = false; field.update(cam); B.push(await run(() => r.render(scene, cam), 12)); field.enabled = true; }
      field.update(cam, { ring, looks }); const { steps } = await picked(); field.amount = 1; return { pickMs: md(P), frameMs: md(A), withoutPlantsMs: md(B), gameThreadMs: +field.stats.ms.toFixed(3), plants: steps.reduce((x, y) => x + y, 0), steps };
    },
    async shot(v: string): Promise<string> { stand(v); field.buildings = field.hills = true; step(); step(); return r.domElement.toDataURL('image/png'); },
  };
  for (let i = 0; i < 400 && !field.live && !field.failed; i++) await new Promise((z) => setTimeout(z, 25)); if (!field.live) throw new Error('the program was not built: ' + errors.join('\n')); (window as never as { lab: unknown }).lab = lab;
}
main().catch((e) => { (window as never as { labError: string }).labError = String((e as Error)?.stack ?? e); });
