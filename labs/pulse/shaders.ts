// Pulse 8.3 — 6 Procedural Flash-Safe WebGL Scenes (spec §6.2 & §6.3).
//
// Zero textures, zero models, Intel iGPU friendly. Every scene ends in `pulseSafe()` which:
//   • enforces luminance ceiling (no pure-white full-frame strobe)
//   • clamps saturated-red chroma (WCAG / ITU-R BT.1702 red-flash safety)
//   • applies governed kick luminance (strictly < 8% delta, half-time above 128 BPM)
//   • blends a device-unique prismatic halo during Listener-Unique Sections ("Only on this screen")

import { LIVE_LIGHT } from './liveLight';
import type { PulseSceneId } from '../../services/pulse/styles';

export const SCENE_INDEX: Record<PulseSceneId, number> = {
  tunnel: 0,
  grid: 1,
  bloom: 2,
  shards: 3,
  waveform: 4,
  stage: 5,
  mandala: 6,
  plasma: 7,
};

export const SCENE_LABELS: Record<PulseSceneId, string> = {
  tunnel: 'Neon Tunnel',
  grid: 'Horizon Grid',
  bloom: 'Aurora Bloom',
  shards: 'Glass Shards',
  waveform: 'Score Ribbons',
  stage: 'Stage Beams',
  mandala: 'Sacred Mandala',
  plasma: 'Liquid Plasma',
};

