// Code-built birds of prey: a species is a table row (sizes, plumage, wing shape), not new code. The body, head and
// legs are shaded shells; wings and tail are feather cards on a small pivot rig (shoulder → elbow → wrist), so one
// bird can perch with its wings folded, beat, glide and bank. Feathers come from one canvas atlas per species
// (vane, rachis, bars), alpha-tested, so the silhouette reads even far off.
// First bird: Hayate, Lady Sayo's father's goshawk (the opening, opening.ts). Add raptors to SPECIES.
import * as THREE from 'three/webgpu';
import { color, mix, smoothstep, positionLocal, normalLocal, sin, float } from 'three/tsl';

export interface BirdSpecies {
  name: string;
  /** Body (shell) half-sizes, metres: width, height, length. */
  body: [number, number, number];
  head: number;
  /** Arm, forearm and hand lengths (one wing). */
  wing: [number, number, number];
  primaries: { n: number; len: number; w: number };
  secondaries: { n: number; len: number; w: number };
  tail: { n: number; len: number; w: number };
  plumage: { back: number; under: number; bar: number; cap: number; brow: number; eye: number; cere: number; feet: number; feather: number; featherBar: number };
  /** Wing beats per second at full effort. */
  beatHz: number;
}

export const SPECIES: Record<string, BirdSpecies> = {
  // Northern goshawk (Accipiter gentilis), adult female: ~60 cm long, ~1.15 m span. Slate-grey back, white underparts
  // finely barred grey, a dark cap over a white brow, an orange-red eye, yellow cere and feet; short broad wings and a
  // long barred tail, a forest hunter. The ōtaka of Japanese falconry.
  goshawk: {
    name: 'Northern goshawk',
    body: [0.075, 0.085, 0.17], head: 0.042,
    wing: [0.1, 0.13, 0.08],
    primaries: { n: 10, len: 0.25, w: 0.045 }, secondaries: { n: 12, len: 0.17, w: 0.05 },
    tail: { n: 12, len: 0.27, w: 0.055 },
    plumage: { back: 0x4b5661, under: 0xe9e5dc, bar: 0x6d6a66, cap: 0x23272c, brow: 0xf2efe8, eye: 0xd3501a, cere: 0xd9b23a, feet: 0xe0b83a, feather: 0x56626c, featherBar: 0x2f363d },
    beatHz: 4.2,
  },
};

/**
 * A feather atlas: one card, base at v=0, tip at v=1; alpha cuts the vane's outline. `bars` sets how strongly it is
 * barred (flight and tail feathers are banded; the coverts over them are near plain with a pale edge, per the sheet).
 */
