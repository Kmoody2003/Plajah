// Longitudinal lofts for Apex series bodywork. Each station is in metres.
import * as T from 'three';
export type Station = [z:number, halfWidth:number, bottom:number, top:number];

// Slope-limited cubic interpolation keeps each section between its authored
// neighbours. An unrestricted spline can push a fender through a tyre.
export function raceLoft(stations:Station[], x:number, lean:boolean) {
  const rings = lean ? 32 : 56;
  const steps = lean ? 3 : 6;
  const positions:number[] = [], indices:number[] = [];
  const slope = (i:number,c:number) => {
    const a=stations[i], b=stations[i+1];
    return (b[c]-a[c])/(b[0]-a[0]);
  };
  function tangent(i:number,c:number) {
    if(i===0)return slope(0,c);
    if(i===stations.length-1)return slope(i-1,c);
    const a=slope(i-1,c),b=slope(i,c);
    return a*b<=0 ? 0 : 2*a*b/(a+b);
  }
  for(let i=0;i<stations.length-1;i++){
    const a=stations[i], b=stations[i+1], dz=b[0]-a[0];
    for(let s=i===0?0:1;s<=steps;s++){
      const t=s/steps, u=1-t;
      const interp=(c:number)=>a[c]*u*u*(1+2*t)+b[c]*t*t*(1+2*u)
        +dz*t*u*(u*tangent(i,c)-t*tangent(i+1,c));
      const w=interp(1),lo=interp(2),hi=interp(3),base=positions.length/3;
      for(let j=0;j<rings;j++){
        // Radial superellipse avoids widely spaced samples across the crown.
        const angle=2*Math.PI*j/rings, cs=Math.cos(angle),sn=Math.sin(angle);
        const r=(Math.abs(cs)**3.45+Math.abs(sn)**3.45)**(-1/3.45);
        positions.push(x+w*r*cs,(hi+lo+(hi-lo)*r*sn)/2,a[0]+dz*t);
        if(base){
          const k=base+j,n=base+(j+1)%rings;
          indices.push(k-rings,n-rings,k,k,n-rings,n);
        }
      }
    }
  }
  // Separate cap vertices prevent a fan of highlights across the body.
  const last=positions.length/3-rings;
  for(const start of [0,last]){
    const offset=positions.length/3;
    positions.push(...positions.slice(start*3,(start+rings)*3));
    for(let j=1;j<rings-1;j++){
      if(start)indices.push(offset,offset+j,offset+j+1);
      else indices.push(offset,offset+j+1,offset+j);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
