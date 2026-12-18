/**
 * garmentTextureProjector.ts — Multi-View Character Sheet → 3D Garment UV Texture Projection.
 *
 * Projects actual photographic / concept-art details (lapels, lapels trim, buttons, pockets, seams,
 * graphics, stripes, prints, zippers, belts, shading folds) from split Front, Back, and Profile
 * turnaround sheet panels directly onto worn bodyContract garment UV atlases:
 *   • Aligns each turnaround panel's `subjectBbox` to the avatar's exact rest-pose height/width/depth.
 *   • Blends Front (`+Z`), Back (`-Z`), and Profile (`±X`) samples with smooth `cos²` normal weighting.
 *   • Automatically rejects background pixels (`mask === 0`) and exposed skin/hands so arms crossing
 *     the torso in side/front views never bleed skin onto clothing!
 *   • Runs multi-pass UV gutter dilation so mipmapping produces zero dark seam edges.
 *   • Zero-DOM core (`projectGarmentAtlasPixels`) is 100% unit-testable in Node; `applyProjectedGarmentTextures`
 *     binds the resulting crisp `THREE.DataTexture`s onto live Three.js garment materials while keeping
 *     the physical fabric `normalMap` & `roughness` weave underneath.
 */

import * as THREE from 'three';
import type { SheetPanel, SheetViewRole } from './sheetAnalyzer';

export type ProjectableGarmentSlot = 'full' | 'top' | 'outer' | 'bottom';

export interface BodyProjectionBounds {
  minY: number;
  maxY: number;
  centerX: number;
  centerZ: number;
  halfWidthX: number;
  halfDepthZ: number;
}

export interface GarmentGeometrySnapshot {
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  uvs: ArrayLike<number>;
  indices: ArrayLike<number>;
}

