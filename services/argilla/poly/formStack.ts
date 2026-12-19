import { subdivide, type PolyMesh, type V3 } from './polyMesh';

export type FormKind='bend'|'twist'|'taper'|'row'|'ring';
export type FormStep={kind:FormKind;axis:0|1|2;amount:number;copies:number;enabled:boolean};
export function step(kind:FormKind):FormStep {
  return {kind,axis:kind==='row'?0:1,amount:({bend:60,twist:90,taper:40,row:120,ring:150})[kind],copies:kind==='ring'?8:3,enabled:true};
}
const limit=180000;
export function buildForm(source:PolyMesh, smooth:number, steps:FormStep[]) {
  let mesh=source;
  if(!mesh.verts.length || !mesh.faces.length)return mesh;
  for(let i=0;i<smooth;i++){
    if(mesh.faces.reduce((n,f)=>n+f.length,0)>limit) throw Error('Choose a lower smoothing level to keep editing responsive.');
    mesh=subdivide(mesh);
  }
  for(const s of steps){
    if(!s.enabled)continue;
    const k=s.axis,a=(k+1)%3,b=(k+2)%3;
    const repeat=s.kind==='row'||s.kind==='ring';
    const n=repeat?s.copies:1;
    if(!Number.isInteger(n)||n<1||n>64||!Number.isFinite(s.amount))throw Error('Check effect settings.');
    if(n*Math.max(mesh.verts.length,mesh.faces.length)>limit)throw Error('Reduce copies or smoothing to keep the preview responsive.');
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const p of mesh.verts)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i]);}
    const c=lo.map((v,i)=>(v+hi[i])/2), span=hi[k]-lo[k];
    if(!repeat && span<1e-9)throw Error('Choose an axis along the model.');
    const verts:V3[]=[],faces:number[][]=[];
    for(let j=0;j<n;j++){
      const base=verts.length;
      const phase=2*Math.PI*j/n;
      for(const p of mesh.verts){
        const v:V3=[...p], x=p[a]-c[a], y=p[b]-c[b], z=p[k]-c[k];
        const t=span>0?z/span:0, rad=s.amount*Math.PI/180;
        if(s.kind==='row'){
          v[k]+=(j-(n-1)/2)*(span||Math.max(hi[a]-lo[a],hi[b]-lo[b]))*s.amount/100;
        } else if(s.kind==='taper'){
          const scale=Math.max(0.02,1-(t+0.5)*s.amount/100);
          v[a]=c[a]+x*scale;v[b]=c[b]+y*scale;
        } else if(s.kind==='bend'){
          if(Math.abs(rad)>1e-7){
            const radius=span/rad;
            v[a]=c[a]+radius+(x-radius)*Math.cos(t*rad);
            v[k]=c[k]+(radius-x)*Math.sin(t*rad);
          }
        } else {
          const angle=repeat?phase:t*rad;
          const r=repeat?Math.max(hi[a]-lo[a],hi[b]-lo[b])*s.amount/100:0;
          v[a]=c[a]+(x+r)*Math.cos(angle)-y*Math.sin(angle);
          v[b]=c[b]+(x+r)*Math.sin(angle)+y*Math.cos(angle);
        }
        verts.push(v);
      }
      if(repeat)for(const f of mesh.faces)faces.push(f.map(i=>i+base));
    }
    mesh={verts,faces:repeat?faces:mesh.faces};
  }
  return mesh;
}
