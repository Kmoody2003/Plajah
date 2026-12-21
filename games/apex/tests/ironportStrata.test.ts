import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {TowerStream,towerRecord,detailedTower} from '../src/ironportStrataStream';
import {StrataPack} from '../../../playkit/world/strata/pack';
import {buildIronportTowerWave} from '../src/ironportTowerMeshBuilder';
import type {PersistentIronportPlan} from '../src/ironportTowerRuntime';

const plan:PersistentIronportPlan=JSON.parse(readFileSync('public/games/apex/region/ironport_architecture_plan.json','utf8'));
const entries=plan.towers.filter(t=>towerRecord(t));
const bytes=Uint8Array.from(readFileSync('games/apex/src/ironportStrata.bin'));
const mat=new T.MeshStandardMaterial();
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

test('Ironport isolates the two waves of pilots and retains every original triangle',()=>{
  assert.equal(entries.length,6);
  assert.ok(entries.some(t=>t.circuitDist>=75));
  const opts={entries:[...entries,plan.towers.find(t=>!towerRecord(t))!],groundYs:Array(entries.length+1).fill(0),
    partTier:'high' as const,lodProfile:'high' as const,cellSize:50000,suffix:'w1'};
  const base=buildIronportTowerWave(opts);
  const isolated=buildIronportTowerWave({...opts,isolate:entries.map(t=>t.id)});
  assert.equal(base.triangles,isolated.triangles);
  for(const e of entries){
    const r=towerRecord(e)!;
    const old=isolated.chunks.filter(c=>c.key.startsWith(e.id+'|'));
    assert.ok(old.length);
    const detail=detailedTower(r,bytes.slice(r.offset,r.offset+r.manifest.totalBytes),17,()=>mat);
    const bounds=new T.Box3().setFromObject(detail);
    assert.ok(Math.abs(bounds.min.y-r.manifest.bounds.min[1]-17)<.002);
    const triangles=detail.children.reduce((n,o)=>n+(o as T.Mesh).geometry.index!.count/3,0);
    assert.ok(triangles>old.reduce((n,c)=>n+c.triangles,0));
    const fine=buildIronportTowerWave({...opts,entries:[{...e,circuitDist:0}]});
    assert.equal(triangles,fine.triangles);
    assert.deepEqual(new Set(r.manifest.materials.map(m=>m.name)),new Set(fine.chunks.map(c=>c.matId)));
  }
});

test('proper byte ranges and one full-file fallback for concurrent reads',async()=>{
  let calls=0;
  const full=new StrataPack('fixture',bytes.length,async()=>{calls++;return new Response(bytes);});
  const results=await Promise.all(entries.map(t=>{const r=towerRecord(t)!;return full.read(r.offset,r.manifest.totalBytes)}));
  assert.equal(calls,1);
  assert.equal(results.reduce((n,r)=>n+r.length,0),bytes.length);
  const pack=new StrataPack('fixture',bytes.length,async(_,opts)=>{
    assert.equal(new Headers(opts?.headers).get('Range'),'bytes=10-19');
    return new Response(bytes.slice(10,20),{status:206,headers:{'Content-Range':'bytes 10-19/'+bytes.length}});
  });
  assert.deepEqual(await pack.read(10,10),bytes.slice(10,20));
  const invalid=new StrataPack('fixture',bytes.length,async()=>new Response(bytes.slice(10,20),{status:206}));
  await assert.rejects(invalid.read(10,10),/Mismatched/);
  await assert.rejects(full.read(0,bytes.length+1),RangeError);
});

test('camera cuts while loading never double draw, retained pages evict and dispose',async()=>{
  const record=towerRecord(entries[0])!,scene=new T.Group();
  let deliver!:(r:Response)=>void;
  const pack=new StrataPack('fixture',bytes.length,()=>new Promise(resolve=>{deliver=resolve;}));
  const stream=new TowerStream(record,0,scene,pack,()=>mat);
  const near=new T.Vector3(record.x,2,record.z),far=new T.Vector3(0,2,0);
  stream.update(1,near,1000);
  assert.equal(stream.parent.visible,true);
  await tick();
  stream.update(2,far,1000);
  deliver(new Response(bytes)); await tick();
  assert.equal(stream.status().resident,true);
  assert.equal(stream.status().active,false);
  stream.update(3,near,1000);
  assert.equal(stream.parent.visible,false);
  assert.equal(scene.children.filter(o=>o.visible).length,1);
  stream.update(4,far,1000);
  assert.equal(stream.parent.visible,true);
  stream.update(25,far,1000);
  assert.equal(scene.children.length,1);
  stream.update(26,near,1000);
  stream.dispose();pack.dispose();await tick();
  assert.equal(scene.children.length,1);
  assert.equal(stream.parent.visible,true);
});

test('GPU occlusion can only defer speculative requests and never hides the parent',async()=>{
  const record=towerRecord(entries[0])!,scene=new T.Group(),camera=new T.PerspectiveCamera();
  const pack=new StrataPack('fixture',bytes.length,async()=>new Response(bytes));
  const stream=new TowerStream(record,0,scene,pack,()=>mat);
  const mesh=new T.Mesh();
  stream.parent.add(mesh);
  stream.observe(mesh,camera);
  const cam=new T.Vector3(record.x+300,2,record.z);
  mesh.onBeforeRender({isOccluded:()=>true} as unknown as T.WebGLRenderer,new T.Scene(),camera,mesh.geometry,mesh.material,null as never);
  stream.update(1,cam,1000);
  assert.equal(stream.status().deferred,true);
  assert.equal(stream.status().loading,false);
  assert.equal(stream.parent.visible,true);
  cam.x=record.x;
  stream.update(2,cam,1000);
  await tick();
  assert.equal(stream.status().active,true);
  stream.dispose();pack.dispose();
});
