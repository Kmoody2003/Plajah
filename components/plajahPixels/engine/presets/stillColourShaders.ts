// Still Colour — twelve calming colour gradients.
//
// Gradients are unforgiving: there is nothing in the picture but the transition, so every flaw is the subject. Three
// things separate these from a CSS gradient:
//   • Colour is mixed in OKLab, where halfway between two colours looks halfway. Mixed in sRGB, blue to orange passes
//     through grey mud and yellow bulges out as a bright stripe.
//   • Light falls off the way light does. Each piece is one physical idea — reeded glass, nacre, a lit aperture, woven
//     linen — and the colour is what that idea does to a soft source.
//   • Triangular grain under one step of 8-bit colour, so a wall-sized slow blend never shows bands.
//
// They move at the pace of a cloud, have no beat, and answer the music only as brightness. All twelve are cheap: at most
// a few smooth waves per pixel and no loops over noise, so they sit under text or other layers for next to nothing.


const PRELUDE = `
// OKLCH to linear light. h in turns.
vec3 lab(float L, float C, float h){ return vec3(L, C*cos(6.2831853*h), C*sin(6.2831853*h)); }
vec3 lin(vec3 c){
  float l = c.x + 0.3963378*c.y + 0.2158038*c.z, m = c.x - 0.1055613*c.y - 0.0638542*c.z, s = c.x - 0.0894842*c.y - 1.2914855*c.z;
  l = l*l*l; m = m*m*m; s = s*s*s;
  return max(vec3(4.0767417*l - 3.3077116*m + 0.2309699*s, -1.2684380*l + 2.6097574*m - 0.3413194*s, -0.0041961*l - 0.7034186*m + 1.7076147*s), 0.0);
}
vec3 ramp(float t, vec3 a, vec3 b, vec3 c, vec3 d){
  t = clamp(t, 0.0, 1.0)*3.0;
  return mix(mix(a, b, smoothstep(0.0, 1.0, t)), mix(c, d, smoothstep(2.0, 3.0, t)), smoothstep(0.75, 2.25, t));
}
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = p - i; f = f*f*f*(f*(f*6.0 - 15.0) + 10.0);
  return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
float T(){ return iTime*(0.02 + 0.16*iParam0); }
float glow(){ return 1.0 + (0.05*iBass + 0.05*iLevel)*iParam3*2.0; }
/** iParam1 turns the whole palette, iParam2 sets how rich it is. 0.4 on both is the piece as designed. */
vec3 tint(vec3 c){ float a = (iParam1 - 0.4)*2.2, s = 0.6 + iParam2; return vec3(c.x, (c.y*cos(a) - c.z*sin(a))*s, (c.y*sin(a) + c.z*cos(a))*s); }
/** Low frequency drift: three waves that never line up again. */
vec2 drift(vec2 p, float t){
  p += 0.32*vec2(sin(p.y*1.7 + t*1.1), sin(p.x*1.3 - t*0.9 + 1.7));
  p += 0.20*vec2(sin(p.y*2.9 - t*0.7 + 4.0), cos(p.x*2.3 + t*0.8));
  return p;
}
void finish(out vec4 o, vec3 c, vec2 C){
  c = max(c*glow(), 0.0); c = c/(1.0 + max(c - 0.82, 0.0)*0.9);
  c = mix(c*12.92, 1.055*pow(max(c, 0.0031308), vec3(1.0/2.4)) - 0.055, step(0.0031308, c));
  float n = h21(C + fract(iTime)*61.0) + h21(C + 17.3 + fract(iTime)*47.0) - 1.0;
  o = vec4(c + n*1.3/255.0, 1.0);
}
`;

