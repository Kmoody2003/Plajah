// Wheel surface detail drawn in code once and shared by every car (car.ts wheel()): no image files, no logos.
//  - rotor: the disc face seen through the spokes: a machined friction ring with fine concentric turning marks (its roughness varies ring by ring,
//    which is what reads as brushed metal under a moving light), the darker hat, cross-drilled holes in staggered rows and curved slots. The
//    disc's heat mask (rotorHeat, its emissiveMap) is a separate small map: a hot band in the middle of the friction ring, uneven round the
//    circumference (hot spots and streaks where the pads bed in), dark at the ring's edges, the hat, the drilled holes and the slots.
//  - tyre: tread with four circumferential grooves and fine sipes, a satin moulded sidewall with a rim-protector ring and faint radial ribs.
//    The map is also the bump map (high tier) so the grooves have depth.
// Five small canvases (512x512 rotor colour + roughness, 256x256 rotor heat mask, 1024x64 tyre colour + roughness: about 3.4 MB of GPU memory with mipmaps for all of
// them together), built on the first wheel, with mipmaps and anisotropic filtering so the fine marks do not shimmer in motion.
import * as THREE from 'three';

export interface WheelMaps { rotor: THREE.Texture; rotorRough: THREE.Texture; rotorHeat: THREE.Texture; tyre: THREE.Texture; tyreRough: THREE.Texture }
let cached: WheelMaps | null | undefined;

function tex(c: HTMLCanvasElement, srgb: boolean, wrapU = false): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  if (wrapU) t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** deterministic 0..1 noise */
function hash(n: number): number { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }

function drawRotor(rough: boolean): HTMLCanvasElement {
  const N = 512, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d')!;
  const C = N / 2;
  // the cylinder cap maps the whole disc radius (DR) to the square's inscribed circle: r 1.0 = the rotor's edge
  x.fillStyle = rough ? '#8a8a8a' : '#6d6f73'; x.fillRect(0, 0, N, N);
  const R = (f: number): number => f * C;
  // friction ring 0.56..0.99 R: concentric turning marks, each a slightly different shade (colour) / roughness
  for (let r = R(0.99); r > R(0.56); r -= 0.75) {
    const h = hash(r * 3.1);
    const v = rough ? 70 + h * 60 : 150 + h * 38;                               // colour: bright machined steel; roughness: 0.27..0.51
    x.strokeStyle = `rgb(${v},${v},${v + (rough ? 0 : 4)})`;
    x.lineWidth = 1.1;
    x.beginPath(); x.arc(C, C, r, 0, Math.PI * 2); x.stroke();
  }
  // the rotor's chamfered outer edge and the inner edge of the ring
  x.strokeStyle = rough ? '#666' : '#4a4c50'; x.lineWidth = 3;
  x.beginPath(); x.arc(C, C, R(0.985), 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.arc(C, C, R(0.565), 0, Math.PI * 2); x.stroke();
  // the hat (bell): darker cast iron, rougher, with the five stud holes
  x.fillStyle = rough ? '#c8c8c8' : '#2c2d30';
  x.beginPath(); x.arc(C, C, R(0.53), 0, Math.PI * 2); x.fill();
  x.fillStyle = rough ? '#e0e0e0' : '#141416';
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; x.beginPath(); x.arc(C + Math.cos(a) * R(0.27), C + Math.sin(a) * R(0.27), R(0.035), 0, Math.PI * 2); x.fill(); }
  x.beginPath(); x.arc(C, C, R(0.14), 0, Math.PI * 2); x.fill();
  drillAndSlot(x, C, R, rough ? '#d8d8d8' : '#1a1b1d', rough ? '#9a9a9a' : '#3c3e42', rough ? '#f0f0f0' : '#060607');
  return c;
}

/** the rotor's curved slots and three staggered rows of cross-drilled holes (a chamfer ring round a bore), in the given shades */
function drillAndSlot(x: CanvasRenderingContext2D, C: number, R: (f: number) => number, slot: string, chamfer: string, bore: string): void {
  // curved slots (machined, they read as dark crescents) between the drilled rows
  x.strokeStyle = slot; x.lineWidth = R(0.026); x.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    x.beginPath(); x.arc(C + Math.cos(a) * R(0.12), C + Math.sin(a) * R(0.12), R(0.66), a + 0.38, a + 0.62); x.stroke();
  }
  for (let row = 0; row < 3; row++) {
    const rr = R(0.66 + row * 0.12), n = 18;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + row * 0.11;
      const px = C + Math.cos(a) * rr, py = C + Math.sin(a) * rr;
      x.fillStyle = chamfer; x.beginPath(); x.arc(px, py, R(0.03), 0, Math.PI * 2); x.fill();
      x.fillStyle = bore; x.beginPath(); x.arc(px, py, R(0.021), 0, Math.PI * 2); x.fill();
    }
  }
}

