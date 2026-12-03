// Scenescapes — channel 8.1's places.
//
// The stillness fields (stillnessShaders.ts) are abstract: light, veils, motes. These are places:
// a deep ocean of moon jellies, colour fields in the manner of the great colour-field painters,
// layered ranges in mist above a still lake, a moon over a slow tide. Every pixel is computed —
// there are no textures, no models, no video — so they cost a few kilobytes of GLSL and run on
// whatever GPU the viewer already has.
//
// THE SAME RULES
//
// They are built on STILLNESS_PRELUDE and end in `safe()`, so they inherit every gate the fields
// obey: nothing zooms with the breath, nothing strobes, warm saturation is pulled back, there is
// a luminance floor, motion slows with depth through `pace()`. Creatures and water move, but
// nothing in frame changes faster than a breath.
//
// THE DEVICE
//
// Each scene reads the constants from services/fast/deviceSignature.ts — PAL0..PAL4 (a harmonised
// OKLCH palette, deep → glow), ACCENT, DSEED, DLIGHTX, DHORIZON, DVARIANT, DASPECT, DDETAIL.
// The SCENE is the channel's (the programme picks it, so everyone is in the same place at the same
// hour); the palette, where the light sits, how many jellies drift past, how the blocks are
// proportioned — those belong to the device. Same hour, your own window.
//
// THE BREATH
//
// The jellies' bells contract partly with their own slow rhythm and partly with the paced breath;
// the colour fields brighten on the inhale; mist thickens on the exhale; the moon's path on the
// water swells with it. In each case the breath is luminance or the creature's own body — never
// the camera.

import { STILLNESS_PRELUDE, type StillnessShader } from './stillnessShaders';
import { buildPalette, signatureGlsl, type VisualSignature } from '../../../../services/fast/deviceSignature';

const HELPERS = `
vec2 rot2(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c*p.x - s*p.y, s*p.x + c*p.y); }
float sdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
/** Ridged noise: sharp crests, soft valleys — mountains rather than hills. */
float ridged(vec2 p){
  float v = 0.0, a = 0.55;
  for(int i=0;i<4;i++){ float n = 1.0 - abs(vnoise(p)*2.0 - 1.0); v += a*n*n; p *= 2.03; a *= 0.48; }
  return v;
}
float vignette(vec2 uv){ return 1.0 - 0.28*dot(uv*vec2(0.55, 0.95), uv*vec2(0.55, 0.95)); }
`;

// ── Moon Jellies ─────────────────────────────────────────────────────────────

const JELLIES = `
vec3 water(vec2 uv, float t, float breath){
  float y = uv.y;
  // Light falls off with depth: near-black at the bottom of frame, the palette's mid toward the
  // surface, and a scatter of the accent where the water is thinnest.
  vec3 col = mix(PAL0*0.7, PAL2*0.95, smoothstep(-0.7, 0.62, y));
  col = mix(col, mix(PAL3, ACCENT, 0.35), smoothstep(0.25, 0.85, y)*0.45);
  col += ACCENT * exp(-length(uv - vec2(DLIGHTX*0.45, 0.75))*2.2) * 0.10;
  // God rays from a surface we never see, fanning from where this device's light sits.
  float lx = DLIGHTX*0.45;
  float a = (uv.x - lx) / (1.4 - y);
  float rays = vnoise(vec2(a*7.0 + DSEED, t*0.22)) * vnoise(vec2(a*3.1 - DSEED, t*0.15 + 4.0));
  rays = pow(rays, 1.5) * smoothstep(-0.6, 0.5, y) * (0.75 + breath*0.30);
  col += mix(PAL4, ACCENT, 0.3) * rays * 0.30;
  col += PAL4 * smoothstep(0.36, 0.6, y) * fbm(vec2(uv.x*3.0 + t*0.2, t*0.3)) * 0.07;
  return col;
}

/** Marine snow: it sinks. Grid-scrolled so a particle never teleports. */
float snowfall(vec2 uv, float t, float scale, float speed, float sd){
  vec2 p = uv*scale + vec2(t*0.25*speed + sd, t*speed);
  vec2 id = floor(p), f = fract(p);
  float h = hash21(id + sd);
  vec2 c = vec2(hash21(id + sd + 3.1), hash21(id + sd + 7.7))*0.8 + 0.1;
  return smoothstep(0.10, 0.0, length(f - c)) * step(0.6, h) * h;
}


/**
 * Whales, far off in the blue. A passage every 160 s: usually one, sometimes a pair, now and then
 * a pod — spaced along the line of travel, a calf smaller and close to its mother. They take about
 * two minutes to cross and leave long empty water between passages. Side-on silhouettes in the
 * haze: blunt head, long pectoral fin, a fluke that beats slowly up and down. The schedule depends
 * only on time, so the channel can sing for them when they pass (see EndlessHourPlayer).
 */
const float WHALE_PERIOD = 160.0;
const float WHALE_CROSS = 120.0;
float segTaper(vec2 p, vec2 a, vec2 b, float w0, float w1){
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba)/dot(ba, ba), 0.0, 1.0);
  return length(pa - ba*h) - mix(w0, w1, h);
}
float whaleShape(vec2 q, float beat){
  // A humpback, side-on. q: nose toward +x, body from x = -0.5 (tail stock) to 0.5 (head).
  float u = clamp(q.x + 0.5, 0.0, 1.0);
  float bend = 0.04*sin(beat)*pow(1.0 - u, 2.2);
  float y = q.y - bend;
  float th = 0.175*pow(u, 0.72)*pow(max(1.0 - u, 0.0), 0.24);
  float top = th*0.86 + 0.018*exp(-pow((u - 0.33)/0.035, 2.0));          // the small dorsal hump
  float bot = -th*(1.0 + 0.30*smoothstep(0.35, 0.80, u));                 // throat and belly
  float aa = 0.014;
  float body = step(-0.52, q.x) * step(q.x, 0.52) * smoothstep(-aa, aa, top - y) * smoothstep(-aa, aa, y - bot);
  // The long pectoral fin, a third of the body, hanging down and back — the humpback's signature.
  float sw = 0.05*sin(beat*0.5);
  float pec = smoothstep(aa, -aa, segTaper(q, vec2(0.20, -0.07), vec2(-0.06, -0.30 + sw), 0.032, 0.008));
  // Forked flukes, seen a little from above, tipping with the beat.
  vec2 stock = vec2(-0.50, 0.04*sin(beat));
  float tip = 0.05*sin(beat - 0.6);
  float f1 = segTaper(q, stock, stock + vec2(-0.16, 0.12 + tip), 0.025, 0.006);
  float f2 = segTaper(q, stock, stock + vec2(-0.16, -0.10 + tip), 0.025, 0.006);
  float fl = smoothstep(aa, -aa, min(f1, f2));
  return max(body, max(pec, fl));
}
void whales(inout vec3 col, vec2 uv, float halfW, float night){
  float k = floor(iTime/WHALE_PERIOD);
  float lt = iTime - k*WHALE_PERIOD;
  float travel = lt/WHALE_CROSS;
  float h = hash11(k*7.31 + 0.5);
  float count = h < 0.45 ? 1.0 : h < 0.72 ? 2.0 : h < 0.9 ? 3.0 : 5.0;
  float dir = hash11(k*3.17 + 1.1) < 0.5 ? -1.0 : 1.0;
  float yBase = mix(0.02, 0.38, hash11(k*5.3 + 2.0));
  vec3 shade = mix(col*0.52, PAL0*0.6, 0.25);
  for(int i=0; i<5; i++){
    float fi = float(i);
    if(fi >= count) break;
    float lag = fi*0.10 + hash11(k + fi*1.7)*0.05;
    float calf = (count > 1.5 && i == 1) ? 0.55 : 1.0;
    float sc = mix(0.30, 0.44, hash11(k*2.1 + fi)) * calf;
    float x = dir*mix(-halfW - 0.7, halfW + 0.7, travel - lag);
    float y = yBase + (i == 1 ? -0.06 : (hash11(fi*9.1 + k) - 0.5)*0.20) + sin(lt*0.05 + fi)*0.02;
    vec2 q = (uv - vec2(x, y))/sc;
    if(abs(q.x) > 0.8 || abs(q.y) > 0.4) continue;
    q.x *= dir;
    q = rot2(q, 0.06*sin(lt*0.03 + fi));
    float m = whaleShape(q, lt*0.55 + fi*1.3);
    // Far away: soft, low contrast, sunk into the water's own colour.
    col = mix(col, shade, m*mix(0.42, 0.22, night));
  }
}

void mainImage(out vec4 o, in vec2 C){
  vec2 R = iResolution.xy;
  vec2 uv = (C - 0.5*R)/R.y;
  float breath = iParam0, depth = iParam1, calm = iParam2, bloom = iParam3;
  float t = iTime * pace(depth);
  // The creatures keep their own slow rhythm, which deepens with the session.
  float tr = iTime * mix(1.0, 0.65, depth);
  float halfW = 0.5*R.x/R.y;

  vec3 col = water(uv, t, breath);
  // Night: the deep sea. The sunlit water above is gone; what light there is, the animals make.
  col = mix(col, mix(PAL0*0.35, PAL1*0.30, smoothstep(-0.7, 0.8, uv.y)) + vec3(0.0, 0.012, 0.03), NIGHT*0.85);
  whales(col, uv, halfW, NIGHT);
  col += mix(PAL4, ACCENT, 0.5) * (snowfall(uv, t, 7.0, 0.30, DSEED) * 0.09 + snowfall(uv, t, 13.0, 0.18, DSEED + 9.0) * 0.05);

  int n = 4 + DDETAIL*2 + int(DVARIANT*2.0);
  for(int k=0;k<10;k++){
    if(k >= n) break;
    float fi = float(k) + DSEED*0.37;
    float z = hash11(fi*1.31);                 // 0 far … 1 near
    float s = mix(0.085, 0.27, z*z);
    // They rise slowly, the way moon jellies do, fading in from below and out above — a wrap
    // happens only where they are invisible.
    float f = fract(hash11(fi*4.1) + t*(0.020 + hash11(fi*2.7)*0.02)*(0.6 + z*0.6));
    vec2 pos = vec2((hash11(fi*5.9) - 0.5)*2.0*halfW*0.85 + sin(t*0.21 + fi*1.3)*0.06, mix(-0.80, 0.80, f));
    float life = smoothstep(0.0, 0.15, f) * smoothstep(1.0, 0.82, f);
    vec2 q = (uv - pos)/s;
    if(q.x < -1.9 || q.x > 1.9 || q.y < -2.9 || q.y > 1.3) continue;
    q = rot2(q, sin(t*0.37 + fi*2.1)*0.20);

    // The bell: a quick contraction, a long relaxation, tied a third to the paced breath.
    float ph = tr*(0.30 + hash11(fi*8.3)*0.12) + fi*2.0;
    float pulse = pow(0.5 + 0.5*sin(ph), 3.0);
    float c = mix(pulse, breath, 0.35);
    float wx = 1.0 - 0.14*c;
    float hy = 0.60*(1.0 + 0.10*c);
    float soft = 0.025 + (1.0 - z)*0.16;       // far ones are out of focus
    float e = length(vec2(q.x/wx, q.y/hy)) - 1.0;
    float xb = clamp(q.x/wx, -1.0, 1.0);
    // The margin curls under at the edges, more so as the bell contracts.
    float yb = -0.03 - 0.10*pow(abs(xb), 3.0)*(0.6 + 0.6*c) + 0.05*xb*xb;
    float bell = smoothstep(soft, -soft, e) * smoothstep(-soft, soft, q.y - yb);
    // Translucent tissue: more of it along the line of sight at the edge, so the rim glows,
    // the centre is clear, and the subumbrella cavity underneath reads darker.
    float rim = smoothstep(-0.5, 0.0, e);
    float cavity = smoothstep(0.25, -0.05, q.y - yb) * (1.0 - abs(xb));
    float canals = pow(abs(cos(atan(q.x/max(q.y + 0.8, 0.05))*8.0)), 30.0) * 0.07 * (1.0 - rim);
    float tissue = bell * (0.10 + rim*rim*0.85 + canals - cavity*0.06);
    // The velum: a thin bright lip where the bell ends.
    float lip = exp(-pow((q.y - yb)/(0.035 + soft*0.5), 2.0)) * smoothstep(1.05, 0.7, abs(xb)) * smoothstep(soft*2.0, -soft, e);
    // A soft highlight high on the dome, from the light above.
    float spec = exp(-length((q - vec2(-0.28 + DLIGHTX*0.2, 0.40))*vec2(1.0, 1.8))*6.0) * bell;
    // The four gonads, seen from the side: soft petals in a ring, faint, not drawn.
    float gon = 0.0;
    for(int g=0; g<4; g++){
      float a = 0.785 + float(g)*1.5708 + sin(t*0.2 + fi)*0.2;
      vec2 cg = vec2(cos(a)*0.30*wx, 0.20 + sin(a)*0.07);
      vec2 dq = (q - cg)*vec2(1.0, 1.7);
      float r = length(dq);
      gon += exp(-r*r/0.022);
    }
    gon *= bell * (1.0 - rim*0.5);

    // Tentacles and oral arms, trailing and swaying more the further they hang.
    float below = q.y - yb;
    float trail = 0.0;
    if(below < 0.0){
      float d = -below;
      float sway = sin(d*2.4 - tr*0.45 + fi)*0.11*d + sin(d*5.1 - tr*0.31 + fi*1.7)*0.03*d;
      float xs = (q.x - sway)/wx;
      if(abs(xs) < 1.0){
        // Strands at irregular spacing, each with its own length and weight, so the curtain
        // reads as living filaments rather than a comb.
        float k2 = xs*15.0 + 0.35*sin(xs*7.0 + fi);
        float tid = floor(k2);
        float hs = hash11(tid + fi*13.0);
        float tlen = 0.5 + hs*1.9;
        float off = (hash11(tid*1.7 + fi) - 0.5)*0.5;
        float fine = smoothstep(0.20 + soft*2.0, 0.0, abs(fract(k2) - 0.5 - off*0.6));
        trail = fine * smoothstep(tlen, 0.0, d) * smoothstep(1.0, 0.7, abs(xs)) * (0.10 + 0.25*hash11(tid*3.1 + fi));
      }
      for(int a=0; a<4; a++){
        float fa = float(a);
        float xc = (fa - 1.5)*0.11*wx + sin(d*3.2 - tr*0.38 + fa*1.9)*0.08*d;
        float w = 0.055*(1.0 + 0.35*sin(d*18.0 + fa*3.0 - tr*0.5)) * smoothstep(1.4, 0.2, d);
        float arm = smoothstep(w, w*0.15, abs(q.x - xc)) * smoothstep(1.35, 0.1, d);
        trail += arm * (0.22 + 0.18*smoothstep(w*0.6, 0.0, abs(abs(q.x - xc) - w*0.6)));
      }
    }

    float fogK = mix(0.30, 1.0, z);
    vec3 jc = mix(PAL4, ACCENT, 0.40 + 0.3*hash11(fi*3.3));
    vec3 gonC = mix(ACCENT, vec3(0.92, 0.78, 0.92), 0.35);
    // A sharp glint on the wet dome, and the gonads' faint violet clover showing through.
    float glint = pow(spec, 3.0);
    vec3 emit = jc*(tissue + lip*0.55 + trail*0.75) + vec3(1.0)*(spec*0.22 + glint*0.45) + mix(gonC, vec3(0.78, 0.55, 0.92), 0.4)*gon*0.32;
    // Each jelly lights the water around it a little.
    emit += jc * exp(-length(q*vec2(1.0, 1.3) - vec2(0.0, 0.1))*1.6) * 0.07;
    emit *= life * fogK * (0.85 + breath*0.25);
    // The bell is a lens: the water behind it bends, more at the edge than through the middle.
    vec2 nrm = vec2(q.x/wx, (q.y - yb*0.5)/hy);
    vec3 behind = water(uv - nrm*0.035*s*(0.4 + rim), t, breath);
    behind = mix(behind, mix(PAL0*0.35, PAL1*0.30, smoothstep(-0.7, 0.8, uv.y)), NIGHT*0.85);
    col = mix(col, behind*1.06, clamp(bell*life*0.65, 0.0, 1.0));
    col = mix(col, col*0.82, clamp(bell*life*0.45, 0.0, 1.0));
    // Ethereal bioluminescence: luminous cyan/aqua/violet margin glow, drifting tentacle pulses,
    // and subtle comb-plate iridescence — radiant at night AND softly glowing in deep sunlit water!
    {
      float bioScale = mix(0.58, 1.15, NIGHT);
      vec3 ic = vec3(0.0);
      float yy = clamp((q.y - yb)/max(hy - yb, 0.05), 0.0, 1.0);    // 0 margin → 1 top
      float width = sqrt(max(1.0 - yy*yy, 0.0))*wx;
      for(int r=0; r<8; r++){
        float th = float(r)*0.7854 + tr*0.045 + fi;
        float face = cos(th);
        if(face < 0.05) continue;
        float xr = sin(th)*width;
        float dx = abs(q.x - xr);
        float line = (smoothstep(0.045 + soft, 0.0, dx) + 0.38*exp(-dx*dx/0.022)) * bell;
        float beat = pow(0.5 + 0.5*sin(yy*20.0 + tr*1.3 + float(r)*1.7), 2.0);
        vec3 rb = 0.55 + 0.45*cos(6.2832*(yy*1.2 - tr*0.05 + float(r)*0.125 + fi*0.3 + vec3(0.0, 0.33, 0.67)));
        ic += rb * line * (0.35 + 0.65*beat) * face;
      }
      vec3 lum = mix(vec3(0.22, 0.96, 0.90), vec3(0.52, 0.62, 1.0), hash11(fi*6.1));
      float swell = pow(0.5 + 0.5*sin(tr*0.32 + fi*3.0), 2.0);
      float run = 0.0;
      if(below < 0.0) run = trail * pow(0.5 + 0.5*sin(-below*5.0 - tr*0.7 + fi), 6.0);
      vec3 show = ic*mix(0.45, 1.05, NIGHT) + lum*(lip*1.45*(0.45 + 0.7*swell) + run*2.6 + rim*rim*bell*0.65*(0.4 + swell));
      // Soft wide bioluminescent water aura enveloping each moon jelly
      show += lum * exp(-length(q*vec2(0.95, 1.25) - vec2(0.0, 0.08))*1.35) * 0.24 * (0.45 + 0.75*swell);
      col += show * life * fogK * bioScale * 0.72 * voice(iTreble, 0.2);
    }
    col += emit * 0.76 * voice(iMid, 0.18);
  }

  // Marine snow right at the lens: big, soft, out-of-focus discs drifting through — the depth cue
  // an underwater camera always has.
  for(int i=0; i<7; i++){
    float fi = float(i) + DSEED;
    vec2 bp = vec2((hash11(fi*2.3) - 0.5)*2.0*halfW + sin(t*0.3 + fi)*0.05,
                   1.0 - fract(hash11(fi*4.9) + t*(0.010 + 0.006*hash11(fi*7.7)))*2.0);
    float br = 0.025 + 0.035*hash11(fi*3.9);
    float d = length(uv - bp);
    float disc = smoothstep(br, br*0.85, d);
    float ring = smoothstep(br*0.75, br*0.95, d) * disc;
    col += mix(PAL4, ACCENT, 0.4) * (disc*0.022 + ring*0.012) * mix(1.0, 1.6, NIGHT);
  }
  col *= vignette(uv) * voice(iBass, 0.12);
  col += mix(PAL4, ACCENT, 0.4) * bloomAt(uv, vec2(DLIGHTX*0.4, 0.2), bloom, depth) * 0.4;
  o = vec4(safe(col, calm, depth), 1.0);
}`;