interface Def { id: string; name: string; line: string; reacts: string; glsl: string }
const DEFS: Def[] = [
  { id: 'silk', name: 'Folded Silk', line: 'Heavy silk in rose and ivory, its folds turning slowly through one soft window light.', reacts: 'the sheen along each fold', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T();
  vec2 q = p*mat2(0.80, -0.60, 0.60, 0.80);
  q.x += 0.22*sin(q.y*1.35 + t) + 0.09*sin(q.y*2.9 - t*0.7);
  // Folds: a height field with a known slope, so the cloth is lit rather than drawn.
  float a = q.x*4.2 + 0.7*sin(q.y*0.9 - t*0.6), b = q.x*9.1 - q.y*1.1 + t*0.5;
  float hgt = sin(a) + 0.32*sin(b), sl = 4.2*cos(a) + 2.9*cos(b);
  vec3 n = normalize(vec3(-sl*0.23, 0.18*cos(q.y*1.6 + t), 1.0));
  float d = 0.5 + 0.5*dot(n, normalize(vec3(-0.55, 0.45, 0.70))), sh = pow(max(dot(n, normalize(vec3(-0.35, 0.30, 0.95))), 0.0), 18.0);
  vec3 c = ramp(d*0.86 + 0.07*hgt*0.5, lab(0.36, 0.085, 0.985), lab(0.60, 0.105, 0.020), lab(0.80, 0.065, 0.060), lab(0.945, 0.025, 0.115));
  vec3 l = lin(tint(c)); l += lin(tint(lab(0.97, 0.018, 0.12)))*sh*0.16;
  l *= 0.90 + 0.10*smoothstep(1.2, 0.1, length(p)); finish(o, l, C);
}` },
  { id: 'dusk', name: 'Last Light', line: 'The twenty minutes after sunset: apricot at the horizon, a green breath, then deepening blue.', reacts: 'the glow at the horizon', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 uv = C/iResolution.xy, p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T();
  float sunx = 0.32*sin(t*0.21), y = uv.y + 0.035*sin(p.x*1.4 + t*0.4) + 0.018*sin(p.x*3.1 - t*0.3);
  float near = exp(-pow((p.x - sunx)*0.85, 2.0));
  float e = y*(1.06 - 0.20*near);
  vec3 c = ramp(e*1.5, lab(0.66, 0.150, 0.110), lab(0.81, 0.110, 0.175), lab(0.76, 0.050, 0.420), lab(0.53, 0.085, 0.690));
  c = mix(c, lab(0.27, 0.085, 0.755), smoothstep(0.48, 1.15, e));
  vec3 l = lin(tint(c));
  float g = exp(-pow((y - 0.13)*4.2, 2.0))*near; l += lin(tint(lab(0.86, 0.12, 0.16)))*g*(0.26 + 0.12*iMid*iParam3);
  // Thin high cloud, lit from under the horizon.
  float cl = smoothstep(0.50, 1.0, 0.6*vn(vec2(p.x*0.9 + t*0.25, y*17.0)) + 0.4*vn(vec2(p.x*2.3 - t*0.1, y*41.0)))*smoothstep(0.95, 0.35, y)*smoothstep(0.1, 0.35, y);
  l = mix(l, lin(tint(lab(0.83, 0.095, 0.075))), cl*0.30); finish(o, l, C);
}` },
  { id: 'reeded', name: 'Reeded Glass', line: 'Coral, plum and sky behind a pane of fluted architectural glass. Each reed bends the colour beside it.', reacts: 'the edge light in each reed', glsl: `
vec3 behind(vec2 p, float t){
  vec2 q = drift(p, t); float a = 0.5 + 0.5*sin(q.x*2.5 + q.y*1.3 + t*0.6 - 0.6), b = 0.5 + 0.5*sin(q.y*2.3 - q.x*1.6 - t*0.5);
  vec3 c = mix(lab(0.42, 0.130, 0.900), lab(0.74, 0.145, 0.095), smoothstep(0.10, 0.90, a));
  return mix(c, lab(0.80, 0.085, 0.650), smoothstep(0.35, 0.95, b)*0.85);
}
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T(), N = 21.0, k = p.x*N, f = fract(k) - 0.5, id = floor(k);
  // A half-round reed: the slope of a circle, refracted.
  float s = f*1.88, z = sqrt(1.0 - s*s), bend = -s/z;
  vec2 q = vec2((id + 0.5)/N + bend*0.150, p.y + 0.012*sin(id*1.7));
  vec3 l = 0.5*lin(tint(behind(q, t))) + 0.5*lin(tint(behind(q + vec2(bend*0.05, 0.0), t)));
  float aa = N/iResolution.y*1.5;
  l *= 0.70 + 0.36*z; l += pow(max(0.0, 1.0 - abs(s + 0.52)*3.2), 3.0)*0.10*(1.0 + iTreble*iParam3);
  l *= mix(0.78, 1.0, smoothstep(0.0, 0.05 + aa, 0.5 - abs(f))); finish(o, l, C);
}` },
  { id: 'nacre', name: 'Mother of Pearl', line: 'The inside of a shell. Pale until the light turns, then green, rose and gold in the same place.', reacts: 'how far the colour turns', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T();
  vec2 q = drift(p*1.25 + vec2(0.4, -0.2), t*0.8);
  float r = length(q - vec2(-0.7, -0.5)), lay = r*2.6 + 0.40*sin(q.x*2.1 + q.y*1.4 + t*0.5);
  vec2 g = vec2(cos(lay*2.2), sin(lay*1.7 + q.x))*0.5; vec3 n = normalize(vec3(g*0.55, 1.0));
  float cosv = clamp(dot(n, normalize(vec3(0.35*sin(t*0.31), 0.30, 1.0))), 0.0, 1.0);
  // Thin film: the path through the layer sets the hue; kept pale, as aragonite is.
  float path = lay*0.42 + (1.0 - cosv)*2.4 + 0.10*iMid*iParam3;
  vec3 film = 0.5 + 0.5*cos(6.2831853*(path*vec3(1.0, 1.16, 1.34) + vec3(0.02, 0.10, 0.30)));
  vec3 base = lin(tint(ramp(0.5 + 0.5*g.y, lab(0.70, 0.030, 0.88), lab(0.85, 0.020, 0.95), lab(0.91, 0.015, 0.20), lab(0.96, 0.012, 0.25))));
  vec3 l = base*mix(vec3(1.0), 0.62 + 0.62*film, 0.30 + 0.45*iParam2);
  l += pow(cosv, 60.0)*0.07; l *= 0.93 + 0.07*sin(lay*3.0); finish(o, l*0.94, C);
}` },
  { id: 'chapel', name: 'Two Fields', line: 'Two breathing rectangles, wine over umber, painted thin enough that the ground glows through their edges.', reacts: 'the light inside each field', glsl: `
