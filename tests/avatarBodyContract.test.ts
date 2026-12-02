import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BONES, BONE_BY_NAME, FACE_CHANNELS, LANDMARKS, REQUIRED_BONES, SLIDERS, SOCKETS, ageToMakeHuman, slidersToMakeHuman,
  type Vec3,
} from '../playkit/avatar/bodyContract';
import { measureBody, validateBody, type BodySample } from '../playkit/avatar/bodyMeasure';
import { RIG_MAPS, detectRigFamily, toContractBone } from '../playkit/avatar/rigMaps';
import { ARKIT_SHAPES, ARKIT_GAZE } from '../services/vtuber/rigBuilder/arkitShapes';

// ── a synthetic body: skin sampled on tubes around the reference skeleton ───────────────────────────────────────
type Seg = { bone: string; a: Vec3; b: Vec3; r: number; squash?: number };

function ref(name: string): Vec3 { return [...BONE_BY_NAME.get(name)!.ref] as Vec3; }
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

function segments(): Seg[] {
  const s: Seg[] = [
    { bone: 'hips', a: [0, 0.86, 0], b: ref('spine'), r: 0.165, squash: 0.68 },
    { bone: 'spine', a: ref('spine'), b: ref('chest'), r: 0.14, squash: 0.65 },
    { bone: 'chest', a: ref('chest'), b: ref('upperChest'), r: 0.155, squash: 0.68 },
    { bone: 'upperChest', a: ref('upperChest'), b: ref('neck'), r: 0.16, squash: 0.62 },
    { bone: 'neck', a: ref('neck'), b: ref('head'), r: 0.055 },
    { bone: 'head', a: add(ref('head'), [0, 0.02, 0]), b: add(ref('head'), [0, 0.1, 0]), r: 0.095 },
    { bone: 'head', a: [0, 1.655, 0.09], b: [0, 1.655, 0.12], r: 0.012 }, // nose
    { bone: 'jaw', a: ref('jaw'), b: [0, 1.56, 0.08], r: 0.03 },
  ];
  for (const side of ['left', 'right']) {
    const n = (x: string) => side + x;
    const x = side === 'left' ? 1 : -1;
    s.push(
      { bone: n('Shoulder'), a: ref(n('Shoulder')), b: ref(n('UpperArm')), r: 0.06 },
      { bone: n('UpperArm'), a: ref(n('UpperArm')), b: ref(n('LowerArm')), r: 0.05 },
      { bone: n('LowerArm'), a: ref(n('LowerArm')), b: ref(n('Hand')), r: 0.04 },
      { bone: n('Hand'), a: ref(n('Hand')), b: ref(n('MiddleProximal')), r: 0.03, squash: 0.5 },
      { bone: n('UpperLeg'), a: ref(n('UpperLeg')), b: ref(n('LowerLeg')), r: 0.075 },
      { bone: n('LowerLeg'), a: ref(n('LowerLeg')), b: ref(n('Foot')), r: 0.055 },
      { bone: n('Foot'), a: add(ref(n('Foot')), [0, 0, -0.03]), b: ref(n('Toes')), r: 0.045 },
      { bone: n('Toes'), a: ref(n('Toes')), b: add(ref(n('Toes')), [0, 0, 0.06]), r: 0.025 },
      { bone: n('Eye'), a: ref(n('Eye')), b: add(ref(n('Eye')), [0, 0, 0.01]), r: 0.012 },
    );
    for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
      const chain = f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal'];
      chain.forEach((g, i) => {
        const a = ref(n(f + g));
        const b = i < 2 ? ref(n(f + chain[i + 1])) : add(a, [0.025 * x, 0, 0]);
        s.push({ bone: n(f + g), a, b, r: 0.009 });
      });
    }
  }
  return s;
}

