/**
 * 3D walkthrough of the plan (react-three-fiber). Plan (x, y) ft → world (x, 0, y). Chairs are instanced, so a
 * 1,000-seat ballroom stays smooth. `onReady` hands back a snapshot function: the decorator sends that to-scale
 * render as the reference image, so AI decor keeps the real layout.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { fixture } from '../../services/floorPlan/fixtures';
import { openingFrame, venueBox } from '../../services/floorPlan/geometry';
import { chairPositions, itemFill } from '../../services/floorPlan/export';
import { linenFor, fabric } from '../../services/floorPlan/fabrics';
import type { FloorPlan, PlacedItem, Room } from '../../services/floorPlan/model';

export type Snapshot = (w?: number) => string;
/** Binary glTF of the scene (walls, floor, furniture, chairs) in feet — Blender, Unreal, Vectorworks, AR viewers. */
export type GlbExport = () => Promise<Blob>;

function Walls({ room }: { room: Room }) {
  const segs = useMemo(() => {
    const out: { x: number; z: number; len: number; ang: number }[] = [];
    const n = room.polygon.length;
    for (let i = 0; i < n; i++) {
      const a = room.polygon[i], b = room.polygon[(i + 1) % n];
      const L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      // Cut openings out of the wall run.
      const cuts = room.openings.filter(o => o.wall === i && o.kind !== 'WINDOW').map(o => [o.offset - o.width / 2, o.offset + o.width / 2]).sort((p, q) => p[0] - q[0]);
      let t = 0;
      for (const [s, e] of [...cuts, [L, L]]) {
        if (s - t > 0.05) out.push({ x: a.x + ux * (t + s) / 2, z: a.y + uy * (t + s) / 2, len: s - t, ang: Math.atan2(uy, ux) });
        t = Math.max(t, e);
      }
    }
    return out;
  }, [room]);
  const h = Math.min(room.ceilingFt, 12);
  return <>{segs.map((s, k) => (
    <mesh key={k} position={[s.x, h / 2, s.z]} rotation={[0, -s.ang, 0]}>
      <boxGeometry args={[s.len, h, 0.5]} />
      <meshStandardMaterial color="#e9e4dc" roughness={0.9} transparent opacity={0.92} />
    </mesh>
  ))}</>;
}

function Floor({ room }: { room: Room }) {
  const shape = useMemo(() => { const s = new THREE.Shape(); room.polygon.forEach((p, i) => (i ? s.lineTo(p.x, p.y) : s.moveTo(p.x, p.y))); s.closePath(); return s; }, [room]);
  const color = { HARDWOOD: '#8b6a4a', CARPET: '#4a3f5c', CONCRETE: '#8e8e8e', TILE: '#c9c3b8', MARBLE: '#e8e4dd', GRASS: '#4f7d3a', TENT_FLOOR: '#d8d2c4' }[room.floor];
  return <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow><shapeGeometry args={[shape]} /><meshStandardMaterial color={color} roughness={0.8} side={THREE.DoubleSide} /></mesh>;
}

function Table({ plan, it }: { plan: FloorPlan; it: PlacedItem }) {
  const f = fixture(it.fixtureId);
  const fill = itemFill(plan, it);
  const spec = f.top ? linenFor(f, it.linen?.drop ?? plan.brief.linenDrop, it.linen?.fabric ?? plan.brief.linenFabric) : null;
  const sheen = fabric(it.linen?.fabric ?? plan.brief.linenFabric).sheen;
  const h = f.h, drop = spec && spec.kind !== 'NONE' ? Math.min(h, spec.dropIn / 12) : 0;
  // Physical fabric: sheen (velvet / satin / lamour) from the fabric library, like the merch studio's textile material.
  const mat = <meshPhysicalMaterial color={fill} roughness={1 - sheen * 0.6} metalness={sheen > 0.8 ? 0.35 : 0} sheen={Math.min(1, 0.25 + sheen)} sheenRoughness={1 - sheen * 0.5} sheenColor={fill} />;
  if (f.shape === 'ROUND') {
    const r = f.w / 2;
    return <group position={[it.x, 0, it.y]}>
      <mesh position={[0, h - drop / 2, 0]} castShadow><cylinderGeometry args={[r + 0.02, r + 0.04 + drop * 0.04, Math.max(0.08, drop), 40, 1, drop < 0.1]} />{mat}</mesh>
      {drop < h - 0.2 && <mesh position={[0, (h - drop) / 2, 0]}><cylinderGeometry args={[0.15, 0.4, h - drop, 12]} /><meshStandardMaterial color="#333" /></mesh>}
      <Centerpiece plan={plan} y={h} />
    </group>;
  }
  const w = it.w ?? f.w, d = it.d ?? f.d;
  return <group position={[it.x, 0, it.y]} rotation={[0, -(it.rot * Math.PI) / 180, 0]}>
    <mesh position={[0, h - Math.max(0.08, drop) / 2, 0]} castShadow><boxGeometry args={[w + 0.05, Math.max(0.08, drop), d + 0.05]} />{mat}</mesh>
    {drop < h - 0.2 && [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz], k) => <mesh key={k} position={[sx * (w / 2 - 0.2), (h - drop) / 2, sz * (d / 2 - 0.2)]}><boxGeometry args={[0.12, h - drop, 0.12]} /><meshStandardMaterial color="#333" /></mesh>)}
    {f.category === 'TABLE' && (it.seats ?? 0) > 0 && <Centerpiece plan={plan} y={h} />}
  </group>;
}