// ── Colour Fields ────────────────────────────────────────────────────────────

const FIELDS = `
void mainImage(out vec4 o, in vec2 C){
  vec2 R = iResolution.xy;
  vec2 uv = (C - 0.5*R)/R.y;
  float breath = iParam0, depth = iParam1, calm = iParam2, bloom = iParam3;
  float t = iTime * pace(depth);
  float halfW = 0.5*R.x/R.y;

  // A stained ground, not a flat one.
  float g1 = fbm(uv*1.3 + DSEED + t*0.02);
  float g2 = fbm(uv*4.0 - DSEED);
  vec3 col = mix(PAL1, PAL0, g1*0.6) * (0.92 + g2*0.10);

  int nb = 2 + int(DVARIANT*1.99);
  float nbf = float(nb);
  float span = 0.84;
  for(int i=0; i<3; i++){
    if(i >= nb) break;
    float fi = float(i);
    float slot = span/nbf;
    // Proportions vary per device: the top block is sometimes the heavy one, sometimes not.
    float hgt = slot*(0.36 + 0.10*hash11(fi + DSEED));
    vec2 c = vec2(DLIGHTX*0.03, span*0.5 - slot*(fi + 0.5));
    vec2 b = vec2(min(halfW*0.80, 0.70), hgt);
    // Brushed, breathing edges.
    float edge = (fbm(uv*vec2(2.5, 3.5) + fi*7.0 + DSEED + t*0.03) - 0.5)*0.06;
    float d = sdBox(uv - c, b) + edge;
    float feather = 0.025 + 0.02*hash11(fi*3.0 + DSEED) + depth*0.02;
    float m = smoothstep(feather, -feather, d);
    // Rothko's resonance comes from mid and deep values, not pale ones — the blocks sit one or
    // two steps above the ground, never at the top of the ladder.
    vec3 ca = i == 0 ? mix(PAL2, PAL3, 0.45) : (i == 1 ? mix(PAL2, ACCENT, 0.30) : PAL1*1.35);
    vec3 cb = i == 0 ? mix(PAL2, ACCENT, 0.40) : (i == 1 ? mix(PAL1, PAL2, 0.6) : mix(PAL2, PAL3, 0.3));
    // Glazes drift between two related colours over minutes.
    vec3 bc = mix(ca, cb, 0.5 + 0.5*sin(t*0.08 + fi*2.1 + DSEED));
    // Lit from behind: brighter inward from the edge.
    float inner = smoothstep(0.0, -0.18, d);
    float wash = fbm((uv - c)*vec2(1.5, 3.0) + fi*11.0 + t*0.02);
    bc *= 0.78 + inner*0.20 + (wash - 0.5)*0.16;
    bc *= 0.86 + breath*0.18;
    col = mix(col, bc, m*0.94);
    col += bc * smoothstep(0.12, 0.0, d) * (1.0 - m) * 0.10;
  }
  // Canvas tooth — fixed in place, so it reads as surface rather than noise.
  col *= 0.975 + 0.035*hash21(floor(C*0.5));
  col *= vignette(uv) * voice(iBass, 0.10);
  col *= voice(iMid, 0.10);
  col += PAL4 * bloomAt(uv, vec2(0.0, 0.1), bloom, depth) * 0.25;
  o = vec4(safe(col, calm, depth), 1.0);
}`;

// ── Mist Ranges ──────────────────────────────────────────────────────────────

const RANGES = `
float lakeLine(){ return mix(-0.24, 0.0, DHORIZON); }

vec3 land(vec2 p, float t, float breath, float halfW){
  float hz = lakeLine();
  float sy = p.y - hz;
  vec3 col = mix(PAL4*0.92, PAL2, smoothstep(0.0, 0.7, sy));
  col = mix(col, PAL1, smoothstep(0.45, 1.0, sy)*0.6);
  // The low sun (or moon) — wherever this device keeps its light.
  vec2 sp = vec2(DLIGHTX*halfW*0.6, hz + 0.20);
  float r = length(p - sp);
  col += mix(PAL4, vec3(1.0), 0.35) * (smoothstep(0.046, 0.040, r)*0.55 + exp(-r*7.0)*0.18 + exp(-r*2.2)*0.08);

  // Five ranges, far to near; atmospheric perspective fades the far ones into the sky.
  for(int k=0; k<5; k++){
    float fk = float(k);
    float base = hz + 0.25 - fk*0.05;
    float amp = 0.07 + fk*0.035;
    float h = base + amp*ridged(vec2(p.x*(0.9 + fk*0.35) + DSEED*3.0 + fk*17.0, fk*3.7 + DVARIANT*5.0));
    vec3 rc = mix(mix(PAL3, PAL4, 0.25), PAL0, fk/4.0);
    rc += PAL4 * smoothstep(h - 0.10, h, p.y) * 0.05 * (1.0 - fk/5.0);   // rim light on the crest
    col = mix(col, rc, smoothstep(0.004, -0.004, p.y - h));
    // Valley mist pooled at the foot of each range, drifting sideways, thicker on the exhale.
    float band = smoothstep(0.08, 0.0, abs(p.y - (base - 0.015)));
    float mist = fbm(vec2(p.x*1.2 - t*0.15*(1.0 + fk*0.3), p.y*5.0 + fk*2.0));
    col = mix(col, mix(PAL3, PAL4, 0.5), band*mist*(0.45 + (1.0 - breath)*0.15));
  }
  return col;
}

void mainImage(out vec4 o, in vec2 C){
  vec2 R = iResolution.xy;
  vec2 uv = (C - 0.5*R)/R.y;
  float breath = iParam0, depth = iParam1, calm = iParam2, bloom = iParam3;
  float t = iTime * pace(depth);
  float halfW = 0.5*R.x/R.y;
  float hz = lakeLine();

  vec3 col;
  if(uv.y >= hz){
    col = land(uv, t, breath, halfW);
  } else {
    // The lake: the same world, mirrored, rippled a little more the nearer the water.
    float dz = hz - uv.y;
    float ripple = (fbm(vec2(uv.x*2.0, dz*38.0 - t*0.6)) - 0.5) * 0.03 * min(1.0, dz*3.0);
    col = land(vec2(uv.x + ripple, hz + dz), t, breath, halfW) * mix(0.72, 0.5, min(1.0, dz*2.0));
    vec2 sp = vec2(DLIGHTX*halfW*0.6, 0.0);
    float path = exp(-pow((uv.x - sp.x)/(0.03 + dz*0.35), 2.0)) * (0.5 + 0.5*fbm(vec2(uv.x*6.0, dz*60.0 - t*0.8)));
    col += PAL4 * path * 0.10 * (0.8 + breath*0.3);
    col = mix(col, PAL0, smoothstep(0.15, 0.6, dz)*0.4);
  }
  col *= vignette(uv) * voice(iBass, 0.10);
  col += PAL4 * bloomAt(uv, vec2(DLIGHTX*halfW*0.6, hz + 0.2), bloom, depth) * 0.3;
  o = vec4(safe(col, calm, depth), 1.0);
}`;

// ── Moon Tide ────────────────────────────────────────────────────────────────

const TIDE = `
void mainImage(out vec4 o, in vec2 C){
  vec2 R = iResolution.xy;
  vec2 uv = (C - 0.5*R)/R.y;
  float breath = iParam0, depth = iParam1, calm = iParam2, bloom = iParam3;
  float t = iTime * pace(depth);
  float halfW = 0.5*R.x/R.y;
  float hy = mix(-0.14, 0.06, DHORIZON);
  vec2 mp = vec2(DLIGHTX*halfW*0.55, hy + 0.27);
  vec3 moonC = mix(PAL4, vec3(0.95, 0.94, 0.90), 0.35);

  vec3 col;
  if(uv.y >= hy){
    float sy = uv.y - hy;
    col = mix(PAL2, PAL0, smoothstep(0.0, 0.6, sy));
    col += PAL3 * exp(-sy*9.0) * 0.35;                                // the glow on the horizon
    // Stars: static, sparse, with a twinkle slower than a breath.
    vec2 sg = uv*70.0; vec2 sid = floor(sg);
    float sh = hash21(sid + DSEED);
    float star = step(0.986, sh) * smoothstep(0.12, 0.0, length(fract(sg) - 0.5));
    col += PAL4 * star * smoothstep(0.05, 0.4, sy) * (0.35 + 0.15*sin(iTime*0.2 + sh*40.0));
    // The moon, with its seas, and its halo.
    float r = length(uv - mp);
    float disc = smoothstep(0.050, 0.043, r);
    float maria = fbm((uv - mp)*22.0 + DSEED);
    // Limb darkening and the seas keep the disc a body rather than a hole in the sky.
    col = mix(col, moonC * (0.70 + maria*0.22) * (1.0 - 0.25*smoothstep(0.02, 0.05, r)), disc);
    col += moonC * (exp(-r*7.0)*0.20 + exp(-r*1.8)*0.08) * (0.9 + breath*0.2);
    // Thin strata of cloud, lit from behind.
    float cl = fbm(vec2(uv.x*0.9 - t*0.10, uv.y*7.0 + DSEED));
    float clm = smoothstep(0.55, 0.8, cl) * smoothstep(0.0, 0.25, sy);
    col = mix(col, mix(PAL1, moonC, exp(-r*3.0)*0.6), clm*0.5);
  } else {
    float dz = hy - uv.y;
    float z = 0.08/(dz + 0.004);
    vec2 w = vec2(uv.x*z*0.9, z*0.8 + t*0.55);
    float swell = fbm(w*vec2(1.0, 0.6));
    // The sea is the sky, darker: it reflects the horizon glow near the line and the zenith below.
    col = mix(mix(PAL2, PAL3, 0.35), PAL0*0.8, smoothstep(0.0, 0.30, dz));
    col *= 0.78 + swell*0.40;
    // The moon's road on the water: wide, broken, slow — a path, never a sparkle.
    float width = 0.025 + dz*0.9;
    float road = exp(-pow((uv.x - mp.x)/width, 2.0));
    float lit = smoothstep(0.42, 0.78, fbm(w*vec2(2.6, 1.4) + 3.0));
    col += moonC * road * lit * (0.30 + breath*0.14) * smoothstep(0.0, 0.02, dz);
    col += PAL3 * exp(-dz*30.0) * 0.12;                               // horizon haze on the water
  }
  col *= vignette(uv) * voice(iBass, 0.10);
  col += moonC * bloomAt(uv, mp, bloom, depth) * 0.3;
  o = vec4(safe(col, calm, depth), 1.0);
}`;


// ── Forests: Sunlit Wood and Moonlit Wood ────────────────────────────────────
//
// One forest, two hours. Four layers of trunks recede into haze (atmospheric perspective does the
// depth — nothing moves toward the camera), undergrowth at each layer's foot, a canopy overhead.
// By day: light shafts through canopy gaps and dust turning in them. By night: moonlight behind
// the trunks, ground fog between layers, stars in the gaps, and fireflies that GLOW — each light
// swells and fades over tens of seconds; a blink would be a flash, and flashes are not allowed.
//
// Foliage is green because a forest is, but the green is pulled toward this device's palette so
// every screen's wood is its own: blue-green on one, moss on another, dusk-violet shadows on a third.

