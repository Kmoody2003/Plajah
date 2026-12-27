// The shaders of the Quiet Places landscapes. One light, one sky, one air for everything, so the pieces sit together.
// Haze and waves use playkit's formulas (render/aerialPerspective, water/waves), which exist there only for WebGPU.

/** Shared by every material: sky lookup, haze, mist. */
export const COMMON = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D tSky, tNoise; uniform vec4 uSky; uniform vec2 uSky2; uniform vec3 uEye, uSun, uSunVis, uSunCol, uUp, uDown, uHaze, uHazeCol; uniform vec4 uMist; uniform float uTime, uExpInv, uClip, uAir;
#define PI 3.14159265
vec3 undoTone(vec3 y){ y = min(y, vec3(.985)); vec3 a = 2.43*y - 2.51, b = .59*y - .03, c = .14*y; return (-b - sqrt(max(b*b - 4.*a*c, 0.))) / (2.*a); }
// The panoramas are finished photographs: this undoes the tone curve they will meet again, so they come out as shot.
vec3 skyTex(vec2 uv, float lod){ vec3 c = textureLod(tSky, uv, lod).rgb; return undoTone(c*c*(.2 + .8*c)) * uExpInv * uSky2.x; }
vec2 skyUv(vec3 d){ float az = atan(d.x, -d.z) - uSky.w, el = asin(clamp(d.y, -1., 1.)) / (PI*.5); az = az > PI ? az - 2.*PI : az < -PI ? az + 2.*PI : az;
  float e = clamp(el*uSky2.y, 0., 1.); return vec2(uSky.x + az/(2.*PI)*uSky.z, 1. - uSky.y*(1. - e)); }
