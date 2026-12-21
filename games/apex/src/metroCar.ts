import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type End = 'front' | 'rear' | 'middle';
const cache = new Map<string,T.Mesh>();
const finish = new T.MeshStandardMaterial({vertexColors:true,roughness:.37,metalness:.47});

// One shared draw per stainless car body. Running gear shares the same batch.
export function metroCar(length:number,end:End) {
  const key = length+'-'+end;
  let body=cache.get(key);
  if(!body){
    const parts:T.BufferGeometry[]=[];
    const steel=0xb5babe, rubber=0x151d23, glass=0x263d4d;
    function panel(color:number,x:number,y:number,z:number,w:number,h:number,d:number,r=0){
      const g=r ? new RoundedBoxGeometry(w,h,d,2,r) : new T.BoxGeometry(w,h,d).toNonIndexed();
      const c=new T.Color(color), rgb=new Float32Array(g.attributes.position.count*3);
      for(let i=0;i<rgb.length;i+=3)c.toArray(rgb,i);
      g.setAttribute('color',new T.BufferAttribute(rgb,3));
      parts.push(g.translate(x,y,z));
    }
    panel(rubber,0,1,0,2.6,.28,length-.28);
    panel(0x394149,0,.66,0,2.23,.46,length*.48);
    for(const s of [-1,1]){
      const pivot=s*length*.34;
      panel(rubber,0,.59,pivot,2.14,.38,2.85);
      for(const a of [-1,1]){
        const z=pivot+a*.92;
        for(const side of [-1,1]){
          const wheel=new T.CylinderGeometry(.42,.42,.16,16).rotateZ(Math.PI/2).toNonIndexed();
          const rgb=new Float32Array(wheel.attributes.position.count*3);
          rgb.fill(.055);
          wheel.setAttribute('color',new T.BufferAttribute(rgb,3));
          parts.push(wheel.translate(side*.76,.42,z));
          panel(0x535d64,side*1.09,.48,z,.16,.32,.37,.04);
        }
      }
    }
    panel(steel,0,2.37,0,2.94,2.84,length,.23);
    panel(0x747e85,0,3.73,0,2.48,.26,length-.36,.12);
    for(const s of [-1,1]){
      panel(0x626c71,0,3.92,s*length*.28,1.86,.24,3.2,.09);
      for(let i=-5;i<=5;i++)panel(rubber,0,4.046,s*length*.28+i*.19,1.33,.014,.083);
      panel(0x173d68,s*1.474,1.98,0,.016,.105,length-.48);
      for(let k=0;k<4;k++)panel(0x828e95,s*1.474,1.26+k*.13,0,.022,.039,length-.47);
      const bay=(length-2.4)/4;
      for(let j=0;j<4;j++){
        const z=(j-1.5)*bay;
        panel(rubber,s*1.49,2.23,z,.042,2.26,1.62);
        for(const a of [-1,1]){
          panel(0x909a9e,s*1.516,2.23,z+a*.39,.025,2.19,.75);
          panel(glass,s*1.535,2.71,z+a*.39,.019,.92,.53);
          const mid=z+a*(bay/4+.41), width=bay/2-.98;
          panel(rubber,s*1.48,2.71,mid,.04,1.08,width);
          panel(glass,s*1.505,2.71,mid,.018,.95,width-.11);
        }
      }
      const cab=(s===1&&end==='front')||(s===-1&&end==='rear');
      const z=s*length/2;
      panel(rubber,0,2.47,z,2.62,2.47,.06,.03);
      panel(0x737d82,0,2.25,z+s*.044,.81,2.16,.045);
      panel(glass,0,2.69,z+s*.075,.64,.88,.025);
      if(cab){
        panel(0xf7a337,0,3.49,z+s*.042,.93,.105,.03);
        for(const a of [-1,1]){
          panel(glass,a*.855,2.74,z+s*.05,.73,.96,.042);
          panel(end==='front'?0xfff2db:0xff2620,a*.96,1.69,z+s*.058,.29,.16,.07,.035);
        }
      }
    }
    body=new T.Mesh(mergeGeometries(parts),finish);
    body.name='Ironport Metro '+end;
    cache.set(key,body);
  }
  const group=new T.Group();
  group.add(body.clone());
  return group;
}
