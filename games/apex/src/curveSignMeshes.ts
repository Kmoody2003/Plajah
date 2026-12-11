// The sharp-curve signs (civil/curveSigns.ts) as meshes: yellow diamond curve / turn / hairpin warnings with the advisory speed plate below them, and
// chevron alignment signs on the outside of the bend. One instanced mesh per face (drawn once in a canvas), a grey back on each, galvanised posts.
import * as THREE from 'three';
import type { CurveSign } from './civil/curveSigns';

export interface PlacedSign extends CurveSign { y: number }

const YELLOW = '#f5c400', BLACK = '#111111';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const diamond = (g: CanvasRenderingContext2D, S: number, fill: string, border: boolean): void => {
  g.beginPath(); g.moveTo(S / 2, 4); g.lineTo(S - 4, S / 2); g.lineTo(S / 2, S - 4); g.lineTo(4, S / 2); g.closePath();
  g.fillStyle = fill; g.fill();
  if (border) { g.lineWidth = 10; g.strokeStyle = BLACK; g.beginPath(); g.moveTo(S / 2, 20); g.lineTo(S - 20, S / 2); g.lineTo(S / 2, S - 20); g.lineTo(20, S / 2); g.closePath(); g.stroke(); }
};
/** the warning's symbol: an arrow bending the bend's way (curve: gentle, turn: square, hairpin: doubled back); hand +1 to the right */
function warnFace(kind: 'curve' | 'turn' | 'hairpin', hand: 1 | -1): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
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
function plateFace(mph: number): THREE.CanvasTexture {
  return canvasTex(192, 192, (g) => {
    g.fillStyle = YELLOW; g.fillRect(0, 0, 192, 192);
    g.lineWidth = 8; g.strokeStyle = BLACK; g.strokeRect(10, 10, 172, 172);
    g.fillStyle = BLACK; g.textAlign = 'center';
    g.font = '700 92px Arial, sans-serif'; g.fillText(String(mph), 96, 112);
    g.font = '700 38px Arial, sans-serif'; g.fillText('MPH', 96, 162);
  });
}
function chevronFace(hand: 1 | -1): THREE.CanvasTexture {
  return canvasTex(128, 160, (g) => {
    g.fillStyle = YELLOW; g.fillRect(0, 0, 128, 160);
    g.save(); g.translate(64, 80); g.scale(hand, 1);
    g.fillStyle = BLACK; g.beginPath(); g.moveTo(-34, -56); g.lineTo(6, 0); g.lineTo(-34, 56); g.lineTo(-6, 56); g.lineTo(34, 0); g.lineTo(-6, -56); g.closePath(); g.fill();
    g.restore();
  });
}

/**
 * The signs as instanced meshes. `onHit(i)` returns a function hiding sign i (a car that knocks one down takes it out).
 */
export function curveSignMeshes(signs: PlacedSign[]): { group: THREE.Group; hide: (i: number) => void } {
  const group = new THREE.Group(); group.name = 'curve-signs';
  const backMat = new THREE.MeshStandardMaterial({ color: 0x8e9398, roughness: 0.55, metalness: 0.6 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0xa7acb1, roughness: 0.4, metalness: 0.8 });
  const diamondBack = canvasTex(256, 256, (g) => diamond(g, 256, '#8e9398', false));
  const diamondBackMat = new THREE.MeshStandardMaterial({ map: diamondBack, alphaTest: 0.5, roughness: 0.55, metalness: 0.5 });
  // each kind's panel: size, height of its centre, and which signs use which face
  const faces = new Map<string, { geo: THREE.PlaneGeometry; mat: THREE.Material; back: THREE.Material; y: number; list: number[] }>();
  const faceFor = (s: PlacedSign): string => (s.kind === 'plate' ? 'plate' + (s.mph ?? 25) : s.kind === 'chevron' ? 'chev' + (s.hand ?? 1) : s.kind + (s.hand ?? 1));
  signs.forEach((s, i) => {
    const key = faceFor(s);
    let f = faces.get(key);
    if (!f) {
      const tex = s.kind === 'plate' ? plateFace(s.mph ?? 25) : s.kind === 'chevron' ? chevronFace(s.hand ?? 1) : warnFace(s.kind, s.hand ?? 1);
      const isWarn = s.kind !== 'plate' && s.kind !== 'chevron';
      f = {
        geo: s.kind === 'plate' ? new THREE.PlaneGeometry(0.62, 0.62) : s.kind === 'chevron' ? new THREE.PlaneGeometry(0.6, 0.75) : new THREE.PlaneGeometry(1.15, 1.15),
        mat: new THREE.MeshStandardMaterial({ map: tex, alphaTest: isWarn ? 0.5 : 0, roughness: 0.35, metalness: 0.1, emissive: 0x222222, emissiveIntensity: 0.15 }),
        back: isWarn ? diamondBackMat : backMat,
        y: s.kind === 'plate' ? 1.55 : s.kind === 'chevron' ? 1.45 : 2.35,
        list: [],
      };
      faces.set(key, f);
    }
    f.list.push(i);
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const where = new Map<number, { mesh: THREE.InstancedMesh; k: number }[]>();
  const put = (mesh: THREE.InstancedMesh, k: number, i: number): void => { const l = where.get(i); if (l) l.push({ mesh, k }); else where.set(i, [{ mesh, k }]); };
  for (const f of faces.values()) {
    const front = new THREE.InstancedMesh(f.geo, f.mat, f.list.length), back = new THREE.InstancedMesh(f.geo, f.back, f.list.length);
    f.list.forEach((i, k) => {
      const s = signs[i], nx = Math.sin(s.yaw), nz = Math.cos(s.yaw);
      q.setFromAxisAngle(up, s.yaw);
      front.setMatrixAt(k, m4.compose(p.set(s.x + nx * 0.03, s.y + f.y, s.z + nz * 0.03), q, one)); put(front, k, i);
      q.setFromAxisAngle(up, s.yaw + Math.PI);
      back.setMatrixAt(k, m4.compose(p.set(s.x + nx * 0.015, s.y + f.y, s.z + nz * 0.015), q, one)); put(back, k, i);
    });
    front.castShadow = back.castShadow = true;
    front.computeBoundingSphere(); back.computeBoundingSphere();
    group.add(front, back);
  }
  // posts: a warning's post carries its plate (one post per spot); every chevron has its own
  const postIdx = signs.map((s, i) => i).filter((i) => signs[i].kind !== 'plate');
  const postGeo = new THREE.BoxGeometry(0.07, 1, 0.07); postGeo.translate(0, 0.5, 0);
  const posts = new THREE.InstancedMesh(postGeo, postMat, postIdx.length);
  postIdx.forEach((i, k) => {
    const s = signs[i], h = s.kind === 'chevron' ? 1.8 : 2.9;
    posts.setMatrixAt(k, m4.compose(p.set(s.x, s.y - 0.3, s.z), q.identity(), new THREE.Vector3(1, h + 0.3, 1))); put(posts, k, i);
  });
  posts.computeBoundingSphere(); posts.castShadow = true;
  group.add(posts);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const hide = (i: number): void => {
    const near = signs.map((_, j) => j).filter((j) => Math.hypot(signs[j].x - signs[i].x, signs[j].z - signs[i].z) < 0.2);   // the plate goes down with its warning
    for (const j of near) for (const { mesh, k } of where.get(j) ?? []) { mesh.setMatrixAt(k, zero); mesh.instanceMatrix.needsUpdate = true; }
  };
  return { group, hide };
}