function featherTexture(sp: BirdSpecies, bars = 0.85) {
  const W = 128, H = 512;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(sp.plumage.feather), bar = new THREE.Color(sp.plumage.featherBar);
  const css = (col: THREE.Color, a = 1) => `rgba(${(col.r * 255) | 0},${(col.g * 255) | 0},${(col.b * 255) | 0},${a})`;
  g.clearRect(0, 0, W, H);
  // the vane: a long leaf, rounded at the tip, narrow at the quill (canvas y=0 is the tip); the outer vane narrower
  const cx = W * 0.47;
  g.beginPath(); g.moveTo(cx, H - 4);
  g.bezierCurveTo(W * 0.1, H * 0.78, W * 0.04, H * 0.16, cx, 5); g.bezierCurveTo(W * 0.98, H * 0.16, W * 0.95, H * 0.78, cx, H - 4); g.closePath();
  // the vane darkens toward its edges and its base (where the next feather covers it)
  const lg = g.createLinearGradient(0, 0, W, 0);
  lg.addColorStop(0, css(base.clone().multiplyScalar(0.72))); lg.addColorStop(0.47, css(base.clone().multiplyScalar(1.08))); lg.addColorStop(1, css(base.clone().multiplyScalar(0.8)));
  g.fillStyle = lg; g.fill();
  g.save(); g.clip();
  // soft dark bars, each a little wavy and closer together toward the tip
  if (bars > 0) for (let y = 30, k = 0; y < H - 30; y += 44 - k * 1.5, k++) {
    const bg = g.createLinearGradient(0, y - 8, 0, y + 14);
    bg.addColorStop(0, css(bar, 0)); bg.addColorStop(0.45, css(bar, bars)); bg.addColorStop(1, css(bar, 0));
    g.fillStyle = bg; g.beginPath(); g.moveTo(0, y + 4);
    for (let x = 0; x <= W; x += 16) g.lineTo(x, y + Math.sin(x * 0.08 + k) * 3 - (Math.abs(x - cx) / W) * 10);
    g.lineTo(W, y + 22); g.lineTo(0, y + 22); g.closePath(); g.fill();
  }
  // barbs: fine strokes slanting from the rachis toward the tip
  for (let i = 0; i < 420; i++) {
    const y = Math.random() * H, side = Math.random() < 0.5 ? -1 : 1, len = 20 + Math.random() * 50;
    g.strokeStyle = css(base.clone().multiplyScalar(0.7 + Math.random() * 0.55), 0.22); g.lineWidth = 1;
    g.beginPath(); g.moveTo(cx, y); g.lineTo(cx + side * len, y - len * 0.45); g.stroke();
  }
  // the pale fringe round the tip
  const tg = g.createLinearGradient(0, 0, 0, 40); tg.addColorStop(0, 'rgba(225,222,212,0.55)'); tg.addColorStop(1, 'rgba(225,222,212,0)');
  g.fillStyle = tg; g.fillRect(0, 0, W, 40);
  g.restore();
  g.strokeStyle = 'rgba(215,210,195,0.85)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx, H); g.lineTo(cx, 10); g.stroke();   // rachis
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** A feather card: root at the origin, lying in the local XZ plane, pointing down -Z. */
function featherGeo(len: number, w: number) {
  const g = new THREE.PlaneGeometry(w, len, 1, 3);
  g.rotateX(-Math.PI / 2); g.translate(0, 0, -len / 2);
  // a little camber along its length, so a spread wing isn't a flat board
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const z = -p.getZ(i) / len; p.setY(i, -0.12 * len * z * (1 - z)); }
  // tip at v=1 (canvas top), root at v=0
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, -p.getZ(i) / len);
  g.computeVertexNormals();
  return g;
}

export interface BirdPose {
  /** 0 spread … 1 folded against the body. */
  fold: number;
  /** Wing-beat effort 0 (glide) … 1. */
  beat: number;
  /** Bank (roll) in radians, + to the right. */
  bank: number;
  /** Tail spread 0 closed … 1 fanned. */
  fan: number;
  /** Legs: 0 tucked in flight … 1 down to perch or grip. */
  legs: number;
}

/** A bird of prey, forward +Z, up +Y, the origin at its centre of mass. */
export class Bird {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  readonly pose: BirdPose = { fold: 1, beat: 0, bank: 0, fan: 0.2, legs: 1 };
  /** The foot (where it perches, and where a carried letter hangs): local to `body`. */
  readonly foot = new THREE.Object3D();
  private wings: { shoulder: THREE.Object3D; elbow: THREE.Object3D; wrist: THREE.Object3D; side: number; prim: THREE.Object3D[]; sec: THREE.Object3D[]; folded: THREE.Object3D }[] = [];
  private tail: THREE.Object3D[] = [];
  private legs: THREE.Object3D[] = [];
  private phase = Math.random() * 6;
  private head = new THREE.Group();
  private headT = 0; private headYaw = 0; private headGoal = 0;

