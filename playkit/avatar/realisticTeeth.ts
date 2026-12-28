/**
 * realisticTeeth.ts — Photorealistic 3D Sculpted Anatomical Dentition & Gingiva Rig (WebGL & WebGPU).
 *
 * Replaces the coarse, flat 2-ribbon MakeHuman teeth strip with a dedicated high-resolution 3D SkinnedMesh
 * carrying individually sculpted upper & lower teeth (14 upper + 14 lower: central/lateral incisors, canines,
 * premolars, molars), 3D labial convexity, recessed interdental embrasures, natural smile-line incisal contour,
 * 3D scalloped gingival collars, and dedicated wet-enamel PBR maps (albedo + normal + roughness + clearcoat)
 * with zero skin pores and realistic intra-oral cavity ambient occlusion.
 *
 * Every body_*, sculpt_*, likeness, and ARKit jaw/mouth morph target (`jawOpen`, `mouthClose`, etc.) is
 * transferred 1:1 from the underlying `body.glb` upper/lower arch vertices so the teeth stay locked to the
 * jaw & head across all statures, likenesses, smiles, and speech visemes at 60 FPS.
 */

import * as THREE from 'three';
import { REGION } from './wardrobe/bodyMap';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// Real anatomical mesiodistal tooth widths (mm) from central midline outward (7 teeth per quadrant)
const UPPER_MM = [8.5, 6.6, 7.6, 7.0, 6.8, 9.8, 9.2] as const;
const LOWER_MM = [5.4, 5.9, 6.9, 7.0, 7.2, 10.4, 9.6] as const;

// Subtle anatomical incisal-edge length offsets (mm) for a realistic smile line (NOT a flat denture brick!)
const UPPER_LEN_MM = [0.65, -0.25, 0.45, -0.15, -0.35, -0.55, -0.70] as const;
const LOWER_LEN_MM = [0.05, 0.10, 0.35, 0.05, -0.10, -0.25, -0.35] as const;

// Subtle labial tooth prominence per tooth class (central incisors & canines naturally slightly fuller)
const UPPER_BULGE_MM = [0.92, 0.72, 1.05, 0.82, 0.76, 0.68, 0.60] as const;
const LOWER_BULGE_MM = [0.68, 0.70, 0.88, 0.74, 0.70, 0.64, 0.56] as const;

// Natural slight warmth shift per tooth class (canines are naturally ~6% warmer dentin than central incisors)
const TOOTH_WARMTH = [0.0, 0.02, 0.09, 0.04, 0.05, 0.07, 0.08] as const;

interface ToothQuery {
  toothIndex: number; // 0..6 from midline outward
  tLocal: number;     // 0..1 across individual tooth width
  edgeMm: number;     // mm from nearest interdental gap
  dome: number;       // 0 at interdental groove, 1 at tooth labial crest
  gumLineV: number;   // 0..1 vertical threshold where scalloped gingiva meets enamel crown
  incisalDropMm: number;
  bulgeMm: number;
  warmth: number;
}

function evalToothProfile(sMmAbs: number, upper: boolean): ToothQuery {
  const widths = upper ? UPPER_MM : LOWER_MM;
  const lens = upper ? UPPER_LEN_MM : LOWER_LEN_MM;
  const bulges = upper ? UPPER_BULGE_MM : LOWER_BULGE_MM;
  let lo = 0;
  let idx = 0;
  for (let i = 0; i < widths.length; i++) {
    const hi = lo + widths[i];
    if (sMmAbs < hi || i === widths.length - 1) {
      idx = i;
      break;
    }
    lo = hi;
  }
  const w = widths[idx];
  const tLocal = clamp((sMmAbs - lo) / w, 0, 1);
  const edgeMm = Math.max(0, Math.min(sMmAbs - lo, lo + w - sMmAbs));
  // Smooth labial convexity: soft parabolic arch across the face of each tooth with crisp interdental valleys
  const dome = Math.pow(Math.sin(tLocal * Math.PI), 0.78);
  // Scalloped gingival margin: papilla dips down toward biting edge at interdental contacts, arches high at tooth center
  const baseGum = upper ? 0.43 : 0.41;
  const scallopAmp = upper ? 0.085 : 0.072;
  const gumLineV = baseGum - scallopAmp * dome + (idx === 1 && upper ? 0.028 : 0);
  // Natural canine cusp peak vs rounded incisor corners
  const isCanine = idx === 2;
  const cuspCurve = isCanine
    ? Math.pow(Math.sin(tLocal * Math.PI), 1.35) * 0.55
    : (1 - Math.pow(Math.abs(tLocal * 2 - 1), 3.6)) * 0.28;
  const incisalDropMm = lens[idx] + cuspCurve;
  return {
    toothIndex: idx,
    tLocal,
    edgeMm,
    dome,
    gumLineV,
    incisalDropMm,
    bulgeMm: bulges[idx],
    warmth: TOOTH_WARMTH[idx],
  };
}

