import {Matrix4,Vector3,type Object3D,type SkinnedMesh,Float32BufferAttribute,Uint16BufferAttribute} from 'three';

export const bends = [
  ['leftLowerArm','y',110],['rightLowerArm','y',-110],
  ['leftUpperArm','z',-75],['rightUpperArm','z',75],
  ['leftLowerLeg','x',105],['rightLowerLeg','x',105],
  ['leftUpperLeg','x',-80],['rightUpperLeg','x',-80],
  ['head','y',55],['chest','y',35]
] as const;
type Finding={mesh:string,meshIndex:number,joint:string,triangles:number,flagged:number,worstRatio:number,vertex:number};

export function examineRig(root:Object3D,repair=false,targets?:Map<SkinnedMesh,Set<number>>,focus?:string){
  let meshes=0,vertices=0,invalid=0,repaired=0,unbound=0;
  const findings:Finding[]=[],warnings:string[]=[];
  const undo:Array<()=>void>=[];
  const poses=new Set<string>();
  root.traverse(obj=>{
    const mesh=obj as SkinnedMesh;
    if(!mesh.isSkinnedMesh)return;
    meshes++;
    const name=mesh.name||'Mesh '+meshes;
    const g=mesh.geometry, pos=g.getAttribute('position'), ids=g.getAttribute('skinIndex'), weights=g.getAttribute('skinWeight');
    const sk=mesh.skeleton;
    if(!sk?.bones.length||!pos||!ids||!weights||ids.itemSize!==4||weights.itemSize!==4||
      ids.count!==pos.count||weights.count!==pos.count||sk.bones.length>65535){
      warnings.push(name+' needs a complete four-influence skin');return;
    }
    vertices+=pos.count;
    const indices=new Uint16Array(pos.count*4), values=new Float32Array(indices.length);
    let changed=0,missing=0;
    for(let v=0;v<pos.count;v++){
      let total=0,bad=false;
      for(let j=0;j<4;j++){
        const b=ids.getComponent(v,j),w=weights.getComponent(v,j);
        if(!Number.isInteger(b)||b<0||b>=sk.bones.length||!Number.isFinite(w)||w<0||w>3.4e38){
          bad=true;continue;
        }
        indices[v*4+j]=b;values[v*4+j]=w;total+=w;
      }
      if(!bad&&Math.abs(total-1)<=.0001)continue;
      invalid++;
      if(total<1e-8){unbound++;missing++;continue}
      changed++;
      for(let j=0;j<4;j++)values[v*4+j]/=total;
    }
    if(missing){
      warnings.push(name+' has '+missing+' vertices without usable weights. Rebind before testing.');
      return;
    }
    if(changed){
      if(!repair){warnings.push(name+' needs weight repair before posing');return}
      // Keep shared geometries and the original attributes intact for undo.
      const copy=g.clone();
      copy.setAttribute('skinIndex',new Uint16BufferAttribute(indices,4));
      copy.setAttribute('skinWeight',new Float32BufferAttribute(values,4));
      mesh.geometry=copy;
      repaired+=changed;
      undo.push(()=>{if(mesh.geometry===copy){mesh.geometry=g;copy.dispose()}});
    }
    const rest=new Float64Array(pos.count*3),posed=rest.slice();
    const a=new Vector3(),b=new Vector3();
    for(let v=0;v<pos.count;v++)a.fromBufferAttribute(pos,v).toArray(rest,3*v);
    if(!rest.every(Number.isFinite)){warnings.push(name+' has non-finite positions');return}
    const count=g.index?.count??pos.count;
    const vertex=(i:number)=>g.index?g.index.getX(i):i;
    function length(points:Float64Array,u:number,v:number){
      const x=points[u]-points[v],y=points[u+1]-points[v+1],z=points[u+2]-points[v+2];
      return x*x+y*y+z*z;
    }
    // Bind-space linear skinning probe. A rigid rotation of a subtree is
    // equivalent to blending its rotated point with the unmoved remainder.
    for(const [joint,axis,deg] of bends){
      const i=sk.bones.findIndex(bone=>bone.name===joint);
      if(i<0)continue;
      const inv=sk.boneInverses[i];
      if(!inv||!Number.isFinite(inv.determinant())||!inv.determinant()){
        warnings.push(name+' invalid bind transform for '+joint);continue;
      }
      const branch=new Set<Object3D>();
      sk.bones[i].traverse(o=>branch.add(o));
      const mask=sk.bones.map(o=>Number(branch.has(o)));
      const pivot=new Vector3().setFromMatrixPosition(inv.clone().invert());
      const direction=new Vector3();direction[axis]=1;
      const mat=mesh.bindMatrix.clone().invert()
        .multiply(new Matrix4().makeTranslation(pivot.x,pivot.y,pivot.z))
        .multiply(new Matrix4().makeRotationAxis(direction,deg*Math.PI/180))
        .multiply(new Matrix4().makeTranslation(-pivot.x,-pivot.y,-pivot.z)).multiply(mesh.bindMatrix);
      let affected=0;
      for(let v=0;v<pos.count;v++){
        let weight=0;
        for(let j=v*4;j<v*4+4;j++)weight+=mask[indices[j]]*values[j];
        if(weight>0)affected++;
        a.fromArray(rest,3*v);
        b.copy(a).applyMatrix4(mat);
        a.lerp(b,weight).toArray(posed,3*v);
      }
      if(!affected)continue;
      poses.add(joint);
      let triangles=0,flagged=0,worst=1,at=-1;
      for(let t=0;t+2<count;t+=3){
        let ratio=1;
        for(let j=0;j<3;j++){
          const u=3*vertex(t+j),v=3*vertex(t+(j+1)%3);
          const before=length(rest,u,v),after=length(posed,u,v);
          if(before>1e-16)ratio=Math.max(ratio,after/before,before/Math.max(1e-20,after));
        }
        triangles++;
        if(ratio>6.25){
          flagged++;
          if(targets&&(!focus||focus===joint)){
            if(!targets.has(mesh))targets.set(mesh,new Set());
            for(let j=0;j<3;j++)targets.get(mesh)!.add(vertex(t+j));
          }
        }
        if(ratio>worst){worst=ratio;at=vertex(t)}
      }
      if(flagged)findings.push({mesh:name,meshIndex:meshes,joint,triangles,flagged,worstRatio:Math.sqrt(worst),vertex:at});
    }
  });
  if(!meshes)warnings.push('No skinned meshes loaded');
  if(!poses.size)warnings.push('No supported bend could be tested');
  return {meshes,vertices,invalid,repaired,unbound,poses:[...poses],warnings,
    findings:findings.sort((a,b)=>b.flagged-a.flagged),undo:()=>undo.forEach(fn=>fn())};
}