const FOREST = `
float trunk(vec2 p, float layer, float density, out float across){
  float cw = 1.0/density;
  float cell = floor(p.x/cw);
  float h = hash11(cell*7.13 + layer*31.7 + DSEED);
  across = 0.0;
  if(h < 0.22) return 0.0;                         // clearings
  float cx = (cell + 0.2 + 0.6*hash11(cell*3.1 + layer*5.0 + DSEED))*cw;
  float wid = cw*(0.07 + 0.12*hash11(cell*1.9 + layer + DSEED));
  float lean = (hash11(cell*4.7 + layer)-0.5)*0.10;
  float x = p.x - cx - lean*(p.y + 0.4);
  float taper = wid*(1.0 - 0.22*clamp(p.y + 0.35, 0.0, 1.2));
  float aa = 0.0015 + (3.0 - layer)*0.0025;        // far trunks sit softer in the haze
  across = clamp(x/taper, -1.0, 1.0);
  return smoothstep(taper + aa, taper - aa, abs(x));
}

float groundAt(float x, float layer){
  return -0.27 - layer*0.065 + 0.025*fbm(vec2(x*1.7 + layer*9.0 + DSEED, layer));
}

/** Undergrowth: ferns and low leaves as a soft, scalloped mass at each layer's foot. */
float undergrowth(vec2 p, float layer){
  float g = groundAt(p.x, layer);
  // Irregular fronds: a rolling mass with sparse, uneven spikes rising out of it.
  float fx = p.x*(1.0 + layer*0.35);
  float tops = g + 0.03 + 0.06*fbm(vec2(fx*5.0 + layer*13.0, layer + DSEED))
             + 0.07*pow(vnoise(vec2(fx*26.0 + layer*7.0, DSEED)), 3.0)
             + 0.03*pow(vnoise(vec2(fx*61.0 - layer*3.0, DSEED + 2.0)), 4.0);
  return smoothstep(0.004, -0.004, p.y - tops);
}

vec3 forestGreen(){
  // A green pulled toward the device: hue from the palette's mid, value kept low.
  vec3 g = vec3(0.17, 0.31, 0.16);
  return mix(g, PAL2, 0.16 + 0.16*DVARIANT);
}

void mainImage(out vec4 o, in vec2 C){
  vec2 R = iResolution.xy;
  vec2 uv = (C - 0.5*R)/R.y;
  float breath = iParam0, depth = iParam1, calm = iParam2, bloom = iParam3;
  float t = iTime * pace(depth);
  float halfW = 0.5*R.x/R.y;
  vec2 lightP = vec2(DLIGHTX*halfW*0.6, NIGHT > 0.5 ? 0.30 : 0.62);
  vec3 leaf = forestGreen();

  // ── Behind everything: the light the forest stands in ──
  vec3 haze, col;
  if(NIGHT < 0.5){
    // Daylight in a wood is filtered through leaves: warm-gold at the source, green in the air.
    haze = mix(mix(PAL4, vec3(0.95, 0.94, 0.78), 0.55), leaf*2.4, 0.38);
    col = mix(mix(leaf*1.6, haze, 0.55), haze, smoothstep(-0.4, 0.5, uv.y));
    col += mix(PAL4, vec3(1.0, 0.97, 0.88), 0.4) * exp(-length(uv - lightP)*2.5) * 0.35;
  } else {
    haze = mix(PAL2, PAL3, 0.45);
    col = mix(PAL0*0.8, PAL1, smoothstep(-0.5, 0.6, uv.y));
    float r = length(uv - lightP);
    vec3 moonC = mix(PAL4, vec3(0.92, 0.94, 0.98), 0.4);
    col += moonC * (smoothstep(0.042, 0.036, r)*0.6 + exp(-r*5.0)*0.22 + exp(-r*1.6)*0.10);
    vec2 sg = uv*80.0; vec2 sid = floor(sg);
    float sh = hash21(sid + DSEED);
    col += PAL4 * step(0.988, sh) * smoothstep(0.12, 0.0, length(fract(sg)-0.5)) * smoothstep(0.1, 0.45, uv.y) * 0.45;
  }

  // ── Four layers, far to near ──
  for(int k=0; k<4; k++){
    float fk = float(k);
    float density = mix(6.5, 1.7, fk/3.0);
    vec2 p = uv + vec2(fk*0.37 + DSEED*0.1, 0.0);
    float across;
    float m = trunk(p, fk, density, across);
    float g = groundAt(p.x, fk);
    m *= step(g, p.y);                              // trunks stand on their ground
    // Colour by distance: the far wood dissolves into the light.
    float far = 1.0 - fk/3.0;
    vec3 bark = NIGHT < 0.5 ? mix(vec3(0.16, 0.13, 0.11), leaf*0.6, 0.35) : mix(PAL0, PAL1, 0.3);
    vec3 tc = mix(bark, haze, far*0.78);
    // Light wraps the side facing it; bark streaks run with the grain.
    float side = sign(lightP.x - p.x + 0.0001);
    float rim = smoothstep(0.35, 1.0, across*side);
    tc += (NIGHT < 0.5 ? haze : mix(PAL3, PAL4, 0.5)) * rim * (NIGHT < 0.5 ? 0.22 : 0.10) * (1.0 - far*0.6);
    tc *= 0.85 + 0.22*fbm(vec2(across*3.0 + fk*7.0, p.y*9.0 + DSEED));
    col = mix(col, tc, m);
    // Undergrowth at this layer's foot.
    float u = undergrowth(p, fk);
    float lt = fbm(p*vec2(22.0, 30.0) + fk*5.0);
    vec3 uc = NIGHT < 0.5 ? mix(leaf*(0.55 + 0.8*lt), haze, far*0.7) : mix(PAL0*(0.75 + 0.5*lt), haze, far*0.6);
    col = mix(col, uc, u);
    // Ground below it.
    col = mix(col, mix(NIGHT < 0.5 ? leaf*0.45 : PAL0*0.7, haze, far*0.7), smoothstep(0.003, -0.003, p.y - g));

    if(k == 1){
      if(NIGHT < 0.5){
        // Light shafts through the canopy, breathing, with dust turning in them.
        // A ratio, not atan(y, x): two-argument atan has a visible seam at 45° on some GPUs.
        float a = (uv.x - lightP.x) / (lightP.y - uv.y + 0.15);
        float shafts = pow(vnoise(vec2(a*6.0 + DSEED, t*0.12)), 2.2) * smoothstep(-0.55, 0.45, uv.y);
        col += mix(haze, vec3(1.0, 0.96, 0.85), 0.5) * shafts * (0.20 + breath*0.10);
        vec2 dp = uv*24.0 + vec2(t*0.4, -t*0.25);
        vec2 did = floor(dp);
        float dh = hash21(did + DSEED);
        float mote = smoothstep(0.12, 0.0, length(fract(dp) - 0.5 - 0.3*(vec2(hash21(did+1.3), hash21(did+2.9))-0.5)))*step(0.82, dh);
        col += vec3(1.0, 0.96, 0.86) * mote * shafts * 1.2;
      } else {
        // Ground fog drifting between the far and near wood, thicker on the exhale.
        float fog = fbm(vec2(uv.x*1.4 - t*0.12, uv.y*4.0 + DSEED));
        float band = smoothstep(0.25, -0.05, uv.y + 0.15) * smoothstep(-0.65, -0.3, uv.y);
        col = mix(col, mix(PAL3, PAL4, 0.3)*0.55, band*fog*(0.40 + (1.0 - breath)*0.15));
      }
    }
    if(k == 2 && NIGHT > 0.5){
      // Fireflies: each one swells and fades over ~20-40 s and drifts — glow, never blink.
      for(int i=0; i<12; i++){
        float fi = float(i) + DSEED;
        vec2 fp = vec2((hash11(fi*3.7) - 0.5)*2.0*halfW*0.9 + sin(t*0.9 + fi)*0.05,
                       -0.38 + hash11(fi*5.1)*0.40 + sin(t*0.6 + fi*2.0)*0.03);
        float life = 0.5 + 0.5*sin(iTime*(0.15 + 0.08*hash11(fi*1.3)) + fi*6.28);
        life = life*life*life;
        float r = length(uv - fp);
        vec3 fc = mix(vec3(0.78, 0.92, 0.45), ACCENT, 0.3);
        col += fc * (exp(-r*r/0.00004)*0.9 + exp(-r*r/0.0012)*0.18) * life;
      }
    }
  }

  // ── The canopy overhead ──
  // Big clumps from low noise, leaves from high: the edge breaks up into foliage rather than cloud.
  vec2 cq = uv + vec2(0.0, t*0.004);
  float cn = fbm(cq*vec2(2.4, 3.0) + DSEED) + 0.30*fbm(cq*vec2(11.0, 13.0) - DSEED) + 0.12*vnoise(cq*48.0);
  float cfield = cn + (uv.y - 0.30)*1.5;
  float canopy = smoothstep(0.66, 0.74, cfield);
  float lit = fbm(cq*vec2(16.0, 18.0) + 3.0);
  vec3 cc = NIGHT < 0.5 ? leaf*(0.35 + 0.55*lit) : PAL0*(0.45 + 0.35*lit);
  // Light through the thinning edge.
  cc += (NIGHT < 0.5 ? haze*0.30 : PAL3*0.07) * smoothstep(0.80, 0.68, cfield);
  col = mix(col, cc, canopy);

  col *= vignette(uv) * voice(iBass, 0.10);
  col *= voice(iMid, 0.08);
  col += (NIGHT < 0.5 ? haze : PAL4) * bloomAt(uv, lightP, bloom, depth) * 0.3;
  o = vec4(safe(col, calm, depth), 1.0);
}`;

// ── Golden Hour Pond ─────────────────────────────────────────────────────────
//
// Eye-height over still water at the last hour of sun. The camera is a real ray: water is a plane
// with Fresnel between a pond-dark body and the reflected sky, a slow ripple field whose detail
// fades with distance (no shimmer far off), and the sun's road lying in an open lane. Lily pads
// are waxy discs on a jittered world grid with a notch, radial veins, a wine-red upturned rim that
// glows when the sun stands behind it, and shade on the water at their edges. Water lilies are
// built from tapered petals in two rings, drawn back-to-front so the cup reads, lit THROUGH from
// behind. Anamorphic streak, motes and still grain finish it. Nothing moves faster than drift.

