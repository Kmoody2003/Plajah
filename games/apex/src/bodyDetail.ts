import * as T from 'three';
import type { ScanSpec } from './scancar';

// Project the panel paths onto the actual skin. Bin the rays by longitudinal
// position so we walk the scan once, even on the showroom mesh.
export function bodyDetail(spec: ScanSpec, skins: T.BufferGeometry[], origin: T.Vector3, part: string, folded: boolean, textured: boolean, physicalHood=false) {
  const bins = new Map<number, T.Ray[]>();
  const depth = new Map<T.Ray, T.Vector3>();
  const bin = (z: number) => Math.floor(z * 32);
  function sample(side: number, h: number, z: number) {
    const r = new T.Ray(new T.Vector3(side ? side*3 : h, side ? h : 3, z).add(origin), new T.Vector3(-side, side ? 0 : -1, 0));
    const key = bin(r.origin.z);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key)!.push(r);
    return r;
  }
  const paths: T.Ray[][] = [], ducts: T.Ray[][] = [];
  const gl = spec.glass, w = spec.wheels;
  const panels = textured ? spec.textured?.panels as Record<string,{z?:number[],y?:number[],box?:number[][],beltY?:number}> | undefined : undefined;
  function line(side: number, a: number, z: number, b: number, end: number) {
    const n = Math.ceil(Math.hypot(b-a,end-z)/0.035);
    paths.push(Array.from({length:n+1},(_,i)=>sample(side,a+(b-a)*i/n,z+(end-z)*i/n)));
  }
  for (const side of [1,-1]) {
    const key = side === 1 ? 'doorL' : 'doorR';
    const door = panels?.[key];
    const [rear,front] = door?.z ?? [gl.doorRear,gl.doorFront];
    const sill = door?.y?.[0] ?? 0.31, belt = door?.beltY ?? gl.belt;
    if (folded || part === key) {
      line(side,sill,rear+0.004,belt,rear+0.004);
      line(side,sill,front-0.004,belt,front-0.004);
      line(side,sill+0.004,rear+0.004,sill+0.004,front-0.004);
    }
    if (part !== 'body' || textured) continue;
    const start = w.rearZ+w.tyreR+0.04;
    const span = Math.min(0.28,rear-start-0.04);
    if (span < 0.12) continue;
    const y = Math.min(belt-0.14,w.centreY+0.32);
    ducts.push([[0,0],[0,1],[-0.22,0.72],[-0.22,0.08]].map(([dy,k])=>sample(side,y+dy,start+span*k)));
  }
  if (!physicalHood && (folded || part === 'hood')) {
    const [lo,hi] = panels?.hood?.box ?? spec.panelBoxes?.hood ?? [[-0.74,0.78,gl.windBase+0.04],[0.74,1.3,2.02]];
    const l=lo[0]+0.004, r=hi[0]-0.004, back=lo[2]+0.004, front=hi[2]-0.004;
    line(0,l,back,l,front); line(0,r,back,r,front);
    line(0,l,front,r,front); line(0,l,back,r,back);
  }
  if (!bins.size) return;
  const a=new T.Vector3(), b=a.clone(), c=a.clone(), hit=a.clone();
  for (const geo of skins) {
    const p=geo.attributes.position, ix=geo.index;
    for(let i=0;i<(ix?.count ?? p.count);i+=3) {
      a.fromBufferAttribute(p,ix?ix.getX(i):i);
      b.fromBufferAttribute(p,ix?ix.getX(i+1):i+1);
      c.fromBufferAttribute(p,ix?ix.getX(i+2):i+2);
      const last=bin(Math.max(a.z,b.z,c.z));
      for(let k=bin(Math.min(a.z,b.z,c.z));k<=last;k++) {
        const rays=bins.get(k); if (!rays) continue;
        for(const ray of rays) {
          if (!ray.intersectTriangle(a,b,c,false,hit)) continue;
          if (ray.direction.y ? hit.y-origin.y<0.58 : (origin.x-hit.x)*ray.direction.x<0.48) continue;
          const old=depth.get(ray);
          if (!old || ray.origin.distanceToSquared(hit)<ray.origin.distanceToSquared(old)) depth.set(ray,hit.clone());
        }
      }
    }
  }
  const positions:number[]=[], colors:number[]=[];
  function quad(p:T.Vector3,q:T.Vector3,r:T.Vector3,s:T.Vector3,v:number) {
    for(const pt of [p,q,r,p,r,s]) {positions.push(pt.x,pt.y,pt.z); colors.push(v,v,v*1.05);}
  }
  for(const path of paths) for(let i=1;i<path.length;i++) {
    const p=depth.get(path[i-1]), q=depth.get(path[i]);
    if(!p || !q || p.distanceToSquared(q)>0.0064) continue;
    const n=path[i].direction.clone().multiplyScalar(-0.002);
    const t=q.clone().sub(p).cross(n).setLength(0.0026);
    const u=p.clone().add(n),v=q.clone().add(n);
    quad(u.clone().sub(t),v.clone().sub(t),v.add(t),u.add(t),0.006);
  }
  for(const rays of ducts) {
    if(rays.some(r=>!depth.has(r))) continue;
    const base=rays.map(r=>depth.get(r)!.clone().addScaledVector(r.direction,-0.006));
    if(Math.max(...base.map(p=>p.x))-Math.min(...base.map(p=>p.x))>0.09) continue;
    const lip=base.map((p,i)=>p.clone().addScaledVector(rays[i].direction,i===1||i===2?-0.014:-0.038));
    quad(base[0],base[1],base[2],base[3],0.004);
    for(let i=0;i<4;i++) {const j=(i+1)%4;quad(base[i],base[j],lip[j],lip[i],0.065);}
    for(const t of [0.24,0.48,0.72]) {
      const edge=(v:T.Vector3[],i:number)=>v[i].clone().lerp(v[3-i],t);
      const u=edge(lip,0),v=edge(lip,1);
      u.y+=0.012;v.y+=0.012;
      quad(edge(base,0),edge(base,1),v,u,0.12);
    }
  }
  if(!positions.length) return;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  const m=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,roughness:0.47,metalness:0.35,side:T.DoubleSide}));
  m.name='panel-reveals'; m.userData.lining=true;
  return m;
}
