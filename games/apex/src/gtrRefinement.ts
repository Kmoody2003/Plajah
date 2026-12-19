import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

type Parts = Record<string,T.BufferGeometry>;
const cache = new Map<number, Parts>();

// Ease the measured arch crowns toward the 320 mm tyre envelope. Apply the
// same continuous transform to paint, seals and trim to keep cut edges joined.
function archLift(x:number,y:number,z:number) {
  const front=z>0, dz=z-(front?1.50:-1.09);
  const ease=T.MathUtils.smoothstep;
  return (front?0.012:-0.113)*ease(Math.abs(x),0.57,0.735)
    *ease(y,0.27,front?0.59:0.75)*(1-ease(y,front?0.625:0.80,1.01))
    *(1-ease(Math.abs(dz),0.095,front?0.395:0.475));
}

export function fitGtrArches(g:T.BufferGeometry){
  const p=g.attributes.position,n=g.attributes.normal;
  const normal=new T.Vector3(),e=0.0001;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    // Tuck the old bumper guards into the new rolled face, including
    // material boundaries. Leave the grille and chin spoiler in place.
    if(z>2.105 && y>0.325 && y<0.61){
      const ease=T.MathUtils.smoothstep;
      const band=ease(y,0.325,0.37)*(1-ease(y,0.535,0.61));
      const guard=1-ease(Math.abs(Math.abs(x)-0.36),0.03,0.09);
      const wrap=ease(Math.abs(x),0.64,0.78);
      const tuck=band*guard*ease(z,2.14,2.205);
      p.setY(i,y+(0.45-y)*0.61*tuck);
      p.setZ(i,z-band*ease(z,2.105,2.19)*(0.067*guard+0.055*wrap));
    }
    if(Math.abs(x)<0.57 || y>1.01 || y<0.27)continue;
    const h=archLift(x,y,z);
    if(!h)continue;
    p.setY(i,y+h);
    // Inverse transpose of the displacement Jacobian preserves the faired normals.
    const ny=n.getY(i)/(1+(archLift(x,y+e,z)-h)/e);
    normal.set(n.getX(i)-ny*(archLift(x+e,y,z)-h)/e,ny,n.getZ(i)-ny*(archLift(x,y,z+e)-h)/e).normalize();
    n.setXYZ(i,normal.x,normal.y,normal.z);
  }
  g.boundingBox=null; g.boundingSphere=null;
}