const POND = `
const float FL = 1.6;
const float EYE = 0.9;
const float CELL = 1.25;
vec3 SUN;
float PITCH;

vec3 camRay(vec2 uv){
  vec3 d = normalize(vec3(uv, FL));
  float c = cos(PITCH), s = sin(PITCH);
  return vec3(d.x, d.y*c - d.z*s, d.y*s + d.z*c);
}
/** World point → (screen uv, camera depth). The inverse of camRay's tilt. */
vec3 project(vec3 P){
  vec3 q = P - vec3(0.0, EYE, 0.0);
  float c = cos(PITCH), s = sin(PITCH);
  float y = q.y*c + q.z*s;
  float z = -q.y*s + q.z*c;
  return vec3(vec2(q.x, y)*FL/z, z);
}

/** Golden-hour sky: amber at the horizon climbing to a cool, device-tinted blue; thin backlit stratus. */
vec3 skyCol(vec3 d, bool disc){
  float e = max(d.y, 0.0);
  vec3 upper = mix(vec3(0.34, 0.45, 0.66), PAL3, 0.28);
  vec3 low = vec3(1.0, 0.54, 0.30);
  vec3 mid = vec3(0.96, 0.64, 0.52);
  vec3 c = mix(low, mid, smoothstep(0.0, 0.10, e));
  c = mix(c, upper, pow(smoothstep(0.06, 0.55, e), 0.8));
  float sd = max(dot(d, SUN), 0.0);
  c += vec3(1.0, 0.50, 0.30) * (pow(sd, 5.0)*0.35 + pow(sd, 40.0)*0.55 + pow(sd, 400.0)*0.6);
  if(disc) c += vec3(1.0, 0.93, 0.76) * (smoothstep(0.99988, 0.99994, sd)*2.6 + pow(sd, 3000.0)*0.8);
  vec2 cp = d.xz/(e + 0.07);
  float cl = fbm(cp*vec2(0.30, 1.30) + vec2(iTime*0.002, 0.0) + DSEED);
  float cm = smoothstep(0.52, 0.80, cl) * smoothstep(0.015, 0.10, e) * smoothstep(0.55, 0.12, e);
  c = mix(c, mix(vec3(0.96, 0.56, 0.42), vec3(1.0, 0.88, 0.66), pow(sd, 10.0)), cm*0.6);
  return c;
}

/** The far shore: a treeline on the horizon, backlit, its tops rimmed with sun. */
vec3 withShore(vec3 c, vec3 d){
  float x = d.x/max(d.z, 0.05);
  float h = 0.008 + 0.022*fbm(vec2(x*2.6 + DSEED, 1.7)) + 0.012*pow(vnoise(vec2(x*30.0, DSEED)), 2.0) + 0.007*pow(vnoise(vec2(x*95.0, 3.0)), 3.0);
  float y = abs(d.y);
  float m = smoothstep(h + 0.0008, h - 0.0008, y);
  float sd = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(SUN.x, 0.0, SUN.z))), 0.0);
  vec3 tree = mix(vec3(0.06, 0.06, 0.04), vec3(0.85, 0.50, 0.26), 0.26);       // silhouette in haze
  tree += vec3(1.0, 0.62, 0.26) * pow(sd, 30.0) * smoothstep(h - 0.004, h, y) * 0.9;  // rim of sun
  tree += vec3(1.0, 0.70, 0.40) * pow(sd, 6.0) * 0.12;
  return mix(c, tree, m);
}
vec3 world(vec3 d, bool disc){ return withShore(skyCol(d, disc), d); }

float waveH(vec2 p, float wt){
  float h = sin(dot(p, vec2(0.8, 0.6))*3.0 + wt*1.1)*0.5;
  h += sin(dot(p, vec2(-0.7, 0.7))*4.3 + wt*1.4)*0.35;
  h += sin(dot(p, vec2(0.2, -1.0))*6.1 + wt*1.9)*0.2;
  h += (vnoise(p*2.2 + vec2(wt*0.3, -wt*0.2)) - 0.5)*1.2;
  return h;
}

/** Floating flowers. Each one also gets a pad of its own beneath it. */
vec2 flowerXZ(int i){
  vec2 b = i == 0 ? vec2(-0.55, 2.9) : i == 1 ? vec2(0.95, 4.1) : i == 2 ? vec2(-1.75, 5.5) : i == 3 ? vec2(2.3, 7.4) : vec2(-0.2, 9.6);
  float fi = float(i);
  b.x += (hash11(fi*7.1 + DSEED) - 0.5)*0.5;
  return b + 0.07*vec2(sin(iTime*0.021 + fi*2.0), cos(iTime*0.017 + fi*3.0));
}

/** Pad coverage at a water point: mask, offset from its centre, radius, and distance to the nearest edge. */
float pads(vec2 xz, float aa, out vec2 off, out float rad, out float edge, out float pid){
  float best = 0.0; edge = 9.0; off = vec2(0.0); rad = 1.0; pid = 0.0;
  vec2 cell = floor(xz/CELL);
  float lane = SUN.x/SUN.z;
  for(int j=-1; j<=1; j++) for(int i=-1; i<=1; i++){
    vec2 id = cell + vec2(float(i), float(j));
    float h = hash21(id + DSEED);
    float cluster = fbm(id*0.23 + DSEED*0.3);
    vec2 c = (id + 0.5 + (vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5)*0.7)*CELL;
    // An open lane of water toward the sun, so the light has a road to lie on.
    float open = mix(1.0, smoothstep(0.7, 2.4, abs(c.x - c.y*lane)), smoothstep(3.0, 7.0, c.y));
    float present = step(h, (0.22 + 0.62*smoothstep(0.35, 0.62, cluster))*open);
    if(present < 0.5 || c.y < 0.6) continue;
    c += 0.06*vec2(sin(iTime*0.020 + h*40.0), cos(iTime*0.016 + h*30.0));
    float r = CELL*(0.24 + 0.16*hash21(id + 11.3));
    vec2 o = xz - c;
    vec2 l = rot2(o, h*6.2832 + 0.05*sin(iTime*0.01 + h*9.0));
    float d = length(o);
    float notch = smoothstep(aa, -aa, abs(l.y) - l.x*0.13 - 0.003) * step(0.0, l.x);
    float m = smoothstep(r + aa, r - aa, d) * (1.0 - notch);
    edge = min(edge, d - r);
    if(m > best){ best = m; off = o; rad = r; pid = h; }
  }
  for(int k=0; k<5; k++){
    vec2 c = flowerXZ(k);
    vec2 o = xz - c;
    float r = 0.40;
    vec2 l = rot2(o, float(k)*1.9 + DSEED);
    float d = length(o);
    float notch = smoothstep(aa, -aa, abs(l.y) - l.x*0.13 - 0.003) * step(0.0, l.x);
    float m = smoothstep(r + aa, r - aa, d) * (1.0 - notch);
    edge = min(edge, d - r);
    if(m > best){ best = m; off = o; rad = r; pid = float(k)*0.137 + 0.05; }
  }
  return best;
}

/** One petal: a tapered blade from the flower's heart to its tip, lit through from behind. */
void petal(inout vec3 col, vec2 uv, vec3 cen, float a, float L, float el, float W, float back, float aa){
  vec3 base = cen + vec3(cos(a)*0.015, 0.03, sin(a)*0.015);
  vec3 tip = cen + vec3(cos(a)*L*cos(el), 0.03 + L*sin(el), sin(a)*L*cos(el));
  vec3 A = project(base), B = project(tip);
  float w0 = W*FL/A.z;
  vec2 pa = uv - A.xy, ba = B.xy - A.xy;
  float h = clamp(dot(pa, ba)/max(dot(ba, ba), 1e-6), 0.0, 1.0);
  float dist = length(pa - ba*h);
  float w = w0*(1.7*pow(h, 0.42)*pow(1.0 - h, 0.6) + 0.05);
  float m = smoothstep(w + aa, w - aa, dist);
  if(m <= 0.0) return;
  float across = clamp(dist/max(w, 1e-5), 0.0, 1.0);
  vec3 c = mix(vec3(0.97, 0.94, 0.91), vec3(0.95, 0.62, 0.74), smoothstep(0.30, 1.0, h)*0.8);
  c *= 0.80 + 0.20*(1.0 - across*across);                       // the petal's curve
  c *= 1.0 - 0.05*abs(sin(across*15.0));                         // fine veins along its length
  c *= 0.62 + 0.38*smoothstep(0.0, 0.35, h);                     // shade deep in the cup
  vec3 glow = vec3(1.0, 0.76, 0.42);
  c = mix(c, c*vec3(1.04, 0.86, 0.66) + glow*0.22, 0.25 + 0.45*back);   // sun through the petal
  c += glow * smoothstep(0.55, 1.0, across) * (0.18 + 0.35*back);         // backlit edge
  col = mix(col, c, m);
}

void flower(inout vec3 col, vec2 uv, vec3 cen, float seed, float aa){
  vec3 P = project(cen);
  float s = 0.34*FL/P.z;
  if(length(uv - P.xy) > s*1.25 || P.z < 0.2) return;
  float rot = seed*6.2832;
  // Back petals first, then the heart, then the front: the cup reads as a solid.
  for(int pass=0; pass<2; pass++){
    for(int i=0; i<9; i++){
      float a = rot + float(i)*0.6981;
      float back = step(0.0, sin(a));
      if(float(pass) != 1.0 - back) continue;
      petal(col, uv, cen, a, 0.23, 0.30, 0.060, back, aa);
    }
    for(int i=0; i<7; i++){
      float a = rot + 0.45 + float(i)*0.8976;
      float back = step(0.0, sin(a));
      if(float(pass) != 1.0 - back) continue;
      petal(col, uv, cen, a, 0.15, 0.85, 0.050, back, aa);
    }
    if(pass == 0){
      vec3 S = project(cen + vec3(0.0, 0.06, 0.0));
      float rs = 0.050*FL/S.z;
      float sinE = clamp(EYE/length(cen.xz + vec2(0.0, 0.01)), 0.15, 1.0);
      vec2 q = (uv - S.xy)/vec2(rs, rs*max(sinE, 0.45));
      float r = length(q);
      float m = smoothstep(1.0 + aa*30.0, 1.0 - aa*30.0, r);
      vec3 sc = mix(vec3(1.0, 0.80, 0.26), vec3(0.95, 0.56, 0.12), smoothstep(0.0, 1.0, r));
      sc *= 0.85 + 0.3*vnoise(q*6.0 + seed*20.0);
      col = mix(col, sc, m);
    }
  }
}

void mainImage(out vec4 o, in vec2 C){
  vec2 R = iResolution.xy;
  vec2 uv = (C - 0.5*R)/R.y;
  float breath = iParam0, depth = iParam1, calm = iParam2, bloom = iParam3;
  PITCH = 0.15 + 0.06*DHORIZON;
  SUN = normalize(vec3(DLIGHTX*0.35, 0.075, 1.0));
  float wt = iTime*pace(depth)*2.0;               // the ripple clock obeys the motion budget

  vec3 d = camRay(uv);
  vec3 col;
  if(d.y >= 0.0){
    col = world(d, true);
  } else {
    float t = EYE / -d.y;
    vec3 P = vec3(0.0, EYE, 0.0) + d*t;
    float px = t/(FL*R.y);                                  // one pixel, in metres, here
    float aa = px*(0.8/max(-d.y, 0.06)) + abs(t - 4.5)*0.004; // + a little depth of field
    // Water: slow ripples whose detail fades with distance, then Fresnel between sky and pond.
    float amp = 0.022/(1.0 + 0.30*t);
    float e = 0.04;
    float h0 = waveH(P.xz, wt), hx = waveH(P.xz + vec2(e, 0.0), wt), hz = waveH(P.xz + vec2(0.0, e), wt);
    vec3 n = normalize(vec3(-(hx - h0)/e*amp, 1.0, -(hz - h0)/e*amp));
    vec3 r = reflect(d, n); r.y = abs(r.y);
    float F = 0.02 + 0.98*pow(1.0 - max(dot(-d, n), 0.0), 5.0);
    vec3 body = mix(vec3(0.05, 0.065, 0.035), vec3(0.34, 0.20, 0.07), 0.30);
    vec3 refl = world(r, false);
    col = mix(body, refl, F);
    col += vec3(1.0, 0.72, 0.48) * pow(max(dot(r, SUN), 0.0), 120.0) * 1.0 + vec3(1.0, 0.62, 0.28) * pow(max(dot(r, SUN), 0.0), 12.0) * 0.18;   // the sun's road
    // Pads.
    vec2 off; float rad, edge, pid;
    float pm = pads(P.xz, aa, off, rad, edge, pid) * smoothstep(34.0, 16.0, t);
    col *= edge < 0.0 ? 0.82 : mix(0.62, 1.0, smoothstep(0.0, 0.16 + aa, edge));  // shade at pad edges (and in notches)
    if(pm > 0.0){
      float dd = length(off);
      float mott = fbm(off*7.0 + pid*50.0);
      vec3 pc = mix(vec3(0.07, 0.17, 0.04), vec3(0.17, 0.29, 0.07), mott);
      pc = mix(pc, PAL2*0.45, 0.08);
      // Radial veins, from a diamond angle (no atan seam).
      vec2 dir = off/max(dd, 1e-4);
      float pa = dir.y/(abs(dir.x) + abs(dir.y));
      float ang = dir.x < 0.0 ? 2.0 - pa : (dir.y < 0.0 ? 4.0 + pa : pa);
      pc *= 1.0 - 0.10*smoothstep(0.90, 1.0, abs(sin(ang*3.14159*4.5)))*smoothstep(0.1, 0.6, dd/rad);
      // Low sun: flat leaves take the sky from above and only a little direct light.
      vec3 lit = pc*(vec3(0.55, 0.62, 0.72)*0.8 + vec3(1.0, 0.72, 0.42)*0.55);
      vec3 pn = normalize(vec3(-off.x*0.10, 1.0, -off.y*0.10) + vec3(mott - 0.5)*0.05);
      vec3 rp = reflect(d, pn);
      float Fp = 0.04 + 0.6*pow(1.0 - max(dot(-d, pn), 0.0), 5.0);
      lit = mix(lit, withShore(skyCol(rp, false), rp)*0.75, Fp*0.8);          // waxy sheen
      lit += vec3(1.0, 0.80, 0.50) * pow(max(dot(rp, SUN), 0.0), 50.0) * 0.5;
      // The upturned rim, wine-red, glowing where the sun stands behind it.
      float rim = smoothstep(rad*0.86, rad*0.99, dd);
      float toSun = max(dot(dir, normalize(SUN.xz)), 0.0);
      lit = mix(lit, vec3(0.32, 0.10, 0.06), rim*0.6);
      lit += vec3(1.0, 0.50, 0.16) * rim * pow(toSun, 2.0) * 0.55;
      col = mix(col, lit, pm);
    }
    col = mix(col, vec3(1.0, 0.76, 0.50)*0.85, smoothstep(14.0, 60.0, t)*0.35);  // air over the far water
  }

  // Flowers, far to near, so the nearer ones sit in front.
  float aaF = 1.4/R.y;
  for(int k=4; k>=0; k--){
    vec2 f = flowerXZ(k);
    flower(col, uv, vec3(f.x, 0.0, f.y), hash11(float(k)*3.3 + DSEED), aaF + abs(f.y - 4.5)*0.0006);
  }

  // Cinematic light: an anamorphic streak through the sun, motes turning in the light.
  vec2 sunS = project(vec3(0.0, EYE, 0.0) + SUN*1000.0).xy;
  col += vec3(1.0, 0.72, 0.40) * exp(-abs(uv.y - sunS.y)*110.0) * exp(-abs(uv.x - sunS.x)*1.1) * 0.16;
  col += vec3(1.0, 0.70, 0.38) * exp(-length(uv - sunS)*2.2) * 0.10;
  for(int i=0; i<18; i++){
    float fi = float(i) + DSEED;
    vec2 mp = vec2((hash11(fi*3.7) - 0.5)*1.9, fract(hash11(fi*5.3) + iTime*0.004*(0.5 + hash11(fi))) - 0.55);
    mp.x += sin(iTime*0.05 + fi)*0.04;
    float rr = length(uv - mp);
    float lightHere = exp(-length(mp - sunS)*1.6);
    col += vec3(1.0, 0.85, 0.6) * (exp(-rr*rr/0.000012)*0.55 + exp(-rr*rr/0.0004)*0.06) * lightHere;
  }

  col *= 0.93 + breath*0.09;
  col *= vignette(uv) * voice(iBass, 0.08);
  col += vec3(1.0, 0.80, 0.55) * bloomAt(uv, sunS, bloom, depth) * 0.3;
  col = col/(1.0 + col*0.18);                                  // soft film shoulder
  col += (hash21(C) - 0.5)*0.012;                              // still grain, never flickering
  // Golden hour survives the gates: pre-saturate by about what safe() will take back, a little
  // less as depth rises, so the scene cools on its own as the session goes down.
  float g = dot(col, vec3(0.299, 0.587, 0.114));
  float warmth = clamp((col.r - col.b)*1.6 + 0.15, 0.0, 1.0);
  float pull = clamp((0.10 + calm*0.10 + depth*0.14) + warmth*(0.30 + depth*0.34), 0.0, 0.8);
  float keep = mix(0.95, 0.60, depth);
  col = clamp(vec3(g) + (col - g)*min(keep/(1.0 - pull), 2.6), 0.0, 1.0);
  o = vec4(safe(col, calm, depth), 1.0);
}
`;

// ── Sakura Road (Kyoto Yasaka-dōri / Higashiyama Cherry Blossom Lane) ────────
//
// A photorealistic, cinematic Kyoto cobblestone lane climbing gently toward the five-story
// Yasaka Pagoda (Gojū-no-tō), lined with traditional Machiya cedar-and-plaster townhouses,
// sweeping concave kawara clay-tile roofs, warm backlit shōji screens, hanging chōchin &
// roofed andon path lanterns, weeping Somei-Yoshino cherry trees with lacy backlit blossom
// boughs, wet granite reflections, fallen petal drifts, and wind-blown notched sakura petals.
// 100% procedural GLSL code with zero textures or models, obeying all sanctuary gates.