interface DentalTextures {
  albedo: THREE.DataTexture;
  normal: THREE.DataTexture;
  roughness: THREE.DataTexture;
}

let cachedDentalTex: DentalTextures | null = null;

/**
 * Generate synchronized 1024×512 PBR dental maps (top half = upper arch, bottom half = lower arch):
 *   • u ∈ [0, 1] maps signed arch distance `-54 mm .. +54 mm` (midline at u = 0.5)
 *   • v ∈ [0, 0.5] = upper arch (gum root 0 -> biting edge 0.5)
 *   • v ∈ [0.5, 1.0] = lower arch (gum root 0.5 -> biting edge 1.0)
 */
export function getRealisticDentalTextures(): DentalTextures {
  if (cachedDentalTex) return cachedDentalTex;
  const W = 1024;
  const H = 512;
  const albedo = new Uint8Array(W * H * 4);
  const normal = new Uint8Array(W * H * 4);
  const rough = new Uint8Array(W * H * 4);
  const heightField = new Float32Array(W * H);

  const maxArchMm = 54.0;
  // Linear RGB helper from hex
  const hexLin = (hex: string): [number, number, number] => {
    const c = new THREE.Color(hex);
    return [c.r, c.g, c.b];
  };
  const linToSrgb = (v: number) => Math.round(clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055, 0, 1) * 255);

  const gumDeep = hexLin('#94434c');
  const gumMargin = hexLin('#c4747d');
  const gumShadow = hexLin('#66262e');
  const enamelNeck = hexLin('#d1c1a5');
  const enamelBody = hexLin('#e6dfd2');
  const enamelEdge = hexLin('#c5ced6'); // subtly translucent bluish-grey incisal pearl
  const canineTint = hexLin('#dbc9a9');

  for (let y = 0; y < H; y++) {
    const isUpper = y < H / 2;
    const vArch = isUpper ? y / (H / 2 - 1) : (y - H / 2) / (H / 2 - 1); // 0 = gum root, 1 = biting edge
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1);
      const sMm = (u * 2 - 1) * maxArchMm;
      const absS = Math.abs(sMm);
      const q = evalToothProfile(absS, isUpper);

      // Gingiva vs enamel transition with tight realistic sulcular shadow crease
      const gumMask = 1 - smoothstep(q.gumLineV - 0.022, q.gumLineV + 0.022, vArch);
      const sulcusCrease = Math.exp(-Math.pow((vArch - q.gumLineV) / 0.024, 2));

      // Vertical enamel progress (0 at gum collar -> 1 at biting tip)
      const vEnamel = clamp((vArch - q.gumLineV) / Math.max(0.08, 1.0 - q.gumLineV), 0, 1);

      // Interdental embrasure gap stays razor-subtle across tight mid-crown contacts and opens gently at the biting V-notch
      const gapWidthMm = 0.14 + 0.56 * Math.pow(vEnamel, 3.2);
      const gapMask = (1 - smoothstep(0.0, gapWidthMm, q.edgeMm)) * (1 - gumMask * 0.85);
      const embrasureDepth = 0.24 + 0.76 * smoothstep(0.55, 1.0, vEnamel);

      // Fine organic vertical enamel lobes (developmental ridges) + subtle horizontal perikymata
      const lobeMicro = Math.sin(q.tLocal * Math.PI * 3.0) * 0.014 * (1 - gumMask);
      const periMicro = Math.sin(vEnamel * 46.0 + q.toothIndex * 1.7) * 0.006 * (1 - gumMask);

      // Enamel color gradient: warmer cervical dentin -> lifelike warm ivory -> cool translucent incisal edge
      let er = enamelNeck[0] + (enamelBody[0] - enamelNeck[0]) * smoothstep(0.0, 0.44, vEnamel);
      let eg = enamelNeck[1] + (enamelBody[1] - enamelNeck[1]) * smoothstep(0.0, 0.44, vEnamel);
      let eb = enamelNeck[2] + (enamelBody[2] - enamelNeck[2]) * smoothstep(0.0, 0.44, vEnamel);

      // Natural canine / posterior slight dentin warmth
      er = er * (1 - q.warmth) + canineTint[0] * q.warmth;
      eg = eg * (1 - q.warmth) + canineTint[1] * q.warmth;
      eb = eb * (1 - q.warmth) + canineTint[2] * q.warmth;

      // Translucent incisal tip cool shift on incisors/canines
      const edgeBlend = (q.toothIndex <= 2 ? 0.44 : 0.18) * smoothstep(0.78, 1.0, vEnamel);
      er = er * (1 - edgeBlend) + enamelEdge[0] * edgeBlend;
      eg = eg * (1 - edgeBlend) + enamelEdge[1] * edgeBlend;
      eb = eb * (1 - edgeBlend) + enamelEdge[2] * edgeBlend;

      // Subtle vertical curvature shading + sulcus crease + natural soft interdental contact AO (never black stripes!)
      const toothCurveShade = (0.90 + 0.10 * q.dome + lobeMicro) * (1 - 0.14 * sulcusCrease) * (1 - 0.42 * gapMask * embrasureDepth);
      er *= toothCurveShade;
      eg *= toothCurveShade;
      eb *= toothCurveShade;

      // Healthy vascular coral-pink gingiva with paler keratinized margin & subtle capillary stippling
      const stipple = Math.sin(sMm * 3.8 + vArch * 34.0) * Math.cos(sMm * 5.2 - vArch * 28.0) * 0.035;
      const marginBand = smoothstep(q.gumLineV - 0.24, q.gumLineV, vArch);
      let gr = gumDeep[0] + (gumMargin[0] - gumDeep[0]) * marginBand;
      let gg = gumDeep[1] + (gumMargin[1] - gumDeep[1]) * marginBand;
      let gb = gumDeep[2] + (gumMargin[2] - gumDeep[2]) * marginBand;
      const gumRootDark = 1 - smoothstep(0.0, 0.22, vArch);
      gr = (gr * (1 - gumRootDark * 0.45) + gumShadow[0] * gumRootDark * 0.45) * (0.90 + 0.12 * q.dome + stipple);
      gg = (gg * (1 - gumRootDark * 0.45) + gumShadow[1] * gumRootDark * 0.45) * (0.90 + 0.12 * q.dome + stipple);
      gb = (gb * (1 - gumRootDark * 0.45) + gumShadow[2] * gumRootDark * 0.45) * (0.90 + 0.12 * q.dome + stipple);

      let cr = er * (1 - gumMask) + gr * gumMask;
      let cg = eg * (1 - gumMask) + gg * gumMask;
      let cb = eb * (1 - gumMask) + gb * gumMask;

      // Crucial intra-oral ambient occlusion:
      //   1. Progressive darkening back toward molars (`absS: 12mm -> 42mm`) so posterior teeth recede into oral shade
      //   2. Realistic upper-lip cast shadow near top of upper teeth & deeper oral shade on lower arch
      const depthAo = 1 - 0.78 * smoothstep(12.0, 42.0, absS);
      const upperLipShade = isUpper ? (0.66 + 0.34 * smoothstep(0.32, 0.80, vArch)) : (0.62 + 0.30 * smoothstep(0.28, 0.88, vArch));
      const ao = depthAo * upperLipShade;
      cr *= ao;
      cg *= ao;
      cb *= ao;

      const idx = y * W + x;
      const o = idx * 4;
      albedo[o] = linToSrgb(cr);
      albedo[o + 1] = linToSrgb(cg);
      albedo[o + 2] = linToSrgb(cb);
      albedo[o + 3] = 255;

      // Wet saliva-coated enamel roughness (`0.12..0.18`), moist gingiva (`0.32..0.38`), matte interdental valleys (`0.58`)
      const rVal = clamp(
        (0.13 + 0.05 * (1 - q.dome) + 0.03 * Math.abs(periMicro * 10)) * (1 - gumMask) +
          (0.34 + 0.05 * (1 - marginBand)) * gumMask +
          gapMask * 0.42,
        0.10,
        0.68,
      );
      const rByte = Math.round(rVal * 255);
      rough[o] = rByte;
      rough[o + 1] = rByte;
      rough[o + 2] = rByte;
      rough[o + 3] = 255;

      // Surface height field for crisp dental normal map (labial dome + sulcus step + interdental groove)
      const hTooth = q.dome * 0.65 - gapMask * 0.75 + lobeMicro * 2.2 + periMicro * 1.4 - sulcusCrease * 0.22;
      const hGum = 0.28 + q.dome * 0.18 + marginBand * 0.14 + stipple * 0.6;
      heightField[idx] = hTooth * (1 - gumMask) + hGum * gumMask;
    }
  }

  // Derive crisp tangent-space normal map from dental height field
  for (let y = 0; y < H; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(H - 1, y + 1);
    for (let x = 0; x < W; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(W - 1, x + 1);
      const hx = (heightField[y * W + xp] - heightField[y * W + xm]) * 1.65;
      const hy = (heightField[yp * W + x] - heightField[ym * W + x]) * 1.45;
      let nx = -hx;
      let ny = -hy;
      let nz = 1.0;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const o = (y * W + x) * 4;
      normal[o] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal[o + 3] = 255;
    }
  }

  const mk = (px: Uint8Array, srgb: boolean): THREE.DataTexture => {
    const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };

  cachedDentalTex = {
    albedo: mk(albedo, true),
    normal: mk(normal, false),
    roughness: mk(rough, false),
  };
  return cachedDentalTex;
}

