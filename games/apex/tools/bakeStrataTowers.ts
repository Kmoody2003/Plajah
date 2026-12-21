// Regenerate with node node_modules/tsx/dist/cli.mjs games/apex/tools/bakeStrataTowers.ts
import {readFileSync,writeFileSync} from 'node:fs';
import {buildStrataAsset,encodeStrataManifest} from '../../../playkit/world/strata/builder';
import {buildIronportTowerWave} from '../src/ironportTowerMeshBuilder';
import type {PersistentIronportPlan} from '../src/ironportTowerRuntime';

const plan:PersistentIronportPlan=JSON.parse(readFileSync('public/games/apex/region/ironport_architecture_plan.json','utf8'));
const pages:Uint8Array[]=[];
let offset=0;
const FRAME_MATS = /^(b_bronze|b_titanium|b_timber_louver|b_steel_frame|b_alu|b_spandrel)$/;
const records=['IPT-111','IPT-029','IPT-231','IPT-129','IPT-128','IPT-133'].map(id=>{
  const entry=plan.towers.find(t=>t.id===id)!;
  const opts={partTier:'high',lodProfile:'high',cellSize:50000,groundYs:[0],suffix:'detail'} as const;
  const wave=(circuitDist:number)=>buildIronportTowerWave({...opts,groundYs:[0],entries:[{...entry,circuitDist}]});
  const fine=wave(0),base=wave(entry.circuitDist);
  if(fine.triangles<=base.triangles)throw Error('No finer detail for '+id);
  const asset=buildStrataAsset(fine.chunks.map(c=>({
    material:{name:c.matId,baseColor:[1,1,1],roughness:1,metalness:0},
    ...(FRAME_MATS.test(c.matId) ? {proxyKind:'frame' as const} : {}),
    positions:c.positions,normals:c.normals,uvs:c.uvs,indices:c.indices,
  })),{name:id,maxTrisPerCluster:2048});
  const result={id,x:entry.x,z:entry.z,rotY:entry.rotY,offset,manifest:encodeStrataManifest(asset),materials:fine.materials};
  pages.push(asset.binary);
  offset+=asset.binary.length;
  console.log(id,base.triangles,'->',fine.triangles,asset.binary.length,'bytes',fine.chunks.length,'materials');
  return result;
});
writeFileSync('games/apex/src/ironportStrata.bin',Buffer.concat(pages));
writeFileSync('games/apex/src/ironportStrata.json',JSON.stringify({records,totalBytes:offset}));