const SAKURA = `
const float S_EYE   = 1.68;
const float S_FL    = 1.48;
const float S_SLOPE = 0.030;
const float S_PITCH = 0.042; // gentle upward gaze along the climbing Kyoto lane toward the pagoda

float sRoadX(float z){
  float dir = DLIGHTX >= 0.0 ? 1.0 : -1.0;
  return 0.36*sin(z*0.044 + 0.12) + 0.85*smoothstep(16.0, 56.0, z)*dir;
}

float sRoadY(float z){
  return S_SLOPE * z;
}

/** Ray rotated gently UPWARD by S_PITCH to frame the rising lane, eaves, blossoms & pagoda. */
vec3 sCamRay(vec2 uv){
  float c = cos(S_PITCH), s = sin(S_PITCH);
  vec3 r = normalize(vec3(uv.x, uv.y, S_FL));
  return vec3(r.x, r.y*c + r.z*s, -r.y*s + r.z*c);
}

/** Exact inverse projection of world point P into (screen uv, camera-space z). */
vec3 sProject(vec3 P){
  vec3 v = P - vec3(0.0, S_EYE, 0.0);
  float c = cos(S_PITCH), s = sin(S_PITCH);
  float yc =  v.y*c - v.z*s;
  float zc =  v.y*s + v.z*c;
  return vec3(vec2(v.x, yc) * S_FL / max(zc, 0.05), zc);
}

/** Smooth minimum for organic gnarled cherry trunks and forked limbs. */
float smin(float a, float b, float k){
  float h = clamp(0.5 + 0.5*(b - a)/k, 0.0, 1.0);
  return mix(b, a, h) - k*h*(1.0 - h);
}

/** Distance from 3D point p to tapered segment a..b with radii ra..rb. */
float sdCapTaper(vec3 p, vec3 a, vec3 b, float ra, float rb){
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba)/max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba*h) - mix(ra, rb, h);
}

/** Analytic Nyquist-filtered strip mask using ray footprint (zero Moiré & zero quad-derivative glitches!). */
float aaStrip(float x, float halfW, float filterW){
  float w = clamp(filterW, 0.012, 0.55);
  float d = abs(fract(x) - 0.5);
  float s = smoothstep(halfW + w, halfW - w, d);
  return mix(s, clamp(halfW * 2.0, 0.0, 1.0), smoothstep(0.26, 0.52, w));
}

/** Iconic 5-story Kyoto Yasaka Pagoda (Gojū-no-tō) rising cleanly above the hillside roofline. */
vec3 pagodaField(vec2 azEl, vec2 base, float scale){
  vec2 q = (azEl - base)/scale;
  if(q.y < -0.02 || q.y > 1.32 || abs(q.x) > 0.34) return vec3(0.0);
  float body = 0.0;
  float roofMask = 0.0;
  float lit = 0.0;
  float y = 0.0;
  for(int t=0; t<5; t++){
    float ft = float(t);
    float wCore = mix(0.115, 0.054, ft/4.0);
    float wRoof = mix(0.258, 0.136, ft/4.0);
    float hCore = mix(0.110, 0.072, ft/4.0);
    float hRoof = mix(0.068, 0.048, ft/4.0);
    float inCore = smoothstep(0.0035, -0.0035, abs(q.x) - wCore)
                 * smoothstep(0.0035, -0.0035, y - q.y)
                 * smoothstep(0.0035, -0.0035, q.y - (y + hCore));
    body = max(body, inCore);
    // Warm shōji lattice glow band inside each story
    float win = smoothstep(0.003, -0.003, abs(q.x) - wCore*0.46)
              * smoothstep(0.003, -0.003, abs(q.y - (y + hCore*0.48)) - hCore*0.17);
    lit = max(lit, win * (0.50 + 0.50*step(0.20, hash11(ft*7.3 + DSEED))));
    // Sweeping concave Japanese sori tiled eaves with gracefully upturned corners
    float nx = clamp(abs(q.x)/max(wRoof, 0.01), 0.0, 1.0);
    float tipUp = 0.028*pow(nx, 2.4);
    float roofBot = y + hCore*0.84 + tipUp;
    float roofTop = y + hCore + hRoof*(1.0 - pow(nx, 0.80)) + tipUp*0.85;
    float inRoof = smoothstep(0.0035, -0.0035, abs(q.x) - wRoof)
                 * smoothstep(0.003, -0.003, roofBot - q.y)
                 * smoothstep(0.003, -0.003, q.y - roofTop);
    body = max(body, inRoof);
    roofMask = max(roofMask, inRoof);
    y += hCore + hRoof*0.56;
  }
  // Slender bronze sōrin spire finial with ornate water-flame rings
  float uSp = clamp((q.y - y)/0.25, 0.0, 1.0);
  float spire = smoothstep(0.003, -0.003, abs(q.x) - mix(0.015, 0.0025, uSp))
              * smoothstep(0.003, -0.003, y - q.y)
              * smoothstep(0.003, -0.003, q.y - (y + 0.25));
  body = max(body, spire);
  return vec3(body, lit, roofMask);
}

/** Kyoto spring cerulean-and-apricot sky or starry twilight, misty Higashiyama hills & Yasaka Pagoda. */
vec3 sakuraSky(vec3 rd, vec2 uv, vec3 sunDir, float breath, float t){
  float y = max(rd.y, 0.0);
  vec3 haze, sky;
  if(NIGHT < 0.5){
    // Serene luminous Kyoto spring afternoon: cerulean zenith -> pastel sky -> warm peach-blush horizon
    vec3 zen = mix(vec3(0.20, 0.48, 0.84), PAL3*1.1, 0.08);
    vec3 mid = vec3(0.56, 0.74, 0.92);
    haze = vec3(1.00, 0.87, 0.80);
    sky = mix(haze, mid, smoothstep(0.0, 0.22, y));
    sky = mix(sky, zen, smoothstep(0.14, 0.68, y));
    // Soft backlit spring cirrus veils drifting lazily across the blue sky
    if(y > 0.02){
      vec2 cu = rd.xz / (y + 0.16) * 0.40 + vec2(t*0.035, 0.0);
      float cl = smoothstep(0.46, 0.82, fbm(cu*vec2(1.4, 2.2) + DSEED));
      sky = mix(sky, vec3(1.0, 0.95, 0.92), cl*0.44*smoothstep(0.02, 0.20, y));
    }
    float sd = max(dot(rd, sunDir), 0.0);
    sky += vec3(1.0, 0.84, 0.62) * (pow(sd, 7.0)*0.22 + pow(sd, 70.0)*0.42 + pow(sd, 520.0)*0.55);
  } else {
    // Deep serene Kyoto twilight indigo-blue sky with silver moon halo & delicate stars
    vec3 zen = mix(vec3(0.025, 0.042, 0.125), PAL0*0.8, 0.18);
    vec3 mid = vec3(0.085, 0.115, 0.26);
    haze = mix(vec3(0.19, 0.15, 0.29), PAL2*0.38, 0.24);
    sky = mix(haze, mid, smoothstep(0.0, 0.22, y));
    sky = mix(sky, zen, smoothstep(0.16, 0.62, y));
    if(y > 0.03){
      vec2 cu = rd.xz / (y + 0.18) * 0.36 + vec2(t*0.025, 0.0);
      float cl = smoothstep(0.50, 0.82, fbm(cu*vec2(1.3, 2.0) + DSEED));
      sky = mix(sky, vec3(0.24, 0.28, 0.46), cl*0.28*smoothstep(0.03, 0.24, y));
    }
    float md = max(dot(rd, sunDir), 0.0);
    sky += vec3(0.84, 0.90, 1.0) * (pow(md, 14.0)*0.12 + pow(md, 160.0)*0.30 + smoothstep(0.9985, 0.9994, md)*0.95);
    vec2 sg = (rd.xz / (y + 0.28)) * 58.0;
    vec2 sid = floor(sg);
    float sh = hash21(sid + DSEED*2.1);
    sky += vec3(0.86, 0.91, 1.0) * step(0.991, sh) * smoothstep(0.15, 0.0, length(fract(sg) - 0.5)) * smoothstep(0.08, 0.34, y) * 0.65;
  }

  // Layered misty Higashiyama mountains + lush cedar-and-sakura hillside grounding the street crest
  float az = rd.x / max(rd.z, 0.2);
  float m1 = 0.135 + 0.075*ridged(vec2(az*1.8 + DSEED*0.7, 1.3)) + 0.025*sin(az*2.4);
  float m2 = 0.078 + 0.048*ridged(vec2(az*2.8 - DSEED*0.4, 4.1)) + 0.014*vnoise(vec2(az*28.0, DSEED));
  vec3 cFar  = NIGHT < 0.5 ? mix(vec3(0.38, 0.48, 0.68), haze, 0.46) : mix(vec3(0.06, 0.08, 0.18), haze, 0.42);
  vec3 cNear = NIGHT < 0.5 ? mix(vec3(0.22, 0.31, 0.38), haze, 0.34) : mix(vec3(0.035, 0.05, 0.11), haze, 0.28);
  sky = mix(sky, cFar,  smoothstep(m1 + 0.008, m1 - 0.008, rd.y));
  sky = mix(sky, cNear, smoothstep(m2 + 0.006, m2 - 0.006, rd.y));

  // Iconic 5-story Yasaka Pagoda rising gracefully out of the misty hillside trees above the lane!
  float pDir = DLIGHTX >= 0.0 ? 1.0 : -1.0;
  vec3 pag = pagodaField(vec2(az, rd.y), vec2(0.025*pDir, 0.018), 0.255);
  if(pag.x > 0.001){
    vec3 pBase = NIGHT < 0.5 ? vec3(0.18, 0.16, 0.22) : vec3(0.042, 0.045, 0.095);
    vec3 pRoof = NIGHT < 0.5 ? vec3(0.24, 0.28, 0.38) : vec3(0.075, 0.09, 0.17);
    vec3 pCol = mix(pBase, pRoof, pag.z*0.75);
    pCol += (NIGHT < 0.5 ? vec3(1.0, 0.84, 0.66)*0.20 : vec3(1.0, 0.66, 0.28)*0.18) * pag.z;
    pCol = mix(pCol, haze, NIGHT < 0.5 ? 0.32 : 0.22);
    pCol += vec3(1.0, 0.76, 0.38) * pag.y * mix(0.12, 0.98, NIGHT) * (0.88 + breath*0.12);
    // Softly ground the base of the pagoda behind the misty cedar-and-sakura ridge
    float groundMask = smoothstep(0.022, 0.046, rd.y);
    sky = mix(sky, pCol, pag.x * groundMask);
  }

  // Distant Kyoto hillside sakura grove + cedar treeline crowning the end of the lane (in front of pagoda base!)
  float groveY = 0.038 + 0.016*fbm(vec2(az*9.0 + DSEED, 2.3));
  float groveM = smoothstep(groveY + 0.012, groveY - 0.010, rd.y);
  float gBlos = smoothstep(0.36, 0.72, fbm(vec2(az*18.0 + DSEED, rd.y*26.0)));
  vec3 gTree = NIGHT < 0.5 ? mix(vec3(0.19, 0.25, 0.30), vec3(0.96, 0.78, 0.86), gBlos*0.78)
                           : mix(vec3(0.04, 0.05, 0.10), vec3(0.42, 0.28, 0.38), gBlos*0.65);
  sky = mix(sky, mix(gTree, haze, NIGHT < 0.5 ? 0.44 : 0.28), groveM);
  return sky;
}

// ── 3D Lipschitz-Safe SDF for Kyoto Machiya Townhouses, Sweeping Roofs, Lanterns & Cherry Trunks ──

/** Evaluates one graceful cherry trunk & slender tapering upper limbs (embedded into canopy crowns). */
void evalTrunk(vec3 p, float side, float centerZ, float tIdx, inout vec2 res){
  float rx = p.x - sRoadX(p.z);
  float ly = p.y - sRoadY(p.z);
  float tz = p.z - centerZ;
  if(abs(tz) > 3.6) return;
  float th = hash21(vec2(tIdx*2.7 + 1.1, side*9.1 + DSEED));

  // Local signed coordinates with +x pointing toward this tree's curb side (ZERO rx=0 mirror seam!)
  float sx = rx * side;
  vec3 q = vec3(sx, ly, tz);

  // Low mossy granite planter border grounding the cherry tree base beside the Machiya curb
  float dBed = max(length(vec2(sx - 2.48, tz)) - 0.42, ly - 0.22);
  if(dBed < res.x) res = vec2(dBed, 1.0);

  // Slender crooked cherry trunk rising from the stone bed and tapering organically into the blossom arch
  float lean = 0.32 + 0.18*th;
  float swZ = (th - 0.5)*0.40;
  vec3 p0 = vec3(2.48, 0.0, 0.0);
  vec3 p1 = vec3(2.48 - lean*0.45, 1.55, swZ*0.35);
  vec3 p2 = vec3(2.48 - lean*1.15, 2.85, swZ*0.70);
  // Fork A: slender overarching limb reaching gracefully toward the street arch (tapers down to 0.022!)
  vec3 p3 = vec3(1.22 + (th - 0.5)*0.25, 3.85 + th*0.25, swZ + 0.45);
  // Fork B: outer high bough ascending over the kawara eaves
  vec3 p4 = vec3(2.05, 4.15 + th*0.20, swZ - 0.55);

  float dTr = sdCapTaper(q, p0, p1, 0.175, 0.135);
  dTr = smin(dTr, sdCapTaper(q, p1, p2, 0.135, 0.100), 0.14);
  dTr = smin(dTr, sdCapTaper(q, p2, p3, 0.095, 0.022), 0.12);
  dTr = smin(dTr, sdCapTaper(q, p2, p4, 0.088, 0.020), 0.12);
  dTr += 0.010*sin(ly*7.5 + tz*5.5 + tIdx);
  if(dTr < res.x) res = vec2(dTr, 4.0);
}

/** Returns vec2(signedDist, matId): 1=wall/stone, 2=kawara roof, 3=lantern, 4=cherry trunk. */
vec2 mapSakuraStreet(vec3 p){
  float rx = p.x - sRoadX(p.z);
  float ly = p.y - sRoadY(p.z);
  float ax = abs(rx);
  float side = rx >= 0.0 ? 1.0 : -1.0;

  // Smooth continuous Machiya street wall alignment (Lipschitz-safe: zero roof slicing!)
  float wallX = 2.94 + 0.08*sin(p.z*0.36 + side*1.3);
  float h1 = 2.68 + 0.07*sin(p.z*0.42 + side*2.1);
  float h2 = 5.45 + 0.24*sin(p.z*0.29 + side*0.9);

  float bayLen = 5.2;
  float bay = floor(p.z / bayLen);
  float bz = mod(p.z, bayLen) - bayLen*0.5;
  float bh2 = hash21(vec2(bay*1.7 + 3.1, side*5.3 + DSEED));

  // 1. Main Machiya townhouse facade wall + raised granite side curb + vertical cedar pillars
  float dWall = max(wallX - ax, ly - (h2 + 0.55));
  float dPost = max(wallX - 0.09 - ax, max(abs(abs(bz) - bayLen*0.5) - 0.11, ly - h2));
  dWall = min(dWall, dPost);
  float dCurb = max(2.26 - ax, ly - 0.11);
  dWall = min(dWall, dCurb);
  vec2 res = vec2(dWall, 1.0);

  // 2. 1F Overhanging curved hisashi rain-eave roof (Lipschitz-safe slope normalization)
  float e1Outer = wallX - 0.78;
  float u1 = clamp((ax - e1Outer) / 0.90, 0.0, 1.0);
  float y1Curve = h1 + 0.04 + 0.56*pow(u1, 1.38);
  float slope1 = 0.86 * pow(max(u1, 0.02), 0.38);
  float dHisashiY = (abs(ly - y1Curve) - 0.095) / sqrt(1.0 + slope1*slope1);
  float dHisashi = max(max(e1Outer - ax, ax - (wallX + 0.18)), dHisashiY);
  if(dHisashi < res.x) res = vec2(dHisashi, 2.0);

  // 3. 2F Grand sweeping kawara tiled gable roof
  float e2Outer = wallX - 0.98;
  float u2 = clamp((ax - e2Outer) / 2.25, 0.0, 1.0);
  float y2Curve = h2 + 0.04 + 1.72*pow(u2, 1.28);
  float slope2 = 0.98 * pow(max(u2, 0.02), 0.28);
  float dRoof2Y = (abs(ly - y2Curve) - 0.16) / sqrt(1.0 + slope2*slope2);
  float dRoof2 = max(e2Outer - ax, dRoof2Y);
  if(dRoof2 < res.x) res = vec2(dRoof2, 2.0);

  // 4. Hanging oval chōchin paper lanterns under 1F hisashi eave + roofed cedar andon path lanterns
  if(p.z > 2.2 && p.z < 48.0){
    vec3 lp = vec3(ax - (wallX - 0.44), ly - (h1 - 0.34), bz - (bh2 - 0.5)*0.85);
    float dLan = (length(lp * vec3(1.0, 0.72, 1.0)) - 0.155) * 0.85;
    if(dLan < res.x) res = vec2(dLan, 3.0);

    // Traditional low cedar-and-washi andon street lantern with small hipped cap roof (every other bay)
    if(mod(bay + (side > 0.0 ? 0.0 : 1.0), 2.0) < 0.5){
      vec3 ap = vec3(ax - 2.38, ly - 0.44, bz + 1.55);
      vec3 ab = abs(ap) - vec3(0.125, 0.29, 0.125);
      float dAndon = length(max(ab, 0.0)) + min(max(ab.x, max(ab.y, ab.z)), 0.0);
      if(dAndon < res.x) res = vec2(dAndon, 3.0);
      // Little pitched dark wood/tile cap roof crowning the andon lantern
      vec3 cp = vec3(ax - 2.38, ly - 0.78, bz + 1.55);
      float capW = max(0.19 - max(cp.y, 0.0)*1.1, 0.04);
      vec3 cb = abs(cp) - vec3(capW, 0.065, capW);
      float dCap = (length(max(cb, 0.0)) + min(max(cb.x, max(cb.y, cb.z)), 0.0)) * 0.8;
      if(dCap < res.x) res = vec2(dCap, 2.0);
    }
  }

  // 5. Graceful cherry trunks evaluated cleanly on each side (zero mirror seam!)
  float tSpacing = 8.8;
  for(int s=0; s<2; s++){
    float tSide = s == 0 ? -1.0 : 1.0;
    if(rx * tSide < 0.35) continue; // fast spatial cull: trunk stays near its own curb
    float zOff = tSide > 0.0 ? 0.0 : tSpacing*0.5;
    float idx = floor((p.z + zOff) / tSpacing);
    float centerZ = (idx + 0.5)*tSpacing - zOff;
    if(centerZ > 3.8 && centerZ < 48.0){
      evalTrunk(p, tSide, centerZ, idx, res);
    }
  }

  return res;
}

vec3 streetNormal(vec3 p){
  vec2 e = vec2(0.015, -0.015);
  return normalize(
    e.xyy*mapSakuraStreet(p + e.xyy).x +
    e.yyx*mapSakuraStreet(p + e.yyx).x +
    e.yxy*mapSakuraStreet(p + e.yxy).x +
    e.xxx*mapSakuraStreet(p + e.xxx).x
  );
}

/** Warm amber bounce light from the nearest hanging chōchin & path andon lanterns. */
vec3 lanternBounce(vec3 p, vec3 N, float breath){
  float rx = p.x - sRoadX(p.z);
  float ly = p.y - sRoadY(p.z);
  float bayLen = 5.2;
  float bay = floor(p.z / bayLen);
  float bz = mod(p.z, bayLen) - bayLen*0.5;
  vec3 acc = vec3(0.0);
  for(int s=0; s<2; s++){
    float side = s == 0 ? -1.0 : 1.0;
    float bh2 = hash21(vec2(bay*1.7 + 3.1, side*5.3 + DSEED));
    float wallX = 2.94 + 0.08*sin(p.z*0.36 + side*1.3);
    float h1 = 2.68 + 0.07*sin(p.z*0.42 + side*2.1);
    vec3 lp = vec3(side*(wallX - 0.44), h1 - 0.34, (bh2 - 0.5)*0.85);
    vec3 rel = lp - vec3(rx, ly, bz);
    float d2 = dot(rel, rel) + 0.18;
    float ndl = max(dot(N, normalize(rel)), 0.22);
    acc += vec3(1.0, 0.66, 0.28) * (ndl / (d2 * 1.15));
    if(mod(bay + (side > 0.0 ? 0.0 : 1.0), 2.0) < 0.5){
      vec3 ap = vec3(side*2.38, 0.44, -1.55);
      vec3 arel = ap - vec3(rx, ly, bz);
      float ad2 = dot(arel, arel) + 0.16;
      acc += vec3(1.0, 0.62, 0.24) * (max(dot(N, normalize(arel)), 0.18) / (ad2 * 1.40));
    }
  }
  return acc * mix(0.32, 1.60, NIGHT) * (0.92 + breath*0.12);
}

/** Shade Machiya facades, kawara roofs, paper lanterns & weathered cherry bark with zero-Moiré AA. */
vec3 shadeStreet(vec3 p, vec3 rd, float tm, float matId, vec3 sunDir, vec3 haze, float breath, float t){
  float rx = p.x - sRoadX(p.z);
  float ly = p.y - sRoadY(p.z);
  float ax = abs(rx);
  float side = rx >= 0.0 ? 1.0 : -1.0;
  float bayLen = 5.2;
  float bay = floor(p.z / bayLen);
  float bz = mod(p.z, bayLen) - bayLen*0.5;
  float bh = hash21(vec2(bay, side*3.7 + DSEED));
  float bh2 = hash21(vec2(bay*1.7 + 3.1, side*5.3 + DSEED));
  float h1 = 2.68 + 0.07*sin(p.z*0.42 + side*2.1);
  float h2 = 5.45 + 0.24*sin(p.z*0.29 + side*0.9);

  vec3 N = streetNormal(p);
  vec3 sunCol = NIGHT < 0.5 ? vec3(1.0, 0.86, 0.68)*1.18 : vec3(0.46, 0.54, 0.80)*0.48;
  vec3 skyAmb = NIGHT < 0.5 ? vec3(0.50, 0.62, 0.80)*0.62 : vec3(0.10, 0.13, 0.26)*0.68;
  float ndl = max(dot(N, sunDir), 0.0);
  float eaveAO = smoothstep(0.0, 0.42, abs(ly - h1)) * smoothstep(0.0, 0.48, abs(ly - h2));
  float ao = mix(0.46, 1.0, eaveAO) * smoothstep(-0.08, 0.40, ly);
  vec3 lanLight = lanternBounce(p, N, breath);

  // ── Material 3: Chōchin Hanging Paper Lantern & Clean Cedar-Framed Andon Path Lantern ──
  if(matId > 2.5 && matId < 3.5){
    if(ly < 1.0){
      // Exact local box coordinates: 4 dark cedar corner posts (min, not max!) + warm glowing washi panels!
      vec3 ap = vec3(ax - 2.38, ly - 0.44, bz + 1.55);
      float post = min(smoothstep(0.088, 0.104, abs(ap.x)), smoothstep(0.088, 0.104, abs(ap.z)));
      float cap = smoothstep(0.215, 0.245, abs(ap.y));
      float hBar = smoothstep(0.016, 0.006, abs(ap.y)) + smoothstep(0.012, 0.004, abs(abs(ap.y) - 0.11));
      float frame = clamp(post + cap + hBar*0.80, 0.0, 1.0);
      vec3 washi = mix(vec3(1.0, 0.82, 0.46), vec3(1.0, 0.60, 0.24), clamp(0.35 + ap.y*1.4, 0.0, 1.0));
      washi *= mix(0.92, 1.68, NIGHT) * (0.92 + breath*0.12);
      return mix(washi, vec3(0.09, 0.06, 0.048), frame);
    }
    float rib = smoothstep(0.84, 0.96, abs(sin(ly * 58.0)));
    float cap = smoothstep(0.135, 0.185, abs(ly - (h1 - 0.34)));
    vec3 glow = mix(vec3(1.0, 0.82, 0.48), vec3(0.96, 0.54, 0.22), 0.30 + 0.28*rib);
    glow *= mix(0.88, 1.65, NIGHT) * (0.92 + breath*0.12);
    return mix(glow, vec3(0.08, 0.055, 0.045), max(cap, rib*0.32));
  }

  // Analytic pixel footprint in world metres (grazing-angle aware, zero quad-derivative artifacts!)
  float pxWorld = tm / (S_FL * iResolution.y * max(abs(dot(rd, N)), 0.15));

  // ── Material 4: Dark Weathered Cherry Bark (Lenticels & Mossy Base) ──
  if(matId > 3.5){
    float grain = fbm(vec2(p.z*6.0, ly*4.5 + DSEED));
    float lenticel = smoothstep(0.60, 0.84, vnoise(vec2(p.z*26.0, ly*14.0)));
    float moss = smoothstep(0.75, 0.08, ly) * smoothstep(0.45, 0.78, fbm(vec2(p.z*5.0, ly*6.0)));
    vec3 bark = mix(vec3(0.11, 0.08, 0.08), vec3(0.20, 0.15, 0.15), grain);
    bark = mix(bark, vec3(0.28, 0.22, 0.21), lenticel*0.35);
    bark = mix(bark, vec3(0.13, 0.19, 0.11), moss*0.48);
    return bark*(skyAmb*ao + sunCol*ndl*0.65 + lanLight*0.58);
  }

  // ── Material 2: Smoked Kyoto Kawara Ceramic Roof Tiles + Underside Timber Rafters ──
  if(matId > 1.5 && matId < 2.5){
    if(N.y < -0.25){
      float rafter = aaStrip(p.z * 4.5, 0.26, pxWorld * 4.5);
      vec3 wood = mix(vec3(0.10, 0.065, 0.05), vec3(0.18, 0.115, 0.08), rafter);
      return wood * (skyAmb*0.55 + lanLight*0.88);
    }
    float tileRib = aaStrip(p.z * 3.0, 0.28, pxWorld * 3.0);
    float tileRow = aaStrip(ax * 3.2, 0.09, pxWorld * 3.2);
    float leading = smoothstep(0.14, 0.02, abs(ax - (ly < h1 + 1.2 ? 2.16 : 1.96)));
    float endCap = leading * tileRib;

    vec3 tile = mix(vec3(0.095, 0.11, 0.15), vec3(0.18, 0.20, 0.26), tileRib*0.80);
    tile *= 1.0 - tileRow*0.30;
    tile = mix(tile, vec3(0.55, 0.53, 0.50), endCap*0.52);
    float dust = smoothstep(0.58, 0.78, fbm(p.xz*1.8 + DSEED)) * smoothstep(0.25, 0.75, N.y);
    tile = mix(tile, NIGHT < 0.5 ? vec3(0.96, 0.78, 0.86) : vec3(0.38, 0.30, 0.46), dust*0.42);
    vec3 R = reflect(rd, normalize(N + vec3(0.0, 0.0, (tileRib - 0.5)*0.18)));
    float F = 0.05 + 0.48*pow(1.0 - max(dot(-rd, N), 0.0), 4.0);
    float spec = pow(max(dot(R, sunDir), 0.0), 34.0);
    vec3 lit = tile*(skyAmb + sunCol*ndl*0.92 + lanLight*0.50);
    lit += mix(haze, vec3(0.72, 0.84, 1.0), NIGHT < 0.5 ? 0.48 : 0.25) * F * mix(0.42, 0.16, NIGHT);
    lit += sunCol * spec * 0.38;
    return lit;
  }

  // ── Material 1: Traditional Machiya Facade (Granite Plinth, Zero-Moiré Cedar Kōshi, Shōji & Shikkui) ──
  vec3 albedo = vec3(0.14, 0.095, 0.075);
  vec3 emissive = vec3(0.0);
  if(ly < 0.32){
    float st = fbm(vec2(p.z*3.6, ly*7.5));
    albedo = mix(vec3(0.19, 0.19, 0.21), vec3(0.31, 0.31, 0.32), st);
    float pDust = smoothstep(0.55, 0.80, fbm(vec2(p.z*2.4, ax*3.5))) * smoothstep(0.4, 0.9, N.y);
    albedo = mix(albedo, vec3(0.96, 0.78, 0.85), pDust*0.48*smoothstep(24.0, 4.0, tm));
  } else if(ly < h1){
    float uBay = abs(bz) / (bayLen*0.5);
    float woodGrain = fbm(vec2(p.z*9.0, ly*2.2));
    vec3 cedar = mix(vec3(0.095, 0.064, 0.050), vec3(0.185, 0.125, 0.090), woodGrain);
    // Razor-sharp ray-footprint-filtered kōshi cedar slats + horizontal nuki bars (ZERO Moiré!)
    float slat = aaStrip(p.z * 7.6, 0.24, pxWorld * 7.6);
    float barH = aaStrip(ly * 2.1, 0.075, (tm / (S_FL * iResolution.y)) * 2.1);
    float lattice = max(slat, barH);
    float isTeahouse = step(0.34, bh);
    float inDoor = step(uBay, 0.66) * step(0.54, ly) * step(ly, h1 - 0.30);
    if(inDoor > 0.5 && isTeahouse > 0.5){
      float roomGrad = smoothstep(h1 - 0.26, 0.85, ly) * (0.86 + 0.16*vnoise(vec2(p.z*3.5, ly*3.5)));
      vec3 washi = mix(vec3(0.95, 0.80, 0.58), vec3(1.0, 0.64, 0.28), 0.32 + NIGHT*0.56) * roomGrad;
      float glowAmt = (0.44 + 0.56*bh2) * mix(0.24, 0.94, NIGHT) * (0.92 + breath*0.10);
      albedo = mix(washi, cedar, lattice);
      emissive = washi * (1.0 - lattice) * glowAmt;
    } else if(uBay < 0.34 && ly > 1.38 && ly < h1 - 0.28 && isTeahouse < 0.5){
      float slit = 1.0 - aaStrip((bz + 1.0)*1.5, 0.04, pxWorld * 1.5);
      float wave = 0.92 + 0.08*sin(p.z*5.0 + t*0.8);
      vec3 indigo = vec3(0.08, 0.12, 0.24) * wave;
      albedo = mix(cedar*0.5, indigo, slit);
    } else {
      float plank = 1.0 - aaStrip(p.z * 4.2, 0.08, pxWorld * 4.2);
      albedo = cedar * (0.76 + 0.24*plank);
    }
  } else {
    float plaster = fbm(vec2(p.z*3.2, ly*3.2 + DSEED));
    vec3 lime = mix(vec3(0.78, 0.75, 0.70), vec3(0.89, 0.86, 0.81), plaster);
    vec3 beam = vec3(0.11, 0.075, 0.058);
    float uBay = abs(bz) / (bayLen*0.5);
    float frameV = step(0.86, uBay);
    float frameH = step(abs(ly - (h1 + 0.72)), 0.08) + step(abs(ly - (h2 - 0.12)), 0.09);
    float inWin = step(uBay, 0.44) * step(h1 + 1.08, ly) * step(ly, h2 - 0.42);
    float winSlat = aaStrip(p.z * 9.0, 0.26, pxWorld * 9.0);
    albedo = mix(lime, beam, clamp(frameV + frameH, 0.0, 1.0));
    if(inWin > 0.5){
      float lit2 = step(0.50, bh2);
      vec3 wIn = mix(vec3(0.08, 0.08, 0.12), vec3(1.0, 0.68, 0.34), lit2*mix(0.16, 0.85, NIGHT));
      albedo = mix(wIn, beam, winSlat);
      emissive = vec3(1.0, 0.65, 0.28) * (1.0 - winSlat) * lit2 * mix(0.06, 0.54, NIGHT);
    }
  }

  return albedo*(skyAmb*ao + sunCol*ndl*0.82 + lanLight*0.84) + emissive;
}

/** Signed distance to a genuine notched heart-oval sakura petal silhouette. */
float sdSakuraPetal(vec2 p, float w, float h){
  p.x = abs(p.x);
  float taper = mix(0.72, 1.15, smoothstep(-h, h*0.5, p.y));
  vec2 q = vec2(p.x / max(w*taper, 0.001), p.y / max(h, 0.001));
  float d = (length(q) - 1.0) * min(w, h);
  float notch = length(p - vec2(0.0, h*0.92)) - w*0.38;
  return max(d, -notch);
}

/** Photorealistic uphill Kyoto ishidatami flagstone road with wet reflections, komorebi & fallen petals. */
vec3 shadeRoad(vec3 p, vec3 rd, vec3 sunDir, vec3 skyRefl, vec3 haze, float t, float breath){
  float rx = p.x - sRoadX(p.z);
  float ax = abs(rx);
  float z = p.z;

  float isCenter = step(ax, 1.28);
  vec2 tileScale = isCenter > 0.5 ? vec2(1.08, 0.78) : vec2(2.7, 2.3);
  vec2 gp = vec2(rx, z) * tileScale;
  float row = floor(gp.y);
  gp.x += mod(row, 2.0) * 0.5;
  vec2 id = floor(gp);
  vec2 f = fract(gp);
  float sh = hash21(id + DSEED);
  // Crisp fwidth-aware mortar seams
  float seamW = mix(0.036, 0.14, smoothstep(3.5, 34.0, z));
  float seam = smoothstep(0.0, seamW, f.x) * smoothstep(0.0, seamW, 1.0 - f.x)
             * smoothstep(0.0, seamW, f.y) * smoothstep(0.0, seamW, 1.0 - f.y);
  float rail = smoothstep(0.075, 0.01, abs(ax - 1.32)) + smoothstep(0.08, 0.01, abs(ax - 2.18));

  float micro = fbm(vec2(rx*3.8, z*3.8));
  vec3 stone = mix(vec3(0.20, 0.21, 0.245), vec3(0.35, 0.35, 0.385), sh*0.62 + micro*0.38);
  stone = mix(stone*0.50, stone, seam);
  stone = mix(stone, vec3(0.37, 0.37, 0.40), clamp(rail, 0.0, 1.0)*0.55);

  float wet = smoothstep(0.34, 0.68, fbm(vec2(rx*0.42, z*0.22) + DSEED*0.3));
  vec3 roadN = normalize(vec3((micro - 0.5)*0.070*(1.0 - wet*0.74), 1.0, -S_SLOPE + (fbm(vec2(rx*2.5, z*2.5) + 4.1) - 0.5)*0.070*(1.0 - wet*0.74)));

  // Dappled komorebi sunlight pools filtering through the blossoming cherry arch
  float canopyGap = smoothstep(0.32, 0.72, fbm(vec2(rx*0.52 + sin(t*0.45 + z*0.2)*0.16, z*0.28 - t*0.12) + DSEED));
  float dapple = mix(0.46, 1.18, canopyGap);

  vec3 sunCol = NIGHT < 0.5 ? vec3(1.0, 0.86, 0.66)*1.08*dapple : vec3(0.40, 0.48, 0.76)*0.34;
  vec3 skyAmb = NIGHT < 0.5 ? vec3(0.52, 0.64, 0.84)*0.60 : vec3(0.10, 0.12, 0.25)*0.68;
  vec3 lan = lanternBounce(p, roadN, breath);

  // Fallen pink sakura petal drifts along stone curbs + crisp individual fallen petals scattered on stone!
  float curbDrift = smoothstep(1.25, 2.26, ax) * (0.48 + 0.52*fbm(vec2(rx*1.5, z*0.9) + DSEED));
  vec2 pCell = vec2(rx, z) * 5.2;
  vec2 pId = floor(pCell);
  vec2 pF = fract(pCell) - 0.5;
  float ph = hash21(pId + 13.7 + DSEED);
  vec2 pOff = (vec2(hash21(pId + 2.1), hash21(pId + 8.9)) - 0.5)*0.55;
  float pDist = sdSakuraPetal(rot2(pF - pOff, ph*6.28), 0.10, 0.14);
  float singlePetal = smoothstep(0.03, -0.02, pDist) * step(0.48 - smoothstep(0.9, 2.2, ax)*0.32, ph) * smoothstep(20.0, 3.0, z);
  float crackPetals = (1.0 - seam) * smoothstep(0.50, 0.76, fbm(vec2(rx*2.5, z*2.5))) * 0.52;
  float petalMask = clamp(curbDrift*0.80 + singlePetal*0.92 + crackPetals, 0.0, 1.0) * smoothstep(42.0, 5.0, z);
  vec3 petalAl = mix(vec3(0.96, 0.72, 0.83), vec3(1.0, 0.91, 0.95), vnoise(vec2(rx*18.0, z*18.0)));
  vec3 baseAl = mix(stone, petalAl, petalMask*0.88);

  vec3 col = baseAl*(skyAmb + sunCol*max(dot(roadN, sunDir), 0.16) + lan*0.92);

  // Wet rainwater Fresnel reflections (cerulean sky, soft blush canopy & long golden lantern streaks!)
  vec3 R = reflect(rd, roadN);
  float F = (0.06 + 0.60*wet) * pow(1.0 - max(dot(-rd, roadN), 0.0), 3.1);
  vec3 canopyTint = NIGHT < 0.5 ? vec3(0.95, 0.78, 0.87)*0.84 : vec3(0.32, 0.24, 0.44)*0.44;
  vec3 refl = mix(skyRefl, canopyTint, smoothstep(0.45, 2.1, ax)*0.45);
  col = mix(col, refl, clamp(F*(1.0 - petalMask*0.78), 0.0, 0.66));
  col += lan * (0.36 + 0.78*wet) * (1.0 - petalMask*0.68);
  col += sunCol * pow(max(dot(R, sunDir), 0.0), 44.0) * (0.18 + 0.40*wet) * (1.0 - petalMask*0.72);
  return col;
}

// ── Photorealistic Feathered 3D-Projected Somei-Yoshino Cherry Blossom Boughs ──

/** Renders one lacy, translucent, backlit 3D-projected cherry blossom spray cluster! */
void drawBlossomCluster(
  inout vec3 col, vec2 uv, vec3 rd, vec3 worldPos, float worldRad,
  float seed, float hitZ, vec3 sunDir, vec3 haze, float t, float breath
){
  vec3 pr = sProject(worldPos);
  if(pr.z < 1.2 || pr.z > hitZ + 1.15) return; // respects 3D occlusion while covering its own trunk fork!
  float rad = worldRad * S_FL / pr.z;
  vec2 d = (uv - pr.xy) / rad;
  // Gentle meditative breeze sway of the flowering spray
  d.x += sin(t*0.65 + seed*6.2 + worldPos.z*0.25) * 0.032;
  float dd = dot(d, d);
  if(dd > 2.25) return;

  // Anisotropic weeping botanical silhouette (wider horizontally than tall, slightly drooping tips)
  vec2 q = d * vec2(0.82, 1.06 + 0.14*smoothstep(0.0, -0.8, d.y));
  float r = length(q);

  // Fast multi-scale organic botanical rosette density (zero hard clip box, crisp feathery flowers!)
  float macro  = fbm(q * 2.1 + seed * 7.3 + DSEED);
  float bunch  = vnoise(q * 5.8 - seed * 4.1 + DSEED*1.3)*0.65 + vnoise(q * 11.4 + seed * 2.7)*0.35;
  float floret = vnoise(q * 18.0 + seed * 11.7);
  float tiny   = vnoise(q * 31.0 - seed * 8.3);

  // Feathered radial field: smooth outer safety taper guarantees zero bounding-square edges!
  float shape = (1.0 - r) + (macro - 0.46)*0.54 + (bunch - 0.48)*0.28 + (floret - 0.48)*0.16 + (tiny - 0.5)*0.08;
  float alpha = smoothstep(0.02, 0.24, shape) * smoothstep(2.25, 1.35, dd);
  if(alpha < 0.002) return;

  // Real translucent Subsurface Scattering (SSS) + depth shading across the flower spray
  float thinEdge = smoothstep(0.46, 0.04, shape);
  float topLit   = clamp(0.55 + q.y*0.58 + (bunch - 0.5)*0.55, 0.0, 1.0);
  float sunBack  = pow(max(dot(rd, sunDir), 0.0), 2.8);
  float blossomSpark = smoothstep(0.42, 0.80, floret*0.65 + tiny*0.35);

  vec3 bc;
  if(NIGHT < 0.5){
    // Daytime Kyoto Somei-Yoshino: rich rose-mauve underside -> luminous blush pink -> crisp white-pink sunlit tops!
    vec3 cShadow = vec3(0.58, 0.40, 0.50);
    vec3 cMid    = vec3(0.95, 0.74, 0.84);
    vec3 cLit    = vec3(1.00, 0.93, 0.97);
    bc = mix(cShadow, cMid, clamp(topLit*0.72 + bunch*0.42, 0.0, 1.0));
    bc = mix(bc, cLit, clamp(blossomSpark*0.55 + topLit*0.45 + thinEdge*0.32, 0.0, 1.0));
    // Warm golden sunlight glowing right through the translucent outer blossom fringes!
    bc += vec3(1.0, 0.85, 0.76) * thinEdge * (0.20 + 0.34*sunBack) * (0.90 + breath*0.14);
  } else {
    // Yozakura (Kyoto Illuminated Night Cherry Blossoms): silver-lavender moonlight above + warm golden lantern uplight below!
    float under = smoothstep(0.35, -0.65, q.y);
    vec3 cDeep  = vec3(0.11, 0.09, 0.20);
    vec3 cMoon  = vec3(0.46, 0.38, 0.58);
    vec3 cGold  = vec3(1.00, 0.72, 0.46);
    bc = mix(cDeep, cMoon, clamp(topLit*0.55 + bunch*0.45 + blossomSpark*0.32, 0.0, 1.0));
    bc += cGold * under * (0.38 + 0.34*blossomSpark + 0.22*thinEdge) * (0.90 + breath*0.14);
    bc += vec3(0.78, 0.84, 1.0) * thinEdge * (0.14 + 0.26*sunBack) * topLit;
  }

  // Subtle dark crooked inner branch hint tucked organically near the lower stem attachment only
  float stemBase = exp(-length((q - vec2(0.0, -0.35)) * vec2(3.2, 1.8))*3.2) * smoothstep(0.30, 0.58, shape);
  bc = mix(bc, NIGHT < 0.5 ? vec3(0.16, 0.11, 0.12) : vec3(0.04, 0.03, 0.06), stemBase*0.45);

  // Atmospheric distance mist blends far trees seamlessly into the Kyoto haze
  float fog = 1.0 - exp(-pr.z * mix(0.015, 0.020, NIGHT));
  bc = mix(bc, haze, fog*0.76);
  col = mix(col, bc, alpha * mix(0.94, 0.84, thinEdge));
}

/** Layers street cherry blossom crowns back-to-front framing a clear central vista to the 5-story pagoda! */
void drawSakuraCanopies(inout vec3 col, vec2 uv, vec3 rd, vec3 sunDir, vec3 haze, float hitZ, float t, float breath){
  float tSpacing = 8.8;
  // Back-to-front painter's order (k = 3 down to 0, both sides = 8 lush blossoming cherry trees, 2× faster GPU!)
  for(int k=3; k>=0; k--){
    for(int s=0; s<2; s++){
      float side = s == 0 ? -1.0 : 1.0;
      float zOff = side > 0.0 ? 0.0 : tSpacing*0.5;
      float idx = float(k);
      float cz = (idx + 0.5)*tSpacing - zOff;
      if(cz < 3.8 || cz > 42.0) continue;
      float th = hash21(vec2(idx*2.7 + 1.1, side*9.1 + DSEED));
      float rxBase = sRoadX(cz);
      float ryBase = sRoadY(cz);
      float swZ = (th - 0.5)*0.40;

      // Two rich overlapping weeping blossom clouds framing the street eaves while leaving a serene
      // sky window down the center so the entire 5-story Yasaka Pagoda rises cleanly above the lane!
      vec3 cOuter = vec3(rxBase + side*(2.32), ryBase + 4.28 + th*0.22, cz + swZ - 0.25);
      vec3 cArch  = vec3(rxBase + side*(1.58 + (th - 0.5)*0.16), ryBase + 4.38 + th*0.24, cz + swZ + 0.42);

      drawBlossomCluster(col, uv, rd, cOuter, 1.56 + th*0.20, idx*3.1 + side*1.7, hitZ, sunDir, haze, t, breath);
      drawBlossomCluster(col, uv, rd, cArch,  1.26 + th*0.16, idx*7.9 + side*4.1, hitZ, sunDir, haze, t, breath);
    }
  }

  // Lush foreground weeping cherry blossom boughs arching gracefully across the upper left & right corners!
  float rxN = sRoadX(3.0), ryN = sRoadY(3.0);
  drawBlossomCluster(col, uv, rd, vec3(rxN - 1.75, ryN + 3.16, 2.75), 1.38, 21.3, hitZ, sunDir, haze, t, breath);
  drawBlossomCluster(col, uv, rd, vec3(rxN - 1.15, ryN + 3.60, 3.15), 1.06, 25.7, hitZ, sunDir, haze, t, breath);
  drawBlossomCluster(col, uv, rd, vec3(rxN + 1.78, ryN + 3.20, 2.85), 1.40, 31.1, hitZ, sunDir, haze, t, breath);
  drawBlossomCluster(col, uv, rd, vec3(rxN + 1.18, ryN + 3.62, 3.25), 1.05, 37.9, hitZ, sunDir, haze, t, breath);
}

/** Four depth planes of wind-blown tumbling sakura petals sweeping gracefully along a curved spring breeze. */
void windPetals(inout vec3 col, vec2 uv, vec3 sunDir, float t, float breath){
  float windDir = DLIGHTX >= 0.0 ? 1.0 : -1.0;
  float gust = 1.0 + 0.22*sin(t*0.35 + DSEED);

  for(int layer=0; layer<4; layer++){
    float fl = float(layer);
    float z = fl / 3.0;
    if(DDETAIL == 0 && layer == 0) continue;

    float scale = mix(12.5, 2.9, z*z);
    vec2 streamUv = uv + vec2(0.0, sin(uv.x*2.2 + t*0.25 + fl)*0.045);
    vec2 flow = vec2(-windDir * t * mix(0.50, 1.35, z) * gust, t * mix(0.24, 0.56, z));
    vec2 gp = streamUv * scale + flow + vec2(fl*3.7 + DSEED, fl*1.9);
    vec2 id = floor(gp);
    vec2 f = fract(gp) - 0.5;

    float h = hash21(id + fl*19.3 + DSEED);
    float density = layer == 3 ? 0.85 : (layer == 2 ? 0.70 : 0.64);
    if(h < density) continue;

    float ph = h * 6.2832;
    vec2 off = (vec2(hash21(id + 2.7), hash21(id + 8.3)) - 0.5) * 0.48;
    off.x += sin(t*1.1 + ph)*0.09;
    off.y += cos(t*0.85 + ph*1.3)*0.07;

    vec2 q = f - off;
    float spin = t*(0.65 + 0.55*hash21(id + 5.1))*windDir + ph;
    q = rot2(q, spin);
    float tumble = 0.34 + 0.66*abs(cos(t*0.92 + ph*2.1));
    float sz = mix(0.072, 0.128, hash21(id + 11.7)) * mix(0.82, 1.20, z);
    float d = sdSakuraPetal(q, sz*0.60, sz*tumble);

    float blur = layer == 3 ? 0.044 : mix(0.015, 0.008, z);
    float alpha = smoothstep(blur, -blur, d) * mix(0.68, 0.92, 1.0 - abs(z - 0.5));
    if(alpha < 0.002) continue;

    float catchLight = 0.5 + 0.5*sin(t*1.2 + ph*1.7);
    vec3 pDay = mix(vec3(0.96, 0.72, 0.84), vec3(1.0, 0.95, 0.98), catchLight*0.76);
    vec3 pNight = mix(vec3(0.66, 0.50, 0.66), vec3(1.0, 0.78, 0.54), catchLight*0.70);
    vec3 pc = mix(pDay, pNight, NIGHT) * (0.92 + breath*0.12);
    col = mix(col, pc, alpha * (layer == 3 ? 0.46 : 0.86));
  }
}

void mainImage(out vec4 o, in vec2 C){
  vec2 R = iResolution.xy;
  vec2 uv = (C - 0.5*R)/R.y;
  float breath = iParam0, depth = iParam1, calm = iParam2, bloom = iParam3;
  float t = iTime * pace(depth);

  vec3 sunDir = normalize(vec3(DLIGHTX*0.36, NIGHT < 0.5 ? 0.28 : 0.36, 1.0));
  vec3 ro = vec3(0.0, S_EYE, 0.0);
  vec3 rd = sCamRay(uv);

  vec3 haze = NIGHT < 0.5 ? vec3(0.95, 0.86, 0.84) : mix(vec3(0.16, 0.13, 0.27), PAL2*0.38, 0.24);
  vec3 col = sakuraSky(rd, uv, sunDir, breath, t);

  // 1. Analytic sloped stone lane intersection (y = S_SLOPE * z)
  float denom = S_SLOPE * rd.z - rd.y;
  float tRoad = denom > 0.001 ? (ro.y / denom) : 1e5;
  float hitZ = 1e5;

  if(tRoad > 0.0 && tRoad < 56.0){
    vec3 rp = ro + rd * tRoad;
    vec3 reflSky = sakuraSky(reflect(rd, normalize(vec3(0.0, 1.0, -S_SLOPE))), uv, sunDir, breath, t);
    vec3 rCol = shadeRoad(rp, rd, sunDir, reflSky, haze, t, breath);
    float fog = 1.0 - exp(-tRoad * mix(0.015, 0.019, NIGHT));
    col = mix(rCol, haze, fog*0.80);
    hitZ = tRoad;
  }

  // 2. Lipschitz-safe 3D raymarch of Kyoto Machiya townhouses, sweeping kawara roofs, lanterns & trunks
  float maxT = min(tRoad, 54.0);
  float tm = 1.15;
  float hitMat = 0.0;
  int steps = DDETAIL == 0 ? 38 : 56;
  for(int i=0; i<56; i++){
    if(i >= steps || tm > maxT) break;
    vec3 p = ro + rd * tm;
    vec2 h = mapSakuraStreet(p);
    if(h.x < 0.008 * (1.0 + tm*0.035)){
      hitMat = h.y;
      break;
    }
    tm += max(h.x * 0.72, 0.05);
  }

  if(hitMat > 0.5 && tm < maxT){
    vec3 hp = ro + rd * tm;
    vec3 sCol = shadeStreet(hp, rd, tm, hitMat, sunDir, haze, breath, t);
    float fog = 1.0 - exp(-tm * mix(0.015, 0.020, NIGHT));
    col = mix(sCol, haze, fog*0.76);
    hitZ = tm;
  }

  // 3. Soft warm atmospheric halos around hanging chōchin lanterns (projected with exact sProject!)
  for(int k=0; k<7; k++){
    float bz = 5.2 * (float(k) + 0.5);
    if(bz > hitZ + 2.5) continue;
    for(int s=0; s<2; s++){
      float side = s == 0 ? -1.0 : 1.0;
      float bh2 = hash21(vec2(float(k)*1.7 + 3.1, side*5.3 + DSEED));
      float wallX = 2.94 + 0.08*sin(bz*0.36 + side*1.3);
      float h1 = 2.68 + 0.07*sin(bz*0.42 + side*2.1);
      vec3 lp = vec3(sRoadX(bz) + side*(wallX - 0.44), sRoadY(bz) + h1 - 0.34, bz + (bh2 - 0.5)*0.85);
      vec3 pr = sProject(lp);
      if(pr.z < 1.5) continue;
      float d = length(uv - pr.xy) * pr.z;
      float halo = exp(-d*d*2.4)*0.18 + exp(-d*1.9)*0.06;
      col += vec3(1.0, 0.68, 0.32) * halo * mix(0.26, 1.18, NIGHT) * (0.90 + breath*0.14);
    }
  }

  // 4. Photorealistic feathered, lacy, backlit 3D-projected Somei-Yoshino cherry blossom canopies!
  drawSakuraCanopies(col, uv, rd, sunDir, haze, hitZ, t, breath);

  // 5. Golden afternoon komorebi sunbeams streaming softly through the cherry blossom arch
  if(NIGHT < 0.5){
    vec2 sunUV = sProject(ro + sunDir * 100.0).xy;
    float rayAng = (uv.x - sunUV.x) / (sunUV.y - uv.y + 0.44);
    float beams = pow(vnoise(vec2(rayAng*4.5 + DSEED, t*0.10)), 2.6) * smoothstep(-0.40, 0.42, uv.y);
    col += vec3(1.0, 0.89, 0.76) * beams * (0.14 + breath*0.06);
    col += vec3(1.0, 0.84, 0.72) * exp(-length(uv - sunUV)*2.6) * 0.12;
  }

  // 6. Four parallax depth planes of wind-blown tumbling sakura petals
  windPetals(col, uv, sunDir, t, breath);

  // 7. Cinematic finishing: gentle breath luminance, bloom, smooth film shoulder, still grain & safe()
  col *= 0.94 + breath*0.08;
  col *= vignette(uv) * voice(iBass, 0.08);
  col += mix(vec3(1.0, 0.85, 0.89), vec3(1.0, 0.74, 0.48), NIGHT) * bloomAt(uv, vec2(DLIGHTX*0.2, 0.16), bloom, depth) * 0.24;
  col = col / (1.0 + col * 0.18);
  col += (hash21(C) - 0.5)*0.009;

  // Preserve delicate blossom pinks, cerulean sky & warm lantern gold cleanly through safe()
  // while keeping saturated red capped and cooling smoothly as session depth deepens.
  float g = dot(col, vec3(0.299, 0.587, 0.114));
  float warmth = clamp((col.r - col.b)*1.6 + 0.15, 0.0, 1.0);
  float pull = clamp((0.10 + calm*0.10 + depth*0.14) + warmth*(0.30 + depth*0.34), 0.0, 0.8);
  float keep = mix(0.96, 0.62, depth);
  col = clamp(vec3(g) + (col - g)*min(keep/(1.0 - pull), 2.5), 0.0, 1.0);
  o = vec4(safe(col, calm, depth), 1.0);
}
`;

