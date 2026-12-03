// Pulse 8.3 — 6 Procedural Flash-Safe WebGL Scenes (spec §6.2 & §6.3).
//
// Zero textures, zero models, Intel iGPU friendly. Every scene ends in `pulseSafe()` which:
//   • enforces luminance ceiling (no pure-white full-frame strobe)
//   • clamps saturated-red chroma (WCAG / ITU-R BT.1702 red-flash safety)
//   • applies governed kick luminance (strictly < 8% delta, half-time above 128 BPM)
//   • blends a device-unique prismatic halo during Listener-Unique Sections ("Only on this screen")

import type { PulseSceneId } from '../../services/pulse/styles';

export const SCENE_INDEX: Record<PulseSceneId, number> = {
  tunnel: 0,
  grid: 1,
  bloom: 2,
  shards: 3,
  waveform: 4,
  stage: 5,
};

export const SCENE_LABELS: Record<PulseSceneId, string> = {
  tunnel: 'Neon Tunnel',
  grid: 'Horizon Grid',
  bloom: 'Aurora Bloom',
  shards: 'Glass Shards',
  waveform: 'Score Ribbons',
  stage: 'Stage Beams',
};

export const VERT_SRC = `
attribute vec2 p;
void main() {
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

export const FRAG_SRC = `
precision mediump float;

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

vec3 evalScene(float idx, vec2 uv) {
  if (idx < 0.5) return sceneTunnel(uv);
  if (idx < 1.5) return sceneGrid(uv);
  if (idx < 2.5) return sceneBloom(uv);
  if (idx < 3.5) return sceneShards(uv);
  if (idx < 4.5) return sceneWaveform(uv);
  return sceneStage(uv);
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
  col *= smoothstep(1.38, 0.24, length(uv));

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

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y;
  vec3 a = evalScene(sceneA, uv);
  vec3 b = evalScene(sceneB, uv);
  vec3 col = mix(a, b, clamp(sceneMix, 0.0, 1.0));
  gl_FragColor = vec4(pulseSafe(col, uv), 1.0);
}
`;
