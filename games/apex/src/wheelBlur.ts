// Wheel spin blur. A wheel at speed turns 60-70 rad/s: at 60 fps the spokes jump a full spoke pitch per frame and strobe (standing
// still or turning backwards), which read as fake in a replay's long lens. A camera sees a smeared disc instead: a soft rim-coloured
// blur over the spokes and a dark tyre band, fading in with wheel speed. One flat disc per wheel, on the steer group (it steers but
// does not spin), a shared texture, one material per car so each car fades on its own speed.
import * as THREE from 'three';

let blurTex: THREE.Texture | null = null;
function blurTexture(): THREE.Texture {
  if (blurTex) return blurTex;
  const N = 128;
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) { blurTex = new THREE.Texture(); return blurTex; }
  c.width = c.height = N;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  // the spokes' zone stays mostly see-through (the real spokes show through as a soft grey smear), the lip and tyre carry the disc
  g.addColorStop(0.00, 'rgba(46,47,50,0.70)');
  g.addColorStop(0.14, 'rgba(70,72,76,0.30)');
  g.addColorStop(0.50, 'rgba(92,94,99,0.22)');
  g.addColorStop(0.66, 'rgba(118,120,126,0.42)');
  g.addColorStop(0.71, 'rgba(26,27,29,0.80)');
  g.addColorStop(0.95, 'rgba(18,18,20,0.80)');
  g.addColorStop(1.00, 'rgba(18,18,20,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, N, N);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  blurTex = t;
  return t;
}

/** blur opacity for a wheel turning `omega` rad/s: none below ~3.5 turns/s (spokes still readable), full by ~10 turns/s */
export function spinBlurAmount(omega: number): number {
  const w = Math.abs(omega);
  const t = Math.max(0, Math.min(1, (w - 22) / 40));
  return t * t * (3 - 2 * t) * 0.8;
}

export interface SpinBlur {
  /** set from the wheel angular speed (rad/s) */
  update(omega: number): void;
}

/**
 * Adds a blur disc to each wheel. `wheels` gives the group that steers but does not spin, which side it is on,
 * and the disc radius / outer face offset in that group's frame.
 */
export function addSpinBlur(wheels: { steer: THREE.Object3D; left: boolean; radius: number; faceX: number }[]): SpinBlur {
  // lit like the wheel (an unlit disc glowed grey in shade): a satin alloy-and-rubber smear
  const mat = new THREE.MeshStandardMaterial({ map: blurTexture(), transparent: true, opacity: 0, depthWrite: false, roughness: 0.55, metalness: 0.35 });
  mat.name = 'wheel-spin-blur';
  const discs: THREE.Mesh[] = [];
  for (const w of wheels) {
    const geo = new THREE.CircleGeometry(w.radius, 28);
    geo.rotateY(w.left ? Math.PI / 2 : -Math.PI / 2);                 // faces outward: +x on the left wheel, -x on the right
    const m = new THREE.Mesh(geo, mat);
    m.position.x = w.left ? w.faceX : -w.faceX;
    m.castShadow = false; m.receiveShadow = false;
    m.renderOrder = 2;
    m.visible = false;
    m.name = 'spin-blur';
    w.steer.add(m);
    discs.push(m);
  }
  return {
    update(omega: number): void {
      const a = spinBlurAmount(omega);
      mat.opacity = a;
      const on = a > 0.01;
      for (const d of discs) d.visible = on;
    },
  };
}
