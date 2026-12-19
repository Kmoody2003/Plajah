import {writeRaceGlb} from './writeRaceGlb.mjs';
// Offline race paint separation. Run with node games/apex/car/splitRacePaint.mjs.
// Use only on these measured shells. Keep all original GLBs for A/B and rebuilds.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
import assert from 'node:assert/strict';

// Source colours identify surfaces only. None of their brightness is baked into the paint.
const models='vanguard solstice veloce voltstrike kuronuma sidewinder apex_tcr zephyr_emotion ironhide terracorsa continental aureon_seraph dunerunner badlands nexis_e03 nexis_strada titan_fx4'.split(' ');
function pigment(id,r,g,b,x,y,z){
  const hi=Math.max(r,g,b),lo=Math.min(r,g,b),ax=Math.abs(x);
  if(y<0.175)return false;
  // Dark blue panoramic glazing overlaps the paint hue. Exclude it in car space.
  if(id==='solstice' && y>0.965 && z>-1.64 && z<1.12 && ax<0.83 && (y>1.075 || r>34))return false;
  if(id==='zephyr_emotion' && y>0.925 && z>-1.59 && z<1.04 && ax<0.81 && hi<103)return false;
  if(id==='terracorsa' && y>0.9 && z>0.14 && z<0.84 && ax<0.67 && hi<188)return false;
  switch(id){
    case 'sidewinder':return r>34 && g>0.54*r && g<r && b<0.78*g;
    case 'ironhide':return b>30 && b>r*1.32 && b>g*1.16;
    case 'solstice':return b>36 && b-r>8 && b-g>6 && g-r<12;
    case 'zephyr_emotion':return r>49 && b>=r+3 && b-r<32 && g>=r && hi<175;
    case 'vanguard':return r>63 && b>=r-2 && hi-lo<41 && r<219;
    case 'kuronuma':return lo>86 && hi-lo<44 && r<216;
    case 'voltstrike':return lo>112 && hi-lo<40 && !(z>1.75 && ax>0.46 && y>0.46 && hi>232);
    case 'terracorsa':return lo>122 && hi-lo<40 && !(z>1.6 && ax>0.42 && y>0.52 && hi>244);
    case 'continental':return r>34 && r>1.45*Math.max(g,b);
    case 'veloce':
    case 'apex_tcr':return r>38 && r>1.32*Math.max(g,b);
    // Remaining playable/garage hero cars (exclude greenish/cool glass & dark undercarriage trim)
    case 'aureon_seraph':return lo>112 && hi-lo<20 && (g-r<6) && !(z>1.75 && ax>0.4 && y>0.48 && hi>236) && !(z<-1.8 && r>g+20);
    case 'dunerunner':return r>90 && g>0.40*r && g<0.78*r && b<0.45*r;
    case 'badlands':return r>98 && g>88 && b>58 && r-b>14 && r-b<72 && hi<244 && !(z<-1.9 && r>g+24);
    case 'nexis_e03':return lo>92 && hi-lo<42 && !(y>0.92 && z>-1.85 && z<0.95 && hi<158) && !(z>1.65 && ax>0.4 && y>0.5 && hi>238) && !(z<-1.85 && r>g+22);
    case 'nexis_strada':return lo>92 && hi-lo<36 && !(y>0.92 && z>-1.85 && z<0.95 && hi<158) && !(z>1.65 && ax>0.4 && y>0.48 && hi>238) && !(z<-1.85 && r>g+22);
    case 'titan_fx4':return r>104 && g>96 && b>74 && r-b>12 && r-b<68 && hi<244 && !(z<-1.95 && r>g+24);
    default:throw Error(id);
  }
}