interface ArchTransferVertex {
  archIdx: 0 | 1;
  anchors: Array<{ bodyVert: number; weight: number }>;
}

/**
 * High-resolution 3D anatomical upper & lower dental arch SkinnedMesh synchronized 1:1 with `body.glb`
 * skeleton & morph targets (`jawOpen`, `mouthClose`, `body_*`, `sculpt_*`, `likeness`).
 */
export class RealisticTeethRig {
  readonly mesh: THREE.SkinnedMesh;
  private readonly transfers: ArchTransferVertex[] = [];
  private readonly morphOrder: Array<{ name: string; bodyIdx: number; selfIdx: number }> = [];
  private readonly bodyTeethSet: Set<number>;
  private droppedTeethTris: number[] = [];

  private constructor(
    mesh: THREE.SkinnedMesh,
    transfers: ArchTransferVertex[],
    morphOrder: Array<{ name: string; bodyIdx: number; selfIdx: number }>,
    bodyTeethSet: Set<number>,
  ) {
    this.mesh = mesh;
    this.transfers = transfers;
    this.morphOrder = morphOrder;
    this.bodyTeethSet = bodyTeethSet;
  }

  static build(body: THREE.SkinnedMesh): RealisticTeethRig | null {
    const g = body.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
    const reg = (g.getAttribute('_region') ?? g.getAttribute('_REGION')) as THREE.BufferAttribute | undefined;
    const idxAttr = g.getIndex();
    if (!pos || !reg || !idxAttr) return null;

    const teethIds: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      if (Math.round(reg.getX(i)) === REGION.teeth) teethIds.push(i);
    }
    if (teethIds.length < 32) return null;
    const bodyTeethSet = new Set(teethIds);

