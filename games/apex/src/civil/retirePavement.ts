import type { CityRunLike } from './finalNetwork';

const radius: Record<string, number> = { street: 7.25, arterial: 10.6, freeway: 6.25, ramp: 2.75 };

/** Erase only retired street footprints, keeping adjoining pavements and the trench alpha channel. */
export function retirePavement(image: Pick<ImageData, 'width'|'height'|'data'>,
  world: {x:number; y:number; z:number; w:number}, removed: CityRunLike[], retained: CityRunLike[], pixels = new Set<number>()): number {
  pixels.clear();
  if (!removed.length) return 0;
  const {width,height,data}=image;
  const dx=world.z/width, dz=world.w/height, fringe=Math.max(dx,dz);
  const dirty=new Set<number>();
  const cell=(x:number,z:number)=>Math.floor(x/64)*65536+Math.floor(z/64);
  function visit(r:CityRunLike, erase:boolean) {
    const reach=(radius[r.c]??8)+fringe;
    for(let i=1;i<r.p.length;i++){
      const a=r.p[i-1], b=r.p[i];
      const x0=Math.min(a[0],b[0])-reach, x1=Math.max(a[0],b[0])+reach;
      const z0=Math.min(a[1],b[1])-reach, z1=Math.max(a[1],b[1])+reach;
      let active=erase;
      for(let x=Math.floor(x0/64);x<=Math.floor(x1/64);x++) for(let z=Math.floor(z0/64);z<=Math.floor(z1/64);z++){
        const key=cell(x*64,z*64);
        if(erase) dirty.add(key); else if(dirty.has(key)) active=true;
      }
      if(!active) continue;
      const vx=b[0]-a[0], vz=b[1]-a[1], l2=vx*vx+vz*vz||1;
      for(let j=Math.max(0,Math.floor((z0-world.y)/dz));j<height && j<=(z1-world.y)/dz;j++){
        for(let k=Math.max(0,Math.floor((x0-world.x)/dx));k<width && k<=(x1-world.x)/dx;k++){
          const offset=4*(j*width+k);
          if(!erase && !pixels.has(offset)) continue;
          const x=world.x+k*dx-a[0], z=world.y+j*dz-a[1];
          const t=Math.max(0,Math.min(1,(x*vx+z*vz)/l2));
          if((x-t*vx)**2+(z-t*vz)**2>reach*reach) continue;
          if(erase) pixels.add(offset); else pixels.delete(offset);
        }
      }
    }
  }
  for(const r of removed) visit(r,true);
  for(const r of retained) visit(r,false);
  for(const i of pixels) data[i]=data[i+1]=data[i+2]=0;
  return pixels.size;
}
