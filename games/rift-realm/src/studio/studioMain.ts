// Rift Realm World view for the Game Studio (docs/game-studio-unified-plan.md Phases 0–1).
// The real arena, built by the same level module the game uses, with an orbit camera, a gizmo for every
// marker (spawns, enemy spots, control points), the hazard floor, and the project's placed props, each
// rebuilt from its parameters by the game's own builders. Runs inside the Studio's iframe: it reports the
// module's defaults, draws whatever project level it is sent, and turns picks and drags into messages;
// the Studio turns those into undoable ops. The Studio's copy of the project is the truth.
//
// Open on its own (http://localhost:4332/studio.html?level=glacial) it works stand-alone for checks.

import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { CollisionWorld } from '../collision';
import { initKTX2, preloadSets } from '../textures';
import type { Tier } from '../shrine';
import { exportDefaults, moduleByParam } from './levelModules';
import { instanceGroup } from './prefabs';
import { effectiveLook, effectiveMarkers, effectiveZones, emptyLevel, type GameLevel, type LevelDefaults, type Marker, type Zone } from '../../../../services/gamestudio/schema';
import { GAME_SOURCE, isStudioMessage, type GameToStudio } from '../../../../services/gamestudio/runtime';
import { markerLabel } from '../../../../services/gamestudio/ops';
import { prefabById } from '../../../../services/gamestudio/prefabs';
import { isLibraryPrefab, libraryAssetId, libraryName } from '../../../../services/gamestudio/libraryPieces';
import { libraryTemplate, placeLibraryModel } from './libraryModels';
import { startAbove, yawFacing } from '../../../../services/gamestudio/playFrom';
import { curve, insertPoint, movePoint, removePoint, PATH_DEFAULTS } from '../../../../services/gamestudio/paths';
import { cutLookup, gradeLevel, levelGrades, mergeGround, pathGraded, type GradeResult } from '../../../../services/gamestudio/grading';
import { GroundCutMask } from './groundCut';
import { buildPathMesh, clearGrassAlong, type GroundAt } from './pathMeshes';
import type { LevelPath, PathKind, Vec3 } from '../../../../services/gamestudio/schema';
import { MAX_STROKE, clampBrush, dab, eraseIn, seeded, spotsOf, type ScatterBrush, type ScatterPoint } from '../../../../services/gamestudio/scatter';
import type { Instance } from '../../../../services/gamestudio/schema';
import { SculptStroke, clampSculpt, SCULPT_INFO, TERRAIN_CELL, type SculptBrush } from '../../../../services/gamestudio/sculpt';
import { buildSculptMesh, groundMaterialAt, levelGround } from './sculptMesh';

const params = new URLSearchParams(location.search);
const mod = moduleByParam(params.get('level'));
const embedded = window.parent !== window;
const statusEl = document.getElementById('status')!;
const labelEl = document.getElementById('label')!;

type Out = GameToStudio extends infer M ? (M extends GameToStudio ? Omit<M, 'source'> : never) : never;
function post(msg: Out) {
  if (embedded) window.parent.postMessage({ source: GAME_SOURCE, ...msg }, '*');
}
const round = (n: number) => Math.round(n * 100) / 100;

