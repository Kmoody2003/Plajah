// Run from the repository root with node --import tsx games/apex/tools/bakeIronport.ts
import fs from 'node:fs';
import { bakeProbes, type ProbeBox } from '../../../playkit/lighting/probeBake';
import { ProbeGrid } from '../src/probeGrid';
const base = 'public/games/apex/region/';
const read = (name: string) => JSON.parse(fs.readFileSync(base + name, 'utf8'));
const m = read('height2.json');
const h = fs.readFileSync(base + 'height2.u16');
function ground(x: number, z: number) {
  const i = Math.min(m.w - 1, Math.max(0, Math.round((x - m.ox) / m.mpp + m.w / 2)));
  const j = Math.min(m.h - 1, Math.max(0, Math.round((z - m.oz) / m.mpp + m.h / 2)));
  return m.min + h.readUInt16LE(2 * (j * m.w + i)) * (m.max - m.min) / 65535;
}
const boxes: ProbeBox[] = [];
for (const b of read('city.json').items) {
  const x = b.bx ?? b.x, z = b.bz ?? b.z;
  if (x < 4450 || z < -1950 || z > 4020 || b.h < 2) continue;
  boxes.push({ x, z, y: ground(x,z), hw: b.w/2, hd: b.d/2, h: b.h, yaw: b.rotY ?? 0,
    albedo: /brick|loft|mill|warehouse/.test(b.slug) ? [0.32,0.17,0.105] : b.h > 55 ? [0.16,0.21,0.26] : [0.32,0.30,0.27] });
}
type RGB = [number,number,number];
const sets: RGB[][] = [[[0,1,0]], [[0,-1,0]], [[1,0.15,0],[-1,0.15,0],[0,0.15,1],[0,0.15,-1]]];
const one: RGB = [1,1,1], zero: RGB = [0,0,0];
const opts = {ground, spacing:12, layers:[1.8], rays:96, traverseCells:true, sunDir:[-0.5366265,0.7686812,-0.3480821] as RGB, min:[4800,-1680] as [number,number], max:[8256,3744] as [number,number]};
async function run() {
  const bake = await bakeProbes({...opts, boxes});
  const ref = await bakeProbes({...opts, ground:()=>0, boxes:[], min:[0,0],max:[12,12]});
  const grid = new ProbeGrid(bake.json,bake.bin), open = new ProbeGrid(ref.json,ref.bin);
  const [width,,depth] = bake.json.dims;
  const bytes = Buffer.alloc(width*depth*18);
  for (let mode=0;mode<2;mode++) for (let band=0;band<3;band++) {
    const sample = (g: ProbeGrid,x:number,y:number,z:number) => {
      const rgb = [0,0,0];
      for (const dir of sets[band]) {
        const e = g.irradiance(x,y,z,dir,one,mode ? one : zero);
        for(let c=0;c<3;c++) rgb[c]+=e[c];
      }
      return rgb;
    };
    const sky = sample(open,0,1.8,0);
    for(let j=0;j<depth;j++) for(let i=0;i<width;i++) {
      const x=opts.min[0]+i*12,z=opts.min[1]+j*12;
      const rgb=sample(grid,x,ground(x,z)+1.8,z);
      for(let c=0;c<3;c++) {
        const ratio=rgb[c]/sky[c];
        if(!Number.isFinite(ratio)) throw Error('Invalid probe');
        bytes[(j*width+i)*18+mode*9+band*3+c]=Math.round(128*Math.max(0.28,Math.min(1.95,ratio)));
      }
    }
  }
  const name = base+'ironport-bounce';
  fs.writeFileSync(name+'.bin',bytes);
  fs.writeFileSync(name+'.json',JSON.stringify({version:1,width,depth,origin:opts.min,spacing:opts.spacing,rays:opts.rays,boxes:boxes.length})+'\n');
  console.log(bake.stats,boxes.length,bytes.length);
}
void run();
