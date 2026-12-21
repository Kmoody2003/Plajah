import * as T from 'three';

// Fold the free edges of indexed panel skins down into the opening.
// Group by position so UV splits and paint/trim joins are not folded.
export function hemPanel(skins:T.BufferGeometry[],inset:(v:T.Vector3)=>T.Vector3,lip=.0006,
  inward?:(v:T.Vector3)=>T.Vector3){
  const edges=new Map<string,{a:T.Vector3,b:T.Vector3,count:number}>();
  const key=(p:T.Vector3)=>[p.x,p.y,p.z].map(x=>Math.round(x*10000)).join(',');
  for(const g of skins){
    const p=g.attributes.position,idx=g.index!;
    const ids:string[]=[],points:T.Vector3[]=[];
    for(let i=0;i<p.count;i++){
      const v=new T.Vector3().fromBufferAttribute(p,i);
      ids.push(key(v));
      const offset=inset(v);
      // Preserve the local tangent plane so the outer skins sit flush.
      const normal=new T.Vector3().fromBufferAttribute(g.attributes.normal,i);
      if(inward)offset.addScaledVector(normal,-offset.dot(normal));
      else if(Math.abs(normal.y)>.42)offset.y=-(normal.x*offset.x+normal.z*offset.z)/normal.y;
      v.add(offset);
      points.push(v);p.setXYZ(i,v.x,v.y,v.z);
    }
    p.needsUpdate=true;
    for(let i=0;i<idx.count;i+=3)for(let j=0;j<3;j++){
      const a=idx.getX(i+j),b=idx.getX(i+(j+1)%3);
      if(ids[a]===ids[b])continue;
      const id=ids[a]<ids[b]?ids[a]+'|'+ids[b]:ids[b]+'|'+ids[a];
      const edge=edges.get(id);
      if(edge)edge.count++;
      else edges.set(id,{a:points[a],b:points[b],count:1});
    }
  }
  const pos:number[]=[],indices:number[]=[];
  for(const {a,b,count} of edges.values()){
    if(count!==1||inset(a).lengthSq()===0||inset(b).lengthSq()===0)continue;
    const n=pos.length/3;
    for(const [drop,fold] of [[0,0],[lip*1.5,lip],[.012,lip],[.014,.002],[.014,.008]]){
      for(const v of [a,b]){
        const f=inset(v).normalize().multiplyScalar(fold);
        const direction=inward?.(v)??new T.Vector3(0,-1,0);
        pos.push(v.x+f.x+drop*direction.x,v.y+f.y+drop*direction.y,v.z+f.z+drop*direction.z);
      }
    }
    for(let k=n;k<n+8;k+=2)indices.push(k+1,k,k+2,k+1,k+2,k+3);
  }
  if(!indices.length)return;
  const out=new T.BufferGeometry();
  out.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  out.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(pos.length/3*2),2));
  out.setIndex(indices);out.computeVertexNormals();
  return out;
}