function Centerpiece({ plan, y }: { plan: FloorPlan; y: number }) {
  return <group position={[0, y, 0]}>
    <mesh position={[0, 0.35, 0]}><sphereGeometry args={[0.45, 16, 12]} /><meshStandardMaterial color={plan.brief.accentColor} roughness={0.7} /></mesh>
    <mesh position={[0, 0.12, 0]}><cylinderGeometry args={[0.2, 0.25, 0.25, 12]} /><meshStandardMaterial color="#d9d9d9" metalness={0.6} roughness={0.3} /></mesh>
  </group>;
}

function Chairs({ plan }: { plan: FloorPlan }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const seats = useMemo(() => {
    const out: { x: number; y: number; rot: number; color: string }[] = [];
    for (const it of plan.items) {
      const f = fixture(it.fixtureId);
      // Loose (theater/ceremony) chairs are placed in the entry frame facing the focal wall: flip so +y faces forward.
      if (f.category === 'CHAIR') out.push({ x: it.x, y: it.y, rot: it.rot + 180, color: f.color });
      else for (const c of chairPositions(it)) out.push({ ...c, color: fixture(it.chairFixtureId || plan.brief.chairFixtureId || 'chair_folding').color });
    }
    return out;
  }, [plan.items, plan.brief.chairFixtureId]);
  const backRef = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const m = ref.current, mb = backRef.current; if (!m || !mb) return;
    const o = new THREE.Object3D(), c = new THREE.Color();
    seats.forEach((s, i) => {
      // Chair local +y (plan) faces the table; the back sits 0.6 ft the other way.
      const th = (s.rot * Math.PI) / 180;
      o.rotation.set(0, -th, 0);
      o.position.set(s.x, 1.5, s.y); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(s.color));
      o.position.set(s.x + 0.6 * Math.sin(th), 2.3, s.y - 0.6 * Math.cos(th)); o.updateMatrix(); mb.setMatrixAt(i, o.matrix); mb.setColorAt(i, c.set(s.color));
    });
    for (const mm of [m, mb]) { mm.instanceMatrix.needsUpdate = true; if (mm.instanceColor) mm.instanceColor.needsUpdate = true; }
  }, [seats]);
  const n = Math.max(1, seats.length);
  return <group key={seats.length}>
    <instancedMesh ref={ref} args={[undefined as any, undefined as any, n]} castShadow frustumCulled={false}>
      <boxGeometry args={[1.3, 0.18, 1.25]} /><meshStandardMaterial roughness={0.55} />
    </instancedMesh>
    <instancedMesh ref={backRef} args={[undefined as any, undefined as any, n]} castShadow frustumCulled={false}>
      <boxGeometry args={[1.3, 1.5, 0.14]} /><meshStandardMaterial roughness={0.55} />
    </instancedMesh>
  </group>;
}