async function boot() {
  let renderer: THREE.WebGPURenderer;
  try {
    renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
    await renderer.init();
  } catch {
    renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: true });
    await renderer.init();
  }
  const adapter = (renderer.backend as any)?.device?.adapterInfo ?? {};
  const forced = params.get('q');
  const tier: Tier = forced === 'low' || forced === 'high' ? forced : adapter.vendor === 'intel' ? 'low' : 'high';
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = tier === 'high';
  renderer.setPixelRatio(tier === 'low' ? 0.8 : Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.getElementById('view')!.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, mod.look.far);
  scene.add(camera);

  initKTX2(renderer);
  await preloadSets(mod.sets);
  const level = mod.build(scene, tier);
  document.getElementById('loading')!.remove();

  const defaults: LevelDefaults = exportDefaults(mod, level);
  let project: GameLevel = emptyLevel(mod.param, defaults.name, mod.id);
  let selected: string | null = null;
  let armed: string | null = null;
  /** "Play from here": the next click picks where Play starts. */
  let pickingStart = false;
  /** Scatter brush: with a piece armed, a drag paints copies of it; in erase mode a drag rubs pieces out. */
  let brush: ScatterBrush | null = null;
  /** Terrain sculpt: dragging raises, lowers, smooths or flattens the ground. */
  let sculpt: SculptBrush | null = null;
  /** Paths: a path being drawn click by click (Studio's path tool). */
  let drawing: { kind: PathKind; points: Vec3[] } | null = null;
  const brushOn = () => !!brush && !pickingStart && !drawing && !sculpt && (brush.erase || !!armed);
  const sculptOn = () => !!sculpt && !pickingStart && !drawing && !armed;

  // ── library pieces: models from the Studio's asset library, sent as bytes by the Studio ──
  const assets = new Map<string, { name: string; glb: ArrayBuffer }>();
  const template = (assetId: string) => libraryTemplate(assetId, assets.get(assetId)!.glb);
  /** A library piece: group → holder → model, so the handle's pivot logic (made for world-space prefabs) works:
   *  the holder takes the -anchor shift, the model sits at the anchor with the instance's turn and scale. */
  function libraryGroup(inst: Instance): THREE.Group {
    const g = new THREE.Group();
    g.name = `instance:${inst.id}`;
    g.userData.instanceId = inst.id;
    const holder = new THREE.Group();
    g.add(holder);
    const id = libraryAssetId(inst.prefab)!;
    if (!assets.has(id)) return g;
    template(id).then(t => {
      holder.add(placeLibraryModel(t, inst));
      rebuildCollision();
    }).catch(err => console.warn('[rift-studio] library piece', id, err));
    return g;
  }

  // ── props: one group per instance, rebuilt only when that instance changes ──
  const propsRoot = new THREE.Group();
  propsRoot.name = 'studio-props';
  scene.add(propsRoot);
  const built = new Map<string, { group: THREE.Group; key: string }>();
  // sculpted ground: the hills raised on the level's own ground (solid, so markers, props and paths sit on them)
  const sculptRoot = new THREE.Group();
  sculptRoot.name = 'studio-sculpt-root';
  scene.add(sculptRoot);
  // collision = the arena plus the props, so markers and new props land on top of placed pieces.
  // CollisionWorld walks one root; this stand-in walks both without reparenting either.
  const world = new THREE.Object3D();
  world.traverse = (cb) => { level.group.traverse(cb); propsRoot.traverse(cb); sculptRoot.traverse(cb); };
  world.updateMatrixWorld = (force?: boolean) => { level.group.updateMatrixWorld(force); propsRoot.updateMatrixWorld(force); sculptRoot.updateMatrixWorld(force); };
  const collision = new CollisionWorld(world);
  const rebuildCollision = () => collision.rebuild();
  rebuildCollision();

  function syncProps() {
    const want = new Map(project.instances.map(i => [i.id, i] as const));
    for (const [id, b] of built) if (!want.has(id)) { propsRoot.remove(b.group); dispose(b.group); built.delete(id); }
    let changed = false;
    for (const inst of project.instances) {
      const lib = isLibraryPrefab(inst.prefab);
      const key = JSON.stringify([inst.prefab, inst.pos, inst.rot, inst.scale, inst.params, lib ? assets.has(libraryAssetId(inst.prefab)!) : 0]);
      const have = built.get(inst.id);
      if (have?.key === key) continue;
      if (have) { if (gizmo.object === have.group) gizmo.detach(); propsRoot.remove(have.group); dispose(have.group); }
      const group = lib ? libraryGroup(inst) : instanceGroup(inst);
      propsRoot.add(group);
      built.set(inst.id, { group, key });
      changed = true;
    }
    if (changed || built.size !== project.instances.length) rebuildCollision();
    attachGizmo();
  }
  const dispose = (g: THREE.Object3D) => g.traverse(o => { (o as THREE.Mesh).geometry?.dispose?.(); });

  // camera: frame the level's markers from above at a steep angle
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  const bounds = new THREE.Box3();
  for (const m of defaults.markers) bounds.expandByPoint(new THREE.Vector3(...m.pos));
  const centre = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
  const span = bounds.isEmpty() ? 40 : Math.max(20, bounds.getSize(new THREE.Vector3()).length());
  controls.target.copy(centre);
  // high and steep: arenas are ringed by trees/walls that hide the floor from a low angle
  camera.position.copy(centre).add(new THREE.Vector3(span * 0.2, span * 0.8, span * 0.5));
  controls.update();

  // ── transform handle for the selected prop: move on the ground plane, turn around Y ──
  const gizmo = new TransformControls(camera, renderer.domElement);
  gizmo.setSpace('world');
  gizmo.setTranslationSnap(0.25);
  gizmo.setRotationSnap(THREE.MathUtils.degToRad(15));
  const helper = gizmo.getHelper();
  scene.add(helper);
  let tool: 'move' | 'turn' | 'scale' = 'move';
  const applyTool = () => {
    gizmo.setMode(tool === 'move' ? 'translate' : tool === 'turn' ? 'rotate' : 'scale');
    gizmo.showX = tool !== 'turn'; gizmo.showZ = tool !== 'turn'; gizmo.showY = tool !== 'move';
  };
  applyTool();
  // A piece's geometry is built in world space. To move/turn it with the handle, its group pivots on the
  // piece's anchor: children shifted by -anchor, group placed at +anchor. Then the group's position IS
  // the new anchor and its rotation.y is the turn. While dragging the group moves as a whole; on release
  // the Studio sends the level back and the piece is rebuilt in place (world-projected textures realign).
  let dragYaw0 = 0, dragScale0 = 1;
  gizmo.addEventListener('dragging-changed', (e: any) => {
    controls.enabled = !e.value;
    const inst = selected ? project.instances.find(i => i.id === selected) : undefined;
    if (e.value) { dragYaw0 = inst?.rot[1] ?? 0; dragScale0 = inst?.scale[0] ?? 1; }
    else emitTransform(true);
  });
  gizmo.addEventListener('objectChange', () => {
    // library pieces scale uniformly: whichever axis was pulled sets all three
    const g = gizmo.object as THREE.Object3D | undefined;
    if (g && tool === 'scale') { const s = [g.scale.x, g.scale.y, g.scale.z].reduce((a, b) => Math.abs(b - 1) > Math.abs(a - 1) ? b : a, 1); g.scale.setScalar(Math.max(0.05, s)); }
    emitTransform(false);
  });
  function emitTransform(done: boolean) {
    const g = gizmo.object as THREE.Object3D | undefined;
    const id = g?.userData.instanceId as string | undefined;
    if (!g || !id) return;
    const pos: [number, number, number] = [round(g.position.x), round(g.position.y), round(g.position.z)];
    const yaw = Math.round((dragYaw0 + THREE.MathUtils.radToDeg(g.rotation.y)) * 10) / 10;
    const inst = project.instances.find(i => i.id === id);
    const scale = inst && isLibraryPrefab(inst.prefab) ? Math.round(dragScale0 * g.scale.x * 100) / 100 : undefined;
    post({ type: 'transform', instanceId: id, pos, yaw: ((yaw % 360) + 540) % 360 - 180, done, scale });
  }
  function attachGizmo() {
    const b = selected ? built.get(selected) : undefined;
    const inst = selected ? project.instances.find(i => i.id === selected) : undefined;
    if (!b || !inst || armed || brushOn()) { if (gizmo.object) gizmo.detach(); return; }
    if (gizmo.object === b.group) return;
    const [x, y, z] = inst.pos;
    for (const c of b.group.children) c.position.set(-x, -y, -z);
    b.group.position.set(x, y, z);
    b.group.rotation.set(0, 0, 0);
    b.group.scale.set(1, 1, 1);
    gizmo.attach(b.group);
  }

  // ── marker gizmos ──
  const gizmos = new THREE.Group();
  gizmos.name = 'studio-gizmos';
  scene.add(gizmos);
  const COLORS: Record<string, number> = { a: 0x38bdf8, b: 0xf97316, enemySpot: 0xef4444, controlPoint: 0xfbbf24, pickup: 0x4ade80, camera: 0xc084fc };
  const mat = (c: number, opacity = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity, depthTest: false, depthWrite: false });
  const pole = new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6).translate(0, 1.2, 0);
  const cone = new THREE.ConeGeometry(0.55, 1.2, 12).translate(0, 3.0, 0);
  const arrow = new THREE.ConeGeometry(0.3, 0.9, 8).rotateX(Math.PI / 2).translate(0, 0.25, 0.9);
  const diamond = new THREE.OctahedronGeometry(0.45).translate(0, 1.0, 0);
  const ring = new THREE.TorusGeometry(1, 0.06, 6, 64).rotateX(Math.PI / 2).translate(0, 0.08, 0);
  const disc = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2).translate(0, 0.05, 0);

  function gizmoFor(m: Marker): THREE.Group {
    const g = new THREE.Group();
    g.userData.markerId = m.id;
    const c = m.kind === 'spawn' ? COLORS[m.team ?? 'a'] : COLORS[m.kind] ?? 0xffffff;
    const sel = m.id === selected;
    const tint = sel ? 0xffffff : c;
    if (m.kind === 'spawn') {
      g.add(new THREE.Mesh(pole, mat(tint)), new THREE.Mesh(cone, mat(tint)), new THREE.Mesh(arrow, mat(c)));
      g.rotation.y = m.yaw ?? 0;
    } else if (m.kind === 'controlPoint') {
      const r = m.radius ?? 4;
      const rr = new THREE.Mesh(ring, mat(tint)); rr.scale.set(r, 1, r);
      const dd = new THREE.Mesh(disc, mat(c, sel ? 0.28 : 0.14)); dd.scale.set(r, 1, r);
      g.add(rr, dd, new THREE.Mesh(pole, mat(tint)));
    } else {
      g.add(new THREE.Mesh(pole, mat(tint, 0.7)), new THREE.Mesh(diamond, mat(tint)));
    }
    g.position.set(...m.pos);
    g.traverse(o => { o.renderOrder = sel ? 1001 : 1000; });
    return g;
  }

  /** Trigger zones (goal areas, story triggers): a see-through box, dragged like a marker. */
  const unitBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const unitEdges = new THREE.EdgesGeometry(unitBox);
  function zoneGizmo(z: Zone): THREE.Group {
    const g = new THREE.Group();
    g.userData.markerId = z.id;
    g.userData.zone = true;
    const sel = z.id === selected;
    const [w, h, d] = z.box!.size;
    const fill = new THREE.Mesh(unitBox, mat(0x4ade80, sel ? 0.26 : 0.12)); fill.scale.set(w, h, d);
    const edge = new THREE.LineSegments(unitEdges, new THREE.LineBasicMaterial({ color: sel ? 0xffffff : 0x4ade80, transparent: true, opacity: 0.9, depthTest: false })); edge.scale.set(w, h, d);
    g.add(fill, edge, new THREE.Mesh(pole, mat(sel ? 0xffffff : 0x4ade80)));
    g.position.set(z.box!.center[0], z.box!.center[1] - h / 2, z.box!.center[2]);
    g.traverse(o => { o.renderOrder = sel ? 1001 : 1000; });
    return g;
  }
  const triggers = () => effectiveZones(project, defaults).filter(z => z.kind === 'trigger' && z.box);

  // selection box around the selected prop
  const selBox = new THREE.Box3Helper(new THREE.Box3(), 0xfbbf24);
  (selBox.material as THREE.LineBasicMaterial).depthTest = false;
  selBox.renderOrder = 1002;
  selBox.visible = false;
  scene.add(selBox);

  // scatter brush: a ring under the cursor the size of the brush, and dots where a stroke's copies will go
  const brushRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 6, 72).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false }));
  brushRing.renderOrder = 1003; brushRing.visible = false; scene.add(brushRing);
  const strokeDots = new THREE.Group(); strokeDots.name = 'studio-scatter-preview'; scene.add(strokeDots);
  const dotGeo = new THREE.ConeGeometry(0.22, 0.9, 6).translate(0, 0.45, 0);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false });

  // ── paths: trails, roads, rivers and tracks, each a strip on the ground; the selected one shows its points ──
  const pathsRoot = new THREE.Group(); pathsRoot.name = 'studio-paths'; scene.add(pathsRoot);
  const handles = new THREE.Group(); handles.name = 'studio-path-points'; scene.add(handles);
  const draftRoot = new THREE.Group(); draftRoot.name = 'studio-path-draft'; scene.add(draftRoot);
  const pathBuilt = new Map<string, { mesh: THREE.Mesh; key: string }>();
  const handleGeo = new THREE.SphereGeometry(0.45, 14, 10);
  const groundAtFn: GroundAt = (x, z, fromY) => collision.groundAt(x, z, fromY, 40);
  /** While a point is dragged, the path is drawn from these points until the Studio sends the level back. */
  let pathOverride: { id: string; points: Vec3[] } | null = null;
  /** Roads graded to code (services/gamestudio/grading.ts): each graded path's profile and the ground built up under it. */
  let grade: GradeResult | null = null;
  let gradeVer = 0;
  /** The ground changed (road fill while a point is dragged) but collision wasn't rebuilt yet. */
  let collisionStale = false;
  const pathPoints = (t: LevelPath) => (pathOverride?.id === t.id ? pathOverride.points : t.points);
  const selectedPath = () => (project.paths ?? []).find(t => t.id === selected) ?? null;
  const disposeMesh = (m: THREE.Mesh) => { m.geometry.dispose(); const mt = m.material as THREE.Material; if (!mt.userData.shared) mt.dispose(); };
  let grassKey = '';
  function syncPaths() {
    const want = new Map((project.paths ?? []).map(t => [t.id, t] as const));
    // grass clears under paths; redo only when a path's line or width changed
    const gk = JSON.stringify([...want.values()].map(t => [pathPoints(t), t.width, t.closed]));
    if (gk !== grassKey) { grassKey = gk; clearGrassAlong(level.group, [...want.values()].map(t => ({ ...t, points: pathPoints(t) }))); }
    for (const [id, b] of pathBuilt) if (!want.has(id)) { pathsRoot.remove(b.mesh); disposeMesh(b.mesh); pathBuilt.delete(id); }
    for (const t of want.values()) {
      const pts = pathPoints(t);
      const prof = grade?.paths.get(t.id)?.y;
      const key = JSON.stringify([t.kind, t.surface ?? '', pts, t.width, t.closed, t.id === selected, prof ? gradeVer : -1]);
      const have = pathBuilt.get(t.id);
      if (have?.key === key) continue;
      if (have) { pathsRoot.remove(have.mesh); disposeMesh(have.mesh); have.mesh.children.forEach(c => disposeMesh(c as THREE.Mesh)); }
      const mesh = buildPathMesh({ ...t, points: pts }, groundAtFn, prof);
      editorLook(mesh, t.kind, t.id === selected);
      pathsRoot.add(mesh);
      pathBuilt.set(t.id, { mesh, key });
    }
  }
  /** In the World view a path must read from far above: no fog on the strip, and a bright line along it drawn
   *  over everything (gold when selected), like the markers. Play shows the plain strip. */
  function editorLook(mesh: THREE.Mesh, kind: PathKind, sel: boolean) {
    (mesh.material as THREE.Material & { fog?: boolean }).fog = false;
    // a solid stripe down the middle, drawn over everything (a 1 px line vanishes at overview distance)
    const src = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const row = mesh.userData.row as number;
    const n = src.count / row;
    const pos = new Float32Array(n * 2 * 3);
    for (let i = 0; i < n; i++) {
      const L = i * row, R = i * row + row - 1;
      const cx = (src.getX(L) + src.getX(R)) / 2, cy = (src.getY(L) + src.getY(R)) / 2 + 0.25, cz = (src.getZ(L) + src.getZ(R)) / 2;
      const dx = src.getX(R) - src.getX(L), dz = src.getZ(R) - src.getZ(L);
      const d = Math.hypot(dx, dz) || 1, h = Math.max(0.9, d * 0.09);
      pos.set([cx - (dx / d) * h, cy, cz - (dz / d) * h, cx + (dx / d) * h, cy, cz + (dz / d) * h], i * 6);
    }
    const idx: number[] = [];
    const segs = mesh.userData.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) { const a = i * 2, b = ((i + 1) % n) * 2; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    const c = new THREE.Color(sel ? 0xfbbf24 : PATH_DEFAULTS[kind].color).lerp(new THREE.Color(0xffffff), sel ? 0 : 0.4);
    const stripe = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: sel ? 0.95 : 0.7, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    stripe.renderOrder = 1000;
    stripe.raycast = () => {}; // pick the strip itself, not its overlay
    mesh.add(stripe);
  }
  function pointHandles(points: Vec3[], into: THREE.Group, first: number) {
    points.forEach((q, i) => {
      const h = new THREE.Mesh(handleGeo, new THREE.MeshBasicMaterial({ color: i === 0 ? first : 0xffffff, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, fog: false }));
      h.position.set(q[0], q[1] + 0.35, q[2]);
      h.userData.handle = i;
      h.renderOrder = 1004;
      into.add(h);
    });
  }
  function drawPathEditing() {
    for (const c of handles.children.slice()) handles.remove(c);
    const t = selectedPath();
    if (t && !drawing) pointHandles(pathPoints(t), handles, 0x4ade80);
    for (const c of draftRoot.children.slice()) { draftRoot.remove(c); if ((c as THREE.Mesh).geometry && c.userData.pathId) disposeMesh(c as THREE.Mesh); }
    if (!drawing) return;
    if (drawing.points.length >= 2) { const dm = buildPathMesh({ id: 'draft', kind: drawing.kind, points: drawing.points, closed: false, width: PATH_DEFAULTS[drawing.kind].width }, groundAtFn); editorLook(dm, drawing.kind, true); draftRoot.add(dm); }
    pointHandles(drawing.points, draftRoot, 0x4ade80);
  }

  // ── sculpted ground ──
  let baseWorld: ReturnType<typeof levelGround> | null = null;
  const baseCache = new Map<string, number | null>();
  /** The level's own ground at a grid point (no pieces, paths or sculpt), cached: it never changes. */
  const baseAt = (i: number, j: number, fromY: number): number | null => {
    const k = `${i},${j}`;
    const saved = project.terrain?.ground?.[k];
    if (saved !== undefined) return saved;
    if (baseCache.has(k)) return baseCache.get(k)!;
    baseWorld ??= levelGround(level.group);
    const c = project.terrain?.cell ?? TERRAIN_CELL;
    const y = baseWorld.floorAt(i * c, j * c, fromY, 80);
    baseCache.set(k, y);
    return y;
  };
  /** The level's ground under a sculpted point, if already found (saved with the level, or by this stroke). */
  const groundOf = (k: string): number | null | undefined => project.terrain?.ground?.[k] ?? sStroke?.s.knownGround(k) ?? baseCache.get(k);
  let sculptMat: THREE.Material | null = null;
  let terrainShown: unknown = undefined;
  /** While a stroke runs (and until the Studio sends the level back), the hills are drawn from these heights. */
  let terrainOverride: Map<string, number> | null = null;
  function showTerrain(sculpted: Map<string, number> | Record<string, number> | null) {
    for (const c of sculptRoot.children.slice()) { sculptRoot.remove(c); (c as THREE.Mesh).geometry?.dispose(); }
    // the sculpted hills and the ground graded roads are built up on, one mesh
    const heights = grade?.surface.size ? mergeGround(sculpted, grade.surface) : sculpted;
    const n = heights instanceof Map ? heights.size : heights ? Object.keys(heights).length : 0;
    if (!heights || !n) return;
    const cell = project.terrain?.cell ?? TERRAIN_CELL;
    if (!sculptMat) {
      const [k0, h0] = heights instanceof Map ? heights.entries().next().value! : Object.entries(heights)[0];
      const [i0, j0] = k0.split(',').map(Number);
      sculptMat = groundMaterialAt(level.group, i0 * cell, j0 * cell, (groundOf(k0) ?? h0) + 0.5);
    }
    const mesh = buildSculptMesh(heights, cell, groundOf, baseAt, sculptMat);
    if (mesh) { mesh.userData.collide = true; sculptRoot.add(mesh); }
  }
  // ── roads graded to code: the profile each graded path follows and the fill under it, worked out again whenever
  // a graded path, a river or the sculpted ground changes (and live while a point is dragged) ──
  let gradeWorld: ReturnType<typeof levelGround> | null = null;
  const gradeBox = new THREE.Box3();
  const gradeBaseAt = (i: number, j: number, fromY: number): number | null => {
    const k = `${i},${j}`;
    const saved = project.terrain?.ground?.[k];
    if (saved !== undefined) return saved;
    if (baseCache.has(k)) return baseCache.get(k)!;
    const w = baseWorld ?? gradeWorld;
    if (!w) return null;
    const c = project.terrain?.cell ?? TERRAIN_CELL;
    const y = w.floorAt(i * c, j * c, fromY, 80);
    baseCache.set(k, y);
    return y;
  };
  let gradeKey = '';
  const cutMask = new GroundCutMask();
  /** Cuttings: the level's floor over them is neither drawn nor solid. */
  function showCuts() {
    const cell = project.terrain?.cell ?? TERRAIN_CELL;
    collision.setCut(grade ? cutLookup(grade.cuts, cell) : null);
    if (cutMask.update(grade?.cuts, cell)) cutMask.apply(level.group);
  }
  let terrainRef: unknown = null, terrainVer = 0;
  const pct = (v: number) => Math.round(v * 1000) / 1000;
  /** Grade the level's roads if anything they depend on changed; true if the ground under them changed. */
  function syncGrade(): boolean {
    if (project.terrain !== terrainRef) { terrainRef = project.terrain; terrainVer++; }
    const paths = (project.paths ?? []).map(t => ({ ...t, points: pathPoints(t) }));
    const on = levelGrades(project);
    const graded = paths.filter(p => pathGraded(p, on));
    const k = JSON.stringify([on, terrainVer, graded.map(p => [p.id, p.kind, p.points, p.width, p.closed, p.roadClass ?? '']), paths.filter(p => p.kind === 'river').map(p => [p.points, p.width])]);
    if (k === gradeKey) return false;
    gradeKey = k;
    const had = !!grade?.surface.size;
    gradeVer++;
    if (!graded.length) { grade = null; showCuts(); post({ type: 'graded', paths: {} }); return had; }
    // the level's own ground, searched only near the roads (the whole level takes seconds to build)
    if (!baseWorld) {
      const box = new THREE.Box3();
      for (const p of graded) for (const q of curve(p, 4)) box.expandByPoint(new THREE.Vector3(q[0], 0, q[2]));
      box.expandByScalar(50 + Math.max(...graded.map(p => p.width / 2)));
      box.min.y = -Infinity; box.max.y = Infinity;
      if (!gradeWorld || !gradeBox.containsBox(box)) {
        if (gradeWorld) box.union(gradeBox);
        gradeBox.copy(box);
        gradeWorld = levelGround(level.group, gradeBox);
      }
    }
    try { grade = gradeLevel({ paths, on, cell: project.terrain?.cell ?? TERRAIN_CELL, sculpt: project.terrain?.heights, baseAt: gradeBaseAt }); }
    catch (err) { console.warn('[rift-studio] grading', err); grade = null; }
    showCuts();
    post({ type: 'graded', paths: Object.fromEntries([...(grade?.paths ?? new Map())].map(([id, g]) => [id, { rcls: g.rcls, steepBefore: pct(g.steepBefore), steepAfter: pct(g.steepAfter), maxFill: g.maxFill, maxCut: g.maxCut }])) });
    return had || !!grade?.surface.size;
  }

  /** Draw the level's sculpted ground (and road fill) if it changed; true if it did (collision then needs rebuilding). */
  function syncTerrain(force = false): boolean {
    if (terrainOverride) return false;
    if (project.terrain === terrainShown && !force) return false;
    terrainShown = project.terrain;
    showTerrain(project.terrain?.heights ?? null);
    return true;
  }

  let hazard: THREE.Mesh | null = null;
  function redraw() {
    for (const c of gizmos.children.slice()) gizmos.remove(c);
    for (const m of effectiveMarkers(project, defaults)) gizmos.add(gizmoFor(m));
    for (const z of triggers()) gizmos.add(zoneGizmo(z));
    if (hazard) { scene.remove(hazard); hazard = null; }
    const hz = effectiveZones(project, defaults).find(z => z.kind === 'hazardBelow');
    if (hz?.y !== undefined) {
      hazard = new THREE.Mesh(new THREE.PlaneGeometry(span * 3, span * 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
      hazard.position.set(centre.x, hz.y, centre.z);
      scene.add(hazard);
    }
    const look = effectiveLook(project, defaults);
    renderer.toneMappingExposure = look.exposure ?? mod.look.exposure;
    camera.far = Math.max(look.far ?? mod.look.far, span * 4);
    camera.updateProjectionMatrix();
    const regraded = syncGrade();
    if (syncTerrain(regraded) || collisionStale) { rebuildCollision(); collisionStale = false; }
    syncProps();
    syncPaths();
    drawPathEditing();
    const n = effectiveMarkers(project, defaults).length;
    const pathSel = selectedPath();
    statusEl.textContent = sculptOn()
      ? `Sculpt · ${SCULPT_INFO[sculpt!.tool].name} · ${sculpt!.radius} m brush · drag on the ground (hold to keep going) · Esc stops a stroke`
      : drawing
      ? `Drawing a ${PATH_DEFAULTS[drawing.kind].name.toLowerCase()} · ${drawing.points.length} point${drawing.points.length === 1 ? '' : 's'} · click to add · click the first point to close a loop · double-click or Enter to finish · Backspace takes the last back · Esc cancels`
      : pathSel
      ? `${pathSel.name ?? PATH_DEFAULTS[pathSel.kind].name} · drag a point to move it · Shift+click the line to add a point · Alt+click a point to take it out`
      : pickingStart
      ? 'Click where Play should start · you’ll face the way the camera looks · Esc to cancel'
      : brushOn() && brush!.erase
      ? `Drag over pieces to rub them out${armed ? ' (this kind only)' : ''} · right-drag to pan`
      : brushOn()
      ? `Drag to scatter ${prefabById(armed!)?.name ?? (isLibraryPrefab(armed!) ? assets.get(libraryAssetId(armed!)!)?.name : null) ?? 'pieces'} · right-drag to pan · Esc to stop`
      : armed
      ? `Click where the ${prefabById(armed)?.name ?? (isLibraryPrefab(armed) ? assets.get(libraryAssetId(armed)!)?.name : null) ?? 'piece'} goes · Esc to cancel`
      : `${defaults.name} · ${n} markers · ${project.instances.length} props · drag to move · right-drag to pan`;
    renderer.domElement.style.cursor = armed || pickingStart || brushOn() || sculptOn() || drawing ? 'crosshair' : '';
    brushRing.visible = (brushOn() || sculptOn()) && brushRing.userData.over === true;
    if (sculptOn()) { brushRing.scale.set(sculpt!.radius, 1, sculpt!.radius); (brushRing.material as THREE.MeshBasicMaterial).color.set(SCULPT_RING[sculpt!.tool]); }
    else if (brush) { brushRing.scale.set(brush.radius, 1, brush.radius); (brushRing.material as THREE.MeshBasicMaterial).color.set(brush.erase ? 0xef4444 : 0x38bdf8); }
  }
  redraw();

  // ── picking + dragging ──
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const setNdc = (e: PointerEvent | MouseEvent) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  const pickMarker = (): string | null => {
    const hit = ray.intersectObjects(gizmos.children, true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && o.userData.markerId === undefined) o = o.parent;
    return o?.userData.markerId ?? null;
  };
  const pickProp = (): string | null => {
    const hit = ray.intersectObjects(propsRoot.children, true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && o.userData.instanceId === undefined) o = o.parent;
    return o?.userData.instanceId ?? null;
  };
  /** Where the cursor ray meets the world (arena or a placed prop). */
  const groundPoint = (): THREE.Vector3 | null => {
    const hits = ray.intersectObjects([level.group, propsRoot, sculptRoot], true).filter(h => (h.object as THREE.Mesh).isMesh && h.object.visible !== false);
    return hits[0]?.point ?? null;
  };
  const pickHandle = (): number | null => {
    const hit = ray.intersectObjects(handles.children, false)[0];
    return hit ? (hit.object.userData.handle as number) : null;
  };
  const pickPath = (): string | null => ray.intersectObjects(pathsRoot.children, false)[0]?.object.userData.pathId ?? null;
  let handleDrag: { pathId: string; index: number; points: Vec3[]; moved: boolean; pointerId: number } | null = null;
  const sendPath = (pathId: string, points: Vec3[]) => post({ type: 'pathEdit', pathId, points });
  function finishDrawing(closed: boolean) {
    if (!drawing) return;
    const d = drawing;
    drawing = null;
    post({ type: 'pathDrawn', kind: d.kind, points: d.points, closed: closed && d.points.length >= 3 });
    redraw();
  }
  const select = (id: string | null) => {
    if (selected === id) return;
    selected = id;
    redraw();
    post({ type: 'select', id });
  };

  let drag: { id: string; plane: THREE.Plane; down: THREE.Vector2; moved: boolean } | null = null;
  const tmp = new THREE.Vector3();
  let downAt: THREE.Vector2 | null = null;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    downAt = new THREE.Vector2(e.clientX, e.clientY);
    if (drawing) return; // drawing a path: clicks add points
    if (sculptOn()) { setNdc(e); startSculpt(e); return; }
    if (brushOn()) { setNdc(e); startStroke(e); return; }
    if (armed || pickingStart || (gizmo as any).axis) return;
    setNdc(e);
    const hi = selectedPath() ? pickHandle() : null;
    if (hi !== null) {
      const t = selectedPath()!;
      if (e.altKey) { const next = removePoint(t, hi); if (next !== t) sendPath(t.id, next.points); return; }
      handleDrag = { pathId: t.id, index: hi, points: t.points.map(q => [...q] as Vec3), moved: false, pointerId: e.pointerId };
      controls.enabled = false;
      try { renderer.domElement.setPointerCapture(e.pointerId); } catch { /* no live pointer */ }
      return;
    } // placing, picking a start, or grabbing the handle
    setNdc(e);
    const id = pickMarker();
    if (!id) return;
    const m = effectiveMarkers(project, defaults).find(x => x.id === id);
    const z = m ? null : triggers().find(x => x.id === id);
    const y0 = m ? m.pos[1] : z ? z.box!.center[1] - z.box!.size[1] / 2 : 0;
    drag = { id, plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -y0), down: new THREE.Vector2(e.clientX, e.clientY), moved: false };
    controls.enabled = false;
    renderer.domElement.setPointerCapture(e.pointerId);
    select(id);
  });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (sculptOn()) { setNdc(e); moveSculpt(); return; }
    if (brushOn()) { setNdc(e); moveBrush(e); return; }
    if (handleDrag) {
      setNdc(e);
      const p = groundPoint();
      if (!p) return;
      handleDrag.moved = true;
      const t = selectedPath();
      if (!t) return;
      handleDrag.points = movePoint({ ...t, points: handleDrag.points }, handleDrag.index, [p.x, p.y, p.z]).points;
      pathOverride = { id: handleDrag.pathId, points: handleDrag.points };
      // a graded road regrades as it moves (collision catches up when the drag ends)
      if (syncGrade()) { showTerrain(terrainOverride ?? project.terrain?.heights ?? null); collisionStale = true; }
      syncPaths(); drawPathEditing();
      return;
    }
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.down.x, e.clientY - drag.down.y) < 4) return;
    drag.moved = true;
    setNdc(e);
    if (!ray.ray.intersectPlane(drag.plane, tmp)) return;
    // drop onto whatever surface is under the cursor (stairs, ring, gallery, a placed wall), else stay on the plane
    const y = collision.groundAt(tmp.x, tmp.z, tmp.y + 12, 40) ?? tmp.y;
    const pos: [number, number, number] = [round(tmp.x), round(y + 0.1), round(tmp.z)];
    const g = gizmos.children.find(c => c.userData.markerId === drag!.id);
    g?.position.set(...pos);
    if (g?.userData.zone) post({ type: 'moveZone', zoneId: drag.id, pos });
    else post({ type: 'move', markerId: drag.id, pos });
  });
  const end = (e: PointerEvent) => {
    if (sStroke) { endSculpt(e); return; }
    if (stroke) { endStroke(e); return; }
    if (handleDrag) {
      const h = handleDrag;
      handleDrag = null;
      controls.enabled = true;
      try { renderer.domElement.releasePointerCapture(h.pointerId); } catch { /* already released */ }
      if (h.moved) sendPath(h.pathId, h.points);
      return;
    }
    if (!drag) return;
    renderer.domElement.releasePointerCapture(e.pointerId);
    drag = null;
    controls.enabled = true;
  };
  renderer.domElement.addEventListener('pointerup', end);
  renderer.domElement.addEventListener('pointercancel', end);
  renderer.domElement.addEventListener('click', (e) => {
    // a click is a press that didn't orbit the camera
    if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) return;
    setNdc(e);
    if (drawing) {
      const p = groundPoint();
      if (!p) return;
      const pts = drawing.points;
      const first = pts[0];
      const reach = Math.max(1.5, PATH_DEFAULTS[drawing.kind].width / 2);
      if (pts.length >= 3 && Math.hypot(p.x - first[0], p.z - first[2]) < reach) { finishDrawing(true); return; }
      if (e.detail >= 2 && pts.length >= 2) { finishDrawing(false); return; }
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p.x - last[0], p.z - last[2]) >= 0.5) pts.push([round(p.x), round(p.y), round(p.z)]);
      redraw();
      return;
    }
    if (pickingStart) {
      const p = groundPoint();
      if (!p) return;
      const d = tmp.copy(controls.target).sub(camera.position);
      pickingStart = false; redraw();
      post({ type: 'playFrom', pos: startAbove([p.x, p.y, p.z]), yaw: yawFacing(d.x, d.z) });
      return;
    }
    if (brushOn() || sculptOn()) return; // the stroke already did it
    if (armed) {
      const p = groundPoint();
      if (p) post({ type: 'placed', prefab: armed, pos: [round(p.x), round(p.y), round(p.z)] });
      return;
    }
    if ((gizmo as any).dragging) return;
    if (pickMarker()) return;
    if (pickHandle() !== null) return;
    const prop = pickProp();
    if (prop) { select(prop); return; }
    const pid = pickPath();
    if (pid && pid === selected && e.shiftKey) {
      const p = groundPoint();
      const t = selectedPath();
      if (p && t) sendPath(t.id, insertPoint(t, [p.x, p.y, p.z]).points);
      return;
    }
    select(pid);
  });
  window.addEventListener('keydown', (e) => {
    if (drawing) {
      if (e.key === 'Escape') { drawing = null; post({ type: 'pathDrawn', kind: 'trail', points: [], closed: false }); redraw(); return; }
      if (e.key === 'Enter') { if (drawing.points.length >= 2) finishDrawing(false); return; }
      if (e.key === 'Backspace') { drawing.points.pop(); redraw(); return; }
    }
    if (e.key === 'Escape' && sStroke) cancelSculpt();
    if (e.key === 'Escape' && stroke) cancelStroke();
    if (e.key === 'Escape' && pickingStart) { pickingStart = false; redraw(); }
    if (e.key === 'Escape' && armed) { armed = null; redraw(); post({ type: 'select', id: selected }); }
  });

  // ── scatter brush strokes ──
  let stroke: { erase: boolean; prefab: string | null; points: ScatterPoint[]; spots: Array<[number, number]>; last: THREE.Vector3 | null; ids: Set<string>; rand: () => number; pointerId: number } | null = null;
  function placeRing(p: THREE.Vector3 | null) {
    brushRing.userData.over = !!p;
    if (p) brushRing.position.set(p.x, p.y + 0.08, p.z);
    brushRing.visible = brushOn() && !!p;
  }
  function startStroke(e: PointerEvent) {
    const b = brush!;
    stroke = { erase: !!b.erase, prefab: armed, points: [], spots: armed ? spotsOf(project.instances, armed) : [], last: null, ids: new Set(), rand: seeded(Date.now() & 0xffffffff), pointerId: e.pointerId };
    controls.enabled = false;
    try { renderer.domElement.setPointerCapture(e.pointerId); } catch { /* no live pointer (pen lifted already) */ }
    dabHere(groundPoint());
  }
  function moveBrush(_e: PointerEvent) {
    const p = groundPoint();
    placeRing(p);
    if (!stroke || !p || !brush) return;
    // a new dab each time the cursor travels part of the brush (closer for paint, so lines come out even)
    const step = stroke.erase ? brush.radius * 0.4 : Math.max(brush.spacing * 0.7, brush.radius * 0.35);
    if (!stroke.last || stroke.last.distanceTo(p) >= step) dabHere(p);
  }
  function dabHere(p: THREE.Vector3 | null) {
    if (!stroke || !p || !brush) return;
    stroke.last = p.clone();
    if (stroke.erase) {
      for (const id of eraseIn(project.instances, p.x, p.z, brush.radius, stroke.prefab)) {
        if (stroke.ids.has(id)) continue;
        stroke.ids.add(id);
        const b = built.get(id); if (b) b.group.visible = false;
      }
      return;
    }
    if (stroke.points.length >= MAX_STROKE) return;
    for (const s of dab(p.x, p.z, brush, stroke.spots, stroke.rand)) {
      if (stroke.points.length >= MAX_STROKE) break;
      // drop each copy onto whatever is under it (ground, stairs, a placed piece); skip spots over nothing
      const y = collision.groundAt(s.x, s.z, p.y + 12, 40);
      if (y === null || y === undefined) continue;
      stroke.spots.push([s.x, s.z]);
      stroke.points.push({ pos: [round(s.x), round(y), round(s.z)], yaw: s.yaw, scale: s.scale });
      const dot = new THREE.Mesh(dotGeo, dotMat); dot.position.set(s.x, y, s.z); dot.scale.setScalar(s.scale); dot.renderOrder = 1003;
      strokeDots.add(dot);
    }
    statusEl.textContent = `Scattering · ${stroke.points.length} ${stroke.points.length === 1 ? 'copy' : 'copies'}${stroke.points.length >= MAX_STROKE ? ' (most one stroke can add)' : ''}`;
  }
  function endStroke(e: PointerEvent) {
    const s = stroke!;
    try { renderer.domElement.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    stroke = null;
    controls.enabled = true;
    strokeDots.clear();
    if (s.erase && s.ids.size) {
      post({ type: 'erased', ids: [...s.ids] });
      // the Studio's next level removes them; show them again if it doesn't (say the step was refused)
      setTimeout(() => { for (const id of s.ids) { const b = built.get(id); if (b) b.group.visible = true; } }, 1500);
    } else if (!s.erase && s.prefab && s.points.length) post({ type: 'scattered', prefab: s.prefab, points: s.points });
    redraw();
  }
  function cancelStroke() {
    if (!stroke) return;
    for (const id of stroke.ids) { const b = built.get(id); if (b) b.group.visible = true; }
    try { renderer.domElement.releasePointerCapture(stroke.pointerId); } catch { /* already released */ }
    stroke = null; controls.enabled = true; strokeDots.clear();
  }
  renderer.domElement.addEventListener('pointerleave', () => placeRing(null));

  // ── sculpt strokes: dabs while the cursor moves, and on a timer while it is held still ──
  let sStroke: { s: SculptStroke; tool: SculptBrush['tool']; at: THREE.Vector3 | null; last: THREE.Vector3 | null; timer: number; pointerId: number } | null = null;
  function sculptDab(p: THREE.Vector3) {
    if (!sStroke) return;
    sStroke.last = p.clone();
    // over a hill the stroke already knows the ground under it; elsewhere the cursor is on the ground
    if (sStroke.s.dab(p.x, p.z, p.y).length) { terrainOverride = sStroke.s.heights; showTerrain(sStroke.s.heights); }
    statusEl.textContent = `${SCULPT_INFO[sStroke.tool].name} · ${sStroke.s.touched.size} m² changed in this stroke`;
  }
  function startSculpt(e: PointerEvent) {
    const p = groundPoint();
    placeRing(p);
    if (!p || !sculpt) return;
    sStroke = { s: new SculptStroke(project.terrain, sculpt, baseAt), tool: sculpt.tool, at: p.clone(), last: null, timer: 0, pointerId: e.pointerId };
    controls.enabled = false;
    try { renderer.domElement.setPointerCapture(e.pointerId); } catch { /* no live pointer */ }
    sculptDab(p);
    // holding still keeps raising (or lowering) where the cursor is
    sStroke.timer = window.setInterval(() => { if (sStroke?.at && sStroke.tool !== 'flatten') sculptDab(sStroke.at); }, 120);
  }
  function moveSculpt() {
    const p = groundPoint();
    placeRing(p);
    if (!sStroke || !p || !sculpt) return;
    sStroke.at = p.clone();
    if (!sStroke.last || Math.hypot(sStroke.last.x - p.x, sStroke.last.z - p.z) >= Math.max(0.5, sculpt.radius * 0.25)) sculptDab(p);
  }
  function endSculpt(e: PointerEvent) {
    const st = sStroke!;
    sStroke = null;
    clearInterval(st.timer);
    controls.enabled = true;
    try { renderer.domElement.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    const { set, ground } = st.s.changes();
    for (const [k, g] of Object.entries(ground)) baseCache.set(k, g);
    if (Object.keys(set).length) {
      post({ type: 'sculpted', tool: st.tool, set, ground });
      // keep showing the stroke until the Studio sends the level back; put it back if it never does
      setTimeout(() => { if (terrainOverride === st.s.heights) { terrainOverride = null; terrainShown = undefined; redraw(); } }, 1500);
    } else { terrainOverride = null; terrainShown = undefined; }
    redraw();
  }
  function cancelSculpt() {
    if (!sStroke) return;
    clearInterval(sStroke.timer);
    try { renderer.domElement.releasePointerCapture(sStroke.pointerId); } catch { /* already released */ }
    sStroke = null; controls.enabled = true;
    terrainOverride = null; terrainShown = undefined; redraw();
  }

  // ── studio messages ──
  let flyTo: THREE.Vector3 | null = null;
  window.addEventListener('message', (e) => {
    if (!isStudioMessage(e.data)) return;
    const msg = e.data;
    if (msg.type === 'level') { project = msg.level; pathOverride = null; if (!sStroke) terrainOverride = null; if (!drag && !(gizmo as any).dragging) redraw(); }
    else if (msg.type === 'select') { selected = msg.id; redraw(); }
    else if (msg.type === 'frame') {
      const m = effectiveMarkers(project, defaults).find(x => x.id === msg.id);
      const inst = project.instances.find(i => i.id === msg.id);
      const zb = triggers().find(z => z.id === msg.id)?.box;
      const at = m?.pos ?? inst?.pos ?? zb?.center ?? project.paths?.find(t => t.id === msg.id)?.points[0];
      if (at) { selected = msg.id; redraw(); flyTo = new THREE.Vector3(...at); }
    }
    else if (msg.type === 'arm') { armed = msg.prefab && (prefabById(msg.prefab) || (isLibraryPrefab(msg.prefab) && assets.has(libraryAssetId(msg.prefab)!))) ? msg.prefab : null; if (!brushOn() && stroke) cancelStroke(); redraw(); }
    else if (msg.type === 'tool') { tool = msg.tool; applyTool(); }
    else if (msg.type === 'pathTool') { drawing = msg.kind ? { kind: msg.kind, points: [] } : null; if (drawing) { armed = null; pickingStart = false; if (stroke) cancelStroke(); } redraw(); }
    else if (msg.type === 'sculpt') {
      sculpt = msg.brush ? clampSculpt(msg.brush) : null;
      if (sculpt) { armed = null; pickingStart = false; drawing = null; if (stroke) cancelStroke(); setTimeout(() => { baseWorld ??= levelGround(level.group); }, 50); } // the ground lookup takes a moment: build it now, not mid-stroke
      else cancelSculpt();
      redraw();
    }
    else if (msg.type === 'brush') { brush = msg.brush ? clampBrush(msg.brush) : null; if (!brushOn() && stroke) cancelStroke(); redraw(); }
    else if (msg.type === 'pickStart') { pickingStart = msg.on; if (pickingStart) armed = null; redraw(); }
    else if (msg.type === 'asset') { if (!assets.has(msg.assetId)) { assets.set(msg.assetId, { name: msg.name, glb: msg.glb }); syncProps(); } }
  });
  post({ type: 'ready', defaults });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ── loop ──
  const clock = new THREE.Clock();
  let acc = 0, frames = 0, ms = 0;
  const proj = new THREE.Vector3();
  renderer.setAnimationLoop(() => {
    const t0 = performance.now();
    const dt = Math.min(clock.getDelta(), 0.1);
    if (flyTo) {
      const delta = tmp.copy(flyTo).sub(controls.target).multiplyScalar(Math.min(1, dt * 6));
      controls.target.add(delta); camera.position.add(delta);
      if (delta.lengthSq() < 1e-4) flyTo = null;
    }
    controls.update();
    level.update(dt, 0, 0);
    // path points: about the same size on screen however far the camera is
    for (const grp of [handles, draftRoot]) for (const h of grp.children) if (h.userData.handle !== undefined) h.scale.setScalar(Math.max(1, h.position.distanceTo(camera.position) * 0.03));
    const selGroup = selected ? built.get(selected)?.group : undefined;
    selBox.visible = !!selGroup;
    if (selGroup) selBox.box.setFromObject(selGroup);
    renderer.render(scene, camera);
    // label the selection
    const selM = selected ? effectiveMarkers(project, defaults).find(m => m.id === selected) : undefined;
    const selI = selected ? project.instances.find(i => i.id === selected) : undefined;
    const at = selM ? [selM.pos[0], selM.pos[1] + 3.6, selM.pos[2]] : selGroup ? [selBox.box.getCenter(tmp).x, selBox.box.max.y + 0.8, tmp.z] : null;
    if (at) {
      proj.set(at[0], at[1], at[2]).project(camera);
      labelEl.style.display = proj.z < 1 ? 'block' : 'none';
      labelEl.style.left = `${(proj.x * 0.5 + 0.5) * window.innerWidth}px`;
      labelEl.style.top = `${(-proj.y * 0.5 + 0.5) * window.innerHeight}px`;
      labelEl.textContent = selM ? markerLabel(selM) : prefabById(selI!.prefab)?.name ?? libraryName(selI!) ?? selI!.prefab;
    } else labelEl.style.display = 'none';
    ms += performance.now() - t0; frames++; acc += dt;
    if (acc >= 0.5) {
      const info = (renderer as any).info?.render ?? {};
      post({ type: 'stats', frameMs: round(ms / frames), draws: info.drawCalls ?? info.calls ?? 0, triangles: info.triangles ?? 0 });
      acc = 0; frames = 0; ms = 0;
    }
  });
  (window as any).riftStudio = { defaults: () => defaults, project: () => project, select, props: () => [...built.keys()], scene, camera, controls, collision };
}

const SCULPT_RING: Record<SculptBrush['tool'], number> = { raise: 0x4ade80, lower: 0xf97316, smooth: 0x38bdf8, flatten: 0xfacc15 };

boot().catch((err) => {
  console.error('[rift-studio]', err);
  document.getElementById('loading')!.textContent = `World view failed: ${err?.message ?? err}`;
});
