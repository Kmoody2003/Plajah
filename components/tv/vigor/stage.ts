// Channel 8.8 Vigor — the 3D studio: gym floor with two coaches, a presenter spot for the magazine, and the
// platform's anatomy models for "muscles working" and the body lesson.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HOSTS, type HostId } from '../../../services/vigor/content';
import { EXERCISES, type ExerciseId } from '../../../services/vigor/exercises';
import { FLOOR_MOVES } from './motion';
import { loadPresenter, type Presenter } from './presenter';

export interface StageView {
  mode: 'gym' | 'host' | 'body' | 'board';
  exercise?: ExerciseId;
  /** reps done as a fraction */
  reps: number;
  t: number;
  /** who is speaking now, if anyone */
  speaking: HostId | null;
  host?: HostId;
  /** show the working muscles beside the coaches */
  muscles?: boolean;
  anatomy?: { system: string; highlight: RegExp };
}

interface Anatomy { group: THREE.Group; meshes: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; name: string }[]; lit: string }

const SYSTEM_TINT: Record<string, number> = { skeletal: 0xece4d2, muscular: 0xb23b3b, visceral: 0xc47b6f, cardiovascular: 0xb83232, nervous: 0xe2c24e };

export class VigorStage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 40);
  private anatomyScene = new THREE.Scene();
  private anatomyCamera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
  private presenters = new Map<HostId, Presenter | 'loading' | 'failed'>();
  private anatomy = new Map<string, Anatomy | 'loading' | 'failed'>();
  private mats: THREE.Mesh[] = [];
  private bench = new THREE.Group();
  private desk: THREE.Mesh;
  private disposed = false;
  private width = 0; private height = 0;

  constructor(canvas: HTMLCanvasElement) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    r.shadowMap.enabled = true;
    r.autoClear = false;

    this.scene.background = new THREE.Color(0x07060b);
    this.scene.fog = new THREE.Fog(0x07060b, 7, 14);
    for (const s of [this.scene, this.anatomyScene]) {
      s.add(new THREE.HemisphereLight(0xf2eeff, 0x4a3a60, 1.7));
      const key = new THREE.DirectionalLight(0xfff1e0, 2.2);
      key.position.set(2.5, 4, 3);
      if (s === this.scene) {
        key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024);
        Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 });
      }
      const rim = new THREE.DirectionalLight(0xc65cff, 1.1);
      rim.position.set(-3, 2, -2.5);
      const fill = new THREE.DirectionalLight(0xdfe6ff, 0.8);
      fill.position.set(-1.5, 1.6, 3.5);
      s.add(key, rim, fill);
    }
    const floor = new THREE.Mesh(new THREE.CircleGeometry(7, 48), new THREE.MeshStandardMaterial({ color: 0x2a2236, roughness: 0.65 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    for (const [i, color] of [0x7b2ff7, 0xf72fae].entries()) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6 + i * 0.5, 0.012, 8, 96), new THREE.MeshBasicMaterial({ color }));
      ring.position.set(0, 0.9, -3.2 - i * 0.3);
      this.scene.add(ring);
    }
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.Mesh(new THREE.BoxGeometry(2, 0.012, 0.72), new THREE.MeshStandardMaterial({ color: 0x4a2c7a, roughness: 0.9 }));
      mat.receiveShadow = true;
      this.mats.push(mat);
      this.scene.add(mat);
    }
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.6 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.4), wood);
    this.bench.add(seat);
    for (const [x, z] of [[-0.19, -0.16], [0.19, -0.16], [-0.19, 0.16], [0.19, 0.16]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1, 0.045), wood);
      leg.position.set(x, 0, z);
      leg.name = 'leg';
      this.bench.add(leg);
    }
    this.scene.add(this.bench);
    this.desk = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.02, 0.4), new THREE.MeshStandardMaterial({ color: 0x3a2860, roughness: 0.4, metalness: 0.2 }));
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.025, 0.02), new THREE.MeshBasicMaterial({ color: 0xf72fae }));
    trim.position.set(0, 0.48, 0.21);
    this.desk.add(trim);
    this.scene.add(this.desk);
  }

  resize(w: number, h: number): void {
    if (!w || !h || (w === this.width && h === this.height)) return;
    this.width = w; this.height = h;
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private presenter(id: HostId): Presenter | null {
    const p = this.presenters.get(id);
    if (p === undefined) {
      this.presenters.set(id, 'loading');
      loadPresenter(HOSTS[id].look, HOSTS[id].wear).then(
        (made) => {
          if (this.disposed) return made.dispose();
          made.group.visible = false;
          this.scene.add(made.group);
          this.presenters.set(id, made);
        },
        (e) => { console.warn('[vigor] presenter', id, e); this.presenters.set(id, 'failed'); },
      );
      return null;
    }
    return typeof p === 'string' ? null : p;
  }

  private model(system: string): Anatomy | null {
    const a = this.anatomy.get(system);
    if (a === undefined) {
      this.anatomy.set(system, 'loading');
      new GLTFLoader().loadAsync(`/models/anatomy/${system}.glb`).then((gltf) => {
        if (this.disposed) return;
        const inner = gltf.scene;
        const meshes: Anatomy['meshes'] = [];
        inner.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mat = new THREE.MeshStandardMaterial({ color: SYSTEM_TINT[system] ?? 0xc47b6f, roughness: 0.55 });
          mesh.material = mat;
          meshes.push({ mesh, mat, name: (mesh.name || '').replace(/_/g, ' ') });
        });
        // stand it up, then fit it to 2 units tall around the origin
        let box = new THREE.Box3().setFromObject(inner);
        const size = box.getSize(new THREE.Vector3());
        if (size.z > size.y * 1.3) inner.rotation.x = -Math.PI / 2;
        inner.updateMatrixWorld(true);
        box = new THREE.Box3().setFromObject(inner);
        const s = 2 / Math.max(...box.getSize(new THREE.Vector3()).toArray());
        const centre = box.getCenter(new THREE.Vector3());
        const holder = new THREE.Group();
        holder.add(inner);
        inner.position.sub(centre);
        holder.scale.setScalar(s);
        const group = new THREE.Group();
        group.add(holder);
        group.visible = false;
        this.anatomyScene.add(group);
        this.anatomy.set(system, { group, meshes, lit: '' });
      }).catch((e) => { console.warn('[vigor] anatomy', system, e); this.anatomy.set(system, 'failed'); });
      return null;
    }
    return typeof a === 'string' ? null : a;
  }

  private light(a: Anatomy, re: RegExp): void {
    if (a.lit === re.source) return;
    a.lit = re.source;
    for (const { mat, name } of a.meshes) {
      const hit = re.test(name) && !/bursa|fascia|sheath/i.test(name);
      mat.color.set(hit ? 0xff7a45 : 0x6f6a80);
      mat.emissive.set(hit ? 0xff4d1f : 0x000000);
      mat.emissiveIntensity = hit ? 0.45 : 0;
      mat.transparent = !hit;
      mat.opacity = hit ? 1 : 0.28;
      mat.depthWrite = hit;
      mat.needsUpdate = true;
    }
  }

  private drawAnatomy(system: string, highlight: RegExp, rect: [number, number, number, number], spin: number): void {
    const a = this.model(system);
    if (!a) return;
    this.light(a, highlight);
    for (const other of this.anatomy.values()) if (typeof other !== 'string') other.group.visible = other === a;
    a.group.rotation.y = spin;
    const [x, y, w, h] = [rect[0] * this.width, rect[1] * this.height, rect[2] * this.width, rect[3] * this.height];
    this.anatomyCamera.aspect = w / h;
    this.anatomyCamera.position.set(0, 0, 4.4);
    this.anatomyCamera.updateProjectionMatrix();
    this.renderer.setViewport(x, y, w, h);
    this.renderer.setScissor(x, y, w, h);
    this.renderer.setScissorTest(true);
    this.renderer.clearDepth();
    this.renderer.render(this.anatomyScene, this.anatomyCamera);
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, this.width, this.height);
  }

  render(view: StageView, dt: number): void {
    if (this.disposed || !this.width) return;
    const gym = view.mode === 'gym';
    const floorMove = gym && !!view.exercise && FLOOR_MOVES.has(view.exercise);
    for (const p of this.presenters.values()) if (typeof p !== 'string') p.group.visible = false;
    this.bench.visible = false;
    this.desk.visible = false;
    for (const m of this.mats) m.visible = floorMove;

    if (gym) {
      const easierId = view.exercise ? EXERCISES[view.exercise].easier ?? view.exercise : undefined;
      const spots: [HostId, THREE.Vector3, ExerciseId | undefined][] = [
        ['coach', floorMove ? new THREE.Vector3(-0.15, 0, 0.35) : new THREE.Vector3(-0.1, 0, 0.15), view.exercise],
        ['easier', floorMove ? new THREE.Vector3(0.75, 0, -1.25) : new THREE.Vector3(1.25, 0, -0.45), easierId],
      ];
      spots.forEach(([id, at, move], i) => {
        const p = this.presenter(id);
        const yaw = floorMove ? Math.PI / 2 : view.exercise === 'jacks' || view.exercise === 'arm-circles' || view.exercise === 'side-reach' ? 0.1 : 0.6;
        this.mats[i].position.set(at.x, 0.006, at.z);
        if (!p) return;
        p.group.visible = true;
        p.group.position.copy(at);
        p.group.rotation.y = view.exercise ? yaw : 0;
        if (!view.exercise) p.motion.idle(view.t + i, view.speaking === id);
        else {
          // the easier coach keeps the same rep count so both stay in step
          p.motion.exercise(move!, { reps: view.reps, t: view.t });
          if (move === 'chair-squat') {
            const { height, z } = p.motion.bench;
            this.bench.visible = true;
            this.bench.position.set(at.x + Math.sin(yaw) * z, 0, at.z + Math.cos(yaw) * z);
            this.bench.rotation.y = yaw;
            for (const c of this.bench.children) {
              if (c.name === 'leg') { c.scale.y = height - 0.06; c.position.y = (height - 0.06) / 2; }
              else c.position.y = height - 0.03;
            }
          }
        }
        p.tick(dt, view.speaking === id);
      });
      this.camera.position.set(0.1, floorMove ? 1.4 : 1.15, floorMove ? 3.5 : 3.8);
      this.camera.lookAt(0.1, floorMove ? 0.22 : 0.72, 0);
    } else if (view.mode === 'host' && view.host) {
      const p = this.presenter(view.host);
      const seatedDesk = view.host === 'anchor';
      if (p) {
        p.group.visible = true;
        p.group.position.set(0.92, 0, 0);
        p.group.rotation.y = -0.3;
        p.motion.idle(view.t, view.speaking === view.host);
        p.tick(dt, view.speaking === view.host);
      }
      this.desk.visible = seatedDesk;
      this.desk.position.set(0.92, 0.51, 0.42);
      this.camera.position.set(0.1, 1.38, 3.0);
      this.camera.lookAt(0.1, 1.22, 0);
    }

    this.renderer.setViewport(0, 0, this.width, this.height);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    if (view.mode === 'body' && view.anatomy) this.drawAnatomy(view.anatomy.system, view.anatomy.highlight, [0.52, 0.06, 0.46, 0.88], view.t * 0.25);
    else if (gym && view.muscles && view.exercise) this.drawAnatomy('muscular', EXERCISES[view.exercise].meshes, [0.78, 0.2, 0.22, 0.64], view.t * 0.6);
  }

  /** true once both coaches are dressed */
  get ready(): boolean { return (['coach', 'easier'] as HostId[]).every((id) => typeof this.presenters.get(id) === 'object'); }

  /** start loading an anatomy model before its segment comes round */
  prepare(system: string): void { this.model(system); }

  /** fetch the hosts and the muscle model ahead of the first class */
  preload(): void {
    this.presenter('coach'); this.presenter('easier'); this.model('muscular');
  }

  dispose(): void {
    this.disposed = true;
    for (const p of this.presenters.values()) if (typeof p !== 'string') p.dispose();
    for (const s of [this.scene, this.anatomyScene]) s.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh) (m.material as THREE.Material).dispose?.();
    });
    this.renderer.dispose();
  }
}
