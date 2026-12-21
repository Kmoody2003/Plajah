import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// The horizontal cross section follows the nose rather than a flat insert.
// Stations run bottom to top as [height, half width] in local metres.
export function grilleInsert(stations:[number,number][],depth:(x:number,y:number)=>number,level:number){
  const frame:T.BufferGeometry[]=[],metal:T.BufferGeometry[]=[],dark:T.BufferGeometry[]=[];
  const bottom=stations[0][0],top=stations[stations.length-1][0],mid=(bottom+top)/2;
  const width=(y:number)=>{
    const j=stations.findIndex(([h])=>h>=y);
    if(j<=0)return stations[j===0?0:stations.length-1][1];
    const [h,w]=stations[j-1],[H,W]=stations[j];
    return w+(W-w)*(y-h)/(H-h);
  };
  // Loft a closed perimeter with a return down to the radiator.
  function surround(rows:number[][]){
    const contour=[...stations.map(([h,w])=>[w,h]),...stations.slice().reverse().map(([h,w])=>[-w,h])];
    const path:number[][]=[];
    contour.forEach(([x,y],i)=>{
      const [X,Y]=contour[(i+1)%contour.length],n=Math.abs(X-x)>.25?(level===2?6:16):1;
      for(let j=0;j<n;j++)path.push([x+(X-x)*j/n,y+(Y-y)*j/n]);
    });
    const p:number[]=[],idx:number[]=[];
    const n=rows.length;
    for(const [i,[x,y]] of path.entries()){
      for(const [j,[inset,z]] of rows.entries()){
        const X=x*(1-inset/width(mid)),Y=y+(mid-y)*inset*2/(top-bottom);
        p.push(X,Y,depth(X,Y)+z);
        const a=i*n+j,b=((i+1)%path.length)*n+j;
        if(j)idx.push(a-1,b-1,a,b-1,b,a);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(idx);g.computeVertexNormals();
    return g;
  }
  dark.push(surround([[-.004,-.039],[0,0],[.004,.004],[.016,.003],[.021,-.003],[.021,-.086]]));
  frame.push(surround([[.005,.004],[.006,.006],[.009,.006],[.011,.003]]));
  function bar(out:T.BufferGeometry[],x:number,y:number,z:number,w:number,h:number,d:number,count=1){
    const g=new T.BoxGeometry(w,h,d,count,1,1).translate(x,y,z),p=g.attributes.position;
    for(let i=0;i<p.count;i++)p.setZ(i,p.getZ(i)+depth(p.getX(i),p.getY(i)));
    g.computeVertexNormals();out.push(g);
  }
  const rows=level===2?4:7;
  for(let i=0;i<rows;i++){
    const y=bottom+.03+(top-bottom-.06)*i/(rows-1);
    const w=2*(width(y)-.014);
    bar(metal,0,y,-.034,w,.010,.029,level===2?6:16);
    if(!level)bar(metal,0,y+.004,-.019,w,.002,.004,16);
  }
  for(const s of [-1,1])for(const x of [.096,.204,.309])
    bar(metal,s*x,mid,-.058,.009,top-bottom-.035,.022);
  // Back panel follows the aperture so it cannot extend beyond the bumper.
  for(let i=1;i<stations.length;i++){
    const [a,w]=stations[i-1],[b,v]=stations[i];
    bar(dark,0,(a+b)/2,-.084,2*Math.max(w,v),b-a+.001,.006,8);
  }
  function pack(list:T.BufferGeometry[]){
    const g=mergeGeometries(list.map(part=>part.toNonIndexed().deleteAttribute('uv')));
    g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i));
    g.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
    return g;
  }
  return {rim:pack(frame),slats:pack(metal),back:pack(dark)};
}
