// Derive movable body parts without touching the original race paint or zone files.
// Run with node games/apex/car/buildRaceFleet.mjs [car ids...]
import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as T from 'three';
import {MeshoptSimplifier} from 'meshoptimizer';
import {writeRaceGlb} from './writeRaceGlb.mjs';
import {panelMesh} from './panelMesh.mjs';
await MeshoptSimplifier.ready;

// Height of belt and window top, hood hinge/end, rear deck hinge/end,
// and outer door hinge offset. Coordinates in metres in the aligned car frame.
const fit={
 vanguard:[.83,1.12,1.21,2.04,-1.06,-1.76,.89],
 aurelia:[.89,1.23,1.18,2.03,-1.11,-1.83,.88],
 solstice_r:[.93,1.30,.99,1.98,-1.38,-1.91,.85],
 helios:[.78,1.13,1.15,2.08,-.88,-1.77,.77],
 solstice:[.99,1.34,1.23,2.07,-1.58,-2.05,.86],
 veloce:[.77,1.04,.97,1.90,-.88,-1.85,.84],
 voltstrike:[.81,1.09,1.25,1.98,-1.23,-1.90,.84],
 kuronuma:[.96,1.31,.84,1.95,-1.35,-1.91,.83],
 sidewinder:[.85,1.17,.86,1.94,-1.38,-1.89,.78],
 corsair:[1.01,1.32,.83,2.06,-1.51,-2.05,.88],
 apex_tcr:[.91,1.25,.86,1.84,-1.12,-1.72,.82],
 zephyr_emotion:[.96,1.32,1.07,2.01,-1.56,-2.04,.82],
 ironhide:[1.0,1.29,.77,2.01,-1.53,-2.01,.78],
 stratos_wrc:[.95,1.26,.89,1.95,-.89,-1.34,.845],
 terracorsa:[.85,1.24,.85,1.72,-1.19,-1.62,.73],
 continental:[.97,1.21,1.04,2.07,-1.50,-2.02,.88]
};
function source(bytes){
 const len=bytes.readUInt32LE(12),doc=JSON.parse(bytes.subarray(20,20+len));
 const read=i=>{
   const a=doc.accessors[i],v=doc.bufferViews[a.bufferView],C={5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType];
   assert.ok(C&&!v.byteStride);
   return new C(bytes.buffer,bytes.byteOffset+28+len+(v.byteOffset||0)+(a.byteOffset||0),v.byteLength/C.BYTES_PER_ELEMENT);
 };
 return doc.nodes.map(node=>{
   const m=doc.meshes[node.mesh].primitives[0],a=m.attributes;
   return {kind:node.name,pos:read(a.POSITION),uv:a.TEXCOORD_0!=null?read(a.TEXCOORD_0):null,n:a.NORMAL!=null?read(a.NORMAL):null,idx:read(m.indices)};
 });
}
function cut(poly,field,cache){
 const f=poly.map(field);
 if(f.every(x=>x<=0))return [[],poly,[]];
 if(f.every(x=>x>0))return [poly,[],[]];
 const yes=[],no=[],edge=[];
 for(let i=0;i<poly.length;i++){
   const j=(i+1)%poly.length,a=poly[i],b=poly[j];
   (f[i]>0?yes:no).push(a);
   if((f[i]>0)===(f[j]>0))continue;
   const key=cache&&a.i!=null&&b.i!=null?Math.min(a.i,b.i)*1000000+Math.max(a.i,b.i):null;
   let v=key===null?null:cache.get(key);
   if(!v){
     const u=f[i]/(f[i]-f[j]);
     v={a:a.a.map((x,k)=>x+u*(b.a[k]-x))};
     if(key!==null)cache.set(key,v);
   }
   yes.push(v);no.push(v);edge.push(v);
 }
 return [yes,no,edge];
}
function prepare(raw,level){
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.BufferAttribute(raw.pos,3));
 const target=[60000,26000,8500][level]*3;
 if(level)raw.idx=MeshoptSimplifier.simplify(raw.idx,raw.pos,3,target,0.03)[0];
 g.setIndex(new T.BufferAttribute(raw.idx,1));g.computeVertexNormals();
 const n=g.attributes.normal,adj=Array.from({length:n.count},()=>new Set());
 for(let i=0;i<raw.idx.length;i+=3)for(let j=0;j<3;j++){
   const a=raw.idx[i+j],b=raw.idx[i+(j+1)%3];adj[a].add(b);adj[b].add(a);
 }
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
 for(let pass=0;pass<4;pass++){
   const dst=n.array.slice();
   for(let i=0;i<n.count;i++){
     a.fromBufferAttribute(n,i);c.copy(a).multiplyScalar(2);
     for(const j of adj[i]){b.fromBufferAttribute(n,j);if(a.dot(b)>.78)c.add(b);}
     c.normalize().toArray(dst,i*3);
   }
   n.array.set(dst);
 }
 raw.n=n.array;
}
function build(spec,raws,level,plain){
 const {id,wheels:w}=spec,[belt,roof,h0,h1,t0,t1,width]=fit[id];
 const {emit,reveal,bins}=panelMesh();
 const nose=w.frontZ-w.tyreR-.095,back=w.rearZ+w.tyreR+.125;
 const sill=Math.max(.275,w.centreY-.035),panels={};
 const top=(z,defaultY)=>{
   let y=0;
   for(const {pos} of raws)for(let i=0;i<pos.length;i+=3)if((id!=="helios"||z>0||Math.abs(pos[i])>.22)&&Math.abs(pos[i])<.48&&Math.abs(pos[i+2]-z)<.06)y=Math.max(y,pos[i+1]);
   return y||defaultY;
 };
 for(const side of [1,-1])panels[side>0?'doorL':'doorR']={hinge:[side*width,0,nose],axis:[0,1,0],open:-side*.94,side,z:[back,nose],y:[sill,roof],beltY:belt};
 for(const [name,start,end] of [['hood',h0,h1],['trunk',t0,t1]]){
   const y=top(start,belt),min=Math.min(y,top(end,y))-.066;
   panels[name]={hinge:[0,y,start],axis:[1,0,0],open:start>0?-.91:.86,box:[[-.535,min,Math.min(start,end)],[.535,y+.24,Math.max(start,end)]]};
 }
 const fields=Object.entries(panels).map(([name,p])=>[name,v=>{
   const [x,y,z]=v.a;
   if(p.side)return Math.min(p.side*x-(id==='helios'?.44:.515),y-sill,roof-y,z-back,nose-z-Math.max(0,y-belt)*.94);
   const [lo,hi]=p.box;
   return Math.min(hi[0]-Math.abs(x),y-lo[1],hi[1]-y,z-lo[2],hi[2]-z);
 }]);
 const helios=id==='helios';
 function classify(key,poly){
   if(!poly.length)return;
   const zones=[
    ['glass',([x,y,z])=>Math.min(y-belt,roof-y,z+(helios?.76:1.41),(helios?1.03:.88)-z,Math.abs(z-back)-.023,helios?.65-x:.84-x)],
    ['head',([x,y,z])=>Math.min(z-(helios?1.84:1.74),x-.38,.82-x,.054-Math.abs(y-(helios?.535:.673)+.12*(.55-x)))],
    ['tail',([x,y,z])=>Math.min(-z-(helios?1.91:1.82),x-.25,.80-x,.052-Math.abs(y-(helios?.63:.726)))],
    ['trim',([x,y,z])=>Math.max(.205-y,Math.min(z-1.94,.49-y,.37-x),Math.min(-z-1.87,.44-y),Math.min(-z-1.42,y-1.03),helios?Math.min(-z-.67,y-.94,.13-x):-1)]
   ];
   for(const [kind,fn] of zones){
     const [inset,rest]=cut(poly,v=>fn([Math.abs(v.a[0]),v.a[1],v.a[2]]));
     emit(key+kind,inset);poly=rest;if(!poly.length)return;
   }
   emit(key+'paint',poly);
 }
 for(const raw of raws){
   if(plain)prepare(raw,level);
   const {pos,uv,n,idx,kind}=raw;
   const verts=Array.from({length:pos.length/3},(_,i)=>({i,a:[pos[i*3],pos[i*3+1],pos[i*3+2],uv?uv[2*i]:pos[3*i],uv?uv[2*i+1]:pos[3*i+1],n[3*i],n[3*i+1],n[3*i+2]]}));
   const caches=fields.map(()=>new Map());
   const write=(prefix,poly)=>plain?classify(prefix,poly):emit(prefix+kind,poly);
   for(let i=0;i<idx.length;i+=3){
     let poly=[verts[idx[i]],verts[idx[i+1]],verts[idx[i+2]]];
     if(plain)for(const z of [w.frontZ,w.rearZ]){
       poly=cut(poly,v=>Math.min(Math.abs(v.a[0])-.485,w.tyreR+.041-Math.hypot(v.a[1]-w.centreY,v.a[2]-z)))[1];
     }
     for(let j=0;j<fields.length&&poly.length;j++){
       const [name,fn]=fields[j],[part,rest,edge]=cut(poly,fn,caches[j]);
       if(part.length)write(name+'_',part);
       if(edge.length===2)reveal(name,...edge);
       poly=rest;
     }
     write('',poly);
   }
 }
 for(const name of Object.keys(panels))assert.ok(bins.has(name+'_seal'),id+' '+name);
 assert.ok(bins.has('paint')&&bins.has('trim'));
 return {panels,glb:writeRaceGlb(id,[...bins.values()])};
}
for(const id of Object.keys(fit)){
 if(process.argv.length>2&&!process.argv.slice(2).includes(id))continue;
 const specFile=new URL(id+'/spec.json',import.meta.url),spec=JSON.parse(fs.readFileSync(specFile));
 const plain=['helios','stratos_wrc'].includes(id);
 const t=spec.textured??={dir:'/games/apex/car/'+id+'_hy/',lods:[[0,'lod0'],[14,'lod1'],[45,'lod2']],solidMaterials:true};
 const root=new URL('../../../public'+t.dir,import.meta.url);
 fs.mkdirSync(new URL('panels/',root),{recursive:true});
 for(const [level,[,file]] of t.lods.entries()){
   const src=plain?new URL('../../../public'+spec.glb,import.meta.url):new URL((t.zones||t.racePaint)+file+'.glb',root);
   const {panels,glb}=build(spec,source(fs.readFileSync(src)),level,plain);
   if(level===0)t.panels=panels;
   fs.writeFileSync(new URL('panels/'+file+'.glb',root),glb);
 }
 t.panelDir='panels/';
 fs.writeFileSync(specFile,JSON.stringify(spec,null,2)+'\n');
}
