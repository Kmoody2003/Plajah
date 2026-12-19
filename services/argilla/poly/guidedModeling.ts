import {step,type FormStep} from './formStack';
import {edgeKey,faceNormal,toTriangles,type PolyMesh,type V3} from './polyMesh';

export function describeForm(text:string):FormStep[] {
  const phrases=text.trim().toLowerCase().split(/\s*(?:,|;|\bthen\b|\band\b)\s*/);
  if(phrases.length>8)throw Error('Use up to eight effects.');
  return phrases.map(phrase=>{
    const match=/^(bend|twist|taper|row|ring)(?:\s+(?:of\s+)?(-?\d+)(?:°|%| degrees?)?)?(?:\s+(?:on |around |along )?([xyz]))?$/.exec(phrase);
    if(!match)throw Error('Try “twist 90 Y, taper 30%, ring of 6”.');
    const s=step(match[1] as FormStep['kind']);
    if(match[3])s.axis='xyz'.indexOf(match[3]) as FormStep['axis'];
    if(match[2]){
      const v=Number(match[2]);
      if(s.kind==='ring'||s.kind==='row'){
        if(v<2||v>32)throw Error('Choose 2 to 32 copies.');
        s.copies=v;
      }else{
        const [lo,hi]=s.kind==='bend'?[-180,180]:s.kind==='taper'?[-100,98]:[-360,360];
        if(v<lo||v>hi)throw Error('Choose '+lo+' to '+hi+' for '+s.kind+'.');
        s.amount=v;
      }
    }
    return s;
  });
}

export type Finish={color:string;roughness:number;metalness:number};
export const defaultFinish:Finish={color:'#a9a6ad',roughness:0.6,metalness:0};
export function sampleFinish(data:Uint8ClampedArray):Finish{
  const rgb=[0,0,0];let n=0,y=0,yy=0;
  for(let i=0;i<data.length;i+=4){
    if(data[i+3]<128)continue;
    const l=(data[i]*0.2126+data[i+1]*0.7152+data[i+2]*0.0722)/255;
    y+=l;yy+=l*l;n++;
    for(let c=0;c<3;c++)rgb[c]+=data[i+c];
  }
  if(!n)throw Error('No visible pixels in the sample.');
  const contrast=Math.sqrt(Math.max(0,yy/n-(y/n)**2));
  return {color:'#'+rgb.map(v=>Math.round(v/n).toString(16).padStart(2,'0')).join(''),
    roughness:Math.round(Math.max(0.25,0.7-contrast)*100)/100,metalness:0};
}

export interface Outline { aspect:number; rows:[number,number][] }
export function traceOutline(mask:Uint8Array,w:number,h:number):Outline {
  if(mask.length!==w*h)throw Error('Invalid image size');
  const rows:[number,number][]=[];
  let left=w,right=-1;
  for(let y=0;y<h;y++){
    let lo=w,hi=-1;
    for(let x=0;x<w;x++)if(mask[y*w+x]){lo=Math.min(lo,x);hi=x;}
    if(hi>=lo){left=Math.min(left,lo);right=Math.max(right,hi);}
    rows.push([lo,hi]);
  }
  const first=rows.findIndex(([a,b])=>a<=b);
  let last=h-1;
  while(last>=0 && rows[last][0]>rows[last][1])last--;
  if(last-first<4||right-left<2)throw Error('Use a clear outline with a transparent or plain background.');
  const span=last-first+1,mid=(left+right+1)/2;
  return {aspect:(right-left+1)/span, rows:rows.slice(first,last+1).map(([a,b])=>
    a>b?[NaN,NaN]:[(a-mid)/span,(b+1-mid)/span])};
}

// The guide only changes the chosen horizontal axis. Keep vertical proportions and depth intact.
export function fitOutline(mesh:PolyMesh,guide:Outline,axis:0|2,strength:number):PolyMesh{
  if(!mesh.verts.length)return mesh;
  const n=Math.min(128,guide.rows.length),min=new Float64Array(n).fill(Infinity),max=new Float64Array(n).fill(-Infinity);
  let top=-Infinity,bottom=Infinity,left=Infinity,right=-Infinity;
  for(const p of mesh.verts){top=Math.max(top,p[1]);bottom=Math.min(bottom,p[1]);left=Math.min(left,p[axis]);right=Math.max(right,p[axis]);}
  const height=top-bottom,center=(left+right)*0.5;
  if(height<1e-8||right-left<1e-8)throw Error('Choose a view with visible width and height.');
  const row=(p:V3)=>Math.round((top-p[1])/height*(n-1));
  for(const v of mesh.verts){const i=row(v);min[i]=Math.min(min[i],v[axis]);max[i]=Math.max(max[i],v[axis]);}
  const verts=mesh.verts.map((p):V3=>{
    const i=row(p),span=max[i]-min[i];
    const [a,b]=guide.rows[Math.round(i/(n-1)*(guide.rows.length-1))];
    const v:V3=[...p];
    if(!Number.isFinite(a))return v;
    const t=span<1e-8?0.5:(p[axis]-min[i])/span;
    const goal=center+height*(a+t*(b-a));
    v[axis]+=Math.max(0,Math.min(1,strength))*(goal-v[axis]);
    return v;
  });
  return {verts,faces:mesh.faces};
}

// Split edges at the view silhouette. Both incident triangles share the midpoint.
export function refineContour(mesh:PolyMesh,view:V3):PolyMesh{
  const {indices}=toTriangles(mesh);
  if(indices.length>360000)throw Error('Reduce the mesh before adding contour detail.');
  const marks=new Map<string,number>(), triangles:number[][]=[];
  for(let i=0;i<indices.length;i+=3){
    const f=[indices[i],indices[i+1],indices[i+2]];
    triangles.push(f);
    const normal=faceNormal(mesh,f), dot=normal.reduce((t,v,k)=>t+v*view[k],0);
    for(let j=0;j<3;j++){
      const key=edgeKey(f[j],f[(j+1)%3]);
      marks.set(key,(marks.get(key)??0)|(dot>=0?1:2));
    }
  }
  const verts=mesh.verts.map(v=>[...v] as V3),faces:number[][]=[],split=new Map<string,number>();
  for(const f of triangles){
    const ring:number[]=[];
    for(let j=0;j<3;j++){
      const a=f[j],b=f[(j+1)%3],key=edgeKey(a,b);
      ring.push(a);
      if(marks.get(key)!==3)continue;
      if(!split.has(key))split.set(key,verts.push(verts[a].map((v,k)=>(v+verts[b][k])/2) as V3)-1);
      ring.push(split.get(key)!);
    }
    if(ring.length===3){faces.push(f);continue;}
    const c=verts.push([0,1,2].map(k=>f.reduce((t,i)=>t+verts[i][k],0)/3) as V3)-1;
    for(let i=0;i<ring.length;i++)faces.push([c,ring[i],ring[(i+1)%ring.length]]);
  }
  return split.size?{verts,faces}:mesh;
}