  constructor(readonly sp: BirdSpecies = SPECIES.goshawk, o: { letter?: boolean } = {}) {
    const P = sp.plumage;
    // ── shells: the body barred underneath, the head capped and browed ──
    const bodyMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
    const under = smoothstep(float(0.05), float(-0.35), normalLocal.y);
    const bars = smoothstep(float(0.55), float(0.85), sin(positionLocal.z.mul(170).add(sin(positionLocal.x.mul(90)).mul(0.8))));
    // the mantle (back): rows of overlapping feathers, each paler at its edge (the sheet's top view)
    const scale = smoothstep(float(0.55), float(0.95), sin(positionLocal.x.mul(140)).mul(sin(positionLocal.z.mul(110).add(positionLocal.x.abs().mul(70)))).abs());
    const back = mix(color(P.back), color(P.back).mul(1.35), scale.mul(0.45));
    bodyMat.colorNode = mix(back, mix(color(P.under), color(P.bar), bars.mul(0.75)), under);
    const b = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), bodyMat);
    b.scale.set(...sp.body); b.position.z = 0; b.castShadow = true;
    // the breast fuller and lower than the back
    const breast = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), bodyMat);
    breast.scale.set(sp.body[0] * 0.95, sp.body[1] * 0.85, sp.body[2] * 0.55); breast.position.set(0, -sp.body[1] * 0.18, sp.body[2] * 0.42); breast.castShadow = true;
    this.body.add(b, breast);
    // head: dark cap, a white brow stripe over the eye, a pale cheek and throat
    const r = sp.head;
    const headMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
    const y = positionLocal.y.div(r), side = positionLocal.x.abs().div(r);
    const cap = smoothstep(float(0.15), float(0.45), y);
    const brow = smoothstep(float(0.05), float(0.12), y).mul(smoothstep(float(0.32), float(0.22), y)).mul(smoothstep(float(0.5), float(0.75), side));
    headMat.colorNode = mix(mix(mix(color(P.under), color(P.back), smoothstep(float(-0.2), float(0.1), y)), color(P.cap), cap), color(P.brow), brow);
    const h = new THREE.Mesh(new THREE.SphereGeometry(r, 22, 16), headMat); h.scale.set(1, 0.95, 1.1); h.castShadow = true;
    this.head.add(h);
    this.head.position.set(0, sp.body[1] * 0.55, sp.body[2] * 0.95);
    this.body.add(this.head);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(r * 0.26, 12, 8), new THREE.MeshStandardNodeMaterial({ color: P.eye, roughness: 0.15 }));
      eye.position.set(s * r * 0.72, r * 0.18, r * 0.45); this.head.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(r * 0.13, 10, 6), new THREE.MeshStandardNodeMaterial({ color: 0x050505, roughness: 0.05 }));
      pupil.position.set(s * r * 0.92, r * 0.18, r * 0.52); this.head.add(pupil);
    }
    // the hooked beak and the yellow cere
    const beakMat = new THREE.MeshStandardNodeMaterial({ color: 0x2a2c30, roughness: 0.35 });
    const beak = new THREE.Mesh(new THREE.ConeGeometry(r * 0.32, r * 0.85, 10), beakMat);
    beak.rotation.x = Math.PI / 2 + 0.55; beak.position.set(0, -r * 0.05, r * 1.15); this.head.add(beak);
    const cere = new THREE.Mesh(new THREE.SphereGeometry(r * 0.3, 10, 8), new THREE.MeshStandardNodeMaterial({ color: P.cere, roughness: 0.6 }));
    cere.scale.set(1, 0.8, 0.7); cere.position.set(0, r * 0.12, r * 0.88); this.head.add(cere);

    // ── feathers ──
    const tex = featherTexture(sp);
    const fMat = new THREE.MeshStandardNodeMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
    const foldMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
    foldMat.colorNode = mix(color(P.back), color(P.featherBar), smoothstep(float(0.6), float(0.9), sin(positionLocal.z.mul(60))).mul(0.35));
    const card = (len: number, w: number) => { const m = new THREE.Mesh(featherGeo(len, w), fMat); m.castShadow = true; return m; };
    const covMat = new THREE.MeshStandardNodeMaterial({ map: featherTexture(sp, 0.25), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
    const covert = (len: number, w: number) => { const m = new THREE.Mesh(featherGeo(len, w), covMat); m.castShadow = true; return m; };
    // the tail: a fan from the rump
    const tailRoot = new THREE.Object3D(); tailRoot.position.set(0, sp.body[1] * 0.1, -sp.body[2] * 0.82); this.body.add(tailRoot);
    for (let i = 0; i < sp.tail.n; i++) { const f = new THREE.Object3D(); f.add(card(sp.tail.len, sp.tail.w)); f.position.y = i * 0.0012; tailRoot.add(f); this.tail.push(f); }
    // wings: shoulder → elbow → wrist, the secondaries on the forearm, the primaries on the hand
    const [arm, fore, hand] = sp.wing;
    for (const s of [-1, 1]) {
      const shoulder = new THREE.Object3D(); shoulder.position.set(s * sp.body[0] * 0.75, sp.body[1] * 0.45, sp.body[2] * 0.35);
      const elbow = new THREE.Object3D(); elbow.position.x = s * arm; shoulder.add(elbow);
      const wrist = new THREE.Object3D(); wrist.position.x = s * fore; elbow.add(wrist);
      // coverts: a broad card over the arm, so the leading edge is closed
      const cov = covert(sp.secondaries.len * 0.55, arm * 1.1); cov.position.set(s * arm * 0.5, 0.004, 0.01); shoulder.add(cov);
      // greater coverts (half over the secondaries) and lesser coverts (a short row at the leading edge), on the
      // forearm and the arm, each row a step higher so the rows lie over one another like the sheet's wing
      const rows: [THREE.Object3D, number, number][] = [[elbow, -arm * 0.15, fore], [shoulder, 0, arm]];
      for (const [joint, x0, span] of rows) for (const [n, len, w, y, z] of [[8, 0.5, 0.042, 0.02, 0.012], [7, 0.3, 0.036, 0.026, 0.03]] as const) {
        for (let i = 0; i < n; i++) {
          const k = i / (n - 1), f = covert(sp.secondaries.len * len * (1 - 0.15 * k), w);
          f.position.set(s * (x0 + span * k), y + 0.0008 * i, z); f.rotation.y = -s * 0.08; joint.add(f);
        }
      }
      const sec: THREE.Object3D[] = [], prim: THREE.Object3D[] = [];
      for (let i = 0; i < sp.secondaries.n; i++) {
        const f = new THREE.Object3D(); const k = i / (sp.secondaries.n - 1);
        f.position.set(s * (-arm * 0.6 + (arm * 0.6 + fore) * k), 0.0015 * i, 0); f.add(card(sp.secondaries.len * (1 - 0.1 * k), sp.secondaries.w));
        elbow.add(f); sec.push(f);
      }
      for (let i = 0; i < sp.primaries.n; i++) {
        const f = new THREE.Object3D(); const k = i / (sp.primaries.n - 1);
        f.position.set(s * hand * k, 0.0015 * (sp.primaries.n - i), 0.005 * k);
        // a goshawk's hand: the outer primaries shorter, the "fingers" of a short broad wing
        f.add(card(sp.primaries.len * (1 - 0.32 * Math.max(0, k - 0.55) / 0.45), sp.primaries.w)); wrist.add(f); prim.push(f);
      }
      this.body.add(shoulder);
      // the folded wing: the closed wing laid along the flank (back-coloured shell), its primaries crossing over the
      // rump toward the tail. Shown as the open rig folds away (a real fold is a 3-joint zigzag the cards can't follow).
      const folded = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), foldMat);
      shell.scale.set(sp.body[0] * 0.42, sp.body[1] * 0.55, sp.body[2] * 0.95); shell.position.set(s * sp.body[0] * 0.72, sp.body[1] * 0.22, -sp.body[2] * 0.12); shell.castShadow = true;
      folded.add(shell);
      for (let i = 0; i < 4; i++) { const f = card(sp.primaries.len * 0.85, sp.primaries.w * 0.9); f.position.set(s * (sp.body[0] * 0.55 - i * 0.006), sp.body[1] * 0.3 + i * 0.002, -sp.body[2] * 0.2); f.rotation.y = s * 0.12; folded.add(f); }
      this.body.add(folded);
      this.wings.push({ shoulder, elbow, wrist, side: s, prim, sec, folded });
    }
    // legs: yellow tarsi and dark talons; the foot is where it grips
    const legMat = new THREE.MeshStandardNodeMaterial({ color: P.feet, roughness: 0.55 });
    const talMat = new THREE.MeshStandardNodeMaterial({ color: 0x15161a, roughness: 0.3 });
    const thighMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }); thighMat.colorNode = mix(color(P.under), color(P.bar), bars.mul(0.6));
    for (const s of [-1, 1]) {
      const hip = new THREE.Object3D(); hip.position.set(s * 0.03, -sp.body[1] * 0.55, sp.body[2] * 0.05);
      const thigh = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), thighMat); thigh.scale.set(0.025, 0.04, 0.03); thigh.position.y = -0.01; hip.add(thigh);
      const tars = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.008, 0.075, 8), legMat); tars.position.y = -0.065; hip.add(tars);
      for (let t = 0; t < 4; t++) {
        const a = t < 3 ? (t - 1) * 0.5 : Math.PI;
        const toe = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.035, 6), legMat);
        toe.rotation.set(Math.PI / 2, 0, 0); toe.position.set(Math.sin(a) * 0.017, -0.1, Math.cos(a) * 0.017); toe.rotation.y = a; hip.add(toe);
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.014, 6), talMat);
        claw.position.set(Math.sin(a) * 0.035, -0.104, Math.cos(a) * 0.035); claw.rotation.set(Math.cos(a) * 2.1, 0, -Math.sin(a) * 2.1); hip.add(claw);
      }
      this.body.add(hip); this.legs.push(hip);
    }
    this.foot.position.set(0, -sp.body[1] * 0.55 - 0.1, sp.body[2] * 0.05); this.body.add(this.foot);
    // the letter: a small roll of washi bound to the right leg with a red cord
    if (o.letter) {
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 10), new THREE.MeshStandardNodeMaterial({ color: 0xf1ebdc, roughness: 0.9 }));
      roll.position.set(0.011, -0.05, 0); this.legs[1].add(roll);
      const cord = new THREE.Mesh(new THREE.TorusGeometry(0.0095, 0.0018, 6, 14), new THREE.MeshStandardNodeMaterial({ color: 0xa8231c, roughness: 0.7 }));
      cord.rotation.x = Math.PI / 2; cord.position.copy(roll.position); this.legs[1].add(cord);
    }
    this.group.add(this.body);
    this.update(0);
  }

  /** Pose the rig from `pose`; a perched hawk looks about in quick snaps, then holds. */
  update(dt: number) {
    const p = this.pose, sp = this.sp;
    const beatW = Math.PI * 2 * sp.beatHz * (0.75 + 0.25 * p.beat);
    this.phase += dt * (p.beat > 0.02 ? beatW : 0);
    const s1 = Math.sin(this.phase), lag = Math.sin(this.phase - 0.9);
    const open = 1 - p.fold;
    for (const w of this.wings) {
      const sd = w.side;
      // open: the arm out to the side, swept back a little at the wrist; the beat is a roll at the shoulder with the
      // hand trailing it. Folding shrinks the open rig into the shoulder as the closed wing takes over.
      w.shoulder.visible = open > 0.03; w.shoulder.scale.setScalar(Math.max(0.03, open));
      w.folded.visible = p.fold > 0.03; w.folded.scale.set(1, 1, Math.max(0.05, p.fold));
      w.shoulder.rotation.set(0, sd * 0.12, sd * (0.1 + 0.85 * p.beat * s1));
      w.elbow.rotation.set(0, sd * 0.05, sd * 0.25 * p.beat * lag);
      w.wrist.rotation.set(0, sd * 0.25, sd * 0.35 * p.beat * lag);
      // the primaries fan from back to out-and-back (a card points -Z; turning it by -side swings it outward)
      w.prim.forEach((f, i) => { const k = i / (w.prim.length - 1); f.rotation.y = -sd * (0.05 + 1.05 * k); });
      w.sec.forEach((f) => { f.rotation.y = 0; });
    }
    this.tail.forEach((f, i) => { const k = i / (this.tail.length - 1) - 0.5; f.rotation.y = k * (0.25 + 1.1 * p.fan); });
    // legs: down and forward to perch; tucked back under the tail in flight
    // perched, a hawk sits upright (the body ~50° up, the tail hanging); the legs stay plumb under it
    const upright = p.legs * p.fold * 0.85;
    for (const l of this.legs) l.rotation.x = (1 - p.legs) * -1.25 + upright;
    // the body bobs against the beat, banks with the turn
    this.body.position.y = -0.02 * p.beat * s1 * open;
    this.body.rotation.z = -p.bank;
    this.body.rotation.x = 0.06 * p.beat * lag * open - upright;
    // head: hold level-ish against the bank; when perched, snap-look about
    this.headT -= dt;
    if (this.headT <= 0) { this.headT = 0.6 + Math.random() * 1.8; this.headGoal = p.legs > 0.5 ? (Math.random() - 0.5) * 1.6 : 0; }
    this.headYaw += (this.headGoal - this.headYaw) * Math.min(1, dt * 14);
    this.head.rotation.set(upright * 0.9, this.headYaw, p.bank * 0.7);
  }
}