    // Split connected components into Arch 0 (upper maxilla) and Arch 1 (lower mandible)
    const par = new Map<number, number>(teethIds.map((i) => [i, i]));
    const find = (a: number): number => {
      let r = a;
      while (par.get(r) !== r) r = par.get(r)!;
      par.set(a, r);
      return r;
    };
    for (let k = 0; k + 2 < idxAttr.count; k += 3) {
      const a = idxAttr.getX(k), b = idxAttr.getX(k + 1), c = idxAttr.getX(k + 2);
      if (par.has(a) && par.has(b) && par.has(c)) {
        par.set(find(a), find(b));
        par.set(find(b), find(c));
      }
    }
    const pcs = new Map<number, number[]>();
    for (const i of teethIds) {
      const r = find(i);
      if (!pcs.has(r)) pcs.set(r, []);
      pcs.get(r)!.push(i);
    }
    const arches = [...pcs.values()]
      .filter((arr) => arr.length >= 16)
      .sort((a, b) => {
        const ya = a.reduce((s, i) => s + pos.getY(i), 0) / a.length;
        const yb = b.reduce((s, i) => s + pos.getY(i), 0) / b.length;
        return yb - ya;
      });
    if (arches.length < 2) return null;

    const outPos: number[] = [];
    const outUv: number[] = [];
    const outIndices: number[] = [];
    const transfers: ArchTransferVertex[] = [];

