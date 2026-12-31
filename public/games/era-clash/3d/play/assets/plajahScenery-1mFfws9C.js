import{dL as ze,ab as xt,ai as vt,aj as bt,aq as yt,M as Me,aA as wt,V as ye,aU as St,cu as kt,cA as zt,Q as Mt,dM as Tt,bR as at,dN as Ve,dO as Ct,G as He,W as Pt,dP as At,dQ as Bt,dR as Et,dS as Lt}from"./camps-DpXPCE_P.js";import{w as Gt}from"./mobileStandard-DzXeMipF.js";import{b as Nt,d as Rt}from"./campaign-B68C8Op-.js";import"./FBXLoader-7GRg3zAy.js";import"./index-BUSTwzv7.js";const Ut=3,qe=124,it=255,Ye=3,le=20,ne=64,Re=32,_t=1,ot=2,nt=4294967295,J=["opaque","glass","stained","facade","cityGlass","ground","plain","paint","line","mapped","mappedBoth","charted"],Dt=ze.ready,qt=new Float32Array(1);new Uint32Array(qt.buffer);const Ke=(d,t)=>{let e=t;for(;2**(e-127)<d&&e<254;)e++;return e},Ft=116,we=131072;function $t(d,t,e,r={},s){const i=new Map(e.map((u,M)=>[u.id,M])),o=new Map,n=[],a=[];for(const u of t){if(!i.has(u.material))throw new Error(`PJWorld: part of ${u.object} uses unknown material ${u.material}`);if(u.level<0||u.level>=Ye)throw new Error(`PJWorld: ${u.object} has level ${u.level}, the limit is ${Ye-1}`);let M=o.get(u.object);M===void 0&&(o.set(u.object,M=n.length),n.push([1/0,1/0,1/0,-1/0,-1/0,-1/0]),a.push(new Set)),a[M].add(u.level);const m=n[M],h=u.positions;for(let w=0;w<h.length;w+=3)for(let z=0;z<3;z++)h[w+z]<m[z]&&(m[z]=h[w+z]),h[w+z]>m[z+3]&&(m[z+3]=h[w+z])}const c=[...o].map(([u,M])=>{const m=n[M],h=a[M].size;for(let z=0;z<h;z++)if(!a[M].has(z))throw new Error(`PJWorld: ${u} skips level ${z}`);const w=r[u]??Array.from({length:h},(z,C)=>C);if(w.length!==h||w.some((z,C)=>C>0&&z<w[C-1]))throw new Error(`PJWorld: ${u} needs ${h} rising level errors, got ${w.join(", ")}`);return{id:u,errors:w,sphere:[(m[0]+m[3])/2,(m[1]+m[4])/2,(m[2]+m[5])/2,Math.hypot(m[3]-m[0],m[4]-m[1],m[5]-m[2])/2]}}),f=u=>J.indexOf(e[i.get(u.material)].surface),l=t.filter(u=>u.indices.length).map((u,M)=>({p:u,i:M})).sort((u,M)=>f(u.p)-f(M.p)||i.get(u.p.material)-i.get(M.p.material)||u.i-M.i),x=[],v=[],p=[];let g=0,y=0,b=0;const k=Object.fromEntries(J.map(u=>[u,[0,0]]));for(const{p:u}of l){const M=J[f(u)]==="mappedBoth",m=J[f(u)]==="line"?Ot(u):null,h=m?2:3,w=m?null:ze.buildMeshlets(u.indices,u.positions,3,it,qe,.25),z=w?ze.computeMeshletBounds(w,u.positions,3):null,C=w?w.meshletCount:m.length,E=new ArrayBuffer(C*ne),D=new Float32Array(E),Z=new Uint32Array(E),re=k[J[f(u)]];re[1]||(re[0]=b),re[1]+=C;for(let I=0;I<C;I++){const q=w?ze.extractMeshlet(w,I):m[I],O=z?z[I]:m[I].bounds,K=new ArrayBuffer(q.vertices.length*le),R=new Float32Array(K),F=new Uint32Array(K),j=[O.centerX,O.centerY,O.centerZ];let ie=0,Q=0;for(let L=0;L<q.vertices.length;L++){const $=q.vertices[L];for(let V=0;V<3;V++)ie=Math.max(ie,Math.abs(u.positions[$*3+V]-j[V]));u.uvs&&(Q=Math.max(Q,Math.abs(u.uvs[$*2]),Math.abs(u.uvs[$*2+1])))}const T=Ke(ie/(we-4),Ft),U=Ke(Q,107),G=2**(T-127),_=32767/2**(U-127),N=j.map(L=>Math.round(L/G));for(let L=0;L<q.vertices.length;L++){const $=q.vertices[L],V=$*3,oe=L*5,H=Math.round(u.positions[V]/G)-N[0]+we,Y=Math.round(u.positions[V+1]/G)-N[1]+we,ge=Math.round(u.positions[V+2]/G)-N[2]+we,he=Wt(u.normals[V],u.normals[V+1],u.normals[V+2]);F[oe]=(H|Y<<18)>>>0,F[oe+1]=(Y>>>14|ge<<4|he<<22)>>>0,F[oe+2]=((u.colors?Be(u.colors[V])|Be(u.colors[V+1])<<8|Be(u.colors[V+2])<<16:16777215)|he>>>10<<24)>>>0,u.uvs&&(F[oe+3]=(Math.round(u.uvs[$*2]*_)&65535|Math.round(u.uvs[$*2+1]*_)<<16)>>>0),u.aux&&(R[oe+4]=u.aux[$])}const X=q.triangles.length/h,W=new Uint32Array(X);if(m)for(let L=0;L<X;L++)W[L]=q.triangles[L*2]|q.triangles[L*2+1]<<8;else for(let L=0;L<X;L++)W[L]=q.triangles[L*3]|q.triangles[L*3+1]<<8|q.triangles[L*3+2]<<16;const ee=I*16;D.set([N[0]*G,N[1]*G,N[2]*G,O.radius+G*2,O.coneAxisX,O.coneAxisY,O.coneAxisZ,M?1:O.coneCutoff],ee),Z.set([g,y,X,i.get(u.material),o.get(u.object),u.strata===void 0?u.level:u.strata?o.get(u.strata):nt,(u.castShadow?_t:0)|(u.strata===void 0?0:ot)|T<<8|U<<16],ee+8),D[ee+15]=u.maxDist!==void 0&&Number.isFinite(u.maxDist)?u.maxDist:0,x.push(K),v.push(W),g+=q.vertices.length,y+=X}p.push(E),b+=C}const S=(u,M)=>{const m=new Uint8Array(M);let h=0;for(const w of u)m.set(new Uint8Array(w),h),h+=w.byteLength;return m.buffer},B=new Uint32Array(y);let P=0;for(const u of v)B.set(u,P),P+=u.length;return{version:Ut,name:d,materials:e,objects:c,classRanges:k,clusterCount:b,vertexCount:g,triangleCount:y,vertices:S(x,g*le),triangles:B,clusters:S(p,b*ne)}}function Wt(d,t,e){const r=Math.abs(d)+Math.abs(t)+Math.abs(e)||1;let s=d/r,i=t/r;if(e<0){const o=(1-Math.abs(i))*(s>=0?1:-1),n=(1-Math.abs(s))*(i>=0?1:-1);s=o,i=n}return Math.round(s*255)&511|(Math.round(i*255)&511)<<9}function Ot(d){const t=[],e=d.positions;let r=new Map,s=[],i=[];const o=()=>{if(!i.length)return;const n=[1/0,1/0,1/0,-1/0,-1/0,-1/0];for(const a of s)for(let c=0;c<3;c++){const f=e[a*3+c];f<n[c]&&(n[c]=f),f>n[c+3]&&(n[c+3]=f)}t.push({vertices:s,triangles:i,bounds:{centerX:(n[0]+n[3])/2,centerY:(n[1]+n[4])/2,centerZ:(n[2]+n[5])/2,radius:Math.hypot(n[3]-n[0],n[4]-n[1],n[5]-n[2])/2,coneAxisX:0,coneAxisY:0,coneAxisZ:0,coneCutoff:1}}),r=new Map,s=[],i=[]};for(let n=0;n+1<d.indices.length;n+=2){(i.length/2>=qe||r.size+2>it)&&o();for(let a=0;a<2;a++){const c=d.indices[n+a];let f=r.get(c);f===void 0&&(r.set(c,f=s.length),s.push(c)),i.push(f)}}return o(),t}const Be=d=>Math.round(Math.max(0,Math.min(1,d))*255);function Ee(d,t){const[e,r]=d.classRanges[t]??[0,0],s=new Uint32Array(d.clusters);if(!r)return{clusters:[e,0],vertices:[0,0],triangles:[0,0]};const i=e+r,o=s[e*16+8],n=s[e*16+9],a=i<d.clusterCount?s[i*16+8]:d.vertexCount,c=i<d.clusterCount?s[i*16+9]:d.triangleCount;return{clusters:[e,r],vertices:[o,a-o],triangles:[n,c-n]}}function It(d){const t=new ArrayBuffer(d.length*Re),e=new Float32Array(t),r=new Uint32Array(t);return d.forEach((s,i)=>{e.set(s.sphere,i*8),e.set(s.errors,i*8+4),r[i*8+7]=s.errors.length}),t}class jt{constructor(t=Gt()){this.workers=[],this.waiting=new Map,this.next=1,this.stats={built:0,failed:0,workerMs:0,maxMs:0,pending:0};for(let e=0;e<t;e++){const r=new Worker(new URL("/games/era-clash/3d/play/assets/buildWorker-CRxnw_fa.js",import.meta.url),{type:"module"}),s={w:r,busy:0,has:new Set};r.onmessage=i=>{const o=i.data,n=this.waiting.get(o.id);this.waiting.delete(o.id),s.busy--,this.stats.pending--,o.world?(this.stats.built++,this.stats.workerMs+=o.ms,o.ms>this.stats.maxMs&&(this.stats.maxMs=o.ms),n?.resolve(o.world)):(this.stats.failed++,n?.reject(new Error(o.error??"PJWorld build failed")))},r.onerror=i=>{for(const[o,n]of this.waiting)n.reject(new Error("PJWorld build worker: "+i.message)),this.waiting.delete(o);this.stats.failed++},this.workers.push(s)}}build(t,e,r,s=!1){const i=this.next++,o=this.workers.reduce((a,c)=>c.busy<a.busy?c:a),n=new Set;for(const a of e)for(const c of[a.positions,a.normals,a.indices,a.uvs,a.aux,a.colors])ArrayBuffer.isView(c)&&n.add(c.buffer);return o.busy++,this.stats.pending++,new Promise((a,c)=>{this.waiting.set(i,{resolve:a,reject:c}),o.w.postMessage({id:i,name:t,parts:e,strata:s,materials:r},[...n])})}buildMerged(t,e,r,s,i=!1){const o=this.next++,n=this.workers.reduce((c,f)=>f.busy<c.busy?f:c),a=[];for(const c of e.placements)n.has.has(c.key)||(n.has.add(c.key),a.push(s(c.key)));return n.busy++,this.stats.pending++,new Promise((c,f)=>{this.waiting.set(o,{resolve:c,reject:f}),n.w.postMessage({id:o,name:t,merge:e,geos:a,strata:i,materials:r})})}dispose(){for(const t of this.workers)t.w.terminate();this.workers=[]}}function Vt(d,t){let e=0,r=0;for(const x of d.placements){const v=t(x.key);if(!v)throw new Error("PJWorld merge: unknown model "+x.key);e+=v.positions.length/3,r+=v.indices.length}const s=new Float32Array(e*3),i=new Float32Array(e*3),o=new Float32Array(e*2),n=new Uint32Array(r),a=d.placements.some(x=>x.auxY!==void 0)?new Float32Array(e):void 0,c=d.colors?new Float32Array(e*3).fill(1):void 0;let f=0,l=0;for(const x of d.placements){const v=t(x.key),p=x.matrix,g=v.positions.length/3,y=v.positions,b=v.normals,k=p[0],S=p[1],B=p[2],P=p[4],u=p[5],M=p[6],m=p[8],h=p[9],w=p[10],z=u*w-M*h,C=M*m-P*w,E=P*h-u*m,D=B*h-S*w,Z=k*w-B*m,re=S*m-k*h,I=S*M-B*u,q=B*P-k*M,O=k*u-S*P,K=k*z+S*C+B*E<0?-1:1;for(let R=0,F=0,j=f*3;R<g;R++,F+=3,j+=3){const ie=y[F],Q=y[F+1],T=y[F+2],U=S*ie+u*Q+h*T+p[13];s[j]=k*ie+P*Q+m*T+p[12],s[j+1]=U,s[j+2]=B*ie+M*Q+w*T+p[14];const G=b[F],_=b[F+1],N=b[F+2],X=(z*G+D*_+I*N)*K,W=(C*G+Z*_+q*N)*K,ee=(E*G+re*_+O*N)*K,L=Math.hypot(X,W,ee)||1;i[j]=X/L,i[j+1]=W/L,i[j+2]=ee/L,a&&(a[f+R]=Math.fround(U)+(x.auxY??0))}if(v.uvs&&o.set(v.uvs,f*2),c&&v.colors&&c.set(v.colors,f*3),c&&x.color)for(let R=f*3,F=(f+g)*3;R<F;R++)c[R]*=x.color[R%3];for(let R=0;R<v.indices.length;R++)n[l+R]=v.indices[R]+f;if(x.mirrored)for(let R=l,F=l+v.indices.length;R+2<F;R+=3){const j=n[R+1];n[R+1]=n[R+2],n[R+2]=j}f+=g,l+=v.indices.length}return{object:d.object,level:d.level,material:d.material,castShadow:d.castShadow,maxDist:d.maxDist,positions:s,normals:i,indices:n,uvs:o,aux:a,colors:c}}const lt=28,ct=6,Ue=48,Ht=4,_e=5,Xe=Ue,ut=Xe*Xe,Yt=30,Kt=8+lt*12+ct*8+ut*_e*4,Xt=`
struct Night { count: f32, casters: f32, on: f32, bounce: f32, origin: vec2f, spare: vec2f, source: array<vec4f, ${lt*3}>, caster: array<vec4f, ${ct*2}>, grid: array<vec4f, ${ut*_e}> };
fn nightPattern(kind: f32, q: vec3f, dir: vec2f, mode: f32) -> f32 {
  if (kind < 0.5) { return smoothstep(0.0, 0.5, dot(q.xz, dir)); }
  if (kind < 1.5) { let down = -q.y; return smoothstep(0.06, 0.40, down) * (1.45 - down * 0.45) + 0.015; }
  let f = dot(q.xz, dir); let h = q.z * dir.x - q.x * dir.y; let v = q.y;
  if (mode > 0.5) {
    let cutV = -0.012 + min(0.082, max(h, 0.0) * 0.268);
    let cut = smoothstep(0.0, 1.0, clamp((cutV - v) / 0.013, 0.0, 1.0));
    let dv = (v - (cutV - 0.020)) / 0.032; let dh = (h - 0.04) / 0.16;
    let hot = exp(-dv * dv) * exp(-dh * dh) * 1.15;
    let a = h / 0.48; let b = h / 0.16;
    let wide = exp(-a * a) * 0.62 + exp(-b * b) * 0.55;
    return max(f, 0.0) * ((wide + hot) * cut * exp(max(-v - 0.025, 0.0) * -2.8) + 0.022 * smoothstep(0.35, 0.85, f));
  }
  let a = h / 0.42; let b = h / 0.12;
  let low = exp(-a * a) * 0.6 + exp(-b * b) * 0.9;
  return max(f, 0.0) * (low * smoothstep(0.0, 1.0, clamp((0.022 - v) / 0.034, 0.0, 1.0)) * exp(max(-v - 0.02, 0.0) * -3.2) + 0.07);
}
struct NightLight { dir: vec3f, light: vec3f };
fn nightAt(i: u32, p: vec3f, n: vec3f) -> NightLight {
  var o: NightLight; o.light = vec3f(0.0); o.dir = vec3f(0.0, 1.0, 0.0);
  let a = night.source[i * 3u]; let to = a.xyz - p; let d2 = max(dot(to, to), 0.04); if (d2 >= a.w * a.w) { return o; }
  let L = to / sqrt(d2); let nl = dot(n, L); if (nl <= 0.0) { return o; }
  let b = night.source[i * 3u + 1u]; let c = night.source[i * 3u + 2u]; let q = d2 / (a.w * a.w); let w = 1.0 - q * q;
  var light = b.xyz * nightPattern(b.w, -L, c.xy, c.z) * w * w / (d2 + select(0.0, ${Yt}.0, b.w > 1.5)); if (max(light.x, max(light.y, light.z)) < 0.004) { return o; }
  for (var j = 0u; j < u32(night.casters); j++) {
    let k = night.caster[j * 2u]; let h = night.caster[j * 2u + 1u]; let r0 = p - k.xyz; if (dot(r0, r0) > 500.0) { continue; }
    let e = vec3f(r0.x * h.w - r0.z * k.w, r0.y, r0.x * k.w + r0.z * h.w) / h.xyz; let r = vec3f(to.x * h.w - to.z * k.w, to.y, to.x * k.w + to.z * h.w) / h.xyz;
    let t = clamp(-dot(e, r) / max(dot(r, r), 1e-4), 0.0, 1.0); light *= mix(smoothstep(0.62, 1.12, length(e + r * t)), 1.0, 1.0 - smoothstep(1.08, 1.22, length(e)));
  }
  o.dir = L; o.light = light * night.on; return o;
}
fn nightBounce(p: vec3f, n: vec3f) -> vec3f {
  let g = (p.xz + n.xz * 1.5 - night.origin) / ${Ht}.0 - 0.5; let last = ${Ue-1}.0; let edge = min(min(g.x, g.y), min(last - g.x, last - g.y)); if (edge <= 0.0) { return vec3f(0.0); }
  let c = floor(g); let f = g - c; let w = n * n; let wx = select(0u, 1u, n.x > 0.0); let wz = select(2u, 3u, n.z > 0.0); var o = vec3f(0.0);
  for (var m = 0u; m < 4u; m++) {
    let a = m & 1u; let b = m >> 1u; let q = ((u32(c.y) + b) * ${Ue}u + u32(c.x) + a) * ${_e}u;
    let k = select(1.0 - f.x, f.x, a == 1u) * select(1.0 - f.y, f.y, b == 1u); let up = night.grid[q + 4u];
    let side = night.grid[q + wx].xyz * w.x + night.grid[q + wz].xyz * w.z; let all = night.grid[q].xyz + night.grid[q + 1u].xyz + night.grid[q + 2u].xyz + night.grid[q + 3u].xyz;
    o += (side * 1.6 + up.xyz * sat(0.5 - n.y * 0.5) + all * w.y * 0.22) * k * exp(max(p.y - up.w, 0.0) / -night.spare.x);
  }
  return o * smoothstep(0.0, 5.0, edge) * night.on * night.bounce;
}`,Jt=`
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
}`,Zt=`
@group(0) @binding(0) var a: texture_2d<f32>; @group(0) @binding(1) var b: texture_2d<f32>; @group(0) @binding(2) var<storage, read_write> total: atomic<u32>;
override SRGB: bool = false;
fn toSrgb(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(1e-6)), vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }
var<workgroup> part: atomic<u32>;
@compute @workgroup_size(8, 8) fn check(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) li: u32) {
  let dim = textureDimensions(a); var e = 0.0;
  if (id.x < dim.x && id.y < dim.y) { var x = textureLoad(a, id.xy, 0); var y = textureLoad(b, id.xy, 0); if (SRGB) { x = vec4f(toSrgb(x.rgb), x.a); y = vec4f(toSrgb(y.rgb), y.a); } let d = (x - y) * 255.0; e = dot(d, d); }
  atomicAdd(&part, u32(round(e))); workgroupBarrier();
  if (li == 0u) { atomicAdd(&total, min(atomicLoad(&part), 60000u)); }
}`,ft={rgba8unorm:"bc7-rgba-unorm","rgba8unorm-srgb":"bc7-rgba-unorm-srgb"},Je=new WeakMap;function Qt(d){if(!d?.features?.has("texture-compression-bc"))return null;let t=Je.get(d);return t||Je.set(d,t=new er(d)),t.broken?null:t}class er{constructor(t){this.device=t,this.blocks=null,this.broken=!1,this.lost=!1,this.spare=new Map,t.lost.then(()=>{this.lost=!0}),t.pushErrorScope("validation");const e=t,r=e.createShaderModule({label:"pk-bc7",code:Jt}),s=e.createShaderModule({label:"pk-bc7-check",code:Zt});this.packPipe=e.createComputePipeline({label:"pk-bc7",layout:"auto",compute:{module:r,entryPoint:"pack"}}),this.checkPipes=[0,1].map(i=>e.createComputePipeline({label:"pk-bc7-check",layout:"auto",compute:{module:s,entryPoint:"check",constants:{SRGB:i}}})),this.uniforms=e.createBuffer({label:"pk-bc7-sizes",size:256*16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),t.popErrorScope().then(i=>{i&&(this.broken=!0,console.warn("picture packing is off:",i.message))},()=>{this.broken=!0})}key(t,e,r,s){return`${t[0]}x${t[1]}|${e}|${r}|${s}`}scratch(t,e,r,s,i){return this.spare.get(this.key([t,e],r,s,i))?.pop()}recycle(t){const e=this.key([t.width,t.height],t.mipLevelCount,t.format,t.usage);let r=this.spare.get(e);r||this.spare.set(e,r=[]),r.length<3?r.push(t):t.destroy()}fits(t){return!!ft[t.format]&&t.dimension==="2d"&&t.depthOrArrayLayers===1&&t.sampleCount===1&&t.width%4===0&&t.height%4===0&&t.mipLevelCount<=16&&!!(t.usage&GPUTextureUsage.TEXTURE_BINDING)}pack(t,e,r=0){const s=this.device,i=t.format.endsWith("srgb")?1:0,o=new Uint32Array(1024),n=[];let a=0;for(let l=0;l<t.mipLevelCount;l++){const x=Math.ceil(Math.max(1,t.width>>l)/4),v=Math.ceil(Math.max(1,t.height>>l)/4),p=Math.ceil(x*16/256)*256;n.push({offset:a,row:p,w:x,h:v}),o.set([a/4,p/4,i,0],l*64),a+=p*v}(!this.blocks||this.blocks.size<a)&&(this.blocks?.destroy(),this.blocks=s.createBuffer({label:"pk-bc7-blocks",size:a,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC})),s.queue.writeBuffer(this.uniforms,0,o);const c=s.createCommandEncoder({label:"pk-bc7"}),f=c.beginComputePass();f.setPipeline(this.packPipe),n.forEach((l,x)=>{f.setBindGroup(0,s.createBindGroup({layout:this.packPipe.getBindGroupLayout(0),entries:[{binding:0,resource:t.createView({baseMipLevel:x,mipLevelCount:1})},{binding:1,resource:{buffer:this.blocks}},{binding:2,resource:{buffer:this.uniforms,offset:x*256,size:16}}]})),f.dispatchWorkgroups(Math.ceil(l.w/8),Math.ceil(l.h/8))}),f.end(),n.forEach((l,x)=>c.copyBufferToTexture({buffer:this.blocks,offset:l.offset,bytesPerRow:l.row,rowsPerImage:l.h},{texture:e,mipLevel:x,origin:[0,0,r]},[l.w*4,l.h*4,1])),s.queue.submit([c.finish()])}async psnr(t,e){const r=this.device,s=this.checkPipes[t.format.endsWith("srgb")?1:0],i=r.createBuffer({size:4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}),o=r.createBuffer({size:4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),n=r.createCommandEncoder({label:"pk-bc7-check"}),a=n.beginComputePass();a.setPipeline(s),a.setBindGroup(0,r.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:t.createView({baseMipLevel:0,mipLevelCount:1})},{binding:1,resource:e.createView({baseMipLevel:0,mipLevelCount:1})},{binding:2,resource:{buffer:i}}]})),a.dispatchWorkgroups(Math.ceil(t.width/8),Math.ceil(t.height/8)),a.end(),n.copyBufferToBuffer(i,0,o,0,4),r.queue.submit([n.finish()]);try{await o.mapAsync(GPUMapMode.READ);const c=new Uint32Array(o.getMappedRange())[0]/(t.width*t.height*4);return c<1e-5?99:Math.min(99,10*Math.log10(65025/c))}finally{i.destroy(),o.destroy()}}}function tr(d,t,e=0){const r=d[0],s=d[1],i=d[2],o=d[3],n=d[4],a=d[5],c=d[6],f=d[7],l=d[8],x=d[9],v=d[10],p=d[11],g=d[12],y=d[13],b=d[14],k=d[15],S=(B,P,u,M,m)=>{const h=Math.hypot(P,u,M)||1,w=e+B*4;t[w]=P/h,t[w+1]=u/h,t[w+2]=M/h,t[w+3]=m/h};return S(0,o+r,f+n,p+l,k+g),S(1,o-r,f-n,p-l,k-g),S(2,o+s,f+a,p+x,k+y),S(3,o-s,f-a,p-x,k-y),S(4,i,c,v,b),S(5,o-i,f-c,p-v,k-b),t}class Se{constructor(t){this.capacity=t,this.usedCount=0,this.free=t>0?[[0,t]]:[]}get used(){return this.usedCount}get high(){if(this.usedCount===0)return 0;const t=this.free[this.free.length-1];return t&&t[0]+t[1]===this.capacity?t[0]:this.capacity}get largest(){let t=0;for(const e of this.free)e[1]>t&&(t=e[1]);return t}take(t){if(t<=0)return 0;for(let e=0;e<this.free.length;e++){const r=this.free[e];if(r[1]<t)continue;const s=r[0];return r[1]===t?this.free.splice(e,1):(r[0]+=t,r[1]-=t),this.usedCount+=t,s}return-1}give(t,e){if(e<=0)return;let r=0;for(;r<this.free.length&&this.free[r][0]<t;)r++;const s=this.free[r-1],i=this.free[r];if(s&&s[0]+s[1]>t||i&&t+e>i[0]||t<0||t+e>this.capacity)throw new Error(`Ranges: ${t}+${e} is not a taken run`);const o=s&&s[0]+s[1]===t,n=i&&t+e===i[0];o&&n?(s[1]+=e+i[1],this.free.splice(r,1)):o?s[1]+=e:n?(i[0]=t,i[1]+=e):this.free.splice(r,0,[t,e]),this.usedCount-=e}}const rr=d=>.5+.29*(1-2*Math.min(1,Math.max(0,d)));function sr(d,t,e=0){return t[e]=d.x,t[e+1]=d.z,t[e+2]=rr(d.cover),t[e+3]=Math.min(1,Math.max(0,d.depth)),t[e+4]=d.height,t[e+5]=1/d.size,t[e+6]=d.edge,t[e+7]=0,t}const ar=`
fn pkCloudNoise(q: vec2f) -> f32 {
  let i = floor(q); let f = q - i; let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); let k = bitcast<vec2u>(vec2i(i));
  let x = vec4u(k.x, k.x + 1u, k.x, k.x + 1u) * 374761393u + vec4u(k.y, k.y, k.y + 1u, k.y + 1u) * 668265263u;
  let h = (x ^ (x >> vec4u(13u))) * 1274126177u; let v = vec4f((h ^ (h >> vec4u(16u))) & vec4u(0xffffu)) / 65535.0;
  return mix(mix(v.x, v.y, u.x), mix(v.z, v.w, u.x), u.y);
}`,ir=`
fn pkCloudShade(p: vec3f, sun: vec3f, a: vec4f, b: vec4f) -> f32 {
  if (a.w <= 0.0) { return 1.0; }
  let up = max(b.x - p.y, 0.0) / max(sun.y, 0.12);
  let q = (p.xz + sun.xz * up - a.xy) * b.y;
  let n = pkCloudNoise(q) * 0.62 + pkCloudNoise(q * 2.3 + vec2f(17.3, 5.1)) * 0.27 + pkCloudNoise(q * 5.7 + vec2f(3.7, 41.9)) * 0.11;
  return 1.0 - a.w * smoothstep(a.z - b.z, a.z + b.z, n);
}`,Ze=.5,Qe=6,Le=8,Te=!(typeof location<"u"&&/[?&]across=0/.test(location.search)),me=!(typeof location<"u"&&/[?&]panes=0/.test(location.search)),or=`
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
  return vec4f(mix(road, house, smoothstep(-0.4, 0.4, q.y)), ${Te?"k":"0.0"});
}
fn facingLit(n: vec3f) -> f32 { return ${Te?"clamp(-dot(n.xz, scene.sunDir.xz), 0.0, 1.0) * 1.1 + 0.8":"1.0"}; }
/** each block its own shade of the stone (sampleWall in parts/photorealArchMaterials.ts); gone before a block is a pixel wide */
fn unitTone(pick: f32, perPixel: f32) -> f32 { return 1.0 + (pick - 0.5) * ${Te?"0.13":"0.0"} * (1.0 - smoothstep(0.2, 0.6, perPixel)); }`,A=d=>"vec3f("+[16,8,0].map(t=>{const e=(d>>t&255)/255;return(e<=.04045?e/12.92:((e+.055)/1.055)**2.4).toFixed(6)}).join(", ")+")",Fe=`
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
`,nr=`${Fe}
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
// parallel workgroup prefix sum over the bitmask words: keeps exact cluster order while running 256 threads wide
var<workgroup> wgSums: array<u32, 256>;
@compute @workgroup_size(256) fn scan(@builtin(local_invocation_id) lid: vec3u) {
  let tid = lid.x;
  let words = (u32(view.lod.w) + 31u) >> 5u;
  let per = (words + 255u) >> 8u;
  let start = tid * per;
  let end = min(start + per, words);
  var sum = 0u;
  for (var w = start; w < end; w++) { sum += countOneBits(masks[w]); }
  wgSums[tid] = sum;
  workgroupBarrier();
  for (var stride = 1u; stride < 256u; stride <<= 1u) {
    let idx = (tid + 1u) * (stride << 1u) - 1u;
    if (idx < 256u) { wgSums[idx] += wgSums[idx - stride]; }
    workgroupBarrier();
  }
  if (tid == 0u) { args.instanceCount = wgSums[255u]; wgSums[255u] = 0u; }
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride >>= 1u) {
    let idx = (tid + 1u) * (stride << 1u) - 1u;
    if (idx < 256u) { let t = wgSums[idx - stride]; wgSums[idx - stride] = wgSums[idx]; wgSums[idx] += t; }
    workgroupBarrier();
  }
  var base = wgSums[tid];
  for (var w = start; w < end; w++) { offsets[w] = base; base += countOneBits(masks[w]); }
}
@compute @workgroup_size(64) fn scatter(@builtin(global_invocation_id) id: vec3u) {
  let first = id.x * 32u; if (first >= u32(view.lod.w)) { return; }
  let bits = masks[id.x];
  for (var b = 0u; b < 32u; b++) {
    if ((bits & (1u << b)) == 0u) { continue; }
    visible[offsets[id.x] + countOneBits(bits & ((1u << b) - 1u))] = first + b;
  }
}`,mt=`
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
}`,lr=`${Fe}${mt}
@fragment fn fs() -> @location(0) vec4f { return vec4f(0.0); }
override IDS: u32 = 0u;   // renderer.ts drawDepth: which chart is in front
@fragment fn ids(@location(4) aux: f32) -> @location(0) u32 { return IDS * u32(aux + 0.5); }`,cr=`${Fe}${mt}${ar}${ir}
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
  csm2: vec4f,          // far cascade: bias, normal bias, radius / map size; w = the sun's width, for shadows that soften with distance (0 = off, below 0 = reversed depth)
  envTurn: mat3x3f,     // turns a direction into the environment map's own frame (three's scene.environmentRotation)
  points: array<Point, 12>, // the game's point lights, fog2.y of them
  air: array<vec4f, 16>, // the game's own haze: numbers for the airColor() it supplies (PJRendererOptions.air)
  clouds: array<vec4f, 2>, // clouds that shade the land (playkit/render/cloudShade.ts, packCloudShade); [0].w = 0: none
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
${Xt}
fn hash2(v: vec2f) -> f32 { return fract(sin(dot(v, vec2f(127.1, 311.7))) * 43758.5453); }

/** sunlight the street and the walls opposite throw back at a wall, per unit of albedo (streetBounceTsl in photorealArchMaterials.ts) */
fn streetBounce(p: vec3f, n: vec3f) -> vec3f {
  let day = sat(scene.sunDir.y) * (1.0 - scene.look.x) * (1.0 - scene.look.z * 0.75);
  let low = mix(0.42, 1.0, exp(max(p.y, 0.0) * (-1.0 / 32.0)));
  return ${A(16773340)} * scene.sunTint.rgb * clamp(1.0 - n.y, 0.0, 2.0) * low * day * facingLit(n) * ${Te?"0.42":"0.26"};
}
${or}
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
  let grime = (1.0 - smoothstep(0.0, 16.0, p.y)) * 0.30 * c.wall;
  let macro1 = sin(p.x * 0.055 + sin(p.z * 0.042)) * sin(p.z * 0.06 + p.y * 0.015) * 0.5 + 0.5;
  let dark = clamp((1.0 - soot * ((1.0 - metal) * 0.22 + 0.05)) * (1.0 - (streak * 0.32 + grime + macro1 * 0.15) * ws), 0.48, 1.08);
  let raw = base * m.tint.rgb * blkVar * ledge * dark;
  let patS = smoothstep(0.32, 0.78, macro1 * 0.65 + streak * 0.7);
  let pat = mix(raw, mix(raw * 0.85 + ${A(5674112)} * 0.22, ${A(3155998)}, patS * 0.48), m.phys.w);
  let top = smoothstep(0.68, 0.90, c.n.y);
  let baseCol = mix(pat, mix(${A(3026995)}, ${A(4670784)}, macro1), top * 0.78 * m.flags.x);
  let wet = scene.look.y;
  let wallWet = wet * (0.62 + streak * 0.34 + (1.0 - smoothstep(0.0, 14.0, p.y)) * 0.22);
  let surfWet = sat(mix(wallWet, wet, top));
  s.color = baseCol * (1.0 - surfWet * 0.36 * (1.0 - metal));
  let dry = clamp(rgh * m.phys.x + (macro1 - 0.45) * select(0.18, 0.07, drawn) * ws + soot * 0.12 + grime * 0.5, 0.12, 0.97);
  s.roughness = mix(dry, max(0.10, dry * 0.24), surfWet); s.metalness = metal;

  let tier = fract(p.y / 16.0); let cone = pow(max(sin(c.horiz * 0.74 + c.bHash * 6.283), 0.0), 4.0);
  let beam = (1.0 - smoothstep(0.0, 0.88, tier)) * smoothstep(0.0, 0.06, tier);
  let crown = smoothstep(32.0, 88.0, p.y) * (0.45 + cone * 0.55);
  let up = smoothstep(0.34, 0.42, c.bHash) * c.wall * (beam * cone * 0.72 + crown * 0.68);
  let heritage = s.color * mix(${A(16760166)}, ${A(16766612)}, c.bHash2) * up * c.night * 1.15 * m.flags.y;
  let high = smoothstep(42.0, 125.0, p.y);
  let para = smoothstep(0.90, 0.985, fract(p.y / 14.8)) * c.wall;
  let fin = smoothstep(0.92, 0.99, abs(sin(c.horiz * 0.24 + c.bHash * 3.14))) * high * c.wall;
  let sig = smoothstep(0.71, 0.73, c.bHash); let cons = smoothstep(0.29, 0.31, c.bHash) * (1.0 - sig);
  let hue = mix(${A(16574136)}, mix(${A(7066111)}, ${A(4382893)}, smoothstep(0.50, 0.72, c.bHash2)), smoothstep(0.25, 0.50, c.bHash2));
  let metalEm = (hue * sat(para * (0.45 + high * 0.55) + fin * 0.65) * sig * 1.45 + ${A(16113852)} * para * high * 0.70 * cons * 0.75) * c.night * m.flags.z;
  s.emissive = heritage + metalEm + m.emissive.rgb * mix(0.25, 1.35, c.night) + s.color * streetBounce(p, c.n) * (1.0 - metal * 0.45);
  return s;
}

fn stainedSurface(c: Common) -> Surface {
  var s: Surface; let p = c.p;
  let mull = smoothstep(0.06, 0.14, abs(fract(c.horiz / 1.15) - 0.5)); let bar = smoothstep(0.04, 0.09, abs(fract(p.y / 1.45) - 0.5));
  let q = fract(vec2f(c.horiz * 2.8 + p.y * 1.5, c.horiz * 2.8 - p.y * 1.5));
  let lead = smoothstep(0.08, 0.16, q.x) * (1.0 - smoothstep(0.84, 0.92, q.x)) * smoothstep(0.08, 0.16, q.y) * (1.0 - smoothstep(0.84, 0.92, q.y));
  let mask = mull * bar * lead; let h = hash2(floor(vec2f(c.horiz * 0.9, p.y * 0.7)));
  let jewel = mix(mix(${A(11365146)}, ${A(7673620)}, smoothstep(0.38, 0.52, h)), ${A(1583447)}, smoothstep(0.68, 0.84, h));
  s.color = mix(${A(789518)}, jewel * 0.34, mask);
  s.emissive = mix(jewel, ${A(15900216)}, 0.38) * mask * mix(0.03, 1.25, smoothstep(0.18, 0.92, scene.look.x));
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
  let wallTone = mix(mix(${A(4669494)}, ${A(3028544)}, h), ${A(10522232)}, ground); let floorTone = mix(${A(1315602)}, ${A(7629664)}, ground);
  let box = mix(${A(5395031)}, ${A(10920602)}, ground) * isCeil + floorTone * isFloor + wallTone * desk * isBack + wallTone * (0.50 + (1.0 - hit.z) * 0.42) * isSide;
  let edgeAO = 0.56 + smoothstep(0.0, 0.14, min(hit.x, 1.0 - hit.x)) * smoothstep(0.0, 0.14, min(hit.y, 1.0 - hit.y)) * 0.44;
  let inBlind = step(0.38 + h3 * 0.44, bayF.y) * step(0.52, h2) * (1.0 - ground) * (1.0 - far);
  let slat = (0.62 + (sin(bayF.y * 54.0) * 0.5 + 0.5) * 0.38) * (0.22 + h3 * 0.14);
  let boxShade = mix(box * edgeAO, ${A(2697515)}, far);
  let clust = hash2(vec2f(c.bHash * 19.3 + pane.y * 0.37, floor(pane.y * 0.5)));
  let occ = select(select(0.78, 0.66, c.bHash > 0.30), 0.52, c.bHash > 0.68);
  let roomLit = mix(smoothstep(occ, occ + 0.10, mix(h, clust, 0.48)), 1.0 - occ, far);
  let lit = sat(max(roomLit, ground * smoothstep(0.22, 0.55, h3)));
  let lamp = mix(mix(${A(16766612)}, ${A(14085375)}, smoothstep(0.58, 0.92, h3)), ${A(16765327)}, ground * 0.65);
  let dayIn = (0.44 + ground * 0.22) * (1.0 - nightK * 0.84) * (1.0 - overcast * 0.25);
  let lampK = lit * (0.20 + nightK * 1.15) * (0.55 + h2 * 0.45);
  let roomBase = boxShade * (lamp * lampK + dayIn) + lamp * troffer * lampK * 0.95;
  let roomCol = mix(roomBase, ${A(15919323)} * slat * (lamp * (lampK * 0.5) + dayIn + 0.18), inBlind);
  let bow = (bayF - 0.5) * (1.0 - smoothstep(60.0, 200.0, c.dist)) * ${me?"(h2 * 0.030 - 0.009)":"0.0"};   // sealed panes bow (cityGlassSurface)
  let pn = normalize(N + vec3f((h2 - 0.5) * 0.020, (h3 - 0.5) * 0.014, (h - 0.5) * 0.020) + gT * bow.x + vec3f(0.0, bow.y, 0.0)); let R = V - pn * (dot(V, pn) * 2.0);
  let fres = clamp(0.11 + pow(sat(1.0 - abs(dot(V, pn))), 4.2) * 0.69, 0.04, 0.80);
  let sy1 = scene.sunDir.y; let elev = sat(sy1 * 1.7); let gold = smoothstep(0.02, 0.14, sy1) * (1.0 - smoothstep(0.24, 0.48, sy1));
  let ray = min(3200.0, (1500.0 - p.y) / max(R.y, 0.22)); let cl = (p.xz + R.xz * ray) / 1800.0;
  let cw1 = sin(cl.x * 2.3 + sin(cl.y * 1.7) * 0.9) * 0.5 + 0.5; let cw2 = sin(cl.y * 3.1 - cl.x * 1.4 + 1.3) * 0.5 + 0.5; let band = cw1 * 0.62 + cw2 * 0.38;
  let horizon = mix(mix(${A(10467540)}, ${A(12571880)}, elev), ${A(14258005)}, gold * 0.72);
  let zenith = mix(mix(${A(2641290)}, ${A(2052768)}, elev), ${A(2374509)}, gold * 0.58);
  let clouds = mix(mix(horizon, zenith, smoothstep(0.0, 0.55, R.y)), mix(${A(16107672)}, ${A(15922938)}, elev), smoothstep(0.48, 0.80, band) * smoothstep(0.06, 0.28, R.y) * 0.42);
  let sky = mix(clouds, mix(${A(7239812)}, ${A(3554889)}, smoothstep(0.0, 0.62, R.y)), overcast);
  let street = smoothstep(-0.35, 0.08, R.y);
  let canyon = mix(mix(${A(6053729)}, ${A(10262156)}, street), mix(${A(658447)}, ${A(2104602)}, street), max(nightK, overcast * 0.45)); let cv = mix(0.28, 0.88, smoothstep(3.0, 38.0, p.y));
  let far4 = acrossStreet(p, R, gN, c.dist);
  let refl = mix(mix(canyon, sky, smoothstep(mix(0.14, -0.02, cv), mix(0.36, 0.12, cv), R.y)), far4.rgb, far4.a);
  let rawGlass = baseTex * m.tint.rgb; let glassBase = mix(rawGlass, vec3f(dot(rawGlass, vec3f(0.299, 0.587, 0.114)) * 0.82), overcast * 0.70);
  let jamb = 1.0 - smoothstep(0.448, 0.498, abs(bayF.x - 0.5)) * (1.0 - smoothstep(70.0, 165.0, c.dist)) * vWall * 0.68;
  let slab = mix(1.0, smoothstep(0.0, 0.05, bayF.y) * (1.0 - smoothstep(0.93, 1.0, bayF.y)), vWall * (1.0 - ground * 0.4));
  let sheen = mix(m.reflectTint.rgb, ${A(9081758)}, overcast * 0.60);
  let day = mix(roomCol * mix(vec3f(1.0), m.reflectTint.rgb, 0.22), refl * sheen, clamp(fres * mix(0.58, 0.92, cv), 0.06 + far4.a * 0.24, 0.78));
  let sheetW = mix(0.28, 0.06, ground); let sheet = glassBase * sheetW + day * (1.0 - sheetW * 0.45);
  s.color = mix(glassBase * 0.90, mix(glassBase * 0.30, sheet, slab), vWall) * jamb;
  let glow = mix(boxShade * lamp * lampK * 0.90 + lamp * troffer * lampK * 0.75, lamp * lampK * slat * 0.40, inBlind) * slab * vWall * mix(0.08, 1.25, c.night) * jamb;
  let rim = refl * mix(sheen, ${A(14212836)}, 0.5) * fres * mix(mix(0.95, 0.62, cv), 0.14, smoothstep(0.18, 0.90, nightK)) * slab * vWall * jamb;
  let crown = smoothstep(65.0, 140.0, p.y) * smoothstep(0.88, 0.98, fract(p.y / 14.8)) * c.wall;
  let sig = mix(${A(16310445)}, ${A(7132927)}, smoothstep(0.35, 0.65, c.bHash2)) * smoothstep(0.71, 0.73, c.bHash) * crown * c.night * 0.95;
  // by day a room is lit from inside and through its own glass, not by the light on the wall outside
  let dayRoom = lamp * lit * 0.24 + ${A(15134975)} * exp(rd.z * tHit * -1.5) * sat(scene.sunDir.y) * 0.26;
  let dayGlow = mix(boxShade * mix(2.4, 2.2, ground) * dayRoom + lamp * troffer * lit * 0.42, ${A(15919323)} * slat * 0.10, inBlind)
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
  let stain = splash * (streak * 0.18 + 0.12);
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
    col = col * (1.0 - grime * 0.44) * mix(vec3f(1.0), vec3f(0.94, 0.91, 0.86), grime);
  }
  let wetSurface = sat(scene.look.y * (mix(1.0, 0.58 + streak * 0.32, wall) + splash * 0.42));
  col *= 1.0 - wetSurface * 0.34;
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
  rough = mix(rough, clamp(rough * 0.26, 0.11, 0.34), wetSurface * (1.0 - painted));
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
  // a sealed double pane is never flat: it bows with the air shut inside it, each by its own amount, so what it mirrors bends from pane to pane
  let bow = (f - 0.5) * (1.0 - farFw) * ${me?"(pRand.y * 0.030 - 0.009)":"0.0"};
  let warpN = normalize(gN + gT * ((pRand.x - 0.5) * 0.022 + bow.x) + vec3f(0.0, (pRand.y - 0.5) * 0.016 + bow.y, 0.0));
  let rdW = normalize(p - view.camera.xyz);
  let fres = ${me?"0.16":"0.045"} + pow(1.0 - sat(dot(warpN, -rdW)), 3.8) * ${me?"0.70":"0.78"};   // coated double glazing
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
  // a mirror shows the sky and the street at their own brightness, whether or not the sun reaches the pane: by day it is light given off, not paint
  let shown = mix(reflSky, far4.rgb * mix(tint, vec3f(1.0), 0.4), far4.a) * fres * (1.0 - night) * ${me?"1.0":"0.0"};
  let glassCol = ${me?"mix(roomCol, refl, clamp(fres * 0.84, 0.10, 0.84) * night) * (1.0 - fres * 0.5) * mix(canyonAO, 1.0, 0.3)":"mix(roomCol, refl, clamp(fres * 0.84, 0.10 + far4.a * 0.20, 0.84)) * mix(canyonAO, 1.0, far4.a * 0.6)"};
  let spandCol = mix(vec3f(0.042, 0.056, 0.082) * tint, reflSky * 0.42, clamp(fres * 0.54, 0.14, 0.48)) * canyonAO;
  // a recessed edge darkens near the gasket, with reflected room light on its inner lip
  let inset = min(ex - 0.032, min(f.y - 0.035, 0.955 - f.y));
  let reveal = (1.0 - smoothstep(0.0, 0.055, inset)) * (1.0 - farFw); let lip = smoothstep(-0.024, 0.0, inset) * reveal;
  let cw = mix(mix(glassCol * (1.0 - reveal * 0.24), spandCol, spand), vec3f(0.068, 0.078, 0.096) * canyonAO * (1.0 + lip * 0.48), bars);
  s.color = mix(vec3f(0.11, 0.125, 0.15), cw, gWall);
  s.roughness = mix(0.65, mix(mix(0.04, 0.16, spand), 0.28, bars), gWall);
  s.metalness = mix(0.12, mix(mix(${me?"mix(0.05, 0.22, night)":"0.22"}, 0.32, spand), 0.82, bars), gWall);
  // the sky glint glows only at dusk and night, so daytime towers keep sunlit and shadowed faces
  let glint = reflSky * (fres * mix(0.025, 0.24, night));
  s.emissive = (roomEmis * (0.84 + (1.0 - fres) * 0.26) + glint) * gGlass * gWall + shown * (1.0 - reveal * 0.3) * (1.0 - bars) * (1.0 - spand * 0.45) * gWall + roomEmis * lip * gWall * 0.085 + giBounce(c.n, s.color, s.metalness, 0.04);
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
/** playkit/render/softSun.ts, line for line: the blur grows with the distance to what throws the shadow */
fn softMap(map: texture_depth_2d, m: mat4x4f, bias: f32, normalBias: f32, radius: f32, world: vec3f, normal: vec3f, face: vec3f, phi: f32) -> f32 {
  let q = m * vec4f(world + normal * normalBias, 1.0); let uv = vec2f(q.x, 1.0 - q.y); let z = q.z + bias;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || z > 1.0) { return 1.0; }
  let r0 = vec3f(m[0].x, m[1].x, m[2].x); let r1 = vec3f(m[0].y, m[1].y, m[2].y); let r2 = vec3f(m[0].z, m[1].z, m[2].z);
  let perMetre = length(r0); let metres = 1.0 / length(r2); let steep = 4.0 / (perMetre * metres); let n = vec3f(dot(r0, face) / dot(r0, r0), dot(r1, face) / dot(r1, r1), dot(r2, face) / dot(r2, r2));
  let c = select(n.z, 1e-4, abs(n.z) < 1e-4); let plane = clamp(vec2f(-n.x / c, n.y / c), vec2f(-steep), vec2f(steep)); let size = vec2f(textureDimensions(map)); let side = sign(scene.csm2.w);
  var sum = 0.0; var hits = 0.0;
  for (var i = 0; i < ${Qe}; i++) { let a = f32(i) * 2.399963229728653 + phi; let o = vec2f(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / ${Qe}.0) * ${Ze} * perMetre;
    let gap = (z + dot(o, plane) - textureLoad(map, vec2i(clamp(uv + o, vec2f(0.0), vec2f(0.99999)) * size), 0)) * side * metres; if (gap > 0.05) { sum += gap; hits += 1.0; } }
  let blur = max(radius, min(sum / max(hits, 1.0) * abs(scene.csm2.w) * 0.5, ${Ze}) * perMetre); var lit = 0.0;
  for (var i = 0; i < ${Le}; i++) { let a = f32(i) * 2.399963229728653 + phi; let o = vec2f(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / ${Le}.0) * blur; lit += tap(map, uv + o, z + dot(o, plane)); }
  return mix(1.0, lit / ${Le}.0, scene.sunDir.w);
}
// depth = metres in front of the camera. Two cascades: playkit/render/csmShadows.ts (_setupFade), line for line.
fn sunVisibility(world: vec3f, normal: vec3f, face: vec3f, frag: vec2f, depth: f32) -> f32 {
  let phi = fract(52.9829189 * fract(dot(frag, vec2f(0.06711056, 0.00583715)))) * 6.28318530718;
  if (scene.csm.x < 0.5) { return mapVisibility(shadowMap, scene.shadowMatrix, scene.sunColor.w, scene.sky.w, scene.ground.w, world, normal, phi); }
  let ld = (depth - scene.csm.y) / (scene.csm.z - scene.csm.y); var ret = 1.0; let soft = scene.csm2.w != 0.0; var near = 1.0; var far = 1.0;
  // each map is read only where it is used (0.12: more than half the widest cross-fade, 0.22 of a break squared)
  if (ld <= scene.breaks.y + 0.12) { if (soft) { near = softMap(shadowMap, scene.shadowMatrix, scene.sunColor.w, scene.sky.w, scene.ground.w, world, normal, face, phi); } else { near = mapVisibility(shadowMap, scene.shadowMatrix, scene.sunColor.w, scene.sky.w, scene.ground.w, world, normal, phi); } }
  if (ld >= scene.breaks.z - 0.12 && ld <= scene.breaks.w) { if (soft) { far = softMap(shadowMap2, scene.shadowMatrix2, scene.csm2.x, scene.csm2.y, scene.csm2.z, world, normal, face, phi); } else { far = mapVisibility(shadowMap2, scene.shadowMatrix2, scene.csm2.x, scene.csm2.y, scene.csm2.z, world, normal, phi); } }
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
/** trodden chewing gum: flat dark spots 2 to 6 cm across; px = spots' cells to a pixel */
fn gGum(p: vec2f, px: f32) -> f32 {
  let q = p / 0.42; let c = floor(q); let at = vec2f(gHash(c + 1.3), gHash(c + 9.1)) * 0.6 + 0.2; let r = gHash(c + 5.7) * 0.05 + 0.035; let d = length(fract(q) - at);
  return 1.0 - (1.0 - smoothstep(r - 0.012 - px, r + px, d)) * smoothstep(0.52, 0.62, gHash(c + 21.3) * 0.55 + gNoise(p / 6.1) * 0.5) * (1.0 - smoothstep(0.06, 0.16, px)) * 0.42;
}
fn groundSurface(in: V2F, c: Common, m: Material) -> Surface {
  let wp = c.p; let g0 = c.n; let camD = c.dist; let up = abs(g0.y) > 0.6;
  let ng = select(g0 * sign(dot(g0, view.camera.xyz - wp)), g0 * sign(g0.y), up);
  let p = in.uv; let id = floor(in.aux + 0.5); let dir = normalize(in.color.rg * 2.0 - 1.0 + vec2f(1e-5, 0.0));
  let k1 = 1.0 - smoothstep(0.2, 0.4, abs(id - 1.0)); let k2 = 1.0 - smoothstep(0.2, 0.4, abs(id - 2.0)); let k3 = 1.0 - smoothstep(0.2, 0.4, abs(id - 3.0));
  // sidewalk: the 1.7 m joint grid stays put, each slab is one of the picture's four
  let slab = floor(p / 1.7); let h = gHash(slab + 3.7); let h2 = gHash(slab + 11.3); let uv0 = p / 3.4; let uvW = uv0 + vec2f(floor(h * 2.0), floor(h2 * 2.0)) * 0.5;
  let gx = dpdx(uv0); let gy = dpdy(uv0);
  let wa = textureSampleGrad(texGround, samp, uvW, i32(m.tex.z), gx, gy).rgb; let wn = textureSampleGrad(texGroundN, samp, uvW, i32(m.tex.w), gx, gy);
  let year = 0.66 + gHash(slab + 27.1) * 0.20 - smoothstep(0.93, 0.95, h) * 0.12; let soil = (1.0 - smoothstep(0.30, 0.90, gNoise(p / 5.3) * 0.6 + gNoise(p / 1.9) * 0.4) * 0.36) * gGum(p, max(length(dpdx(p)), length(dpdy(p))) / 0.42);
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
  // rain: darker porous stone + glistening drainage film along curbs, gutters, and low sidewalk spots
  let wet = scene.look.y;
  let film = smoothstep(0.12, 0.88, wet) * sat(smoothstep(0.25, 0.72, gNoise(wp.xz / 2.3) * 0.6 + gNoise(wp.xz / 0.7) * 0.4) + k1 * 0.38) * select(0.55, 1.0, up) * (1.0 - k3);
  col = col * (1.0 - wet * 0.42); rough = mix(rough * (1.0 - wet * 0.42), 0.08, film);
  var s: Surface; s.color = col * 0.80; s.emissive = vec3f(0.0); s.normal = nw; s.roughness = rough; s.metalness = 0.0; s.ao = 1.0; return s;
}

// one colour, roughness and metalness: three's MeshStandardMaterial without maps (street furniture, storm grates, manhole lids, bollards, railings).
fn plainSurface(in: V2F, c: Common, m: Material) -> Surface {
  let wet = scene.look.y;
  let upWet = wet * mix(0.58, 1.0, sat(c.n.y));
  var s: Surface;
  s.color = m.tint.rgb * mix(vec3f(1.0), in.color, m.bits.x) * (1.0 - upWet * 0.30 * (1.0 - m.phys.y));
  s.normal = c.n;
  s.roughness = mix(m.phys.x, clamp(m.phys.x * 0.22, 0.06, 0.22), upWet);
  s.metalness = m.phys.y;
  s.ao = 1.0;
  s.emissive = m.emissive.rgb;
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
  let sun = scene.sunColor.rgb * nl * sunVisibility(c.p, N, c.n, frag, dot(view.camera.xyz - c.p, view.viewZ.xyz)) * pkCloudShade(c.p, scene.sunDir.xyz, scene.clouds[0], scene.clouds[1]);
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
`,ur={color:"l.color",normal:"vec4f(vec3f(dot(view.viewX.xyz, l.normal), dot(view.viewY.xyz, l.normal), dot(view.viewZ.xyz, l.normal)) * 0.5 + 0.5, 1.0)",metalRough:"vec4f(l.metalRough, 0.0, 1.0)",velocity:"vec4f(now.xy / now.w - prev.xy / prev.w, 0.0, 1.0)",none:"vec4f(0.0)"},dt="fn airColor(lit: vec3f, p: vec3f, eye: vec3f) -> vec3f { return lit; }";function ht(d=["color"],t=dt){const e=d.includes("velocity");return`${cr}
${t}
struct Out { ${d.map((r,s)=>`@location(${s}) o${s}: vec4f`).join(", ")} };
@fragment fn fs(in: V2F, @builtin(front_facing) front: bool) -> Out {
  let l = shade(in, front);${e?`
  let now = view.motionNow * vec4f(in.world, 1.0); let prev = view.motionPrev * vec4f(in.world, 1.0);`:""}
  return Out(${d.map(r=>ur[r]).join(", ")});
}`}ht();const fr=["base","normal","rough","height","wallA","wallN","ground","groundN","small","smallN"],et=new Set(["base","wallA","ground","small"]),mr={vertices:3e6,triangles:4e6,clusters:48e3},De=12,tt=400,Ge=44,rt=284,de={rgba8unorm:[1,4],"rgba8unorm-srgb":[1,4],"bc1-rgba-unorm":[4,8],"bc1-rgba-unorm-srgb":[4,8],"bc3-rgba-unorm":[4,16],"bc3-rgba-unorm-srgb":[4,16],"bc4-r-unorm":[4,8],"bc5-rg-unorm":[4,16],"bc7-rgba-unorm":[4,16],"bc7-rgba-unorm-srgb":[4,16],"etc2-rgb8unorm":[4,8],"etc2-rgb8unorm-srgb":[4,8],"etc2-rgba8unorm":[4,16],"etc2-rgba8unorm-srgb":[4,16],"astc-4x4-unorm":[4,16],"astc-4x4-unorm-srgb":[4,16]};class $e{constructor(t,e,r,s){this.device=t,this.opts=s,this.arenas=[],this.pipelines=new Map,this.materials=[],this.materialIndex=new Map,this.materialsDirty=!1,this.setLayers=new Map,this.arrays=new Map,this.texEpoch=0,this.sceneGroup=null,this.sceneResources=[],this.viewData=new ArrayBuffer(tt),this.viewFloats=new Float32Array(this.viewData),this.sceneData=new Float32Array(rt),this.bundles=new Map,this.staticPage=null,this.dead=[],this.mipPipes=new Map,this.pages={held:0,added:0,removed:0,moved:0,arenasFreed:0},this.live=new Set,this.arenaSize=s.arena??mr,this.materialCap=s.materials??Math.max(e?.materials.length??0,e?1:256);const i=s.objects??Math.max(e?.objects.length??0,e?1:8192);this.objectRanges=new Se(i);const o=(p,g,y)=>t.createBuffer({label:`pjworld-${p}`,size:Math.max(256,g+3&-4),usage:y|GPUBufferUsage.COPY_DST});this.sceneBuffer=o("scene",rt*4,GPUBufferUsage.UNIFORM),this.objectBuffer=o("objects",i*Re,GPUBufferUsage.STORAGE),this.materialBuffer=o("materials",this.materialCap*Ge*4,GPUBufferUsage.STORAGE),this.noShadow=t.createTexture({label:"pjworld-no-shadow",size:[1,1],format:"depth32float",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT}),this.noNight=t.createBuffer({label:"pjworld-no-night",size:Kt*4,usage:GPUBufferUsage.STORAGE}),this.noEnv=t.createTexture({label:"pjworld-no-env",size:[1,1],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING}),this.noArray=t.createTexture({label:"pjworld-no-pictures",size:[1,1,1],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST}),t.queue.writeTexture({texture:this.noArray},new Uint8Array([128,128,255,255]),{},[1,1,1]),this.envSampler=t.createSampler({magFilter:"linear",minFilter:"linear"}),this.sampler=t.createSampler({addressModeU:"repeat",addressModeV:"repeat",magFilter:"linear",minFilter:"linear",mipmapFilter:"linear",maxAnisotropy:s.anisotropy}),this.noLamps=t.createTexture({label:"pjworld-no-lamps",size:[1,1],format:"r32uint",usage:GPUTextureUsage.TEXTURE_BINDING}),this.compare=t.createSampler({compare:s.reversedDepth?"greater-equal":"less-equal",magFilter:"linear",minFilter:"linear"});const n=GPUShaderStage.VERTEX,a=GPUShaderStage.FRAGMENT,c=GPUShaderStage.COMPUTE,f=(p,g,y)=>({binding:p,visibility:g,buffer:{type:y}});this.cullLayout=t.createBindGroupLayout({entries:[f(0,c,"uniform"),f(1,c,"read-only-storage"),f(2,c,"read-only-storage"),f(3,c,"storage"),f(4,c,"storage"),f(5,c,"storage"),f(6,c,"storage")]}),this.viewLayout=t.createBindGroupLayout({entries:[f(0,n|a,"uniform"),f(1,n,"read-only-storage"),f(2,n,"read-only-storage"),f(3,n,"read-only-storage"),f(4,n,"read-only-storage")]});const l=p=>({binding:p,visibility:a,texture:{viewDimension:"2d-array"}});this.sceneLayout=t.createBindGroupLayout({entries:[f(0,a,"uniform"),f(1,a,"read-only-storage"),{binding:2,visibility:a,sampler:{}},l(3),l(4),l(5),{binding:6,visibility:a,sampler:{type:"comparison"}},{binding:7,visibility:a,texture:{sampleType:"depth"}},{binding:8,visibility:a,sampler:{}},{binding:9,visibility:a,texture:{}},l(10),l(11),l(12),{binding:13,visibility:a,texture:{sampleType:"depth"}},l(14),l(15),l(16),l(17),f(18,a,"read-only-storage"),{binding:19,visibility:a,texture:{sampleType:"uint"}}]});const x=t.createShaderModule({label:"pjworld-cull",code:nr}),v=t.createPipelineLayout({bindGroupLayouts:[this.cullLayout]});if(this.cullPipes=["mark","scan","scatter"].map(p=>t.createComputePipeline({label:`pjworld-${p}`,layout:v,compute:{module:x,entryPoint:p}})),this.modules={surface:new Map,shadow:t.createShaderModule({label:"pjworld-shadow",code:lr})},this.world=e??{version:0,name:"streamed",materials:[],objects:[],classRanges:Object.fromEntries(J.map(p=>[p,[0,0]])),clusterCount:0,vertexCount:0,triangleCount:0,vertices:new ArrayBuffer(0),triangles:new Uint32Array(0),clusters:new ArrayBuffer(0)},e){const p=[...new Set(e.materials.map(b=>b.textureSet))],g=new Map;!s.initialLayers&&p.length>4&&(this.opts={...s,initialLayers:p.length});const y=(b,k)=>{let S=g.get(k);if(S||g.set(k,S=`#${g.size}`),this.layerOf(b,S)<0&&!this.setPicture(b,S,{image:k}))throw new Error(`PJWorld: a ${b} picture is ${k.width}x${k.height}, expected ${s.textureSize}`);return this.layerOf(b,S)};for(const b of p){const k=r?.get(b);if(!k)throw new Error(`PJWorld: texture set ${b} was not loaded`);this.setLayers.set(b,[y("base",k.base),y("normal",k.normal),y("rough",k.rough)])}if(J.forEach((b,k)=>{const S=Ee(e,b);S.clusters[1]&&this.newArena(k,{vertices:S.vertices[1],triangles:S.triangles[1],clusters:S.clusters[1]})}),this.staticPage=this.addPage(e),!this.staticPage)throw new Error("PJWorld: the world did not fit its own arenas")}}static async createAsync(t,e,r,s,i=2){const o=[...new Set(e.materials.map(l=>l.textureSet))],n=new $e(t,null,null,{...s,materials:s.materials??Math.max(e.materials.length,1),objects:s.objects??Math.max(e.objects.length,1),initialLayers:Math.max(s.initialLayers??4,o.length)});n.world=e;const a=new Map,c=(l,x)=>{let v=a.get(x);if(v||a.set(x,v=`#${a.size}`),n.layerOf(l,v)<0&&!n.setPicture(l,v,{image:x}))throw new Error(`PJWorld: a ${l} picture is ${x.width}x${x.height}, expected ${s.textureSize}`);return n.layerOf(l,v)},f=()=>new Promise(l=>{typeof requestAnimationFrame=="function"?requestAnimationFrame(()=>l()):setTimeout(l,0)});for(let l=0;l<o.length;l++){const x=o[l],v=r.get(x);if(!v)throw new Error(`PJWorld: texture set ${x} was not loaded`);n.setLayers.set(x,[c("base",v.base),c("normal",v.normal),c("rough",v.rough)]),(l+1)%i===0&&l+1<o.length&&await f()}if(J.forEach((l,x)=>{const v=Ee(e,l);v.clusters[1]&&n.newArena(x,{vertices:v.vertices[1],triangles:v.triangles[1],clusters:v.clusters[1]})}),n.staticPage=n.addPage(e),!n.staticPage)throw new Error("PJWorld: the world did not fit its own arenas");return n}get reversedDepth(){return!!this.opts.reversedDepth}get activeArenas(){let t=0;for(const e of this.arenas)e&&e.high&&t++;return t}get gpuBytes(){let t=this.objectBuffer.size,e=0;for(const r of this.arenas)r&&(t+=r.vertices.size+r.triangles.size+r.clusters.size);for(const r of this.arrays.values()){const[s,i]=de[r.format]??[1,4];e+=Math.round(r.names.length*(r.size/s)**2*i*(r.mips>1?4/3:1))}return{geometry:t,textures:e}}get arenaStats(){return this.arenas.flatMap(t=>t?[{cls:J[t.cls],clusters:t.c.used,vertices:t.v.used,triangles:t.t.used,of:t.size}]:[])}layerOf(t,e){return e?this.arrays.get(t)?.names.indexOf(e)??-1:-1}setPicture(t,e,r){const s=this.opts.fit?this.fitPicture(t,r,this.opts.fit):null;if(this.opts.fit&&!s)return!1;s&&this.dead.push(s);const i=s?{texture:s}:r,o=this.device,n="image"in i?i.image:null,a="texture"in i?i.texture:null,c=n?et.has(t)?"rgba8unorm-srgb":"rgba8unorm":a?a.format:i.format,f=n||a?Qt(o):null,l=n?n.width:a?a.width:0,x=f&&l%4===0?ft[c]:void 0,v=x??c,p=n||a?null:i.mips,g=n?n.width:a?a.width:p[0].width,y=n?Math.floor(Math.log2(g))+1:a?a.mipLevelCount:p.length;if(!de[v]||(n?n.height:a?a.height:p[0].height)!==g||!g||a&&(a.dimension!=="2d"||a.depthOrArrayLayers!==1))return!1;let b=this.arrays.get(t);if(b&&(b.format!==v||b.size!==g||b.mips!==y))return!1;const k=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.COPY_SRC|(de[v][0]===1?GPUTextureUsage.RENDER_ATTACHMENT:0),S=P=>o.createTexture({label:`pjworld-${t}`,size:[g,g,P],mipLevelCount:y,format:v,usage:k});b||(this.arrays.set(t,b={tex:S(Math.max(4,this.opts.initialLayers??4)),format:v,size:g,mips:y,names:[]}),this.texEpoch++);let B=b.names.indexOf(e);if(B<0){if(B=b.names.length,B>=b.tex.depthOrArrayLayers){const P=S(b.tex.depthOrArrayLayers*2),u=o.createCommandEncoder();for(let M=0;M<y;M++){const m=Math.max(de[v][0],g>>M);u.copyTextureToTexture({texture:b.tex,mipLevel:M},{texture:P,mipLevel:M},[m,m,b.tex.depthOrArrayLayers])}o.queue.submit([u.finish()]),this.dead.push(b.tex),b.tex=P,this.texEpoch++}b.names.push(e),this.materialsDirty=!0}if(x){let P=a;if(!P){const u=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT;P=f.scratch(g,g,y,c,u)??o.createTexture({label:"pjworld-packing",size:[g,g],mipLevelCount:y,format:c,usage:u}),o.queue.copyExternalImageToTexture({source:n,flipY:!!i.flipY},{texture:P},[g,g]),this.makeMips({tex:P,format:c,size:g,mips:y,names:[]},0)}f.pack(P,b.tex,B),a||f.recycle(P)}else if(a){const P=o.createCommandEncoder();for(let u=0;u<y;u++){const M=Math.max(de[v][0],g>>u);P.copyTextureToTexture({texture:a,mipLevel:u},{texture:b.tex,mipLevel:u,origin:[0,0,B]},[M,M,1])}o.queue.submit([P.finish()])}else if(n)o.queue.copyExternalImageToTexture({source:n,flipY:!!i.flipY},{texture:b.tex,origin:[0,0,B]},[g,g]),this.makeMips(b,B);else{const[P,u]=de[v];p.forEach((M,m)=>{const h=Math.ceil(M.width/P)*P,w=Math.ceil(M.height/P)*P;o.queue.writeTexture({texture:b.tex,mipLevel:m,origin:[0,0,B]},M.data,{bytesPerRow:h/P*u,rowsPerImage:w/P},[h,w,1])})}return!0}fitPicture(t,e,r){const s=this.device,i=et.has(t)?"rgba8unorm-srgb":"rgba8unorm",o=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.COPY_SRC|GPUTextureUsage.RENDER_ATTACHMENT,n=g=>Math.floor(Math.log2(g))+1;let a,c=!0;if("texture"in e)a=e.texture,c=!1;else if("image"in e){const g=e.image.width,y=e.image.height;if(!g||!y)return null;a=s.createTexture({label:"pjworld-fitting",size:[g,y],mipLevelCount:n(Math.max(g,y)),format:i,usage:o}),s.queue.copyExternalImageToTexture({source:e.image,flipY:!!e.flipY},{texture:a},[g,y]),this.makeMips({tex:a,format:i,size:Math.max(g,y),mips:a.mipLevelCount,names:[]},0)}else{const g=de[e.format],y=e.mips[0];if(!g||!y||y.width%g[0]||y.height%g[0])return null;a=s.createTexture({label:"pjworld-fitting",size:[y.width,y.height],mipLevelCount:e.mips.length,format:e.format,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST}),e.mips.forEach((b,k)=>{const S=Math.ceil(b.width/g[0])*g[0],B=Math.ceil(b.height/g[0])*g[0];s.queue.writeTexture({texture:a,mipLevel:k},b.data,{bytesPerRow:S/g[0]*g[1],rowsPerImage:B/g[0]},[S,B])})}const f=s.createTexture({label:"pjworld-fitted",size:[r,r],mipLevelCount:n(r),format:i,usage:o}),l=this.blitPipe(i),x=s.createCommandEncoder(),v=Math.min(a.mipLevelCount-1,Math.max(0,Math.floor(Math.log2(Math.max(a.width,a.height)/r)))),p=x.beginRenderPass({colorAttachments:[{view:f.createView({baseMipLevel:0,mipLevelCount:1}),loadOp:"clear",storeOp:"store"}]});return p.setPipeline(l),p.setBindGroup(0,s.createBindGroup({layout:l.getBindGroupLayout(0),entries:[{binding:0,resource:this.envSampler},{binding:1,resource:a.createView({dimension:"2d",baseMipLevel:v,mipLevelCount:1})}]})),p.draw(3),p.end(),s.queue.submit([x.finish()]),c&&this.dead.push(a),this.makeMips({tex:f,format:i,size:r,mips:f.mipLevelCount,names:[]},0),f}blitPipe(t){let e=this.mipPipes.get(t);if(e)return e;const r=this.device.createShaderModule({code:`@group(0) @binding(0) var s: sampler; @group(0) @binding(1) var t: texture_2d<f32>;
        struct O { @builtin(position) p: vec4f, @location(0) uv: vec2f };
        @vertex fn v(@builtin(vertex_index) i: u32) -> O { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: O; o.p = vec4f(q * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0); o.uv = q; return o; }
        @fragment fn f(i: O) -> @location(0) vec4f { return textureSample(t, s, i.uv); }`});return this.mipPipes.set(t,e=this.device.createRenderPipeline({layout:"auto",vertex:{module:r,entryPoint:"v"},fragment:{module:r,entryPoint:"f",targets:[{format:t}]}})),e}makeMips(t,e){const r=this.device,s=this.blitPipe(t.format),i=r.createSampler({minFilter:"linear",magFilter:"linear"}),o=r.createCommandEncoder(),n=a=>t.tex.createView({dimension:"2d",baseMipLevel:a,mipLevelCount:1,baseArrayLayer:e,arrayLayerCount:1});for(let a=1;a<t.mips;a++){const c=o.beginRenderPass({colorAttachments:[{view:n(a),loadOp:"clear",storeOp:"store"}]});c.setPipeline(s),c.setBindGroup(0,r.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:i},{binding:1,resource:n(a-1)}]})),c.draw(3),c.end()}r.queue.submit([o.finish()])}addMaterial(t){let e=this.materialIndex.get(t.id);if(e===void 0){if(this.materials.length>=this.materialCap)return-1;e=this.materials.length,this.materialIndex.set(t.id,e)}return this.materials[e]=t,this.materialsDirty=!0,e}writeMaterials(){const t=new Float32Array(this.materials.length*Ge),e=r=>r?1:0;this.materials.forEach((r,s)=>{const i=r.mesh,o=this.setLayers.get(r.textureSet)??[0,0,0],n=r.surface==="ground",a=(c,f)=>this.layerOf(n?c==="base"?"ground":c==="normal"?"groundN":c==="wallN"?"smallN":"small":c,f);t.set([...r.tint,r.normalScale,...r.reflectTint,i?0:o[2],...r.emissive,0,r.roughness,r.metalness,r.weather,e(r.patina),e(r.roofBallast),r.heritageLight,e(r.modernLight),0,1/r.tile[0],1/r.tile[1],i?a("base",i.base):o[0],i?a("normal",i.normal):o[1],...r.wall?[r.wall.size,...r.wall.units,r.wall.bond]:[0,0,0,0],...i?[a("rough",i.orm),a("height",i.height),i.parallax,0,...i.uvScale,...i.uvOffset,e(i.vertexColors),e(i.metalTrim),i.worldTile,e(i.lean),e(i.cityHeight),a("wallA",i.wallA),a("wallN",i.wallN),0]:[-1,-1,0,0,1,1,0,0,0,0,0,0,0,-1,-1,0]],s*Ge)}),this.device.queue.writeBuffer(this.materialBuffer,0,t),this.materialsDirty=!1}newArena(t,e){const r=this.device,s=(n,a)=>r.createBuffer({label:`pjworld-${n}-${J[t]}`,size:Math.max(256,a+3&-4),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC}),i={cls:t,size:e,v:new Se(e.vertices),t:new Se(e.triangles),c:new Se(e.clusters),vertices:s("vertices",e.vertices*le),triangles:s("triangles",e.triangles*4),clusters:s("clusters",e.clusters*ne),high:0,slots:new Map};let o=this.arenas.indexOf(null);return o<0&&(o=this.arenas.length),this.arenas[o]=i,this.bundles.clear(),o}addPage(t){const e=this.device,r=t.materials.map(o=>this.addMaterial(o)),s=this.objectRanges.take(t.objects.length);if(r.includes(-1)||s<0)return s>=0&&this.objectRanges.give(s,t.objects.length),null;t.objects.length&&e.queue.writeBuffer(this.objectBuffer,s*Re,It(t.objects));const i={name:t.name,triangles:t.triangleCount,clusters:t.clusterCount,runs:[],objects:[s,t.objects.length]};return J.forEach((o,n)=>{const a=Ee(t,o),[c,f]=a.clusters,[l,x]=a.vertices,[v,p]=a.triangles;if(!f)return;let g=-1,y=-1,b=-1,k=-1;const S=m=>{const h=this.arenas[m];return!h||h.cls!==n?!1:(y=h.c.take(f),b=h.v.take(x),k=h.t.take(p),y>=0&&b>=0&&k>=0?!0:(y>=0&&h.c.give(y,f),b>=0&&h.v.give(b,x),k>=0&&h.t.give(k,p),!1))};for(let m=0;m<this.arenas.length&&g<0;m++)S(m)&&(g=m);g<0&&(g=this.newArena(n,{vertices:Math.max(this.arenaSize.vertices,x),triangles:Math.max(this.arenaSize.triangles,p),clusters:Math.max(this.arenaSize.clusters,f)}),S(g));const B=this.arenas[g],P=new Uint8Array(t.clusters.slice(c*ne,(c+f)*ne)),u=new Uint32Array(P.buffer);for(let m=0;m<f;m++){const h=m*16;u[h+8]+=b-l,u[h+9]+=k-v,u[h+11]=r[u[h+11]],u[h+12]+=s,u[h+14]&ot&&u[h+13]!==nt&&(u[h+13]+=s)}e.queue.writeBuffer(B.vertices,b*le,t.vertices,l*le,x*le),e.queue.writeBuffer(B.triangles,k*4,t.triangles,v,p),e.queue.writeBuffer(B.clusters,y*ne,P);const M=B.high===0;B.high=B.c.high,M&&B.high>0&&this.bundles.clear(),i.runs.push({arena:g,clusters:[y,f],vertices:[b,x],triangles:[k,p],data:P})}),this.live.add(i),this.pages.held++,this.pages.added++,i}removePage(t){for(const e of t.runs){const r=this.arenas[e.arena];if(!r)continue;this.device.queue.writeBuffer(r.clusters,e.clusters[0]*ne,new Uint8Array(e.clusters[1]*ne)),r.c.give(...e.clusters),r.v.give(...e.vertices),r.t.give(...e.triangles);const s=r.high>0;r.high=r.c.high,s&&r.high===0&&this.bundles.clear(),this.emptied(e.arena)}t.runs=[],this.objectRanges.give(...t.objects),t.objects=[0,0],this.live.delete(t)&&(this.pages.held--,this.pages.removed++)}emptied(t){const e=this.arenas[t];if(!(!e||e.c.used)&&(e.high=0,!!this.arenas.some((r,s)=>r&&s!==t&&r.cls===e.cls))){this.dead.push(e.vertices,e.triangles,e.clusters);for(const r of e.slots.values())this.dead.push(r.uniform,r.args,r.visible,r.masks,r.offsets);this.arenas[t]=null,this.bundles.clear(),this.pages.arenasFreed++}}compact(t=48<<20){const e=this.device;let r=0;for(let s=0;s<J.length&&r<t;s++){const i=this.arenas.map((l,x)=>({a:l,i:x})).filter(l=>!!l.a&&l.a.cls===s);if(i.length<2)continue;const o=i.reduce((l,x)=>x.a.v.used<l.a.v.used?x:l),n=i.filter(l=>l!==o).sort((l,x)=>x.a.v.used-l.a.v.used),a=(l,x)=>n.reduce((v,p)=>v+p.a.size[x]-p.a[l].used,0)>=o.a[l].used+o.a.size[x]*.1;if(!a("v","vertices")||!a("t","triangles")||!a("c","clusters"))continue;const c=[];let f=null;for(const l of this.live)for(const x of l.runs){if(x.arena!==o.i||r>=t)continue;const[v,p]=x.clusters,[g,y]=x.vertices,[b,k]=x.triangles;let S=null,B=-1,P=-1,u=-1;for(const M of n){if(B=M.a.c.take(p),P=M.a.v.take(y),u=M.a.t.take(k),B>=0&&P>=0&&u>=0){S=M;break}B>=0&&M.a.c.give(B,p),P>=0&&M.a.v.give(P,y),u>=0&&M.a.t.give(u,k)}S&&(f||(f=e.createCommandEncoder({label:"pjworld-compact"})),f.copyBufferToBuffer(o.a.vertices,g*le,S.a.vertices,P*le,y*le),f.copyBufferToBuffer(o.a.triangles,b*4,S.a.triangles,u*4,k*4),c.push({r:x,to:S,c0:v,cN:p,v0:g,vN:y,t0:b,tN:k,nc:B,nv:P,nt:u}),r+=y*le+k*4,this.pages.moved++)}f&&e.queue.submit([f.finish()]);for(const l of c){const x=new Uint32Array(l.r.data.buffer,l.r.data.byteOffset,l.cN*16);for(let p=0;p<l.cN;p++)x[p*16+8]+=l.nv-l.v0,x[p*16+9]+=l.nt-l.t0;e.queue.writeBuffer(l.to.a.clusters,l.nc*ne,l.r.data),e.queue.writeBuffer(o.a.clusters,l.c0*ne,new Uint8Array(l.cN*ne)),o.a.c.give(l.c0,l.cN),o.a.v.give(l.v0,l.vN),o.a.t.give(l.t0,l.tN);const v=l.to.a.high===0;l.to.a.high=l.to.a.c.high,v&&l.to.a.high>0&&this.bundles.clear(),l.r.arena=l.to.i,l.r.clusters=[l.nc,l.cN],l.r.vertices=[l.nv,l.vN],l.r.triangles=[l.nt,l.tN]}if(c.length){const l=o.a.high>0;o.a.high=o.a.c.high,l&&o.a.high===0&&this.bundles.clear()}this.emptied(o.i)}return r}slot(t,e){let r=t.slots.get(e);if(r)return r;const s=this.device,i=GPUBufferUsage.STORAGE,o=t.size.clusters,n=Math.ceil(o/32)*4,a=(g,y,b)=>s.createBuffer({label:`pjworld-view-${g}`,size:Math.max(y,16),usage:b}),c=a("uniform",tt,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),f=a("args",16,i|GPUBufferUsage.INDIRECT|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC),l=a("visible",o*4,i|GPUBufferUsage.COPY_SRC),x=a("masks",n,i),v=a("offsets",n,i);s.queue.writeBuffer(f,0,new Uint32Array([qe*3,0,0,0]));const p=(g,y)=>s.createBindGroup({layout:g,entries:y.map((b,k)=>({binding:k,resource:{buffer:b}}))});return r={uniform:c,args:f,visible:l,masks:x,offsets:v,cull:p(this.cullLayout,[c,t.clusters,this.objectBuffer,x,v,l,f]),draw:p(this.viewLayout,[c,t.clusters,t.vertices,t.triangles,l])},t.slots.set(e,r),r}setScene(t){const e=this.sceneData,r=t.shadow,s=t.environment&&t.environment.intensity>0?t.environment:void 0,i=t.gi,o=i?.horizon,n=t.headlight,a=t.fog;r&&e.set(r.matrix,0),e[16]=t.sunDirection[0],e[17]=t.sunDirection[1],e[18]=t.sunDirection[2],e[19]=r?.intensity??0,e[20]=t.sunColor[0],e[21]=t.sunColor[1],e[22]=t.sunColor[2],e[23]=r?.bias??0,e[24]=t.sky[0],e[25]=t.sky[1],e[26]=t.sky[2],e[27]=r?.normalBias??0,e[28]=t.ground[0],e[29]=t.ground[1],e[30]=t.ground[2],e[31]=r?r.radius/r.map.width:0,e[32]=t.night,e[33]=t.wet,e[34]=t.overcast,e[35]=0;const c=t.sunTint;e[36]=c?c[0]:1,e[37]=c?c[1]:.95,e[38]=c?c[2]:.86,e[39]=0,s?(e[40]=s.intensity,e[41]=1/(3*Math.max(s.map.height/4,112)),e[42]=1/s.map.height,e[43]=Math.log2(s.map.height)-2):(e[40]=0,e[41]=1,e[42]=1,e[43]=0);const f=i?.upper,l=i?.lower,x=o?.color,v=o?.direction,p=n?.position,g=n?.direction,y=a?.color;e[44]=f?f[0]:0,e[45]=f?f[1]:0,e[46]=f?f[2]:0,e[47]=i?.interiorMix??0,e[48]=l?l[0]:0,e[49]=l?l[1]:0,e[50]=l?l[2]:0,e[51]=o?.weight??1,e[52]=x?x[0]:0,e[53]=x?x[1]:0,e[54]=x?x[2]:0,e[55]=o?1:0,e[56]=v?v[0]:0,e[57]=v?v[1]:0,e[58]=v?v[2]:0,e[59]=0,e[60]=p?p[0]:0,e[61]=p?p[1]:0,e[62]=p?p[2]:0,e[63]=n?.power??0,e[64]=g?g[0]:0,e[65]=g?g[1]:0,e[66]=g?g[2]:0,e[67]=0,e[68]=y?y[0]:0,e[69]=y?y[1]:0,e[70]=y?y[2]:0,e[71]=a?.near??0,e[72]=a&&a.far>a.near?a.far:0,e[74]=0,e[75]=0;const b=r?.far;b?(e.set(b.matrix,76),e[92]=b.breaks[0],e[93]=b.breaks[1],e[94]=b.breaks[2],e[95]=b.breaks[3],e[96]=1,e[97]=b.cameraNear,e[98]=b.depth,e[99]=r.soft?1:0,e[100]=b.bias,e[101]=b.normalBias,e[102]=b.radius/b.map.width,e[103]=r.sunWidth??0):(e[96]=0,e[99]=r?.soft?1:0);const k=s?.turn,S=t.points,B=Math.min(S?.length??0,De);for(let C=0;C<3;C++)for(let E=0;E<3;E++)e[104+C*4+E]=k?k[C*3+E]:C===E?1:0;e[73]=B;for(let C=0;C<B;C++){const E=S[C],D=116+C*8;e[D]=E.position[0],e[D+1]=E.position[1],e[D+2]=E.position[2],e[D+3]=E.distance,e[D+4]=E.color[0],e[D+5]=E.color[1],e[D+6]=E.color[2],e[D+7]=E.decay}t.air&&e.set(t.air,212),t.clouds?e.set(t.clouds,276):e[279]=0,this.device.queue.writeBuffer(this.sceneBuffer,0,e),this.materialsDirty&&this.writeMaterials();const P=r?.map??this.noShadow,u=b?.map??this.noShadow,M=s?.map??this.noEnv,m=t.nightLight??this.noNight,h=t.lampLists??this.noLamps;if(this.sceneGroup?.map===P&&this.sceneGroup.map2===u&&this.sceneGroup.env===M&&this.sceneGroup.night===m&&this.sceneGroup.lamps===h&&this.sceneGroup.epoch===this.texEpoch)return;const w=fr.map(C=>(this.arrays.get(C)?.tex??this.noArray).createView({dimension:"2d-array"})),z=[{buffer:this.sceneBuffer},{buffer:this.materialBuffer},this.sampler,w[0],w[1],w[2],this.compare,P.createView(),this.envSampler,M.createView(),w[3],w[4],w[5],u.createView(),w[6],w[7],w[8],w[9],{buffer:m},h.createView()];this.sceneResources=z,this.sceneGroup={map:P,map2:u,env:M,night:m,lamps:h,epoch:this.texEpoch,group:this.device.createBindGroup({layout:this.sceneLayout,entries:z.map((C,E)=>({binding:E,resource:C}))})}}viewUniform(t){for(const e of this.arenas){const r=e?.slots.get(t);if(e?.high&&r)return r.uniform}}materialNumber(t){return this.materialIndex.get(t)??-1}cullInto(t,e,r,s=null){for(const c of this.dead.splice(0))c.destroy();let i=!1;for(const c of this.arenas)if(c&&c.high){i=!0;break}if(!i)return s;const o=this.viewFloats,n=r.range?.eye??r.camera,a=r.axes;o.set(r.viewProj,0),tr(r.viewProj,o,16),o[40]=r.camera[0],o[41]=r.camera[1],o[42]=r.camera[2],o[43]=r.direction?1:0,o[44]=r.pixelScale,o[45]=r.maxErrorPx,o[46]=r.shadow?1:0,o[47]=0,o[48]=a[0],o[49]=a[1],o[50]=a[2],o[51]=0,o[52]=a[3],o[53]=a[4],o[54]=a[5],o[55]=0,o[56]=a[6],o[57]=a[7],o[58]=a[8],o[59]=0,o[60]=n[0],o[61]=n[1],o[62]=n[2],o[63]=r.range?.view??0,o.set(r.motion?.now??r.viewProj,64),o.set(r.motion?.prev??r.viewProj,80),o[96]=r.range?.shadow??0;for(const c of this.arenas){if(!c||!c.high)continue;const f=this.slot(c,e);o[47]=c.high,this.device.queue.writeBuffer(f.uniform,0,this.viewData),s||(s=t.beginComputePass({label:"pjworld-cull"}));const l=Math.ceil(c.high/2048);s.setBindGroup(0,f.cull),s.setPipeline(this.cullPipes[0]),s.dispatchWorkgroups(l),s.setPipeline(this.cullPipes[1]),s.dispatchWorkgroups(1),s.setPipeline(this.cullPipes[2]),s.dispatchWorkgroups(l)}return s}cull(t,e){let r=!1;for(const o of this.arenas)if(o&&o.high){r=!0;break}if(!r){for(const o of this.dead.splice(0))o.destroy();return}const s=this.device.createCommandEncoder({label:"pjworld-cull"}),i=this.cullInto(s,t,e,null);i&&(i.end(),this.device.queue.submit([s.finish()]))}draw(t,e,r,s){const i=s?null:this.sceneGroup?.group??null;if(!s&&!i){for(const a of this.arenas)if(a&&a.high)throw new Error("PJWorld: draw() before setScene()");return 0}if(!r.remembered&&typeof this.device.createRenderBundleEncoder=="function"&&typeof t.executeBundles=="function"){const a=r.layers?r.layers.join():"",c=`${s?1:0}|${r.colorFormats}|${r.depthFormat}|${r.samples}|${a}|${r.depthDone?1:0}`;let f=this.bundles.get(e);const l=f?.get(c);if(l&&l.scene===i)return l.bundle&&t.executeBundles([l.bundle]),l.count;let x=0;for(const y of this.arenas)y&&y.high&&x++;if(!x)return f||this.bundles.set(e,f=new Map),f.set(c,{scene:i,bundle:null,count:0}),0;const v=this.device.createRenderBundleEncoder({colorFormats:r.colorFormats,depthStencilFormat:r.depthFormat,sampleCount:r.samples});let p=0;for(const y of this.arenas){if(!y||!y.high)continue;const b=y.slots.get(e);if(!b)throw new Error("PJWorld: draw() before cull() for this view");!p&&!s&&v.setBindGroup(1,i),v.setBindGroup(0,b.draw),v.setPipeline(this.pipeline(y.cls,r,s)),v.drawIndirect(b.args,0),p++}const g=v.finish();return f||this.bundles.set(e,f=new Map),f.set(c,{scene:i,bundle:g,count:p}),t.executeBundles([g]),p}let n=0;for(const a of this.arenas){if(!a||!a.high)continue;const c=a.slots.get(e);if(!c)throw new Error("PJWorld: draw() before cull() for this view");!n&&!s&&t.setBindGroup(1,i),t.setBindGroup(0,c.draw),t.setPipeline(this.pipeline(a.cls,r,s)),t.drawIndirect(c.args,0),n++}return n}drawDepth(t,e,r,s=1,i=!1,o=[]){let n=0;for(const a of this.arenas){const c=a&&J[a.cls];if(!a||!a.high||c==="paint"||c==="line")continue;const f=a.slots.get(e);if(!f)throw new Error("PJWorld: drawDepth() before cull() for this view");const l=c==="ground"||c==="mappedBoth"?"none":"back",x=i&&c==="charted"?1:0,v=`d|${l}|${x}|${i}|${r}|${s}|${o}`;let p=this.pipelines.get(v);p||this.pipelines.set(v,p=this.device.createRenderPipeline({label:"pjworld-depth",layout:this.device.createPipelineLayout({bindGroupLayouts:[this.viewLayout]}),vertex:{module:this.modules.shadow,entryPoint:"vs"},fragment:i?{module:this.modules.shadow,entryPoint:"ids",constants:{IDS:x},targets:[{format:"r32uint"}]}:o.length?{module:this.modules.shadow,entryPoint:"fs",targets:o.map(g=>({format:g,writeMask:0}))}:void 0,primitive:{topology:"triangle-list",cullMode:l},depthStencil:{format:r,depthWriteEnabled:!0,depthCompare:this.opts.reversedDepth?"greater-equal":"less-equal"},multisample:{count:s}})),t.setPipeline(p),t.setBindGroup(0,f.draw),t.drawIndirect(f.args,0),n++}return n}pipeline(t,e,r){const s=e.colorFormats.map((g,y)=>e.layers?.[y]??(y?"none":"color")),i=s.join(),o=J[t],n=o==="line",a=!r&&o==="paint",c=o==="mappedBoth",f=`${r?n?"sl":c?"sb":"s":t}|${e.colorFormats}|${e.depthFormat}|${e.samples}|${i}|${e.depthDone?1:0}${e.remembered&&o==="charted"?"r":""}`;let l=this.pipelines.get(f);if(l)return l;let x=this.modules.surface.get(i);!r&&!x&&this.modules.surface.set(i,x=this.device.createShaderModule({label:`pjworld-surface(${i})`,code:ht(s,this.opts.air??dt)}));const v=r?this.modules.shadow:x,p=r?{PER:n?2:3}:{CLASS:o==="charted"?0:t,PER:n?2:3};return l=this.device.createRenderPipeline({label:`pjworld-${r?"shadow":J[t]}`,layout:this.device.createPipelineLayout({bindGroupLayouts:r?[this.viewLayout]:[this.viewLayout,this.sceneLayout]}),vertex:{module:v,entryPoint:"vs",constants:p},fragment:e.colorFormats.length?{module:v,entryPoint:"fs",constants:p,targets:e.colorFormats.map((g,y)=>({format:g,writeMask:r||s[y]==="none"?0:GPUColorWrite.ALL}))}:void 0,primitive:{topology:n?"line-list":"triangle-list",frontFace:"ccw",cullMode:o==="ground"||n||c?"none":r?"front":"back"},depthStencil:{format:e.depthFormat,depthWriteEnabled:!a&&(!e.depthDone||n),depthCompare:this.opts.reversedDepth?"greater-equal":"less-equal",...e.remembered&&o==="charted"?{stencilFront:{compare:"not-equal"},stencilBack:{compare:"not-equal"}}:{},...a?{depthBias:this.opts.reversedDepth?4:-4,depthBiasSlopeScale:this.opts.reversedDepth?4:-4}:{}},multisample:{count:e.samples}}),this.pipelines.set(f,l),l}async readVisible(t){const e=this.device,r=[];for(const s of this.staticPage?.runs??[]){const i=this.arenas[s.arena],o=i?.slots.get(t);if(!i||!o)continue;const n=e.createBuffer({size:16+o.visible.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),a=e.createCommandEncoder();a.copyBufferToBuffer(o.args,0,n,0,16),a.copyBufferToBuffer(o.visible,0,n,16,o.visible.size),e.queue.submit([a.finish()]),await n.mapAsync(GPUMapMode.READ);const c=new Uint32Array(n.getMappedRange().slice(0));n.destroy();const f=(this.world.classRanges[J[i.cls]]?.[0]??0)-s.clusters[0];for(let l=0;l<c[1];l++)r.push(c[4+l]+f)}return r}dispose(){for(const t of this.arenas)if(t){for(const e of t.slots.values())for(const r of[e.uniform,e.args,e.visible,e.masks,e.offsets])r.destroy();t.vertices.destroy(),t.triangles.destroy(),t.clusters.destroy()}for(const t of[...this.dead.splice(0),this.sceneBuffer,this.objectBuffer,this.materialBuffer,this.noShadow,this.noEnv,this.noNight,this.noArray,this.noLamps,...[...this.arrays.values()].map(e=>e.tex)])t.destroy();this.arenas=[],this.arrays.clear(),this.bundles.clear()}}const dr=new WeakMap;function hr(d){const t=d.backend;if(!t.isWebGPUBackend||!t.device)throw new Error("PJWorld needs an initialised WebGPU backend");return t.device}function pr(d,t,e){const r=d,s=r.backend;if(r.logarithmicDepthBuffer)throw new Error("PJWorld: logarithmic depth is not supported");const i=!!r.reversedDepthBuffer;if(i!==t.reversedDepth)throw new Error(`PJWorld: the game's depth is ${i?"":"not "}reversed; make the PJWorldRenderer with reversedDepth: ${i}`);const o=new xt;o.setAttribute("position",new vt(new Float32Array(9),3));const n=new bt(o,new yt);n.name="pjworld",n.frustumCulled=!1,n.castShadow=!0,n.renderOrder=1e6;const a={object:n,atmosphere:{night:0,wet:0,overcast:0},maxErrorPx:1,stats:{draws:0,views:0},range:null,gi:void 0,headlight:void 0,prepareEnvironment(T){f.has(T)||T.isPMREMTexture||f.set(T,Nt(d,T))}},c=new Float32Array(8),f=new WeakMap,l=new Me,x=new Float32Array(9),v={output:"color",normal:"normal",metalrough:"metalRough",velocity:"velocity"},p=new WeakMap,g=new Me,y=new Me,b=new ye,k=new ye,S=new ye,B=new ye,P=new wt,u=new Float32Array(9),M=[0,0,0],m=[0,0,0],h=[0,0,0],w={eye:h,view:0,shadow:0},z={viewProj:y.elements,camera:M,shadow:!1,axes:u,pixelScale:1,maxErrorPx:1},C=[0,1,0],E=[1,1,1],D=[0,0,0],Z=[0,0,0],re=[0,0,0],I=[0,0,0,0],q=Array.from({length:De},()=>({position:[0,0,0],color:[0,0,0],distance:0,decay:2})),O=[],K=[],R=T=>{const U=l.makeRotationFromEuler(T).transpose().elements;for(let G=0;G<3;G++)for(let _=0;_<3;_++)x[G*3+_]=U[G*4+_];return x},F=T=>{const U=T.environment,G=U&&(f.get(U)??U),_=T.environmentIntensity;if(!G||!G.isPMREMTexture||!(_>0))return;const N=s.get(G).texture;return N&&N.dimension==="2d"&&N.height>=64?{map:N,intensity:_,turn:R(T.environmentRotation)}:void 0},j=(T,U,G)=>{const _=T.isOrthographicCamera===!0;y.multiplyMatrices(T.projectionMatrix,T.matrixWorldInverse);const N=T.matrixWorld.elements;u[0]=N[0],u[1]=N[1],u[2]=N[2],u[3]=N[4],u[4]=N[5],u[5]=N[6],u[6]=N[8],u[7]=N[9],u[8]=N[10],b.setFromMatrixPosition(T.matrixWorld),M[0]=b.x,M[1]=b.y,M[2]=b.z,_&&(k.set(-N[8],-N[9],-N[10]).normalize(),m[0]=k.x,m[1]=k.y,m[2]=k.z);let X;if(!G){g.copy(T.projectionMatrix);const ee=g.elements;_?(ee[12]=0,ee[13]=0):(ee[8]=0,ee[9]=0),g.multiply(T.matrixWorldInverse);const L=r.info?.frame??0;let $=p.get(T);$?$.frame!==L?($.prev.set($.now),$.now.set(g.elements),$.frame=L):$.now.set(g.elements):p.set(T,$={frame:L,now:new Float32Array(g.elements),prev:new Float32Array(g.elements)}),X=$}const W=a.range;return W?(h[0]=W.eye.x,h[1]=W.eye.y,h[2]=W.eye.z,w.view=W.view,w.shadow=W.shadow,z.range=w):z.range=void 0,z.motion=X,z.viewProj=y.elements,z.direction=_?m:void 0,z.shadow=G,z.pixelScale=T.projectionMatrix.elements[5]*U/2,z.maxErrorPx=a.maxErrorPx,z},Q={host:a,world:t,group:null,cullInto:(T,U,G,_,N)=>t.cullInto(T,G,j(G,_,N),U)};return dr.set(a,Q),n.onAfterRender=(T,U,G)=>{const _=r._currentRenderContext,N=_&&s.get(_),X=N?.currentPass;if(!_||!N||!X)return;const W=U.overrideMaterial?.isShadowPassMaterial===!0;if(!W&&U.overrideMaterial)return;r.getDrawingBufferSize(P);const ee=_.height||P.y,L=s.utils;let $;if(!W){const H=_.textures??[];K.length=H.length;for(let Y=0;Y<H.length;Y++)K[Y]=v[H[Y]?.name??""]??(Y?"none":"color");$=K}const V={colorFormats:L.getCurrentColorFormats(_),depthFormat:L.getCurrentDepthStencilFormat(_),samples:L.getSampleCountRenderContext(_),layers:$},oe=Q.group?.begin(Q,X,_,G,U,V,W,ee)??null;if(oe?.depthHosts.has(Q)&&(V.depthDone=!0),oe?.culled.has(Q)||t.cull(G,j(G,ee,W)),!W){const{sun:H,hemi:Y}=e,ge=H.shadow;S.setFromMatrixPosition(H.matrixWorld).sub(k.setFromMatrixPosition(H.target.matrixWorld)).normalize(),C[0]=S.x,C[1]=S.y,C[2]=S.z;const he=H.visible?H.intensity:0;E[0]=H.color.r*he,E[1]=H.color.g*he,E[2]=H.color.b*he;const pt=H.castShadow&&r.shadowMap.enabled,Ce=ce=>pt&&ce?.map?.depthTexture?s.get(ce.map.depthTexture).texture:void 0,xe=ge.shadowNode,We=xe?.lights?.[0]?.shadow,ve=xe?.lights?.[1]?.shadow,Oe=Ce(We),Ie=Ce(ve),se=Oe&&Ie&&xe.camera&&xe._cascades?.length>=2?xe:void 0,je=se?Oe:Ce(ge),be=se?We:ge,Pe=i?-1:1,gt=r.shadowMap.type===St,ue=a.ambient?.visible?a.ambient:void 0,pe=Y.visible?Y.intensity:0;if(D[0]=Y.color.r*pe,D[1]=Y.color.g*pe,D[2]=Y.color.b*pe,Z[0]=Y.groundColor.r*pe,Z[1]=Y.groundColor.g*pe,Z[2]=Y.groundColor.b*pe,ue){const ce=ue.color.r*ue.intensity,te=ue.color.g*ue.intensity,ae=ue.color.b*ue.intensity;D[0]+=ce,D[1]+=te,D[2]+=ae,Z[0]+=ce,Z[1]+=te,Z[2]+=ae}O.length=0;const Ae=a.points;if(Ae)for(let ce=0;ce<Ae.length&&O.length<De;ce++){const te=Ae[ce];if(!te.visible||!(te.intensity>0))continue;const ae=q[O.length];B.setFromMatrixPosition(te.matrixWorld),ae.position[0]=B.x,ae.position[1]=B.y,ae.position[2]=B.z,ae.color[0]=te.color.r*te.intensity,ae.color[1]=te.color.g*te.intensity,ae.color[2]=te.color.b*te.intensity,ae.distance=te.distance,ae.decay=te.decay,O.push(ae)}const fe=!a.air&&U.fog?.isFog?U.fog:null;fe&&(re[0]=fe.color.r,re[1]=fe.color.g,re[2]=fe.color.b),se&&(I[0]=se._cascades[0].x,I[1]=se._cascades[0].y,I[2]=se._cascades[1].x,I[3]=se._cascades[1].y),t.setScene({sunDirection:C,sunColor:E,sky:D,ground:Z,points:O,air:a.air,clouds:H.userData.cloudShade?sr(H.userData.cloudShade,c):void 0,night:a.atmosphere.night,wet:a.atmosphere.wet,overcast:a.atmosphere.overcast,sunTint:a.atmosphere.sunTint,environment:F(U),gi:a.gi,headlight:a.headlight,nightLight:a.nightLight,lampLists:oe&&oe.night===a.nightLight?oe.lamps:void 0,fog:fe?{color:re,near:fe.near,far:fe.far}:void 0,shadow:je&&{map:je,matrix:be.matrix.elements,soft:gt,bias:be.bias*Pe,normalBias:be.normalBias,radius:be.radius,intensity:be.intensity,sunWidth:se?.sunWidth?se.sunWidth*Pe:0,far:se&&{map:Ie,matrix:ve.matrix.elements,bias:ve.bias*Pe,normalBias:ve.normalBias,radius:ve.radius,cameraNear:se.camera.near,depth:Math.min(se.maxFar,se.camera.far),breaks:I}}})}a.stats.draws+=t.draw(X,G,V,W),a.stats.views++,N.currentSets={attributes:{},bindingGroups:[],pipeline:null,index:null},s.pipelineUtils?._activePipelines?.delete(X)},a}const Ne=1<<30,gr=["colorNode","normalNode","roughnessNode","metalnessNode","aoNode","emissiveNode","opacityNode","positionNode","outputNode","fragmentNode","vertexNode","mrtNode","envNode","lightsNode","backdropNode","receivedShadowPositionNode","castShadowPositionNode","castShadowNode","receivedShadowNode","depthNode","alphaTestNode","maskNode","geometryNode"],xr=["emissiveMap","alphaMap","envMap","bumpMap","displacementMap","lightMap"],st=(d,t)=>[t.r,t.g,t.b,d.roughness,d.metalness,d.emissive.r,d.emissive.g,d.emissive.b,d.emissiveIntensity].join();function vr(d){const t=d,e=t.material,r=d.geometry;if(!e||Array.isArray(e))return"several materials";if(t.isSkinnedMesh||t.isBatchedMesh||r?.morphAttributes?.position?.length)return"moves by itself";if(!e.isMeshStandardMaterial&&!e.isMeshStandardNodeMaterial)return"another kind of material";if(e.isMeshPhysicalMaterial||e.isMeshPhysicalNodeMaterial)return"physical material";if(e.transparent||e.alphaTest>0||e.alphaHash||e.opacity<1)return"see-through";const s=Rt(e);if(!s&&gr.some(S=>e[S]))return"written in nodes";if(xr.some(S=>e[S]))return"a picture this renderer has no place for";if(e.flatShading||e.wireframe||e.polygonOffset||!e.depthWrite||!e.depthTest||!e.colorWrite||e.side===kt||e.fog===!1||e.clippingPlanes?.length||e.blending!==zt)return"special drawing state";if(!d.receiveShadow)return"takes no shadows";if(d.renderOrder)return"drawn in its own order";if(d.customDepthMaterial||d.customShadowMaterial)return"its own shadow";if(!r?.getAttribute("position")||!r.getAttribute("normal")||r.groups.length)return"geometry";if(!d.userData.drawRangeCulls&&(r.drawRange.start!==0||r.drawRange.count!==1/0||d.onBeforeRender!==Mt.prototype.onBeforeRender))return"changes as it is drawn";const i=s?s.map:e.map,o=s?s.normalMap:e.normalMap,n=s?s.ormMap:e.roughnessMap??e.metalnessMap??e.aoMap;if(!s&&n&&(e.roughnessMap!==n||e.metalnessMap!==n||e.aoMap&&e.aoMap!==n))return"separate roughness and metalness pictures";if(!s&&e.normalMap&&(e.normalMapType!==Tt||e.normalScale.x!==e.normalScale.y||r.getAttribute("tangent")))return"normal picture of another kind";const a=[i,o,n].filter(S=>!!S),c=a[0];if(i&&i.colorSpace!==at)return"colour picture not in sRGB";let f=!1;for(const S of a){if(S.channel||S.rotation||!S.repeat.equals(c.repeat)||!S.offset.equals(c.offset)||S.isVideoTexture||S.isRenderTargetTexture||S.wrapS===Ve||S.wrapT===Ve||S.magFilter===Ct)return"picture laid out in its own way";(S.wrapS!==He||S.wrapT!==He)&&(f=!0)}if(c&&!r.getAttribute("uv"))return"geometry";const l=!!e.vertexColors&&!!r.getAttribute("color")||!!t.instanceColor,x=e.side===Pt,v=s?.color??e.color,p=S=>S?S.uuid:"",g=`${e.uuid}|${l?"c":""}`,y=s?s.normalScale??1:e.normalScale?.x??1,b={id:g,surface:x?"mappedBoth":"mapped",textureSet:"",tile:[1,1],wall:null,tint:[v.r,v.g,v.b],reflectTint:[1,1,1],emissive:[e.emissive.r*e.emissiveIntensity,e.emissive.g*e.emissiveIntensity,e.emissive.b*e.emissiveIntensity],roughness:e.roughness,metalness:e.metalness,normalScale:y,weather:0,patina:!1,roofBallast:!1,heritageLight:0,modernLight:!1,mesh:{base:p(i),normal:p(o),orm:p(n),height:"",wallA:"",wallN:"",uvScale:c?[c.repeat.x,c.repeat.y]:[1,1],uvOffset:c?[c.offset.x,c.offset.y]:[0,0],worldTile:0,vertexColors:l,metalTrim:!1,lean:!1,cityHeight:!1,parallax:s?s.aoIntensity??0:e.aoMap?e.aoMapIntensity:0}},k=[];return i&&k.push({kind:"base",name:i.uuid,texture:i}),o&&k.push({kind:"normal",name:o.uuid,texture:o}),n&&k.push({kind:"rough",name:n.uuid,texture:n}),{id:g,material:b,pictures:k,source:e,tint:v,clamped:f}}const ke=(d,t)=>{const e=d;if(!d.isInterleavedBufferAttribute&&e.array instanceof Float32Array&&d.itemSize===t)return e.array;const r=new Float32Array(d.count*t),s=[i=>d.getX(i),i=>d.getY(i),i=>d.getZ(i)];for(let i=0;i<d.count;i++)for(let o=0;o<t;o++)r[i*t+o]=s[o](i);return r},br=new Map([[At,["bc7-rgba-unorm","bc7-rgba-unorm-srgb"]],[Bt,["astc-4x4-unorm","astc-4x4-unorm-srgb"]],[Et,["etc2-rgba8unorm","etc2-rgba8unorm-srgb"]],[Lt,["bc3-rgba-unorm","bc3-rgba-unorm-srgb"]]]);function Mr(d){const t=d.renderer.backend,e=new $e(hr(d.renderer),null,null,{textureSize:d.pictureSize??1024,fit:d.pictureSize??1024,anisotropy:d.anisotropy??8,objects:8192,materials:512,arena:{vertices:4e5,triangles:4e5,clusters:12e3},reversedDepth:!!d.renderer.reversedDepthBuffer,air:d.air?.wgsl}),r=pr(d.renderer,e,{sun:d.sun,hemi:d.hemi});r.object.name="plajah-scenery",r.ambient=d.ambient,r.points=d.points,r.air=d.air?.numbers,d.scene.add(r.object);let s=null;try{s=new jt}catch(m){console.warn("[plajah] no build workers: clustering on the game thread",m)}const i={taken:0,waiting:0,givenBack:0,refused:{},triangles:0,clusters:0,pictures:0,lastGivenBack:""},o=[],n=new WeakSet,a=new Map,c=new Set,f=new Set,l=new Me;let x=!1,v=!0,p=0,g=0,y=0;Dt.then(()=>{x=!0});const b=m=>{const h=m,w=m.colorSpace===at;if(h.isCompressedTexture){const E=br.get(m.format),D=h.mipmaps;if(E&&D?.length&&D.every(Z=>Z.data))return{format:E[w?1:0],mips:D}}const z=m.image;if(typeof ImageBitmap<"u"&&z instanceof ImageBitmap&&z.width)return{image:z,flipY:m.flipY};if(typeof HTMLCanvasElement<"u"&&z instanceof HTMLCanvasElement)return{image:z,flipY:m.flipY};if(typeof HTMLImageElement<"u"&&z instanceof HTMLImageElement){if(z.complete&&z.naturalWidth)return{image:z,flipY:m.flipY};if(!z.complete)return null}const C=t.get(m)?.texture;return C&&C.dimension==="2d"&&C.depthOrArrayLayers===1&&C.width>1?{texture:C}:z?!1:null},k=(m,h)=>{n.add(m),i.refused[h]=(i.refused[h]??0)+1},S=m=>{for(let h=m;h;h=h.parent){if(!h.visible)return!1;if(h===d.scene)return!0}return!1},B=m=>{const h=vr(m);if(typeof h=="string")return k(m,h),!0;const w=m.geometry,z=m,C=w.getAttribute("uv");if(h.clamped&&C){for(let T=0;T<C.count;T++)if(C.getX(T)<-.001||C.getX(T)>1.001||C.getY(T)<-.001||C.getY(T)>1.001)return k(m,"picture that ends at its edges"),!0}let E=a.get(h.id);if(!E){for(const T of h.pictures){if(c.has(T.kind+T.name))continue;const U=b(T.texture);if(U===null)return!1;if(U===!1||!e.setPicture(T.kind,T.name,U))return k(m,"picture in an unknown form"),!0;c.add(T.kind+T.name),i.pictures++}a.set(h.id,E={...h,values:st(h.source,h.tint)})}n.add(m);const D=`${w.uuid}|${E.material.mesh.vertexColors?"c":""}`,Z=w.getAttribute("position").count,re=E.material.mesh.vertexColors,I=()=>{const T=E.source.vertexColors?w.getAttribute("color"):void 0;return{key:D,positions:ke(w.getAttribute("position"),3),normals:ke(w.getAttribute("normal"),3),uvs:C?ke(C,2):void 0,colors:re&&T?ke(T,3):void 0,indices:w.index?Uint32Array.from(w.index.array):Uint32Array.from({length:Z},(U,G)=>G)}},q=m.matrixWorld,O=q.determinant()<0,K=[];if(z.isInstancedMesh)for(let T=0;T<z.count;T++){z.getMatrixAt(T,l);const U=z.instanceColor;K.push({key:D,matrix:new Float32Array(l.premultiply(q).elements),mirrored:O,color:U?[U.getX(T),U.getY(T),U.getZ(T)]:void 0})}else K.push({key:D,matrix:new Float32Array(q.elements),mirrored:O});if(!K.length)return k(m,"geometry"),!0;const R={mesh:m,material:m.material,geometry:w,matrix:new Float32Array(q.elements),mask:m.layers.mask,count:z.count??1,instances:z.instanceMatrix?.version??0,page:null,state:"building"};o.push(R),i.waiting++;const F={object:"o",level:0,material:E.material.id,castShadow:m.castShadow,colors:re,placements:K},j=`scenery-${g++}`,ie=[E.material];return(s?s.buildMerged(j,F,ie,I):Promise.resolve().then(()=>$t(j,[Vt(F,I)],ie))).then(T=>{if(i.waiting--,R.state!=="gone"){if(R.page=e.addPage(T),!R.page){R.state="gone",console.warn("[plajah] no room for",m.name);return}R.state="held",i.taken++,i.triangles+=T.triangleCount,i.clusters+=T.clusterCount,v&&(m.layers.mask=Ne)}},T=>{i.waiting--,R.state="gone",console.warn("[plajah] a piece stays with three",m.name,T)}),!0},P=(m,h)=>{m.page&&(i.taken--,i.triangles-=m.page.triangles,i.clusters-=m.page.clusters,e.removePage(m.page),m.page=null),m.mesh.layers.mask===Ne&&(m.mesh.layers.mask=m.mask),m.state="gone",i.givenBack++,i.lastGivenBack=`${m.mesh.name||m.mesh.material?.name||"mesh"}: ${h}`},u=m=>{const h=m.mesh,w=h,z=h.matrixWorld.elements;if(h.material!==m.material)return"another material";if(h.geometry!==m.geometry)return"another shape";if(w.isInstancedMesh&&(w.count!==m.count||w.instanceMatrix.version!==m.instances))return"its copies moved";for(let C=0;C<16;C++)if(Math.abs(z[C]-m.matrix[C])>1e-5*Math.max(1,Math.abs(m.matrix[C])))return"it moved";return S(h)?null:"hidden"},M=()=>{let m=0;for(const h of f)h.traverseVisible(w=>{if(w.isMesh&&!n.has(w)&&w!==r.object&&S(w)){const z=o.length;B(w),m+=o.length-z}});return m};return{host:r,world:e,stats:i,take(m){m.updateWorldMatrix(!0,!0),f.add(m),y=0,p=0},show(m){v=m,r.object.visible=m;for(const h of o)h.state==="held"&&(h.mesh.layers.mask=m?Ne:h.mask)},update(){if(!x)return;if(d.scene.environment&&r.prepareEnvironment(d.scene.environment),p%(y<8?120:600)===0&&(y=M()?0:y+1),!d.points&&p%120===0){const h=[];d.scene.traverseVisible(w=>{w.isPointLight&&h.push(w)}),r.points=h}p++;let m=!1;for(const h of o)if(h.state!=="gone"){const w=u(h);w&&(P(h,w),m=!0)}if(m||p%600===0)for(let h=o.length-1;h>=0;h--)o[h].state==="gone"&&o.splice(h,1);if(p%30===0)for(const h of a.values()){const w=st(h.source,h.tint);if(w===h.values)continue;const z=h.source,C=z.emissiveIntensity;h.values=w,Object.assign(h.material,{tint:[h.tint.r,h.tint.g,h.tint.b],roughness:z.roughness,metalness:z.metalness,emissive:[z.emissive.r*C,z.emissive.g*C,z.emissive.b*C]}),e.addMaterial(h.material)}}}}export{Mr as createPlajahScenery,vr as readSurface};