float field(vec2 p, vec2 b, float s, float seed, float t){
  vec2 d = abs(p) - b + 0.045; float e = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.045;
  e += 0.030*(vn(p*vec2(5.0, 9.0) + seed) - 0.5) + 0.022*(vn(p*vec2(16.0, 34.0) - seed) - 0.5) + 0.012*(vn(p*vec2(40.0, 90.0)) - 0.5); return smoothstep(s, -s*0.8, e);
}
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T(), asp = iResolution.x/iResolution.y;
  float br = 0.5 + 0.5*sin(t*1.3), br2 = 0.5 + 0.5*sin(t*1.1 + 2.0);
  float wash = 0.5*vn(p*vec2(2.2, 3.4) + 3.0) + 0.3*vn(p*vec2(7.0, 5.0)) + 0.2*vn(p*vec2(3.0, 26.0)) + 0.10*(vn(p*vec2(9.0, 110.0)) - 0.5);
  vec3 c = mix(lab(0.33, 0.075, 0.070), lab(0.40, 0.090, 0.055), wash);
  float A = field(p - vec2(0.0, 0.185), vec2(asp*0.415, 0.205), 0.030, 1.0, t), B = field(p + vec2(0.0, 0.235), vec2(asp*0.405, 0.145), 0.034, 5.0, t);
  vec3 a = mix(lab(0.44, 0.150, 0.050), lab(0.57, 0.165, 0.085), wash*0.75 + 0.25*br), b = mix(lab(0.25, 0.060, 0.985), lab(0.37, 0.095, 0.010), wash*0.7 + 0.3*br2);
  c = mix(c, a, A*0.90); c = mix(c, b, B*0.92);
  vec3 l = lin(tint(c)); float in1 = exp(-dot(p - vec2(0.0, 0.18), (p - vec2(0.0, 0.18))*vec2(0.9, 9.0))*1.6);
  l += lin(tint(lab(0.72, 0.15, 0.095)))*in1*A*(0.09 + 0.06*br + 0.08*iBass*iParam3); finish(o, l*1.05, C);
}` },
  { id: 'lightwell', name: 'Lightwell', line: 'A room with no corners and one opening onto pure colour. The edge is the only thing you can find, and only just.', reacts: 'the brightness of the opening', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T();
  vec2 b = vec2(0.50, 0.255); float r = 0.25; vec2 d = abs(p) - b + r; float e = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
  float hA = 0.61 + 0.10*sin(t*0.45), hB = 0.92 + 0.08*sin(t*0.37 + 1.0);
  vec3 wall = mix(lab(0.52, 0.135, hB), lab(0.34, 0.105, hB - 0.09), smoothstep(-0.02, 0.85, e));
  vec3 open = mix(lab(0.76, 0.105, hA), lab(0.86, 0.075, hA + 0.10), smoothstep(-0.30, 0.30, p.y + 0.05*sin(t*0.5)));
  float px = 1.5/iResolution.y; vec3 l = mix(lin(tint(open)), lin(tint(wall)), smoothstep(-px - 0.004, px + 0.004, e));
  // Light from the opening on the wall, and a thin bright lip where the wall is cut.
  l += lin(tint(lab(0.80, 0.105, hA)))*exp(-max(e, 0.0)*5.2)*step(0.0, e)*(0.24 + 0.10*iLevel*iParam3);
  l += lin(tint(lab(0.93, 0.045, hA + 0.05)))*exp(-abs(e)*150.0)*0.20; finish(o, l, C);
}` },
  { id: 'meadow', name: 'Slow Meadow', line: 'Sage, butter and a little sky, blurred the way a field is when you are not looking at it.', reacts: 'the warmth in the pale parts', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T(); vec2 q = drift(p*1.05, t);
  // Four soft sources, weighted by distance: a mesh gradient without the mesh.
  vec2 a = vec2(-0.75 + 0.18*sin(t*0.7), 0.36), b = vec2(0.62, 0.42 + 0.12*sin(t*0.6 + 1.0)), c = vec2(-0.42, -0.46 + 0.10*sin(t*0.5 + 2.0)), d = vec2(0.72 + 0.15*sin(t*0.4 + 3.0), -0.36);
  vec4 w = 1.0/pow(vec4(dot(q-a, q-a), dot(q-b, q-b), dot(q-c, q-c), dot(q-d, q-d)) + 0.10, vec4(1.6)); w /= w.x + w.y + w.z + w.w;
  vec3 k = w.x*lab(0.86, 0.055, 0.640) + w.y*lab(0.93, 0.085, 0.265) + w.z*lab(0.56, 0.085, 0.410) + w.w*lab(0.73, 0.095, 0.340);
  vec3 l = lin(tint(k)); l += lin(tint(lab(0.95, 0.07, 0.24)))*w.y*w.y*(0.05 + 0.08*iMid*iParam3); finish(o, l*0.97, C);
}` },
  { id: 'paper', name: 'Paper Hills', line: 'Seven sheets of hand-cut paper from ink blue to blush, each throwing a soft shadow on the next.', reacts: 'the light on the top edge of each sheet', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T(), px = 1.2/iResolution.y;
  vec3 l = lin(tint(ramp(0.5 - p.y*0.6, lab(0.90, 0.035, 0.20), lab(0.93, 0.040, 0.14), lab(0.90, 0.055, 0.09), lab(0.86, 0.070, 0.06))));
  float s = length(p - vec2(0.44, 0.335)); l = mix(l, lin(tint(lab(0.97, 0.045, 0.19))), smoothstep(0.105 + px, 0.105 - px, s)*0.9);
  for(int i=0;i<7;i++){
    float f = float(i), k = f/6.0, x = p.x*(1.15 - 0.09*f) + f*1.9 + t*(0.10 + 0.07*f);
    float h = 0.235 - 0.108*f + (0.075 - 0.004*f)*sin(x*1.55) + 0.030*sin(x*3.35 + f);
    float e = p.y - h, sh = p.y - h - 0.010;
    l *= 1.0 - 0.34*exp(-max(sh, 0.0)*(34.0 - 2.0*f))*step(0.0, e);
    vec3 c = ramp(k, lab(0.83, 0.075, 0.045), lab(0.71, 0.105, 0.985), lab(0.50, 0.110, 0.850), lab(0.29, 0.080, 0.750));
    c.x += 0.050*exp(e*9.0) - 0.030*smoothstep(0.0, -0.5, e) + 0.012*(vn(C*0.35 + f*31.0) - 0.5);
    vec3 lay = lin(tint(c)); lay *= 1.0 + 0.30*exp(-abs(e)*420.0)*(1.0 + iTreble*iParam3);
    l = mix(l, lay, smoothstep(px, -px, e));
  }
  finish(o, l, C);
}` },
  { id: 'deep', name: 'Under the Surface', line: 'Thirty feet down, looking up. Aqua overhead, ink below, and shafts of light that lean with the swell.', reacts: 'the shafts of light', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 uv = C/iResolution.xy, p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T();
  float y = 1.0 - uv.y + 0.04*sin(p.x*1.7 + t*0.7);
  vec3 l = lin(tint(ramp(y*0.98, lab(0.84, 0.085, 0.530), lab(0.63, 0.105, 0.590), lab(0.41, 0.095, 0.660), lab(0.22, 0.060, 0.720))));
  // Shafts fan out from a point above the frame.
  vec2 s = p - vec2(0.25 + 0.12*sin(t*0.3), 1.15); float a = atan(s.x, -s.y);
  float r = 0.40*sin(a*23.0 + t*0.9) + 0.30*sin(a*41.0 - t*0.7 + 1.0) + 0.30*sin(a*13.0 + t*0.45 + 2.0) + 0.16*sin(a*83.0 + t*1.1);
  r = pow(0.5 + 0.43*r, 2.6)*exp(-y*2.1)*smoothstep(1.6, 0.0, abs(p.x - 0.1));
  l += lin(tint(lab(0.90, 0.065, 0.500)))*r*(0.62 + 0.45*iMid*iParam3);
  l += lin(tint(lab(0.95, 0.04, 0.48)))*exp(-dot(s*vec2(0.55, 1.0), s*vec2(0.55, 1.0))*2.3)*0.42; finish(o, l, C);
}` },
  { id: 'ember', name: 'Hearth', line: 'A fire you cannot see, warming a dark wall. Plum, rust and one long reach of amber.', reacts: 'how far the warmth reaches', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T(); vec2 q = drift(p*vec2(0.9, 1.2), t*0.9);
  float fl = 0.5 + 0.22*sin(t*2.3) + 0.14*sin(t*3.7 + 1.0), reach = 1.05 + 0.10*fl + 0.22*iBass*iParam3;
  float d = length((q - vec2(-0.55, -0.78))*vec2(0.80, 1.0))/reach;
  vec3 c = ramp(d*0.80 - 0.08, lab(0.84, 0.140, 0.190), lab(0.64, 0.165, 0.120), lab(0.39, 0.120, 0.045), lab(0.205, 0.055, 0.930));
  vec3 l = lin(tint(c));
  float sm = vn(q*vec2(1.6, 2.6) + vec2(t*0.3, -t*0.8)); l *= 0.84 + 0.32*sm; finish(o, l, C);
}` },
  { id: 'prism', name: 'Prism on Plaster', line: 'Morning through a cut-glass prism, thrown long across a white plaster wall.', reacts: 'the strength of the spectrum', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T();
  float pl = 0.55*vn(p*7.0) + 0.30*vn(p*19.0 + 4.0) + 0.15*vn(p*47.0);
  vec3 l = lin(tint(ramp(0.5 + 0.42*p.y - 0.22*p.x, lab(0.72, 0.022, 0.80), lab(0.82, 0.018, 0.92), lab(0.90, 0.022, 0.16), lab(0.945, 0.026, 0.20))));
  l *= 0.95 + 0.10*pl;
  for(int i=0;i<2;i++){
    float f = float(i), an = 0.42 + 0.05*sin(t*0.4 + f) + f*0.13; vec2 dir = vec2(cos(an), sin(an)), nr = vec2(-dir.y, dir.x), q = p - vec2(-0.1 + 0.25*f, 0.10 - 0.34*f);
    float al = dot(q, dir), w = 0.120 + 0.085*al + 0.03*f, x = dot(q, nr)/max(w, 0.03);
    // Order of a real spectrum: red bends least.
    vec3 sp = exp(-pow((vec3(x) - vec3(-0.55, 0.0, 0.52))*vec3(1.75, 1.85, 1.75), vec3(2.0)));
    float env = smoothstep(-0.95, -0.35, al)*smoothstep(1.25, 0.35, al)*(0.42 - 0.17*f)*(1.0 + 0.6*iMid*iParam3);
    l = l*(1.0 - 0.10*env) + sp*vec3(0.95, 0.72, 1.0)*env*(0.88 + 0.24*pl)*(0.6 + iParam2);
  }
  finish(o, l*0.86, C);
}` },
  { id: 'linen', name: 'Dyed Linen', line: 'Indigo climbing raw linen, thread by thread, from a slow dip in the vat.', reacts: 'the light through the weave', glsl: `