function Item({ plan, it }: { plan: FloorPlan; it: PlacedItem }) {
  const f = fixture(it.fixtureId);
  if (f.category === 'TABLE') return <Table plan={plan} it={it} />;
  if (f.category === 'CHAIR') return null;
  const w = it.w ?? f.w, d = it.d ?? f.d;
  if (f.id === 'uplight') return <group position={[it.x, 0.3, it.y]}>
    <mesh><cylinderGeometry args={[0.3, 0.35, 0.5, 10]} /><meshStandardMaterial color="#111" emissive={plan.brief.accentColor} emissiveIntensity={2} /></mesh>
  </group>;
  const h = f.category === 'DANCE' ? 0.08 : f.category === 'STAGE' ? (f.id === 'riser' ? 1 : 2) : f.h;
  const color = f.category === 'DANCE' ? '#e6dcc6' : f.color;
  const geom = f.shape === 'ROUND' ? <cylinderGeometry args={[w / 2, w / 2, h, 24]} /> : <boxGeometry args={[w, h, d]} />;
  return <mesh position={[it.x, h / 2, it.y]} rotation={[0, -(it.rot * Math.PI) / 180, 0]} castShadow receiveShadow>
    {geom}<meshStandardMaterial color={color} roughness={f.category === 'DANCE' ? 0.3 : 0.7} metalness={f.category === 'DANCE' ? 0.1 : 0} />
  </mesh>;
}

function SnapshotBridge({ onReady }: { onReady?: (s: Snapshot, g: GlbExport) => void }) {
  const { gl, scene, camera } = useThree();
  // Same exporter and options pattern as Tela 3D (components/tela/Tela3DCanvas.tsx exportSculptGLB).
  const glb: GlbExport = async () => {
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const out = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true });
    return new Blob([out as ArrayBuffer], { type: 'model/gltf-binary' });
  };
  useEffect(() => { onReady?.((w = 1280) => { gl.render(scene, camera); const c = gl.domElement; if (!w || c.width <= w) return c.toDataURL('image/jpeg', 0.9); const t = document.createElement('canvas'); t.width = w; t.height = Math.round((c.height * w) / c.width); t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height); return t.toDataURL('image/jpeg', 0.9); }, glb); }, [gl, scene, camera, onReady]);
  return null;
}

export default function PlanView3D({ plan, onReady, eyeLevel }: { plan: FloorPlan; onReady?: (s: Snapshot, g: GlbExport) => void; eyeLevel?: boolean }) {
  const box = venueBox(plan);
  const cx = (box.minX + box.maxX) / 2, cz = (box.minY + box.maxY) / 2, span = Math.max(box.w, box.h);
  const room = plan.rooms.find(r => r.id === plan.primaryRoomId) || plan.rooms[0];
  const entry = room?.openings.find(o => o.mainEntry);
  // Eye-level camera from the entrance (what the decorator and clients want); otherwise a 3/4 overview.
  const cam = useMemo(() => {
    if (eyeLevel && room && entry) { const f = openingFrame(room, entry); return { pos: [f.c.x + f.inward.x * 4, 5.5, f.c.y + f.inward.y * 4] as [number, number, number], target: [f.c.x + f.inward.x * 30, 3, f.c.y + f.inward.y * 30] as [number, number, number] }; }
    return { pos: [cx + span * 0.35, span * 0.75, cz + span * 0.85] as [number, number, number], target: [cx, 0, cz] as [number, number, number] };
  }, [eyeLevel, cx, cz, span, room, entry]);
  return (
    <Canvas shadows dpr={[1, 2]} gl={{ preserveDrawingBuffer: true, antialias: true }} camera={{ position: cam.pos, fov: eyeLevel ? 62 : 45, near: 0.5, far: span * 10 }} key={eyeLevel ? 'eye' : 'over'} style={{ background: '#0b0b12' }}>
      <color attach="background" args={['#0b0b12']} />
      <hemisphereLight args={['#fff6e8', '#2a2438', 0.8]} />
      <ambientLight intensity={0.25} />
      <directionalLight position={[cx + span * 0.3, span, cz + span * 0.2]} intensity={1.1} castShadow shadow-mapSize={[2048, 2048]} />
      {plan.rooms.map(r => <React.Fragment key={r.id}><Floor room={r} /><Walls room={r} /></React.Fragment>)}
      {plan.items.map(it => <Item key={it.id} plan={plan} it={it} />)}
      <Chairs plan={plan} />
      <OrbitControls target={cam.target} maxPolarAngle={Math.PI / 2.05} enableDamping />
      <SnapshotBridge onReady={onReady} />
    </Canvas>
  );
}