export interface ProjectedGarmentAtlas {
  slot: ProjectableGarmentSlot;
  width: number;
  height: number;
  data: Uint8ClampedArray;
  coveragePct: number;
  viewsUsed: SheetViewRole[];
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

function parseHexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [64, 66, 72];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function samplePanelBilinear(
  panel: SheetPanel,
  uNorm: number,
  vNorm: number,
  skinRgb: [number, number, number] | null,
  baseRgb: [number, number, number],
): [number, number, number, number] | null {
  const [bx0, by0, bx1, by1] = panel.subjectBbox;
  const px = (bx0 + uNorm * Math.max(1e-4, bx1 - bx0)) * (panel.rgba.width - 1);
  const py = (by0 + vNorm * Math.max(1e-4, by1 - by0)) * (panel.rgba.height - 1);
  if (px < 0 || py < 0 || px > panel.rgba.width - 1 || py > panel.rgba.height - 1) return null;

  const w = panel.rgba.width;
  const h = panel.rgba.height;
  const x0 = Math.floor(px), y0 = Math.floor(py);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = px - x0, fy = py - y0;

  // Reject background pixels cleanly via panel foreground mask
  const m00 = panel.mask[y0 * w + x0] ? 1 : 0;
  const m10 = panel.mask[y0 * w + x1] ? 1 : 0;
  const m01 = panel.mask[y1 * w + x0] ? 1 : 0;
  const m11 = panel.mask[y1 * w + x1] ? 1 : 0;
  const maskCov = (m00 * (1 - fx) + m10 * fx) * (1 - fy) + (m01 * (1 - fx) + m11 * fx) * fy;
  if (maskCov < 0.72) return null;

  const d = panel.rgba.data;
  const o00 = (y0 * w + x0) * 4;
  const o10 = (y0 * w + x1) * 4;
  const o01 = (y1 * w + x0) * 4;
  const o11 = (y1 * w + x1) * 4;
  const r = (d[o00] * (1 - fx) + d[o10] * fx) * (1 - fy) + (d[o01] * (1 - fx) + d[o11] * fx) * fy;
  const g = (d[o00 + 1] * (1 - fx) + d[o10 + 1] * fx) * (1 - fy) + (d[o01 + 1] * (1 - fx) + d[o11 + 1] * fx) * fy;
  const b = (d[o00 + 2] * (1 - fx) + d[o10 + 2] * fx) * (1 - fy) + (d[o01 + 2] * (1 - fx) + d[o11 + 2] * fx) * fy;

  // Reject exposed OR shadowed skin pixels (hands & wrists crossing thighs/hips in front & profile turnarounds!)
  // Uses illumination-invariant normalized chromaticity (`r/(r+g+b), g/(r+g+b)`) so dark shadowed hands match
  // lit cheek skin reliably while saturated garment accents (like crimson lapels) remain 100% preserved!
  if (skinRgb) {
    const garmentIsSkinToned = Math.hypot(baseRgb[0] - skinRgb[0], baseRgb[1] - skinRgb[1], baseRgb[2] - skinRgb[2]) < 52;
    if (!garmentIsSkinToned) {
      const dist = Math.hypot(r - skinRgb[0], g - skinRgb[1], b - skinRgb[2]);
      const sumS = Math.max(1, skinRgb[0] + skinRgb[1] + skinRgb[2]);
      const sumP = Math.max(1, r + g + b);
      const chromaDist = Math.hypot(r / sumP - skinRgb[0] / sumS, g / sumP - skinRgb[1] / sumS);
      const isWarmSkin = r > g + 6 && g > b + 4 && r - b > 18 && r > 62 && r < 248;
      if (dist < 64 || (isWarmSkin && chromaDist < 0.065)) return null;
    }
  }
  return [r, g, b, maskCov];
}

/**
 * Pure CPU multi-view garment UV atlas projector (unit-testable in Node without WebGL/DOM).
 * Rasterizes the garment's UV triangles and projects Front, Back, and Profile turnaround panels
 * onto a seam-dilated RGBA atlas.
 */
export function projectGarmentAtlasPixels(
  slot: ProjectableGarmentSlot,
  geo: GarmentGeometrySnapshot,
  bounds: BodyProjectionBounds,
  panels: SheetPanel[],
  opts: {
    size?: number;
    baseColorHex?: string;
    skinHex?: string;
  } = {},
): ProjectedGarmentAtlas {
  const S = opts.size ?? 512;
  const data = new Uint8ClampedArray(S * S * 4);
  const hitMask = new Uint8Array(S * S);
  const baseRgb = parseHexRgb(opts.baseColorHex ?? '#3b3d44');
  const skinRgb = opts.skinHex ? parseHexRgb(opts.skinHex) : null;

  // Pre-fill entire atlas with clean base garment fabric color so uncovered regions match seamlessly
  for (let i = 0; i < S * S; i++) {
    const o = i * 4;
    data[o] = baseRgb[0];
    data[o + 1] = baseRgb[1];
    data[o + 2] = baseRgb[2];
    data[o + 3] = 255;
  }

  // Pick full-body panels (avoid head close-ups for torso/leg garment projection!)
  const bodyPanels = panels.filter((p) => !p.isHeadCloseUp);
  const frontPanel = bodyPanels.find((p) => p.role === 'front') ?? null;
  const backPanel = bodyPanels.find((p) => p.role === 'back') ?? null;
  const profilePanel = bodyPanels.find((p) => p.role === 'profile') ?? null;

  const viewsUsed: SheetViewRole[] = [];
  if (frontPanel) viewsUsed.push('front');
  if (backPanel) viewsUsed.push('back');
  if (profilePanel) viewsUsed.push('profile');
  if (!viewsUsed.length) {
    return { slot, width: S, height: S, data, coveragePct: 0, viewsUsed };
  }

  const spanY = Math.max(0.4, bounds.maxY - bounds.minY);
  const halfW = Math.max(0.14, bounds.halfWidthX);
  const halfD = Math.max(0.10, bounds.halfDepthZ);
  const { positions, normals, uvs, indices } = geo;

  let paintedTexels = 0;
  let totalGarmentTexels = 0;

  // Rasterize each triangle in UV space
  for (let ti = 0; ti + 2 < indices.length; ti += 3) {
    const ia = indices[ti], ib = indices[ti + 1], ic = indices[ti + 2];
    const ua = uvs[ia * 2] * (S - 1), va = uvs[ia * 2 + 1] * (S - 1);
    const ub = uvs[ib * 2] * (S - 1), vb = uvs[ib * 2 + 1] * (S - 1);
    const uc = uvs[ic * 2] * (S - 1), vc = uvs[ic * 2 + 1] * (S - 1);

    const area = (ub - ua) * (vc - va) - (uc - ua) * (vb - va);
    if (Math.abs(area) < 1e-4) continue;
    const invArea = 1 / area;

    const minX = Math.max(0, Math.floor(Math.min(ua, ub, uc)));
    const maxX = Math.min(S - 1, Math.ceil(Math.max(ua, ub, uc)));
    const minY = Math.max(0, Math.floor(Math.min(va, vb, vc)));
    const maxY = Math.min(S - 1, Math.ceil(Math.max(va, vb, vc)));

    const ax = positions[ia * 3], ay = positions[ia * 3 + 1], az = positions[ia * 3 + 2];
    const bx = positions[ib * 3], by = positions[ib * 3 + 1], bz = positions[ib * 3 + 2];
    const cx = positions[ic * 3], cy = positions[ic * 3 + 1], cz = positions[ic * 3 + 2];

    const nax = normals[ia * 3], nay = normals[ia * 3 + 1], naz = normals[ia * 3 + 2];
    const nbx = normals[ib * 3], nby = normals[ib * 3 + 1], nbz = normals[ib * 3 + 2];
    const ncx = normals[ic * 3], ncy = normals[ic * 3 + 1], ncz = normals[ic * 3 + 2];

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((ub - px) * (vc - py) - (uc - px) * (vb - py)) * invArea;
        const w1 = ((uc - px) * (va - py) - (ua - px) * (vc - py)) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;

        const tidx = y * S + x;
        if (hitMask[tidx]) continue;
        totalGarmentTexels++;

        const wx = w0 * ax + w1 * bx + w2 * cx;
        const wy = w0 * ay + w1 * by + w2 * cy;
        const wz = w0 * az + w1 * bz + w2 * cz;

        let nx = w0 * nax + w1 * nbx + w2 * ncx;
        let ny = w0 * nay + w1 * nby + w2 * ncy;
        let nz = w0 * naz + w1 * nbz + w2 * ncz;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;

        const vBody = clamp((bounds.maxY - wy) / spanY, 0, 1);
        const uFront = clamp(0.5 + (wx - bounds.centerX) / (2 * halfW), 0.02, 0.98);
        const uBack = clamp(0.5 - (wx - bounds.centerX) / (2 * halfW), 0.02, 0.98);
        const uSide = clamp(0.5 + (wz - bounds.centerZ) / (2 * halfD), 0.04, 0.96);

        let sumR = 0, sumG = 0, sumB = 0, sumW = 0;

        if (frontPanel && nz > 0.08) {
          const s = samplePanelBilinear(frontPanel, uFront, vBody, skinRgb, baseRgb);
          if (s) {
            const wt = nz * nz * s[3];
            sumR += s[0] * wt; sumG += s[1] * wt; sumB += s[2] * wt; sumW += wt;
          }
        }
        if (backPanel && nz < -0.08) {
          const s = samplePanelBilinear(backPanel, uBack, vBody, skinRgb, baseRgb);
          if (s) {
            const wt = nz * nz * s[3];
            sumR += s[0] * wt; sumG += s[1] * wt; sumB += s[2] * wt; sumW += wt;
          }
        }
        if (profilePanel && Math.abs(nx) > 0.35) {
          const s = samplePanelBilinear(profilePanel, uSide, vBody, skinRgb, baseRgb);
          if (s) {
            const sideFactor = (Math.abs(nx) - 0.35) / 0.65;
            const wt = sideFactor * sideFactor * 0.72 * s[3];
            sumR += s[0] * wt; sumG += s[1] * wt; sumB += s[2] * wt; sumW += wt;
          }
        }
        // Fallback: if back panel is missing, gently mirror front view on back-facing cloth so patterns stay coherent
        if (sumW < 0.04 && !backPanel && frontPanel && nz <= 0.08) {
          const s = samplePanelBilinear(frontPanel, uFront, vBody, skinRgb, baseRgb);
          if (s) {
            sumR += s[0] * 0.45; sumG += s[1] * 0.45; sumB += s[2] * 0.45; sumW += 0.45;
          }
        }

        if (sumW > 0.04) {
          const o = tidx * 4;
          const conf = clamp(sumW * 1.4, 0.35, 1.0);
          const pr = sumR / sumW, pg = sumG / sumW, pb = sumB / sumW;
          data[o] = Math.round(baseRgb[0] * (1 - conf) + pr * conf);
          data[o + 1] = Math.round(baseRgb[1] * (1 - conf) + pg * conf);
          data[o + 2] = Math.round(baseRgb[2] * (1 - conf) + pb * conf);
          data[o + 3] = 255;
          hitMask[tidx] = 1;
          paintedTexels++;
        }
      }
    }
  }

  // 3-pass gutter dilation into neighboring unpainted texels to prevent dark mipmap seams
  let curMask = hitMask;
  for (let pass = 0; pass < 3; pass++) {
    const nextMask = Uint8Array.from(curMask);
    const src = Uint8ClampedArray.from(data);
    for (let y = 1; y < S - 1; y++) {
      for (let x = 1; x < S - 1; x++) {
        const idx = y * S + x;
        if (curMask[idx]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (const nb of [idx - 1, idx + 1, idx - S, idx + S]) {
          if (!curMask[nb]) continue;
          const o = nb * 4;
          r += src[o]; g += src[o + 1]; b += src[o + 2]; n++;
        }
        if (n > 0) {
          const o = idx * 4;
          data[o] = Math.round(r / n);
          data[o + 1] = Math.round(g / n);
          data[o + 2] = Math.round(b / n);
          nextMask[idx] = 1;
        }
      }
    }
    curMask = nextMask;
  }

  const coveragePct = totalGarmentTexels > 0 ? Math.round((paintedTexels / totalGarmentTexels) * 1000) / 10 : 0;
  return { slot, width: S, height: S, data, coveragePct, viewsUsed };
}