interface SceneDef extends Omit<StillnessShader, 'src'> { body: string; /** Shown only in the viewer's local daytime or night-time. */ time?: 'day' | 'night' }

const SCENES: SceneDef[] = [
  { id: 'scene-sakura-day', name: 'Sakura Road', blurb: 'wind-blown cherry blossoms down a Kyoto lantern lane', family: 'sakura', phases: ['arrival', 'settling', 'depth', 'turn', 'return'], body: 'const float NIGHT = 0.0;\n' + SAKURA, time: 'day' },
  { id: 'scene-sakura-night', name: 'Sakura Evening', blurb: 'moonlit cherry blossoms and warm paper lanterns in Kyoto', family: 'sakura', phases: ['arrival', 'settling', 'depth', 'turn', 'return'], body: 'const float NIGHT = 1.0;\n' + SAKURA, time: 'night' },
  { id: 'scene-jellies', name: 'Moon Jellies', blurb: 'a slow deep ocean, drifting bells', family: 'jellyfish', phases: ['settling', 'depth', 'turn'], body: 'const float NIGHT = 0.0;\n' + JELLIES },
  { id: 'scene-fields', name: 'Colour Fields', blurb: 'blocks of glazed colour, lit from behind', family: 'colourfield', phases: ['arrival', 'settling', 'depth', 'return'], body: FIELDS },
  { id: 'scene-ranges', name: 'Mist Ranges', blurb: 'mountains in mist above a still lake', family: 'ranges', phases: ['arrival', 'settling', 'return'], body: RANGES },
  { id: 'scene-tide', name: 'Moon Tide', blurb: 'a moon road on a slow sea', family: 'tide', phases: ['depth', 'turn', 'return'], body: TIDE, time: 'night' },
  { id: 'scene-wood-day', name: 'Sunlit Wood', blurb: 'light shafts through a quiet forest', family: 'forest', phases: ['arrival', 'settling', 'depth', 'return'], body: 'const float NIGHT = 0.0;\n' + FOREST, time: 'day' },
  { id: 'scene-wood-night', name: 'Moonlit Wood', blurb: 'fog, moonlight and slow fireflies', family: 'forest', phases: ['settling', 'depth', 'turn', 'return'], body: 'const float NIGHT = 1.0;\n' + FOREST, time: 'night' },
  { id: 'scene-pond', name: 'Golden Hour Pond', blurb: 'lilies on still water at the last hour of sun', family: 'pond', phases: ['arrival', 'settling', 'depth', 'turn', 'return'], body: POND, time: 'day' },
];