    const maxArchMm = 54.0;
    const uSegs = 84; // ~6 smooth columns per tooth across 14 teeth -> crisp 3D labial domes & interdental V-grooves!
    const vSegs = 10; // smooth vertical gum collar + curved labial crown + rounded incisal/occlusal bevel

    for (let archIdx = 0; archIdx < 2; archIdx++) {
      const upper = archIdx === 0;
      const verts = arches[archIdx];
      let cx = 0;
      let aHalfW = 0;
      let zMin = Infinity;
      let zMax = -Infinity;
      let yMin = Infinity;
      let yMax = -Infinity;
      for (const vi of verts) cx += pos.getX(vi) / verts.length;
      for (const vi of verts) {
        const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
        aHalfW = Math.max(aHalfW, Math.abs(vx - cx));
        if (vz < zMin) zMin = vz;
        if (vz > zMax) zMax = vz;
        if (vy < yMin) yMin = vy;
        if (vy > yMax) yMax = vy;
      }
      // Subtle anatomical upper-over-lower overbite + safe 1.5mm setback so teeth sit cleanly inside lips
      const aRad = Math.max(0.022, aHalfW * (upper ? 0.96 : 0.91));
      const bRad = Math.max(0.026, (zMax - zMin) * (upper ? 0.96 : 0.91));
      const zFront = zMax - (upper ? 0.0014 : 0.0028);
      const zBack = zFront - bRad;
      const archH = Math.max(0.012, yMax - yMin);

      // Helper: convert signed arch length sMm -> elliptical angle theta
      const thetaOfS = (sMmAbs: number): number => {
        // Numerical integration along half-ellipse (aRad, bRad)
        let len = 0;
        const target = sMmAbs * 0.001;
        const steps = 64;
        const maxTh = Math.PI * 0.56;
        for (let st = 0; st < steps; st++) {
          const th0 = (st / steps) * maxTh;
          const th1 = ((st + 1) / steps) * maxTh;
          const tm = (th0 + th1) * 0.5;
          const ds = Math.hypot(aRad * Math.cos(tm), bRad * Math.sin(tm)) * (th1 - th0);
          if (len + ds >= target) {
            return th0 + (th1 - th0) * clamp((target - len) / Math.max(1e-6, ds), 0, 1);
          }
          len += ds;
        }
        return maxTh;
      };

      const baseVert = outPos.length / 3;
      const ringStride = vSegs + 1;

      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        const sMm = (u * 2 - 1) * maxArchMm;
        const sign = sMm >= 0 ? 1 : -1;
        const absS = Math.abs(sMm);
        const th = thetaOfS(absS);
        const q = evalToothProfile(absS, upper);

        const baseX = cx + sign * aRad * Math.sin(th);
        const baseZ = zBack + bRad * Math.cos(th);
        // Outward labial normal on ellipse
        let nx = sign * (Math.sin(th) / aRad);
        let nz = Math.cos(th) / bRad;
        const nl = Math.hypot(nx, nz) || 1;
        nx /= nl;
        nz /= nl;

        for (let iv = 0; iv <= vSegs; iv++) {
          // iv = 0..8 spans labial root -> labial biting edge; iv = 9..10 wraps smoothly under the biting edge (3D thickness!)
          const isWrap = iv >= vSegs - 1;
          const vLabial = isWrap ? 1.0 : iv / (vSegs - 2); // 0 = gum root, 1 = biting edge
          const wrapStep = isWrap ? (iv - (vSegs - 2)) / 2 : 0; // 0.5 -> 1.0 palatal return

          const isGum = vLabial < q.gumLineV;
          const vEnamel = clamp((vLabial - q.gumLineV) / Math.max(0.08, 1 - q.gumLineV), 0, 1);

          // 3D Sculpted Labial Relief (in metres):
          //   • Individual tooth labial dome bulge (`+0.8..1.05 mm`)
          //   • Deep 3D interdental V-embrasure grooves (`-0.85 mm`)
          //   • Rounded soft gingival cuff (`+0.50 mm` collar above each tooth neck)
          //   • Natural incisal labial tuck so tooth edge curves inward slightly like real enamel
          const grooveEnv = (1 - smoothstep(0.0, 0.26 + 0.48 * vEnamel * vEnamel, q.edgeMm)) * (isGum ? 0.22 : (0.42 + 0.58 * vEnamel));
          const crownDome = Math.sin(vEnamel * Math.PI * 0.86 + 0.14) * q.dome * (q.bulgeMm * 0.00072);
          const gumCuff = isGum
            ? (0.00050 * smoothstep(0.15, q.gumLineV, vLabial) * (0.65 + 0.35 * q.dome) - 0.00022 * (1 - vLabial / Math.max(0.05, q.gumLineV)))
            : 0;
          const incisalInward = !isGum ? -0.00065 * Math.pow(vEnamel, 2.8) : 0;
          const palatalDepth = isWrap ? -wrapStep * (0.0024 + 0.0010 * (1 - smoothstep(0, 35, absS))) : 0;

          const radialOffset = (isGum ? gumCuff : crownDome + incisalInward) - grooveEnv * 0.00046 + palatalDepth;

          // Natural smile-line vertical tooth height (~9.5 mm visible upper incisor crowns with natural bite separation!)
          const incisalReach = archH * (0.78 + (q.incisalDropMm * 0.001) / archH);
          const vY = isWrap ? 1.0 - wrapStep * 0.08 : vLabial;
          const py = upper
            ? yMax - vY * incisalReach
            : yMin + vY * incisalReach;
          const px = baseX + nx * radialOffset;
          const pz = baseZ + nz * radialOffset;

          outPos.push(px, py, pz);
          // Pack UV: upper arch -> v in [0.01, 0.49], lower arch -> v in [0.51, 0.99]
          const uvV = upper ? (0.01 + vLabial * 0.48) : (0.51 + vLabial * 0.48);
          outUv.push(u, uvV);

          // Find 4 nearest vertices in this body arch (rest space) for exact inverse-distance morph transfer!
          const nearest: Array<{ bodyVert: number; d2: number }> = [];
          for (const bvi of verts) {
            const dx = pos.getX(bvi) - px;
            const dy = pos.getY(bvi) - py;
            const dz = pos.getZ(bvi) - pz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (nearest.length < 4) {
              nearest.push({ bodyVert: bvi, d2 });
              if (nearest.length === 4) nearest.sort((p, q2) => p.d2 - q2.d2);
            } else if (d2 < nearest[3].d2) {
              nearest[3] = { bodyVert: bvi, d2 };
              nearest.sort((p, q2) => p.d2 - q2.d2);
            }
          }
          let wSum = 0;
          const anchors = nearest.map((n) => {
            const w = 1 / Math.max(1e-7, n.d2 + 1e-6);
            wSum += w;
            return { bodyVert: n.bodyVert, weight: w };
          });
          for (const a of anchors) a.weight /= wSum;
          transfers.push({ archIdx: archIdx as 0 | 1, anchors });
        }
      }

