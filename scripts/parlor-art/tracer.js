// Small path tracer for the Parlor's still art (pieces, boards, dominoes, rooms). Runs in a headless browser on the
// GPU, using only packages the app already has (three, three-mesh-bvh). Nothing here ships to players: the output is
// a handful of WebP files. See render.mjs.
import * as THREE from 'three';
import { MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, BVHShaderGLSL, SAH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const TEX = { none: 0, wood: 1, marble: 2, felt: 3, chess: 4, stone: 5, leather: 6, parquet: 7, books: 8, plaster: 9, ivory: 10, rug: 11, glow: 12 };
/** part = { geo, mat } ; mat = { color, color2, rough, metal, coat, emit, tex, scale } */
export function buildScene(parts) {
  const mats = [], geos = [];
  for (const { geo, mat } of parts) {
    let i = mats.indexOf(mat); if (i < 0) { i = mats.length; mats.push(mat); }
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.setAttribute('mid', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(i), 1));
    geos.push(g);
  }
  const geo = mergeGeometries(geos);
  const nm = new Float32Array(geo.attributes.position.count * 4);
  for (let i = 0; i < geo.attributes.position.count; i++) { nm[i * 4] = geo.attributes.normal.getX(i); nm[i * 4 + 1] = geo.attributes.normal.getY(i); nm[i * 4 + 2] = geo.attributes.normal.getZ(i); nm[i * 4 + 3] = geo.attributes.mid.getX(i); }
  geo.setAttribute('nm', new THREE.BufferAttribute(nm, 4));
  geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, i) => i));
  const bvh = new MeshBVH(geo, { strategy: SAH, maxLeafTris: 4 });
  return { bvh, geo, mats };
}