function optics(level:number):Parts {
  const cached=cache.get(level);
  if(cached)return cached;
  const groups:Record<string,T.BufferGeometry[]>={};
  const steps=[40,24,12][level];
  const add=(key:string,g:T.BufferGeometry)=>{
    (groups[key]??=[]).push(g.index?g.toNonIndexed():g);
  };
  // A surface of revolution, local +Z toward the viewer. Rings are
  // ordered from the centre outward for a forward-facing convex cover.
  function lens(key:string,x:number,y:number,z:number,dir:number,profile:number[][]){
    const pos:number[]=[],idx:number[]=[],uv:number[]=[];
    for(const [j,[r,d]] of profile.entries())for(let k=0;k<steps;k++){
      const a=2*Math.PI*k/steps,c=Math.cos(a),s=Math.sin(a);
      pos.push(x+dir*r*c,y+r*s,z+dir*d);
      uv.push(0.5+6*r*c,0.5+6*r*s);
      const i=j*steps+k,next=j*steps+(k+1)%steps;
      if(j){idx.push(i-steps,i,next);if(j>1||profile[0][0])idx.push(i-steps,next,next-steps);}
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setIndex(idx);g.computeVertexNormals();
    add(key,g);
  }
  // Rolled steel bumper faces. The shoulders turn back into the body at
  // either end. Shared ring vertices keep reflections continuous across it.
  for(const sign of [1,-1]){
    const front=sign===1, radius=front?0.795:0.75;
    const rows=[48,32,20][level],cols=[20,14,10][level];
    const p:number[]=[],uv:number[]=[],ix:number[]=[];
    for(let i=0;i<=rows;i++){
      const t=2*i/rows-1, u=Math.abs(t);
      const depth=front?2.190-0.055*u*u-0.070*u**16:2.190-0.035*u*u-0.220*u**9;
      for(let j=0;j<cols;j++){
        const a=2*Math.PI*j/cols;
        const round=(v:number)=>Math.sign(v)*Math.abs(v)**0.70;
        const end=1-0.42*u**18;
        p.push(sign*t*radius,(front?0.449:0.466)+0.064*round(Math.sin(a))*end,sign*(depth+0.069*round(Math.cos(a))*end));
        uv.push(i/rows,j/cols);
        const k=i*cols+j,n=i*cols+(j+1)%cols;
        if(i)ix.push(k-cols,k,n,n,n-cols,k-cols);
      }
    }
    // Flat end caps with their own normals keep the side highlight continuous.
    for(const row of [0,rows]){
      const base=p.length/3;
      for(let j=0;j<cols;j++){
        const idx=(row*cols+j)*3;
        p.push(p[idx],p[idx+1],p[idx+2]);
        uv.push(row/rows,j/cols);
      }
      for(let j=1;j<cols-1;j++){
        if(row===0)ix.push(base,base+j,base+j+1);
        else ix.push(base,base+j+1,base+j);
      }
    }
    const bumper=new T.BufferGeometry();
    bumper.setAttribute('position',new T.Float32BufferAttribute(p,3));
    bumper.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    bumper.setIndex(ix);bumper.computeVertexNormals();
    add('chrome',bumper);
    if(front)for(const side of [-1,1])add('seal',new RoundedBoxGeometry(0.046,0.176,0.098,2,0.018).translate(side*0.36,0.457,2.22));
  }
  for(const side of [-1,1]){
    add('seal',new RoundedBoxGeometry(0.334,0.205,0.054,level?1:3,0.022).translate(side*0.537,0.669,2.091));
    for(const offset of [-0.079,0.079]){
      const x=side*(0.538+offset);
      lens('head',x,0.668,2.116,1,[[0,0.024],[0.026,0.022],[0.048,0.018],[0.067,0.009]]);
      lens('chrome',x,0.668,2.116,1,[[0.066,0.007],[0.068,0.016],[0.072,0.018],[0.076,0.013],[0.078,-0.004]]);
      if(level<2)lens('chrome',x,0.668,2.116,1,[[0.047,0.018],[0.048,0.019],[0.049,0.017]]);
    }
    const x=side*0.608;
    add('seal',new RoundedBoxGeometry(0.174,0.236,0.047,level?1:3,0.022).translate(x,0.744,-2.065));
    for(const y of [0.692,0.797]){
      lens('tail',x,y,-2.088,-1,[[0,0.013],[0.024,0.012],[0.029,0.008],[0.033,0.014],[0.043,0.011],[0.047,0.005]]);
      lens('chrome',x,y,-2.088,-1,[[0.046,0.004],[0.048,0.009],[0.051,0.006],[0.052,-0.002]]);
    }
  }
  const result:Parts={};
  for(const [k,geos] of Object.entries(groups)){
    const g=mergeGeometries(geos);
    g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i));
    result[k]=g;
  }
  cache.set(level,result);
  return result;
}

export function refineGtr(parts:Parts,file:string){
  for(const g of Object.values(parts))fitGtrArches(g);
  // Keep the underlying shell closed and dark behind the new reflectors.
  for(const key of ['head','tail']){
    if(parts[key]){parts[key+'_seal']=parts[key];delete parts[key];}
  }
  const lenses=optics(file==='lod0'?0:file==='lod1'?1:2);
  for(const [k,g] of Object.entries(lenses))parts['optic_'+k]=g.clone();
}