      // Stitch quad strip triangles (winding chosen so outward labial normals face front!)
      for (let iu = 0; iu < uSegs; iu++) {
        for (let iv = 0; iv < vSegs; iv++) {
          const a = baseVert + iu * ringStride + iv;
          const b = baseVert + (iu + 1) * ringStride + iv;
          const c = baseVert + (iu + 1) * ringStride + (iv + 1);
          const d = baseVert + iu * ringStride + (iv + 1);
          if (upper) {
            outIndices.push(a, d, b, b, d, c);
          } else {
            outIndices.push(a, b, d, b, c, d);
          }
        }
      }
    }

    const vertCount = outPos.length / 3;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
    geo.setIndex(outIndices);
    geo.computeVertexNormals();

    // Bind 100% rigidly to head bone (exact same bone as MakeHuman teeth in body.glb)
    const headBoneIdx = Math.max(0, body.skeleton.bones.findIndex((b) => b.name.toLowerCase() === 'head'));
    const si = new Uint16Array(vertCount * 4);
    const sw = new Float32Array(vertCount * 4);
    for (let i = 0; i < vertCount; i++) {
      si[i * 4] = headBoneIdx;
      sw[i * 4] = 1;
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));

    // Transfer all morph targets that affect REGION.teeth (+ likeness if present) 1:1 via inverse-distance weights!
    const dict = body.morphTargetDictionary ?? {};
    const mPos = g.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    const selfDict: Record<string, number> = {};
    const selfMorphs: THREE.BufferAttribute[] = [];
    const morphOrder: Array<{ name: string; bodyIdx: number; selfIdx: number }> = [];

    if (mPos) {
      for (const [name, bodyIdx] of Object.entries(dict)) {
        const attr = mPos[bodyIdx];
        if (!attr) continue;
        // Include likeness + any morph target with measurable displacement on teeth vertices
        let active = name === 'likeness';
        if (!active) {
          for (const vi of teethIds) {
            if (Math.abs(attr.getX(vi)) + Math.abs(attr.getY(vi)) + Math.abs(attr.getZ(vi)) > 2e-4) {
              active = true;
              break;
            }
          }
        }
        if (!active) continue;
        const delta = new Float32Array(vertCount * 3);
        for (let vi = 0; vi < vertCount; vi++) {
          let dx = 0, dy = 0, dz = 0;
          for (const anc of transfers[vi].anchors) {
            dx += attr.getX(anc.bodyVert) * anc.weight;
            dy += attr.getY(anc.bodyVert) * anc.weight;
            dz += attr.getZ(anc.bodyVert) * anc.weight;
          }
          delta[vi * 3] = dx;
          delta[vi * 3 + 1] = dy;
          delta[vi * 3 + 2] = dz;
        }
        const selfIdx = selfMorphs.length;
        selfDict[name] = selfIdx;
        selfMorphs.push(new THREE.BufferAttribute(delta, 3));
        morphOrder.push({ name, bodyIdx, selfIdx });
      }
    }

    if (selfMorphs.length) {
      geo.morphAttributes.position = selfMorphs;
      geo.morphTargetsRelative = true;
    }

    const tex = getRealisticDentalTextures();
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xffffff),
      map: tex.albedo,
      normalMap: tex.normal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.roughness,
      roughness: 1.0, // driven directly by roughnessMap (`0.12..0.18` wet enamel, `0.34` wet gums)
      metalness: 0.0,
      clearcoat: 0.92,
      clearcoatRoughness: 0.07,
      specularIntensity: 0.88,
      specularColor: new THREE.Color(0xfffaf4),
      envMapIntensity: 0.72,
      sheen: 0.08,
      sheenColor: new THREE.Color(0xe8a5a8),
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = 'realistic_teeth';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.morphTargetDictionary = selfDict;
    mesh.morphTargetInfluences = new Array(selfMorphs.length).fill(0);
    mesh.bind(body.skeleton, body.bindMatrix);

    const rig = new RealisticTeethRig(mesh, transfers, morphOrder, bodyTeethSet);
    rig.syncFromBody(body);
    return rig;
  }

  /** Sync morph weights & dynamic `likeness` deltas from `body` onto our sculpted 3D teeth mesh. */
  syncFromBody(body: THREE.SkinnedMesh): void {
    const bInf = body.morphTargetInfluences;
    const sInf = this.mesh.morphTargetInfluences;
    const bPos = body.geometry.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    const sPos = this.mesh.geometry.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    if (!bInf || !sInf) return;

    let updatedLikeness = false;
    for (const entry of this.morphOrder) {
      sInf[entry.selfIdx] = bInf[entry.bodyIdx] ?? 0;
      if (entry.name === 'likeness' && bPos?.[entry.bodyIdx] && sPos?.[entry.selfIdx]) {
        const srcAttr = bPos[entry.bodyIdx];
        const dstAttr = sPos[entry.selfIdx];
        const dstArr = dstAttr.array as Float32Array;
        for (let vi = 0; vi < this.transfers.length; vi++) {
          let dx = 0, dy = 0, dz = 0;
          for (const anc of this.transfers[vi].anchors) {
            dx += srcAttr.getX(anc.bodyVert) * anc.weight;
            dy += srcAttr.getY(anc.bodyVert) * anc.weight;
            dz += srcAttr.getZ(anc.bodyVert) * anc.weight;
          }
          dstArr[vi * 3] = dx;
          dstArr[vi * 3 + 1] = dy;
          dstArr[vi * 3 + 2] = dz;
        }
        dstAttr.needsUpdate = true;
        updatedLikeness = true;
      }
    }
    if (updatedLikeness) this.mesh.geometry.dispose();
  }

  /** Hide the raw flat MakeHuman `REGION.teeth` ribbon triangles on `body.geometry` so zero z-fighting occurs. */
  hideRawBodyTeeth(body: THREE.SkinnedMesh): void {
    const idx = body.geometry.getIndex();
    if (!idx) return;
    const arr = idx.array;
    const kept: number[] = [];
    const droppedTris: number[] = [];
    for (let k = 0; k + 2 < arr.length; k += 3) {
      const a = arr[k], b = arr[k + 1], c = arr[k + 2];
      if (this.bodyTeethSet.has(a) && this.bodyTeethSet.has(b) && this.bodyTeethSet.has(c)) {
        droppedTris.push(a, b, c);
        continue;
      }
      kept.push(a, b, c);
    }
    if (droppedTris.length > 0) {
      this.droppedTeethTris = droppedTris;
      body.geometry.setIndex(kept);
    }
  }

  /** Restore raw `REGION.teeth` triangles before `dresser.setLikeness()` so `teethFollowMouth` can measure arch bounds. */
  restoreRawBodyTeeth(body: THREE.SkinnedMesh): void {
    if (!this.droppedTeethTris.length) return;
    const idx = body.geometry.getIndex();
    if (!idx) return;
    const arr = idx.array;
    // Check if teeth tris are already present (e.g. after dresser.clear())
    for (let k = 0; k + 2 < arr.length; k += 3) {
      if (this.bodyTeethSet.has(arr[k]) && this.bodyTeethSet.has(arr[k + 1]) && this.bodyTeethSet.has(arr[k + 2])) {
        return;
      }
    }
    const merged = new Array<number>(arr.length + this.droppedTeethTris.length);
    for (let i = 0; i < arr.length; i++) merged[i] = arr[i];
    for (let i = 0; i < this.droppedTeethTris.length; i++) merged[arr.length + i] = this.droppedTeethTris[i];
    body.geometry.setIndex(merged);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.parent?.remove(this.mesh);
  }
}
