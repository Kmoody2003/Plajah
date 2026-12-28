import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Line,
  LineBasicNodeMaterial,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three/webgpu';
import type { XrHandInputState, XrInputFrame } from './input';

const HAND_JOINTS: readonly XRHandJoint[] = [
  'wrist',
  'thumb-metacarpal',
  'thumb-phalanx-proximal',
  'thumb-phalanx-distal',
  'thumb-tip',
  'index-finger-metacarpal',
  'index-finger-phalanx-proximal',
  'index-finger-phalanx-intermediate',
  'index-finger-phalanx-distal',
  'index-finger-tip',
  'middle-finger-metacarpal',
  'middle-finger-phalanx-proximal',
  'middle-finger-phalanx-intermediate',
  'middle-finger-phalanx-distal',
  'middle-finger-tip',
  'ring-finger-metacarpal',
  'ring-finger-phalanx-proximal',
  'ring-finger-phalanx-intermediate',
  'ring-finger-phalanx-distal',
  'ring-finger-tip',
  'pinky-finger-metacarpal',
  'pinky-finger-phalanx-proximal',
  'pinky-finger-phalanx-intermediate',
  'pinky-finger-phalanx-distal',
  'pinky-finger-tip',
];

const MAX_JOINTS_TOTAL = HAND_JOINTS.length * 2; // 50 instances = 1 draw call!

export interface XrRayVisualState {
  visible: boolean;
  lengthM: number;
  hittingUi: boolean;
}

export interface XrHandsVisuals {
  readonly group: Group;
  /** Update instanced hand joints, controller grips, and aim rays from current XR frame. */
  update: (options: {
    input: XrInputFrame;
    frame: XRFrame | undefined;
    referenceSpace: XRReferenceSpace | null;
    rigOffsetWorldMatrix: Matrix4;
    isPaused: boolean;
    leftRay?: XrRayVisualState;
    rightRay?: XrRayVisualState;
  }) => void;
  dispose: () => void;
}

const _mPose = new Matrix4();
const _mWorld = new Matrix4();
const _mInvRoot = new Matrix4();
const _mLocal = new Matrix4();
const _dummy = new Object3D();
const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _endPos = new Vector3();

/**
 * Draws lightweight, low-draw-call tracked hands (50 joint spheres in 1 InstancedMesh draw),
 * sleek controller grips (2 draws), and UI aim rays (2 lines).
 * Automatically hides everything when paused / `visible-blurred` / `hidden` (Rule 3).
 */