/** A fixed signature for hosts that have no device (the Pixels studio, tests, offline renders). */
const STUDIO_SIGNATURE: VisualSignature = {
  seed: 0x5eed, ...buildPalette(0x5eed), lightX: 0.25, horizon: 0.5, aspect: 16 / 9, variant: 0.5, detail: 1,
};

/** Build a scene's full source for a device. */
export function sceneSource(id: string, sig: VisualSignature = STUDIO_SIGNATURE, mixSeed = 0): string | null {
  const def = SCENES.find((s) => s.id === id);
  if (!def) return null;
  return signatureGlsl(sig, mixSeed) + STILLNESS_PRELUDE + HELPERS + def.body;
}

/** Scenes as StillnessShaders for a given device (or the studio default). */
export function scenescapes(sig: VisualSignature = STUDIO_SIGNATURE, mixSeed = 0): StillnessShader[] {
  return SCENES.map(({ body: _b, time: _t, ...meta }) => ({ ...meta, src: sceneSource(meta.id, sig, mixSeed)! }));
}

/** Scene ids that belong to one time of day. */
export function sceneTime(id: string): 'day' | 'night' | undefined {
  return SCENES.find((s) => s.id === id)?.time;
}

export const SCENE_IDS = SCENES.map((s) => s.id);