export const VERT_SRC = `
attribute vec2 p;
void main() {
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

export const FRAG_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 res;
uniform float time;
uniform float beat;
uniform float energy;
uniform float kickM;     // motion/scale impulse (0..1)
uniform float kickL;     // governed luminance impulse (< 0.08)
uniform float drop;      // eased drop intensity (0..1)
uniform float riser;     // build riser sweep (0..1)
uniform float uniqueAmt; // Listener-Unique section blend (0..1)
uniform float variant;   // per-device geometry seed (0..1)
uniform float sceneA;
uniform float sceneB;
uniform float sceneMix;
uniform vec3 colA;
uniform vec3 colB;
uniform vec3 colDeep;
uniform vec3 colU;
// Music layers (musicFeatures.ts). The lab leaves them at 0.
uniform float bassE;
uniform float leadE;
uniform float leadY;
uniform float snareAge;
uniform float snareVel;
uniform float hatsE;
uniform float build;
uniform float impactAge;
uniform float calm;
uniform float density;
uniform float hq;       // music layers on (1) / off (0, the lab)
uniform vec3 colC;
uniform float psy;      // psychedelic warp + sacred-geometry overlay on every scene (0 = off, the lab)

const float PI = 3.14159265;
const float TAU = 6.2831853;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
}

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

// 0: Neon depth tunnel (motion on beat, spokes bloom on drops)
vec3 sceneTunnel(vec2 uv) {
  float r = length(uv);
  float a = atan(uv.y, uv.x) + variant * 1.5;
  float z = 0.34 / max(r, 0.028) + beat * 0.45 + kickM * 0.09 + riser * 0.6;
  float rings = smoothstep(0.90, 1.0, abs(fract(z) * 2.0 - 1.0));
  float spokeCount = floor(6.0 + variant * 6.0) + 4.0 * drop;
  float spokes = smoothstep(0.95, 1.0, abs(fract(a / TAU * spokeCount + time * 0.025) * 2.0 - 1.0));
  float fog = smoothstep(0.02, 0.65, r);
  vec3 tint = mix(colB, colA, 0.5 + 0.5 * sin(z * 0.65 + a));
  float grid = max(rings, spokes * (0.35 + 0.55 * drop));
  vec3 c = colDeep * 0.85 + tint * grid * fog * (0.30 + 0.62 * energy);
  c += colA * 0.10 * (0.3 + energy) * exp(-r * 2.6);
  return c;
}

// 1: Retro horizon grid + kick-breathing sun disc
vec3 sceneGrid(vec2 uv) {
  float horizon = -0.05 + (variant - 0.5) * 0.08;
  vec3 sky = mix(colDeep * 0.9, colB * 0.28, smoothstep(horizon, 0.65, uv.y));
  // Sun disc above horizon (scales smoothly with kickM, zero flash)
  vec2 sunPos = vec2(0.0, horizon + 0.26);
  float sr = length(uv - sunPos);
  float sunRad = 0.17 + 0.022 * kickM + 0.025 * drop;
  float sun = smoothstep(sunRad, sunRad - 0.012, sr);
  float scan = smoothstep(0.15, 0.65, sin((uv.y - horizon) * 85.0 - time * 1.2) * 0.5 + 0.5);
  vec3 sunCol = mix(colA, colB, clamp((uv.y - horizon) * 2.2, 0.0, 1.0));
  vec3 col = sky + sunCol * sun * mix(1.0, scan, smoothstep(0.28, 0.02, uv.y - horizon)) * (0.55 + 0.35 * energy);
  // Perspective ground grid below horizon
  if (uv.y < horizon) {
    float dy = max(0.015, horizon - uv.y);
    vec2 g = vec2(uv.x / dy, 0.55 / dy + beat * 0.45);
    float lx = smoothstep(0.92, 1.0, abs(fract(g.x * 0.55) * 2.0 - 1.0));
    float lz = smoothstep(0.90, 1.0, abs(fract(g.y * 0.5) * 2.0 - 1.0));
    float fade = smoothstep(0.0, 0.42, dy);
    vec3 gridCol = mix(colB, colA, 0.4 + 0.5 * drop);
    col = colDeep * 0.7 + gridCol * max(lx, lz) * fade * (0.35 + 0.55 * energy);
  }
  // Horizon glow line
  col += mix(colA, colB, 0.5) * exp(-abs(uv.y - horizon) * 26.0) * (0.38 + 0.32 * energy);
  return col;
}

// 2: Liquid aurora / fluid interference bloom
vec3 sceneBloom(vec2 uv) {
  vec2 p = uv * (1.8 + 0.35 * drop);
  p = rot(time * 0.06 + variant * 3.14) * p;
  float v1 = sin(p.x * 2.3 + time * 0.5 + beat * 0.35);
  float v2 = cos(p.y * 2.7 - time * 0.4 + kickM * 0.35);
  float v3 = sin((p.x + p.y) * 1.9 + beat * 0.25);
  float field = (v1 + v2 + v3) * 0.333;
  float rings = smoothstep(0.05, 0.95, 0.5 + 0.5 * sin(length(uv) * 7.5 - beat * 0.6 + field * 2.2));
  vec3 c = mix(colDeep, colB, smoothstep(-0.6, 0.7, field) * 0.75);
  c = mix(c, colA, rings * (0.30 + 0.45 * energy + 0.20 * drop));
  // Soft radial bloom core
  float core = exp(-length(uv) * (2.6 - 0.5 * kickM));
  c += mix(colA, colB, 0.5) * core * (0.28 + 0.28 * energy);
  return c;
}

// 3: Refracting glass prism shards
vec3 sceneShards(vec2 uv) {
  float a = atan(uv.y, uv.x);
  float r = length(uv);
  float folds = 5.0 + floor(variant * 4.0);
  float sector = TAU / folds;
  float ma = mod(a + time * 0.08 + beat * 0.06, sector) - sector * 0.5;
  vec2 p = vec2(cos(ma), abs(sin(ma))) * r;
  p -= vec2(0.28 + 0.06 * kickM, 0.0);
  p = rot(beat * 0.14 + riser * 0.8) * p;
  float facet = smoothstep(0.03, 0.004, abs(abs(p.x) + abs(p.y) - (0.22 + 0.08 * drop)));
  float inner = smoothstep(0.025, 0.003, abs(length(p) - (0.14 + 0.05 * kickM)));
  vec3 tint = mix(colB, colA, 0.5 + 0.5 * sin(r * 6.0 - beat * 0.5));
  vec3 c = colDeep * 0.9 + tint * (facet * 0.65 + inner * 0.55) * (0.35 + 0.55 * energy);
  c += colB * 0.14 * exp(-r * 2.4) * (0.4 + 0.6 * energy);
  return c;
}

// 4: Multi-ribbon score waveform visualizer (5 instrument ribbons)
vec3 sceneWaveform(vec2 uv) {
  vec3 c = colDeep * 0.95;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float yOff = (fi - 2.0) * 0.16;
    float freq = 2.6 + fi * 1.15;
    float speed = (0.45 + fi * 0.14) * (i == 0 ? 1.0 : -1.0);
    float amp = (0.045 + 0.035 * energy + 0.025 * kickM) * (1.0 - abs(fi - 2.0) * 0.15);
    float wave = yOff + sin(uv.x * freq + beat * speed + variant * 6.0 + fi) * amp
                      + cos(uv.x * (freq * 1.7) - time * 0.9) * (amp * 0.35);
    float d = abs(uv.y - wave);
    float ribbon = exp(-d * (28.0 - 8.0 * drop));
    vec3 rc = mix(colB, colA, fi / 4.0);
    if (i == 4) rc = mix(rc, colU, 0.5 + 0.5 * uniqueAmt);
    c += rc * ribbon * (0.26 + 0.34 * energy);
  }
  return c;
}

// 5: Sweeping concert stage haze beams (zero strobes — smooth volumetric sweeps)
vec3 sceneStage(vec2 uv) {
  vec3 c = colDeep * 0.9;
  // Soft venue floor reflection
  float floorFade = smoothstep(-0.15, -0.55, uv.y);
  c += colA * 0.12 * floorFade * energy;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float originX = (fi - 2.0) * 0.38;
    vec2 o = vec2(originX, 0.58);
    vec2 d = uv - o;
    float sweep = sin(beat * 0.25 + fi * 1.2 + variant * 4.0) * (0.42 + 0.18 * drop);
    vec2 dir = normalize(vec2(sin(sweep), -cos(sweep)));
    float proj = max(0.0, dot(d, dir));
    float perp = length(d - dir * proj);
    float width = 0.022 + proj * (0.14 + 0.04 * kickM);
    float beam = exp(-pow(perp / width, 2.0)) * exp(-proj * 1.15);
    vec3 bc = (i == 2) ? colA : mix(colB, colA, mod(fi, 2.0));
    c += bc * beam * (0.22 + 0.24 * energy);
  }
  // Gentle circular riser halo in center truss
  float halo = exp(-abs(length(uv - vec2(0.0, 0.08)) - (0.24 + 0.04 * kickM)) * 18.0);
  c += mix(colA, colB, 0.5) * halo * (0.20 + 0.30 * (drop + riser * 0.5));
  return c;
}

// ── Sacred geometry ─────────────────────────────────────────────────────────────────────────────
// Thin glowing lines from distance fields. Contrast stays soft and motion slow on purpose: a
// high-contrast moving stripe field is a photosensitivity trigger, a slow glowing lattice is not.

float lineGlow(float d, float w) { return exp(-abs(d) / w); }

// Equilateral triangle SDF (iq), pointing up, circumradius r.
float sdTri(vec2 p, float r) {
  const float k = 1.7320508;
  p.x = abs(p.x) - r * 0.8660254;
  p.y = p.y + r * 0.5;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
  p.x -= clamp(p.x, -r * 1.7320508, 0.0);
  return -length(p) * sign(p.y);
}

// Flower of Life (centre + 6 + outer 6 circles) and the hexagram that Metatron's cube draws over it.
// Returns line light; "nodes" gets the glow of the 13 circle centres.
float flowerOfLife(vec2 q, float R, float w, out float nodes) {
  float l = lineGlow(length(q) - R, w);
  nodes = exp(-length(q) / (w * 4.0));
  for (int i = 0; i < 6; i++) {
    float an = float(i) * 1.0471976;
    vec2 c1 = R * vec2(cos(an), sin(an));
    vec2 c2 = R * 1.7320508 * vec2(cos(an + 0.5235988), sin(an + 0.5235988));
    l += lineGlow(length(q - c1) - R, w);
    l += 0.55 * lineGlow(length(q - c2) - R, w);
    nodes += exp(-length(q - c1) / (w * 4.0)) + 0.6 * exp(-length(q - c2) / (w * 4.0));
  }
  // Hexagram (two triangles) and a Sri-Yantra-style nest of alternating triangles inside.
  l += 0.9 * lineGlow(sdTri(q, R * 2.0), w) + 0.9 * lineGlow(sdTri(-q, R * 2.0), w);
  l += 0.6 * lineGlow(sdTri(q, R * 1.0), w) + 0.6 * lineGlow(sdTri(-q * 1.25, R), w);
  l += 0.45 * lineGlow(sdTri(q * 1.6, R), w) + 0.45 * lineGlow(sdTri(-q * 2.1, R), w);
  // The bounding circles
  l += 0.7 * lineGlow(length(q) - R * 2.0, w) + 0.4 * lineGlow(length(q) - R * 2.35, w * 1.3);
  return l;
}

// 6: Sacred mandala — an endless slow zoom through self-similar Flower-of-Life octaves, folded
// through a kaleidoscope that turns with the bar, breathing with the bass, nodes lit by the lead.
vec3 sceneMandala(vec2 uv) {
  float r = max(length(uv), 1e-4);
  float a = atan(uv.y, uv.x);
  float k = 6.0 + 2.0 * floor(variant * 3.0);           // 6-, 8- or 10-fold
  float sector = TAU / k;
  float turn = time * 0.025 + beat * 0.015 + 0.2 * build;
  float fa = abs(mod(a + turn, sector) - sector * 0.5);   // mirror fold
  vec2 dir = vec2(cos(fa), sin(fa));
  float zoom = time * 0.035 + beat * 0.012 + 0.12 * riser;
  float oct = log2(r) * 0.5 - zoom;                       // one octave = radius x4
  vec3 c = colDeep * 0.9;
  // nebula glow behind
  c += mix(colB, colC, 0.5) * 0.10 * exp(-r * 1.6) * (0.6 + 0.6 * energy);
  float R = 0.19 * (1.0 + 0.045 * bassE + 0.03 * kickM);
  for (int layer = 0; layer < 2; layer++) {
    float s = fract(oct + float(layer) * 0.5);
    float fade = sin(s * PI);                               // each octave fades in and out: no pops
    vec2 q = dir * exp2((s - 0.5) * 2.0) * 0.62;            // self-similar radius
    // the inner layer counter-rotates for the hypnotic double motion
    q = rot((float(layer) * 2.0 - 1.0) * time * 0.04) * q;
    float nodes;
    float l = flowerOfLife(q, R, 0.0065 + 0.004 * s, nodes);
    vec3 lc = mix(colA, colC, 0.5 + 0.5 * sin(s * TAU + time * 0.1));
    c += lc * l * fade * (0.10 + 0.14 * energy + 0.10 * drop);
    c += mix(colU, colA, 0.5) * nodes * fade * (0.06 + 0.45 * leadE);
  }
  // Breathing rings in the log-polar space (soft, slow — a hypnotic pull toward the centre)
  float rings = 0.5 + 0.5 * sin(log2(r) * 9.0 - time * 0.6 - beat * 0.25);
  c += colB * 0.05 * rings * smoothstep(0.02, 0.4, r) * (0.5 + energy);
  c += colA * 0.22 * exp(-r * 9.0) * (0.5 + 0.5 * kickM);
  return c;
}

// ── Organic motion ───────────────────────────────────────────────────────────────────────────────
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = m * p; a *= 0.5; }
  return v;
}

// 7: Liquid plasma — domain-warped fluid (noise flowing through noise). The bass pushes the warp,
// the lead stirs a vortex where it sings, the kick sends a slow ripple, chords tint the flow.
vec3 scenePlasma(vec2 uv) {
  float t = time * (0.07 + 0.08 * energy) + beat * 0.02;
  // The lead's vortex: space twists around a point that rides the melody.
  vec2 lp = vec2(0.5 * sin(time * 0.17 + variant * 4.0), mix(-0.3, 0.35, leadY));
  vec2 dl = uv - lp;
  float swirl = leadE * 1.4 * exp(-dot(dl, dl) * 5.0);
  vec2 p = lp + rot(swirl) * dl;
  p *= 1.6 + 0.3 * drop;
  // Ripple from the kick, travelling outward (motion only).
  p += normalize(uv + 1e-4) * 0.04 * kickM * sin(length(uv) * 14.0 - time * 3.0);
  vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3) - t * 0.8));
  float warp = 2.2 + 1.6 * bassE + 0.8 * build;
  vec2 r2 = vec2(fbm(p + warp * q + vec2(1.7, 9.2) + t * 0.6), fbm(p + warp * q + vec2(8.3, 2.8) - t * 0.5));
  float f = fbm(p + warp * r2);
  vec3 c = mix(colDeep * 0.6, colB * 0.75, clamp(f * f * 1.5, 0.0, 1.0));
  c = mix(c, mix(colA, colC, 0.5), clamp(length(q) * 0.9 - 0.25, 0.0, 1.0) * (0.55 + 0.35 * energy));
  c = mix(c, colU * 0.9, clamp(r2.x * r2.x * 0.9 - 0.15, 0.0, 1.0) * (0.25 + 0.4 * leadE));
  // Glossy ridges where the fluid folds (they catch the glow pass).
  float ridge = smoothstep(0.02, 0.0, abs(f - 0.52)) * (0.25 + 0.5 * energy);
  c += mix(colA, vec3(1.0), 0.3) * ridge * 0.35;
  return c * (0.75 + 0.35 * f);
}

// The overlay every scene carries when psy is on: a faint turning Flower of Life.
vec3 geometryOverlay(vec2 uv) {
  float a = atan(uv.y, uv.x);
  float sector = TAU / 6.0;
  float fa = abs(mod(a + time * 0.02, sector) - sector * 0.5);
  vec2 q = vec2(cos(fa), sin(fa)) * length(uv);
  float nodes;
  float l = flowerOfLife(q, 0.21 * (1.0 + 0.04 * bassE), 0.006, nodes);
  return mix(colC, colA, 0.4) * (l * 0.07 + nodes * 0.05 * leadE);
}

${LIVE_LIGHT}
vec3 evalScene(float idx, vec2 uv) {
  if (idx < 0.5) return sceneTunnel(uv);
  if (idx < 1.5) return sceneGrid(uv);
  if (idx < 2.5) return sceneBloom(uv);
  if (idx < 3.5) return sceneShards(uv);
  if (idx < 4.5) return sceneWaveform(uv);
  if (idx < 5.5) return sceneStage(uv);
  if (idx < 6.5) return sceneMandala(uv);
  return scenePlasma(uv);
}

// Spec §6.2 hard safety clamp: luminance ceiling, red-chroma cap, vignette
vec3 pulseSafe(vec3 col, vec2 uv) {
  // Subtle starfield dust
  float st = step(0.9965, hash(floor(uv * 160.0 + vec2(0.0, time * 1.2))));
  col += vec3(st) * 0.16 * energy;

  // Listener-Unique Section signature prism ring & golden-cyan bloom
  if (uniqueAmt > 0.01) {
    float r = length(uv);
    float a = atan(uv.y, uv.x);
    float ring = exp(-abs(r - (0.31 + 0.025 * sin(a * 3.0 + time * 0.9))) * 22.0);
    col = mix(col, col * 0.72 + colU * (0.28 + 0.32 * ring), uniqueAmt * 0.75);
  }

  // Governed kick luminance boost (strictly < 8%, half-time above 128 BPM)
  col *= (1.0 + clamp(kickL, 0.0, 0.065));

  // Soft vignette
  col *= (1.0 - smoothstep(0.24, 1.38, length(uv)));

  // Red-hazard clamp: never allow saturated red (R / (R+G+B) >= 0.78)
  float sum = col.r + col.g + col.b + 0.001;
  float redRatio = col.r / sum;
  if (redRatio > 0.74) {
    float excess = (redRatio - 0.74) * sum;
    col.r -= excess * 0.7;
    col.g += excess * 0.35;
    col.b += excess * 0.35;
  }

  // Soft shoulder ceiling (never full-frame pure white)
  col = col / (vec3(1.0) + col * 0.38);
  return clamp(col, vec3(0.025), vec3(0.86));
}

// ── Music layers: the light follows the whole score, not only the kick ─────────────────────────
// Fed by services/pulse/musicFeatures.ts (smoothed in PulsePlayer). All zero = the scenes as before
// (the lab doesn't set them). Light from these layers is local and moving (rings, orbs, rays), so
// the frame's overall luminance stays inside the governor's budget; pulseSafe() still caps it.

// Light shafts from a source above the stage; they converge and spin up through a build and burst
// open when the drop lands.
vec3 lightShafts(vec2 uv, float strength) {
  vec2 src = vec2(0.0, 0.95 - 0.55 * build);
  vec2 d = uv - src;
  float ang = atan(d.x, -d.y);
  float spin = time * (0.05 + 0.5 * build) + variant * 6.28;
  float n = 9.0 + floor(variant * 6.0);
  float shafts = pow(0.5 + 0.5 * sin(ang * n + spin + 1.7 * sin(ang * 3.0 - time * 0.13)), 5.0);
  shafts *= 0.6 + 0.4 * sin(ang * (n * 0.5) - spin * 0.7);
  float fall = exp(-length(d) * (1.35 - 0.6 * build));
  return mix(colC, colA, 0.35) * shafts * fall * strength;
}

vec3 musicLayers(vec3 col, vec2 uv) {
  if (hq < 0.01) return col; // the lab (and any host that doesn't feed the music) draws the scenes as before
  float r = length(uv);
  float hot = 1.0 - 0.7 * calm;

  // Harmony: the whole frame leans toward the chord's colour (fades over a bar after the change).
  col = mix(col, col * (0.75 + 0.5 * colC), 0.35 * hq);

  // Bass line: warm light rising off the floor, swelling with each bass note.
  float floorL = exp(-max(0.0, uv.y + 0.62) * 3.2) * (0.5 + 0.5 * sin(uv.x * 2.2 + time * 0.3));
  col += mix(colC, colB, 0.4) * floorL * 0.16 * bassE * hot;

  // Shafts: always a little, more with energy, most through builds and at impact.
  float impact = impactAge < 32.0 ? exp(-impactAge * 0.22) : 0.0;
  col += lightShafts(uv, hq * (0.05 + 0.09 * energy + 0.26 * build + 0.32 * impact) * hot);

  // Lead: a glowing light that rides the melody — height = pitch, it drifts across the stage.
  vec2 lp = vec2(0.62 * sin(time * 0.23 + variant * 5.0), mix(-0.32, 0.40, leadY));
  float ld = length(uv - lp);
  vec3 leadCol = mix(colA, colU, 0.35 + 0.35 * uniqueAmt);
  col += leadCol * (exp(-ld * 13.0) * 0.70 + exp(-ld * 3.2) * 0.16) * leadE;
  // ...and its echo trail
  vec2 lp2 = vec2(0.62 * sin((time - 0.35) * 0.23 + variant * 5.0), mix(-0.32, 0.40, leadY));
  col += leadCol * exp(-length(uv - lp2) * 20.0) * 0.28 * leadE;

  // Snare / clap: a thin ring of light that travels outwards from the centre (motion, not a flash).
  float sr = 0.12 + snareAge * 0.9;
  float sring = exp(-abs(r - sr) * 55.0) * exp(-snareAge * 2.6) * snareVel;
  col += mix(colB, colA, 0.6) * sring * 0.30 * hot;

  // Drop impact: a wide shock ring and the frame opening up over the first two bars.
  float ir = 0.08 + impactAge * 0.32;
  col += mix(colA, colC, 0.5) * exp(-abs(r - ir) * 14.0) * impact * 0.32;

  // Hats: fine sparkle dust, as dense as the hats are.
  vec2 g = floor(uv * 95.0);
  float tw = hash(g + floor(time * 9.0));
  float spark = step(1.0 - 0.012 * hatsE * hot, tw) * smoothstep(0.1, 0.9, hash(g * 1.7));
  col += mix(colA, vec3(1.0), 0.4) * spark * 0.22;

  // Breakdown: slow haze drifting through the room.
  float haze = 0.5 + 0.5 * sin(uv.x * 1.3 + time * 0.07) * sin(uv.y * 2.1 - time * 0.05);
  col = mix(col, col + colB * 0.05 * haze, calm);

  // Busy passages lift the light a touch; sparse ones let it breathe.
  col *= 0.94 + 0.10 * density;
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y;
  if (sceneA > 7.5) {
    gl_FragColor = vec4(pulseSafe(lightSilk(uv,sceneA),uv),1.0);
    return;
  }
  // The bass line breathes the camera; a build pulls it in and turns it.
  vec2 suv = uv * (1.0 - 0.03 * bassE * (1.0 - calm) - 0.06 * build);
  suv = rot(0.05 * build * sin(time * 0.4)) * suv;
  // Psychedelic liquid warp: space ripples slowly, more in breakdowns and the listener's own section.
  suv += psy * 0.035 * vec2(sin(suv.y * 5.0 + time * 0.45 + sin(suv.x * 3.0 - time * 0.2)),
                            cos(suv.x * 4.0 - time * 0.38 + sin(suv.y * 2.5 + time * 0.17)));
  vec3 a = evalScene(sceneA, suv);
  vec3 b = evalScene(sceneB, suv);
  vec3 col = mix(a, b, clamp(sceneMix, 0.0, 1.0));
  col += geometryOverlay(uv) * psy;
  col = musicLayers(col, uv);
  gl_FragColor = vec4(pulseSafe(col, uv), 1.0);
}
`;
