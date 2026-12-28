import{dA as de,ab as Ye,ai as Ke,aj as Xe,aq as Je,M as he,aA as Ze,V as ce,aU as Qe,cu as et,cz as tt,Q as rt,dB as st,bR as Ne,dC as Me,dD as at,G as Te,W as it,dE as ot,dF as nt,dG as lt,dH as ct}from"./camps-CSfogcqG.js";import{b as ut,d as ft}from"./campaign-U_gjAjhr.js";import"./mobileStandard-DYUd_t9P.js";import"./FBXLoader-D7IAvY4x.js";import"./index-Bn13ij3B.js";const mt=3,ze=124,_e=255,Ce=3,se=20,te=64,ye=32,dt=1,De=2,Fe=4294967295,Y=["opaque","glass","stained","facade","cityGlass","ground","plain","paint","line","mapped","mappedBoth","charted"],ht=de.ready,pt=new Float32Array(1);new Uint32Array(pt.buffer);const Pe=(m,t)=>{let e=t;for(;2**(e-127)<m&&e<254;)e++;return e},gt=116,ue=131072;function xt(m,t,e,r={},i){const s=new Map(e.map((c,z)=>[c.id,z])),n=new Map,o=[],a=[];for(const c of t){if(!s.has(c.material))throw new Error(`PJWorld: part of ${c.object} uses unknown material ${c.material}`);if(c.level<0||c.level>=Ce)throw new Error(`PJWorld: ${c.object} has level ${c.level}, the limit is ${Ce-1}`);let z=n.get(c.object);z===void 0&&(n.set(c.object,z=o.length),o.push([1/0,1/0,1/0,-1/0,-1/0,-1/0]),a.push(new Set)),a[z].add(c.level);const f=o[z],h=c.positions;for(let p=0;p<h.length;p+=3)for(let w=0;w<3;w++)h[p+w]<f[w]&&(f[w]=h[p+w]),h[p+w]>f[w+3]&&(f[w+3]=h[p+w])}const l=[...n].map(([c,z])=>{const f=o[z],h=a[z].size;for(let w=0;w<h;w++)if(!a[z].has(w))throw new Error(`PJWorld: ${c} skips level ${w}`);const p=r[c]??Array.from({length:h},(w,C)=>C);if(p.length!==h||p.some((w,C)=>C>0&&w<p[C-1]))throw new Error(`PJWorld: ${c} needs ${h} rising level errors, got ${p.join(", ")}`);return{id:c,errors:p,sphere:[(f[0]+f[3])/2,(f[1]+f[4])/2,(f[2]+f[5])/2,Math.hypot(f[3]-f[0],f[4]-f[1],f[5]-f[2])/2]}}),u=c=>Y.indexOf(e[s.get(c.material)].surface),v=t.filter(c=>c.indices.length).map((c,z)=>({p:c,i:z})).sort((c,z)=>u(c.p)-u(z.p)||s.get(c.p.material)-s.get(z.p.material)||c.i-z.i),S=[],k=[],d=[];let g=0,b=0,x=0;const M=Object.fromEntries(Y.map(c=>[c,[0,0]]));for(const{p:c}of v){const z=Y[u(c)]==="mappedBoth",f=Y[u(c)]==="line"?bt(c):null,h=f?2:3,p=f?null:de.buildMeshlets(c.indices,c.positions,3,_e,ze,.25),w=p?de.computeMeshletBounds(p,c.positions,3):null,C=p?p.meshletCount:f.length,G=new ArrayBuffer(C*te),_=new Float32Array(G),H=new Uint32Array(G),D=M[Y[u(c)]];D[1]||(D[0]=x),D[1]+=C;for(let I=0;I<C;I++){const L=p?de.extractMeshlet(p,I):f[I],F=w?w[I]:f[I].bounds,N=new ArrayBuffer(L.vertices.length*se),E=new Float32Array(N),U=new Uint32Array(N),$=[F.centerX,F.centerY,F.centerZ];let K=0,re=0;for(let R=0;R<L.vertices.length;R++){const ee=L.vertices[R];for(let V=0;V<3;V++)K=Math.max(K,Math.abs(c.positions[ee*3+V]-$[V]));c.uvs&&(re=Math.max(re,Math.abs(c.uvs[ee*2]),Math.abs(c.uvs[ee*2+1])))}const B=Pe(K/(ue-4),gt),q=Pe(re,107),O=2**(B-127),Z=32767/2**(q-127),X=$.map(R=>Math.round(R/O));for(let R=0;R<L.vertices.length;R++){const ee=L.vertices[R],V=ee*3,J=R*5,le=Math.round(c.positions[V]/O)-X[0]+ue,oe=Math.round(c.positions[V+1]/O)-X[1]+ue,ne=Math.round(c.positions[V+2]/O)-X[2]+ue,W=vt(c.normals[V],c.normals[V+1],c.normals[V+2]);U[J]=(le|oe<<18)>>>0,U[J+1]=(oe>>>14|ne<<4|W<<22)>>>0,U[J+2]=((c.colors?xe(c.colors[V])|xe(c.colors[V+1])<<8|xe(c.colors[V+2])<<16:16777215)|W>>>10<<24)>>>0,c.uvs&&(U[J+3]=(Math.round(c.uvs[ee*2]*Z)&65535|Math.round(c.uvs[ee*2+1]*Z)<<16)>>>0),c.aux&&(E[J+4]=c.aux[ee])}const Q=L.triangles.length/h,j=new Uint32Array(Q);if(f)for(let R=0;R<Q;R++)j[R]=L.triangles[R*2]|L.triangles[R*2+1]<<8;else for(let R=0;R<Q;R++)j[R]=L.triangles[R*3]|L.triangles[R*3+1]<<8|L.triangles[R*3+2]<<16;const ae=I*16;_.set([X[0]*O,X[1]*O,X[2]*O,F.radius+O*2,F.coneAxisX,F.coneAxisY,F.coneAxisZ,z?1:F.coneCutoff],ae),H.set([g,b,Q,s.get(c.material),n.get(c.object),c.strata===void 0?c.level:c.strata?n.get(c.strata):Fe,(c.castShadow?dt:0)|(c.strata===void 0?0:De)|B<<8|q<<16],ae+8),_[ae+15]=c.maxDist!==void 0&&Number.isFinite(c.maxDist)?c.maxDist:0,S.push(N),k.push(j),g+=L.vertices.length,b+=Q}d.push(G),x+=C}const y=(c,z)=>{const f=new Uint8Array(z);let h=0;for(const p of c)f.set(new Uint8Array(p),h),h+=p.byteLength;return f.buffer},A=new Uint32Array(b);let T=0;for(const c of k)A.set(c,T),T+=c.length;return{version:mt,name:m,materials:e,objects:l,classRanges:M,clusterCount:x,vertexCount:g,triangleCount:b,vertices:y(S,g*se),triangles:A,clusters:y(d,x*te)}}function vt(m,t,e){const r=Math.abs(m)+Math.abs(t)+Math.abs(e)||1;let i=m/r,s=t/r;if(e<0){const n=(1-Math.abs(s))*(i>=0?1:-1),o=(1-Math.abs(i))*(s>=0?1:-1);i=n,s=o}return Math.round(i*255)&511|(Math.round(s*255)&511)<<9}function bt(m){const t=[],e=m.positions;let r=new Map,i=[],s=[];const n=()=>{if(!s.length)return;const o=[1/0,1/0,1/0,-1/0,-1/0,-1/0];for(const a of i)for(let l=0;l<3;l++){const u=e[a*3+l];u<o[l]&&(o[l]=u),u>o[l+3]&&(o[l+3]=u)}t.push({vertices:i,triangles:s,bounds:{centerX:(o[0]+o[3])/2,centerY:(o[1]+o[4])/2,centerZ:(o[2]+o[5])/2,radius:Math.hypot(o[3]-o[0],o[4]-o[1],o[5]-o[2])/2,coneAxisX:0,coneAxisY:0,coneAxisZ:0,coneCutoff:1}}),r=new Map,i=[],s=[]};for(let o=0;o+1<m.indices.length;o+=2){(s.length/2>=ze||r.size+2>_e)&&n();for(let a=0;a<2;a++){const l=m.indices[o+a];let u=r.get(l);u===void 0&&(r.set(l,u=i.length),i.push(l)),s.push(u)}}return n(),t}const xe=m=>Math.round(Math.max(0,Math.min(1,m))*255);function Ae(m,t){const[e,r]=m.classRanges[t]??[0,0],i=new Uint32Array(m.clusters);if(!r)return{clusters:[e,0],vertices:[0,0],triangles:[0,0]};const s=e+r,n=i[e*16+8],o=i[e*16+9],a=s<m.clusterCount?i[s*16+8]:m.vertexCount,l=s<m.clusterCount?i[s*16+9]:m.triangleCount;return{clusters:[e,r],vertices:[n,a-n],triangles:[o,l-o]}}function yt(m){const t=new ArrayBuffer(m.length*ye),e=new Float32Array(t),r=new Uint32Array(t);return m.forEach((i,s)=>{e.set(i.sphere,s*8),e.set(i.errors,s*8+4),r[s*8+7]=i.errors.length}),t}class wt{constructor(t=Math.max(1,Math.min(3,(globalThis.navigator?.hardwareConcurrency??4)-2))){this.workers=[],this.waiting=new Map,this.next=1,this.stats={built:0,failed:0,workerMs:0,maxMs:0,pending:0};for(let e=0;e<t;e++){const r=new Worker(new URL("/games/era-clash/3d/play/assets/buildWorker-CRxnw_fa.js",import.meta.url),{type:"module"}),i={w:r,busy:0,has:new Set};r.onmessage=s=>{const n=s.data,o=this.waiting.get(n.id);this.waiting.delete(n.id),i.busy--,this.stats.pending--,n.world?(this.stats.built++,this.stats.workerMs+=n.ms,n.ms>this.stats.maxMs&&(this.stats.maxMs=n.ms),o?.resolve(n.world)):(this.stats.failed++,o?.reject(new Error(n.error??"PJWorld build failed")))},r.onerror=s=>{for(const[n,o]of this.waiting)o.reject(new Error("PJWorld build worker: "+s.message)),this.waiting.delete(n);this.stats.failed++},this.workers.push(i)}}build(t,e,r,i=!1){const s=this.next++,n=this.workers.reduce((a,l)=>l.busy<a.busy?l:a),o=new Set;for(const a of e)for(const l of[a.positions,a.normals,a.indices,a.uvs,a.aux,a.colors])ArrayBuffer.isView(l)&&o.add(l.buffer);return n.busy++,this.stats.pending++,new Promise((a,l)=>{this.waiting.set(s,{resolve:a,reject:l}),n.w.postMessage({id:s,name:t,parts:e,strata:i,materials:r},[...o])})}buildMerged(t,e,r,i,s=!1){const n=this.next++,o=this.workers.reduce((l,u)=>u.busy<l.busy?u:l),a=[];for(const l of e.placements)o.has.has(l.key)||(o.has.add(l.key),a.push(i(l.key)));return o.busy++,this.stats.pending++,new Promise((l,u)=>{this.waiting.set(n,{resolve:l,reject:u}),o.w.postMessage({id:n,name:t,merge:e,geos:a,strata:s,materials:r})})}dispose(){for(const t of this.workers)t.w.terminate();this.workers=[]}}function St(m,t){let e=0,r=0;for(const S of m.placements){const k=t(S.key);if(!k)throw new Error("PJWorld merge: unknown model "+S.key);e+=k.positions.length/3,r+=k.indices.length}const i=new Float32Array(e*3),s=new Float32Array(e*3),n=new Float32Array(e*2),o=new Uint32Array(r),a=m.placements.some(S=>S.auxY!==void 0)?new Float32Array(e):void 0,l=m.colors?new Float32Array(e*3).fill(1):void 0;let u=0,v=0;for(const S of m.placements){const k=t(S.key),d=S.matrix,g=k.positions.length/3,b=k.positions,x=k.normals,M=d[0],y=d[1],A=d[2],T=d[4],c=d[5],z=d[6],f=d[8],h=d[9],p=d[10],w=c*p-z*h,C=z*f-T*p,G=T*h-c*f,_=A*h-y*p,H=M*p-A*f,D=y*f-M*h,I=y*z-A*c,L=A*T-M*z,F=M*c-y*T,N=M*w+y*C+A*G<0?-1:1;for(let E=0,U=0,$=u*3;E<g;E++,U+=3,$+=3){const K=b[U],re=b[U+1],B=b[U+2],q=y*K+c*re+h*B+d[13];i[$]=M*K+T*re+f*B+d[12],i[$+1]=q,i[$+2]=A*K+z*re+p*B+d[14];const O=x[U],Z=x[U+1],X=x[U+2],Q=(w*O+_*Z+I*X)*N,j=(C*O+H*Z+L*X)*N,ae=(G*O+D*Z+F*X)*N,R=Math.hypot(Q,j,ae)||1;s[$]=Q/R,s[$+1]=j/R,s[$+2]=ae/R,a&&(a[u+E]=Math.fround(q)+(S.auxY??0))}if(k.uvs&&n.set(k.uvs,u*2),l&&k.colors&&l.set(k.colors,u*3),l&&S.color)for(let E=u*3,U=(u+g)*3;E<U;E++)l[E]*=S.color[E%3];for(let E=0;E<k.indices.length;E++)o[v+E]=k.indices[E]+u;if(S.mirrored)for(let E=v,U=v+k.indices.length;E+2<U;E+=3){const $=o[E+1];o[E+1]=o[E+2],o[E+2]=$}u+=g,v+=k.indices.length}return{object:m.object,level:m.level,material:m.material,castShadow:m.castShadow,maxDist:m.maxDist,positions:i,normals:s,indices:o,uvs:n,aux:a,colors:l}}const qe=28,We=6,we=48,zt=4,Se=5,Be=we,$e=Be*Be,kt=30,Mt=8+qe*12+We*8+$e*Se*4,Tt=`
struct Night { count: f32, casters: f32, on: f32, bounce: f32, origin: vec2f, spare: vec2f, source: array<vec4f, ${qe*3}>, caster: array<vec4f, ${We*2}>, grid: array<vec4f, ${$e*Se}> };
fn nightPattern(kind: f32, q: vec3f, dir: vec2f) -> f32 {
  if (kind < 0.5) { return smoothstep(0.0, 0.5, dot(q.xz, dir)); }
  if (kind < 1.5) { let down = -q.y; return smoothstep(0.06, 0.40, down) * (1.45 - down * 0.45) + 0.015; }
  let f = dot(q.xz, dir); let h = q.z * dir.x - q.x * dir.y; let v = q.y; let a = h / 0.42; let b = h / 0.12;
  let low = exp(-a * a) * 0.6 + exp(-b * b) * 0.9;
  return max(f, 0.0) * (low * smoothstep(0.0, 1.0, clamp((0.022 - v) / 0.034, 0.0, 1.0)) * exp(max(-v - 0.02, 0.0) * -3.2) + 0.07);
}
struct NightLight { dir: vec3f, light: vec3f };
fn nightAt(i: u32, p: vec3f, n: vec3f) -> NightLight {
  var o: NightLight; o.light = vec3f(0.0); o.dir = vec3f(0.0, 1.0, 0.0);
  let a = night.source[i * 3u]; let to = a.xyz - p; let d2 = max(dot(to, to), 0.04); if (d2 >= a.w * a.w) { return o; }
  let L = to / sqrt(d2); let nl = dot(n, L); if (nl <= 0.0) { return o; }
  let b = night.source[i * 3u + 1u]; let q = d2 / (a.w * a.w); let w = 1.0 - q * q;
  var light = b.xyz * nightPattern(b.w, -L, night.source[i * 3u + 2u].xy) * w * w / (d2 + select(0.0, ${kt}.0, b.w > 1.5)); if (max(light.x, max(light.y, light.z)) < 0.004) { return o; }
  for (var j = 0u; j < u32(night.casters); j++) {
    let k = night.caster[j * 2u]; let h = night.caster[j * 2u + 1u]; let r0 = p - k.xyz; if (dot(r0, r0) > 500.0) { continue; }
    let e = vec3f(r0.x * h.w - r0.z * k.w, r0.y, r0.x * k.w + r0.z * h.w) / h.xyz; let r = vec3f(to.x * h.w - to.z * k.w, to.y, to.x * k.w + to.z * h.w) / h.xyz;
    let t = clamp(-dot(e, r) / max(dot(r, r), 1e-4), 0.0, 1.0); light *= mix(smoothstep(0.62, 1.12, length(e + r * t)), 1.0, 1.0 - smoothstep(1.08, 1.22, length(e)));
  }
  o.dir = L; o.light = light * night.on; return o;
}
fn nightBounce(p: vec3f, n: vec3f) -> vec3f {
  let g = (p.xz + n.xz * 1.5 - night.origin) / ${zt}.0 - 0.5; let last = ${we-1}.0; let edge = min(min(g.x, g.y), min(last - g.x, last - g.y)); if (edge <= 0.0) { return vec3f(0.0); }
  let c = floor(g); let f = g - c; let w = n * n; let wx = select(0u, 1u, n.x > 0.0); let wz = select(2u, 3u, n.z > 0.0); var o = vec3f(0.0);
  for (var m = 0u; m < 4u; m++) {
    let a = m & 1u; let b = m >> 1u; let q = ((u32(c.y) + b) * ${we}u + u32(c.x) + a) * ${Se}u;
    let k = select(1.0 - f.x, f.x, a == 1u) * select(1.0 - f.y, f.y, b == 1u); let up = night.grid[q + 4u];
    let side = night.grid[q + wx].xyz * w.x + night.grid[q + wz].xyz * w.z; let all = night.grid[q].xyz + night.grid[q + 1u].xyz + night.grid[q + 2u].xyz + night.grid[q + 3u].xyz;
    o += (side * 1.6 + up.xyz * sat(0.5 - n.y * 0.5) + all * w.y * 0.22) * k * exp(max(p.y - up.w, 0.0) / -night.spare.x);
  }
  return o * smoothstep(0.0, 5.0, edge) * night.on * night.bounce;
}`,Ct=`
struct U { offset: u32, rowWords: u32, srgb: u32, pad: u32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> outw: array<u32>;
@group(0) @binding(2) var<uniform> u: U;
const W = array<f32, 16>(0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64.);
fn toSrgb(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(1e-6)), vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }
fn snap(e: vec4f, p: f32) -> vec4f { return clamp(round((e - p) * 0.5), vec4f(0.0), vec4f(127.0)) * 2.0 + p; }
// an end of the line in the format's steps: the shared low bit that lands closer
fn quant(e: vec4f, opaque: bool) -> vec4f {
  var b = snap(e, 1.0); if (opaque) { b.w = 255.0; return b; }
  let a = snap(e, 0.0); let da = a - e; let db = b - e; return select(b, a, dot(da, da) < dot(db, db));
}
@compute @workgroup_size(8, 8) fn pack(@builtin(global_invocation_id) id: vec3u) {
  let dim = textureDimensions(src); let blocks = (dim + 3u) / 4u; if (id.x >= blocks.x || id.y >= blocks.y) { return; }
  var px: array<vec4f, 16>; var mean = vec4f(0.0); var opaque = true;
  for (var i = 0u; i < 16u; i++) {
    var c = textureLoad(src, min(id.xy * 4u + vec2u(i & 3u, i >> 2u), dim - 1u), 0); if (u.srgb == 1u) { c = vec4f(toSrgb(c.rgb), c.a); }
    c = round(clamp(c, vec4f(0.0), vec4f(1.0)) * 255.0); px[i] = c; mean += c; opaque = opaque && c.a > 254.5;
  }
  mean /= 16.0;
  // the direction the block's colours spread along
  var m = mat4x4f(); for (var i = 0u; i < 16u; i++) { let d = px[i] - mean; m[0] += d * d.x; m[1] += d * d.y; m[2] += d * d.z; m[3] += d * d.w; }
  var axis = m[0]; var big = m[0].x; if (m[1].y > big) { big = m[1].y; axis = m[1]; } if (m[2].z > big) { big = m[2].z; axis = m[2]; } if (m[3].w > big) { big = m[3].w; axis = m[3]; }
  if (big > 0.01) { for (var k = 0; k < 6; k++) { axis = normalize(m * normalize(axis)); } } else { axis = vec4f(0.0); }
  var lo = 0.0; var hi = 0.0; for (var i = 0u; i < 16u; i++) { let t = dot(px[i] - mean, axis); lo = min(lo, t); hi = max(hi, t); }
  var e0 = mean + axis * lo; var e1 = mean + axis * hi;
  var bestErr = 1e30; var b0 = vec4f(0.0); var b1 = vec4f(0.0); var best: array<u32, 16>;
  for (var pass_ = 0; pass_ < 3; pass_++) {
    let q0 = quant(clamp(e0, vec4f(0.0), vec4f(255.0)), opaque); let q1 = quant(clamp(e1, vec4f(0.0), vec4f(255.0)), opaque);
    let d = q1 - q0; let len = max(dot(d, d), 1e-6); var err = 0.0; var idx: array<u32, 16>;
    var aa = 0.0; var ab = 0.0; var bb = 0.0; var ax = vec4f(0.0); var bx = vec4f(0.0);
    for (var i = 0u; i < 16u; i++) {
      let k = u32(clamp(round(dot(px[i] - q0, d) / len * 15.0), 0.0, 15.0)); let w = W[k];
      let r = floor((q0 * (64.0 - w) + q1 * w + 32.0) / 64.0) - px[i]; err += dot(r, r); idx[i] = k;
      let b = w / 64.0; let a = 1.0 - b; aa += a * a; ab += a * b; bb += b * b; ax += px[i] * a; bx += px[i] * b;
    }
    if (err < bestErr) { bestErr = err; b0 = q0; b1 = q1; best = idx; }
    let det = aa * bb - ab * ab; if (abs(det) < 1e-4 || err < 1.0) { break; }          // the ends that fit these steps best, and once more
    e0 = (ax * bb - bx * ab) / det; e1 = (bx * aa - ax * ab) / det;
  }
  if (best[0] > 7u) { let t = b0; b0 = b1; b1 = t; for (var i = 0u; i < 16u; i++) { best[i] = 15u - best[i]; } }   // the first pixel's step has 3 bits
  let v0 = vec4u(b0); let v1 = vec4u(b1); let a = v0 >> vec4u(1u); let b = v1 >> vec4u(1u);
  let at = u.offset + id.y * u.rowWords + id.x * 4u;
  outw[at] = 0x40u | (a.x << 7u) | (b.x << 14u) | (a.y << 21u) | (b.y << 28u);
  outw[at + 1u] = (b.y >> 4u) | (a.z << 3u) | (b.z << 10u) | (a.w << 17u) | (b.w << 24u) | ((v0.x & 1u) << 31u);
  var lowW = (v1.x & 1u) | (best[0] << 1u); for (var i = 1u; i < 8u; i++) { lowW |= best[i] << (4u * i); }
  var highW = 0u; for (var i = 0u; i < 8u; i++) { highW |= best[i + 8u] << (4u * i); }
  outw[at + 2u] = lowW; outw[at + 3u] = highW;
}`,Pt=`
@group(0) @binding(0) var a: texture_2d<f32>; @group(0) @binding(1) var b: texture_2d<f32>; @group(0) @binding(2) var<storage, read_write> total: atomic<u32>;
override SRGB: bool = false;
fn toSrgb(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(1e-6)), vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }
var<workgroup> part: atomic<u32>;
@compute @workgroup_size(8, 8) fn check(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) li: u32) {
  let dim = textureDimensions(a); var e = 0.0;
  if (id.x < dim.x && id.y < dim.y) { var x = textureLoad(a, id.xy, 0); var y = textureLoad(b, id.xy, 0); if (SRGB) { x = vec4f(toSrgb(x.rgb), x.a); y = vec4f(toSrgb(y.rgb), y.a); } let d = (x - y) * 255.0; e = dot(d, d); }
  atomicAdd(&part, u32(round(e))); workgroupBarrier();
  if (li == 0u) { atomicAdd(&total, min(atomicLoad(&part), 60000u)); }
}`,Ie={rgba8unorm:"bc7-rgba-unorm","rgba8unorm-srgb":"bc7-rgba-unorm-srgb"},Ee=new WeakMap;function At(m){if(!m?.features?.has("texture-compression-bc"))return null;let t=Ee.get(m);return t||Ee.set(m,t=new Bt(m)),t.broken?null:t}class Bt{constructor(t){this.device=t,this.blocks=null,this.broken=!1,this.lost=!1,this.spare=new Map,t.lost.then(()=>{this.lost=!0}),t.pushErrorScope("validation");const e=t,r=e.createShaderModule({label:"pk-bc7",code:Ct}),i=e.createShaderModule({label:"pk-bc7-check",code:Pt});this.packPipe=e.createComputePipeline({label:"pk-bc7",layout:"auto",compute:{module:r,entryPoint:"pack"}}),this.checkPipes=[0,1].map(s=>e.createComputePipeline({label:"pk-bc7-check",layout:"auto",compute:{module:i,entryPoint:"check",constants:{SRGB:s}}})),this.uniforms=e.createBuffer({label:"pk-bc7-sizes",size:256*16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),t.popErrorScope().then(s=>{s&&(this.broken=!0,console.warn("picture packing is off:",s.message))},()=>{this.broken=!0})}key(t,e,r,i){return`${t[0]}x${t[1]}|${e}|${r}|${i}`}scratch(t,e,r,i,s){return this.spare.get(this.key([t,e],r,i,s))?.pop()}recycle(t){const e=this.key([t.width,t.height],t.mipLevelCount,t.format,t.usage);let r=this.spare.get(e);r||this.spare.set(e,r=[]),r.length<3?r.push(t):t.destroy()}fits(t){return!!Ie[t.format]&&t.dimension==="2d"&&t.depthOrArrayLayers===1&&t.sampleCount===1&&t.width%4===0&&t.height%4===0&&t.mipLevelCount<=16&&!!(t.usage&GPUTextureUsage.TEXTURE_BINDING)}pack(t,e,r=0){const i=this.device,s=t.format.endsWith("srgb")?1:0,n=new Uint32Array(1024),o=[];let a=0;for(let v=0;v<t.mipLevelCount;v++){const S=Math.ceil(Math.max(1,t.width>>v)/4),k=Math.ceil(Math.max(1,t.height>>v)/4),d=Math.ceil(S*16/256)*256;o.push({offset:a,row:d,w:S,h:k}),n.set([a/4,d/4,s,0],v*64),a+=d*k}(!this.blocks||this.blocks.size<a)&&(this.blocks?.destroy(),this.blocks=i.createBuffer({label:"pk-bc7-blocks",size:a,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC})),i.queue.writeBuffer(this.uniforms,0,n);const l=i.createCommandEncoder({label:"pk-bc7"}),u=l.beginComputePass();u.setPipeline(this.packPipe),o.forEach((v,S)=>{u.setBindGroup(0,i.createBindGroup({layout:this.packPipe.getBindGroupLayout(0),entries:[{binding:0,resource:t.createView({baseMipLevel:S,mipLevelCount:1})},{binding:1,resource:{buffer:this.blocks}},{binding:2,resource:{buffer:this.uniforms,offset:S*256,size:16}}]})),u.dispatchWorkgroups(Math.ceil(v.w/8),Math.ceil(v.h/8))}),u.end(),o.forEach((v,S)=>l.copyBufferToTexture({buffer:this.blocks,offset:v.offset,bytesPerRow:v.row,rowsPerImage:v.h},{texture:e,mipLevel:S,origin:[0,0,r]},[v.w*4,v.h*4,1])),i.queue.submit([l.finish()])}async psnr(t,e){const r=this.device,i=this.checkPipes[t.format.endsWith("srgb")?1:0],s=r.createBuffer({size:4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}),n=r.createBuffer({size:4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),o=r.createCommandEncoder({label:"pk-bc7-check"}),a=o.beginComputePass();a.setPipeline(i),a.setBindGroup(0,r.createBindGroup({layout:i.getBindGroupLayout(0),entries:[{binding:0,resource:t.createView({baseMipLevel:0,mipLevelCount:1})},{binding:1,resource:e.createView({baseMipLevel:0,mipLevelCount:1})},{binding:2,resource:{buffer:s}}]})),a.dispatchWorkgroups(Math.ceil(t.width/8),Math.ceil(t.height/8)),a.end(),o.copyBufferToBuffer(s,0,n,0,4),r.queue.submit([o.finish()]);try{await n.mapAsync(GPUMapMode.READ);const l=new Uint32Array(n.getMappedRange())[0]/(t.width*t.height*4);return l<1e-5?99:Math.min(99,10*Math.log10(65025/l))}finally{s.destroy(),n.destroy()}}}function Et(m){const t=a=>[m[a],m[4+a],m[8+a],m[12+a]],e=t(0),r=t(1),i=t(2),s=t(3),n=new Float32Array(24),o=(a,l)=>{const u=Math.hypot(l[0],l[1],l[2])||1;n.set(l.map(v=>v/u),a*4)};return o(0,s.map((a,l)=>a+e[l])),o(1,s.map((a,l)=>a-e[l])),o(2,s.map((a,l)=>a+r[l])),o(3,s.map((a,l)=>a-r[l])),o(4,i),o(5,s.map((a,l)=>a-i[l])),n}class fe{constructor(t){this.capacity=t,this.usedCount=0,this.free=t>0?[[0,t]]:[]}get used(){return this.usedCount}get largest(){let t=0;for(const e of this.free)e[1]>t&&(t=e[1]);return t}take(t){if(t<=0)return 0;for(let e=0;e<this.free.length;e++){const r=this.free[e];if(r[1]<t)continue;const i=r[0];return r[1]===t?this.free.splice(e,1):(r[0]+=t,r[1]-=t),this.usedCount+=t,i}return-1}give(t,e){if(e<=0)return;let r=0;for(;r<this.free.length&&this.free[r][0]<t;)r++;const i=this.free[r-1],s=this.free[r];if(i&&i[0]+i[1]>t||s&&t+e>s[0]||t<0||t+e>this.capacity)throw new Error(`Ranges: ${t}+${e} is not a taken run`);const n=i&&i[0]+i[1]===t,o=s&&t+e===s[0];n&&o?(i[1]+=e+s[1],this.free.splice(r,1)):n?i[1]+=e:o?(s[0]=t,s[1]+=e):this.free.splice(r,0,[t,e]),this.usedCount-=e}}const pe=!(typeof location<"u"&&/[?&]across=0/.test(location.search)),Gt=`
fn acrossStreet(p: vec3f, R: vec3f, n: vec3f, far: f32) -> vec4f {
  let sun = scene.sunDir.xyz; let night = scene.look.x;
  let t = 26.0 / max(dot(R, n), 0.05); let q = p + R * t; let u = q.x * -n.z + q.z * n.x; let way = far + t;
  let street = floor(dot(p.xz, n.xz) / 12.0 + 0.5); let lot = floor(u / 24.0); let h = hash2(vec2f(lot, street)); let h2 = hash2(vec2f(lot + 19.3, street + 7.1));
  let tall = h * h * 58.0 + 11.0; let soft = way * 0.004 + 0.15; let k = 1.0 - smoothstep(tall - soft, tall + soft, q.y);
  let w = vec2f(u / 3.2, q.y / 3.7); let f = abs(fract(w) - 0.5); let s = way * 0.0011 + 0.03; let blur = smoothstep(120.0, 320.0, way);
  let pane = mix((1.0 - smoothstep(0.30 - s, 0.30 + s, f.x)) * (1.0 - smoothstep(0.34 - s, 0.34 + s, f.y)), 0.41, blur);
  let faces = clamp(-dot(n.xz, sun.xz), 0.0, 1.0) * smoothstep(0.0, 0.1, sun.y) * (1.0 - scene.look.z); let day = clamp(sun.y * 2.2, 0.12, 1.0) * (1.0 - night);
  let lit = faces * (smoothstep(2.0, 20.0, q.y) * 0.7 + 0.3); let tone = mix(mix(vec3f(0.40, 0.33, 0.27), vec3f(0.34, 0.35, 0.37), step(0.45, h2)), vec3f(0.30, 0.17, 0.13), step(0.8, h2));
  let front = tone * (vec3f(0.34, 0.38, 0.45) * day + scene.sunTint.rgb * lit * 1.35); let glass = vec3f(0.07, 0.09, 0.12) * day * (lit + 0.8);
  let lamp = step(0.66, hash2(floor(w) + street)); let room = vec3f(1.0, 0.72, 0.42) * mix(lamp, 0.34, blur) * night * 0.34;
  let house = mix(front + vec3f(0.020, 0.018, 0.017) * night, glass + room, pane); let road = vec3f(0.10, 0.10, 0.105) * day * 0.9 + night * 0.015;
  return vec4f(mix(road, house, smoothstep(-0.4, 0.4, q.y)), ${pe?"k":"0.0"});
}
fn facingLit(n: vec3f) -> f32 { return ${pe?"clamp(-dot(n.xz, scene.sunDir.xz), 0.0, 1.0) * 1.1 + 0.8":"1.0"}; }
/** each block its own shade of the stone (sampleWall in parts/photorealArchMaterials.ts); gone before a block is a pixel wide */
fn unitTone(pick: f32, perPixel: f32) -> f32 { return 1.0 + (pick - 0.5) * ${pe?"0.13":"0.0"} * (1.0 - smoothstep(0.2, 0.6, perPixel)); }`,P=m=>"vec3f("+[16,8,0].map(t=>{const e=(m>>t&255)/255;return(e<=.04045?e/12.92:((e+.055)/1.055)**2.4).toFixed(6)}).join(", ")+")",ke=`
struct View {
  viewProj: mat4x4f,
  planes: array<vec4f, 6>,
  camera: vec4f,        // xyz, w = 1 for a directional view
  lod: vec4f,           // pixels per metre at 1 m, max error px, shadow (1/0), cluster slots in use
  viewX: vec4f, viewY: vec4f, viewZ: vec4f,
  range: vec4f,         // the player's eye, and how far from it the world is drawn (w; 0 = any distance)
  motionNow: mat4x4f,   // world to clip without the anti-aliasing jitter, this frame and the last: the motion layer is the difference
  motionPrev: mat4x4f,
  more: vec4f,          // x: how far from the player's eye shadows are cast (0 = any distance)
};
struct Cluster { sphere: vec4f, cone: vec4f, firstVertex: u32, firstTriangle: u32, triangleCount: u32, material: u32, object: u32, level: u32, flags: u32, far: f32 };
struct Obj { sphere: vec4f, errors: vec3f, levels: u32 };
struct Vertex { a: u32, b: u32, color: u32, uv: u32, aux: f32 };          // format.ts: 18-bit positions, 9-bit octahedral normal, colour, uv, aux
`,Lt=`${ke}
struct Args { vertexCount: u32, instanceCount: u32, firstVertex: u32, firstInstance: u32 };
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> clusters: array<Cluster>;
@group(0) @binding(2) var<storage, read> objects: array<Obj>;
@group(0) @binding(3) var<storage, read_write> masks: array<u32>;      // one bit per cluster slot
@group(0) @binding(4) var<storage, read_write> offsets: array<u32>;    // visible clusters before this word
@group(0) @binding(5) var<storage, read_write> visible: array<u32>;
@group(0) @binding(6) var<storage, read_write> args: Args;

fn levelOf(o: Obj) -> u32 {
  let d = select(max(distance(o.sphere.xyz, view.camera.xyz) - o.sphere.w, 1.0), 1.0, view.camera.w > 0.5);
  for (var l = i32(o.levels) - 1; l > 0; l--) { if (o.errors[l] * view.lod.x / d <= view.lod.y) { return u32(l); } }
  return 0u;
}
/** a Strata group is good enough for this view (strata.ts) */
fn fineEnough(o: Obj) -> bool {
  let d = select(max(distance(o.sphere.xyz, view.camera.xyz) - o.sphere.w, 1.0), 1.0, view.camera.w > 0.5);
  return o.errors.x * view.lod.x / d <= view.lod.y;
}
fn isVisible(c: Cluster) -> bool {
  if (c.triangleCount == 0u) { return false; }                          // an empty slot
  let o = objects[c.object];
  if ((c.flags & 2u) != 0u) {
    if (fineEnough(o)) { return false; }                                 // something simpler will do here
    if (c.level != 0xffffffffu && !fineEnough(objects[c.level])) { return false; }
  } else if (c.level != levelOf(o)) { return false; }
  let shadow = view.lod.z > 0.5;
  if (shadow && (c.flags & 1u) == 0u) { return false; }
  // distance limits are measured from the player's eye in every view, and for the object as a whole, so a building never draws in part
  var reach = select(1e30, view.range.w, view.range.w > 0.0);
  if (c.far > 0.0) { reach = min(reach, c.far); } else if (c.far < 0.0) { reach = 1e30; }
  if (shadow && view.more.x > 0.0) { reach = min(reach, view.more.x); }
  if (reach < 1e29 && distance(o.sphere.xyz, view.range.xyz) >= reach + o.sphere.w) { return false; }
  for (var p = 0; p < 6; p++) { if (dot(view.planes[p].xyz, c.sphere.xyz) + view.planes[p].w < -c.sphere.w) { return false; } }
  if (!shadow && view.camera.w < 0.5) {
    let d = c.sphere.xyz - view.camera.xyz;
    if (dot(d, c.cone.xyz) >= c.cone.w * length(d) + c.sphere.w) { return false; }
  }
  return true;
}

@compute @workgroup_size(64) fn mark(@builtin(global_invocation_id) id: vec3u) {
  let count = u32(view.lod.w); var bits = 0u;
  for (var b = 0u; b < 32u; b++) { let i = id.x * 32u + b; if (i < count && isVisible(clusters[i])) { bits |= 1u << b; } }
  if (id.x * 32u < count) { masks[id.x] = bits; }
}
// one invocation: a few thousand words at most, cheaper than a parallel scan's extra passes
@compute @workgroup_size(1) fn scan() {
  let count = u32(view.lod.w); var total = 0u;
  for (var w = 0u; w * 32u < count; w++) { offsets[w] = total; total += countOneBits(masks[w]); }
  args.instanceCount = total;
}
@compute @workgroup_size(64) fn scatter(@builtin(global_invocation_id) id: vec3u) {
  let first = id.x * 32u; if (first >= u32(view.lod.w)) { return; }
  let bits = masks[id.x];
  for (var b = 0u; b < 32u; b++) {
    if ((bits & (1u << b)) == 0u) { continue; }
    visible[offsets[id.x] + countOneBits(bits & ((1u << b) - 1u))] = first + b;
  }
}`,Oe=`
override PER: u32 = 3u;   // corners per packed primitive: 3 for triangles, 2 for line segments
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> clusters: array<Cluster>;
@group(0) @binding(2) var<storage, read> vertices: array<Vertex>;
@group(0) @binding(3) var<storage, read> triangles: array<u32>;
@group(0) @binding(4) var<storage, read> visible: array<u32>;

struct V2F { @invariant @builtin(position) clip: vec4f, @location(0) world: vec3f, @location(1) normal: vec3f, @location(2) @interpolate(flat) material: u32, @location(3) uv: vec2f, @location(4) aux: f32, @location(5) color: vec3f };
fn power(flags: u32, at: u32) -> f32 { return bitcast<f32>(((flags >> at) & 255u) << 23u); }
fn unoct9(p: u32) -> vec3f {
  let e = max(vec2f(f32(i32(p << 23u) >> 23u), f32(i32(p << 14u) >> 23u)) / 255.0, vec2f(-1.0)); var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); let t = max(-n.z, 0.0);
  n.x += select(t, -t, n.x >= 0.0); n.y += select(t, -t, n.y >= 0.0);
  return normalize(n);
}
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> V2F {
  let c = clusters[visible[ii]]; var o: V2F;
  let t = vi / PER;
  if (t >= c.triangleCount) { o.clip = vec4f(0.0, 0.0, 2.0, 1.0); return o; }   // padding: a degenerate triangle past the far plane
  let v = vertices[c.firstVertex + ((triangles[c.firstTriangle + t] >> (8u * (vi % PER))) & 255u)];
  let q = vec3i(vec3u(v.a & 0x3ffffu, (v.a >> 18u) | ((v.b & 15u) << 14u), (v.b >> 4u) & 0x3ffffu)) - 131072;
  let p = c.sphere.xyz + vec3f(q) * power(c.flags, 8u);                 // both parts lie on one grid, so neighbours agree to the last bit
  o.clip = view.viewProj * vec4f(p, 1.0); o.world = p; o.normal = unoct9((v.b >> 22u) | ((v.color >> 24u) << 10u)); o.material = c.material; o.uv = unpack2x16snorm(v.uv) * power(c.flags, 16u); o.aux = v.aux; o.color = unpack4x8unorm(v.color).rgb;
  return o;
}`,Rt=`${ke}${Oe}
@fragment fn fs() -> @location(0) vec4f { return vec4f(0.0); }
override IDS: u32 = 0u;   // renderer.ts drawDepth: which chart is in front
@fragment fn ids(@location(4) aux: f32) -> @location(0) u32 { return IDS * u32(aux + 0.5); }`,Ut=`${ke}${Oe}
override CLASS: u32 = 0u;
// the mesh surfaces (facade, cityGlass) also read: mesh = orm layer, height layer, relief depth, spare | uvT = uv scale xy, offset xy | bits = vertex colours,
// metal trim, metres per repeat when the wall is laid out in world metres (0 = the mesh's own UVs), lean | more = aux is a city height, drawn-wall colour
// layer, drawn-wall relief layer. A layer under 0 means no picture. For a drawn wall, reflectTint is its tint.
struct Material { tint: vec4f, reflectTint: vec4f, emissive: vec4f, phys: vec4f, flags: vec4f, tex: vec4f, wall: vec4f, mesh: vec4f, uvT: vec4f, bits: vec4f, more: vec4f };  // tint.w normalScale | reflectTint.w rough layer | phys rough, metal, weather, patina | flags ballast, heritage uplight strength, modern | tex 1/tile.xy, base layer, normal layer | wall size (0 = photo), units.xy, bond
struct Scene {
  shadowMatrix: mat4x4f,
  sunDir: vec4f,        // towards the sun; w = shadow intensity (0 = no shadow map)
  sunColor: vec4f,      // w = shadow bias
  sky: vec4f,           // hemisphere sky colour * intensity; w = shadow normal bias
  ground: vec4f,        // w = shadow radius / map size
  look: vec4f,          // night, wet, overcast
  sunTint: vec4f,       // the sun's colour without its strength (the game's glass and street-bounce tint)
  env: vec4f,           // environment map: intensity (0 = none), texel width, texel height, top mip
  giUp: vec4f,          // bounce light from above; w = how much of it is warm interior light
  giDown: vec4f,        // bounce light from below; w = weight of the bounce on a surface when there is a horizon lobe
  giHorizon: vec4f,     // light from the horizon; w = 1 when there is one
  giDir: vec4f,         // towards the brightest indirect light
  hlPos: vec4f,         // the player's headlights: position; w = power (0 = off)
  hlDir: vec4f,
  fog: vec4f,           // colour; w = where it starts (metres of view depth)
  fog2: vec4f,          // x = where it is complete (0 = no fog)
  shadowMatrix2: mat4x4f, // the far cascade, when the sun's shadow is two cascades (shadowMatrix is then the near one)
  breaks: vec4f,        // near cascade from, to; far cascade from, to: fractions of the shadowed depth
  csm: vec4f,           // 1 = two cascades, camera near, shadowed depth (metres), 1 = three's PCFSoftShadowMap filter
  csm2: vec4f,          // far cascade: bias, normal bias, radius / map size
  envTurn: mat3x3f,     // turns a direction into the environment map's own frame (three's scene.environmentRotation)
  points: array<Point, 12>, // the game's point lights, fog2.y of them
  air: array<vec4f, 16>, // the game's own haze: numbers for the airColor() it supplies (PJRendererOptions.air)
};
struct Point { at: vec4f, light: vec4f };   // position, cutoff distance (0 = none) | colour * intensity, decay
@group(1) @binding(0) var<uniform> scene: Scene;
@group(1) @binding(1) var<storage, read> materials: array<Material>;
@group(1) @binding(2) var samp: sampler;
@group(1) @binding(3) var texBase: texture_2d_array<f32>;
@group(1) @binding(4) var texNormal: texture_2d_array<f32>;
@group(1) @binding(5) var texRough: texture_2d_array<f32>;
@group(1) @binding(6) var shadowSamp: sampler_comparison;
@group(1) @binding(7) var shadowMap: texture_depth_2d;
@group(1) @binding(8) var envSamp: sampler;
@group(1) @binding(9) var envMap: texture_2d<f32>;   // three's prefiltered environment (PMREM, the packed CubeUV layout)
@group(1) @binding(10) var texHeight: texture_2d_array<f32>;
@group(1) @binding(11) var texWallA: texture_2d_array<f32>;
@group(1) @binding(12) var texWallN: texture_2d_array<f32>;
@group(1) @binding(13) var shadowMap2: texture_depth_2d;
// the 'ground' surface's pictures: two sizes, colour and normal + roughness each
@group(1) @binding(14) var texGround: texture_2d_array<f32>;
@group(1) @binding(15) var texGroundN: texture_2d_array<f32>;
@group(1) @binding(16) var texSmall: texture_2d_array<f32>;
@group(1) @binding(17) var texSmallN: texture_2d_array<f32>;
@group(1) @binding(18) var<storage, read> night: Night;   // street lamps, headlamps and their bounced light (world/radiance/nightField.ts)

@group(1) @binding(19) var lampLists: texture_2d<u32>;   // lampLists.ts: a bit for each night lamp that reaches a 16-pixel square; one pixel in size = not made

const PI = 3.141592653589793;
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
${Tt}
fn hash2(v: vec2f) -> f32 { return fract(sin(dot(v, vec2f(127.1, 311.7))) * 43758.5453); }

/** sunlight the street and the walls opposite throw back at a wall, per unit of albedo (streetBounceTsl in photorealArchMaterials.ts) */
fn streetBounce(p: vec3f, n: vec3f) -> vec3f {
  let day = sat(scene.sunDir.y) * (1.0 - scene.look.x) * (1.0 - scene.look.z * 0.75);
  let low = mix(0.42, 1.0, exp(max(p.y, 0.0) * (-1.0 / 32.0)));
  return ${P(16773340)} * scene.sunTint.rgb * clamp(1.0 - n.y, 0.0, 2.0) * low * day * facingLit(n) * ${pe?"0.42":"0.26"};
}
${Gt}
struct Surface { color: vec3f, emissive: vec3f, normal: vec3f, roughness: f32, metalness: f32, ao: f32 };
struct Common { p: vec3f, n: vec3f, wall: f32, bHash: f32, bHash2: f32, night: f32, horiz: f32, uvWall: vec2f, uvAny: vec2f, metres: vec2f, wallT: vec3f, anyT: vec3f, anyB: vec3f, dist: f32 };
fn common_(in: V2F, m: Material) -> Common {
  var c: Common; c.p = in.world; c.n = normalize(in.normal);
  c.wall = sat(1.0 - abs(c.n.y));
  let cell = floor(c.p.xz / 44.0); c.bHash = hash2(cell); c.bHash2 = hash2(cell + vec2f(17.3, 41.9));
  c.night = smoothstep(0.12, 0.92, scene.look.x);
  c.horiz = select(c.p.x, c.p.z, abs(c.n.x) > 0.5);
  let xDom = abs(c.n.x) > abs(c.n.z); let yDom = abs(c.n.y) > 0.62;
  c.uvWall = select(c.p.xy, c.p.zy, xDom) * m.tex.xy;
  c.uvAny = select(c.uvWall, c.p.xz * m.tex.xy, yDom); c.metres = select(select(c.p.xy, c.p.zy, xDom), c.p.xz, yDom);
  c.wallT = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), xDom);
  c.anyT = select(c.wallT, vec3f(1.0, 0.0, 0.0), yDom);
  c.anyB = select(vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0), yDom);
  c.dist = distance(c.p, view.camera.xyz);
  return c;
}

fn opaqueSurface(c: Common, m: Material) -> Surface {
  let lb = u32(m.tex.z); let ln = u32(m.tex.w); let lr = u32(m.reflectTint.w); var s: Surface; let drawn = m.wall.x > 0.0;
  let p = c.p; let ws = m.phys.z; let metal = m.phys.y;
  // both kinds of wall go through one pipeline, so the gradients are taken before the branch
  let uv = select(c.uvAny, c.metres / max(m.wall.x, 1e-3), drawn); let gx = dpdx(uv); let gy = dpdy(uv);
  let guv = vec2f(c.horiz, p.y) / 8.0; let hx = dpdx(guv); let hy = dpdy(guv);
  var base: vec3f; var rgh: f32; var grimeT = vec2f(0.0);
  if (drawn) {
    // sampleWall(): each brick, block or panel borrows the picture of another one; whole units across, pairs of courses up, so the joints still meet
    let course = floor(uv.y * m.wall.z); let unit = vec2f(floor(uv.x * m.wall.y + fract(course * 0.5) * 2.0 * m.wall.w), course);
    let pick = fract(sin(vec2f(dot(unit, vec2f(127.1, 311.7)), dot(unit, vec2f(269.5, 183.3)))) * 43758.5453);
    let cells = vec2f(m.wall.y, m.wall.z / 2.0); let suv = uv + floor(pick * cells) / cells;
    base = textureSampleGrad(texBase, samp, suv, lb, gx, gy).rgb * unitTone(pick.x, max(length(gx), length(gy)) * m.wall.y); let nr = textureSampleGrad(texNormal, samp, suv, ln, gx, gy).rgb;
    let xy = nr.xy * 2.0 - 1.0; rgh = nr.z; grimeT = textureSampleGrad(texRough, samp, guv, lr, hx, hy).rg;
    s.normal = normalize(c.anyT * xy.x + c.anyB * xy.y + c.n * sqrt(max(0.01, 1.0 - dot(xy, xy))));
  } else {
    base = textureSampleGrad(texBase, samp, uv, lb, gx, gy).rgb; rgh = textureSampleGrad(texRough, samp, uv, lr, gx, gy).g;
    let tn = textureSampleGrad(texNormal, samp, uv, ln, gx, gy).rgb * 2.0 - 1.0;
    s.normal = normalize(c.anyT * (tn.x * m.tint.w) + c.anyB * (tn.y * m.tint.w) + c.n * max(0.08, tn.z));
  }
  let blkH = hash2(floor(vec2f(c.horiz / 2.4, p.y / 1.2)));
  let aa = 1.0 - smoothstep(140.0, 480.0, c.dist);
  let blkVar = select(1.0 + (blkH - 0.5) * 0.09 * ws * c.wall * aa, 1.0, drawn);
  let storyF = fract(p.y / 3.7);
  let ledge = 1.0 - (1.0 - smoothstep(0.0, 0.24, 1.0 - storyF)) * 0.16 * ws * c.wall * aa;
  let h1 = fract(sin(floor((p.x + p.z) * 2.15) * 12.9898) * 43758.5453); let h2 = fract(h1 * 7.13 + 0.37);
  let run1 = fract(p.y / (4.2 + h2 * 5.8) + h1);
  let streak = select(smoothstep(0.64, 0.96, h1) * pow(run1, 1.85) * aa, smoothstep(0.34, 0.86, grimeT.g) * (0.35 + storyF * 0.65), drawn) * c.wall;
  let soot = select(0.0, smoothstep(0.44, 0.80, grimeT.r), drawn);
  let grime = (1.0 - smoothstep(0.0, 14.0, p.y)) * 0.24 * c.wall;
  let macro1 = sin(p.x * 0.055 + sin(p.z * 0.042)) * sin(p.z * 0.06 + p.y * 0.015) * 0.5 + 0.5;
  let dark = clamp((1.0 - soot * ((1.0 - metal) * 0.10 + 0.04)) * (1.0 - (streak * 0.18 + grime + macro1 * 0.12) * ws), 0.54, 1.08);
  let raw = base * m.tint.rgb * blkVar * ledge * dark;
  let patS = smoothstep(0.32, 0.78, macro1 * 0.65 + streak * 0.7);
  let pat = mix(raw, mix(raw * 0.85 + ${P(5674112)} * 0.22, ${P(3155998)}, patS * 0.48), m.phys.w);
  let top = smoothstep(0.68, 0.90, c.n.y);
  let baseCol = mix(pat, mix(${P(3026995)}, ${P(4670784)}, macro1), top * 0.78 * m.flags.x);
  let wet = scene.look.y;
  let wallWet = wet * (0.48 + streak * 0.34 + (1.0 - smoothstep(0.0, 12.0, p.y)) * 0.18);
  let surfWet = sat(mix(wallWet, wet, top));
  s.color = baseCol * (1.0 - surfWet * 0.28 * (1.0 - metal));
  let dry = clamp(rgh * m.phys.x + (macro1 - 0.45) * select(0.16, 0.06, drawn) * ws + soot * 0.10 + grime * 0.5, 0.12, 0.97);
  s.roughness = mix(dry, max(0.14, dry * 0.34), surfWet); s.metalness = metal;

  let tier = fract(p.y / 16.0); let cone = pow(max(sin(c.horiz * 0.74 + c.bHash * 6.283), 0.0), 4.0);
  let beam = (1.0 - smoothstep(0.0, 0.88, tier)) * smoothstep(0.0, 0.06, tier);
  let crown = smoothstep(32.0, 88.0, p.y) * (0.45 + cone * 0.55);
  let up = smoothstep(0.34, 0.42, c.bHash) * c.wall * (beam * cone * 0.72 + crown * 0.68);
  let heritage = s.color * mix(${P(16760166)}, ${P(16766612)}, c.bHash2) * up * c.night * 1.15 * m.flags.y;
  let high = smoothstep(42.0, 125.0, p.y);
  let para = smoothstep(0.90, 0.985, fract(p.y / 14.8)) * c.wall;
  let fin = smoothstep(0.92, 0.99, abs(sin(c.horiz * 0.24 + c.bHash * 3.14))) * high * c.wall;
  let sig = smoothstep(0.71, 0.73, c.bHash); let cons = smoothstep(0.29, 0.31, c.bHash) * (1.0 - sig);
  let hue = mix(${P(16574136)}, mix(${P(7066111)}, ${P(4382893)}, smoothstep(0.50, 0.72, c.bHash2)), smoothstep(0.25, 0.50, c.bHash2));
  let metalEm = (hue * sat(para * (0.45 + high * 0.55) + fin * 0.65) * sig * 1.45 + ${P(16113852)} * para * high * 0.70 * cons * 0.75) * c.night * m.flags.z;
  s.emissive = heritage + metalEm + m.emissive.rgb * mix(0.25, 1.35, c.night) + s.color * streetBounce(p, c.n) * (1.0 - metal * 0.45);
  return s;
}

fn stainedSurface(c: Common) -> Surface {
  var s: Surface; let p = c.p;
  let mull = smoothstep(0.06, 0.14, abs(fract(c.horiz / 1.15) - 0.5)); let bar = smoothstep(0.04, 0.09, abs(fract(p.y / 1.45) - 0.5));
  let q = fract(vec2f(c.horiz * 2.8 + p.y * 1.5, c.horiz * 2.8 - p.y * 1.5));
  let lead = smoothstep(0.08, 0.16, q.x) * (1.0 - smoothstep(0.84, 0.92, q.x)) * smoothstep(0.08, 0.16, q.y) * (1.0 - smoothstep(0.84, 0.92, q.y));
  let mask = mull * bar * lead; let h = hash2(floor(vec2f(c.horiz * 0.9, p.y * 0.7)));
  let jewel = mix(mix(${P(11365146)}, ${P(7673620)}, smoothstep(0.38, 0.52, h)), ${P(1583447)}, smoothstep(0.68, 0.84, h));
  s.color = mix(${P(789518)}, jewel * 0.34, mask);
  s.emissive = mix(jewel, ${P(15900216)}, 0.38) * mask * mix(0.03, 1.25, smoothstep(0.18, 0.92, scene.look.x));
  s.normal = c.n; s.roughness = 0.15; s.metalness = 0.14;
  return s;
}

fn glassSurface(c: Common, m: Material) -> Surface {
  var s: Surface; let p = c.p; let N = c.n;
  let baseTex = textureSample(texBase, samp, c.uvWall, u32(m.tex.z)).rgb; let rgh = textureSample(texRough, samp, c.uvWall, u32(m.reflectTint.w)).g;
  let tn = textureSample(texNormal, samp, c.uvWall, u32(m.tex.w)).rgb * 2.0 - 1.0;
  s.normal = normalize(c.wallT * (tn.x * m.tint.w) + vec3f(0.0, tn.y * m.tint.w, 0.0) + N * max(0.18, tn.z));
  let nightK = scene.look.x; let wet = scene.look.y; let overcast = scene.look.z;
  let gN = normalize(vec3f(N.x + 1e-5, 0.0, N.z)); let gT = normalize(vec3f(-gN.z, 0.0, gN.x)); let V = normalize(p - view.camera.xyz);
  let vWall = smoothstep(0.45, 0.85, c.wall); let ground = 1.0 - step(4.6, p.y);
  let bayW = mix(2.3, 3.0, ground); let floorH = mix(3.7, 4.6, ground); let along = dot(p.xz, gT.xz);
  let floorV = mix((p.y - 4.6) / 3.7 + 1.0, p.y / 4.6, ground);
  let uvC = vec2f(along / bayW, floorV); let pane = floor(uvC); let bayF = fract(uvC); let room = floor(vec2f(uvC.x * 0.5, floorV));
  let far = smoothstep(140.0, 260.0, c.dist);
  let h = mix(hash2(room + vec2f(3.1, 7.7)), 0.5, far); let h2 = mix(hash2(pane + vec2f(11.3, 19.7)), 0.5, far); let h3 = mix(hash2(room + vec2f(29.3, 5.3)), 0.5, far);
  let rf = vec2f(fract(uvC.x * 0.5), bayF.y);
  let rd = vec3f(dot(V, gT) / (bayW * 2.0), V.y / floorH, max(dot(V, -gN), 0.06) / mix(3.6, 5.6, ground));
  let sx = mix(-1e-4, 1e-4, step(0.0, rd.x)); let sy = mix(-1e-4, 1e-4, step(0.0, rd.y));
  let tx = (step(0.0, rd.x) - rf.x) / (rd.x + sx); let ty = (step(0.0, rd.y) - rf.y) / (rd.y + sy); let tz = 1.0 / rd.z;
  let tHit = min(tz, min(tx, ty)); let hit = vec3f(rf + rd.xy * tHit, rd.z * tHit);
  let isBack = step(tz, min(tx, ty)); let isY = (1.0 - isBack) * step(ty, tx); let isCeil = isY * step(0.0, rd.y); let isFloor = isY - isCeil; let isSide = 1.0 - isBack - isY;
  let cg = fract(hit.xz * 2.0);
  let troffer = smoothstep(0.18, 0.26, cg.x) * (1.0 - smoothstep(0.74, 0.82, cg.x)) * smoothstep(0.22, 0.30, cg.y) * (1.0 - smoothstep(0.70, 0.78, cg.y)) * isCeil;
  let desk = mix(mix(0.56, 0.72, ground), 1.0, smoothstep(0.28, 0.34, hit.y));
  let wallTone = mix(mix(${P(4669494)}, ${P(3028544)}, h), ${P(10522232)}, ground); let floorTone = mix(${P(1315602)}, ${P(7629664)}, ground);
  let box = mix(${P(5395031)}, ${P(10920602)}, ground) * isCeil + floorTone * isFloor + wallTone * desk * isBack + wallTone * (0.50 + (1.0 - hit.z) * 0.42) * isSide;
  let edgeAO = 0.56 + smoothstep(0.0, 0.14, min(hit.x, 1.0 - hit.x)) * smoothstep(0.0, 0.14, min(hit.y, 1.0 - hit.y)) * 0.44;
  let inBlind = step(0.38 + h3 * 0.44, bayF.y) * step(0.52, h2) * (1.0 - ground) * (1.0 - far);
  let slat = (0.62 + (sin(bayF.y * 54.0) * 0.5 + 0.5) * 0.38) * (0.22 + h3 * 0.14);
  let boxShade = mix(box * edgeAO, ${P(2697515)}, far);
  let clust = hash2(vec2f(c.bHash * 19.3 + pane.y * 0.37, floor(pane.y * 0.5)));
  let occ = select(select(0.78, 0.66, c.bHash > 0.30), 0.52, c.bHash > 0.68);
  let roomLit = mix(smoothstep(occ, occ + 0.10, mix(h, clust, 0.48)), 1.0 - occ, far);
  let lit = sat(max(roomLit, ground * smoothstep(0.22, 0.55, h3)));
  let lamp = mix(mix(${P(16766612)}, ${P(14085375)}, smoothstep(0.58, 0.92, h3)), ${P(16765327)}, ground * 0.65);
  let dayIn = (0.44 + ground * 0.22) * (1.0 - nightK * 0.84) * (1.0 - overcast * 0.25);
  let lampK = lit * (0.20 + nightK * 1.15) * (0.55 + h2 * 0.45);
  let roomBase = boxShade * (lamp * lampK + dayIn) + lamp * troffer * lampK * 0.95;
  let roomCol = mix(roomBase, ${P(15919323)} * slat * (lamp * (lampK * 0.5) + dayIn + 0.18), inBlind);
  let pn = normalize(N + vec3f((h2 - 0.5) * 0.020, (h3 - 0.5) * 0.014, (h - 0.5) * 0.020)); let R = V - pn * (dot(V, pn) * 2.0);
  let fres = clamp(0.11 + pow(sat(1.0 - abs(dot(V, pn))), 4.2) * 0.69, 0.04, 0.80);
  let sy1 = scene.sunDir.y; let elev = sat(sy1 * 1.7); let gold = smoothstep(0.02, 0.14, sy1) * (1.0 - smoothstep(0.24, 0.48, sy1));
  let ray = min(3200.0, (1500.0 - p.y) / max(R.y, 0.22)); let cl = (p.xz + R.xz * ray) / 1800.0;
  let cw1 = sin(cl.x * 2.3 + sin(cl.y * 1.7) * 0.9) * 0.5 + 0.5; let cw2 = sin(cl.y * 3.1 - cl.x * 1.4 + 1.3) * 0.5 + 0.5; let band = cw1 * 0.62 + cw2 * 0.38;
  let horizon = mix(mix(${P(10467540)}, ${P(12571880)}, elev), ${P(14258005)}, gold * 0.72);
  let zenith = mix(mix(${P(2641290)}, ${P(2052768)}, elev), ${P(2374509)}, gold * 0.58);
  let clouds = mix(mix(horizon, zenith, smoothstep(0.0, 0.55, R.y)), mix(${P(16107672)}, ${P(15922938)}, elev), smoothstep(0.48, 0.80, band) * smoothstep(0.06, 0.28, R.y) * 0.42);
  let sky = mix(clouds, mix(${P(7239812)}, ${P(3554889)}, smoothstep(0.0, 0.62, R.y)), overcast);
  let street = smoothstep(-0.35, 0.08, R.y);
  let canyon = mix(mix(${P(6053729)}, ${P(10262156)}, street), mix(${P(658447)}, ${P(2104602)}, street), max(nightK, overcast * 0.45)); let cv = mix(0.28, 0.88, smoothstep(3.0, 38.0, p.y));
  let far4 = acrossStreet(p, R, gN, c.dist);
  let refl = mix(mix(canyon, sky, smoothstep(mix(0.14, -0.02, cv), mix(0.36, 0.12, cv), R.y)), far4.rgb, far4.a);
  let rawGlass = baseTex * m.tint.rgb; let glassBase = mix(rawGlass, vec3f(dot(rawGlass, vec3f(0.299, 0.587, 0.114)) * 0.82), overcast * 0.70);
  let jamb = 1.0 - smoothstep(0.448, 0.498, abs(bayF.x - 0.5)) * (1.0 - smoothstep(70.0, 165.0, c.dist)) * vWall * 0.68;
  let slab = mix(1.0, smoothstep(0.0, 0.05, bayF.y) * (1.0 - smoothstep(0.93, 1.0, bayF.y)), vWall * (1.0 - ground * 0.4));
  let sheen = mix(m.reflectTint.rgb, ${P(9081758)}, overcast * 0.60);
  let day = mix(roomCol * mix(vec3f(1.0), m.reflectTint.rgb, 0.22), refl * sheen, clamp(fres * mix(0.58, 0.92, cv), 0.06 + far4.a * 0.24, 0.78));
  let sheetW = mix(0.28, 0.06, ground); let sheet = glassBase * sheetW + day * (1.0 - sheetW * 0.45);
  s.color = mix(glassBase * 0.90, mix(glassBase * 0.30, sheet, slab), vWall) * jamb;
  let glow = mix(boxShade * lamp * lampK * 0.90 + lamp * troffer * lampK * 0.75, lamp * lampK * slat * 0.40, inBlind) * slab * vWall * mix(0.08, 1.25, c.night) * jamb;
  let rim = refl * mix(sheen, ${P(14212836)}, 0.5) * fres * mix(mix(0.95, 0.62, cv), 0.14, smoothstep(0.18, 0.90, nightK)) * slab * vWall * jamb;
  let crown = smoothstep(65.0, 140.0, p.y) * smoothstep(0.88, 0.98, fract(p.y / 14.8)) * c.wall;
  let sig = mix(${P(16310445)}, ${P(7132927)}, smoothstep(0.35, 0.65, c.bHash2)) * smoothstep(0.71, 0.73, c.bHash) * crown * c.night * 0.95;
  // by day a room is lit from inside and through its own glass, not by the light on the wall outside
  let dayRoom = lamp * lit * 0.24 + ${P(15134975)} * exp(rd.z * tHit * -1.5) * sat(scene.sunDir.y) * 0.26;
  let dayGlow = mix(boxShade * mix(2.4, 2.2, ground) * dayRoom + lamp * troffer * lit * 0.42, ${P(15919323)} * slat * 0.10, inBlind)
    * mix(vec3f(1.0), m.reflectTint.rgb, 0.35) * (1.0 - fres) * (1.0 - nightK) * slab * vWall * jamb;
  s.emissive = glow + dayGlow + sig + rim;
  s.roughness = mix(clamp(rgh * m.phys.x * 1.25, 0.06, 0.30), 0.045, wet * 0.65); s.metalness = m.phys.y * 0.35;
  return s;
}

// ---- the city's meshes: line-by-line ports of games/apex/src/tsl/apexMaterialsTsl.ts (createApexFacadeTslMaterial without its landmark branch,
// createApexGlassTslMaterial, archSkyReflectionTsl, apexHeadlightSpotTsl) and playkit/render/liveLighting.ts (the bounce light of
// enhanceMaterialWithPlaykitGi, without its close-up roughness noise and per-place lookup). If a constant changes there, change it here.
const LUMA = vec3f(0.2126, 0.7152, 0.0722);
struct CityLevel { y: f32, seed: f32 };
/** height above the building's base and its 0..1 seed, from the packed vertex number (cityBatch.ts: CITY_SEED_STEP 2048, CITY_SEED_LEVELS 32) */
fn cityLevel(aux: f32, worldY: f32, sweep: f32, on: f32) -> CityLevel {
  if (on < 0.5) { return CityLevel(worldY, sweep * 0.5 + 0.5); }
  let idx = floor((aux + 1024.0) / 2048.0);
  return CityLevel(aux - idx * 2048.0, (idx + 0.5) / 32.0);
}
fn citySky(R: vec3f, p: vec3f, glint: f32) -> vec3f {
  let sunDir = scene.sunDir.xyz; let ry = R.y; let overcast = scene.look.z;
  let sunElev = sat(sunDir.y * 1.7);
  let gold = smoothstep(0.02, 0.14, sunDir.y) * (1.0 - smoothstep(0.24, 0.46, sunDir.y));
  let canyon = mix(vec3f(0.025, 0.036, 0.056), vec3f(0.10, 0.115, 0.145), smoothstep(-0.45, 0.02, ry));
  let horizDay = mix(mix(vec3f(0.46, 0.58, 0.74), vec3f(0.54, 0.70, 0.88), sunElev), vec3f(0.84, 0.54, 0.32), gold * 0.75);
  let zenithDay = mix(mix(vec3f(0.10, 0.26, 0.58), vec3f(0.08, 0.28, 0.66), sunElev), vec3f(0.12, 0.22, 0.46), gold * 0.65);
  var sky = mix(horizDay, zenithDay, smoothstep(-0.02, 0.52, ry));
  let cl = (p.xz + R.xz * min(3200.0, (1500.0 - p.y) / max(ry, 0.22))) / 1100.0;
  let cw1 = sin(cl.x * 2.3 + sin(cl.y * 1.7) * 0.9) * 0.5 + 0.5; let cw2 = sin(cl.y * 3.1 - cl.x * 1.4 + 1.3) * 0.5 + 0.5;
  let clMask = smoothstep(0.48, 0.80, cw1 * 0.62 + cw2 * 0.38) * smoothstep(0.02, 0.24, ry);
  sky = mix(sky, mix(vec3f(0.96, 0.78, 0.58), vec3f(0.96, 0.97, 0.98), sunElev), clMask * 0.48);
  let envDay = mix(canyon, sky, smoothstep(-0.08, 0.05, ry));
  let sDot = max(dot(R, normalize(sunDir)), 0.0);
  let sunTint = mix(vec3f(1.0, 0.68, 0.36), vec3f(1.0, 0.95, 0.86), sat(sunDir.y * 1.8));
  let sunGlint = sunTint * (pow(sDot, 54.0) * 1.25 + pow(sDot, 9.0) * 0.14);
  let envNight = mix(vec3f(0.11, 0.125, 0.175), vec3f(0.055, 0.09, 0.19), smoothstep(-0.05, 0.58, ry)) + vec3f(0.085, 0.068, 0.052) * (1.0 - smoothstep(-0.18, 0.14, ry));
  let cloudSky = mix(vec3f(0.43, 0.47, 0.52), vec3f(0.19, 0.23, 0.28), smoothstep(0.0, 0.65, ry));
  let diffuseSky = mix(envDay, cloudSky, overcast * smoothstep(-0.08, 0.06, ry));
  let sunVisible = (1.0 - overcast) * smoothstep(-0.04, 0.08, sunDir.y);
  return mix(diffuseSky + sunGlint * sunVisible * glint, envNight, scene.look.x);
}
fn headlight(p: vec3f, n: vec3f, base: vec3f) -> vec3f {
  let toFrag = p - scene.hlPos.xyz; let dist = length(toFrag); let L = toFrag / max(dist, 0.25); let fwd = dot(L, scene.hlDir.xyz);
  let wide = smoothstep(0.56, 0.90, fwd); let core = smoothstep(0.86, 0.992, fwd);
  let vCut = smoothstep(-0.48, -0.02, L.y) * (1.0 - smoothstep(0.14, 0.42, L.y));
  let atten = 1.0 / (1.0 + dist * 0.048 + dist * dist * 0.0019);
  let nearFill = (1.0 - smoothstep(2.0, 20.0, dist)) * smoothstep(0.26, 0.78, fwd) * 0.60;
  let ndl = 0.48 + sat(dot(n, -L)) * 0.52;
  let energy = ((wide * 1.35 + core * 1.90) * vCut + nearFill) * atten * ndl * scene.hlPos.w;
  return (base + vec3f(0.085, 0.085, 0.09)) * vec3f(1.00, 0.94, 0.84) * energy * 1.60;
}
fn giBounce(n: vec3f, albedo: vec3f, metal: f32, strength: f32) -> vec3f {
  let hemi = mix(scene.giDown.rgb, scene.giUp.rgb, sat(n.y * 0.5 + 0.5));
  var incident = hemi; var alb = albedo;
  if (scene.giHorizon.w > 0.5) {
    incident = mix(hemi, scene.giHorizon.rgb, sat(dot(n, scene.giDir.xyz) * 0.5 + 0.5) * 0.34);
    alb = albedo * (1.0 - sat(metal) * 0.75) * scene.giDown.w;
  }
  return mix(incident, vec3f(0.55, 0.34, 0.14), scene.giUp.w * 0.65) * alb * strength;
}

fn facadeSurface(in: V2F, c: Common, m: Material) -> Surface {
  var s: Surface; let p = c.p; let nG = c.n;
  let sweep = sin(dot(p.xz, vec2f(0.061, 0.037)));
  let lv = cityLevel(in.aux, p.y, sweep, m.more.x); let levelY = lv.y; let bSeed = lv.seed; let bAge = fract(bSeed * 7.31);
  let tile = m.bits.z; let world = tile > 0.0; let drawn = world && m.wall.x > 0.0 && m.more.y >= 0.0 && m.more.z >= 0.0; let hasOrm = m.mesh.x >= 0.0; let lean = m.bits.w > 0.5;
  // walls run along their horizontal tangent (right-handed with up and the face normal), roofs on x / -z
  let nA = abs(nG); let isRoof = step(max(nA.x, nA.z), nA.y);
  let nH = normalize(vec3f(nG.x + 1e-5, 0.0, nG.z)); let tH = vec3f(nH.z, 0.0, -nH.x);
  let metres = mix(vec2f(dot(p, tH), levelY), vec2f(p.x, -p.z), isRoof);
  let worldT = mix(tH, vec3f(1.0, 0.0, 0.0), isRoof); let worldB = mix(vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, -1.0), isRoof);
  let meshUv = in.uv * m.uvT.xy + m.uvT.zw;
  var uv = select(meshUv, metres / max(tile, 1e-3), world);
  // every gradient is taken here, before anything branches on the material
  let gx = dpdx(uv); let gy = dpdy(uv); let wm = metres / max(m.wall.x, 1e-3); let wx = dpdx(wm); let wy = dpdy(wm);
  let dp1 = dpdx(p); let dp2 = dpdy(p); let mx = dpdx(meshUv); let my = dpdy(meshUv);
  let tA = normalize(vec3f(nG.z + 1e-5, 0.0, -nG.x)); let alongM = dot(p.xz, tA.xz); let colU = alongM / 0.62 + bSeed * 17.0; let colW = fwidth(colU);
  let V = normalize(view.camera.xyz - p);

  var heightRel = 0.5; let relief = m.mesh.y >= 0.0 && !world;
  if (relief) {
    let lh = u32(m.mesh.y); let tP = normalize(vec3f(-nH.z + 1e-5, 0.0, nH.x)); let shift = vec2f(dot(V, tP), V.y);
    let depth = m.mesh.z * (1.0 - smoothstep(24.0, 72.0, c.dist));
    let h0 = textureSampleGrad(texHeight, samp, uv, lh, gx, gy).r;
    let h1 = textureSampleGrad(texHeight, samp, uv + shift * (h0 - 0.5) * depth, lh, gx, gy).r;
    uv = uv + shift * (mix(h0, h1, 0.5) - 0.5) * depth; heightRel = h1;
  }
  var raw = vec3f(0.5); var N = nG; var drawnRough = 0.8;
  if (drawn) {
    // sampleWall(): each brick, block or panel borrows the picture of another one; whole units across, pairs of courses up, so the joints still meet
    let course = floor(wm.y * m.wall.z); let unit = vec2f(floor(wm.x * m.wall.y + fract(course * 0.5) * 2.0 * m.wall.w), course);
    let pick = fract(sin(vec2f(dot(unit, vec2f(127.1, 311.7)), dot(unit, vec2f(269.5, 183.3)))) * 43758.5453);
    let cells = vec2f(m.wall.y, m.wall.z / 2.0); let suv = wm + floor(pick * cells) / cells;
    raw = textureSampleGrad(texWallA, samp, suv, u32(max(m.more.y, 0.0)), wx, wy).rgb * m.reflectTint.rgb * unitTone(pick.x, max(length(wx), length(wy)) * m.wall.y);
    let nr = textureSampleGrad(texWallN, samp, suv, u32(max(m.more.z, 0.0)), wx, wy).rgb; let xy = nr.xy * 2.0 - 1.0; drawnRough = nr.z;
    N = normalize(worldT * xy.x + worldB * xy.y + nG * sqrt(max(0.01, 1.0 - dot(xy, xy))));
  } else {
    if (m.tex.z >= 0.0) { raw = textureSampleGrad(texBase, samp, uv, u32(m.tex.z), gx, gy).rgb; }
    if (m.tex.w >= 0.0) {
      let tn = textureSampleGrad(texNormal, samp, uv, u32(m.tex.w), gx, gy).rgb * 2.0 - 1.0; let ns = m.tint.w;
      if (world) { N = normalize(worldT * (tn.x * ns) + worldB * (tn.y * ns) + nG * tn.z); }
      else {
        // three's tangent frame from screen-space derivatives (no tangents on the mesh)
        let q1 = cross(dp2, nG); let q0 = cross(nG, dp1); let T = q1 * mx.x + q0 * my.x; let B = q1 * mx.y + q0 * my.y;
        let k = inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
        N = normalize(T * (tn.x * ns * k) + B * (tn.y * ns * k) + nG * tn.z);
      }
    }
  }
  var col = raw * m.tint.rgb;
  // continuous weathering across cell boundaries
  let streak = sin(dot(p.xz, vec2f(1.37, 1.91)) + sweep * 3.0) * 0.5 + 0.5;
  let wall = 1.0 - smoothstep(0.35, 0.6, abs(nG.y));
  let splash = (1.0 - smoothstep(0.08, 1.65, levelY)) * wall;
  let stain = splash * (streak * 0.13 + 0.075);
  let canyonAO = mix(0.78, 1.0, smoothstep(0.0, 18.0, levelY));
  let lum = dot(col, LUMA); let mortarAO = smoothstep(0.06, 0.48, lum);
  col = col * (vec3f(1.0) + vec3f(0.045, 0.018, -0.015) * sweep) * (0.88 + mortarAO * 0.14) * canyonAO * (1.0 - stain);
  if (relief) { col *= mix(0.9, 1.04, heightRel); }
  // per-building identity, then the contact shadow at the pavement and the undersides of ledges
  col = col * mix(vec3f(0.95, 0.965, 0.99), vec3f(1.035, 1.0, 0.955), bSeed) * (0.93 + fract(bSeed * 3.17) * 0.12);
  col = col * (1.0 - (1.0 - smoothstep(-0.1, 0.9, levelY)) * wall * 0.2) * mix(1.0, 0.72, smoothstep(0.25, 0.9, -nG.y));
  var grime = 0.0;
  if (!lean) {
    // dirt runs hanging under each storey ledge in random columns, plus broad rain staining on older buildings
    let colF = fract(colU); let colR = hash2(vec2f(floor(colU), bSeed * 31.0));
    let storeyT = fract(levelY / 3.6 + colR * 0.3);
    let drip = pow(storeyT, 3.0) * step(0.55, colR) * smoothstep(0.0, 0.5, min(colF, 1.0 - colF));
    let dripAA = mix(0.056, drip, 1.0 - smoothstep(0.35, 1.0, colW));
    let rainBand = smoothstep(0.62, 1.0, sin(alongM * 0.83 + sin(levelY * 0.11 + bSeed * 6.2) * 1.7 + bSeed * 40.0) * 0.5 + 0.5);
    grime = sat(wall * (dripAA * (0.55 + bAge * 0.9) + rainBand * bAge * 0.5) * smoothstep(1.2, 4.0, levelY));
    col = col * (1.0 - grime * 0.22) * mix(vec3f(1.0), vec3f(0.97, 0.95, 0.92), grime);
  }
  let wetSurface = sat(scene.look.y * (mix(1.0, 0.44 + streak * 0.13, wall) + splash * 0.34));
  col *= 1.0 - wetSurface * 0.22;
  var rough = 0.80; var metal = 0.04; s.ao = 1.0;
  if (drawn) { rough = drawnRough; metal = 0.0; }
  else if (hasOrm) {
    let orm = textureSampleGrad(texRough, samp, uv, u32(m.mesh.x), gx, gy).rgb; let ao = clamp(orm.r, 0.28, 1.0);
    rough = clamp(orm.g, 0.04, 0.97); metal = sat(orm.b);
    col *= mix(0.82, 1.05, ao); s.ao = mix(0.46, 1.0, ao);             // surfaceVisibility.masonry (playkit/world/viewDetail.ts)
  } else {
    let t = smoothstep(0.18, 0.76, lum); let trim = m.bits.y > 0.5;
    rough = select(mix(0.93, 0.80, t), mix(0.46, 0.30, t), trim); metal = select(0.0, 0.72, trim);
  }
  rough += grime * 0.08;
  // windows painted into ordinary sheets: smooth glass with a sky / canyon reflection instead of flat blue paint
  var painted = 0.0;
  if (!drawn && !lean) {
    let blue = smoothstep(1.1, 1.4, raw.b / max(raw.r, 0.04)) * (1.0 - smoothstep(0.32, 0.6, dot(raw, LUMA)));
    painted = wall * select(blue, max((1.0 - smoothstep(0.12, 0.26, rough)) * (1.0 - smoothstep(0.3, 0.5, metal)), blue * 0.8), hasOrm);
    let fres = 0.04 + pow(1.0 - sat(dot(nH, V)), 5.0) * 0.96;
    let behind = col * vec3f(0.42, 0.46, 0.52);
    let canyonRefl = mix(0.32, 0.5, smoothstep(3.0, 40.0, levelY)); let far5 = acrossStreet(p, reflect(-V, nH), nH, c.dist);
    col = mix(col, mix(behind, mix(citySky(reflect(-V, nH), p, 0.0) * canyonRefl, far5.rgb, far5.a), clamp(fres * 1.6 + 0.22, 0.0, 0.92)), painted * 0.9);
    rough = mix(rough, 0.16, painted); metal = mix(metal, 0.0, painted);
  }
  // warm street-level bounce on lower walls at night, and the player's headlights
  let streetUp = (1.0 - smoothstep(1.5, 14.5, levelY)) * scene.look.x * wall;
  var em = col * vec3f(0.24, 0.15, 0.075) * streetUp;
  if (scene.hlPos.w > 0.0) { em += headlight(p, N, col) * 0.60 * (1.0 - painted); }
  rough *= 1.0 - wetSurface * 0.48;
  em += col * streetBounce(p, nG) * (0.8 - metal * 0.4);
  s.roughness = clamp(rough, 0.03, 0.98); s.metalness = metal; s.normal = N;
  s.emissive = em + giBounce(N, col, metal, 0.16);
  s.color = col * mix(vec3f(1.0), in.color, m.bits.x);
  return s;
}

fn cityGlassSurface(in: V2F, c: Common, m: Material) -> Surface {
  var s: Surface; let p = c.p; let lv = cityLevel(in.aux, p.y, 0.0, m.more.x); let levelY = lv.y; let tint = m.tint.rgb; let night = scene.look.x;
  let gWall = 1.0 - smoothstep(0.35, 0.6, abs(c.n.y));
  let gN = normalize(vec3f(c.n.x + 1e-5, 0.0, c.n.z)); let gT = normalize(vec3f(-gN.z + 1e-5, 0.0, gN.x));
  // one storefront floor, then the office stack
  let ground = 1.0 - step(4.6, levelY); let bayW = mix(1.85, 3.0, ground); let bayH = mix(3.65, 4.6, ground);
  let along = dot(p.xz, gT.xz); let floorV = mix((levelY - 4.6) / 3.65 + 1.0, levelY / 4.6, ground);
  let uvC = vec2f(along / bayW, floorV); let f = fract(uvC); let paneId = floor(uvC); let roomId = floor(vec2f(uvC.x * 0.5, floorV));
  // the bars are box-filtered over the pixel's footprint; once a bay is a few pixels across, grid and randomness fade to their average
  let fw = max(vec2f(fwidth(along) / bayW, fwidth(levelY) / bayH), vec2f(1e-4)); let farFw = smoothstep(0.22, 0.55, max(fw.x, fw.y));
  let ex = min(f.x, 1.0 - f.x);
  let mull = 1.0 - smoothstep(0.032 - fw.x, 0.032 + fw.x, ex);
  let trans = max(smoothstep(0.955 - fw.y, 0.955 + fw.y, f.y), 1.0 - smoothstep(0.035 - fw.y, 0.035 + fw.y, f.y));
  let spand = (1.0 - ground) * smoothstep(14.0, 22.0, levelY) * mix(1.0 - smoothstep(0.11 - fw.y, 0.11 + fw.y, f.y), 0.11, farFw);
  let bars = mix(sat(mull + trans), 0.14, farFw); let gGlass = (1.0 - spand) * (1.0 - bars);
  let pRand = mix(vec2f(hash2(paneId + vec2f(7.1, 2.3)), hash2(paneId + vec2f(19.7, 5.1))), vec2f(0.5), farFw);
  let warpN = normalize(gN + gT * ((pRand.x - 0.5) * 0.022) + vec3f(0.0, (pRand.y - 0.5) * 0.016, 0.0));
  let rdW = normalize(p - view.camera.xyz);
  let fres = 0.045 + pow(1.0 - sat(dot(warpN, -rdW)), 3.8) * 0.78;
  let reflSky = citySky(reflect(rdW, warpN), p, 1.0) * tint * (0.955 + pRand.x * 0.09);
  let unlit = mix(vec3f(0.032, 0.048, 0.076), vec3f(0.045, 0.064, 0.098), night);
  var roomEmis: vec3f; var roomCol: vec3f;
  if (m.bits.w > 0.5) {
    let occ = mix(0.10 + night * 0.24, 0.42 + night * 0.20, ground);
    let lit = mix(step(1.0 - occ, hash2(roomId + vec2f(41.3, 13.7))), occ, farFw);
    let lamp = mix(vec3f(1.00, 0.76, 0.44), vec3f(0.74, 0.86, 1.00), step(0.76, pRand.x));
    roomEmis = lamp * lit * (smoothstep(0.08, 0.75, f.y) * 0.62 + 0.32) * (0.025 + night * 0.54);
    roomCol = mix(unlit, roomEmis * 0.55 + vec3f(0.05, 0.048, 0.045), lit);
  } else {
    // clustered floor suites, then each two-pane room as a real box behind the glass
    let bCluster = floor(paneId / 8.0);
    let suite = smoothstep(0.30, 0.76, hash2(vec2f(bCluster.x + bCluster.y * 3.7, paneId.y + 17.0))) * 0.28;
    let occ = mix(0.07 + night * 0.16 + suite * night, 0.42 + night * 0.20, ground);
    let lit = mix(step(1.0 - occ, hash2(roomId + vec2f(41.3, 13.7))), occ, farFw);
    let tempRoll = hash2(roomId + vec2f(29.3, 7.7));
    let lamp = mix(mix(vec3f(1.00, 0.66, 0.30), vec3f(1.00, 0.84, 0.60), smoothstep(0.22, 0.68, tempRoll)), vec3f(0.72, 0.85, 1.00), step(0.80, tempRoll));
    let roomD = mix(3.4, 5.5, ground); let rf = vec2f(fract(uvC.x * 0.5), f.y);
    let rd = vec3f(dot(rdW, gT) / (bayW * 2.0), rdW.y / bayH, max(dot(rdW, -gN), 0.06) / roomD);
    let sx = mix(-1e-4, 1e-4, step(0.0, rd.x)); let sy = mix(-1e-4, 1e-4, step(0.0, rd.y));
    let tx = (step(0.0, rd.x) - rf.x) / (rd.x + sx); let ty = (step(0.0, rd.y) - rf.y) / (rd.y + sy); let tz = 1.0 / rd.z;
    let tHit = min(tz, min(tx, ty)); let hit = vec3f(rf + rd.xy * tHit, rd.z * tHit);
    let isBack = step(tz, min(tx, ty)); let isY = (1.0 - isBack) * step(ty, tx); let isCeil = isY * step(0.0, rd.y); let isFloor = isY - isCeil; let isSide = 1.0 - isBack - isY;
    let r1 = hash2(roomId + vec2f(3.3, 8.1)); let r2 = hash2(roomId + vec2f(13.7, 2.9));
    let wallTone = mix(mix(vec3f(0.30, 0.27, 0.23), vec3f(0.19, 0.22, 0.26), r1), vec3f(0.34, 0.31, 0.27), ground);
    let cg = fract(hit.xz * 2.0);
    let troffer = smoothstep(0.18, 0.26, cg.x) * (1.0 - smoothstep(0.74, 0.82, cg.x)) * smoothstep(0.22, 0.30, cg.y) * (1.0 - smoothstep(0.70, 0.78, cg.y)) * isCeil;
    let desk = mix(0.62, 1.0, smoothstep(0.28, 0.33, hit.y));
    let surf = vec3f(0.33, 0.33, 0.34) * isCeil + mix(vec3f(0.09, 0.08, 0.075), vec3f(0.15, 0.12, 0.09), r2) * isFloor + wallTone * desk * isBack + wallTone * (0.5 + (1.0 - hit.z) * 0.42) * isSide;
    let edgeAO = smoothstep(0.0, 0.12, min(hit.x, 1.0 - hit.x)) * smoothstep(0.0, 0.12, min(hit.y, 1.0 - hit.y)) * 0.45 + 0.55;
    let inBlind = step(0.36 + hash2(roomId + vec2f(9.4, 31.2)) * 0.58, f.y) * step(0.50, hash2(roomId + vec2f(13.1, 47.7))) * (1.0 - ground) * (1.0 - farFw);
    let slat = (0.62 + (sin(f.y * 54.0) * 0.5 + 0.5) * 0.38) * mix(0.20, 0.34, r2);
    let boxShade = mix(surf * edgeAO, vec3f(0.2, 0.19, 0.18), farFw);
    let lampK = lit * (0.45 + hash2(roomId) * 0.55) * (0.06 + night * 1.1);
    let dayIn = 0.22 * (1.0 - night * 0.85);
    let litBox = boxShade * (lamp * lampK + dayIn) + lamp * troffer * lampK * 0.9;
    roomCol = mix(mix(unlit, litBox, 0.7 + lit * 0.3), vec3f(1.0, 0.96, 0.9) * slat * (lamp * (lampK * 0.6) + (dayIn + 0.2)), inBlind);
    roomEmis = mix(boxShade * lamp * lampK * 0.95 + lamp * troffer * lampK * 0.7, lamp * lampK * slat * 0.45, inBlind) * (night * 0.9 + 0.1);
  }
  let canyonAO = mix(0.62, 1.0, smoothstep(0.0, 18.0, levelY));
  let faceSun = mix(0.56, 1.08, smoothstep(-0.22, 0.68, dot(gN, normalize(scene.sunDir.xyz))));
  let far4 = acrossStreet(p, reflect(rdW, warpN), gN, c.dist); let refl = mix(reflSky * faceSun, far4.rgb * tint, far4.a);
  let glassCol = mix(roomCol, refl, clamp(fres * 0.84, 0.10 + far4.a * 0.20, 0.84)) * mix(canyonAO, 1.0, far4.a * 0.6);
  let spandCol = mix(vec3f(0.042, 0.056, 0.082) * tint, reflSky * 0.42, clamp(fres * 0.54, 0.14, 0.48)) * canyonAO;
  // a recessed edge darkens near the gasket, with reflected room light on its inner lip
  let inset = min(ex - 0.032, min(f.y - 0.035, 0.955 - f.y));
  let reveal = (1.0 - smoothstep(0.0, 0.055, inset)) * (1.0 - farFw); let lip = smoothstep(-0.024, 0.0, inset) * reveal;
  let cw = mix(mix(glassCol * (1.0 - reveal * 0.24), spandCol, spand), vec3f(0.068, 0.078, 0.096) * canyonAO * (1.0 + lip * 0.48), bars);
  s.color = mix(vec3f(0.11, 0.125, 0.15), cw, gWall);
  s.roughness = mix(0.65, mix(mix(0.04, 0.16, spand), 0.28, bars), gWall);
  s.metalness = mix(0.12, mix(mix(0.22, 0.32, spand), 0.82, bars), gWall);
  // the sky glint glows only at dusk and night, so daytime towers keep sunlit and shadowed faces
  let glint = reflSky * (fres * mix(0.025, 0.24, night));
  s.emissive = (roomEmis * (0.84 + (1.0 - fres) * 0.26) + glint) * gGlass * gWall + roomEmis * lip * gWall * 0.085 + giBounce(c.n, s.color, s.metalness, 0.04);
  s.normal = c.n; s.ao = 1.0;
  return s;
}

/** three's PCFShadowFilter: five Vogel-disk taps turned by interleaved gradient noise */
fn tap(map: texture_depth_2d, uv: vec2f, z: f32) -> f32 { return textureSampleCompareLevel(map, shadowSamp, uv, z); }
/** three's PCFSoftShadowFilter, line for line */
fn softTaps(map: texture_depth_2d, at: vec2f, z: f32) -> f32 {
  let size = vec2f(textureDimensions(map)); let t = 1.0 / size; let f = fract(at * size + 0.5); let uv = at - f * t; let x = vec2f(t.x, 0.0); let y = vec2f(0.0, t.y);
  return (tap(map, uv, z) + tap(map, uv + x, z) + tap(map, uv + y, z) + tap(map, uv + t, z)
    + mix(tap(map, uv - x, z), tap(map, uv + 2.0 * x, z), f.x) + mix(tap(map, uv - x + y, z), tap(map, uv + 2.0 * x + y, z), f.x)
    + mix(tap(map, uv - y, z), tap(map, uv + 2.0 * y, z), f.y) + mix(tap(map, uv + x - y, z), tap(map, uv + x + 2.0 * y, z), f.y)
    + mix(mix(tap(map, uv - x - y, z), tap(map, uv + 2.0 * x - y, z), f.x), mix(tap(map, uv - x + 2.0 * y, z), tap(map, uv + 2.0 * x + 2.0 * y, z), f.x), f.y)) / 9.0;
}
fn mapVisibility(map: texture_depth_2d, m: mat4x4f, bias: f32, normalBias: f32, radius: f32, world: vec3f, normal: vec3f, phi: f32) -> f32 {
  let q = m * vec4f(world + normal * normalBias, 1.0); let uv = vec2f(q.x, 1.0 - q.y); let z = q.z + bias; var lit = 0.0;
  if (scene.csm.w > 0.5) { return mix(1.0, select(1.0, softTaps(map, uv, z), all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)) && z <= 1.0), scene.sunDir.w); }
  for (var i = 0; i < 5; i++) { let r = sqrt((f32(i) + 0.5) / 5.0); let a = f32(i) * 2.399963229728653 + phi; lit += textureSampleCompareLevel(map, shadowSamp, uv + vec2f(cos(a), sin(a)) * r * radius, z); }
  let inside = all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)) && z <= 1.0;
  return mix(1.0, select(1.0, lit / 5.0, inside), scene.sunDir.w);
}
// depth = metres in front of the camera. Two cascades: playkit/render/csmShadows.ts (_setupFade), line for line.
fn sunVisibility(world: vec3f, normal: vec3f, frag: vec2f, depth: f32) -> f32 {
  let phi = fract(52.9829189 * fract(dot(frag, vec2f(0.06711056, 0.00583715)))) * 6.28318530718;
  let near = mapVisibility(shadowMap, scene.shadowMatrix, scene.sunColor.w, scene.sky.w, scene.ground.w, world, normal, phi);
  if (scene.csm.x < 0.5) { return near; }
  let far = mapVisibility(shadowMap2, scene.shadowMatrix2, scene.csm2.x, scene.csm2.y, scene.csm2.z, world, normal, phi);
  let ld = (depth - scene.csm.y) / (scene.csm.z - scene.csm.y); var ret = 1.0;
  { let x = scene.breaks.x; let y = scene.breaks.y; let c = (x + y) * 0.5; let edge = select(y, x, ld < c); let margin = max(0.22 * edge * edge, 1e-4); let hi = y + margin * 0.5;
    if (ld >= 0.0 && ld <= hi) { ret -= (1.0 - near) * select(1.0, clamp(min(ld, hi - ld) / margin, 0.0, 1.0), ld > c); } }
  { let x = scene.breaks.z; let y = scene.breaks.w; let c = (x + y) * 0.5; let edge = select(y, x, ld < c); let margin = max(0.22 * edge * edge, 1e-4); let lo = x - margin * 0.5;
    if (ld >= lo && ld <= y) { ret -= (1.0 - far) * clamp(min(ld - lo, y - ld) / margin, 0.0, 1.0); } }
  return clamp(ret, 0.0, 1.0);
}
// three r184 PMREMUtils.js (getFace, getUV, roughnessToMip, bilinearCubeUV, textureCubeUV), line for line
fn cubeFace(d: vec3f) -> f32 {
  let a = abs(d);
  if (a.x > a.z) { if (a.x > a.y) { return select(3.0, 0.0, d.x > 0.0); } return select(4.0, 1.0, d.y > 0.0); }
  if (a.z > a.y) { return select(5.0, 2.0, d.z > 0.0); } return select(4.0, 1.0, d.y > 0.0);
}
fn cubeFaceUV(d: vec3f, face: f32) -> vec2f {
  var uv: vec2f;
  if (face == 0.0) { uv = vec2f(d.z, d.y) / abs(d.x); } else if (face == 1.0) { uv = vec2f(-d.x, -d.z) / abs(d.y); } else if (face == 2.0) { uv = vec2f(-d.x, d.y) / abs(d.z); }
  else if (face == 3.0) { uv = vec2f(-d.z, d.y) / abs(d.x); } else if (face == 4.0) { uv = vec2f(-d.x, d.z) / abs(d.y); } else { uv = vec2f(d.x, d.y) / abs(d.z); }
  return 0.5 * (uv + 1.0);
}
fn roughMip(r: f32) -> f32 {
  if (r >= 0.8) { return (1.0 - r) * (-1.0 + 2.0) / (1.0 - 0.8) - 2.0; }
  if (r >= 0.4) { return (0.8 - r) * (2.0 + 1.0) / (0.8 - 0.4) - 1.0; }
  if (r >= 0.305) { return (0.4 - r) * (3.0 - 2.0) / (0.4 - 0.305) + 2.0; }
  if (r >= 0.21) { return (0.305 - r) * (4.0 - 3.0) / (0.305 - 0.21) + 3.0; }
  return -2.0 * log2(1.16 * r);
}
fn cubeTap(d: vec3f, mipIn: f32) -> vec3f {
  var face = cubeFace(d); let filterInt = max(4.0 - mipIn, 0.0); let mip = max(mipIn, 4.0); let faceSize = exp2(mip);
  var uv = cubeFaceUV(d, face) * (faceSize - 2.0) + 1.0;
  if (face > 2.0) { uv.y += faceSize; face -= 3.0; }
  uv.x += face * faceSize + filterInt * 48.0; uv.y += 4.0 * (exp2(scene.env.w) - faceSize);
  return textureSampleLevel(envMap, envSamp, uv * scene.env.yz, 0.0).rgb;
}
/** the environment in direction d (world space) blurred for this roughness */
fn environment(dWorld: vec3f, roughness: f32) -> vec3f {
  let d = scene.envTurn * vec3f(dWorld.x, -dWorld.y, dWorld.z);            // PMREMNode flips y, then turns
  let mip = clamp(roughMip(roughness), -2.0, scene.env.w); let f = fract(mip); let i = floor(mip);
  let c0 = cubeTap(d, i); if (f == 0.0) { return c0; }
  return mix(c0, cubeTap(d, i + 1.0), f);
}
/** split-sum environment term (Karis' fit of the table three samples) */
fn dfgFit(rough: f32, nv: f32) -> vec2f { let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04); let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; return vec2f(-1.04, 1.04) * a + r.zw; }
// the table itself (three r184's DFGLUT.js, MIT: 16 roughnesses across, 16 view angles down, two half floats each), for the general material: the fit
// is up to four times too dark on a rough surface seen edge on, which shows as a missing bright rim beside pieces three draws
const DFG_TABLE = array<u32, 256>(
0x3ad130b5u,0x3a4d314cu,0x391c33d2u,0x382835efu,0x36a637f3u,0x353938d1u,0x34103979u,0x325239f8u,0x30f03a53u,0x2fc93a94u,0x2e353abfu,0x2d053adau,0x2c1f3ae8u,0x2ae03aedu,0x29d13aeau,0x28ff3ae1u,
0x38e43638u,0x38ce364au,0x385e3699u,0x372c374eu,0x35a43839u,0x346238dcu,0x32c4396eu,0x313439deu,0x30033a2bu,0x2e3a3a59u,0x2ce13a6du,0x2bba3a6eu,0x2a333a5fu,0x290a3a49u,0x28263a2du,0x26e83a0au,
0x36d73894u,0x36c93897u,0x367538a3u,0x35ac38bcu,0x349c38eeu,0x3332393eu,0x31863997u,0x303839e2u,0x2e753a13u,0x2cf53a29u,0x2bac3a2du,0x29ff3a21u,0x28bc3a04u,0x279039dcu,0x261a39adu,0x24fa3978u,
0x34a839acu,0x34a339acu,0x348039aeu,0x342339aeu,0x330e39b1u,0x31a939c2u,0x306339e0u,0x2eb539fcu,0x2d1d3a0cu,0x2bcf3a14u,0x29ff3a07u,0x28a339e9u,0x273c39beu,0x25b33989u,0x2488394au,0x23453907u,
0x32233a77u,0x321f3a76u,0x32043a73u,0x31b33a6au,0x31143a58u,0x303b3a45u,0x2eb63a34u,0x2d313a26u,0x2bef3a1eu,0x2a0d3a0bu,0x28a139ecu,0x271b39c0u,0x25803987u,0x24493944u,0x22bd38fau,0x215538acu,
0x2fca3b07u,0x2fca3b06u,0x2fb83b00u,0x2f7c3af4u,0x2eea3adbu,0x2e003ab4u,0x2cec3a85u,0x2bc53a5eu,0x2a003a36u,0x28993a0du,0x270739dcu,0x256239a0u,0x2424395au,0x2268390bu,0x20fd38b7u,0x1fd1385fu,
0x2cb93b69u,0x2cbb3b68u,0x2cbb3b62u,0x2cae3b56u,0x2c783b3bu,0x2c0a3b0du,0x2ae33acfu,0x29983a92u,0x28673a54u,0x26d03a17u,0x253c39d3u,0x24023989u,0x22263935u,0x20bd38dcu,0x1f54387du,0x1db3381du,
0x296b3ba9u,0x296f3ba8u,0x297b3ba3u,0x29873b98u,0x29763b7fu,0x29273b4eu,0x28953b0eu,0x27b73ac2u,0x263b3a73u,0x24e73a23u,0x239b39d0u,0x21d93976u,0x207e3917u,0x1ee738b2u,0x1d53384bu,0x1c1e37c7u,
0x25cb3bd2u,0x25d33bd1u,0x25f03bcdu,0x261f3bc2u,0x26453badu,0x262d3b7du,0x25c43b3eu,0x250f3aecu,0x243a3a93u,0x22ce3a32u,0x215b39d0u,0x202a3969u,0x1e6e38feu,0x1cf1388fu,0x1b9b381fu,0x19dd3762u,
0x21ab3be9u,0x21b73be9u,0x21e53be5u,0x22413bddu,0x22a73bc9u,0x22ec3ba0u,0x22cd3b62u,0x22473b0fu,0x21753aaeu,0x20883a44u,0x1f4939d4u,0x1dbe3960u,0x1c7738e9u,0x1ae83870u,0x195337f1u,0x181b3708u,
0x1cea3bf6u,0x1cfb3bf6u,0x1d383bf3u,0x1dbd3becu,0x1e7c3bdau,0x1f253bb7u,0x1f793b7du,0x1f4c3b2cu,0x1ea63ac6u,0x1dbb3a55u,0x1cbd39dau,0x1b9d395au,0x1a0038d8u,0x18ac3855u,0x173c37abu,0x159836b7u,
0x17363bfcu,0x17593bfcu,0x17e73bf9u,0x18963bf4u,0x19973be4u,0x1aa83bc6u,0x1b843b91u,0x1bd23b43u,0x1b8a3adeu,0x1acd3a65u,0x19d339e2u,0x18cd3957u,0x17b338cau,0x1613383eu,0x14bf376du,0x135e366fu,
0x101b3bffu,0x10393bffu,0x10c83bfcu,0x12263bf9u,0x14283beau,0x15843bcfu,0x16c53b9fu,0x179a3b54u,0x17ce3af0u,0x17713a76u,0x16a439eau,0x15a73956u,0x14a738bfu,0x13793829u,0x11ea3735u,0x10a1362du,
0x061b3c00u,0x066a3c00u,0x081c3bfeu,0x0a4c3bfau,0x0d163bedu,0x0fb33bd5u,0x114d3ba9u,0x127c3b63u,0x132f3b01u,0x13443a85u,0x12d239f4u,0x120d3957u,0x112238b5u,0x103c3817u,0x0ed33703u,0x0d6d35f0u,
0x007a3c00u,0x00893c00u,0x011d3bfeu,0x027c3bfbu,0x04fa3bf0u,0x08813bdau,0x0acd3bb1u,0x0c973b6fu,0x0d7b3b10u,0x0df13a93u,0x0def39feu,0x0d8a3959u,0x0ce938afu,0x0c313808u,0x0af036d5u,0x09a335b9u,
0x00003c00u,0x00013c00u,0x00153bffu,0x00593bfbu,0x00fd3bf2u,0x01df3bddu,0x031c3bb7u,0x047c3b79u,0x05d43b1du,0x06d53aa0u,0x075a3a08u,0x075e395du,0x06f738aau,0x064837f4u,0x057636acu,0x049f3586u,
);
fn dfgAt(x: i32, y: i32) -> vec2f { return unpack2x16float(DFG_TABLE[clamp(y, 0, 15) * 16 + clamp(x, 0, 15)]); }
fn dfg(rough: f32, nv: f32) -> vec2f {
  if (CLASS < 9u) { return dfgFit(rough, nv); }
  let q = vec2f(rough, nv) * 16.0 - 0.5; let i = vec2i(floor(q)); let f = fract(q);
  return mix(mix(dfgAt(i.x, i.y), dfgAt(i.x + 1, i.y), f.x), mix(dfgAt(i.x, i.y + 1), dfgAt(i.x + 1, i.y + 1), f.x), f.y);
}

struct Lit { color: vec4f, normal: vec3f, metalRough: vec2f };
// The street underfoot along a line: sidewalk slabs, curb and gutter, tactile panels, grass strips. A port of Apex's lineMaterial('city')
// (games/apex/src/tsl/groundSurf.ts), line for line. The vertex carries metres along and across the line in uv, what it is made of in aux
// (0 slab, 1 curb and gutter, 2 tactile panel, 3 grass) and the line's direction in colour.rg. Layers: tex.z slab colour, tex.w slab normal (texGround*),
// more.y curb colour, more.z curb normal, mesh.y grass (texSmall*).
fn gHash(p: vec2f) -> f32 { let q = fract(p * vec2f(123.34, 456.21)); let r = q + dot(q, q + 45.32); return fract(r.x * r.y); }
fn gNoise(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f); return mix(mix(gHash(i), gHash(i + vec2f(1.0, 0.0)), u.x), mix(gHash(i + vec2f(0.0, 1.0)), gHash(i + vec2f(1.0, 1.0)), u.x), u.y); }
fn groundSurface(in: V2F, c: Common, m: Material) -> Surface {
  let wp = c.p; let g0 = c.n; let camD = c.dist; let up = abs(g0.y) > 0.6;
  let ng = select(g0 * sign(dot(g0, view.camera.xyz - wp)), g0 * sign(g0.y), up);
  let p = in.uv; let id = floor(in.aux + 0.5); let dir = normalize(in.color.rg * 2.0 - 1.0 + vec2f(1e-5, 0.0));
  let k1 = 1.0 - smoothstep(0.2, 0.4, abs(id - 1.0)); let k2 = 1.0 - smoothstep(0.2, 0.4, abs(id - 2.0)); let k3 = 1.0 - smoothstep(0.2, 0.4, abs(id - 3.0));
  // sidewalk: the 1.7 m joint grid stays put, each slab is one of the picture's four
  let slab = floor(p / 1.7); let h = gHash(slab + 3.7); let h2 = gHash(slab + 11.3); let uv0 = p / 3.4; let uvW = uv0 + vec2f(floor(h * 2.0), floor(h2 * 2.0)) * 0.5;
  let gx = dpdx(uv0); let gy = dpdy(uv0);
  let wa = textureSampleGrad(texGround, samp, uvW, i32(m.tex.z), gx, gy).rgb; let wn = textureSampleGrad(texGroundN, samp, uvW, i32(m.tex.w), gx, gy);
  let year = 0.90 + gHash(slab + 27.1) * 0.13 - smoothstep(0.93, 0.95, h) * 0.10; let soil = 1.0 - smoothstep(0.45, 0.95, gNoise(p / 5.3) * 0.6 + gNoise(p / 1.9) * 0.4) * 0.17;
  let wCol = wa * year * soil * mix(vec3f(1.0, 0.985, 0.955), vec3f(0.985, 1.0, 1.01), h2);
  // cast concrete: the curb's stone grain, greyed and warmed
  let uvK = p / 1.2; let ka = textureSample(texSmall, samp, uvK, i32(m.more.y)).rgb; let kn = textureSample(texSmallN, samp, uvK, i32(m.more.z));
  let kCol = ka * (0.88 + gHash(floor(uvK) + 5.1) * 0.16); let cCol = vec3f(dot(kCol, vec3f(0.3, 0.6, 0.1))) * vec3f(1.02, 0.995, 0.94);
  let gs = textureSample(texSmall, samp, wp.xz / 5.6, i32(m.mesh.y)).rgb; let grass = mix(vec3f(dot(gs, vec3f(0.3, 0.6, 0.1))), gs, 0.78) * vec3f(0.78, 0.76, 0.66) * (0.84 + gNoise(wp.xz / 1.9) * 0.32);
  let gutterJoint = 1.0 - smoothstep(0.006, 0.016, abs(fract(p.x / 3.05) - 0.5) * 3.05);
  // truncated domes on a 60 mm grid, brick red
  let cd = fract(p / 0.06) - 0.5; let r = length(cd); let dome = 1.0 - smoothstep(0.16, 0.30, r); let slope = smoothstep(0.14, 0.2, r) * (1.0 - smoothstep(0.26, 0.32, r)); let near = 1.0 - smoothstep(8.0, 26.0, camD);
  var col = mix(wCol, cCol * 0.98 * (1.0 - gutterJoint * 0.45), k1);
  col = mix(col, vec3f(0.30, 0.072, 0.048) * (0.82 + dome * near * 0.3) * (0.8 + gNoise(p / 0.3) * 0.35), k2); col = mix(col, grass / 0.80, k3);
  var rough = mix(mix(wn.z, kn.z, k1), 0.78, max(k2, k3));
  let n = mix(mix(wn.xy * 2.0 - 1.0, kn.xy * 2.0 - 1.0, k1), cd / max(r, 0.05) * slope * near * 0.8, k2) * (1.0 - k3);
  let t = n * (1.0 - smoothstep(60.0, 220.0, camD)) * 1.15;
  let nw = normalize(select(ng + vec3f(dir.x * t.x, t.y, dir.y * t.x), ng + vec3f(dir.x * t.x - dir.y * t.y, 0.0, dir.y * t.x + dir.x * t.y), up));
  // rain: darker, then a film that gathers in the smooth and low places first
  let wet = scene.look.y;
  let film = smoothstep(0.35, 0.95, wet) * smoothstep(0.35, 0.75, gNoise(wp.xz / 2.3) * 0.6 + gNoise(wp.xz / 0.7) * 0.4) * select(0.3, 1.0, up) * (1.0 - k3);
  col = col * (1.0 - wet * 0.34); rough = mix(rough * (1.0 - wet * 0.15), 0.2, film);
  var s: Surface; s.color = col * 0.80; s.emissive = vec3f(0.0); s.normal = nw; s.roughness = rough; s.metalness = 0.0; s.ao = 1.0; return s;
}

// one colour, roughness and metalness: three's MeshStandardMaterial without maps (street furniture). A line (CLASS 8) is its colour, unlit.
fn plainSurface(in: V2F, c: Common, m: Material) -> Surface {
  var s: Surface; s.color = m.tint.rgb * mix(vec3f(1.0), in.color, m.bits.x); s.normal = c.n; s.roughness = m.phys.x; s.metalness = m.phys.y; s.ao = 1.0; s.emissive = m.emissive.rgb;
  return s;
}
// the general material: three's MeshStandardMaterial with map, normalMap and one picture for ao (r), roughness (g) and metalness (b), on the mesh's
// own UVs. Layers under 0 = no picture. bits.x vertex colours, mesh.z how much of the picture's occlusion counts.
fn mappedSurface(in: V2F, c: Common, m: Material) -> Surface {
  var s: Surface; let uv = in.uv * m.uvT.xy + m.uvT.zw; let gx = dpdx(uv); let gy = dpdy(uv); let dp1 = dpdx(c.p); let dp2 = -dpdy(c.p);   // -: up the screen, as three's dFdy
  var col = m.tint.rgb * mix(vec3f(1.0), in.color, m.bits.x); s.normal = c.n; s.roughness = m.phys.x; s.metalness = m.phys.y; s.ao = 1.0; s.emissive = m.emissive.rgb;
  if (m.tex.z >= 0.0) { col *= textureSampleGrad(texBase, samp, uv, u32(m.tex.z), gx, gy).rgb; }
  if (m.tex.w >= 0.0) {
    let tn = textureSampleGrad(texNormal, samp, uv, u32(m.tex.w), gx, gy).rgb * 2.0 - 1.0;
    let q1 = cross(dp2, c.n); let q0 = cross(c.n, dp1); let T = q1 * gx.x - q0 * gy.x; let B = q1 * gx.y - q0 * gy.y;
    let k = inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); s.normal = normalize((T * tn.x + B * tn.y) * (m.tint.w * k) + c.n * tn.z);
  }
  if (m.mesh.x >= 0.0) { let orm = textureSampleGrad(texRough, samp, uv, u32(m.mesh.x), gx, gy).rgb; s.ao = mix(1.0, orm.r, m.mesh.z); s.roughness *= orm.g; s.metalness *= orm.b; }
  s.color = col; return s;
}
fn shade(inn: V2F, front: bool) -> Lit {
  var in = inn; if (CLASS == 10u && !front) { in.normal = -in.normal; }   // seen from behind: the surface faces the eye there too
  let m = materials[in.material]; let c = common_(in, m); var s: Surface;
  if (CLASS == 0u) { s = opaqueSurface(c, m); } else if (CLASS == 1u) { s = glassSurface(c, m); } else if (CLASS == 2u) { s = stainedSurface(c); }
  else if (CLASS == 3u) { s = facadeSurface(in, c, m); } else if (CLASS == 4u) { s = cityGlassSurface(in, c, m); } else if (CLASS == 5u) { s = groundSurface(in, c, m); } else if (CLASS >= 9u) { s = mappedSurface(in, c, m); } else { s = plainSurface(in, c, m); }
  if (CLASS < 3u) { s.ao = 1.0; }
  let vn = vec3f(dot(view.viewX.xyz, c.n), dot(view.viewY.xyz, c.n), dot(view.viewZ.xyz, c.n)); let dn = max(abs(dpdx(vn)), abs(dpdy(vn)));
  return lightSurface(c, s, max(dn.x, max(dn.y, dn.z)), in.clip.xy);
}
/** every light on a surface; spread: roughness added for the curve of the geometry inside this pixel */
fn lightSurface(c: Common, s: Surface, spread: f32, frag: vec2f) -> Lit {
  let rough = min(max(s.roughness, 0.0525) + spread, 1.0);
  let N = s.normal; let V = normalize(view.camera.xyz - c.p); let L = scene.sunDir.xyz; let H = normalize(L + V);
  let nl = sat(dot(N, L)); let nv = sat(dot(N, V)); let nh = sat(dot(N, H)); let vh = sat(dot(V, H));
  let diffuse = s.color * (1.0 - s.metalness); let f0 = mix(vec3f(0.04), s.color, s.metalness);
  let a = rough * rough; let a2 = a * a; let fr = exp2((vh * -5.55473 - 6.98316) * vh); let F = f0 * (1.0 - fr) + fr;
  let vis = 0.5 / max(nl * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * nl * nl), 1e-6); let dd = nh * nh * (a2 - 1.0) + 1.0;
  let dv = dfg(rough, nv); let dl = dfg(rough, nl); let ev = 1.0 - dv.x - dv.y; let el = 1.0 - dl.x - dl.y; let favg = f0 + (1.0 - f0) * 0.047619;
  let multi = (f0 * dv.x + dv.y) * (f0 * dl.x + dl.y) * favg / (1.0 - ev * el * favg * favg + 1e-6) * ev * el;
  let sun = scene.sunColor.rgb * nl * sunVisibility(c.p, N, frag, dot(view.camera.xyz - c.p, view.viewZ.xyz));
  let hemi = mix(scene.ground.rgb, scene.sky.rgb, dot(N, vec3f(0.0, 1.0, 0.0)) * 0.5 + 0.5);
  // light from the environment map, as three's EnvironmentNode + PhysicalLightingModel.indirectSpecular: single scattering from the blurred reflection,
  // the rest of the energy and the diffuse part from the irradiance (roughness 1)
  // occlusion from the surface's own picture dims the light that comes from all round it (three's ambientOcclusion: the reflection less so when rough)
  let aoSpec = sat(s.ao - (1.0 - pow(nv + s.ao, exp2(-16.0 * rough - 1.0))));
  var ibl = vec3f(0.0);
  if (scene.env.x > 0.0) {
    let rr = rough * rough; let Rm = normalize(mix(reflect(-V, N), N, rr * rr));
    let radiance = environment(Rm, rough) * scene.env.x; let irr = environment(N, 1.0) * scene.env.x;   // irr = iblIrradiance / PI
    let ess = dv.x + dv.y; let ems = 1.0 - ess;
    let fd = vec3f(0.04); let ssD = fd * dv.x + dv.y; let avD = fd + (1.0 - fd) * 0.047619; let msD = ssD * avD / (1.0 - ems * avD) * ems;
    let fm = s.color; let ssM = fm * dv.x + dv.y; let avM = fm + (1.0 - fm) * 0.047619; let msM = ssM * avM / (1.0 - ems * avM) * ems;
    ibl = (radiance * mix(ssD, ssM, s.metalness) + mix(msD, msM, s.metalness) * irr) * aoSpec + diffuse * (1.0 - (ssD + msD)) * irr * s.ao;
  }
  var lit = (sun + hemi * s.ao) * diffuse / PI + sun * (F * vis * (a2 / (PI * dd * dd)) + multi) + ibl + s.emissive;
  if (night.on > 0.0 && CLASS != 8u) {
    lit += nightBounce(c.p, N) * diffuse * s.ao / PI;
    var lampsHere = (1u << u32(night.count)) - 1u; if (CLASS != 7u && textureDimensions(lampLists).x > 1u) {   // paint (7) may lie on a road this renderer does not draw, so lists made from depth do not know it
      lampsHere &= textureLoad(lampLists, vec2u(frag) / 16u, 0).r; }
    while (lampsHere != 0u) {
      let i = firstTrailingBit(lampsHere); lampsHere &= lampsHere - 1u;
      let l = nightAt(i, c.p, N); if (l.light.x + l.light.y + l.light.z <= 0.0) { continue; }
      let h = normalize(l.dir + V); let n1 = sat(dot(N, l.dir)); let nh1 = sat(dot(N, h)); let fr1 = exp2((sat(dot(V, h)) * -5.55473 - 6.98316) * sat(dot(V, h)));
      let v1 = 0.5 / max(n1 * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * n1 * n1), 1e-6); let d1 = nh1 * nh1 * (a2 - 1.0) + 1.0;
      lit += l.light * n1 * (diffuse / PI + min((f0 * (1.0 - fr1) + fr1) * v1 * a2 / (PI * d1 * d1), vec3f(3.5)));
    }
  }
  for (var i = 0u; i < u32(scene.fog2.y) && CLASS != 8u; i++) {
    // three's PointLight: getDistanceAttenuation, then the same surface response as the sun
    let q = scene.points[i]; let to = q.at.xyz - c.p; let d = length(to); if (q.at.w > 0.0 && d >= q.at.w) { continue; }
    let ld = to / max(d, 1e-4); let h1 = normalize(ld + V); let n1 = sat(dot(N, ld)); if (n1 <= 0.0) { continue; }
    let fall = 1.0 / max(pow(d, q.light.w), 0.01); let r4 = pow(d / max(q.at.w, 1e-4), 4.0); let win = select(1.0, sat(1.0 - r4) * sat(1.0 - r4), q.at.w > 0.0);
    let nh1 = sat(dot(N, h1)); let vh1 = sat(dot(V, h1)); let fr1 = exp2((vh1 * -5.55473 - 6.98316) * vh1); let d1 = nh1 * nh1 * (a2 - 1.0) + 1.0;
    let v1 = 0.5 / max(n1 * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * n1 * n1), 1e-6);
    let dl1 = dfg(rough, n1); let el1 = 1.0 - dl1.x - dl1.y; let multi1 = (f0 * dv.x + dv.y) * (f0 * dl1.x + dl1.y) * favg / (1.0 - ev * el1 * favg * favg + 1e-6) * ev * el1;
    lit += q.light.rgb * (fall * win * n1) * (diffuse / PI + (f0 * (1.0 - fr1) + fr1) * v1 * a2 / (PI * d1 * d1) + multi1);
  }
  if (CLASS == 8u) { lit = s.color; }
  if (scene.fog2.x > 0.0) { lit = mix(lit, scene.fog.rgb, smoothstep(scene.fog.w, scene.fog2.x, dot(view.camera.xyz - c.p, view.viewZ.xyz))); }
  lit = airColor(lit, c.p, view.camera.xyz);
  return Lit(vec4f(lit, 1.0), N, vec2f(s.metalness, rough));
}
`,Nt={color:"l.color",normal:"vec4f(vec3f(dot(view.viewX.xyz, l.normal), dot(view.viewY.xyz, l.normal), dot(view.viewZ.xyz, l.normal)) * 0.5 + 0.5, 1.0)",metalRough:"vec4f(l.metalRough, 0.0, 1.0)",velocity:"vec4f(now.xy / now.w - prev.xy / prev.w, 0.0, 1.0)",none:"vec4f(0.0)"},je="fn airColor(lit: vec3f, p: vec3f, eye: vec3f) -> vec3f { return lit; }";function Ve(m=["color"],t=je){const e=m.includes("velocity");return`${Ut}
${t}
struct Out { ${m.map((r,i)=>`@location(${i}) o${i}: vec4f`).join(", ")} };
@fragment fn fs(in: V2F, @builtin(front_facing) front: bool) -> Out {
  let l = shade(in, front);${e?`
  let now = view.motionNow * vec4f(in.world, 1.0); let prev = view.motionPrev * vec4f(in.world, 1.0);`:""}
  return Out(${m.map(r=>Nt[r]).join(", ")});
}`}Ve();const _t=["base","normal","rough","height","wallA","wallN","ground","groundN","small","smallN"],Ge=new Set(["base","wallA","ground","small"]),Dt={vertices:3e6,triangles:4e6,clusters:48e3},He=12,Le=400,ve=44,Re=276,ie={rgba8unorm:[1,4],"rgba8unorm-srgb":[1,4],"bc1-rgba-unorm":[4,8],"bc1-rgba-unorm-srgb":[4,8],"bc3-rgba-unorm":[4,16],"bc3-rgba-unorm-srgb":[4,16],"bc4-r-unorm":[4,8],"bc5-rg-unorm":[4,16],"bc7-rgba-unorm":[4,16],"bc7-rgba-unorm-srgb":[4,16],"etc2-rgb8unorm":[4,8],"etc2-rgb8unorm-srgb":[4,8],"etc2-rgba8unorm":[4,16],"etc2-rgba8unorm-srgb":[4,16],"astc-4x4-unorm":[4,16],"astc-4x4-unorm-srgb":[4,16]};class Ft{constructor(t,e,r,i){this.device=t,this.opts=i,this.arenas=[],this.pipelines=new Map,this.materials=[],this.materialIndex=new Map,this.materialsDirty=!1,this.setLayers=new Map,this.arrays=new Map,this.texEpoch=0,this.sceneGroup=null,this.sceneResources=[],this.viewData=new ArrayBuffer(Le),this.sceneData=new Float32Array(Re),this.staticPage=null,this.dead=[],this.mipPipes=new Map,this.pages={held:0,added:0,removed:0,moved:0,arenasFreed:0},this.live=new Set,this.arenaSize=i.arena??Dt,this.materialCap=i.materials??Math.max(e?.materials.length??0,e?1:256);const s=i.objects??Math.max(e?.objects.length??0,e?1:8192);this.objectRanges=new fe(s);const n=(d,g,b)=>t.createBuffer({label:`pjworld-${d}`,size:Math.max(256,g+3&-4),usage:b|GPUBufferUsage.COPY_DST});this.sceneBuffer=n("scene",Re*4,GPUBufferUsage.UNIFORM),this.objectBuffer=n("objects",s*ye,GPUBufferUsage.STORAGE),this.materialBuffer=n("materials",this.materialCap*ve*4,GPUBufferUsage.STORAGE),this.noShadow=t.createTexture({label:"pjworld-no-shadow",size:[1,1],format:"depth32float",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT}),this.noNight=t.createBuffer({label:"pjworld-no-night",size:Mt*4,usage:GPUBufferUsage.STORAGE}),this.noEnv=t.createTexture({label:"pjworld-no-env",size:[1,1],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING}),this.noArray=t.createTexture({label:"pjworld-no-pictures",size:[1,1,1],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST}),t.queue.writeTexture({texture:this.noArray},new Uint8Array([128,128,255,255]),{},[1,1,1]),this.envSampler=t.createSampler({magFilter:"linear",minFilter:"linear"}),this.sampler=t.createSampler({addressModeU:"repeat",addressModeV:"repeat",magFilter:"linear",minFilter:"linear",mipmapFilter:"linear",maxAnisotropy:i.anisotropy}),this.noLamps=t.createTexture({label:"pjworld-no-lamps",size:[1,1],format:"r32uint",usage:GPUTextureUsage.TEXTURE_BINDING}),this.compare=t.createSampler({compare:i.reversedDepth?"greater-equal":"less-equal",magFilter:"linear",minFilter:"linear"});const o=GPUShaderStage.VERTEX,a=GPUShaderStage.FRAGMENT,l=GPUShaderStage.COMPUTE,u=(d,g,b)=>({binding:d,visibility:g,buffer:{type:b}});this.cullLayout=t.createBindGroupLayout({entries:[u(0,l,"uniform"),u(1,l,"read-only-storage"),u(2,l,"read-only-storage"),u(3,l,"storage"),u(4,l,"storage"),u(5,l,"storage"),u(6,l,"storage")]}),this.viewLayout=t.createBindGroupLayout({entries:[u(0,o|a,"uniform"),u(1,o,"read-only-storage"),u(2,o,"read-only-storage"),u(3,o,"read-only-storage"),u(4,o,"read-only-storage")]});const v=d=>({binding:d,visibility:a,texture:{viewDimension:"2d-array"}});this.sceneLayout=t.createBindGroupLayout({entries:[u(0,a,"uniform"),u(1,a,"read-only-storage"),{binding:2,visibility:a,sampler:{}},v(3),v(4),v(5),{binding:6,visibility:a,sampler:{type:"comparison"}},{binding:7,visibility:a,texture:{sampleType:"depth"}},{binding:8,visibility:a,sampler:{}},{binding:9,visibility:a,texture:{}},v(10),v(11),v(12),{binding:13,visibility:a,texture:{sampleType:"depth"}},v(14),v(15),v(16),v(17),u(18,a,"read-only-storage"),{binding:19,visibility:a,texture:{sampleType:"uint"}}]});const S=t.createShaderModule({label:"pjworld-cull",code:Lt}),k=t.createPipelineLayout({bindGroupLayouts:[this.cullLayout]});if(this.cullPipes=["mark","scan","scatter"].map(d=>t.createComputePipeline({label:`pjworld-${d}`,layout:k,compute:{module:S,entryPoint:d}})),this.modules={surface:new Map,shadow:t.createShaderModule({label:"pjworld-shadow",code:Rt})},this.world=e??{version:0,name:"streamed",materials:[],objects:[],classRanges:Object.fromEntries(Y.map(d=>[d,[0,0]])),clusterCount:0,vertexCount:0,triangleCount:0,vertices:new ArrayBuffer(0),triangles:new Uint32Array(0),clusters:new ArrayBuffer(0)},e){const d=[...new Set(e.materials.map(x=>x.textureSet))],g=new Map,b=(x,M)=>{let y=g.get(M);if(y||g.set(M,y=`#${g.size}`),this.layerOf(x,y)<0&&!this.setPicture(x,y,{image:M}))throw new Error(`PJWorld: a ${x} picture is ${M.width}x${M.height}, expected ${i.textureSize}`);return this.layerOf(x,y)};for(const x of d){const M=r?.get(x);if(!M)throw new Error(`PJWorld: texture set ${x} was not loaded`);this.setLayers.set(x,[b("base",M.base),b("normal",M.normal),b("rough",M.rough)])}if(Y.forEach((x,M)=>{const y=Ae(e,x);y.clusters[1]&&this.newArena(M,{vertices:y.vertices[1],triangles:y.triangles[1],clusters:y.clusters[1]})}),this.staticPage=this.addPage(e),!this.staticPage)throw new Error("PJWorld: the world did not fit its own arenas")}}get reversedDepth(){return!!this.opts.reversedDepth}get gpuBytes(){let t=this.objectBuffer.size,e=0;for(const r of this.arenas)r&&(t+=r.vertices.size+r.triangles.size+r.clusters.size);for(const r of this.arrays.values()){const[i,s]=ie[r.format]??[1,4];e+=Math.round(r.names.length*(r.size/i)**2*s*(r.mips>1?4/3:1))}return{geometry:t,textures:e}}get arenaStats(){return this.arenas.flatMap(t=>t?[{cls:Y[t.cls],clusters:t.c.used,vertices:t.v.used,triangles:t.t.used,of:t.size}]:[])}layerOf(t,e){return e?this.arrays.get(t)?.names.indexOf(e)??-1:-1}setPicture(t,e,r){const i=this.opts.fit?this.fitPicture(t,r,this.opts.fit):null;if(this.opts.fit&&!i)return!1;i&&this.dead.push(i);const s=i?{texture:i}:r,n=this.device,o="image"in s?s.image:null,a="texture"in s?s.texture:null,l=o?Ge.has(t)?"rgba8unorm-srgb":"rgba8unorm":a?a.format:s.format,u=o||a?At(n):null,v=o?o.width:a?a.width:0,S=u&&v%4===0?Ie[l]:void 0,k=S??l,d=o||a?null:s.mips,g=o?o.width:a?a.width:d[0].width,b=o?Math.floor(Math.log2(g))+1:a?a.mipLevelCount:d.length;if(!ie[k]||(o?o.height:a?a.height:d[0].height)!==g||!g||a&&(a.dimension!=="2d"||a.depthOrArrayLayers!==1))return!1;let x=this.arrays.get(t);if(x&&(x.format!==k||x.size!==g||x.mips!==b))return!1;const M=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.COPY_SRC|(ie[k][0]===1?GPUTextureUsage.RENDER_ATTACHMENT:0),y=T=>n.createTexture({label:`pjworld-${t}`,size:[g,g,T],mipLevelCount:b,format:k,usage:M});x||(this.arrays.set(t,x={tex:y(4),format:k,size:g,mips:b,names:[]}),this.texEpoch++);let A=x.names.indexOf(e);if(A<0){if(A=x.names.length,A>=x.tex.depthOrArrayLayers){const T=y(x.tex.depthOrArrayLayers*2),c=n.createCommandEncoder();for(let z=0;z<b;z++){const f=Math.max(ie[k][0],g>>z);c.copyTextureToTexture({texture:x.tex,mipLevel:z},{texture:T,mipLevel:z},[f,f,x.tex.depthOrArrayLayers])}n.queue.submit([c.finish()]),this.dead.push(x.tex),x.tex=T,this.texEpoch++}x.names.push(e),this.materialsDirty=!0}if(S){let T=a;if(!T){const c=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT;T=u.scratch(g,g,b,l,c)??n.createTexture({label:"pjworld-packing",size:[g,g],mipLevelCount:b,format:l,usage:c}),n.queue.copyExternalImageToTexture({source:o,flipY:!!s.flipY},{texture:T},[g,g]),this.makeMips({tex:T,format:l,size:g,mips:b,names:[]},0)}u.pack(T,x.tex,A),a||u.recycle(T)}else if(a){const T=n.createCommandEncoder();for(let c=0;c<b;c++){const z=Math.max(ie[k][0],g>>c);T.copyTextureToTexture({texture:a,mipLevel:c},{texture:x.tex,mipLevel:c,origin:[0,0,A]},[z,z,1])}n.queue.submit([T.finish()])}else if(o)n.queue.copyExternalImageToTexture({source:o,flipY:!!s.flipY},{texture:x.tex,origin:[0,0,A]},[g,g]),this.makeMips(x,A);else{const[T,c]=ie[k];d.forEach((z,f)=>{const h=Math.ceil(z.width/T)*T,p=Math.ceil(z.height/T)*T;n.queue.writeTexture({texture:x.tex,mipLevel:f,origin:[0,0,A]},z.data,{bytesPerRow:h/T*c,rowsPerImage:p/T},[h,p,1])})}return!0}fitPicture(t,e,r){const i=this.device,s=Ge.has(t)?"rgba8unorm-srgb":"rgba8unorm",n=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.COPY_SRC|GPUTextureUsage.RENDER_ATTACHMENT,o=g=>Math.floor(Math.log2(g))+1;let a,l=!0;if("texture"in e)a=e.texture,l=!1;else if("image"in e){const g=e.image.width,b=e.image.height;if(!g||!b)return null;a=i.createTexture({label:"pjworld-fitting",size:[g,b],mipLevelCount:o(Math.max(g,b)),format:s,usage:n}),i.queue.copyExternalImageToTexture({source:e.image,flipY:!!e.flipY},{texture:a},[g,b]),this.makeMips({tex:a,format:s,size:Math.max(g,b),mips:a.mipLevelCount,names:[]},0)}else{const g=ie[e.format],b=e.mips[0];if(!g||!b||b.width%g[0]||b.height%g[0])return null;a=i.createTexture({label:"pjworld-fitting",size:[b.width,b.height],mipLevelCount:e.mips.length,format:e.format,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST}),e.mips.forEach((x,M)=>{const y=Math.ceil(x.width/g[0])*g[0],A=Math.ceil(x.height/g[0])*g[0];i.queue.writeTexture({texture:a,mipLevel:M},x.data,{bytesPerRow:y/g[0]*g[1],rowsPerImage:A/g[0]},[y,A])})}const u=i.createTexture({label:"pjworld-fitted",size:[r,r],mipLevelCount:o(r),format:s,usage:n}),v=this.blitPipe(s),S=i.createCommandEncoder(),k=Math.min(a.mipLevelCount-1,Math.max(0,Math.floor(Math.log2(Math.max(a.width,a.height)/r)))),d=S.beginRenderPass({colorAttachments:[{view:u.createView({baseMipLevel:0,mipLevelCount:1}),loadOp:"clear",storeOp:"store"}]});return d.setPipeline(v),d.setBindGroup(0,i.createBindGroup({layout:v.getBindGroupLayout(0),entries:[{binding:0,resource:this.envSampler},{binding:1,resource:a.createView({dimension:"2d",baseMipLevel:k,mipLevelCount:1})}]})),d.draw(3),d.end(),i.queue.submit([S.finish()]),l&&this.dead.push(a),this.makeMips({tex:u,format:s,size:r,mips:u.mipLevelCount,names:[]},0),u}blitPipe(t){let e=this.mipPipes.get(t);if(e)return e;const r=this.device.createShaderModule({code:`@group(0) @binding(0) var s: sampler; @group(0) @binding(1) var t: texture_2d<f32>;
        struct O { @builtin(position) p: vec4f, @location(0) uv: vec2f };
        @vertex fn v(@builtin(vertex_index) i: u32) -> O { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: O; o.p = vec4f(q * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0); o.uv = q; return o; }
        @fragment fn f(i: O) -> @location(0) vec4f { return textureSample(t, s, i.uv); }`});return this.mipPipes.set(t,e=this.device.createRenderPipeline({layout:"auto",vertex:{module:r,entryPoint:"v"},fragment:{module:r,entryPoint:"f",targets:[{format:t}]}})),e}makeMips(t,e){const r=this.device,i=this.blitPipe(t.format),s=r.createSampler({minFilter:"linear",magFilter:"linear"}),n=r.createCommandEncoder(),o=a=>t.tex.createView({dimension:"2d",baseMipLevel:a,mipLevelCount:1,baseArrayLayer:e,arrayLayerCount:1});for(let a=1;a<t.mips;a++){const l=n.beginRenderPass({colorAttachments:[{view:o(a),loadOp:"clear",storeOp:"store"}]});l.setPipeline(i),l.setBindGroup(0,r.createBindGroup({layout:i.getBindGroupLayout(0),entries:[{binding:0,resource:s},{binding:1,resource:o(a-1)}]})),l.draw(3),l.end()}r.queue.submit([n.finish()])}addMaterial(t){let e=this.materialIndex.get(t.id);if(e===void 0){if(this.materials.length>=this.materialCap)return-1;e=this.materials.length,this.materialIndex.set(t.id,e)}return this.materials[e]=t,this.materialsDirty=!0,e}writeMaterials(){const t=new Float32Array(this.materials.length*ve),e=r=>r?1:0;this.materials.forEach((r,i)=>{const s=r.mesh,n=this.setLayers.get(r.textureSet)??[0,0,0],o=r.surface==="ground",a=(l,u)=>this.layerOf(o?l==="base"?"ground":l==="normal"?"groundN":l==="wallN"?"smallN":"small":l,u);t.set([...r.tint,r.normalScale,...r.reflectTint,s?0:n[2],...r.emissive,0,r.roughness,r.metalness,r.weather,e(r.patina),e(r.roofBallast),r.heritageLight,e(r.modernLight),0,1/r.tile[0],1/r.tile[1],s?a("base",s.base):n[0],s?a("normal",s.normal):n[1],...r.wall?[r.wall.size,...r.wall.units,r.wall.bond]:[0,0,0,0],...s?[a("rough",s.orm),a("height",s.height),s.parallax,0,...s.uvScale,...s.uvOffset,e(s.vertexColors),e(s.metalTrim),s.worldTile,e(s.lean),e(s.cityHeight),a("wallA",s.wallA),a("wallN",s.wallN),0]:[-1,-1,0,0,1,1,0,0,0,0,0,0,0,-1,-1,0]],i*ve)}),this.device.queue.writeBuffer(this.materialBuffer,0,t),this.materialsDirty=!1}newArena(t,e){const r=this.device,i=(o,a)=>r.createBuffer({label:`pjworld-${o}-${Y[t]}`,size:Math.max(256,a+3&-4),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC}),s={cls:t,size:e,v:new fe(e.vertices),t:new fe(e.triangles),c:new fe(e.clusters),vertices:i("vertices",e.vertices*se),triangles:i("triangles",e.triangles*4),clusters:i("clusters",e.clusters*te),high:0,slots:new Map};let n=this.arenas.indexOf(null);return n<0&&(n=this.arenas.length),this.arenas[n]=s,n}addPage(t){const e=this.device,r=t.materials.map(n=>this.addMaterial(n)),i=this.objectRanges.take(t.objects.length);if(r.includes(-1)||i<0)return i>=0&&this.objectRanges.give(i,t.objects.length),null;t.objects.length&&e.queue.writeBuffer(this.objectBuffer,i*ye,yt(t.objects));const s={name:t.name,triangles:t.triangleCount,clusters:t.clusterCount,runs:[],objects:[i,t.objects.length]};return Y.forEach((n,o)=>{const a=Ae(t,n),[l,u]=a.clusters,[v,S]=a.vertices,[k,d]=a.triangles;if(!u)return;let g=-1,b=-1,x=-1,M=-1;const y=z=>{const f=this.arenas[z];return!f||f.cls!==o?!1:(b=f.c.take(u),x=f.v.take(S),M=f.t.take(d),b>=0&&x>=0&&M>=0?!0:(b>=0&&f.c.give(b,u),x>=0&&f.v.give(x,S),M>=0&&f.t.give(M,d),!1))};for(let z=0;z<this.arenas.length&&g<0;z++)y(z)&&(g=z);g<0&&(g=this.newArena(o,{vertices:Math.max(this.arenaSize.vertices,S),triangles:Math.max(this.arenaSize.triangles,d),clusters:Math.max(this.arenaSize.clusters,u)}),y(g));const A=this.arenas[g],T=new Uint8Array(t.clusters.slice(l*te,(l+u)*te)),c=new Uint32Array(T.buffer);for(let z=0;z<u;z++){const f=z*16;c[f+8]+=x-v,c[f+9]+=M-k,c[f+11]=r[c[f+11]],c[f+12]+=i,c[f+14]&De&&c[f+13]!==Fe&&(c[f+13]+=i)}e.queue.writeBuffer(A.vertices,x*se,t.vertices,v*se,S*se),e.queue.writeBuffer(A.triangles,M*4,t.triangles,k,d),e.queue.writeBuffer(A.clusters,b*te,T),A.high=Math.max(A.high,b+u),s.runs.push({arena:g,clusters:[b,u],vertices:[x,S],triangles:[M,d],data:T})}),this.live.add(s),this.pages.held++,this.pages.added++,s}removePage(t){for(const e of t.runs){const r=this.arenas[e.arena];r&&(this.device.queue.writeBuffer(r.clusters,e.clusters[0]*te,new Uint8Array(e.clusters[1]*te)),r.c.give(...e.clusters),r.v.give(...e.vertices),r.t.give(...e.triangles),this.emptied(e.arena))}t.runs=[],this.objectRanges.give(...t.objects),t.objects=[0,0],this.live.delete(t)&&(this.pages.held--,this.pages.removed++)}emptied(t){const e=this.arenas[t];if(!(!e||e.c.used)&&(e.high=0,!!this.arenas.some((r,i)=>r&&i!==t&&r.cls===e.cls))){this.dead.push(e.vertices,e.triangles,e.clusters);for(const r of e.slots.values())this.dead.push(r.uniform,r.args,r.visible,r.masks,r.offsets);this.arenas[t]=null,this.pages.arenasFreed++}}compact(t=16<<20){const e=this.device;let r=0;for(let i=0;i<Y.length&&r<t;i++){const s=this.arenas.map((l,u)=>({a:l,i:u})).filter(l=>!!l.a&&l.a.cls===i);if(s.length<2)continue;const n=s.reduce((l,u)=>u.a.v.used<l.a.v.used?u:l),o=s.filter(l=>l!==n).sort((l,u)=>u.a.v.used-l.a.v.used),a=(l,u)=>o.reduce((v,S)=>v+S.a.size[u]-S.a[l].used,0)>=n.a[l].used+n.a.size[u]*.1;if(!(!a("v","vertices")||!a("t","triangles")||!a("c","clusters"))){for(const l of this.live)for(const u of l.runs){if(u.arena!==n.i||r>=t)continue;const[v,S]=u.clusters,[k,d]=u.vertices,[g,b]=u.triangles;let x=null,M=-1,y=-1,A=-1;for(const z of o){if(M=z.a.c.take(S),y=z.a.v.take(d),A=z.a.t.take(b),M>=0&&y>=0&&A>=0){x=z;break}M>=0&&z.a.c.give(M,S),y>=0&&z.a.v.give(y,d),A>=0&&z.a.t.give(A,b)}if(!x)continue;const T=e.createCommandEncoder();T.copyBufferToBuffer(n.a.vertices,k*se,x.a.vertices,y*se,d*se),T.copyBufferToBuffer(n.a.triangles,g*4,x.a.triangles,A*4,b*4),e.queue.submit([T.finish()]);const c=new Uint32Array(u.data.buffer,u.data.byteOffset,S*16);for(let z=0;z<S;z++)c[z*16+8]+=y-k,c[z*16+9]+=A-g;e.queue.writeBuffer(x.a.clusters,M*te,u.data),e.queue.writeBuffer(n.a.clusters,v*te,new Uint8Array(S*te)),n.a.c.give(v,S),n.a.v.give(k,d),n.a.t.give(g,b),x.a.high=Math.max(x.a.high,M+S),u.arena=x.i,u.clusters=[M,S],u.vertices=[y,d],u.triangles=[A,b],r+=d*se+b*4,this.pages.moved++}this.emptied(n.i)}}return r}slot(t,e){let r=t.slots.get(e);if(r)return r;const i=this.device,s=GPUBufferUsage.STORAGE,n=t.size.clusters,o=Math.ceil(n/32)*4,a=(g,b,x)=>i.createBuffer({label:`pjworld-view-${g}`,size:Math.max(b,16),usage:x}),l=a("uniform",Le,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),u=a("args",16,s|GPUBufferUsage.INDIRECT|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC),v=a("visible",n*4,s|GPUBufferUsage.COPY_SRC),S=a("masks",o,s),k=a("offsets",o,s);i.queue.writeBuffer(u,0,new Uint32Array([ze*3,0,0,0]));const d=(g,b)=>i.createBindGroup({layout:g,entries:b.map((x,M)=>({binding:M,resource:{buffer:x}}))});return r={uniform:l,args:u,visible:v,masks:S,offsets:k,cull:d(this.cullLayout,[l,t.clusters,this.objectBuffer,S,k,v,u]),draw:d(this.viewLayout,[l,t.clusters,t.vertices,t.triangles,v])},t.slots.set(e,r),r}setScene(t){const e=this.sceneData,r=t.shadow,i=t.environment&&t.environment.intensity>0?t.environment:void 0,s=t.gi,n=s?.horizon,o=t.headlight,a=t.fog,l=(T,c)=>T?[T[0],T[1],T[2],c]:[0,0,0,c];r&&e.set(r.matrix,0),e.set([...t.sunDirection,r?.intensity??0,...t.sunColor,r?.bias??0,...t.sky,r?.normalBias??0,...t.ground,r?r.radius/r.map.width:0,t.night,t.wet,t.overcast,0,...t.sunTint??[1,.95,.86],0,...i?[i.intensity,1/(3*Math.max(i.map.height/4,112)),1/i.map.height,Math.log2(i.map.height)-2]:[0,1,1,0],...l(s?.upper,s?.interiorMix??0),...l(s?.lower,n?.weight??1),...l(n?.color,n?1:0),...l(n?.direction,0),...l(o?.position,o?.power??0),...l(o?.direction,0),...l(a?.color,a?.near??0),a&&a.far>a.near?a.far:0,0,0,0],16);const u=r?.far;u?(e.set(u.matrix,76),e.set([...u.breaks,1,u.cameraNear,u.depth,r.soft?1:0,u.bias,u.normalBias,u.radius/u.map.width,0],92)):e[96]=0,e[99]=r?.soft?1:0;const v=i?.turn,S=t.points,k=Math.min(S?.length??0,He);for(let T=0;T<3;T++)for(let c=0;c<3;c++)e[104+T*4+c]=v?v[T*3+c]:T===c?1:0;e[73]=k;for(let T=0;T<k;T++){const c=S[T];e.set([c.position[0],c.position[1],c.position[2],c.distance,c.color[0],c.color[1],c.color[2],c.decay],116+T*8)}t.air&&e.set(t.air,212),this.device.queue.writeBuffer(this.sceneBuffer,0,e),this.materialsDirty&&this.writeMaterials();const d=r?.map??this.noShadow,g=u?.map??this.noShadow,b=i?.map??this.noEnv,x=t.nightLight??this.noNight,M=t.lampLists??this.noLamps;if(this.sceneGroup?.map===d&&this.sceneGroup.map2===g&&this.sceneGroup.env===b&&this.sceneGroup.night===x&&this.sceneGroup.lamps===M&&this.sceneGroup.epoch===this.texEpoch)return;const y=_t.map(T=>(this.arrays.get(T)?.tex??this.noArray).createView({dimension:"2d-array"})),A=[{buffer:this.sceneBuffer},{buffer:this.materialBuffer},this.sampler,y[0],y[1],y[2],this.compare,d.createView(),this.envSampler,b.createView(),y[3],y[4],y[5],g.createView(),y[6],y[7],y[8],y[9],{buffer:x},M.createView()];this.sceneResources=A,this.sceneGroup={map:d,map2:g,env:b,night:x,lamps:M,epoch:this.texEpoch,group:this.device.createBindGroup({layout:this.sceneLayout,entries:A.map((T,c)=>({binding:c,resource:T}))})}}viewUniform(t){for(const e of this.arenas){const r=e?.slots.get(t);if(e?.high&&r)return r.uniform}}materialNumber(t){return this.materialIndex.get(t)??-1}cull(t,e){for(const o of this.dead.splice(0))o.destroy();const r=new Float32Array(this.viewData),i=e.range?.eye??e.camera;r.set(e.viewProj,0),r.set(Et(e.viewProj),16),r.set([...e.camera,e.direction?1:0,e.pixelScale,e.maxErrorPx,e.shadow?1:0,0],40);for(let o=0;o<3;o++)for(let a=0;a<3;a++)r[48+o*4+a]=e.axes[o*3+a];r.set([i[0],i[1],i[2],e.range?.view??0],60),r.set(e.motion?.now??e.viewProj,64),r.set(e.motion?.prev??e.viewProj,80),r[96]=e.range?.shadow??0;let s=null,n=null;for(const o of this.arenas){if(!o||!o.high)continue;const a=this.slot(o,t);r[47]=o.high,this.device.queue.writeBuffer(a.uniform,0,this.viewData),n||(s=this.device.createCommandEncoder({label:"pjworld-cull"}),n=s.beginComputePass());const l=Math.ceil(o.high/2048);n.setBindGroup(0,a.cull),this.cullPipes.forEach((u,v)=>{n.setPipeline(u),n.dispatchWorkgroups(v===1?1:l)})}n&&s&&(n.end(),this.device.queue.submit([s.finish()]))}draw(t,e,r,i){let s=0;for(const n of this.arenas){if(!n||!n.high)continue;const o=n.slots.get(e);if(!o)throw new Error("PJWorld: draw() before cull() for this view");if(!s&&!i){if(!this.sceneGroup)throw new Error("PJWorld: draw() before setScene()");t.setBindGroup(1,this.sceneGroup.group)}t.setBindGroup(0,o.draw),t.setPipeline(this.pipeline(n.cls,r,i)),t.drawIndirect(o.args,0),s++}return s}drawDepth(t,e,r,i=1,s=!1,n=[]){let o=0;for(const a of this.arenas){const l=a&&Y[a.cls];if(!a||!a.high||l==="paint"||l==="line")continue;const u=a.slots.get(e);if(!u)throw new Error("PJWorld: drawDepth() before cull() for this view");const v=l==="ground"||l==="mappedBoth"?"none":"back",S=s&&l==="charted"?1:0,k=`d|${v}|${S}|${s}|${r}|${i}|${n}`;let d=this.pipelines.get(k);d||this.pipelines.set(k,d=this.device.createRenderPipeline({label:"pjworld-depth",layout:this.device.createPipelineLayout({bindGroupLayouts:[this.viewLayout]}),vertex:{module:this.modules.shadow,entryPoint:"vs"},fragment:s?{module:this.modules.shadow,entryPoint:"ids",constants:{IDS:S},targets:[{format:"r32uint"}]}:n.length?{module:this.modules.shadow,entryPoint:"fs",targets:n.map(g=>({format:g,writeMask:0}))}:void 0,primitive:{topology:"triangle-list",cullMode:v},depthStencil:{format:r,depthWriteEnabled:!0,depthCompare:this.opts.reversedDepth?"greater-equal":"less-equal"},multisample:{count:i}})),t.setPipeline(d),t.setBindGroup(0,u.draw),t.drawIndirect(u.args,0),o++}return o}pipeline(t,e,r){const i=e.colorFormats.map((g,b)=>e.layers?.[b]??(b?"none":"color")),s=i.join(),n=Y[t],o=n==="line",a=!r&&n==="paint",l=n==="mappedBoth",u=`${r?o?"sl":l?"sb":"s":t}|${e.colorFormats}|${e.depthFormat}|${e.samples}|${s}|${e.depthDone?1:0}${e.remembered&&n==="charted"?"r":""}`;let v=this.pipelines.get(u);if(v)return v;let S=this.modules.surface.get(s);!r&&!S&&this.modules.surface.set(s,S=this.device.createShaderModule({label:`pjworld-surface(${s})`,code:Ve(i,this.opts.air??je)}));const k=r?this.modules.shadow:S,d=r?{PER:o?2:3}:{CLASS:n==="charted"?0:t,PER:o?2:3};return v=this.device.createRenderPipeline({label:`pjworld-${r?"shadow":Y[t]}`,layout:this.device.createPipelineLayout({bindGroupLayouts:r?[this.viewLayout]:[this.viewLayout,this.sceneLayout]}),vertex:{module:k,entryPoint:"vs",constants:d},fragment:e.colorFormats.length?{module:k,entryPoint:"fs",constants:d,targets:e.colorFormats.map((g,b)=>({format:g,writeMask:r||i[b]==="none"?0:GPUColorWrite.ALL}))}:void 0,primitive:{topology:o?"line-list":"triangle-list",frontFace:"ccw",cullMode:n==="ground"||o||l?"none":r?"front":"back"},depthStencil:{format:e.depthFormat,depthWriteEnabled:!a&&(!e.depthDone||o),depthCompare:this.opts.reversedDepth?"greater-equal":"less-equal",...e.remembered&&n==="charted"?{stencilFront:{compare:"not-equal"},stencilBack:{compare:"not-equal"}}:{},...a?{depthBias:this.opts.reversedDepth?4:-4,depthBiasSlopeScale:this.opts.reversedDepth?4:-4}:{}},multisample:{count:e.samples}}),this.pipelines.set(u,v),v}async readVisible(t){const e=this.device,r=[];for(const i of this.staticPage?.runs??[]){const s=this.arenas[i.arena],n=s?.slots.get(t);if(!s||!n)continue;const o=e.createBuffer({size:16+n.visible.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),a=e.createCommandEncoder();a.copyBufferToBuffer(n.args,0,o,0,16),a.copyBufferToBuffer(n.visible,0,o,16,n.visible.size),e.queue.submit([a.finish()]),await o.mapAsync(GPUMapMode.READ);const l=new Uint32Array(o.getMappedRange().slice(0));o.destroy();const u=(this.world.classRanges[Y[s.cls]]?.[0]??0)-i.clusters[0];for(let v=0;v<l[1];v++)r.push(l[4+v]+u)}return r}dispose(){for(const t of this.arenas)if(t){for(const e of t.slots.values())for(const r of[e.uniform,e.args,e.visible,e.masks,e.offsets])r.destroy();t.vertices.destroy(),t.triangles.destroy(),t.clusters.destroy()}for(const t of[...this.dead.splice(0),this.sceneBuffer,this.objectBuffer,this.materialBuffer,this.noShadow,this.noEnv,this.noNight,this.noArray,this.noLamps,...[...this.arrays.values()].map(e=>e.tex)])t.destroy();this.arenas=[],this.arrays.clear()}}const qt=new WeakMap;function Wt(m){const t=m.backend;if(!t.isWebGPUBackend||!t.device)throw new Error("PJWorld needs an initialised WebGPU backend");return t.device}function $t(m,t,e){const r=m,i=r.backend;if(r.logarithmicDepthBuffer)throw new Error("PJWorld: logarithmic depth is not supported");const s=!!r.reversedDepthBuffer;if(s!==t.reversedDepth)throw new Error(`PJWorld: the game's depth is ${s?"":"not "}reversed; make the PJWorldRenderer with reversedDepth: ${s}`);const n=new Ye;n.setAttribute("position",new Ke(new Float32Array(9),3));const o=new Xe(n,new Je);o.name="pjworld",o.frustumCulled=!1,o.castShadow=!0,o.renderOrder=1e6;const a={object:o,atmosphere:{night:0,wet:0,overcast:0},maxErrorPx:1,stats:{draws:0,views:0},range:null,gi:void 0,headlight:void 0,prepareEnvironment(p){l.has(p)||p.isPMREMTexture||l.set(p,ut(m,p))}},l=new WeakMap,u=new he,v=new Float32Array(9),S={output:"color",normal:"normal",metalrough:"metalRough",velocity:"velocity"},k=new WeakMap,d=new he,g=new he,b=new ce,x=new ce,M=new ce,y=new ce,A=new Ze,T=new Float32Array(9),c=p=>{const w=u.makeRotationFromEuler(p).transpose().elements;for(let C=0;C<3;C++)for(let G=0;G<3;G++)v[C*3+G]=w[C*4+G];return v},z=p=>{const w=p.environment,C=w&&(l.get(w)??w),G=p.environmentIntensity;if(!C||!C.isPMREMTexture||!(G>0))return;const _=i.get(C).texture;return _&&_.dimension==="2d"&&_.height>=64?{map:_,intensity:G,turn:c(p.environmentRotation)}:void 0},f=(p,w,C)=>{const G=p.isOrthographicCamera===!0;g.multiplyMatrices(p.projectionMatrix,p.matrixWorldInverse);const _=p.matrixWorld.elements;for(let L=0;L<9;L++)T[L]=_[Math.floor(L/3)*4+L%3];b.setFromMatrixPosition(p.matrixWorld),x.set(-_[8],-_[9],-_[10]).normalize();let H;if(!C){d.copy(p.projectionMatrix);const L=d.elements;G?(L[12]=0,L[13]=0):(L[8]=0,L[9]=0),d.multiply(p.matrixWorldInverse);const F=r.info?.frame??0;let N=k.get(p);N?N.frame!==F?(N.prev.set(N.now),N.now.set(d.elements),N.frame=F):N.now.set(d.elements):k.set(p,N={frame:F,now:new Float32Array(d.elements),prev:new Float32Array(d.elements)}),H=N}const D=a.range,I={range:D?{eye:[D.eye.x,D.eye.y,D.eye.z],view:D.view,shadow:D.shadow}:void 0,motion:H,viewProj:g.elements,camera:[b.x,b.y,b.z],direction:G?[x.x,x.y,x.z]:void 0,shadow:C,axes:T,pixelScale:p.projectionMatrix.elements[5]*w/2,maxErrorPx:a.maxErrorPx};return t.cull(p,I),I},h={host:a,world:t,group:null,cull:(p,w)=>f(p,w,!1)};return qt.set(a,h),o.onAfterRender=(p,w,C)=>{const G=r._currentRenderContext,_=G&&i.get(G),H=_?.currentPass;if(!G||!_||!H)return;const D=w.overrideMaterial?.isShadowPassMaterial===!0;if(!D&&w.overrideMaterial)return;r.getDrawingBufferSize(A);const I=G.height||A.y,L=i.utils,F={colorFormats:L.getCurrentColorFormats(G),depthFormat:L.getCurrentDepthStencilFormat(G),samples:L.getSampleCountRenderContext(G),layers:D?void 0:(G.textures??[]).map((E,U)=>S[E?.name??""]??(U?"none":"color"))},N=D?null:h.group?.begin(h,H,G,C,w,F)??null;if(N?.hosts.has(h)?F.depthDone=!0:f(C,I,D),!D){const{sun:E,hemi:U}=e,$=(W,ge)=>[W.r*ge,W.g*ge,W.b*ge],K=E.shadow;M.setFromMatrixPosition(E.matrixWorld).sub(x.setFromMatrixPosition(E.target.matrixWorld)).normalize();const re=E.castShadow&&r.shadowMap.enabled,B=W=>re&&W?.map?.depthTexture?i.get(W.map.depthTexture).texture:void 0,q=K.shadowNode,O=q?.lights?.[0]?.shadow,Z=q?.lights?.[1]?.shadow,X=B(O),Q=B(Z),j=X&&Q&&q.camera&&q._cascades?.length>=2?q:void 0,ae=j?X:B(K),R=j?O:K,ee=s?-1:1,V=r.shadowMap.type===Qe,J=a.ambient?.visible?a.ambient:void 0,le=$(U.color,U.visible?U.intensity:0),oe=$(U.groundColor,U.visible?U.intensity:0);if(J)for(const W of[le,oe])W[0]+=J.color.r*J.intensity,W[1]+=J.color.g*J.intensity,W[2]+=J.color.b*J.intensity;const ne=[];for(const W of a.points??[])W.visible&&W.intensity>0&&ne.length<He&&ne.push({position:y.setFromMatrixPosition(W.matrixWorld).toArray(),color:$(W.color,W.intensity),distance:W.distance,decay:W.decay});t.setScene({sunDirection:[M.x,M.y,M.z],sunColor:$(E.color,E.visible?E.intensity:0),sky:le,ground:oe,points:ne,air:a.air,...a.atmosphere,environment:z(w),gi:a.gi,headlight:a.headlight,nightLight:a.nightLight,lampLists:N&&N.night===a.nightLight?N.lamps:void 0,fog:!a.air&&w.fog?.isFog?{color:w.fog.color.toArray(),near:w.fog.near,far:w.fog.far}:void 0,shadow:ae&&{map:ae,matrix:R.matrix.elements,soft:V,bias:R.bias*ee,normalBias:R.normalBias,radius:R.radius,intensity:R.intensity,far:j&&{map:Q,matrix:Z.matrix.elements,bias:Z.bias*ee,normalBias:Z.normalBias,radius:Z.radius,cameraNear:j.camera.near,depth:Math.min(j.maxFar,j.camera.far),breaks:[j._cascades[0].x,j._cascades[0].y,j._cascades[1].x,j._cascades[1].y]}}})}a.stats.draws+=t.draw(H,C,F,D),a.stats.views++,_.currentSets={attributes:{},bindingGroups:[],pipeline:null,index:null},i.pipelineUtils?._activePipelines?.delete(H)},a}const be=1<<30,It=["colorNode","normalNode","roughnessNode","metalnessNode","aoNode","emissiveNode","opacityNode","positionNode","outputNode","fragmentNode","vertexNode","mrtNode","envNode","lightsNode","backdropNode","receivedShadowPositionNode","castShadowPositionNode","castShadowNode","receivedShadowNode","depthNode","alphaTestNode","maskNode","geometryNode"],Ot=["emissiveMap","alphaMap","envMap","bumpMap","displacementMap","lightMap"],Ue=(m,t)=>[t.r,t.g,t.b,m.roughness,m.metalness,m.emissive.r,m.emissive.g,m.emissive.b,m.emissiveIntensity].join();function jt(m){const t=m,e=t.material,r=m.geometry;if(!e||Array.isArray(e))return"several materials";if(t.isSkinnedMesh||t.isBatchedMesh||r?.morphAttributes?.position?.length)return"moves by itself";if(!e.isMeshStandardMaterial&&!e.isMeshStandardNodeMaterial)return"another kind of material";if(e.isMeshPhysicalMaterial||e.isMeshPhysicalNodeMaterial)return"physical material";if(e.transparent||e.alphaTest>0||e.alphaHash||e.opacity<1)return"see-through";const i=ft(e);if(!i&&It.some(y=>e[y]))return"written in nodes";if(Ot.some(y=>e[y]))return"a picture this renderer has no place for";if(e.flatShading||e.wireframe||e.polygonOffset||!e.depthWrite||!e.depthTest||!e.colorWrite||e.side===et||e.fog===!1||e.clippingPlanes?.length||e.blending!==tt)return"special drawing state";if(!m.receiveShadow)return"takes no shadows";if(m.renderOrder)return"drawn in its own order";if(m.customDepthMaterial||m.customShadowMaterial)return"its own shadow";if(!r?.getAttribute("position")||!r.getAttribute("normal")||r.groups.length)return"geometry";if(!m.userData.drawRangeCulls&&(r.drawRange.start!==0||r.drawRange.count!==1/0||m.onBeforeRender!==rt.prototype.onBeforeRender))return"changes as it is drawn";const s=i?i.map:e.map,n=i?i.normalMap:e.normalMap,o=i?i.ormMap:e.roughnessMap??e.metalnessMap??e.aoMap;if(!i&&o&&(e.roughnessMap!==o||e.metalnessMap!==o||e.aoMap&&e.aoMap!==o))return"separate roughness and metalness pictures";if(!i&&e.normalMap&&(e.normalMapType!==st||e.normalScale.x!==e.normalScale.y||r.getAttribute("tangent")))return"normal picture of another kind";const a=[s,n,o].filter(y=>!!y),l=a[0];if(s&&s.colorSpace!==Ne)return"colour picture not in sRGB";let u=!1;for(const y of a){if(y.channel||y.rotation||!y.repeat.equals(l.repeat)||!y.offset.equals(l.offset)||y.isVideoTexture||y.isRenderTargetTexture||y.wrapS===Me||y.wrapT===Me||y.magFilter===at)return"picture laid out in its own way";(y.wrapS!==Te||y.wrapT!==Te)&&(u=!0)}if(l&&!r.getAttribute("uv"))return"geometry";const v=!!e.vertexColors&&!!r.getAttribute("color")||!!t.instanceColor,S=e.side===it,k=i?.color??e.color,d=y=>y?y.uuid:"",g=`${e.uuid}|${v?"c":""}`,b=i?i.normalScale??1:e.normalScale?.x??1,x={id:g,surface:S?"mappedBoth":"mapped",textureSet:"",tile:[1,1],wall:null,tint:[k.r,k.g,k.b],reflectTint:[1,1,1],emissive:[e.emissive.r*e.emissiveIntensity,e.emissive.g*e.emissiveIntensity,e.emissive.b*e.emissiveIntensity],roughness:e.roughness,metalness:e.metalness,normalScale:b,weather:0,patina:!1,roofBallast:!1,heritageLight:0,modernLight:!1,mesh:{base:d(s),normal:d(n),orm:d(o),height:"",wallA:"",wallN:"",uvScale:l?[l.repeat.x,l.repeat.y]:[1,1],uvOffset:l?[l.offset.x,l.offset.y]:[0,0],worldTile:0,vertexColors:v,metalTrim:!1,lean:!1,cityHeight:!1,parallax:i?i.aoIntensity??0:e.aoMap?e.aoMapIntensity:0}},M=[];return s&&M.push({kind:"base",name:s.uuid,texture:s}),n&&M.push({kind:"normal",name:n.uuid,texture:n}),o&&M.push({kind:"rough",name:o.uuid,texture:o}),{id:g,material:x,pictures:M,source:e,tint:k,clamped:u}}const me=(m,t)=>{const e=m;if(!m.isInterleavedBufferAttribute&&e.array instanceof Float32Array&&m.itemSize===t)return e.array;const r=new Float32Array(m.count*t),i=[s=>m.getX(s),s=>m.getY(s),s=>m.getZ(s)];for(let s=0;s<m.count;s++)for(let n=0;n<t;n++)r[s*t+n]=i[n](s);return r},Vt=new Map([[ot,["bc7-rgba-unorm","bc7-rgba-unorm-srgb"]],[nt,["astc-4x4-unorm","astc-4x4-unorm-srgb"]],[lt,["etc2-rgba8unorm","etc2-rgba8unorm-srgb"]],[ct,["bc3-rgba-unorm","bc3-rgba-unorm-srgb"]]]);function Zt(m){const t=m.renderer.backend,e=new Ft(Wt(m.renderer),null,null,{textureSize:m.pictureSize??1024,fit:m.pictureSize??1024,anisotropy:m.anisotropy??8,objects:8192,materials:512,arena:{vertices:4e5,triangles:4e5,clusters:12e3},reversedDepth:!!m.renderer.reversedDepthBuffer,air:m.air?.wgsl}),r=$t(m.renderer,e,{sun:m.sun,hemi:m.hemi});r.object.name="plajah-scenery",r.ambient=m.ambient,r.points=m.points,r.air=m.air?.numbers,m.scene.add(r.object);let i=null;try{i=new wt(2)}catch(f){console.warn("[plajah] no build workers: clustering on the game thread",f)}const s={taken:0,waiting:0,givenBack:0,refused:{},triangles:0,clusters:0,pictures:0,lastGivenBack:""},n=[],o=new WeakSet,a=new Map,l=new Set,u=new Set,v=new he;let S=!1,k=!0,d=0,g=0,b=0;ht.then(()=>{S=!0});const x=f=>{const h=f,p=f.colorSpace===Ne;if(h.isCompressedTexture){const G=Vt.get(f.format),_=h.mipmaps;if(G&&_?.length&&_.every(H=>H.data))return{format:G[p?1:0],mips:_}}const w=f.image;if(typeof ImageBitmap<"u"&&w instanceof ImageBitmap&&w.width)return{image:w,flipY:f.flipY};if(typeof HTMLCanvasElement<"u"&&w instanceof HTMLCanvasElement)return{image:w,flipY:f.flipY};if(typeof HTMLImageElement<"u"&&w instanceof HTMLImageElement){if(w.complete&&w.naturalWidth)return{image:w,flipY:f.flipY};if(!w.complete)return null}const C=t.get(f)?.texture;return C&&C.dimension==="2d"&&C.depthOrArrayLayers===1&&C.width>1?{texture:C}:w?!1:null},M=(f,h)=>{o.add(f),s.refused[h]=(s.refused[h]??0)+1},y=f=>{for(let h=f;h;h=h.parent){if(!h.visible)return!1;if(h===m.scene)return!0}return!1},A=f=>{const h=jt(f);if(typeof h=="string")return M(f,h),!0;const p=f.geometry,w=f,C=p.getAttribute("uv");if(h.clamped&&C){for(let B=0;B<C.count;B++)if(C.getX(B)<-.001||C.getX(B)>1.001||C.getY(B)<-.001||C.getY(B)>1.001)return M(f,"picture that ends at its edges"),!0}let G=a.get(h.id);if(!G){for(const B of h.pictures){if(l.has(B.kind+B.name))continue;const q=x(B.texture);if(q===null)return!1;if(q===!1||!e.setPicture(B.kind,B.name,q))return M(f,"picture in an unknown form"),!0;l.add(B.kind+B.name),s.pictures++}a.set(h.id,G={...h,values:Ue(h.source,h.tint)})}o.add(f);const _=`${p.uuid}|${G.material.mesh.vertexColors?"c":""}`,H=p.getAttribute("position").count,D=G.material.mesh.vertexColors,I=()=>{const B=G.source.vertexColors?p.getAttribute("color"):void 0;return{key:_,positions:me(p.getAttribute("position"),3),normals:me(p.getAttribute("normal"),3),uvs:C?me(C,2):void 0,colors:D&&B?me(B,3):void 0,indices:p.index?Uint32Array.from(p.index.array):Uint32Array.from({length:H},(q,O)=>O)}},L=f.matrixWorld,F=L.determinant()<0,N=[];if(w.isInstancedMesh)for(let B=0;B<w.count;B++){w.getMatrixAt(B,v);const q=w.instanceColor;N.push({key:_,matrix:new Float32Array(v.premultiply(L).elements),mirrored:F,color:q?[q.getX(B),q.getY(B),q.getZ(B)]:void 0})}else N.push({key:_,matrix:new Float32Array(L.elements),mirrored:F});if(!N.length)return M(f,"geometry"),!0;const E={mesh:f,material:f.material,geometry:p,matrix:new Float32Array(L.elements),mask:f.layers.mask,count:w.count??1,instances:w.instanceMatrix?.version??0,page:null,state:"building"};n.push(E),s.waiting++;const U={object:"o",level:0,material:G.material.id,castShadow:f.castShadow,colors:D,placements:N},$=`scenery-${g++}`,K=[G.material];return(i?i.buildMerged($,U,K,I):Promise.resolve().then(()=>xt($,[St(U,I)],K))).then(B=>{if(s.waiting--,E.state!=="gone"){if(E.page=e.addPage(B),!E.page){E.state="gone",console.warn("[plajah] no room for",f.name);return}E.state="held",s.taken++,s.triangles+=B.triangleCount,s.clusters+=B.clusterCount,k&&(f.layers.mask=be)}},B=>{s.waiting--,E.state="gone",console.warn("[plajah] a piece stays with three",f.name,B)}),!0},T=(f,h)=>{f.page&&(s.taken--,s.triangles-=f.page.triangles,s.clusters-=f.page.clusters,e.removePage(f.page),f.page=null),f.mesh.layers.mask===be&&(f.mesh.layers.mask=f.mask),f.state="gone",s.givenBack++,s.lastGivenBack=`${f.mesh.name||f.mesh.material?.name||"mesh"}: ${h}`},c=f=>{const h=f.mesh,p=h,w=h.matrixWorld.elements;if(h.material!==f.material)return"another material";if(h.geometry!==f.geometry)return"another shape";if(p.isInstancedMesh&&(p.count!==f.count||p.instanceMatrix.version!==f.instances))return"its copies moved";for(let C=0;C<16;C++)if(Math.abs(w[C]-f.matrix[C])>1e-5*Math.max(1,Math.abs(f.matrix[C])))return"it moved";return y(h)?null:"hidden"},z=()=>{let f=0;for(const h of u)h.traverseVisible(p=>{if(p.isMesh&&!o.has(p)&&p!==r.object&&y(p)){const w=n.length;A(p),f+=n.length-w}});return f};return{host:r,world:e,stats:s,take(f){f.updateWorldMatrix(!0,!0),u.add(f),b=0,d=0},show(f){k=f,r.object.visible=f;for(const h of n)h.state==="held"&&(h.mesh.layers.mask=f?be:h.mask)},update(){if(!S)return;if(m.scene.environment&&r.prepareEnvironment(m.scene.environment),d%(b<8?120:600)===0&&(b=z()?0:b+1),!m.points&&d%120===0){const h=[];m.scene.traverseVisible(p=>{p.isPointLight&&h.push(p)}),r.points=h}d++;let f=!1;for(const h of n)if(h.state!=="gone"){const p=c(h);p&&(T(h,p),f=!0)}if(f||d%600===0)for(let h=n.length-1;h>=0;h--)n[h].state==="gone"&&n.splice(h,1);if(d%30===0)for(const h of a.values()){const p=Ue(h.source,h.tint);if(p===h.values)continue;const w=h.source,C=w.emissiveIntensity;h.values=p,Object.assign(h.material,{tint:[h.tint.r,h.tint.g,h.tint.b],roughness:w.roughness,metalness:w.metalness,emissive:[w.emissive.r*C,w.emissive.g*C,w.emissive.b*C]}),e.addMaterial(h.material)}}}}export{Zt as createPlajahScenery,jt as readSurface};
