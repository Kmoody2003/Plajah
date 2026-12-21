import * as T from 'three';

// Door glass profiles in longitudinal and vertical metres, counterclockwise.
// Only the outboard shell is eligible. Keep mirrors and the cabin untouched.
interface WindowProfile { minX:number; maxX:number; outline:[number,number][] }
const profiles:Record<string,WindowProfile>={
  vesper_51:{minX:.246,maxX:.512,outline:[[-.485,.752],[.503,.712],[.308,.893],[-.046,.998],[-.293,.963],[-.481,.839]]},
  vortex_wrc05:{minX:.49,maxX:.812,outline:[[-1.38,1.038],[.672,.984],[.639,1.073],[.209,1.326],[-.52,1.375],[-1.22,1.322],[-1.38,1.213]]},
  transam_19:{minX:.523,maxX:.766,outline:[[-.755,1.013],[.64,.984],[.188,1.242],[-.45,1.26],[-.72,1.179]]},
  vortex_gt42:{minX:.51,maxX:.803,outline:[[-1.08,1.052],[.677,.968],[.29,1.18],[-.11,1.298],[-.62,1.28],[-1.03,1.135]]},
  kronos_88:{minX:.532,maxX:.783,outline:[[-1.11,1.021],[.695,.97],[.244,1.314],[-.12,1.368],[-.817,1.348],[-1.11,1.246]]},
  corsair:{minX:.57,maxX:.808,outline:[[-.93,1.055],[.47,1.016],[.43,1.064],[.06,1.235],[-.18,1.27],[-.55,1.27],[-.82,1.22],[-.93,1.14]]},
  solstice:{minX:.55,maxX:.80,outline:[[-.88,1.055],[.79,1.012],[.74,1.077],[.32,1.257],[.06,1.308],[-.34,1.32],[-.72,1.281],[-.88,1.20]]},
  voltstrike:{minX:.495,maxX:.76,outline:[[-.90,.858],[.69,.795],[.60,.902],[.33,1.032],[.10,1.072],[-.27,1.067],[-.58,1.02],[-.90,.92]]},
};

// Clip just the boundary triangles. All fragments retain their winding, UVs,
// smooth normals and existing classification outside the measured opening.
export function cutSideGlass(g:T.BufferGeometry,id:string,original:Uint8Array|null){
  const profile=profiles[id];
  if(!profile)return original;
  const p=g.getAttribute('position'),ix=g.index;
  const attrs=Object.entries(g.attributes);
  const extra=attrs.map(()=>[] as number[]);
  const pi=attrs.findIndex(([key])=>key==='position');
  const read=(i:number,c:number)=>i<p.count?p.getComponent(i,c):extra[pi][3*(i-p.count)+c];
  function vertex(a:number,b:number,t:number){
    if(t<=1e-7)return a;
    if(t>=1-1e-7)return b;
    const v=p.count+extra[pi].length/3;
    attrs.forEach(([,attr],k)=>{
      const data=extra[k],size=attr.itemSize;
      const get=(i:number,j:number)=>i<p.count?attr.getComponent(i,j):data[(i-p.count)*size+j];
      for(let j=0;j<size;j++)data.push(get(a,j)*(1-t)+get(b,j)*t);
    });
    return v;
  }
  const planes=profile.outline.map(([z,y],i,points)=>{
    const [Z,Y]=points[(i+1)%points.length];
    return (v:number)=>(Z-z)*(read(v,1)-y)-(Y-y)*(read(v,2)-z);
  });
  const triangles:number[]=[],classes:number[]=[];
  function emit(poly:number[],kind:number){
    for(let j=2;j<poly.length;j++){
      const a=poly[0],b=poly[j-1],c=poly[j];
      if(a===b||b===c||a===c)continue;
      triangles.push(a,b,c);classes.push(kind);
    }
  }
  const at=(n:number)=>ix?ix.getX(n):n;
  const count=ix?.count??p.count;
  for(let i=0;i<count;i+=3){
    const a=at(i),b=at(i+1),c=at(i+2),kind=original?.[i/3]??0;
    const x=Math.abs((p.getX(a)+p.getX(b)+p.getX(c))/3);
    if(kind!==0||x<profile.minX||x>profile.maxX||Math.max(p.getY(a),p.getY(b),p.getY(c))<.79 ||
      planes.some(f=>f(a)<0&&f(b)<0&&f(c)<0)){
      triangles.push(a,b,c);classes.push(kind);continue;
    }
    let poly=[a,b,c];
    for(const plane of planes){
      if(poly.length<3)break;
      if(poly.every(v=>plane(v)>=0))continue;
      const inside:number[]=[],outside:number[]=[];
      let prev=poly[poly.length-1],d=plane(prev);
      for(const v of poly){
        const e=plane(v);
        if((d>=0)!==(e>=0)){
          const cut=vertex(prev,v,d/(d-e));
          inside.push(cut);outside.push(cut);
        }
        (e>=0?inside:outside).push(v);
        prev=v;d=e;
      }
      emit(outside,kind);
      poly=inside;
    }
    emit(poly,1);
  }
  if(extra[pi].length){
    attrs.forEach(([name,attr],k)=>{
      const data=new Float32Array(attr.count*attr.itemSize+extra[k].length);
      for(let i=0;i<attr.count;i++)for(let j=0;j<attr.itemSize;j++)data[i*attr.itemSize+j]=attr.getComponent(i,j);
      data.set(extra[k],attr.count*attr.itemSize);
      g.setAttribute(name,new T.BufferAttribute(data,attr.itemSize));
    });
    g.setIndex(triangles);
    g.normalizeNormals();
  }
  return Uint8Array.from(classes);
}
