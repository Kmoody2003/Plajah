import assert from 'node:assert/strict';
export function writeRaceGlb(id,bins){
  const out={asset:{version:'2.0'},scene:0,scenes:[{nodes:bins.map((_,i)=>i)}],nodes:[],meshes:[],bufferViews:[],accessors:[],buffers:[]};
  const chunks=[];let bytes=0;
  function attr(array,type){
    const indices=type==='SCALAR', itemSize=indices?1:type==='VEC2'?2:3;
    const buf=Buffer.from(indices?new Uint32Array(array).buffer:new Float32Array(array).buffer);
    const view=out.bufferViews.push({buffer:0,byteOffset:bytes,byteLength:buf.length})-1;
    bytes+=buf.length;chunks.push(buf);
    const a={bufferView:view,componentType:indices?5125:5126,count:array.length/itemSize,type};
    if(type==='VEC3'){
      a.min=[Infinity,Infinity,Infinity];a.max=[-Infinity,-Infinity,-Infinity];
      array.forEach((v,i)=>{const c=i%3;a.min[c]=Math.min(a.min[c],Math.fround(v));a.max[c]=Math.max(a.max[c],Math.fround(v))});
    }
    return out.accessors.push(a)-1;
  }
  for(const b of bins){
    assert.ok(b.indices.length>0&&b.pos.every(Number.isFinite));
    out.nodes.push({name:b.name,mesh:out.meshes.length});
    out.meshes.push({name:b.name,primitives:[{indices:attr(b.indices,'SCALAR'),attributes:{
      POSITION:attr(b.pos,'VEC3'),NORMAL:attr(b.normal,'VEC3'),TEXCOORD_0:attr(b.uv,'VEC2')}}]});
  }
  out.buffers.push({byteLength:bytes});
  const json=JSON.stringify(out),str=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4));
  const header=(...v)=>Buffer.from(new Uint32Array(v).buffer);
  console.log(id,bins.map(b=>b.indices.length/3));
  return Buffer.concat([header(0x46546c67,2,28+str.length+bytes,str.length,0x4e4f534a),str,header(bytes,0x004e4942),...chunks]);
}