vec3 skySoft(vec3 d){ vec2 uv = skyUv(normalize(vec3(d.x, max(d.y, .02) + .03, d.z))); vec3 c = skyTex(uv, 6.5); float m = dot(c, vec3(.3, .5, .2)); return mix(vec3(m), c, .62)/(1. + m*.38); }
float mistNoise(vec3 p){ vec2 q = p.xz*.0011 + vec2(uTime*.0011, -uTime*.0005); return texture2D(tNoise, q).r*.62 + texture2D(tNoise, q*2.7 + vec2(uTime*.0016, .3)).g*.38; }
vec3 air(vec3 col, vec3 wp){
  vec3 ray = wp - uEye; float dist = length(ray); vec3 dir = ray/max(dist, 1e-3);
  float h0 = max(uEye.y - uHaze.z, 0.), dy = dir.y*dist*uHaze.y, along = abs(dy) > 1e-3 ? (1. - exp(-dy))/dy : 1. - dy*.5;
  float od = uHaze.x*exp(-h0*uHaze.y)*dist*along;
  vec3 glow = uHazeCol.x < 0. ? skySoft(dir) : uHazeCol; float cs = max(dot(dir, uSunVis), 0.); vec3 lit = glow + uSunCol*(pow(cs, 8.)*.022 + pow(cs, 60.)*.07)*uAir;
  vec3 tr = exp(-vec3(.82, .95, 1.22)*od); col = col*tr + lit*(1. - tr);
  if (uMist.z > 0.) {                                                    // a bank of mist: how much of the ray lies in it, thinning to its top
    float y0 = uEye.y, y1 = wp.y, a = 0., b = 1.; float inv = 1./(abs(y1 - y0) < .01 ? .01 : y1 - y0), ta = (uMist.y - y0)*inv, tb = (uMist.x - y0)*inv;
    a = clamp(min(ta, tb), 0., 1.); b = clamp(max(ta, tb), 0., 1.); if (y0 <= uMist.y && y1 <= uMist.y && y0 >= uMist.x && y1 >= uMist.x) { a = 0.; b = 1.; }
    float s = 0.; for (int i = 0; i < 4; i++) { vec3 p = uEye + ray*mix(a, b, (float(i) + .5)*.25); float k = clamp((p.y - uMist.x)/(uMist.y - uMist.x), 0., 1.), n = mistNoise(p); s += (1. - k)*(1. - k)*mix(1., smoothstep(.36, .68, n)*2.1, uMist.w); }
    float m = 1. - exp(-s*.25*uMist.z*dist*(b - a)); m *= smoothstep(4., 60., dist);
    col = mix(col, lit*1.04 + uSunCol*.012, m);
  }
  return col;
}`;

/** Which shaded ground maps cover a point: the fine set around the camera, the wide one beyond. */
export const GROUND = /* glsl */`
uniform sampler2D tFarA, tFarB, tNearA, tNearB; uniform vec3 uFar, uNear;
vec2 gUv(vec3 g, vec2 p){ return vec2(p.x - g.x, -p.y - g.y)/g.z; }
void groundMaps(vec2 p, out vec3 a, out vec3 b, out float near){
  vec2 f = gUv(uFar, p), n = gUv(uNear, p), e = abs(n - .5)*2.; near = 1. - smoothstep(.8, .98, max(e.x, e.y)); a = texture2D(tFarA, f).rgb; b = texture2D(tFarB, f).rgb;
  if (near > 0.) { vec3 bn = texture2D(tNearB, n).rgb; a = mix(a, texture2D(tNearA, n).rgb, near); b = mix(b, vec3(bn.r*mix(1., b.r, .5), bn.g, bn.b), near); }
}`;

export const TERRAIN_VS = /* glsl */`varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.); }`;
export const TERRAIN_FS = COMMON + GROUND + /* glsl */`
varying vec3 vW; uniform sampler2D tDetA, tDetB; uniform vec3 uGrass, uDry, uSoil, uRock, uSand, uRows; uniform vec4 uKind; uniform vec2 uSnow; uniform float uLevel;
float lum3(vec2 p, sampler2D t, int c, float s){ vec3 a = texture2D(t, p*s).rgb, b = texture2D(t, p*s*.137 + .37).rgb; float x = c == 0 ? a.r : c == 1 ? a.g : a.b, y = c == 0 ? b.r : c == 1 ? b.g : b.b; return mix(1., mix(x*2., x*y*4., .55), .62); }
void main(){
  if (uClip > .5 && vW.y < uLevel) discard;
  vec3 A, B; float near; groundMaps(vW.xz, A, B, near); vec2 g = (A.rg - .5)*2.; vec3 N = normalize(vec3(g.x, sqrt(max(.02, 1. - dot(g, g))), g.y)); float lit = A.b, open = B.r, dist = distance(vW, uEye);
  vec2 p = vec2(vW.x, -vW.z); float big = texture2D(tNoise, p*.0017).r, mid = texture2D(tNoise, p*.011).g, small = texture2D(tNoise, p*.083).r, slope = 1. - N.y;
  float fine = exp(-dist*.012);
  // broken up by noise, so no two materials meet on a clean line
  float rockW = smoothstep(.2, .42, slope + (mid - .5)*.16 + (small - .5)*.07), dry = smoothstep(.3, .72, big*.6 + mid*.4 + slope*.5 - B.g*.12), soil = smoothstep(.62, .85, B.b + (small - .5)*.4)*.6 + B.g*.35*near;
  if (uKind.y > .5) small = mix(small, .5, .6); float dG = lum3(p, tDetA, 1, .32), dR = mix(lum3(vec2(p.x + p.y, vW.y), tDetA, 0, .042), lum3(p, tDetA, 0, .021), .35), dS = lum3(p, tDetA, 2, .3), dD = lum3(p, tDetB, 0, .11);
  vec3 veg = mix(uGrass, uDry, dry)*mix(1., dG, .75)*(.75 + .5*mid)*mix(.6, uKind.z, smoothstep(75., 15., dist)), alb = mix(veg, uSoil*mix(1., dS, .8), clamp(soil, 0., 1.));
  if (uRows.x > 0.) { float w = p.x + 3.*sin(p.y*.012), k = smoothstep(-.25, .5, cos(w*2.*PI/2.4)), f = smoothstep(420., 300., p.y)*smoothstep(-40., 0., p.y)*smoothstep(.12, .05, slope); float far = smoothstep(60., 220., dist); alb = mix(alb, mix(uSoil*mix(1., dS, .8), uRows*(.7 + .6*small)*mix(vec3(.45, .6, .2), vec3(1.), far), mix(k, .72, far)), f); }
  vec3 strata = uRock*mix(1., dR, .85)*(.91 + .18*texture2D(tNoise, vec2(p.x*.0009, vW.y*.012 + big*.6)).g); alb = mix(alb, strata, rockW*(1. - uKind.x));
  float rough = 1.;
  if (uKind.y > .5) {                                                     // a beach: dry sand, wet sand, the last of the wave
    float s = smoothstep(5.2, 2.6, vW.y - uLevel + (mid - .5)*2.2)*smoothstep(.3, .12, slope), wet = smoothstep(.62, .16, vW.y - uLevel + (small - .5)*.06); alb = mix(alb, uSand*mix(1., dD, .5)*(.88 + .24*small), s); alb *= mix(1., .42, wet*s); rough = 1. - .86*wet*s;
  }
  float ripple = 0.;
  if (uKind.x > .5) {                                                     // dunes: wind ripples, which run across the wind and stop on the steep lee side
    float w = p.x*.94 + p.y*.34 + texture2D(tNoise, p*.02).r*2.6; float q = w*2.*PI/.34, fade = exp(-dist*.028)*smoothstep(.5, .25, slope); ripple = cos(q)*fade; float w2 = p.x*.9 + p.y*.42 + texture2D(tNoise, p*.004).g*16.; float q2 = w2*2.*PI/5.5; float f2 = exp(-dist*.0028);
    N = normalize(N + vec3(.94, 0., -.34)*(ripple*.2 + cos(q2)*f2*.035)); alb = uSand*(.9 + .2*mid)*mix(1., dD, .18*fine)*(1. + ripple*.05);
  }
  float snow = 0.;
  if (uSnow.y > uSnow.x) { snow = smoothstep(uSnow.x, uSnow.y, vW.y + (big - .5)*230. + (mid - .5)*110.)*smoothstep(.62, .3, slope + (small - .5)*.14 - (uSnow.y < 0. ? .1 : 0.)); alb = mix(alb, vec3(.86, .885, .93)*(.95 + .08*dD), snow); open = mix(open, min(1., open*1.25), snow); }
  // small relief from the detail pictures
  float hgt = mix(mix(dG, dS, soil), dR*2.4, rockW)*(1. - uKind.x)*(1. - snow*.8); vec3 dx = dFdx(vW), dy = dFdy(vW); vec3 r1 = cross(dy, N), r2 = cross(N, dx); float det = dot(dx, r1); N = normalize(abs(det)*N - sign(det)*(dFdx(hgt)*r1 + dFdy(hgt)*r2)*mix(.012, .9, smoothstep(30., 900., dist))*(uKind.x > .5 ? 0. : 1.) + 1e-9);
  float nl = dot(N, uSun), dif = mix(max(nl, 0.), clamp(nl*.6 + .4, 0., 1.)*.8, max(snow*.5, uKind.x*.12)); vec3 V = normalize(uEye - vW), Hh = normalize(V + uSun);
  vec3 col = alb*(uSunCol*dif*lit + mix(uDown, uUp, N.y*.5 + .5)*open*1.15); 
  if (snow > .01) { col += snow*uSunCol*lit*pow(max(dot(N, Hh), 0.), 40.)*.12; float sp = step(.985, texture2D(tNoise, p*3.7 + V.xz*.35).r + .16*pow(max(dot(N, Hh), 0.), 6.)); col += sp*snow*lit*uSunCol*.5*exp(-dist*.05); }
  if (rough < 1.) { vec3 R = reflect(-V, normalize(mix(N, vec3(0., 1., 0.), .7))); float fr = .02 + .98*pow(1. - max(dot(N, V), 0.), 5.); col = mix(col, skyTex(skyUv(vec3(R.x, abs(R.y), R.z)), 3.), fr*(1. - rough)); }
  gl_FragColor = vec4(air(col, vW), 1.);
}`;

export const SKY_VS = /* glsl */`varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix*mat4(mat3(viewMatrix))*vec4(position*1000., 1.); gl_Position = vec4(p.xy, p.w*.99999, p.w); }`;
export const SKY_FS = COMMON + /* glsl */`
varying vec3 vD; uniform vec4 uSkyFx;   // cloud drift, star amount, aurora, sun disc
vec3 cubic(vec2 uv){ vec2 ts = vec2(textureSize(tSky, 0)), p = uv*ts - .5, f = fract(p); p = floor(p); vec2 w0 = f*(-.5 + f*(1. - .5*f)), w1 = 1. + f*f*(-2.5 + 1.5*f), w2 = f*(.5 + f*(2. - 1.5*f)), w3 = f*f*(-.5 + .5*f), w12 = w1 + w2; vec2 t0 = (p - .5)/ts, t3 = (p + 2.5)/ts, t12 = (p + .5 + w2/w12)/ts;
  vec3 s = skyTex(vec2(t12.x, t0.y), 0.)*w12.x*w0.y + skyTex(vec2(t0.x, t12.y), 0.)*w0.x*w12.y + skyTex(t12, 0.)*w12.x*w12.y + skyTex(vec2(t3.x, t12.y), 0.)*w3.x*w12.y + skyTex(vec2(t12.x, t3.y), 0.)*w12.x*w3.y; return max(s/(w12.x*w0.y + w0.x*w12.y + w12.x*w12.y + w3.x*w12.y + w12.x*w3.y), 0.); }
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
void main(){
  vec3 d = normalize(vD); vec2 uv = skyUv(d); float up = max(d.y, 0.);
  // the clouds breathe: each point drifts a little way and is replaced by its neighbour as it fades
  vec2 warp = (texture2D(tNoise, uv*vec2(5., 3.) + uTime*.0012).rg - .5)*.006*smoothstep(0., .12, d.y); float ph = uTime/64., a = fract(ph), b = fract(ph + .5), k = abs(a*2. - 1.); float amp = uSkyFx.x*smoothstep(-.01, .16, d.y);
  vec3 col = mix(cubic(uv + warp*(1. + a) + vec2((a - .5)*amp, 0.)), cubic(uv + warp*(1. + b) + vec2((b - .5)*amp, 0.)), k);
  // fine cloud structure the picture is too small to hold
  vec2 cp = d.xz/(up + .16); float n = texture2D(tNoise, cp*.17 + uTime*.0009).r*.6 + texture2D(tNoise, cp*.52 - uTime*.0013).g*.4; float body = smoothstep(.02, .5, dot(col, vec3(.3, .5, .2))/uExpInv); col *= 1. + (n - .5)*.34*body*smoothstep(.02, .14, d.y);
  if (uSkyFx.y > 0.) { vec2 g = vec2(atan(d.x, -d.z)*2.6, d.y*3.2)*46., c = floor(g); float s = h21(c); vec2 o = fract(g) - .5 - (vec2(h21(c + 3.1), h21(c + 7.7)) - .5)*.7; float t = .75 + .25*sin(uTime*(1.2 + s*3.) + s*40.); col += uSkyFx.y*step(.93, s)*exp(-dot(o, o)*150.)*(s - .92)*14.*t*vec3(.8, .9, 1.)*smoothstep(.03, .3, d.y); }
  if (uSkyFx.z > 0.) {                                                    // slow curtains over the photographed ones
    float x = atan(d.x, -d.z), e = d.y; for (int i = 0; i < 3; i++) { float f = float(i), base = .13 + f*.1 + .06*sin(x*1.9 + f*2.1 + uTime*.045) + .03*sin(x*5.1 - uTime*.07 + f), r = e - base; float ray = texture2D(tNoise, vec2(x*1.4 + f*.3 + uTime*.004, .1 + f*.2 + uTime*.003)).r; float ray2 = texture2D(tNoise, vec2(x*6. - uTime*.011, f*.31)).g; float c = smoothstep(-.012, .012, r)*exp(-max(r, 0.)*(7. + 5.*f))*smoothstep(.35, .75, ray)*(.45 + .8*ray2); col += uSkyFx.z*c*mix(vec3(.06, .62, .3), vec3(.3, .2, .62), smoothstep(.05, .34, r)); } }
  float cs = max(dot(d, uSunVis), 0.); col += uSunCol*uSkyFx.w*(smoothstep(.99992, .99997, cs)*5. + pow(cs, 900.)*.5 + pow(cs, 60.)*.045)*uAir;
  if (d.y < .02) { vec3 hz = uHazeCol.x < 0. ? skySoft(d) : uHazeCol; col = mix(col, hz, smoothstep(.02, -.02, d.y)); }
  // The mist bank reaches the horizon: seen against the sky it is a long way through.
  if (uMist.z > 0.) { float far = uEye.y < uMist.y ? 1. : 0.; vec3 wp = uEye + d*(d.y < -.002 ? min(26000., (uEye.y - uMist.x)/-d.y) : 14000.); if (d.y < 0. || far > .5) col = mix(air(col, wp), col, smoothstep(0., .1, d.y)); }
  gl_FragColor = vec4(col, 1.);
}`;

const WAVES = [[.22, 64, .3, .5, 0], [-.42, 37, .2, .55, 1.7], [.78, 21, .11, .6, 4.1], [-.95, 12.5, .06, .6, 2.6], [.35, 8.2, .034, .5, 5.3], [1.4, 5.1, .02, .5, .9], [-1.9, 3.3, .012, .4, 3.3], [2.6, 2.1, .007, .3, 1.2]];
const wave = (w: number[]) => { const k = 2 * Math.PI / w[1]; return { k, sp: Math.sqrt(9.81 * k), dx: Math.sin(w[0]), dz: Math.cos(w[0]), a: w[2], q: Math.min(w[3], .9 / (k * w[2] * 8)), ph: w[4] }; };
const f = (n: number) => n.toFixed(5);
export const WATER_VS = COMMON + /* glsl */`
uniform float uWave, uSea; uniform sampler2D tDepF, tDepN; uniform vec3 uFar, uNear; varying vec3 vW; varying vec2 vRest; varying float vCrest;
float depthAt(vec2 p){ vec2 a = vec2(p.x - uFar.x, -p.y - uFar.y)/uFar.z, n = vec2(p.x - uNear.x, -p.y - uNear.y)/uNear.z, e = abs(n - .5)*2.; float d = textureLod(tDepF, a, 0.).r, m = max(e.x, e.y); return m < 1. ? mix(textureLod(tDepN, n, 0.).r, d, smoothstep(.8, .98, m)) : d; }
void main(){ vec3 p = position; vRest = p.xz; vCrest = 0.; float dist = distance(p.xz, uEye.xz), dep = depthAt(p.xz), A = uWave*uSea*smoothstep(0., 5., dep);
  if (uSea > .5) {
    float t = uTime; vec3 o = vec3(0.); ${WAVES.slice(0, 5).map(wave).map(w => `{ float F = ${f(w.k)}*(p.x*${f(w.dx)} + p.z*${f(w.dz)}) - ${f(w.sp)}*t + ${f(w.ph)}, a = A*${f(w.a)}*smoothstep(${f(2 * Math.PI / w.k * 40)}, ${f(2 * Math.PI / w.k * 12)}, dist); o += vec3(${f(w.q * w.dx)}*cos(F), sin(F), ${f(w.q * w.dz)}*cos(F))*a; }`).join('\n    ')}
    // and on the shore: long low waves that stand up in the shallows, fold and run out
    float far = smoothstep(260., 90., dist), ph = dep*2.6 + t*.62 + .5*sin(p.x*.05 + t*.05), s = pow(.5 + .5*sin(ph), 5.), w = smoothstep(.12, .7, dep)*smoothstep(4.2, 1.3, dep); vCrest = s*w*far; p += o; p.y += vCrest*.42 + .07*sin(t*.62 + p.x*.03)*far;
  }
  vW = p; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`;
export const WATER_FS = COMMON + /* glsl */`
uniform sampler2D tReflect, tDepF, tDepN; uniform vec3 uFar, uNear, uDeep, uShallow; uniform vec2 uRes; uniform float uWave, uSea, uGlit; varying vec3 vW; varying vec2 vRest; varying float vCrest;
float depthAt(vec2 p){ vec2 a = vec2(p.x - uFar.x, -p.y - uFar.y)/uFar.z, n = vec2(p.x - uNear.x, -p.y - uNear.y)/uNear.z, e = abs(n - .5)*2.; float d = texture2D(tDepF, a).r, m = max(e.x, e.y); return m < 1. ? mix(texture2D(tDepN, n).r, d, smoothstep(.8, .98, m)) : d; }
void main(){
  vec3 V = uEye - vW; float dist = length(V); V /= dist; float t = uTime, dep = depthAt(vRest); vec2 s = vec2(0.), p = vRest;
  ${WAVES.map(wave).map(w => `{ float F = ${f(w.k)}*(p.x*${f(w.dx)} + p.y*${f(w.dz)}) - ${f(w.sp)}*t + ${f(w.ph)}, a = uSea*${f(w.a * w.k)}*smoothstep(${f(2 * Math.PI / w.k * 60)}, ${f(2 * Math.PI / w.k * 8)}, dist); s -= vec2(${f(w.dx)}, ${f(w.dz)})*cos(F)*a; }`).join('\n  ')}
  // wind ripples in patches: some of the water is glass, some is brushed
  vec2 q = p*.16; float patchy = smoothstep(.36, .7, texture2D(tNoise, p*.0032 + t*.0007).r); vec4 r1 = texture2D(tNoise, q + vec2(t*.021, t*.013)), r2 = texture2D(tNoise, q*2.63 - vec2(t*.027, -t*.017)), r3 = texture2D(tNoise, q*.23 + vec2(-t*.004, t*.006));
  s += ((r1.ba - .5)*.5 + (r2.ba - .5)*.35*exp(-dist*.02) + (r3.ba - .5)*.4)*mix(.12, .5, patchy)*uWave*smoothstep(0., .6 + uSea*2.4, dep);
  // far off, many waves share a pixel: flatten what cannot be seen and let it widen the glitter instead
  float flat1 = 1./(1. + dist*.0035); vec3 N = normalize(vec3(s.x*flat1, 1., s.y*flat1)); float nv = max(dot(N, V), .015), fr = .02 + .98*pow(1. - nv, 5.); 
  vec2 uv = gl_FragCoord.xy/uRes; vec2 off = vec2(s.x, abs(s.y)*.5 + s.y)*vec2(.16, .38)*flat1; vec3 refl = texture2D(tReflect, clamp(uv + off, .002, .998)).rgb*.6 + texture2D(tReflect, clamp(uv + off*1.7 + vec2(0., .004), .002, .998)).rgb*.4;
  if (uSea > .5) { vec3 R = reflect(-V, N); R.y = abs(R.y); refl = mix(refl, skyTex(skyUv(R), 2.5), .65); }
  float tint = 1. - exp(-max(dep, 0.)*.55); vec3 body = mix(uShallow, uDeep, tint)*(uUp*1.1 + uSunCol*.24*max(uSun.y, .12)); vec3 col = mix(body, refl, fr);
  // the sun's road
  vec3 Hh = normalize(V + uSunVis); float nh = max(dot(N, Hh), 0.), rgh = mix(900., 130., clamp(dist*.0035, 0., 1.))*mix(1., .3, clamp(uWave, 0., 1.)*(1. - uSea)); float gl = pow(nh, rgh)*(rgh*.02 + .4); float seen = smoothstep(.12, .7, dot(refl, vec3(.35, .45, .2))/max(.05, dot(skySoft(uSunVis), vec3(.35, .45, .2)))); col += uSunCol*uAir*gl*uGlit*seen*smoothstep(0., .5, dep);
  if (uSea > .5) {                                                        // foam: on the folding wave, and in the lace it leaves behind
    float n = texture2D(tNoise, p*.35 + vec2(t*.01, 0.)).r, n2 = texture2D(tNoise, p*1.35 - t*.008).g, lace = smoothstep(.055, .0, abs(n*.55 + n2*.45 - .5)); float ph = dep*2.6 + t*.62 + .5*sin(p.x*.05 + t*.05), back = pow(.5 + .5*sin(ph + 1.05), 3.)*smoothstep(1.5, .1, dep); 
    float foam = smoothstep(.5, .95, vCrest + (n2 - .5)*.9 + (n - .5)*.7)*.9 + lace*back*.55*smoothstep(.35, .62, n) + smoothstep(.09, .01, dep + (n - .5)*.1)*(.25 + .6*n2); vec3 fc = (uSunCol*.17 + uUp*.75); col = mix(col, fc, clamp(foam, 0., .92)*exp(-dist*.006)); col += uShallow*uSunCol*vCrest*.35*exp(-dist*.01);
  }
  float edge = smoothstep(0., uSea > .5 ? .05 : .12, dep + (uSea > .5 ? .07*sin(t*.62 + p.x*.03) : 0.)); gl_FragColor = vec4(air(col, vW), edge);
}`;

export const TREE_VS = COMMON + GROUND + /* glsl */`
attribute vec4 aT; attribute vec4 aS; uniform vec4 uCard; varying vec2 vUv, vG; varying vec3 vW, vR; varying float vHue;
void main(){ vec3 b = aT.xyz; vec2 to = normalize(uEye.xz - b.xz); vec3 R = vec3(to.y, 0., -to.x); float flip = aS.y > .5 ? -1. : 1.; float h = aT.w*uCard.x, sway = position.y*position.y*(sin(uTime*.7 + b.x*.05 + b.z*.03) + .5*sin(uTime*1.9 + b.x*.3))*.012*aT.w*uCard.z;
  vW = b + R*(position.x*h*.625 + sway) + vec3(0., position.y*h - aT.w*.012, 0.); vUv = vec2((position.x*flip + .5 + aS.x)*.25, position.y); vG = b.xz; vR = R*flip; vHue = aS.z; gl_Position = projectionMatrix*viewMatrix*vec4(vW, 1.); }`;
export const TREE_FS = COMMON + GROUND + /* glsl */`
uniform sampler2D tTree, tTreeN; uniform vec3 uTint; uniform vec2 uSnowy; uniform float uLevel; varying vec2 vUv, vG; varying vec3 vW, vR; varying float vHue;
void main(){ if (uClip > .5 && vW.y < uLevel) discard; vec4 c = texture2D(tTree, vUv); float a = smoothstep(.12, .62, c.a); if (a < .03) discard; vec3 m = texture2D(tTreeN, vUv).rgb; vec2 nx = m.rg*2. - 1.; float nz = sqrt(max(.05, 1. - dot(nx, nx))); vec3 F = normalize(vec3(uEye.x - vG.x, 0., uEye.z - vG.y)), N = normalize(vR*nx.x + vec3(0., nx.y, 0.) + F*nz);
  vec3 A, B; float near; groundMaps(vG + vec2(uSun.x, uSun.z)*3., A, B, near); float lit = mix(A.b, 1., .35 + .4*vUv.y), open = m.b*m.b; vec3 alb = c.rgb*c.rgb*(.35 + .65*c.rgb)*uTint*(.72 + .56*vHue); 
  float snow = uSnowy.x*smoothstep(.0, .62, nx.y + (texture2D(tNoise, vUv*vec2(3., 2.) + vHue).r - .5)*.4)*smoothstep(.3, .85, open + .1); alb = mix(alb*.7, vec3(.74, .79, .87), snow*.85);
  vec3 V = normalize(uEye - vW); float nl = dot(N, uSun), dif = clamp(nl*.75 + .25, 0., 1.), thru = pow(max(dot(-V, uSun), 0.), 5.)*(1. - snow)*open; vec3 col = alb*(uSunCol*lit*(dif*dif*mix(.55, 1., open) + thru*.9) + mix(uDown, uUp, N.y*.5 + .5)*mix(.22, 1.1, open)); 
  col += uSunCol*lit*thru*.012; gl_FragColor = vec4(air(col, vW), a); }`;

export const BLADE_VS = COMMON + GROUND + /* glsl */`
attribute vec4 aT; attribute vec4 aS; uniform vec4 uBlade; uniform vec3 uBase, uTip; varying vec3 vC, vW, vN; varying float vY, vLit, vOpen;
void main(){ float y = position.y, dist = distance(aT.xz, uEye.xz), h = aT.w; vec3 A, B; float near; groundMaps(aT.xz, A, B, near); vLit = A.b; vOpen = B.r;
  float ang = aS.x*6.2832; vec2 f = vec2(cos(ang), sin(ang)); float gust = textureLod(tNoise, aT.xz*.008 + vec2(-uTime*.035, uTime*.012), 0.).r, w = (gust - .35)*1.1 + .12*sin(uTime*2.1 + aS.y*20.)*gust; 
  vec2 lean = f*(.18 + .5*aS.y)*y*y*h*.62 + vec2(-.8, .35)*w*y*y*h*.7; float wide = uBlade.x*(.6 + .8*aS.z)*max(1., dist*uBlade.y)*mix(1. - y*.86, y < .55 ? .5 : 1.7 - 1.5*abs(y - .75)*2., uBlade.z);
  vec3 p = aT.xyz; vec2 toE = normalize(uEye.xz - aT.xz); vec2 side = normalize(mix(vec2(-f.y, f.x), vec2(toE.y, -toE.x), .55)); p.xz += lean + side*position.x*wide; p.y += y*h*(1. - .22*dot(lean, lean)/(h*h)) - .02;
  vN = normalize(vec3(lean.x*.4 + side.y*position.x*1.2, .75, lean.y*.4 - side.x*position.x*1.2)); vY = y; float hue = textureLod(tNoise, aT.xz*.013, 0.).g; vC = mix(uBase, uTip*(.62 + .76*hue)*(.78 + .44*aS.w), smoothstep(uBlade.z > .5 ? .35 : 0., uBlade.z > .5 ? .62 : 1., y)); vW = p; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`;
export const BLADE_FS = COMMON + /* glsl */`
varying vec3 vC, vW, vN; varying float vY, vLit, vOpen;
void main(){ vec3 V = normalize(uEye - vW), N = normalize(vN); float thru = pow(max(dot(-V, uSun), 0.), 3.); vec3 col = vC*(uSunCol*vLit*(max(dot(N, uSun), 0.)*.5 + .06 + thru*.85*vY) + uUp*(.18 + .72*vY)*mix(.6, 1., vOpen)); gl_FragColor = vec4(air(col, vW), 1.); }`;

export const FLOWER_VS = COMMON + GROUND + /* glsl */`
attribute vec4 aT; attribute vec4 aS; attribute vec3 aC; varying vec2 vP; varying vec3 vC, vW; varying float vLit;
void main(){ float dist = distance(aT.xz, uEye.xz), h = aT.w; vec3 A, B; float near; groundMaps(aT.xz, A, B, near); vLit = A.b; float gust = textureLod(tNoise, aT.xz*.008 + vec2(-uTime*.035, uTime*.012), 0.).r, w = (gust - .35)*1.1 + .1*sin(uTime*2. + aS.y*20.)*gust; vec3 p = aT.xyz + vec3(-.8*w*h*.5, h, .35*w*h*.5); vec2 to = normalize(uEye.xz - aT.xz); vec3 R = vec3(to.y, 0., -to.x), U = normalize(vec3(to.x*.55, .8, to.y*.55)); float s = (.013 + .014*aS.x)*max(1., dist*.055); p += (R*position.x + U*position.y)*s; vP = position.xy; vC = aC*(.8 + .4*aS.y); vW = p; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`;
export const FLOWER_FS = COMMON + /* glsl */`
varying vec2 vP; varying vec3 vC, vW; varying float vLit;
void main(){ float r = length(vP), a = atan(vP.y, vP.x); float e = .72 + .24*abs(cos(a*2.5)); if (r > e) discard; vec3 c = mix(vC*vC, vec3(.7, .45, .05), smoothstep(.26, .2, r)); vec3 V = normalize(uEye - vW); float thru = pow(max(dot(-V, uSun), 0.), 3.); gl_FragColor = vec4(air(c*(uSunCol*vLit*(.32 + thru*.9) + uUp*.9)*(.6 + .5*r), vW), 1.); }`;

/** Snow, motes, fireflies, leaves: a box of points around the camera that wraps as it falls. */
export const AIR_VS = COMMON + /* glsl */`
attribute vec4 aT; uniform vec4 uAirBox; uniform vec3 uAirCol; uniform float uAirKind, uPx; varying vec4 vC; varying float vK;
void main(){ vec3 b = uAirBox.xyz, p = aT.xyz*b; float t = uTime, s = aT.w; vK = uAirKind;
  if (uAirKind < .5) p += vec3(sin(t*.5 + s*30.)*.5 - t*.35, -t*(.7 + .5*s), cos(t*.4 + s*50.)*.5); else if (uAirKind < 1.5) p += vec3(-t*.18 + sin(t*.3 + s*40.)*.4, sin(t*.23 + s*60.)*.5, cos(t*.21 + s*20.)*.5); else if (uAirKind < 2.5) p += vec3(sin(t*.31 + s*40.)*1.4, sin(t*.43 + s*60.)*.6, cos(t*.27 + s*20.)*1.4); else p += vec3(sin(t*.8 + s*30.) - t*.5, -t*(.45 + .3*s), cos(t*.7 + s*50.));
  vec3 c = uEye + vec3(0., uAirBox.w, -b.z*.5); p = mod(p - c + b*.5, b) - b*.5 + c; float dist = distance(p, uEye); vec4 q = projectionMatrix*viewMatrix*vec4(p, 1.); gl_Position = q; float size = uAirKind < .5 ? .014 + .016*s : uAirKind < 1.5 ? .012 : uAirKind < 2.5 ? .03 : .05; gl_PointSize = clamp(size*uPx/max(q.w, .2), 1., uPx*.03);
  float cs = max(dot(normalize(p - uEye), uSunVis), 0.), glow = uAirKind < .5 ? .55 : uAirKind < 1.5 ? pow(cs, 6.)*1.6 + .06 : uAirKind < 2.5 ? 5.*pow(max(0., sin(t*(.5 + s*.7) + s*90.)), 6.) : .5; vC = vec4((uAirKind < .5 || uAirKind > 2.5 ? uAirCol*(uUp*1.3 + uSunCol*.2) : uAirCol)*glow, smoothstep(.5, 1.6, dist)*smoothstep(b.z, b.z*.6, dist)); }`;
export const AIR_FS = /* glsl */`precision highp float; varying vec4 vC; varying float vK; void main(){ vec2 p = gl_PointCoord*2. - 1.; float r = dot(p, p); if (r > 1.) discard; float a = vK > 2.5 ? smoothstep(1., .6, dot(p*vec2(1., 1.9), p*vec2(1., 1.9))) : exp(-r*3.)*(1. - r); gl_FragColor = vec4(vC.rgb, vC.a*a); }`;

/** A sea of cloud: a slow, rounded surface that thins out where it meets the ground. */
export const CLOUD_LIB = /* glsl */`
uniform sampler2D tDepF; uniform vec3 uFar; uniform vec3 uDeck;   // level, height of the billows, size
float puff(vec2 p, float dist){ vec2 q = p/uDeck.z + vec2(uTime*.0009, -uTime*.0004); vec4 a = textureLod(tNoise, q, 0.), b = textureLod(tNoise, q*3.1 + vec2(-uTime*.0011, .4), 0.), c = textureLod(tNoise, q*8.7 + uTime*.0013, 0.); float big = a.r*.62 + a.g*.38, m = min(1., abs(b.r*2. - 1.)*2.), s = min(1., abs(c.g*2. - 1.)*2.); return big*1.15 + (m*.42 + s*.15*smoothstep(5000., 600., dist))*smoothstep(.25, .6, big) - .55; }
float gapAt(vec2 p){ return textureLod(tDepF, vec2(p.x - uFar.x, -p.y - uFar.y)/uFar.z, 0.).r; }`;
export const CLOUD_VS = COMMON + CLOUD_LIB + /* glsl */`varying vec3 vW; void main(){ vec3 p = position; float d = distance(p.xz, uEye.xz); p.y = uDeck.x + puff(p.xz, d)*uDeck.y; vW = p; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`;
export const CLOUD_FS = COMMON + CLOUD_LIB + /* glsl */`varying vec3 vW; void main(){
  float dist = distance(vW, uEye), e = 14. + dist*.012, h = puff(vW.xz, dist), hx = puff(vW.xz + vec2(e, 0.), dist), hz = puff(vW.xz + vec2(0., e), dist); vec3 N = normalize(vec3(-(hx - h)*uDeck.y/e, 1., -(hz - h)*uDeck.y/e)), V = normalize(uEye - vW);
  // light walks into cloud: shade by how much billow stands toward the sun, and let thin tops glow
  vec2 s = normalize(uSun.xz); float block = 0.; for (int i = 1; i < 5; i++) { float r = float(i*i)*38.; block += max(0., puff(vW.xz + s*r, dist)*uDeck.y - h*uDeck.y - r*uSun.y*1.1)/uDeck.y; } float lit = exp(-block*2.6), top = smoothstep(-.35, .45, h), nl = dot(N, uSun)*.5 + .5, back = pow(max(dot(-V, uSun), 0.), 6.);
  vec3 col = uSunCol*lit*(nl*nl*.085 + back*.075*top) + uUp*mix(.1, .42, top)*(.55 + .45*N.y); float ground = gapAt(vW.xz) + (vW.y - uDeck.x), a = smoothstep(-6., 46., ground);
  gl_FragColor = vec4(air(col, vW), a); }`;