// ── Choosing a scene ─────────────────────────────────────────────────────────

type Phase = StillnessShader['phases'][number];
/** Matches services/ora/stillness/autonomousProducer `Intention`; restated so Pixels does not import services/ora. */
export type SceneIntention = 'rest' | 'ease' | 'release' | 'clarity' | 'sleep';

/** Which places suit which intention, best first. */
const INTENTION_FAMILIES: Record<SceneIntention, StillnessShader['family'][]> = {
  sleep: ['tide', 'forest', 'sakura', 'horizon'],
  rest: ['sakura', 'forest', 'colourfield', 'ranges'],
  ease: ['sakura', 'pond', 'jellyfish', 'colourfield'],
  release: ['ranges', 'forest', 'sakura', 'tide'],
  clarity: ['sakura', 'colourfield', 'aurora', 'jellyfish'],
};

function mixHash(seed: number, phase: string): number {
  let h = (seed ^ (phase.length * 0x9e3779b1)) >>> 0;
  for (let i = 0; i < phase.length; i++) h = Math.imul(h ^ phase.charCodeAt(i), 0x85ebca6b) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12;
  return h >>> 0;
}

/** Flip a shader's time-of-day flags: Veil/Horizon's DAY, Moon Jellies' NIGHT light show. */
export function dressForHour(src: string, isDay: boolean): string {
  return isDay ? src.replace('const float DAY = 0.0;', 'const float DAY = 1.0;')
    : src.replace('const float NIGHT = 0.0;', 'const float NIGHT = 1.0;');
}

/** Night's home scenes. With no check-in steering it, night cycles gently through these three. */
export const NIGHT_DEFAULTS = ['scene-sakura-night', 'scene-jellies', 'scene-wood-night'] as const;
/** How long a scene holds before the channel slowly dissolves to the next one (seconds). */
export const SCENE_CYCLE_SEC = 7 * 60;
/** The shared cycle step for a wall-clock time — every viewer is on the same step. */
export const sceneCycleSlot = (nowMs: number = Date.now()): number => Math.floor(nowMs / 1000 / SCENE_CYCLE_SEC);

/**
 * The field channel 8.1 shows for a phase.
 *
 * The PLACE comes from the programme seed, so everyone on the shared stream is in the same place;
 * the device signature then dresses it. At night with no check-in it is Moon Jellies and Moonlit Wood
 * taking turns; by day the cycle walks every scene and field for the phase. When a viewer has told us their intention (the second-screen
 * check-in), the pool narrows to the places that suit it.
 */
export function channelFieldFor(
  phase: Phase,
  programmeSeed: number,
  sig: VisualSignature,
  abstractFields: StillnessShader[],
  intention?: SceneIntention | null,
  /** The viewer's local hour, 0-23. Day scenes show 7:00-18:59, night scenes otherwise. */
  localHour: number = new Date().getHours(),
  /** Which step of the slow scene cycle we are on; see sceneCycleSlot(). */
  cycleSlot: number = sceneCycleSlot(),
): StillnessShader {
  const isDay = localHour >= 7 && localHour < 19;
  const scenes = scenescapes(sig, programmeSeed).filter((s) => {
    const when = sceneTime(s.id);
    return !when || (when === 'day') === isDay;
  });
  // Fields that know the time of day (Veil, Horizon) carry `const float DAY = 0.0;`.
  // Fields that know the time of day carry `DAY` (Veil, Horizon) or `NIGHT` (Moon Jellies) flags.
  const dress = (s: StillnessShader): StillnessShader => ({ ...s, src: dressForHour(s.src, isDay) });
  const h = mixHash(programmeSeed, phase);
  const all = [...scenes, ...abstractFields];
  let pool: StillnessShader[];
  if (intention) {
    const fams = INTENTION_FAMILIES[intention];
    pool = fams.map((f) => all.find((s) => s.family === f && s.phases.includes(phase)) ?? all.find((s) => s.family === f)!)
      .filter(Boolean);
  } else if (!isDay) {
    // Night: Moon Jellies and Moonlit Wood take turns, one step of the cycle each, whatever the
    // phase — so a phase change never cuts the scene, only the slow cycle moves it on.
    pool = NIGHT_DEFAULTS.map((id) => scenes.find((s) => s.id === id)!).filter(Boolean);
    return dress(pool[(mixHash(programmeSeed, 'night') + cycleSlot) % pool.length]);
  } else {
    // Day: the cycle steps through every scene and field written for this phase.
    const sc = scenes.filter((s) => s.phases.includes(phase));
    const ab = abstractFields.filter((s) => s.phases.includes(phase));
    pool = [...sc, ...sc, ...ab]; // scenes favoured 2:1
    if (!pool.length) pool = scenes;
    return dress(pool[((h >>> 8) + cycleSlot) % pool.length]);
  }
  return dress(pool[((h >>> 8) + cycleSlot) % pool.length]);
}
