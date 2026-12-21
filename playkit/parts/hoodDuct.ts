import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// A rounded opening in a local tangent plane. Positive Z runs towards the nose.
export function hoodDuct(width:number,length:number,lean:boolean){
  const w=width/2,l=length/2;
  function outline(inset:number){
    const a=w-inset,b=l-inset,r=Math.min(.023,b*.65);
    const s=new T.Shape();
    s.moveTo(-a+r,-b);s.lineTo(a-r,-b);s.quadraticCurveTo(a,-b,a,-b+r);
    s.lineTo(a,b-r);s.quadraticCurveTo(a,b,a-r,b);s.lineTo(-a+r,b);
    s.quadraticCurveTo(-a,b,-a,b-r);s.lineTo(-a,-b+r);s.quadraticCurveTo(-a,-b,-a+r,-b);
    return s;
  }
  const rim=outline(0);rim.holes.push(outline(.009));
  function mould(s:T.Shape,depth:number,y:number){
    return new T.ExtrudeGeometry(s,{depth,curveSegments:lean?3:6,bevelSize:.0015,bevelThickness:.0015,bevelSegments:2})
      .rotateX(-Math.PI/2).translate(0,y,0);
  }
  const frame=mergeGeometries([mould(rim,.029,-.026),mould(outline(.005),.003,-.026)]);
  const slats=[];
  for(const s of [-1,0,1]){
    slats.push(new T.BoxGeometry(width-.021,.003,length*.135).rotateX(.52).translate(0,-.005,s*length*.238));
  }
  frame.setIndex(Array.from({length:frame.attributes.position.count},(_,i)=>i));
  return {frame,slats:mergeGeometries(slats)};
}