/**
 * the disc's heat mask (greyscale, 256x256, same mapping as the rotor map): brightest in a band at the middle of the friction ring
 * (0.79 R), falling off to the inner and outer edges; uneven round the circumference (two or three broad hot zones plus finer streaks,
 * as a real disc glows where the pads have bedded in); the hat, the holes and the slots stay black (they are not swept by the pads).
 */
function drawRotorHeat(): HTMLCanvasElement {
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d')!;
  const C = N / 2, img = x.createImageData(N, N);
  for (let py = 0; py < N; py++) {
    for (let px = 0; px < N; px++) {
      const dx = (px + 0.5 - C) / C, dy = (py + 0.5 - C) / C, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      let v = 0;
      if (r > 0.57 && r < 0.98) {
        const band = Math.exp(-(((r - 0.79) / 0.1) ** 2));
        const zones = 0.62 + 0.38 * Math.sin(a * 2 + 0.7) * Math.sin(a * 3 + 2.1);                // broad hot and cooler zones
        const streak = 0.78 + 0.22 * Math.sin(a * 23 + Math.sin(a * 5) * 2.4) * Math.sin(r * 61);  // finer streaks along the sweep
        const ring = 0.85 + 0.15 * hash(Math.round(r * 140));                                     // pad-transfer rings
        v = Math.max(0, Math.min(1, band * zones * streak * ring));
      }
      const o = (py * N + px) * 4, b = Math.round(v * 255);
      img.data[o] = img.data[o + 1] = img.data[o + 2] = b; img.data[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  drillAndSlot(x, C, (f) => f * C, '#000', '#050505', '#000');
  return c;
}

function drawTyre(rough: boolean): HTMLCanvasElement {
  // u (1024) runs round the tyre, v (64) across the lathe profile: rim edge 0 .. sidewall .. tread (v ~0.33..0.67) .. sidewall .. rim edge 1
  const W = 1024, H = 64, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  const row = (v0: number, v1: number, col: string): void => { x.fillStyle = col; x.fillRect(0, v0 * H, W, (v1 - v0) * H); };
  // base: sidewall satin (roughness ~0.7), tread rough (~0.9); colour multiplies the rubber's own near-black
  row(0, 1, rough ? '#b4b4b4' : '#d8d8d8');
  row(0.3, 0.7, rough ? '#e6e6e6' : '#ffffff');
  // rim protector ring and the bead: smoother, a touch lighter
  for (const [a, b] of [[0.07, 0.12], [0.88, 0.93]]) row(a, b, rough ? '#9a9a9a' : '#f2f2f2');
  // faint moulded radial ribs on the sidewalls (every 2 degrees), no lettering
  x.fillStyle = rough ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.10)';
  for (let i = 0; i < 180; i++) { const u = (i / 180) * W; x.fillRect(u, 0.14 * H, 1.5, 0.13 * H); x.fillRect(u, 0.73 * H, 1.5, 0.13 * H); }
  // four circumferential grooves (dark, deep)
  for (const v of [0.38, 0.46, 0.54, 0.62]) row(v - 0.012, v + 0.012, rough ? '#ffffff' : '#3a3a3a');
  // fine sipes across the shoulder blocks
  x.fillStyle = rough ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.35)';
  for (let i = 0; i < 96; i++) { const u = (i / 96) * W; x.fillRect(u, 0.32 * H, 2, 0.05 * H); x.fillRect(u + 5, 0.63 * H, 2, 0.05 * H); }
  return c;
}

/** the shared wheel maps, or null outside a browser (unit tests) */
export function wheelMaps(): WheelMaps | null {
  if (cached !== undefined) return cached;
  if (typeof document === 'undefined') return (cached = null);
  try {
    cached = { rotor: tex(drawRotor(false), true), rotorRough: tex(drawRotor(true), false), rotorHeat: tex(drawRotorHeat(), false), tyre: tex(drawTyre(false), true, true), tyreRough: tex(drawTyre(true), false, true) };
  } catch { cached = null; }
  return cached;
}
