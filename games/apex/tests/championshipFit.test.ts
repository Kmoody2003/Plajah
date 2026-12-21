import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {fitChampionship,formRaceJoints} from '../src/championshipFit';
import type {ScanSpec} from '../src/scancar';

const fleet='vesper_51 vortex_f27 vortex_gt42 apex_sw08 kinetix_r33 transam_19 kronos_88 vortex_wrc05 vanguard solstice veloce voltstrike kuronuma sidewinder apex_tcr zephyr_emotion ironhide terracorsa continental';
for(const id of fleet.split(' '))test(id+' race detailing fits shipped geometry',async()=>{
  const spec:ScanSpec=JSON.parse(readFileSync('games/apex/car/'+id+'/spec.json','utf8'));
  const model=spec.textured!;
  for(const [,file] of model.lods){
    const raw=readFileSync('public'+model.dir+(model.panelDir??model.zones)+file+'.glb');
    const end=20+raw.readUInt32LE(12);
    const doc=JSON.parse(raw.subarray(20,end).toString());
    for(const mesh of doc.meshes)for(const prim of mesh.primitives)delete prim.material;
    raw.write(JSON.stringify(doc).padEnd(end-20),20,end-20,'utf8');
    const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(raw).buffer,'');
    const parts:Record<string,T.BufferGeometry>={};
    for(const m of scene.children as T.Mesh[])parts[m.name]=m.geometry;
    const bodyCount=()=>parts.trim.attributes.position.count+parts.paint.attributes.position.count;
    const before=bodyCount();
    if(model.liveryAtlas)fitChampionship(spec,parts,file);
    formRaceJoints(spec,parts,file);
    if(model.liveryAtlas)assert.ok(parts['gunmetal#aero'].index!.count>0);
    if(model.panelDir&&file!=='lod2')for(const name of ['hood','trunk']){
      assert.ok(parts[name+'_paint#hem']?.index?.count,file+' '+name);
    }
    if(file==='lod0'&&!spec.openWheel&&id!=='vesper_51')assert.ok(bodyCount()>before);
    for(const [key,g] of Object.entries(parts)){
      const count=g.attributes.position.count;
      assert.ok(g.index?.count,key);
      assert.ok(g.index.array.every(i=>i<count),key);
      for(const attr of Object.values(g.attributes)){
        assert.equal(attr.count,count);
        assert.ok(attr.array.every(Number.isFinite),key);
      }
    }
  }
});
