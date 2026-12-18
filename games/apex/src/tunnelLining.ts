import * as THREE from 'three';

// Tunnel lighting is baked onto the swept cross sections. A directional shadow
// cascade cannot reliably occlude a long bore at grazing sun angles.
export function tunnelLining(g:THREE.BufferGeometry,columns:number,phase:number,base:number,map:THREE.Texture|null=null) {
  const p=g.attributes.position, rows=p.count/columns;
  const distance=new Float32Array(rows), rgb=new Float32Array(p.count*3);
  for(let i=1;i<rows;i++){
    const a=i*columns,b=a-columns;
    distance[i]=distance[i-1]+Math.hypot(p.getX(a)-p.getX(b),p.getY(a)-p.getY(b),p.getZ(a)-p.getZ(b));
  }
  for(let i=0;i<rows;i++){
    const portal=Math.exp(-Math.min(distance[i],distance[rows-1]-distance[i])/9);
    const lamp=i%3===phase && i>0 && i<rows-1 ? 1 : 0;
    for(let j=0;j<columns;j++){
      const u=j/(columns-1), crown=Math.sin(Math.PI*u);
      const level=0.16+0.14*crown+lamp*(0.11+0.33*crown);
      const k=(i*columns+j)*3;
      rgb[k]=level+portal*0.85;
      rgb[k+1]=level*(phase?1.01:0.83)+portal*0.91;
      rgb[k+2]=level*(phase?1.07:0.61)+portal;
    }
  }
  g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  return new THREE.MeshBasicMaterial({map,color:base,side:THREE.DoubleSide,vertexColors:true});
}