void mainImage(out vec4 o, in vec2 C){
  vec2 p = (C - 0.5*iResolution.xy)/iResolution.y; float t = T(), N = 150.0;
  vec2 g = p*N, id = floor(g), f = fract(g) - 0.5; float over = mod(id.x + id.y, 2.0);
  // Uneven yarn: every thread has its own weight and takes the dye a little differently.
  float wx = 0.75 + 0.5*h21(vec2(id.x, 7.0)), wy = 0.75 + 0.5*h21(vec2(3.0, id.y)), slub = vn(vec2(id.x*0.9, p.y*9.0))*0.5 + vn(vec2(p.x*9.0, id.y*0.9 + 40.0))*0.5;
  float up = 0.30 + 0.030*sin(p.x*2.1 + t) + 0.020*sin(p.x*5.3 - t*0.6) + 0.085*(h21(vec2(id.x, 1.0)) - 0.5);
  float dye = smoothstep(up + 0.34, up - 0.62, p.y + 0.05*(slub - 0.5) + 0.06*sin(t*0.5));
  vec3 c = ramp(dye, lab(0.915, 0.022, 0.215), lab(0.77, 0.045, 0.640), lab(0.52, 0.095, 0.715), lab(0.29, 0.090, 0.750));
  vec3 l = lin(tint(c));
  float lod = smoothstep(2.0, 5.0, iResolution.y/N), th = over > 0.5 ? cos(f.x*3.1)*wx : cos(f.y*3.1)*wy;
  l *= mix(1.0, 0.74 + 0.34*th, lod*0.85); l *= 0.90 + 0.20*slub; l *= 1.0 + 0.06*iLevel*iParam3;
  l *= 0.94 + 0.10*smoothstep(-0.9, 0.9, -p.x*0.6 + p.y); finish(o, l*0.97, C);
}` },
];

export const STILL_COLOUR_PARAMS: { name: string; def: number }[] = [{ name: 'Pace', def: 0.4 }, { name: 'Hue', def: 0.4 }, { name: 'Richness', def: 0.4 }, { name: 'Music', def: 0.4 }];

export const STILL_COLOUR_WORKS = DEFS.map((d, i) => ({
  id: d.id, name: d.name, line: d.line, n: i + 1, cat: 'generative', series: 'IX', setTitle: 'Still Colour', energy: 'tranquil',
  src: PRELUDE + d.glsl, params: STILL_COLOUR_PARAMS.map(p => ({ ...p })), reacts: [['LEVEL', d.reacts]] as [string, string][],
}));