const FRAG = /* glsl */`
precision highp float; precision highp int; precision highp isampler2D; precision highp usampler2D;
${BVHShaderGLSL.common_functions}
${BVHShaderGLSL.bvh_struct_definitions}
${BVHShaderGLSL.bvh_ray_functions}
#define NM 48
#define NL 12
uniform BVH bvh; uniform sampler2D nmTex; uniform sampler2D prev;
uniform vec3 mCol[NM]; uniform vec3 mCol2[NM]; uniform vec4 mP[NM]; uniform vec3 mEmit[NM]; uniform vec2 mTex[NM];
uniform vec4 lPos[NL]; uniform vec3 lCol[NL]; uniform int nLights;
uniform vec3 camPos, camX, camY, camZ; uniform vec4 cam; // ortho? , halfW , halfH , focusDist
uniform float aperture; uniform vec2 res; uniform uint frame; uniform int mode; uniform int bounces; uniform int env; uniform float catcherY;
in vec2 vUv; out vec4 outC;
uint seed;
uint pcg(){ seed = seed*747796405u + 2891336453u; uint w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u; return (w >> 22u) ^ w; }
float R(){ return float(pcg()) / 4294967296.0; }
float h3(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float noise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+17.1; a*=.5; } return s; }
// Long-grain wood along x: growth rings, streaks and fine pores.
vec3 wood(vec3 p, vec3 a, vec3 b){
  vec3 q = vec3(p.x*.22, p.y, p.z);
  float r = length(q.yz*1.3 + vec2(.35,.6)) + .32*fbm(q*2.2);
  float rings = .5+.5*sin(r*34. + 3.*fbm(q*5.));
  float streak = fbm(vec3(p.x*.9, p.y*22., p.z*22.));
  float pores = smoothstep(.62,.8, noise(vec3(p.x*7., p.y*120., p.z*120.)));
  vec3 c = mix(a, b, clamp(rings*.55 + streak*.65 - .18, 0., 1.));
  return c * (1. - .32*pores) * (.86 + .28*fbm(q*1.4+4.));
}
vec3 marble(vec3 p, vec3 a, vec3 b, float s){
  vec3 q = p*s; vec3 w = vec3(fbm(q+3.1), fbm(q+7.7), fbm(q+1.3));
  float v = abs(sin((q.x + q.z*.6 + 4.5*w.x + 1.5*w.y)*1.7)); v = pow(1.-v, 13.);
  float fine = pow(1.-abs(sin((q.x*1.3 - q.z*1.9 + 6.*w.z)*2.1)), 16.);
  return mix(a*(.78+.5*w.y), b, clamp(v*.42 + fine*.26, 0., 1.));
}
vec3 albedo(int m, vec3 p, vec3 n, inout float rough, inout vec3 emit){
  int t = int(mTex[m].x); float s = mTex[m].y; vec3 a = mCol[m], b = mCol2[m];
  if(t==1) return wood(p*s, a, b);
  if(t==2) return marble(p, a, b, s);
  if(t==3){ float f = noise(p*vec3(90.,90.,90.)*s); return a*(.72+.5*f)*(.9+.2*fbm(p*3.)); }
  if(t==4){ // chessboard squares, each cut from its own piece of timber
    vec2 c = floor(p.xz); vec2 f = fract(p.xz); float k = mod(c.x+c.y, 2.); float id = h3(vec3(c, 5.));
    vec3 q = vec3(f.x + id*31., id*7., f.y*1. + id*13.);
    vec3 col = k < .5 ? wood(q*1.15, a, a*vec3(.80,.70,.55)) : wood(q*1.15, b, b*vec3(.42,.36,.32));
    col *= .88 + .24*id; float e = min(min(f.x,1.-f.x),min(f.y,1.-f.y)); return col * mix(.35, 1., smoothstep(0., .012, e)); }
  if(t==5){ // stone board squares
    vec2 c = floor(p.xz); vec2 f = fract(p.xz); float k = mod(c.x+c.y, 2.); float id = h3(vec3(c, 5.)); vec3 q = vec3(p.x+id*19., 0., p.z+id*23.);
    vec3 col = k < .5 ? marble(q, a, a*vec3(.62,.52,.40), .9) : marble(q, b, vec3(.30,.40,.32), 1.1);
    float e = min(min(f.x,1.-f.x),min(f.y,1.-f.y)); if(e < .014){ rough=.25; return vec3(.55,.38,.14); } return col*(.92+.16*id); }
  if(t==6){ float f = fbm(p*26.*s); return a*(.7+.6*f); }
  if(t==7){ float row=floor(p.z*4.); float x = p.x + h3(vec3(row,1.,2.))*3.; float id=h3(vec3(floor(x*.8),row,9.)); vec2 f=vec2(fract(x*.8),fract(p.z*4.)); vec3 c=wood(vec3(p.x+id*20.,id*5.,p.z+id*9.), a, b)*(.75+.5*id); return c*mix(.3,1.,smoothstep(0.,.02,min(f.y,1.-f.y))*smoothstep(0.,.006,min(f.x,1.-f.x))); }
  if(t==9) return a*(.85+.3*fbm(p*4.));
  if(t==10){ float f=fbm(vec3(p.x*3.,p.y*3.,p.z*14.)*s); return a*(.93+.12*f); }
  if(t==11){ vec2 u=p.xz; float d=max(abs(u.x)*.66,abs(u.y+2.9)); vec2 q=abs(fract(u*3.2)-.5); float dia=smoothstep(.30,.24,q.x+q.y)*smoothstep(.10,.15,q.x+q.y); vec3 c=mix(a,b,dia*.35); if(d>1.55) c=mix(a*.45,b,.25+.3*dia); c=mix(c,b,.6*smoothstep(.03,.015,abs(d-1.55))+.6*smoothstep(.02,.01,abs(d-1.95))); return c*(.6+.6*noise(p*70.)); }
  return a;
}
vec3 envLight(vec3 d, bool spec){
  if(env==0) return vec3(0.);
  if(env==1||env==3){ // studio: big warm key from the upper left, cool rim behind, soft top, dim surround
    vec3 c = vec3(.10,.10,.11) + vec3(.20)*smoothstep(-.2,1.,d.y);
    if(spec){ float key = smoothstep(.915,.945, dot(d, normalize(vec3(-.62,.66,.36)))); c += key*vec3(13.,11.4,9.4);
    if(env==1){ float rim = smoothstep(.945,.965, dot(d, normalize(vec3(.62,.42,-.74)))); c += rim*vec3(8.,8.8,10.5); } }
    float top = smoothstep(.93,.99, d.y); c += top*vec3(2.2,2.1,2.);
    float strip = smoothstep(.05,.02, abs(d.x-.62))*smoothstep(.0,.2,d.y)*step(0.,d.z); c += strip*vec3(1.6,1.5,1.4);
    return c; }
  if(env==4) return vec3(.007,.013,.034)*(1.3-.6*d.y); // rainy blue night outside the train
  return vec3(.20,.12,.07)*(.6+.5*d.y);
}
bool hit(vec3 o, vec3 d, out vec3 p, out vec3 n, out vec3 gn, out int m, out float dist){
  uvec4 fi=uvec4(0u); vec3 bc=vec3(0.); float side=1.; gn=vec3(0,1,0); dist=0.;
  if(!bvhIntersectFirstHit(bvh, o, d, fi, gn, bc, side, dist)) return false;
  vec4 a = textureSampleBarycoord(nmTex, bc, fi.xyz); n = normalize(a.xyz); if(dot(n,gn)<0.) n=-n; if(dot(n,-d)<.02) n=normalize(n - d*(.02+dot(n,d)));
  m = int(a.w+.5); p = o + d*dist; return true; }
bool vis(vec3 o, vec3 d, float maxD){ vec3 p,n,g; int m; float t; vec3 oo=o; 
  for(int i=0;i<3;i++){ if(!hit(oo,d,p,n,g,m,t)) return true; if(t>maxD) return true; if(dot(mEmit[m],vec3(1.))>0.){ oo=p+d*.002; maxD-=t+.002; continue; } return false; } return true; }
void basis(vec3 n, out vec3 t, out vec3 b){ t = normalize(abs(n.y)<.9? cross(n,vec3(0,1,0)):cross(n,vec3(1,0,0))); b=cross(n,t); }
vec3 cosDir(vec3 n){ vec3 t,b; basis(n,t,b); float r=sqrt(R()), a=6.2831853*R(); return normalize(t*r*cos(a)+b*r*sin(a)+n*sqrt(max(0.,1.-r*r))); }
vec3 ggx(vec3 n, float rough){ float a=rough*rough, u=R(), ph=6.2831853*R(); float c=sqrt((1.-u)/(1.+(a*a-1.)*u)), s=sqrt(max(0.,1.-c*c)); vec3 t,b; basis(n,t,b); return normalize(t*s*cos(ph)+b*s*sin(ph)+n*c); }
vec3 trace(vec3 o, vec3 d, out float cover, out float onCatcher){
  vec3 L=vec3(0.), T=vec3(1.); bool spec=true; cover=0.; onCatcher=0.;
  for(int b=0;b<bounces;b++){
    vec3 p,n,g; int m; float t; 
    if(!hit(o,d,p,n,g,m,t)){ L += T*envLight(d, spec); break; }
    if(b==0){ if(p.y < catcherY) onCatcher=1.; else cover=1.; }
    vec3 emit=mEmit[m]; float rough=mP[m].x, metal=mP[m].y, coat=mP[m].z; 
    vec3 col=albedo(m,p,g,rough,emit); if(b==0 && p.y<catcherY) { col=vec3(.5); coat=0.; metal=0.; }
    if(dot(emit,vec3(1.))>0.){ if(spec || mP[m].w>.5) L += T*emit; if(mP[m].w<.5) break; }
    vec3 v=-d;
    if(metal>.5){ vec3 h=ggx(n,rough); vec3 r=reflect(d,h); if(dot(r,g)<=0.) break; float f=pow(1.-max(0.,dot(v,h)),5.); T*=mix(col,vec3(1.),f); o=p+g*.0015; d=r; spec=true; }
    else {
      float c=max(0.,dot(v,n)); float F=coat*(.045+.955*pow(1.-c,5.));
      float ps=clamp(max(F, coat>0.?.28:0.),0.,.9); if(b>1) ps=F;
      if(R()<ps){ T*=F/ps; vec3 h=ggx(n,rough); vec3 r=reflect(d,h); if(dot(r,g)<=0.) break; o=p+g*.0015; d=r; spec=true; }
      else { T*=col*(1.-F)/(1.-ps); o=p+g*.0015;
        if(nLights>0){ int i=int(R()*float(nLights)); vec3 tl=lPos[i].xyz-o; float D=length(tl), rad=lPos[i].w; vec3 ld=tl/D; float cm=sqrt(max(0.,1.-rad*rad/(D*D)));
          float z=1.-R()*(1.-cm), ph=6.2831853*R(), s=sqrt(max(0.,1.-z*z)); vec3 tt,bb; basis(ld,tt,bb); vec3 q=normalize(tt*s*cos(ph)+bb*s*sin(ph)+ld*z); float nl=dot(n,q);
          if(nl>0. && dot(g,q)>0. && vis(o,q,D-rad*1.05)) L += T*lCol[i]*nl*2.*(1.-cm)*float(nLights); }
        d=cosDir(n); if(dot(d,g)<=0.) break; spec=false; } }
    if(b>2){ float q=max(T.x,max(T.y,T.z)); if(R()>q) break; T/=q; }
  }
  return min(L, vec3(env==2||env==4 ? 7. : 16.));
}
void main(){
  uvec2 px=uvec2(gl_FragCoord.xy); seed = px.x*1973u + px.y*9277u + frame*26699u + 1u; pcg(); seed ^= frame*7919u; pcg();
  vec2 j=(gl_FragCoord.xy + vec2(R(),R()) -.5)/res*2.-1.; vec3 o,d;
  if(cam.x>.5){ o=camPos+camX*j.x*cam.y+camY*j.y*cam.z; d=-camZ; }
  else { vec3 f=normalize(-camZ+camX*j.x*cam.y+camY*j.y*cam.z); vec3 fp=camPos+f*(cam.w/dot(f,-camZ)); float r=aperture*sqrt(R()), a=6.2831853*R(); o=camPos+camX*r*cos(a)+camY*r*sin(a); d=normalize(fp-o); }
  float cv,cc; vec3 L=trace(o,d,cv,cc);
  vec4 s = mode==0 ? vec4(L*cv,cv) : mode==1 ? vec4(vec3(dot(L,vec3(.33333))*cc),cc) : vec4(L,1.);
  outC = texelFetch(prev, ivec2(gl_FragCoord.xy), 0) + s;
}`;

