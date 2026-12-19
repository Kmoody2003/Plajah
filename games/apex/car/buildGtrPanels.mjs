// Cut the measured material-zone shells in car space. Source GLBs stay unchanged.
// node games/apex/car/buildGtrPanels.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {writeRaceGlb} from './writeRaceGlb.mjs';

const dir=new URL('../../../public/games/apex/car/legacy_gtr_hy/',import.meta.url);
const panels={
  doorL:{hinge:[0.785,0,0.815],axis:[0,1,0],open:-0.99,side:1,z:[-0.615,0.815],y:[0.315,1.316],beltY:0.975},
  doorR:{hinge:[-0.785,0,0.815],axis:[0,1,0],open:0.99,side:-1,z:[-0.615,0.815],y:[0.315,1.316],beltY:0.975},
  hood:{hinge:[0,0.99,1.025],axis:[1,0,0],open:-1.03,box:[[-0.53,0.79,1.025],[0.53,1.05,2.035]]},
  trunk:{hinge:[0,0.977,-1.787],axis:[1,0,0],open:1.08,box:[[-0.548,0.89,-2.032],[0.548,1.04,-1.787]]}
};
function field(v,name){
  const [x,y,z]=v.a,p=panels[name];
  if(p.side){
    const above=Math.max(0,y-p.beltY);
    return Math.min(p.side*x-0.525,y-p.y[0],p.y[1]-y,z-p.z[0],p.z[1]-z-above*0.97);
  }
  const [lo,hi]=p.box;
  return Math.min(hi[0]-Math.abs(x),y-lo[1],hi[1]-y,z-lo[2],hi[2]-z);
}
function build(file){
  const data=fs.readFileSync(new URL('zones/'+file,dir)),len=data.readUInt32LE(12);
  const doc=JSON.parse(data.subarray(20,20+len));
  function read(i){
    const a=doc.accessors[i],v=doc.bufferViews[a.bufferView];
    assert.ok(!v.byteStride && [5126,5125,5123].includes(a.componentType));
    const Type=a.componentType===5126?Float32Array:a.componentType===5125?Uint32Array:Uint16Array;
    return new Type(data.buffer,data.byteOffset+28+len+(v.byteOffset||0)+(a.byteOffset||0),v.byteLength/Type.BYTES_PER_ELEMENT);
  }
  const bins=new Map();
  function emit(name,poly){
    if(poly.length<3)return;
    if(!bins.has(name))bins.set(name,{name,ids:new Map(),pos:[],normal:[],uv:[],indices:[]});
    const b=bins.get(name);
    const ids=poly.map(v=>{
      if(!b.ids.has(v)){
        b.ids.set(v,b.pos.length/3);
        const [x,y,z,u,w,i,j,k]=v.a,l=Math.hypot(i,j,k)||1;
        b.pos.push(x,y,z);b.uv.push(u,w);b.normal.push(i/l,j/l,k/l);
      }
      return b.ids.get(v);
    });
    for(let j=2;j<ids.length;j++)b.indices.push(ids[0],ids[j-1],ids[j]);
  }
  // Measure glazing in the same coordinates on every LOD. The original
  // colour mask mistook sky reflections for painted sheet metal.
  function pane(v){
    const [x,y,z]=v.a, ax=Math.abs(x);
    const front=Math.min(z-0.49,0.955-z-0.25*ax*ax,y-1.013,1.368-y,0.57-ax);
    const rear=Math.min(-z-0.966,z+1.458,y-1.061,1.302-y,0.54-ax);
    const side=Math.min(ax-0.555,y-1.012,1.297-y,z+1.274-Math.max(0,y-1.08)*1.25,
      0.764-z-(y-1.012)*0.97,Math.abs(z+0.60)-0.031);
    return Math.max(front,rear,side);
  }
  function skin(prefix,kind,poly){
    if(poly.length<3)return;
    // Eliminate broken pieces of the old baked sill stripe and isolate
    // the polished bumper faces from the scan's painted reflections.
    if(kind==='trim' && poly.every(({a:[x,y,z]})=>Math.abs(x)>0.65 && y<0.51 && y>0.265 && z>-0.65 && z<0.86))kind='paint';
    if((kind==='trim'||kind==='paint') && poly.every(({a:[x,y,z]})=>
      (z>2.135 && y>0.386 && y<0.542) || (z< -2.116 && y>0.405 && y<0.558)))kind='chrome';
    if(!['glass','paint','trim'].includes(kind))return emit(prefix+kind,poly);
    const field=poly.map(pane);
    const solid=[],glass=[];
    for(let i=0;i<poly.length;i++){
      const j=(i+1)%poly.length,a=poly[i],b=poly[j];
      (field[i]>0?glass:solid).push(a);
      if((field[i]>0)===(field[j]>0))continue;
      const u=field[i]/(field[i]-field[j]);
      const v={a:a.a.map((c,k)=>c+(b.a[k]-c)*u)};
      solid.push(v);glass.push(v);
    }
    emit(prefix+'glass',glass);
    emit(prefix+(kind==='glass'?'paint':kind),solid);
  }
  // Rolled rubber edge and inward return, in the moving panel's frame.
  function reveal(name,a,b){
    const [x,y,z,,,i,j,k]=a.a;
    const d=b.a.map((v,t)=>v-a.a[t]);
    const tangent=[j*d[2]-k*d[1],k*d[0]-i*d[2],i*d[1]-j*d[0]];
    const l=Math.hypot(...tangent);
    if(l<1e-7)return;
    function offset(v,w,h){
      const p=v.a.slice();
      for(let t=0;t<3;t++)p[t]+=h*p[t+5]+w*tangent[t]/l;
      return {a:p};
    }
    const key=name+'_seal';
    emit(key,[offset(a,-0.002,0.0012),offset(b,-0.002,0.0012),offset(b,0.002,0.0012),offset(a,0.002,0.0012)]);
    emit(key,[a,b,offset(b,0,-0.018),offset(a,0,-0.018)]);
  }
  for(const node of doc.nodes){
    const m=doc.meshes[node.mesh].primitives[0],at=m.attributes;
    const pos=read(at.POSITION),uv=read(at.TEXCOORD_0),n=read(at.NORMAL),indices=read(m.indices);
    const verts=Array.from({length:pos.length/3},(_,i)=>({i,a:[...pos.subarray(i*3,i*3+3),...uv.subarray(i*2,i*2+2),...n.subarray(i*3,i*3+3)]}));
    const cuts=new Map();
    for(let t=0;t<indices.length;t+=3){
      let tri=[verts[indices[t]],verts[indices[t+1]],verts[indices[t+2]]];
      for(const name of Object.keys(panels)){
        const f=tri.map(v=>field(v,name));
        if(f.every(v=>v<=0))continue;
        const inside=[],outside=[],edge=[];
        for(let j=0;j<3;j++){
          const k=(j+1)%3,a=tri[j],b=tri[k];
          (f[j]>0?inside:outside).push(a);
          if((f[j]>0)===(f[k]>0))continue;
          const key=name+':'+Math.min(a.i,b.i)+':'+Math.max(a.i,b.i);
          if(!cuts.has(key)){
            const u=f[j]/(f[j]-f[k]);
            cuts.set(key,{a:a.a.map((v,q)=>v+u*(b.a[q]-v))});
          }
          const v=cuts.get(key);
          inside.push(v);outside.push(v);edge.push(v);
        }
        skin(name+'_',node.name,inside);
        if(edge.length===2)reveal(name,...edge);
        tri=outside;
        break;
      }
      skin('',node.name,tri);
    }
  }
  for(const name of Object.keys(panels))assert.ok(bins.has(name+'_paint')&&bins.has(name+'_seal'));
  return writeRaceGlb(file,[...bins.values()]);
}
fs.mkdirSync(new URL('coachwork/',dir),{recursive:true});
for(const file of ['lod0.glb','lod1.glb','lod2.glb'])fs.writeFileSync(new URL('coachwork/'+file,dir),build(file));
const specFile=new URL('legacy_gtr/spec.json',import.meta.url),spec=JSON.parse(fs.readFileSync(specFile));
spec.textured.panels=panels;
spec.textured.zones='coachwork/';
if (JSON.stringify(JSON.parse(fs.readFileSync(specFile))) !== JSON.stringify(spec)) fs.writeFileSync(specFile,JSON.stringify(spec,null,2)+'\n');