// Trial one local smoothing pass. Preserve each vertex's existing bone set.
// Accept only if no pose adds flagged triangles or a higher worst strain.
export function relaxRig(root:Object3D,focus:string){
  const strength=.25;
  const targets=new Map<SkinnedMesh,Set<number>>();
  const before=examineRig(root,false,targets,focus);
  const revert:Array<()=>void>=[];
  const undo=()=>revert.forEach(fn=>fn());
  if(before.invalid||before.warnings.length)return {report:before,saved:0,undo};
  try{
    for(const [mesh,vertices] of targets){
      const g=mesh.geometry;
      if(!g.index)continue;
      const ids=g.getAttribute('skinIndex'),w=g.getAttribute('skinWeight');
      const links=new Map<number,Set<number>>();
      for(const u of vertices)links.set(u,new Set());
      for(let f=0;f<g.index.count;f+=3){
        for(let j=0;j<3;j++){
          const u=g.index.getX(f+j),v=g.index.getX(f+(j+1)%3);
          links.get(u)?.add(v);links.get(v)?.add(u);
        }
      }
      const next=new Float32Array(w.count*4);
      for(let u=0;u<w.count;u++)for(let j=0;j<4;j++)next[u*4+j]=w.getComponent(u,j);
      for(const [u,neighbors] of links){
        if(!neighbors.size)continue;
        let sum=0;
        for(let j=0;j<4;j++){
          if(!w.getComponent(u,j))continue;
          let mean=0;
          for(const v of neighbors)for(let k=0;k<4;k++){
            if(ids.getComponent(u,j)===ids.getComponent(v,k))mean+=w.getComponent(v,k);
          }
          sum+=next[u*4+j]=(1-strength)*w.getComponent(u,j)+strength*mean/neighbors.size;
        }
        for(let j=0;j<4;j++)next[u*4+j]/=sum;
      }
      const copy=g.clone();
      copy.setAttribute('skinWeight',new Float32BufferAttribute(next,4));
      mesh.geometry=copy;
      revert.push(()=>{if(mesh.geometry===copy){mesh.geometry=g;copy.dispose()}});
    }
    const after=examineRig(root);
    const total=(r:typeof before)=>r.findings.reduce((s,x)=>s+x.flagged,0);
    const saved=total(before)-total(after);
    const safe=after.findings.every(x=>before.findings.some(y=>y.meshIndex===x.meshIndex&&y.joint===x.joint&&
      y.flagged>=x.flagged&&y.worstRatio+.00001>=x.worstRatio));
    if(safe&&saved>0&&!after.invalid&&!after.warnings.length)return {report:after,saved,undo};
    undo();return {report:before,saved:0,undo};
  }catch(e){undo();throw e}
}
