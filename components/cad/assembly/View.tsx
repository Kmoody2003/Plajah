// The 3D view of an assembly. Every shape is sent to the graphics card once and drawn wherever it is used, so hundreds
// of the same screw cost one draw. Z is up, millimetres.

import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bodiesOf, reach } from '../../../services/cad/asm/assembly';
import { type V3, matrix, unit } from '../../../services/cad/asm/math';
import { mechById, mechDefaults } from '../../../services/mech/parts';
import { withThread } from '../../../services/mech/thread';
import type { Assembly, Body, Item, Point, Shape } from '../../../services/cad/asm/types';

export interface Hit { item: string; body: Body; triangle: number; world: V3 }
export interface Mark { at: V3; z: V3; d?: number; tone: 'one' | 'two' | 'hover' }
export type Side = 'iso' | 'top' | 'front' | 'side';

const shapes = new WeakMap<Body, THREE.BufferGeometry>();
function geometryOf(b: Body): THREE.BufferGeometry { let g = shapes.get(b); if (!g) { const raw = new THREE.BufferGeometry(); raw.setAttribute('position', new THREE.BufferAttribute(b.positions, 3)); raw.setIndex(new THREE.BufferAttribute(b.indices, 1)); g = toCreasedNormals(raw, 0.55); g.computeBoundingSphere(); shapes.set(b, g); } return g; }

const threads = new WeakMap<Shape, Body[] | null>();
/** The picture of a screw with its thread cut, or null for anything else. */
export function threaded(s: Shape): Body[] | null { let b = threads.get(s); if (b === undefined) { const p = s.kind === 'lib' ? mechById(s.part) : undefined, t = p && s.kind === 'lib' ? withThread(p, { ...mechDefaults(p), ...s.params }) : null; b = t && t.map(x => ({ name: x.name, color: x.color, positions: Float32Array.from(x.solid.positions), indices: Uint32Array.from(x.solid.indices) })); threads.set(s, b); } return b; }
/** All uses of one body of one shape. */
function Copies({ body, items, shift, colour, see, on, only }: { body: Body; items: Item[]; shift: Map<string, V3> | null; colour: (i: Item, base: string) => string; see: boolean; on: Handlers; /** There to be pointed at, or there to be looked at. */ only?: 'touch' | 'look' }) {
  const ref = useRef<THREE.InstancedMesh>(null), geo = useMemo(() => geometryOf(body), [body]), invalidate = useThree(s => s.invalidate), room = Math.max(4, 2 ** Math.ceil(Math.log2(items.length + 1)));
  useEffect(() => { const m = ref.current; if (!m) return; const M = new THREE.Matrix4(), c = new THREE.Color(); m.count = items.length; items.forEach((it, i) => { M.fromArray(matrix(it.pose)); const s = shift?.get(it.id); if (s) { M.elements[12] += s[0]; M.elements[13] += s[1]; M.elements[14] += s[2]; } m.setMatrixAt(i, M); m.setColorAt(i, c.set(colour(it, body.color))); }); m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.computeBoundingSphere(); m.computeBoundingBox(); invalidate(); });
  const hit = (e: ThreeEvent<PointerEvent | MouseEvent>): Hit | null => (e.instanceId === undefined || e.faceIndex == null || !items[e.instanceId] ? null : { item: items[e.instanceId].id, body, triangle: e.faceIndex, world: e.point.toArray() as V3 });
  return <instancedMesh key={room} ref={ref} args={[geo, undefined, room]} {...(only === 'look' ? { raycast: () => null } : {})} onPointerDown={e => { const h = hit(e); if (h) { e.stopPropagation(); on.down(h, e); } }} onPointerMove={e => { const h = hit(e); if (h) { e.stopPropagation(); on.over(h); } }} onPointerOut={() => on.over(null)} onClick={e => { const h = hit(e); if (h && e.delta < 6) { e.stopPropagation(); on.tap(h); } }}><meshStandardMaterial visible={only !== 'touch'} roughness={0.42} metalness={0.25} transparent={see} opacity={see ? 0.45 : 1}/></instancedMesh>;
}
interface Handlers { down: (h: Hit, e: ThreeEvent<PointerEvent>) => void; over: (h: Hit | null) => void; tap: (h: Hit) => void }