export function createXrHandsVisuals(parentGroup: Group): XrHandsVisuals {
  const group = new Group();
  group.name = 'PlajahXrHandsVisuals';
  parentGroup.add(group);

  // 1. All 50 hand joints rendered in a SINGLE InstancedMesh draw call
  const jointGeo = new SphereGeometry(1, 10, 8);
  const jointMat = new MeshStandardNodeMaterial({
    color: 0xd8d2f4,
    roughness: 0.42,
    metalness: 0.15,
  });
  const jointMesh = new InstancedMesh(jointGeo, jointMat, MAX_JOINTS_TOTAL);
  jointMesh.name = 'XrHandJoints';
  jointMesh.frustumCulled = false;
  jointMesh.count = 0;
  group.add(jointMesh);

  // 2. Controller grips (compact ergonomic dark shell + cyan status ring)
  const ctrlGeo = new BoxGeometry(0.042, 0.036, 0.115);
  const ctrlMat = new MeshStandardNodeMaterial({
    color: 0x1e202c,
    roughness: 0.45,
    metalness: 0.35,
  });
  const leftCtrl = new Mesh(ctrlGeo, ctrlMat);
  const rightCtrl = new Mesh(ctrlGeo, ctrlMat);
  leftCtrl.visible = false;
  rightCtrl.visible = false;
  group.add(leftCtrl, rightCtrl);

  // 3. Aim rays for pointing at XR UI panels (Plajah cyan idle, orange on press)
  const makeRay = (name: string) => {
    const geo = new BufferGeometry();
    geo.setAttribute(
      'position',
      new Float32BufferAttribute([0, 0, 0, 0, 0, -2], 3),
    );
    const mat = new LineBasicNodeMaterial({
      color: 0x00daf3,
      transparent: true,
      opacity: 0.82,
    });
    const line = new Line(geo, mat);
    line.name = name;
    line.frustumCulled = false;
    line.visible = false;
    group.add(line);

    const dotGeo = new SphereGeometry(0.0085, 8, 6);
    const dotMat = new MeshBasicNodeMaterial({ color: 0xffffff });
    const dot = new Mesh(dotGeo, dotMat);
    dot.visible = false;
    group.add(dot);
    return { line, geo, mat, dot, dotGeo, dotMat };
  };

  const leftRayVis = makeRay('XrRayLeft');
  const rightRayVis = makeRay('XrRayRight');

  const colorIdle = new Color(0x00daf3);
  const colorHover = new Color(0xd0bcff);
  const colorPress = new Color(0xff8c00);

  const updateRay = (
    vis: ReturnType<typeof makeRay>,
    hand: XrHandInputState,
    rayState: XrRayVisualState | undefined,
    invParent: Matrix4,
  ) => {
    const show = hand.active && Boolean(rayState?.visible);
    vis.line.visible = show;
    vis.dot.visible = show && Boolean(rayState?.hittingUi);
    if (!show) return;

    const len = Math.max(0.08, Math.min(4.0, rayState?.lengthM ?? 2.2));
    _pos.copy(hand.aimOrigin).applyMatrix4(invParent);
    _endPos
      .copy(hand.aimOrigin)
      .addScaledVector(hand.aimDirection, len)
      .applyMatrix4(invParent);

    const attr = vis.geo.getAttribute('position') as Float32BufferAttribute;
    attr.setXYZ(0, _pos.x, _pos.y, _pos.z);
    attr.setXYZ(1, _endPos.x, _endPos.y, _endPos.z);
    attr.needsUpdate = true;

    vis.mat.color.copy(
      hand.pinchActive
        ? colorPress
        : rayState?.hittingUi
          ? colorHover
          : colorIdle,
    );

    if (vis.dot.visible) {
      vis.dot.position.copy(_endPos);
      vis.dotMat.color.copy(hand.pinchActive ? colorPress : colorIdle);
    }
  };

  return {
    group,
    update({
      input,
      frame,
      referenceSpace,
      rigOffsetWorldMatrix,
      isPaused,
      leftRay,
      rightRay,
    }) {
      // Rule 3: hide hands & controllers when paused / visible-blurred / hidden
      if (isPaused) {
        group.visible = false;
        return;
      }
      group.visible = true;

      parentGroup.updateMatrixWorld(true);
      _mInvRoot.copy(parentGroup.matrixWorld).invert();

      let jointCount = 0;
      const hands: Array<[XrHandInputState, Mesh]> = [
        [input.left, leftCtrl],
        [input.right, rightCtrl],
      ];

      for (const [hand, ctrlMesh] of hands) {
        if (!hand.active) {
          ctrlMesh.visible = false;
          continue;
        }

        if (hand.mode === 'controller') {
          ctrlMesh.visible = true;
          _mWorld.compose(hand.gripPosition, hand.gripQuaternion, _scale.set(1, 1, 1));
          _mLocal.multiplyMatrices(_mInvRoot, _mWorld);
          _mLocal.decompose(ctrlMesh.position, ctrlMesh.quaternion, _scale);
        } else {
          ctrlMesh.visible = false;
          const xrHand = (hand.inputSource as (XRInputSource & { hand?: XRHand }) | null)
            ?.hand;
          if (xrHand && frame && referenceSpace && typeof frame.getJointPose === 'function') {
            for (const jointName of HAND_JOINTS) {
              if (jointCount >= MAX_JOINTS_TOTAL) break;
              const jSpace = xrHand.get(jointName);
              if (!jSpace) continue;
              const jPose = frame.getJointPose(jSpace, referenceSpace);
              if (!jPose) continue;

              _mPose.fromArray(jPose.transform.matrix);
              _mWorld.multiplyMatrices(rigOffsetWorldMatrix, _mPose);
              _mLocal.multiplyMatrices(_mInvRoot, _mWorld);
              _mLocal.decompose(_pos, _quat, _scale);

              const r = Math.max(0.006, Math.min(0.022, jPose.radius ?? 0.009));
              _dummy.position.copy(_pos);
              _dummy.quaternion.copy(_quat);
              _dummy.scale.setScalar(r);
              _dummy.updateMatrix();
              jointMesh.setMatrixAt(jointCount, _dummy.matrix);
              jointCount += 1;
            }
          } else if (hand.hasTipPose && jointCount + 2 <= MAX_JOINTS_TOTAL) {
            // Fallback minimalist 2-sphere hand when joint API returns tip only
            for (const p of [hand.gripPosition, hand.indexTipPosition]) {
              _pos.copy(p).applyMatrix4(_mInvRoot);
              _dummy.position.copy(_pos);
              _dummy.quaternion.identity();
              _dummy.scale.setScalar(0.014);
              _dummy.updateMatrix();
              jointMesh.setMatrixAt(jointCount, _dummy.matrix);
              jointCount += 1;
            }
          }
        }
      }

      jointMesh.count = jointCount;
      jointMesh.visible = jointCount > 0;
      if (jointCount > 0) {
        jointMesh.instanceMatrix.needsUpdate = true;
      }

      updateRay(leftRayVis, input.left, leftRay, _mInvRoot);
      updateRay(rightRayVis, input.right, rightRay, _mInvRoot);
    },
    dispose() {
      parentGroup.remove(group);
      jointGeo.dispose();
      jointMat.dispose();
      ctrlGeo.dispose();
      ctrlMat.dispose();
      for (const rv of [leftRayVis, rightRayVis]) {
        rv.geo.dispose();
        rv.mat.dispose();
        rv.dotGeo.dispose();
        rv.dotMat.dispose();
      }
    },
  };
}
