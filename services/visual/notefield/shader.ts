// NoteField shader (GLSL ES 1.0 / WebGL1, so it runs on TVs). One full-screen pass.
//
// The picture is drawn from the score frame (score.ts packFrame):
//   • every sounding note is a light placed by harmony: its angle is its place on the circle of
//     fifths (the key's tonic at the top), its distance is its octave, its brightness its velocity;
//   • the chord sounding now is drawn as a polygon through its notes' places, so a progression is a
//     shape that turns and morphs;
//   • bass = deep soft bodies near the centre, chords = rings, pads = wide halos, lead = bright
//     points with trails, voices (the song's own unique moments) = the accent colour;
//   • kick = a ring travelling out from the centre, snare = a shear, hats = sparks;
//   • the section shapes the whole: intro sparse, build converging, drop full, breakdown one form.
// `form` picks the layout: 0 orbit (circle of fifths), 1 horizon (pitch as height), 2 bloom (petals).

export const NOTEFIELD_VERT = `
attribute vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }
`;

export const NOTEFIELD_FRAG = `
precision mediump float;
#define MAXE 48
uniform vec2 res;
uniform float time, beat;
uniform vec4 ev[MAXE];
uniform float evCount;
uniform float chord[12];
uniform float chordCount;
uniform float kick, snare, hat, crash;
uniform float section, energy, progress;
uniform vec3 colA, colB, colDeep, colU;
uniform float form, density, follow, hue, motion, lumaCap, unique, fade;

const float TAU = 6.2831853;

float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 q) {
  vec2 i = floor(q), f = fract(q);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 q) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(q); q *= 2.03; a *= 0.5; } return s; }
float seg(vec2 q, vec2 a, vec2 b) { vec2 pa = q - a, ba = b - a; float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0); return length(pa - ba * h); }
vec3 hueRot(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}

// Bloom folds the plane into petals: as many as the chord has notes, plus three.
vec2 fold(vec2 q, float k) {
  float a = atan(q.y, q.x);
  float sector = TAU / k;
  a = abs(mod(a, sector) - sector * 0.5);
  return length(q) * vec2(cos(a), sin(a));
}

vec2 place(float ang01, float oct, float glow, float layer, float rot) {
  float a = ang01 * TAU - 1.5707963 + rot;
  if (form < 0.5) {
    float r = 0.1 + oct * 0.36 + (layer < 0.5 ? -0.04 : 0.0);
    return vec2(cos(a), -sin(a)) * r;
  } else if (form < 1.5) {
    return vec2((ang01 - 0.5) * 1.5 + sin(rot + oct * 3.0) * 0.03, -0.38 + oct * 0.76);
  }
  float r = 0.06 + oct * 0.3 + glow * 0.08 + 0.05 * sin(a * 3.0 + beat * 0.25);
  return vec2(cos(a), -sin(a)) * r;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y;
  // Snare: a short shear across the picture.
  uv.x += snare * lumaCap * 0.018 * sin(uv.y * 38.0 + beat * 3.0);
  float rot = beat * 0.015 * motion;
  bool drop = section > 2.5 && section < 3.5;
  bool calm = section > 3.5 && section < 4.5;
  float sparse = section < 0.5 ? 0.55 : (section > 5.5 ? 0.6 : 1.0);
  bool petals = form > 1.5;
  float k = 3.0 + max(chordCount, 2.0);
  vec2 fuv = petals ? fold(uv, k) : uv;

  // The field: deep colour moving slowly, a little brighter with energy.
  float flow = fbm(uv * 2.2 + vec2(time * 0.03, -time * 0.02) + rot * 0.3);
  vec3 col = colDeep * (0.18 + 0.32 * flow) * (0.7 + 0.5 * energy);

  // Chord polygon through the sounding chord's places on the fifths circle.
  float cc = chordCount;
  if (cc > 1.5) {
    float lineGlow = 0.0;
    for (int i = 0; i < 12; i++) {
      if (float(i) >= cc) break;
      float a0 = chord[i];
      float a1 = chord[0];
      for (int j = 0; j < 12; j++) { if (j == i + 1 && float(j) < cc) a1 = chord[j]; }
      vec2 p0 = place(a0, 0.55, 0.5, 1.0, rot);
      vec2 p1 = place(a1, 0.55, 0.5, 1.0, rot);
      if (petals) { p0 = fold(p0, k); p1 = fold(p1, k); }
      float d = seg(fuv, p0, p1);
      lineGlow += exp(-d * d * 9000.0) * 0.9 + exp(-d * 60.0) * 0.12;
    }
    col += colA * lineGlow * (calm ? 0.55 : 0.8) * (0.6 + 0.6 * energy) * follow;
  }

  // Notes.
  for (int i = 0; i < MAXE; i++) {
    if (float(i) >= evCount) break;
    vec4 e = ev[i];
    float layer = floor(e.w);
    float age = fract(e.w) * 10.0;
    float g = e.z * follow * sparse;
    vec2 pos = place(e.x, e.y, e.z, layer, rot);
    if (petals) pos = fold(pos, k);
    float d = length(fuv - pos);
    // A drop opens up: a spoke of light from the centre to every sounding note.
    if (drop) { float sd = seg(fuv, vec2(0.0), pos); col += colA * g * exp(-sd * sd * 90000.0) * 0.16 * density; }
    vec3 c;
    float s;
    if (layer < 0.5) { c = mix(colDeep, colA, 0.55); s = 0.085; g *= 0.7; }
    else if (layer < 1.5) { c = colB; s = 0.03; d = abs(d - 0.022); }
    else if (layer < 2.5) { c = colB * 0.8; s = 0.22; g *= calm ? 0.55 : 0.28; }
    else if (layer < 3.5) {
      c = mix(colA, vec3(1.0), 0.5); s = 0.02; g *= 1.6;
      // Trail: where the note has been, swept back round the circle with its age.
      vec2 back = place(e.x - min(age, 2.0) * 0.012, e.y, e.z, layer, rot - min(age, 2.0) * 0.05);
      if (petals) back = fold(back, k);
      float t = seg(fuv, back, pos);
      col += c * g * exp(-t * t * 26000.0) * 0.35;
    }
    else { c = colU; s = 0.018; }
    col += c * g * exp(-d * d / (s * s)) * (drop ? 1.25 : 1.0) * density;
  }

  // Kick: a ring leaving the centre.
  float kr = 0.04 + (1.0 - kick) * 0.75;
  float ring = exp(-pow((length(uv) - kr) * 32.0, 2.0)) * kick * lumaCap;
  col += mix(colA, vec3(1.0), 0.3) * ring * (drop ? 1.1 : 0.6);
  // Crash: a slow wash.
  col += colB * crash * 0.08 * lumaCap;
  // Hats: sparks on a fine grid.
  vec2 gq = floor(uv * 90.0 + vec2(0.0, floor(beat * 4.0)));
  float sp = step(0.985, hash(gq)) * hat * lumaCap;
  col += vec3(1.0) * sp * 0.5 * density;

  // The section's frame: a breakdown pulls in to the centre, a build converges as it nears the drop.
  float vign = smoothstep(1.15, 0.2, length(uv) * (calm ? 1.25 : 1.0) * (section > 1.5 && section < 2.5 ? 1.0 + progress * 0.35 : 1.0));
  col *= vign;
  col = mix(col, col * 0.7 + colU * 0.25 * dot(col, vec3(0.33)), unique * 0.6);
  col = hueRot(col, hue);
  col = 1.0 - exp(-col * 1.35);
  gl_FragColor = vec4(col * fade, 1.0);
}
`;