/** Points on an elliptic tube around a→b (plus end caps), each tagged with its bone. */
function sample(segs: Seg[], xf: (p: Vec3) => Vec3 = (p) => p): BodySample {
  const boneNames = BONES.map((b) => b.name);
  const positions: number[] = [], vertexBone: number[] = [];
  for (const sg of segs) {
    const ax = [sg.b[0] - sg.a[0], sg.b[1] - sg.a[1], sg.b[2] - sg.a[2]] as Vec3;
    const L = Math.hypot(...ax); const d = ax.map((v) => v / L) as Vec3;
    // u = the cross-section axis that points sideways (x) for vertical tubes, up (y) for sideways tubes
    const helper: Vec3 = Math.abs(d[1]) > 0.7 ? [1, 0, 0] : [0, 1, 0];
    const k = helper[0] * d[0] + helper[1] * d[1] + helper[2] * d[2];
    const u = norm3([helper[0] - k * d[0], helper[1] - k * d[1], helper[2] - k * d[2]]);
    const w: Vec3 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const rings = Math.max(3, Math.ceil(L / 0.01));
    const bi = boneNames.indexOf(sg.bone);
    for (let i = -2; i <= rings + 2; i++) {
      const t = Math.min(1, Math.max(0, i / rings));
      const cap = i < 0 || i > rings ? Math.sqrt(1 - (Math.abs(i < 0 ? i : i - rings) / 3) ** 2) : 1; // rounded ends
      for (let j = 0; j < 32; j++) {
        const th = (j / 32) * Math.PI * 2;
        const cu = Math.cos(th) * sg.r * cap, cw = Math.sin(th) * sg.r * (sg.squash ?? 1) * cap;
        const off = i < 0 ? -(sg.r * (1 - cap)) : i > rings ? sg.r * (1 - cap) : 0;
        const p: Vec3 = [0, 1, 2].map((c) => sg.a[c] + ax[c] * t + d[c] * off + u[c] * cu + w[c] * cw) as Vec3;
        positions.push(...xf(p)); vertexBone.push(bi);
      }
    }
  }
  const boneHeads: Record<string, Vec3> = {}, boneParents: Record<string, string | null> = {};
  for (const b of BONES) { boneHeads[b.name] = xf([...b.ref] as Vec3); boneParents[b.name] = b.parent; }
  // stand the body on the ground
  let minY = Infinity;
  for (let i = 1; i < positions.length; i += 3) minY = Math.min(minY, positions[i]);
  for (let i = 1; i < positions.length; i += 3) positions[i] -= minY;
  for (const k of Object.keys(boneHeads)) boneHeads[k] = [boneHeads[k][0], boneHeads[k][1] - minY, boneHeads[k][2]];
  return { positions: new Float32Array(positions), vertexBone: new Uint16Array(vertexBone), boneNames, boneHeads, boneParents };
}
function norm3(v: Vec3): Vec3 { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

// ── the contract itself ─────────────────────────────────────────────────────────────────────────────────────────
test('bones form one tree under root, names unique, every VRM-required bone present', () => {
  const names = new Set<string>();
  for (const b of BONES) {
    assert.ok(!names.has(b.name), `duplicate bone ${b.name}`); names.add(b.name);
    if (b.parent) assert.ok(BONE_BY_NAME.has(b.parent), `${b.name} parent ${b.parent} missing`);
  }
  for (const v of ['hips', 'spine', 'head', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand',
    'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot']) assert.ok(REQUIRED_BONES.includes(v), v);
  assert.equal(BONES.filter((b) => b.parent === null).length, 1);
});

test('landmark bands only refer to landmarks found before them; sockets point at real landmarks and bones', () => {
  const seen = new Set<string>();
  for (const l of LANDMARKS) {
    assert.ok(!seen.has(l.id), `duplicate landmark ${l.id}`);
    if (l.kind === 'surface' && l.band) assert.ok(seen.has(l.band.at), `${l.id} band refers to ${l.band.at} before it is found`);
    if (l.kind === 'joint') assert.ok(BONE_BY_NAME.has(l.bone), `${l.id} bone ${l.bone}`);
    else l.bones.forEach((b) => assert.ok(BONE_BY_NAME.has(b), `${l.id} bone ${b}`));
    seen.add(l.id);
  }
  assert.ok(LANDMARKS.length >= 55, `only ${LANDMARKS.length} landmarks`);
  for (const s of SOCKETS) { assert.ok(seen.has(s.landmark), `socket ${s.id} landmark ${s.landmark}`); assert.ok(BONE_BY_NAME.has(s.bone), `socket ${s.id} bone`); }
});

test('face channels are the 52 ARKit shapes and cover everything the rig builder makes', () => {
  assert.equal(new Set(FACE_CHANNELS).size, 52);
  for (const s of [...ARKIT_SHAPES, ...ARKIT_GAZE]) assert.ok((FACE_CHANNELS as readonly string[]).includes(s), s);
});

test('rig maps land on contract bones; the MakeHuman map covers every required bone but the eyes and jaw', () => {
  for (const [fam, map] of Object.entries(RIG_MAPS)) for (const [src, dst] of Object.entries(map)) assert.ok(BONE_BY_NAME.has(dst), `${fam}: ${src} → ${dst}`);
  const covered = new Set(Object.values(RIG_MAPS.makehuman_game_engine));
  const missing = REQUIRED_BONES.filter((b) => !covered.has(b));
  assert.deepEqual(missing.sort(), ['jaw', 'leftEye', 'rightEye'].sort());
  assert.equal(toContractBone('makehuman_game_engine', 'pinky_02_r'), 'rightLittleIntermediate');
  assert.equal(detectRigFamily(Object.keys(RIG_MAPS.mixamo)), 'mixamo');
  assert.equal(detectRigFamily(['a', 'b']), null);
});

test('sliders map onto MakeHuman modifiers', () => {
  assert.equal(ageToMakeHuman(1), 0);
  assert.equal(ageToMakeHuman(25), 0.5);
  assert.equal(ageToMakeHuman(90), 1);
  assert.ok(Math.abs(ageToMakeHuman(11) - 0.1875) < 1e-9);
  const mh = slidersToMakeHuman({ age: 25, blendA: 0.5, blendB: 0.25, blendC: 0.25, mass: 7 });
  assert.equal(mh['macrodetails/Age'], 0.5);
  assert.equal(mh['macrodetails-universal/Weight'], 1, 'clamped to the slider range');
  assert.ok(Math.abs(mh['macrodetails/African'] - 0.5) < 1e-9, 'blends normalised');
  assert.equal(Object.keys(mh).length, SLIDERS.length);
});

// ── measuring and checking a body ───────────────────────────────────────────────────────────────────────────────
test('the reference body passes the contract and measures like a person', () => {
  const r = validateBody(sample(segments()));
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.includes('face channels')), 'a base body without a face is only a warning');
  const m = r.measured.measurements;
  const near = (k: keyof typeof m, lo: number, hi: number) => assert.ok(m[k]! >= lo && m[k]! <= hi, `${k} = ${m[k]}`);
  near('height', 1.70, 1.80);
  near('shoulderWidth', 0.30, 0.50);
  near('inseam', 0.75, 0.95);
  near('armLength', 0.55, 0.75);
  near('footLength', 0.18, 0.30);
  near('headHeight', 0.15, 0.30); // the test head is a stubby tube; real heads measure 0.21–0.25
  near('chestGirth', 0.7, 1.2);
  near('waistGirth', 0.6, 1.1);
  near('hipGirth', 0.7, 1.3);
  near('neckGirth', 0.25, 0.45);
  near('seatDepth', 0.45, 0.70);
  assert.ok(m.waistGirth! < m.chestGirth!, 'waist narrower than chest');
  assert.equal(r.measured.missing.length, 0);
});

