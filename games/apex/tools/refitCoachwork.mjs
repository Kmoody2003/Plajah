import {fitWheelOpening} from '../../../playkit/parts/fitWheelOpening.mjs';
// Run from the repository root. Preserve the original GLBs for rebakes.
// These uncompressed panel meshes store float normals/UVs and uint32 indices.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {Matrix4, Vector3} from 'three';

function read(path,align){
  const raw=fs.readFileSync(path),length=raw.readUInt32LE(12);
  const doc=JSON.parse(raw.subarray(20,20+length));
  const attr=(id,size)=>{
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView];
    assert.equal(a.componentType,size===1?5125:5126);
    assert.ok(!v.byteStride);
    const ArrayType=size===1?Uint32Array:Float32Array;
    return new ArrayType(raw.buffer,raw.byteOffset+28+length+(v.byteOffset||0)+(a.byteOffset||0),a.count*size);
  };
  const parts={};
  for(const node of doc.nodes){
    assert.deepEqual(Object.keys(node).sort(),['mesh','name']);
    const prim=doc.meshes[node.mesh].primitives[0],attrs=prim.attributes;
    const pos=attr(attrs.POSITION,3),norm=attr(attrs.NORMAL,3),uv=attr(attrs.TEXCOORD_0,2);
    const verts=[];
    for(let i=0;i<pos.length/3;i++){
      const p=new Vector3().fromArray(pos,3*i).applyMatrix4(align);
      const n=new Vector3().fromArray(norm,3*i).transformDirection(align);
      verts.push([p.x,p.y,p.z,n.x,n.y,n.z,uv[2*i],uv[2*i+1]]);
    }
    parts[node.name]={verts,indices:attr(prim.indices,1)};
  }
  return parts;
}

// Build the right half up to x=0. Splitting crossing faces keeps the centre
// closed. Copy the UVs and reverse the reflected winding on the left.
function rebuild(parts){
  const result={};
  for(const [name,{verts,indices}] of Object.entries(parts)){
    if(name.startsWith('doorL'))continue;
    const right={verts:[],indices:[]},left=name.startsWith('doorR')?{verts:[],indices:[]}:right;
    result[name]=right;
    if(left!==right)result[name.replace('doorR','doorL')]=left;
    const edges=new Map(),used=new Map();
    function cut(i,j){
      if(i>j)[i,j]=[j,i];
      const key=i+':'+j;
      if(edges.has(key))return edges.get(key);
      const a=verts[i],b=verts[j],t=a[0]/(a[0]-b[0]);
      const v=a.map((x,k)=>x+t*(b[k]-x));
      v[0]=0;
      edges.set(key,verts.length);verts.push(v);return verts.length-1;
    }
    function pair(i){
      if(used.has(i))return used.get(i);
      const v=verts[i].slice();
      if(v[0]===0 && Math.abs(v[3])<.75)v[3]=0;
      const length=Math.hypot(...v.slice(3,6))||1;
      for(let j=3;j<6;j++)v[j]/=length;
      const mirror=v.slice();mirror[0]*=-1;mirror[3]*=-1;
      const a=right.verts.push(v)-1;
      const b=v[0]===0&&v[3]===0&&right===left?a:left.verts.push(mirror)-1;
      used.set(i,[a,b]);return [a,b];
    }
    for(let k=0;k<indices.length;k+=3){
      let prev=indices[k+2];const poly=[];
      for(let j=0;j<3;j++){
        const i=indices[k+j];
        if(verts[prev][0]*verts[i][0]<0)poly.push(cut(prev,i));
        if(verts[i][0]<=0)poly.push(i);
        prev=i;
      }
      for(let j=2;j<poly.length;j++){
        const a=pair(poly[0]),b=pair(poly[j-1]),c=pair(poly[j]);
        right.indices.push(a[0],b[0],c[0]);left.indices.push(a[1],c[1],b[1]);
      }
    }
  }
  return result;
}

