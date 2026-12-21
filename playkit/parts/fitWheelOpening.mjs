import {Matrix3,Vector3,MathUtils} from 'three';

// Offline radial correction in the axle frame. Use the same displacement field
// on adjacent materials and transform normals by its inverse transpose.
export function fitWheelOpening(parts,{rearZ,centreY,outer,target,profile}){
  const smooth=MathUtils.smoothstep;
  function warp(x,y,z){
    const dy=y-centreY,dz=z-rearZ,r=Math.hypot(dy,dz);
    const rise=Math.max(0,dy)/Math.max(.001,r);
    const edge=profile(rise);
    const weight=smooth(Math.abs(x),outer-.24,outer-.10)*smooth(y,.08,.245)
      *smooth(r,.10,.25)*(1-smooth(r,edge+.025,edge+.285));
    const shift=(target-edge)*weight;
    return new Vector3(x,y+shift*rise,z+shift*dz/Math.max(.001,r));
  }
  const e=.0001;
  for(const {verts} of Object.values(parts))for(const v of verts){
    const [x,y,z]=v,p=warp(x,y,z);
    if(p.y===y&&p.z===z)continue;
    const a=warp(x+e,y,z).sub(p),b=warp(x,y+e,z).sub(p),c=warp(x,y,z+e).sub(p);
    const m=new Matrix3().set(a.x,b.x,c.x,a.y,b.y,c.y,a.z,b.z,c.z).multiplyScalar(1/e);
    if(m.determinant()<=0)throw Error('Folded arch at '+[x,y,z]);
    p.toArray(v);
    new Vector3().fromArray(v,3).applyNormalMatrix(m.invert().transpose()).toArray(v,3);
  }
  return parts;
}