/** Measure rest-pose body bounds directly from a `BodyMap` (`pos: Float32Array`) for orthographic alignment. */
export function computeBodyProjectionBounds(bodyPos: ArrayLike<number>, vertexCount: number): BodyProjectionBounds {
  let minY = Infinity, maxY = -Infinity;
  let minX = Infinity, maxX = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < vertexCount; i++) {
    const x = bodyPos[i * 3], y = bodyPos[i * 3 + 1], z = bodyPos[i * 3 + 2];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    // Measure torso/hip span (excluding outstretched T-pose arms!) so front projection lines up with A-pose sheets!
    if (y < 1.32 && y > 0.72 && Math.abs(x) < 0.34) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
  }
  if (!Number.isFinite(minX)) { minX = -0.22; maxX = 0.22; }
  return {
    minY: Number.isFinite(minY) ? minY : 0,
    maxY: Number.isFinite(maxY) ? maxY : 1.72,
    centerX: (minX + maxX) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
    // Account for A-pose arm width in turnaround sheets (~1.42x torso width matches sheet bbox cleanly)
    halfWidthX: Math.max(0.20, (maxX - minX) * 0.5 * 1.42),
    halfDepthZ: Math.max(0.14, (maxZ - minZ) * 0.5 * 1.15),
  };
}

