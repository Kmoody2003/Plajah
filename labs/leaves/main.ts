// Playkit leaves: playkit/render/leafLight.ts against numbers, driven by labs/leaves/run.mjs. One flat leaf, one light, black all round.
import * as THREE from 'three/webgpu';
import { uniform, vec3 } from 'three/tsl';
import { leafLightAmount, leafThrough, lightAsLeaf } from '../../playkit/render/leafLight';
async function main(): Promise<void> {
  const S = 64, r = new THREE.WebGPURenderer({ antialias: false } as never); r.setSize(S, S, false); r.shadowMap.enabled = true; r.toneMapping = THREE.NoToneMapping; await r.init(); document.body.append(r.domElement);
  const errors: string[] = []; (r.backend as unknown as { device: GPUDevice }).device.addEventListener('uncapturederror', (e) => errors.push((e as GPUUncapturedErrorEvent).error.message.slice(0, 600)));
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(20, 1, 0.1, 100); cam.position.set(0, 0, 6);
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI), dir = uniform(new THREE.Vector3(0, 0, 1)), COL: [number, number, number] = [0.06, 0.12, 0.04], thick = uniform(1), vein = uniform(0);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 40 }); sun.shadow.normalBias = 0.3; sun.shadow.bias = -0.0012; scene.add(sun, sun.target);
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 1, metalness: 0 }); mat.colorNode = vec3(...COL); lightAsLeaf(mat, { colour: vec3(...COL), thick, vein, sun: dir });
  const leaf = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), mat); leaf.castShadow = leaf.receiveShadow = true; scene.add(leaf);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 0.3), new THREE.MeshStandardNodeMaterial({ color: 0 })); wall.castShadow = true; wall.visible = false; scene.add(wall);
  const rt = new THREE.RenderTarget(S, S, { type: THREE.FloatType });
  const see = async (from: [number, number, number]): Promise<number[]> => { const d = new THREE.Vector3(...from).normalize(); dir.value.copy(d); sun.position.copy(d).multiplyScalar(12); wall.position.copy(d).multiplyScalar(3); r.setRenderTarget(rt); for (let i = 0; i < 2; i++) { (r as unknown as { _nodes: { nodeFrame: { update(): void } } })._nodes.nodeFrame.update(); r.render(scene, cam); } r.setRenderTarget(null); const a = await r.readRenderTargetPixelsAsync(rt, S / 2, S / 2, 1, 1); return [a[0], a[1], a[2]].map((x) => +(x as number).toFixed(4)); };
  const out: Record<string, unknown> = {};
  const front = await see([0, 0, 1]), back = await see([0, 0, -1]), slant = await see([0.9, 0, -0.436]); wall.visible = true; const shade = await see([0, 0, -1]); wall.visible = false;
  thick.value = 2.2; const needle = await see([0, 0, -1]); thick.value = 1; vein.value = 1; const onVein = await see([0, 0, -1]); vein.value = 0; leafLightAmount.value = 0; const off = await see([0, 0, -1]), offFront = await see([0, 0, 1]); leafLightAmount.value = 1;
  const want = leafThrough(COL).map((x) => +(x * 1.6).toFixed(4));
  Object.assign(out, { front, back, want, slant, shade, needle, onVein, off, offFront, errors });
  const near = (a: number[], b: number[], e: number): boolean => a.every((x, i) => Math.abs(x - b[i]) <= e);
  out.checks = { 'light comes through as worked out': near(back, want, 0.003), 'none in a wall\'s shade': Math.max(...shade) < 0.001, 'none when lit from the front': near(front, offFront, 1e-4), 'none without the model': Math.max(...off) < 0.001, 'yellower than the leaf': back[0] / back[2] > front[0] / front[2] && back[1] / back[2] > front[1] / front[2], 'a slanting light less': slant[1] < back[1] * 0.5 && slant[1] > 0.01, 'a needle shuts': needle[1] < back[1] * 0.25, 'a vein is darker': onVein[1] < back[1] * 0.4, 'no errors': !errors.length };
  (window as never as { lab: unknown }).lab = out;
}
main().catch((e) => { (window as never as { labError: string }).labError = String((e as Error)?.stack ?? e); });