/** A ring and a short arrow where parts will meet. */
function Spot({ mark, size }: { mark: Mark; size: number }) {
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...unit(mark.z))), [mark.z]), r = Math.max(size * 0.012, (mark.d ?? 0) / 2), t = size * 0.0028, c = { one: '#ff8c00', two: '#00b8d4', hover: '#d0bcff' }[mark.tone], mat = <meshBasicMaterial color={c} depthTest={false} transparent opacity={0.95}/>;
  return <group position={mark.at} quaternion={q} renderOrder={20}><mesh renderOrder={20} raycast={() => null}><torusGeometry args={[r, t, 8, 40]}/>{mat}</mesh><mesh renderOrder={20} raycast={() => null} position={[0, 0, size * 0.03]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[t, t, size * 0.06, 8]}/>{mat}</mesh><mesh renderOrder={20} raycast={() => null} position={[0, 0, size * 0.066]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[t * 3, size * 0.02, 12]}/>{mat}</mesh></group>;
}
const LOOK: Record<Side, V3> = { iso: [1, -1.25, 0.85], top: [0, -0.001, 1], front: [0, -1, 0], side: [1, 0, 0] };
function Rig({ box, side, nonce }: { box: [V3, V3]; side: Side; nonce: number }) {
  const { camera, controls, invalidate, size } = useThree(s => ({ camera: s.camera as THREE.PerspectiveCamera, controls: s.controls as unknown as { target: THREE.Vector3; update: () => void } | null, invalidate: s.invalidate, size: s.size })), now = useRef(box); now.current = box;
  useEffect(() => { const [lo, hi] = now.current, mid = new THREE.Vector3(...lo).add(new THREE.Vector3(...hi)).multiplyScalar(0.5), r = Math.max(10, new THREE.Vector3(...hi).sub(new THREE.Vector3(...lo)).length() / 2), half = Math.min(1, camera.aspect) * Math.tan(camera.fov * Math.PI / 360); camera.position.copy(mid).add(new THREE.Vector3(...LOOK[side]).normalize().multiplyScalar(r / half * 1.2)); camera.near = r / 200; camera.far = r * 200; camera.up.set(0, 0, 1); camera.updateProjectionMatrix(); controls?.target.copy(mid); controls?.update(); invalidate(); }, [side, nonce, camera, controls, invalidate, size.width > size.height]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
const stepFor = (v: number) => { const p = 10 ** Math.floor(Math.log10(v)); return v / p < 2 ? p : v / p < 5 ? 2 * p : 5 * p; };

export interface ViewProps {
  asm: Assembly; shift: Map<string, V3> | null; chosen: string | null; bad: Set<string>; marks: Mark[]; side: Side; nonce: number; picking: boolean; light: boolean; /** Draw screw threads. */ threads?: boolean;
  canDrag: (item: string) => boolean; onTap: (h: Hit | null) => void; onHover: (h: Hit | null) => void; onDrag: (item: string, local: V3, to: V3, phase: 'start' | 'move' | 'end') => void;
}
export default function View(p: ViewProps) {
  const { asm } = p, defs = useMemo(() => asm.defs.map(d => ({ d, bodies: bodiesOf(d.shape) })), [asm.defs]), box = useMemo(() => reach(asm), [asm]), size = Math.max(20, Math.hypot(box[1][0] - box[0][0], box[1][1] - box[0][1], box[1][2] - box[0][2])), live = useRef(p); live.current = p;
  // The floor stays put while things move.
  const floor = useMemo(() => ({ z: box[0][2], size, cell: stepFor(size / 12) }), [asm.items.length, p.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const grab = useRef<{ item: string; plane: THREE.Plane; local: V3; moved: boolean; x: number; y: number } | null>(null), three = useRef<{ camera: THREE.Camera; el: HTMLElement; controls: () => { enabled: boolean } | null } | null>(null);
  const on = useMemo<Handlers>(() => ({
    tap: h => live.current.onTap(h), over: h => { if (!grab.current) live.current.onHover(h); },
    down: (h, e) => { const q = live.current; if (q.picking || !q.canDrag(h.item) || e.button) return; const t = three.current!, it = q.asm.items.find(i => i.id === h.item)!, n = new THREE.Vector3(); t.camera.getWorldDirection(n); const inv = new THREE.Matrix4().fromArray(matrix(it.pose)).invert(); grab.current = { item: h.item, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(...h.world)), local: new THREE.Vector3(...h.world).applyMatrix4(inv).toArray() as V3, moved: false, x: e.clientX, y: e.clientY }; const c = t.controls(); if (c) c.enabled = false; },
  }), []);
  useEffect(() => {
    const ray = new THREE.Raycaster(), at = new THREE.Vector2(), to = new THREE.Vector3(); let next: PointerEvent | null = null, frame = 0;
    const go = () => { frame = 0; const g = grab.current, t = three.current, e = next; if (!g || !t || !e) return; const r = t.el.getBoundingClientRect(); at.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(at, t.camera); if (ray.ray.intersectPlane(g.plane, to)) live.current.onDrag(g.item, g.local, to.toArray() as V3, 'move'); };
    const move = (e: PointerEvent) => { const g = grab.current; if (!g) return; if (!g.moved) { if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return; g.moved = true; live.current.onDrag(g.item, g.local, [0, 0, 0], 'start'); } next = e; if (!frame) frame = requestAnimationFrame(go); };
    const up = () => { const g = grab.current; if (!g) return; grab.current = null; cancelAnimationFrame(frame); frame = 0; const c = three.current?.controls(); if (c) c.enabled = true; if (g.moved) live.current.onDrag(g.item, g.local, [0, 0, 0], 'end'); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); return () => { cancelAnimationFrame(frame); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);
  const colour = (i: Item, base: string) => (p.bad.has(i.id) ? '#ff4d4f' : p.chosen === i.id ? '#ffb347' : base);
  return <Canvas frameloop="demand" dpr={[1, 1.75]} role="img" aria-label={`3D view of ${asm.name}: ${asm.items.length} parts`} data-testid="asm-canvas" camera={{ fov: 38, up: [0, 0, 1], position: [200, -250, 170], near: 1, far: 20000 }} gl={{ antialias: true, preserveDrawingBuffer: true }} style={{ position: 'absolute', inset: 0, touchAction: 'none', cursor: p.picking ? 'crosshair' : 'default' }} onPointerMissed={() => p.onTap(null)}>
    <hemisphereLight args={['#ffffff', p.light ? '#b9b2c9' : '#4a4460', 1.5]}/><directionalLight position={[2, -3, 5]} intensity={1.9}/><directionalLight position={[-3, 2, 1]} intensity={0.6}/>
    {defs.map(({ d, bodies }) => { const items = asm.items.filter(i => i.def === d.id && !i.hidden); const drawn = p.threads ? threaded(d.shape) : null; return [...bodies.map((b, k) => <Copies key={`${d.id}-${k}`} body={b} items={items} shift={p.shift} colour={colour} see={false} on={on} only={drawn ? 'touch' : undefined}/>), ...(drawn ?? []).map((b, k) => <Copies key={`${d.id}-t${k}`} body={b} items={items} shift={p.shift} colour={colour} see={false} on={on} only="look"/>)]; })}
    {p.marks.map((m, i) => <Spot key={i} mark={m} size={size}/>)}
    <Grid position={[0, 0, floor.z - floor.size * 0.001]} rotation={[Math.PI / 2, 0, 0]} args={[floor.size * 6, floor.size * 6]} cellSize={floor.cell} sectionSize={floor.cell * 5} cellColor={p.light ? '#cfc9dc' : '#2f2b40'} sectionColor={p.light ? '#a9a1bd' : '#47425f'} fadeDistance={floor.size * 7} fadeStrength={1.5} side={THREE.DoubleSide}/>
    <OrbitControls makeDefault enableDamping={false}/><Rig box={box} side={p.side} nonce={p.nonce}/><Reach to={three}/>
  </Canvas>;
}
function Reach({ to }: { to: React.MutableRefObject<{ camera: THREE.Camera; el: HTMLElement; controls: () => { enabled: boolean } | null } | null> }) { const get = useThree(s => s.get), camera = useThree(s => s.camera), gl = useThree(s => s.gl); useEffect(() => { to.current = { camera, el: gl.domElement, controls: () => get().controls as unknown as { enabled: boolean } | null }; return () => { to.current = null; }; }, [to, camera, gl, get]); return null; }
export const markOf = (item: Item, p: Point, tone: Mark['tone']): Mark => { const m = new THREE.Matrix4().fromArray(matrix(item.pose)), at = new THREE.Vector3(...p.p).applyMatrix4(m), z = new THREE.Vector3(...p.z).transformDirection(m); return { at: at.toArray() as V3, z: z.toArray() as V3, d: p.d, tone }; };
