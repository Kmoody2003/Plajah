// particleKit.ts — the one particle look. The video effects' Emitter (phase3ParticleEffects) and every visualizer draw
// their dust, stars, embers and snow with the disc below, so no look lights a bare grid cell (which shows as a square).
import type * as THREE_NS from 'three';

export const DISC_GLSL = `float pdisc(vec2 d, float r){ return 1.0 - smoothstep(0.55, 1.0, length(d)/r); }
`;

/** Needs h21(vec2). g = position in cells, th = share of cells left empty (the old step() threshold), r = size in cells (max .5).
 *  speckAt takes the pixel size in cells, so it also compiles in a vertex shader's shared code; use speck / twinkle in fragments. */
export const SPECK_GLSL = DISC_GLSL + `float speckAt(vec2 g, float th, float r, float px){
  vec2 id = floor(g); float h = h21(id); if (h < th) return 0.0;
  r *= 0.55 + 0.45*h21(id + 5.7); float R = clamp(max(r, px*1.6), 0.02, 0.5);
  vec2 d = fract(g) - 0.5 - (vec2(h21(id + 3.1), h21(id + 9.4)) - 0.5)*(1.0 - 2.0*R);
  float q = max(1.0 - length(d)/R, 0.0);
  return (pdisc(d, R*0.62) + 0.45*q*q)*min(1.0, r*r/(R*R)*1.6)*smoothstep(0.7, 0.3, px);
}
`;
export const SPECK_FRAG_GLSL = SPECK_GLSL + `float speck(vec2 g, float th, float r){ vec2 w = fwidth(g); return speckAt(g, th, r, max(w.x, w.y)); }
// Specks that come and go one by one, instead of the whole field jumping to new places several times a second.
float twinkle(vec2 g, float th, float r, float t){ float a = h21(floor(g) + 17.3); return speck(g, th, r)*pow(0.5 + 0.5*sin(t*(0.7 + a) + a*47.0), 3.0); }
`;

/** A soft round dot for three.js PointsMaterial, which draws plain squares without one. */
export function softDot(T: typeof THREE_NS): THREE_NS.DataTexture {
  const n = 32, d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) { const x = ((i % n) + .5) / n * 2 - 1, y = (Math.floor(i / n) + .5) / n * 2 - 1, q = Math.max(0, 1 - Math.hypot(x, y)); d.fill(255, i * 4, i * 4 + 3); d[i * 4 + 3] = Math.round(255 * Math.min(1, q * q * 1.6)); }
  const t = new T.DataTexture(d, n, n); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return t;
}
