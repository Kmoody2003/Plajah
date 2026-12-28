// The sharp-curve signs (civil/curveSigns.ts) as meshes: yellow diamond curve / turn / hairpin warnings with the advisory speed plate below them, and
// chevron alignment signs on the outside of the bend. Every face lies on one sheet, and the signs of a 400 m square are two meshes: the faces, and the
// grey backs with the galvanised posts. (One instanced mesh per face, front and back, was 31 draws wherever the camera stood, 2026-12-27.)
import * as THREE from 'three';
import type { CurveSign } from './civil/curveSigns';

export interface PlacedSign extends CurveSign { y: number }

const YELLOW = '#f5c400', BLACK = '#111111';

function faceCanvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  return cv;
}
const diamond = (g: CanvasRenderingContext2D, S: number, fill: string, border: boolean): void => {
  g.beginPath(); g.moveTo(S / 2, 4); g.lineTo(S - 4, S / 2); g.lineTo(S / 2, S - 4); g.lineTo(4, S / 2); g.closePath();
  g.fillStyle = fill; g.fill();
  if (border) { g.lineWidth = 10; g.strokeStyle = BLACK; g.beginPath(); g.moveTo(S / 2, 20); g.lineTo(S - 20, S / 2); g.lineTo(S / 2, S - 20); g.lineTo(20, S / 2); g.closePath(); g.stroke(); }
};
/** the warning's symbol: an arrow bending the bend's way (curve: gentle, turn: square, hairpin: doubled back); hand +1 to the right */
function warnFace(kind: 'curve' | 'turn' | 'hairpin', hand: 1 | -1): HTMLCanvasElement {
  return faceCanvas(256, 256, (g) => {
    diamond(g, 256, YELLOW, true);
    g.save(); g.translate(128, 128); g.scale(hand, 1);
    g.strokeStyle = BLACK; g.fillStyle = BLACK; g.lineWidth = 20; g.lineCap = 'butt'; g.lineJoin = 'miter';
    g.beginPath();
    let hx = 0, hy = 0, ang = 0;
    if (kind === 'curve') { g.moveTo(-18, 70); g.bezierCurveTo(-18, 10, 30, 0, 30, -40); hx = 30; hy = -48; ang = -Math.PI / 2; }
    else if (kind === 'turn') { g.moveTo(-26, 72); g.lineTo(-26, -20); g.lineTo(34, -20); hx = 44; hy = -20; ang = 0; }
    else { g.moveTo(-34, 70); g.lineTo(-34, -20); g.arc(0, -20, 34, Math.PI, 0); g.lineTo(34, 30); hx = 34; hy = 42; ang = Math.PI / 2; }
    g.stroke();
    g.translate(hx, hy); g.rotate(ang);
    g.beginPath(); g.moveTo(22, 0); g.lineTo(-12, -24); g.lineTo(-12, 24); g.closePath(); g.fill();
    g.restore();
  });
}
function plateFace(mph: number): HTMLCanvasElement {
  return faceCanvas(192, 192, (g) => {
    g.fillStyle = YELLOW; g.fillRect(0, 0, 192, 192);
    g.lineWidth = 8; g.strokeStyle = BLACK; g.strokeRect(10, 10, 172, 172);
    g.fillStyle = BLACK; g.textAlign = 'center';
    g.font = '700 92px Arial, sans-serif'; g.fillText(String(mph), 96, 112);
    g.font = '700 38px Arial, sans-serif'; g.fillText('MPH', 96, 162);
  });
}
function chevronFace(hand: 1 | -1): HTMLCanvasElement {
  return faceCanvas(128, 160, (g) => {
    g.fillStyle = YELLOW; g.fillRect(0, 0, 128, 160);
    g.save(); g.translate(64, 80); g.scale(hand, 1);
    g.fillStyle = BLACK; g.beginPath(); g.moveTo(-34, -56); g.lineTo(6, 0); g.lineTo(-34, 56); g.lineTo(-6, 56); g.lineTo(34, 0); g.lineTo(-6, -56); g.closePath(); g.fill();
    g.restore();
  });
}

/** how far a sign shows: a 1.15 m warning is four pixels wide at 420 m */
const SHOWN = 420, CELL = 400, TILE = 288, PAD = 16;