function split(input,image,id) {
  const length=input.readUInt32LE(12), doc=JSON.parse(input.subarray(20,20+length));
  assert.equal(doc.meshes.length,1);
  const prim=doc.meshes[0].primitives[0];
  function read(i) {
    const a=doc.accessors[i], view=doc.bufferViews[a.bufferView];
    const Typed=a.componentType===5126?Float32Array:Uint32Array;
    assert.ok([5126,5125].includes(a.componentType)&&!view.byteStride);
    return new Typed(input.buffer,input.byteOffset+28+length+(view.byteOffset||0)+(a.byteOffset||0),view.byteLength/4);
  }
  const p=read(prim.attributes.POSITION),uv=read(prim.attributes.TEXCOORD_0),n=read(prim.attributes.NORMAL),idx=read(prim.indices);
  const vertices=[], seams=new Map();
  const {data,info:{width,height}}=image;
  for(let i=0;i<p.length/3;i++){
    const x=p[i*3],y=p[i*3+1],z=p[i*3+2],u=uv[2*i],v=uv[2*i+1];
    // Average across UV twins to keep the edge watertight, even at an atlas seam.
    const key=[x,y,z].map(c=>Math.round(c*1e5)).join('/');
    let seam=seams.get(key);
    if(!seam){seam={sum:0,count:0};seams.set(key,seam)}
    let score=0;
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      const a=Math.max(0,Math.min(width-1,Math.floor(u*width)+dx));
      const b=Math.max(0,Math.min(height-1,Math.floor((1-v)*height)+dy));
      const k=(b*width+a)*3,r=data[k],g=data[k+1],blue=data[k+2];
      if(pigment(id,r,g,blue,x,y,z))score++;
    }
    // Leave the taillight band, low carbon skirts and wheel wells textured.
    // Follow the rear-facing lens, not a vertical slice through the quarter panel.
    const tail=(id==='veloce'||id==='apex_tcr') && n[i*3+2]<-0.46 && (id==='veloce'
      ? z < -1.86 && y>0.62 && y<0.83
      : z < -1.92 && y>0.69 && y<0.94 && Math.abs(x)>0.39);
    seam.sum+=tail||y<0.175?0:score/9;
    seam.count++;
    vertices.push({key:i,seam,attr:[x,y,z,u,v,n[i*3],n[i*3+1],n[i*3+2]]});
  }
  // A short topology filter suppresses isolated atlas flecks, keeping UV twins together.
  for(const seam of seams.values())seam.value=seam.sum/seam.count;
  for(let pass=0;pass<2;pass++){
    for(const seam of seams.values()){seam.sum=0;seam.count=0}
    for(let i=0;i<idx.length;i+=3)for(let j=0;j<3;j++){
      const a=vertices[idx[i+j]].seam,b=vertices[idx[i+(j+1)%3]].seam;
      a.sum+=b.value;b.sum+=a.value;a.count++;b.count++;
    }
    for(const seam of seams.values())if(seam.count)seam.value=0.55*seam.value+0.45*seam.sum/seam.count;
  }
  for(const v of vertices)v.field=v.seam.value-0.49;
  const bins=['paint','trim'].map(name=>({name,ids:new Map(),pos:[],uv:[],normal:[],indices:[]}));
  function emit(bin,v){
    if(!bin.ids.has(v.key)){
      bin.ids.set(v.key,bin.pos.length/3);
      const [x,y,z,u,w,a,b,c]=v.attr,scale=Math.hypot(a,b,c)||1;
      bin.pos.push(x,y,z);bin.uv.push(u,w);bin.normal.push(a/scale,b/scale,c/scale);
    }
    return bin.ids.get(v.key);
  }
  for(let i=0;i<idx.length;i+=3){
    const tri=[vertices[idx[i]],vertices[idx[i+1]],vertices[idx[i+2]]];
    const sides=[[],[]];
    for(let j=0;j<3;j++){
      const a=tri[j],b=tri[(j+1)%3],side=Number(a.field<0);
      sides[side].push(a);
      if(side===Number(b.field<0))continue;
      const t=a.field/(a.field-b.field);
      const cut={key:Math.min(a.key,b.key)+'/'+Math.max(a.key,b.key),attr:a.attr.map((c,k)=>c+(b.attr[k]-c)*t)};
      sides[0].push(cut);sides[1].push(cut);
    }
    sides.forEach((poly,k)=>{
      const bin=bins[k],ids=poly.map(v=>emit(bin,v));
      for(let j=2;j<ids.length;j++)bin.indices.push(ids[0],ids[j-1],ids[j]);
    });
  }
  return writeRaceGlb(id,bins);
}
for(const id of models){
  if(process.argv.length>2 && !process.argv.slice(2).includes(id))continue;
  const dir=fileURLToPath(new URL('../../../public/games/apex/car/'+id+'_hy/',import.meta.url));
  const image=await sharp(dir+'base_2048.jpg').removeAlpha().raw().toBuffer({resolveWithObject:true});
  fs.mkdirSync(dir+'racePaint',{recursive:true});
  for(const file of ['lod0.glb','lod1.glb','lod2.glb']){
    fs.writeFileSync(dir+'racePaint/'+file,split(fs.readFileSync(dir+file),image,id));
  }
}