// Replace the faceted inner section of the doors with a continuous
// stamped profile. Fade to the scan before the arches, belt and handles.
// Apply the same displacement to seals, returning edges and painted skins.
function stampDoors(parts,id){
  const corsair=id==='corsair';
  const width=(y,z)=>{
    const dy=y-.58;
    const belt=Math.exp(-(((y-.725)/.094)**2));
    return corsair
      ? .884+.010*z+.006*z*z+.019*belt+.022*Math.exp(-(((y-.335)/.091)**2))
      : .832+.041*z-.017*z*z+.036*dy-.21*dy*dy+.005*belt;
  };
  const fade=(x,a,b)=>{const u=Math.min(1,Math.max(0,(x-a)/(b-a)));return u*u*(3-2*u)};
  for(const part of Object.values(parts))for(const v of part.verts){
    const [x,y,z,nx,ny,nz]=v;
    const k=fade(y,.27,.39)*(1-fade(y,.71,.83))*(1-fade(Math.abs(z+.04),.47,.76))
      *fade(Math.abs(x),corsair ? .79 : .72,corsair ? .856 : .79);
    if(!k)continue;
    const side=Math.sign(x),target=width(y,z);
    v[0]+=side*k*(target-Math.abs(x));
    const normalWeight=k*fade(side*nx,.64,.92);
    const normal=new Vector3(side,(width(y-.001,z)-width(y+.001,z))*500,(width(y,z-.001)-width(y,z+.001))*500).normalize();
    new Vector3(nx,ny,nz).lerp(normal,normalWeight).normalize().toArray(v,3);
  }
  return parts;
}
function fairRearLip(parts){
  const fade=(v,a,b)=>{const t=Math.min(1,Math.max(0,(v-a)/(b-a)));return t*t*(3-2*t)};
  const width=(y,z)=>{
    const r=Math.hypot(y-.335,z+1.32);
    return .953-.21*Math.min(0,z+1.32)**2-.19*(r-.38)-.014*(1-fade(r,.36,.389));
  };
  for(const part of Object.values(parts))for(const v of part.verts){
    const [x,y,z,nx,ny,nz]=v,s=Math.sign(x);
    const r=Math.hypot(y-.335,z+1.32);
    const w=fade(Math.abs(x),.835,.90)*fade(y,.18,.32)*(1-fade(r,.443,.54));
    if(!w)continue;
    v[0]+=w*(s*width(y,z)-x);
    const n=new Vector3(s,(width(y-.001,z)-width(y+.001,z))*500,(width(y,z-.001)-width(y,z+.001))*500).normalize();
    new Vector3(nx,ny,nz).lerp(n,w*fade(s*nx,.04,.46)).normalize().toArray(v,3);
  }
}
function cleanTrim(parts,aurelia=false){
  for(const prefix of aurelia?['']:['doorL_','doorR_','']){
    const trim=parts[prefix+'trim'],paint=parts[aurelia?'glass':prefix+'paint'];
    const keep=[],added=new Map();paint.indices=Array.from(paint.indices);
    for(let i=0;i<trim.indices.length;i+=3){
      const tri=Array.from(trim.indices.subarray(i,i+3));
      // Repaint only outward-facing fender skin. The scan included a dark
      // crescent of the original wheel outside the new concentric cut.
      const fender=!aurelia&&!prefix&&tri.every(k=>{
        const [x,y,z]=trim.verts[k];
        return Math.abs(x)>.865&&y>.222&&Math.hypot(y-.335,z+1.32)<.496;
      })&&tri.reduce((sum,k)=>{
        const [x,,,nx]=trim.verts[k];
        return sum+Math.sign(x)*nx;
      },0)>.15;
      const clean=fender||tri.every(k=>{
        const [x,y,z]=trim.verts[k];
        if(aurelia)return y>.795 && z>.55 && z<1.18 && Math.abs(x)<.595;
        return Math.abs(x)>.66 && z>-.71 && z<.08 && (prefix?y>.345&&y<.55:y>.172&&y<.298);
      });
      if(!clean){keep.push(...tri);continue}
      for(const k of tri){
        if(!added.has(k))added.set(k,paint.verts.push(trim.verts[k])-1);
        paint.indices.push(added.get(k));
      }
    }
    console.log(prefix+'trim', (trim.indices.length-keep.length)/3,'faces restored');
    trim.indices=keep;
  }
  return parts;
}
function write(path,parts){
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],accessors:[],bufferViews:[],buffers:[]};
  const chunks=[];let bytes=0;
  function append(data,size){
    const a={bufferView:chunks.length,componentType:size===1?5125:5126,count:data.length/size,type:size===1?'SCALAR':'VEC'+size};
    if(size===3){
      a.min=[Infinity,Infinity,Infinity];a.max=a.min.map(()=>-Infinity);
      data.forEach((x,i)=>{assert.ok(Number.isFinite(x));a.min[i%3]=Math.min(a.min[i%3],x);a.max[i%3]=Math.max(a.max[i%3],x)});
    }
    chunks.push(Buffer.from(data.buffer));doc.bufferViews.push({buffer:0,byteOffset:bytes,byteLength:data.byteLength});
    bytes+=data.byteLength;return doc.accessors.push(a)-1;
  }
  for(const [name,{verts,indices}] of Object.entries(parts)){
    if(!indices.length)continue;
    assert.ok(indices.every(i=>i<verts.length));
    const field=(start,size)=>append(Float32Array.from(verts.flatMap(v=>v.slice(start,start+size))),size);
    const attributes={POSITION:field(0,3),NORMAL:field(3,3),TEXCOORD_0:field(6,2)};
    doc.scenes[0].nodes.push(doc.nodes.length);doc.nodes.push({name,mesh:doc.meshes.length});
    doc.meshes.push({primitives:[{attributes,indices:append(Uint32Array.from(indices),1)}]});
  }
  doc.buffers.push({byteLength:bytes});
  const json=JSON.stringify(doc),header=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4));
  const words=(...values)=>Buffer.from(Uint32Array.from(values).buffer);
  fs.writeFileSync(path,Buffer.concat([words(0x46546c67,2,28+header.length+bytes,header.length,0x4e4f534a),header,words(bytes,0x004e4942),...chunks]));
}
for(const id of ['ironhide','sidewinder','corsair','aurelia']){
  if(process.argv[2] && process.argv[2]!==id)continue;
  const spec=JSON.parse(fs.readFileSync('games/apex/car/'+id+'/spec.json'));
  const root='public'+spec.textured.dir;
  fs.mkdirSync(root+'refit',{recursive:true});
  const alignment=id==='ironhide'?new Matrix4().makeTranslation(.066,0,0).multiply(new Matrix4().makeRotationY(-.85*Math.PI/180)):new Matrix4();
  for(const [,lod] of spec.textured.lods){
    const src=read(root+'panels/'+lod+'.glb',alignment);
    // Measured from both flanks in the axle frame, including the inner trim.
    if(id==='sidewinder')fitWheelOpening(src,{...spec.wheels,outer:.95,target:.368,profile:t=>.324-.033*t});
    if(id==='sidewinder')fairRearLip(src);
    write(root+'refit/'+lod+'.glb',id==='ironhide'?stampDoors(rebuild(src),id):id==='corsair'?stampDoors(src,id):cleanTrim(src,id==='aurelia'));
  }
}
