import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { CadMesh, CadModel } from './model';
import { meshBounds, meshStats, weld } from './mesh';

function surface(part: CadMesh) {
  const geo = new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(part.positions,3));
  // BVH construction may reorder indices. The editable model must remain unchanged.
  geo.setIndex(new BufferAttribute(part.indices.slice(),1));
  const tree = new MeshBVH(geo);
  return { geo, tree };
}

function contains(part: CadMesh, tree: MeshBVH, other: CadMesh) {
  const soup = new Float32Array(part.indices.length*3);
  part.indices.forEach((v,i)=>soup.set(part.positions.subarray(v*3,v*3+3),i*3));
  const indexed = weld(soup);
  if (!meshStats(indexed.positions,indexed.indices).watertight) return null;
  const origin = new Vector3().fromArray(other.positions,other.indices[0]*3);
  const votes = [[1,.357,.133],[.217,1,.663],[.314,.123,1]].map(d =>
    tree.raycast(new Ray(origin,new Vector3(...d).normalize()),DoubleSide).length % 2);
  return votes.every(v=>v===votes[0]) ? votes[0]===1 : null;
}

export function checkPair(a: CadMesh,b: CadMesh) {
  if (!a.indices.length || !b.indices.length) return 'Missing triangles';
  const left = surface(a), right = surface(b);
  try {
    if (left.tree.intersectsGeometry(right.geo,new Matrix4())) return 'Surface intersection or contact';
    const insideA = contains(a,left.tree,b), insideB = contains(b,right.tree,a);
    if (insideA || insideB) return 'Probable containment';
    return insideA === null || insideB === null ? 'No surface crossing · containment uncertain' : 'No crossing or containment detected';
  } finally { left.geo.dispose(); right.geo.dispose(); }
}

export type Mate = { moving:string; fixed:string; axis:0|1|2; mode:'center'|'flush'|'after'|'before'; gap:number };
export function mates(m:CadModel):Mate[] {
  const raw = m.meta.plajahMates;
  if (!raw) return [];
  const result = JSON.parse(raw);
  if (!Array.isArray(result) || result.some(r=>!r || typeof r.moving!=='string' || typeof r.fixed!=='string' ||
    ![0,1,2].includes(r.axis) || !['center','flush','after','before'].includes(r.mode) || !Number.isFinite(r.gap))) throw Error('Invalid assembly constraints');
  return result;
}

// Acyclic translation constraints, one parent per axis. Solve from the fixed part outward.
export function mateParts(model:CadModel, rule:Mate, remove=false):CadModel {
  if (model.is2D || model.format==='ifc') throw Error('Use an editable 3D assembly');
  const rules = mates(model).filter(r=>r.moving!==rule.moving || r.axis!==rule.axis);
  if (!remove) rules.push(rule);
  const meta = {...model.meta, plajahMates:JSON.stringify(rules)};
  mates({...model,meta});
  if (!Number.isFinite(rule.gap)) throw Error('Enter a finite gap');
  const grouped = new Map<string,CadMesh[]>();
  for (const m of model.meshes) {
    const id=m.elementId || m.id;
    if(!grouped.has(id)) grouped.set(id,[]);
    grouped.get(id)!.push(m);
  }
  const bounds = new Map([...grouped].map(([id,parts])=>[id,meshBounds(parts)]));
  const offsets = new Map<string,number[]>();
  for (const k of [0,1,2]) {
    const pending = new Map(rules.filter(r=>r.axis===k).map(r=>[r.moving,r]));
    while (pending.size) {
      const size = pending.size;
      for (const [id,r] of pending) {
        if (pending.has(r.fixed)) continue;
        const a=bounds.get(id), b=bounds.get(r.fixed);
        if (!a || !b) throw Error('Select two existing parts');
        const shift = r.mode==='before' ? b.min[k]-a.max[k] : r.mode==='center' ? (b.min[k]+b.max[k]-a.min[k]-a.max[k])/2 :
          (r.mode==='after' ? b.max[k] : b.min[k])-a.min[k];
        const delta=shift+r.gap;
        const d=offsets.get(id) ?? [0,0,0];
        d[k]=delta; offsets.set(id,d);
        a.min[k]+=delta; a.max[k]+=delta;
        pending.delete(id);
      }
      if (pending.size===size) throw Error('Circular assembly constraint');
    }
  }
  const meshes=model.meshes.map(m=>{
    const d=offsets.get(m.elementId || m.id);
    if(!d || d.every(n=>!n)) return m;
    const positions=m.positions.map((n,i)=>n+d[i%3]);
    if(!positions.every(Number.isFinite)) throw Error('Offset outside mesh range');
    return {...m,positions};
  });
  return {...model,meshes,meta,bounds:meshBounds(meshes)};
}

// Rank contacts by the translation required to bring bounding faces together.
// Only propose a face when the two projected footprints overlap.
export function suggestMate(model:CadModel,moving:string):Mate|null {
 const groups=new Map<string,CadMesh[]>();
 for(const mesh of model.meshes){
   const id=mesh.elementId||mesh.id;
   if(!groups.has(id))groups.set(id,[]);
   groups.get(id)!.push(mesh);
 }
 const source=groups.get(moving);
 if(!source)return null;
 const a=meshBounds(source);
 let best:Mate|null=null, distance=Infinity;
 const existing=mates(model);
 for(const [fixed,parts] of groups){
   if(fixed===moving)continue;
   const b=meshBounds(parts);
   for(const axis of [0,1,2] as const){
     if(existing.some(r=>r.moving===moving&&r.axis===axis))continue;
     if([0,1,2].some(k=>k!==axis && Math.min(a.max[k],b.max[k])<=Math.max(a.min[k],b.min[k])))continue;
     const after=Math.abs(b.max[axis]-a.min[axis]),before=Math.abs(a.max[axis]-b.min[axis]);
     const move=Math.min(after,before);
     if(move>=distance)continue;
     const chain=new Set([moving]);
     let id:string|undefined=fixed;
     while(id && !chain.has(id)){
       chain.add(id);
       id=existing.find(r=>r.axis===axis&&r.moving===id)?.fixed;
     }
     if(id)continue;
     distance=move;
     best={moving,fixed,axis,mode:after<=before?'after':'before',gap:0};
   }
 }
 return best;
}
