/**
 * importHolisticRig.ts — Direct bridge from Plajah Holistic Character Rigger (`plajah.character/2`
 * and `plajah.rig2d/1`) into Fabula Anima (`AnimaLayer[]`, `AnimaBone[]`, `DrawingCel` bank, and
 * spring secondary-motion `BehaviorConfig` channels).
 *
 * Pure TypeScript (zero DOM/Three.js) so it works identically in Node tests and Fabula Anima.
 */

import type { PlajahCharacterDoc, Rig2DLayerSpec } from '../../playkit/character/holisticRig';
import { build2DRigBundle, type Holistic2DRigBundle } from '../characterRigger/exportCharacter';
import type { AnimaBone, AnimaChannel, AnimaLayer, DrawingCel, DrawingStroke } from './types';

export interface AnimaHolisticImport {
  bundle: Holistic2DRigBundle;
  layers: AnimaLayer[];
  drawings: Record<string, DrawingCel>;
  rootLayerId: string;
  boneLayerId: string;
}

const IDENTITY_TRANSFORM = {
  x: 0,
  y: 0,
  z: 0,
  rotationX: 0,
  rotationY: 0,
  rotationZ: 0,
  scaleX: 1,
  scaleY: 1,
  scaleZ: 1,
};

function roundedRectStroke(
  id: string,
  cx: number,
  cy: number,
  w: number,
  h: number,
  fill: string,
  stroke = 'rgba(255,255,255,0.28)',
): DrawingStroke {
  const rx = w * 0.5;
  const ry = h * 0.5;
  const pts: Array<{ x: number; y: number }> = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Superellipse (squircle) gives smooth organic torso/head/limb silhouettes on Anima's vector canvas
    const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72) * rx;
    const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.72) * ry;
    pts.push({ x: Math.round((cx + sx) * 10) / 10, y: Math.round((cy + sy) * 10) / 10 });
  }
  return { id, points: pts, color: stroke, width: 2.5, opacity: 1, cap: 'round', join: 'round', fill };
}

function colorForRole(role: Rig2DLayerSpec['role'], bundle: Holistic2DRigBundle): string {
  if (role.includes('hair')) return bundle.palette.hair;
  if (role === 'head' || role === 'neck') return bundle.palette.skin;
  if (role === 'torso' || role === 'cape') return bundle.palette.primaryCloth;
  if (role === 'legs') return '#2f3d52';
  return bundle.palette.skin;
}

/**
 * Convert a `PlajahCharacterDoc` (or pre-built `plajah.rig2d/1` bundle) into an Anima-native
 * hierarchical layer group, 2D FK/IK bone layer, vector cel drawings, and spring physics channels.
 */