const far = (d, cosA, color) => { const l = Math.hypot(...d); return { pos: d.map(v => v / l * 60), r: 60 * Math.sqrt(1 - cosA * cosA), color }; };
/** The studio key and rim as directly sampled lights (the same ones envLight shows in reflections). */
export const STUDIO = [far([-.62, .66, .36], .93, [13, 11.4, 9.4]), far([.62, .42, -.74], .955, [8, 8.8, 10.5])];

export class Tracer {
  constructor() {
    this.r = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true }); this.r.autoClear = false;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.quad); this.cam = new THREE.Camera();
  }
  /** Returns the averaged float RGBA image, bottom row first. */
  async render(sc, o) {
    const { w, h, spp } = o, arr = (n, f) => Array.from({ length: n }, (_, i) => f(i));
    const V = c => (c ? new THREE.Vector3(...c) : new THREE.Vector3());
    const st = new MeshBVHUniformStruct(); st.updateFrom(sc.bvh); const nm = new FloatVertexAttributeTexture(); nm.updateFrom(sc.geo.attributes.nm);
    const m = i => sc.mats[i] ?? {};
    const back = new THREE.Vector3().subVectors(V(o.pos), V(o.at)).normalize(), X = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), back).normalize(), Y = new THREE.Vector3().crossVectors(back, X);
    const L = o.lights ?? STUDIO;
    const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: 'out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: FRAG.replace(/^\s*precision[^\n]*\n/, '\n'),
      uniforms: { bvh: { value: st }, nmTex: { value: nm }, prev: { value: null }, mCol: { value: arr(48, i => V(m(i).color)) }, mCol2: { value: arr(48, i => V(m(i).color2 ?? m(i).color)) }, mP: { value: arr(48, i => new THREE.Vector4(m(i).rough ?? .5, m(i).metal ?? 0, m(i).coat ?? 1, m(i).lampshade ? 1 : 0)) }, mEmit: { value: arr(48, i => V(m(i).emit)) }, mTex: { value: arr(48, i => new THREE.Vector2(m(i).tex ?? 0, m(i).scale ?? 1)) },
        lPos: { value: arr(12, i => (L[i] ? new THREE.Vector4(...L[i].pos, L[i].r) : new THREE.Vector4(0, 0, 0, 1))) }, lCol: { value: arr(12, i => V(L[i]?.color)) }, nLights: { value: L.length },
        camPos: { value: V(o.pos) }, camX: { value: X }, camY: { value: Y }, camZ: { value: back }, cam: { value: new THREE.Vector4(o.ortho ? 1 : 0, o.halfW, o.halfW * h / w, o.focus ?? 5) }, aperture: { value: o.aperture ?? 0 }, res: { value: new THREE.Vector2(w, h) }, frame: { value: 0 }, mode: { value: o.mode ?? 2 }, bounces: { value: o.bounces ?? 6 }, env: { value: o.env ?? 1 }, catcherY: { value: o.catcherY ?? -1e9 } } });
    const T = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    let a = T(), b = T(); this.r.setRenderTarget(a); this.r.setClearColor(0, 0); this.r.clear(); this.r.setRenderTarget(b); this.r.clear();
    this.quad.material = mat; const px = new Float32Array(4);
    for (let i = 0; i < spp; i++) {
      mat.uniforms.frame.value = i + 1; mat.uniforms.prev.value = a.texture; 
      // Big frames go down in strips, each finished before the next: one long draw can trip the GPU watchdog and lose the context.
      const strips = Math.ceil(w * h / 4e5); b.scissorTest = strips > 1;
      for (let k = 0; k < strips; k++) { const y0 = Math.floor(k * h / strips); b.scissor.set(0, y0, w, Math.floor((k + 1) * h / strips) - y0); this.r.setRenderTarget(b); this.r.render(this.scene, this.cam); if (strips > 1) this.r.readRenderTargetPixels(b, 0, y0, 1, 1, px); }
      [a, b] = [b, a];
      if (i % 16 === 15 || strips > 1) { this.r.readRenderTargetPixels(a, 0, 0, 1, 1, px); await new Promise(r => setTimeout(r)); } // keep the desktop responsive
    }
    const buf = new Float32Array(w * h * 4); this.r.readRenderTargetPixels(a, 0, 0, w, h, buf); for (let i = 0; i < buf.length; i++) buf[i] /= spp;
    a.dispose(); b.dispose(); mat.dispose(); st.dispose?.(); nm.dispose(); return buf;
  }
}

const aces = x => { x = Math.max(0, x); return Math.min(1, (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14)); };
const srgb = x => Math.round(255 * (x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055));
/** Float image → canvas. `fn(i)` returns linear [r,g,b,a] with straight alpha. */
export function toCanvas(w, h, fn, exposure = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), d = x.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let k = 0; k < w; k++) { const [r, g, b, a] = fn((h - 1 - y) * w + k), j = (y * w + k) * 4; d.data[j] = srgb(aces(r * exposure)); d.data[j + 1] = srgb(aces(g * exposure)); d.data[j + 2] = srgb(aces(b * exposure)); d.data[j + 3] = Math.round(255 * Math.min(1, Math.max(0, a))); }
  x.putImageData(d, 0, 0); return c;
}
