import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Classic coupe trim. All parts share one vertex-coloured draw per moving door.
export function gtrDoorCard(side: number, hinge: T.Vector3): T.Mesh {
  const parts: T.BufferGeometry[] = [];
  function trim(x:number,y:number,z:number,w:number,h:number,d:number,r:number,color:number) {
    const g = new RoundedBoxGeometry(w,h,d,2,r);
    g.translate(side*x-hinge.x,y-hinge.y,z-hinge.z);
    const c = new T.Color(color), rgb = new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<rgb.length;i+=3)c.toArray(rgb,i);
    g.setAttribute('color',new T.BufferAttribute(rgb,3));
    parts.push(g);
  }
  trim(0.715,0.639,0.094,0.045,0.591,1.34,0.021,0x202125);
  trim(0.691,0.684,0.09,0.015,0.31,1.19,0.007,0x353537);
  for(let i=-4;i<=4;i++)trim(0.683,0.695,0.09+i*0.113,0.006,0.256,0.008,0.003,0x18191a);
  trim(0.66,0.611,0.01,0.081,0.058,0.53,0.021,0x16171a);
  trim(0.678,0.866,0.09,0.026,0.026,1.21,0.008,0x855235);
  trim(0.664,0.763,0.39,0.034,0.022,0.147,0.009,0xaab1b9);
  const card = new T.Mesh(mergeGeometries(parts),new T.MeshStandardMaterial({vertexColors:true,roughness:0.62}));
  card.name='gtr-door-card';
  card.receiveShadow=true;
  return card;
}