export function holisticDocToAnimaImport(
  input: PlajahCharacterDoc | Holistic2DRigBundle,
  canvas: { width: number; height: number } = { width: 1920, height: 1080 },
  opts: { idPrefix?: string } = {},
): AnimaHolisticImport {
  const bundle: Holistic2DRigBundle =
    input.schema === 'plajah.rig2d/1' ? input : build2DRigBundle(input);

  const prefix = opts.idPrefix ?? `hrig_${bundle.characterId.replace(/[^a-z0-9]+/gi, '_')}_${Date.now().toString(36)}`;
  const rootLayerId = `${prefix}_root`;
  const boneLayerId = `${prefix}_bones`;

  // Fit character height cleanly into 78% of the Anima frame height, centered horizontally
  const figH = Math.round(canvas.height * 0.78);
  const figW = Math.round(figH * (bundle.canvas.width / Math.max(1, bundle.canvas.height)));
  const ox = Math.round((canvas.width - figW) * 0.5);
  const oy = Math.round((canvas.height - figH) * 0.52);

  const toCanvas = (u: number, v: number): [number, number] => [
    Math.round(ox + u * figW),
    Math.round(oy + v * figH),
  ];

  // 1. Hierarchical AnimaBone skeleton derived from canonical bodyContract 2D anchors
  const boneIdByName = new Map<string, string>();
  for (const b of bundle.skeleton2d) boneIdByName.set(b.name, `${prefix}_bone_${b.name}`);

  const bones: AnimaBone[] = bundle.skeleton2d.map((b, idx) => {
    const [px, py] = toCanvas(b.anchor[0], b.anchor[1]);
    return {
      id: boneIdByName.get(b.name)!,
      name: b.name,
      parentId: b.parent ? (boneIdByName.get(b.parent) ?? null) : null,
      length: Math.max(24, Math.round(b.length * figH)),
      baseAngle: b.name === 'leftUpperArm' ? 75 : b.name === 'rightUpperArm' ? 105 : -90,
      pivot: [px, py, idx * 0.1],
      color: b.name === 'hips' ? '#00DAF3' : b.name === 'head' ? '#FF5E94' : '#A855F7',
    };
  });

  const rootGroup: AnimaLayer = {
    id: rootLayerId,
    name: `${bundle.name} (Holistic Rig)`,
    type: 'group',
    origin: { x: Math.round(canvas.width * 0.5), y: Math.round(oy + figH * 0.5) },
    visible: true,
    locked: false,
    opacity: 1,
    parentId: null,
    transform: { ...IDENTITY_TRANSFORM },
    channels: {},
  };

  const boneLayer: AnimaLayer = {
    id: boneLayerId,
    name: `${bundle.name} · 2D Skeleton`,
    type: 'bone',
    origin: { x: Math.round(canvas.width * 0.5), y: Math.round(oy + figH * 0.5) },
    visible: true,
    locked: false,
    opacity: 1,
    parentId: rootLayerId,
    transform: { ...IDENTITY_TRANSFORM },
    channels: {},
    bones,
  };

  // 2. Depth-ordered cel layers with vector silhouettes, bone anchors, and spring physics behaviors
  const drawings: Record<string, DrawingCel> = {};
  const partLayers: AnimaLayer[] = [];

  const sorted = [...bundle.layers].sort((a, b) => a.zOrder - b.zOrder);
  const now = Date.now();

  for (const spec of sorted) {
    const layerId = `${prefix}_part_${spec.id}`;
    const celId = `${prefix}_cel_${spec.id}`;
    const [bx, by, bw, bh] = spec.bbox;
    const [ax, ay] = toCanvas(spec.anchor[0], spec.anchor[1]);
    const cx = ox + (bx + bw * 0.5) * figW;
    const cy = oy + (by + bh * 0.5) * figH;
    const pw = Math.max(18, bw * figW);
    const ph = Math.max(18, bh * figH);
    const fill = colorForRole(spec.role, bundle);

    drawings[celId] = {
      id: celId,
      name: `${bundle.name} · ${spec.role}`,
      strokes: [roundedRectStroke(`${celId}_s0`, cx, cy, pw, ph, fill)],
      width: canvas.width,
      height: canvas.height,
      createdAt: now,
    };

    const channels: Record<string, AnimaChannel<number>> = {};
    if (spec.spring) {
      channels['transform.rotationZ'] = {
        id: `${layerId}_rot_spring`,
        name: 'Secondary Motion Sway',
        path: 'transform.rotationZ',
        targetProperty: 'transform.rotationZ',
        defaultValue: 0,
        keyframes: [],
        behavior: {
          kind: 'spring',
          enabled: true,
          stiffness: spec.spring.stiffness * 3,
          damping: Math.max(4, spec.spring.damping * 24),
          amplitude: spec.spring.maxDeg,
        },
        unit: '°',
      };
    }

    partLayers.push({
      id: layerId,
      name: `${bundle.name} · ${spec.role.replace(/_/g, ' ')}`,
      type: 'cel',
      origin: { x: ax, y: ay },
      visible: true,
      locked: false,
      opacity: 1,
      parentId: rootLayerId,
      transform: { ...IDENTITY_TRANSFORM, z: spec.pseudoDepth },
      channels,
      celTrack: {
        id: `${layerId}_track`,
        name: spec.role,
        layerId,
        stepRate: 1,
        exposures: [{ startFrame: 0, durationFrames: 120, drawingId: celId }],
      },
    });
  }

  return {
    bundle,
    layers: [rootGroup, ...partLayers, boneLayer],
    drawings,
    rootLayerId,
    boneLayerId,
  };
}