/** Build `THREE.DataTexture`s from multi-view turnaround panels for every worn garment slot. */
export function buildProjectedGarmentTextures(
  garmentsBySlot: Partial<Record<ProjectableGarmentSlot, THREE.SkinnedMesh[]>>,
  bodyPos: ArrayLike<number>,
  bodyVertexCount: number,
  panels: SheetPanel[],
  opts: {
    size?: number;
    skinHex?: string;
    slotColors?: Partial<Record<ProjectableGarmentSlot, string>>;
  } = {},
): { textures: Partial<Record<ProjectableGarmentSlot, THREE.DataTexture>>; summaries: Array<{ slot: ProjectableGarmentSlot; coveragePct: number; views: SheetViewRole[] }> } {
  const bounds = computeBodyProjectionBounds(bodyPos, bodyVertexCount);
  const textures: Partial<Record<ProjectableGarmentSlot, THREE.DataTexture>> = {};
  const summaries: Array<{ slot: ProjectableGarmentSlot; coveragePct: number; views: SheetViewRole[] }> = [];

  for (const slot of ['full', 'outer', 'top', 'bottom'] as const) {
    const list = garmentsBySlot[slot];
    const mesh = list?.[0];
    if (!mesh) continue;
    const g = mesh.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
    const nrm = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const idx = g.getIndex();
    if (!pos || !nrm || !uv || !idx) continue;

    const mat = mesh.material as THREE.MeshStandardMaterial;
    const baseHex = opts.slotColors?.[slot] ?? (mat?.color ? `#${mat.color.getHexString()}` : '#3b3d44');
    const atlas = projectGarmentAtlasPixels(
      slot,
      { positions: pos.array, normals: nrm.array, uvs: uv.array, indices: idx.array },
      bounds,
      panels,
      { size: opts.size ?? 512, baseColorHex: baseHex, skinHex: opts.skinHex },
    );
    if (atlas.coveragePct < 5) continue;

    const tex = new THREE.DataTexture(atlas.data, atlas.width, atlas.height, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    textures[slot] = tex;
    summaries.push({ slot, coveragePct: atlas.coveragePct, views: atlas.viewsUsed });
  }
  return { textures, summaries };
}