test('a body in A-pose fails with the arm named', () => {
  // swing both arms 45° down about their shoulder joints
  const segs = segments();
  const pivots: Record<string, Vec3> = { left: ref('leftUpperArm'), right: ref('rightUpperArm') };
  const swing = (p: Vec3): Vec3 => {
    const side = p[0] > 0.17 ? 'left' : p[0] < -0.17 ? 'right' : null;
    if (!side || p[1] < 1.3) return p;
    const o = pivots[side], c = Math.SQRT1_2, sx = side === 'left' ? 1 : -1;
    const dx = p[0] - o[0], dy = p[1] - o[1];
    return [o[0] + dx * c + dy * c * sx, o[1] - dx * c * sx + dy * c, p[2]];
  };
  const r = validateBody(sample(segs, swing));
  assert.ok(r.errors.some((e) => e.startsWith('left arm is')), r.errors.join('\n'));
  assert.ok(r.errors.some((e) => e.startsWith('right arm is')), r.errors.join('\n'));
});

test('a body facing −Z fails', () => {
  const r = validateBody(sample(segments(), (p) => [-p[0], p[1], -p[2]]));
  assert.ok(!r.ok);
  assert.ok(r.errors.some((e) => e.includes('−X side') || e.includes('+Z')), r.errors.join('\n'));
});

test('a skeleton missing bones or with bones under the wrong parent fails', () => {
  const s = sample(segments());
  delete s.boneHeads.leftHand;
  s.boneParents.rightLowerArm = 'upperChest';
  const r = validateBody(s);
  assert.ok(r.errors.some((e) => e.includes('missing required bones: leftHand')));
  assert.ok(r.errors.some((e) => e.startsWith('rightLowerArm hangs under upperChest')));
});

test('extra non-contract bones between contract bones are allowed', () => {
  const s = sample(segments());
  s.boneParents.leftLowerArm = 'elbowHelper';
  s.boneParents.elbowHelper = 'leftUpperArm';
  assert.deepEqual(validateBody(s).errors, []);
  assert.ok(measureBody(s).landmarks.crown);
});