/** The signs in 400 m squares. `hide(i)` takes sign i out (a car that knocks one down). */
export function curveSignMeshes(signs: PlacedSign[]): { group: THREE.Group; hide: (i: number) => void } {
  const group = new THREE.Group(); group.name = 'curve-signs';
  const faceOf = (s: PlacedSign): string => (s.kind === 'plate' ? 'plate' + (s.mph ?? 25) : s.kind === 'chevron' ? 'chev' + (s.hand ?? 1) : s.kind + (s.hand ?? 1));
  // ---- the sheet: every face in use, and the two greys the backs and posts are cut from ----
  const canvases = new Map<string, HTMLCanvasElement>([
    ['grey', faceCanvas(32, 32, (g) => { g.fillStyle = '#8e9398'; g.fillRect(0, 0, 32, 32); })],
    ['greyDiamond', faceCanvas(256, 256, (g) => diamond(g, 256, '#8e9398', false))],
  ]);
  for (const s of signs) { const k = faceOf(s); if (!canvases.has(k)) canvases.set(k, s.kind === 'plate' ? plateFace(s.mph ?? 25) : s.kind === 'chevron' ? chevronFace(s.hand ?? 1) : warnFace(s.kind, s.hand ?? 1)); }
  const cols = Math.ceil(Math.sqrt(canvases.size)), rows = Math.ceil(canvases.size / cols), W = cols * TILE, H = rows * TILE, sheet = document.createElement('canvas');
  sheet.width = W; sheet.height = H;
  const ctx = sheet.getContext('2d')!, at = new Map<string, [number, number, number, number]>();
  [...canvases].forEach(([k, cv], n) => {
    const x = (n % cols) * TILE + PAD, y = Math.floor(n / cols) * TILE + PAD, S = TILE - PAD * 2;
    // a square face runs into its margin, so the smaller mip levels do not mix in the empty sheet round it
    if (!/^(curve|turn|hairpin|greyDiamond)/.test(k)) ctx.drawImage(cv, x - PAD, y - PAD, TILE, TILE);
    ctx.drawImage(cv, x, y, S, S);
    at.set(k, [x / W, 1 - (y + S) / H, (x + S) / W, 1 - y / H]);
  });
  const tex = new THREE.CanvasTexture(sheet); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const frontMat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.35, metalness: 0.1, emissive: 0x222222, emissiveIntensity: 0.15 });
  const backMat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.5, metalness: 0.6 });
  // ---- the signs, by square ----
  interface Build { pos: number[]; nor: number[]; uv: number[]; idx: number[] }
  const cells = new Map<string, number[]>(), fresh = (): Build => ({ pos: [], nor: [], uv: [], idx: [] });
  signs.forEach((s, i) => { const k = Math.floor(s.x / CELL) + ',' + Math.floor(s.z / CELL), l = cells.get(k); if (l) l.push(i); else cells.set(k, [i]); });
  const parts: { mesh: THREE.Mesh; from: number; to: number }[][] = signs.map(() => []);
  const quad = (b: Build, c: number[], right: number[], hw: number, hh: number, n: number[], [u0, v0, u1, v1]: number[]): void => {
    const o = b.pos.length / 3;
    for (const [a, e] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { b.pos.push(c[0] + right[0] * a * hw, c[1] + e * hh, c[2] + right[1] * a * hw); b.nor.push(n[0], 0, n[1]); b.uv.push(a < 0 ? u0 : u1, e < 0 ? v0 : v1); }
    b.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  for (const list of cells.values()) {
    const front = fresh(), back = fresh(), marks: [number, number, number, number, number][] = [];
    for (const i of list) {
      const s = signs[i], nx = Math.sin(s.yaw), nz = Math.cos(s.yaw), warn = s.kind !== 'plate' && s.kind !== 'chevron', f0 = front.pos.length / 3, b0 = back.pos.length / 3;
      const y = s.y + (s.kind === 'plate' ? 1.55 : s.kind === 'chevron' ? 1.45 : 2.35), hw = s.kind === 'plate' ? 0.31 : s.kind === 'chevron' ? 0.3 : 0.575, hh = s.kind === 'chevron' ? 0.375 : hw;
      quad(front, [s.x + nx * 0.03, y, s.z + nz * 0.03], [nz, -nx], hw, hh, [nx, nz], at.get(faceOf(s))!);
      quad(back, [s.x + nx * 0.015, y, s.z + nz * 0.015], [-nz, nx], hw, hh, [-nx, -nz], at.get(warn ? 'greyDiamond' : 'grey')!);
      // a warning's post carries its plate (one post per spot); every chevron has its own
      if (s.kind !== 'plate') {
        const h = s.kind === 'chevron' ? 1.8 : 2.9, g = at.get('grey')!, mid = [(g[0] + g[2]) / 2, (g[1] + g[3]) / 2, (g[0] + g[2]) / 2, (g[1] + g[3]) / 2];
        for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) quad(back, [s.x + ax * 0.035, s.y - 0.3 + (h + 0.3) / 2, s.z + az * 0.035], [az, -ax], 0.035, (h + 0.3) / 2, [ax, az], mid);
      }
      marks.push([i, f0, front.pos.length / 3, b0, back.pos.length / 3]);
    }
    const mesh = (b: Build, m: THREE.Material): THREE.Mesh => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); g.setIndex(b.idx);
      g.computeBoundingSphere();
      const r = new THREE.Mesh(g, m); r.name = 'curve-signs'; r.castShadow = true; r.userData.maxDist = SHOWN; group.add(r); return r;
    };
    const fm = mesh(front, frontMat), bm = mesh(back, backMat);
    for (const [i, f0, f1, b0, b1] of marks) parts[i].push({ mesh: fm, from: f0, to: f1 }, { mesh: bm, from: b0, to: b1 });
  }
  const hide = (i: number): void => {
    const near = signs.map((_, j) => j).filter((j) => Math.hypot(signs[j].x - signs[i].x, signs[j].z - signs[i].z) < 0.2);   // the plate goes down with its warning
    for (const j of near) for (const { mesh, from, to } of parts[j]) {
      const p = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let v = from; v < to; v++) p.setXYZ(v, signs[j].x, signs[j].y - 5, signs[j].z);                                   // to a point: nothing is drawn of it
      p.needsUpdate = true;
    }
  };
  return { group, hide };
}
