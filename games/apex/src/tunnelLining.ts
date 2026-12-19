import * as THREE from 'three';
import { tunnelLiningMaterial, tunnelRenderCfg } from './tunnelKit';

// Tunnel lighting is baked onto the swept cross sections. A directional shadow
// cascade cannot reliably occlude a long bore at grazing sun angles.
// The lamps' light is per vertex (attribute `tl`.x, lamp rows brighter at the crown), the daylight at the portals in `tl`.y (scaled by the shared
// daylight uniform on WebGPU, so the portal ends go dark at night); the concrete's colour (warm sodium tint when phase is 0) is the vertex colour.
export function tunnelLining(g:THREE.BufferGeometry,columns:number,phase:number,base:number,map:THREE.Texture|null=null) {
  const p=g.attributes.position, rows=p.count/columns;
  const distance=new Float32Array(rows), rgb=new Float32Array(p.count*3), tl=new Float32Array(p.count*2);
  for(let i=1;i<rows;i++){
    const a=i*columns,b=a-columns;
    distance[i]=distance[i-1]+Math.hypot(p.getX(a)-p.getX(b),p.getY(a)-p.getY(b),p.getZ(a)-p.getZ(b));
  }
  if(tunnelRenderCfg.off){                                     // ?tunnels=old: the lining as it was (baked, daylight at the portals day and night)
    for(let i=0;i<rows;i++){
      const portal=Math.exp(-Math.min(distance[i],distance[rows-1]-distance[i])/9), lamp=i%3===phase && i>0 && i<rows-1 ? 1 : 0;
      for(let j=0;j<columns;j++){ const crown=Math.sin(Math.PI*j/(columns-1)), level=0.16+0.14*crown+lamp*(0.11+0.33*crown), k=(i*columns+j)*3;
        rgb[k]=level+portal*0.85; rgb[k+1]=level*(phase?1.01:0.83)+portal*0.91; rgb[k+2]=level*(phase?1.07:0.61)+portal; }
    }
    g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    return new THREE.MeshBasicMaterial({map,color:base,side:THREE.DoubleSide,vertexColors:true});
  }
  const c=new THREE.Color(base);
  const tint=phase?[1,1.01,1.07]:[1,0.83,0.61];
  for(let i=0;i<rows;i++){
    const d=Math.min(distance[i],distance[rows-1]-distance[i]);
    const portal=Math.exp(-d/9);
    const lamp=i%3===phase && i>0 && i<rows-1 ? 1 : 0;
    const threshold=1+0.7*Math.exp(-d/32);
    for(let j=0;j<columns;j++){
      const u=j/(columns-1), crown=Math.sin(Math.PI*u);
      const level=(0.5+0.3*crown+lamp*(0.2+0.5*crown))*threshold;
      const k=(i*columns+j);
      rgb[k*3]=c.r*tint[0]; rgb[k*3+1]=c.g*tint[1]; rgb[k*3+2]=c.b*tint[2];
      tl[k*2]=level; tl[k*2+1]=portal;
      if(!tunnelRenderCfg.node){ const f=level*0.3+portal*0.85; rgb[k*3]*=f; rgb[k*3+1]*=f; rgb[k*3+2]*=f; }
    }
  }
  g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  g.setAttribute('tl',new THREE.BufferAttribute(tl,2));
  return tunnelLiningMaterial(map,0.14,1.0);
}
