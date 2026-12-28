// Turns Apex's cars into their schematics (playkit/render/schematicBake.ts), and shows the effect on a dark floor. Driven by bakeCars.mjs.
import * as THREE from 'three/webgpu';
import { MeshoptSimplifier } from 'meshoptimizer';
import { bakeSchematic, type BakeInput } from '../../../../playkit/render/schematicBake';
import { Schematic, SchematicClock, packSchematic, unpackSchematic } from '../../../../playkit/render/schematic';
import { RACE_OPPONENT_SCAN_IDS, SCAN_SPECS, loadScanOpponentCar } from '../../src/scancar';

const cars = new Map<string, THREE.Group>();
async function car(id: string): Promise<THREE.Group> { let g = cars.get(id); if (!g) { g = await loadScanOpponentCar(id, '#c8102e', 'hero'); cars.set(id, g); } return g; }
async function bake(id: string): Promise<{ b64: string; lines: number; tris: number; ms: number }> {
  const t0 = performance.now(), g = await car(id); g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.updateMatrixWorld(true);
  const tris: number[] = [], v = new THREE.Vector3();
  g.traverseVisible((o) => { const m = o as THREE.Mesh; if (!m.isMesh || (m as unknown as { isSprite?: boolean }).isSprite) return; const p = m.geometry.getAttribute('position'), ix = m.geometry.index, n = ix ? ix.count : p.count, r = m.geometry.drawRange, end = Math.min(n, r.start + r.count); if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); const s = m.geometry.boundingBox!.getSize(new THREE.Vector3()); if (s.y < 0.004) return;     // the contact shadow's flat card
    const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh) : null, M = new THREE.Matrix4(); for (let c = 0; c < (inst?.count ?? 1); c++) { if (inst) { inst.getMatrixAt(c, M); M.premultiply(m.matrixWorld); } else M.copy(m.matrixWorld); for (let i = r.start; i < end; i++) { v.fromBufferAttribute(p as THREE.BufferAttribute, ix ? ix.getX(i) : i).applyMatrix4(M); tris.push(v.x, v.y, v.z); } } });
  const L = (g.userData.wheelLayout ?? {}) as { x?: number[]; y?: number[]; z?: number[]; r?: number[] }, wheels: BakeInput['wheels'] = (L.x ?? []).map((x, k) => ({ x, y: L.y![k], z: L.z![k], r: L.r![k], half: 0.13 }));
  const d = await bakeSchematic({ tris: new Float32Array(tris.slice(0, Math.floor(tris.length / 9) * 9)), wheels }, MeshoptSimplifier as never), buf = new Uint8Array(packSchematic(d)); let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192));
  return { b64: btoa(s), lines: d.lines.length / 6, tris: d.index.length / 3, ms: Math.round(performance.now() - t0) };
}
/** five moments of the effect side by side, on the real car */
async function show(id: string, b64: string): Promise<void> {
  const r = new THREE.WebGPURenderer({ antialias: true }); await r.init(); r.setSize(1920, 1080); r.toneMapping = THREE.ACESFilmicToneMapping; document.body.replaceChildren(r.domElement);
  const sc = new THREE.Scene(); sc.background = new THREE.Color('#0b0e16'); sc.add(new THREE.HemisphereLight('#cfe0ff', '#20242c', 2.4)); const sun = new THREE.DirectionalLight('#fff', 3); sun.position.set(4, 7, 5); sc.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: '#15181f', roughness: 0.9 })); floor.rotation.x = -Math.PI / 2; sc.add(floor);
  const d = unpackSchematic(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer)!, g = await car(id), cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 200), box = document.createElement('div'); void box; r.setClearColor('#0b0e16');
  const moments = [[0.3, 0], [0.7, 0], [1, 0], [1, 0.45], [1, 0.8], [1, 1]] as const; r.autoClear = false;
  for (let pass = 0; pass < 4; pass++) { r.clear(); for (let i = 0; i < 6; i++) { const w = 640, h = 540; r.setViewport((i % 3) * w, Math.floor(i / 3) * h, w, h); r.setScissor((i % 3) * w, Math.floor(i / 3) * h, w, h); r.setScissorTest(true);
    const s = shots[i] ??= new Schematic(d, '#c8102e'); sc.add(s.group); s.set({ phase: moments[i][1] >= 1 ? 'done' : 'held', draw: moments[i][0], sweep: moments[i][1] }, 3.1); if (moments[i][1] > 0) sc.add(g); else g.removeFromParent();
    cam.aspect = w / h; cam.position.set(4.4, 1.9, 6.6); cam.lookAt(0, 0.55, 0); cam.updateProjectionMatrix(); await r.renderAsync(sc, cam); s.group.removeFromParent(); } await new Promise((q) => setTimeout(q, 300)); }
}
const shots: Schematic[] = []; void SchematicClock;
Object.assign(window, { schematics: { ids: () => [...new Set([...RACE_OPPONENT_SCAN_IDS, ...Object.entries(SCAN_SPECS).filter(([, s]) => !(s as { traffic?: boolean }).traffic).map(([k]) => k)])], bake, show } });
