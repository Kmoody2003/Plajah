// Strata delivery: parallel ranged reads with priority, shared in-flight ranges, latency tracking, per-material decode,
// predictive prefetch; Radiance's time-budgeted fill.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {StrataPack} from '../../../playkit/world/strata/pack';
import {decodeTower} from '../../../playkit/world/strata/decode';
import {decodeStrataManifest,readClusterGeometry} from '../../../playkit/world/strata/builder';
import {StrataDecoder} from '../../../playkit/world/strata/decoder';
import {TowerStream,towerRecord} from '../src/ironportStrataStream';
import type {PersistentIronportPlan} from '../src/ironportTowerRuntime';
import {RadianceMap} from '../../../playkit/world/radiance/radianceMap';
import {FrameBudget} from '../../../playkit/world/renderBudget';

const plan:PersistentIronportPlan=JSON.parse(readFileSync('public/games/apex/region/ironport_architecture_plan.json','utf8'));
const records=plan.towers.map(t=>towerRecord(t)).filter(r=>!!r);
const bytes=Uint8Array.from(readFileSync('games/apex/src/ironportStrata.bin'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const ranged=(onStart?:(range:string,priority?:string)=>void)=>{
  const gates:Array<()=>void>=[];
  const request=async(_:RequestInfo|URL,opts?:RequestInit&{priority?:string})=>{
    const range=new Headers(opts?.headers).get('Range')!;
    onStart?.(range,opts?.priority);
    await new Promise<void>(r=>gates.push(r));
    const [a,b]=range.slice(6).split('-').map(Number);
    return new Response(bytes.slice(a,b+1),{status:206,headers:{'Content-Range':`bytes ${a}-${b}/${bytes.length}`}});
  };
  return {request:request as typeof fetch,open:()=>{const g=gates.splice(0);g.forEach(f=>f());return g.length;}};
};

test('ranges run one at a time until the host proves 206, then in parallel; high priority jumps queued low reads',async()=>{
  const started:string[]=[];
  const host=ranged((r,p)=>started.push(r+' '+p));
  const pack=new StrataPack('fixture',bytes.length,host.request,4);
  const first=pack.read(0,100,'high');
  const lows=[1,2,3,4,5].map(i=>pack.read(i*1000,100,'low'));
  const urgent=pack.read(9000,100,'high');
  await tick();
  assert.equal(started.length,1,'serialised before the host answers');
  assert.equal(pack.rangesSupported,undefined);
  host.open(); await first; await tick();
  assert.equal(pack.rangesSupported,true);
  assert.equal(started.length,5,'1 done + 4 in parallel');
  assert.equal(started[1],'bytes=9000-9099 high','the high read goes before earlier low reads');
  while(host.open()) await tick();
  const all=await Promise.all([...lows,urgent]);
  assert.deepEqual(all[0],bytes.slice(1000,1100));
  assert.deepEqual(all[5],bytes.slice(9000,9100));
  assert.ok(pack.latencyMs>=0 && pack.leadSeconds(100000)>0);
});

test('an identical range in flight is shared, and a disposed pack rejects queued reads instead of hanging',async()=>{
  let calls=0;
  const host=ranged(()=>calls++);
  const pack=new StrataPack('fixture',bytes.length,host.request);
  const a=pack.read(10,10),b=pack.read(10,10);
  assert.equal(a,b);
  const queued=pack.read(500,10);
  await tick(); host.open();
  assert.deepEqual(await a,bytes.slice(10,20));
  await tick(); host.open();
  await queued;
  assert.equal(calls,2);
  const slow=pack.read(700,10),later=pack.read(800,10),later2=pack.read(900,10),l3=pack.read(1000,10),l4=pack.read(1100,10);
  pack.dispose();
  host.open();
  await assert.rejects(l4,/Disposed/);
  await Promise.allSettled([slow,later,later2,l3]);
});

test('decode merges every leaf per material, keeps every triangle and rejects corrupt bytes',()=>{
  for(const r of records){
    const m=decodeStrataManifest(r!.manifest);
    const slice=bytes.slice(r!.offset,r!.offset+m.totalBytes);
    const tower=decodeTower(m,slice,5);
    const leaves=m.clusters.filter(c=>!c.childCount);
    assert.equal(tower.batches.length,new Set(leaves.map(c=>c.materialId)).size,'one draw per material');
    assert.ok(tower.batches.length<=leaves.length);
    assert.equal(tower.triangles,leaves.reduce((n,c)=>n+c.indexCount/3,0));
    // spot-check: first leaf's first vertex matches the reference reader, raised by the ground
    const ref=readClusterGeometry({...m,binary:slice},leaves[0].id);
    const b=tower.batches.find(x=>x.key===m.materials[leaves[0].materialId].name)!;
    const first=m.clusters.filter(c=>!c.childCount && c.materialId===leaves[0].materialId)[0];
    if(first.id===leaves[0].id){assert.equal(b.positions[1],ref.positions[1]+5);assert.equal(b.uvs[0],ref.uvs[0]);}
    const bad=slice.slice();new DataView(bad.buffer).setFloat32(leaves[0].byteOffset,NaN,true);
    assert.throws(()=>decodeTower(m,bad,0),/Invalid tower cluster/);
    assert.throws(()=>decodeTower(m,slice.subarray(1),0),/Incorrect tower length/);
  }
});

test('a tower the camera is driving at starts loading early but only shows once it is near',async()=>{
  const record=records[0]!,scene=new T.Group();
  let reads=0,priority:string|undefined;
  const pack=new StrataPack('fixture',bytes.length,(async(_:unknown,o?:RequestInit&{priority?:string})=>{reads++;priority=o?.priority;return new Response(bytes);}) as typeof fetch);
  const stream=new TowerStream(record,0,scene,pack,()=>new T.MeshStandardMaterial(),new StrataDecoder(false));
  // just beyond the load distance: 0.45*1000/d < 1.15 → d > 391 m
  const cam=new T.Vector3(record.manifest.bounds.max[0]+400,2,(record.manifest.bounds.min[2]+record.manifest.bounds.max[2])/2);
  stream.update(1,cam,1000);
  await tick();
  assert.equal(reads,0,'standing still out there loads nothing');
  stream.update(2,cam,1000,new T.Vector3(-60,0,0));   // 60 m/s straight at it
  await tick();await tick();
  assert.equal(reads,1);
  assert.equal(priority,'low','a prefetch goes out at low priority');
  assert.equal(stream.status().resident,true);
  assert.equal(stream.status().active,false,'not shown before it is near');
  assert.equal(stream.status().prefetched,1);
  assert.ok(stream.status().draws>0);
  stream.dispose();pack.dispose();
});

test('Radiance fills by time, not count: a faster sampler fills more cells in the same budget',()=>{
  let clock=0;
  const now=()=>clock;
  const fast=new RadianceMap(32,4,(_x,_z,o)=>{clock+=0.01;o.fill(1.2);});
  const slow=new RadianceMap(32,4,(_x,_z,o)=>{clock+=0.1;o.fill(1.2);});
  fast.recentre(0,0);slow.recentre(0,0);
  const nf=fast.stepFor(1,now),ns=slow.stepFor(1,now);
  assert.ok(nf>=90 && nf<=104,'~100 cells at 10 us: '+nf);
  assert.ok(ns>=8 && ns<=12,'~10 cells at 100 us: '+ns);
  assert.ok(fast.cellsPerMs>slow.cellsPerMs*5);
  assert.equal(fast.stepFor(0,now),0);
  while(fast.pending) fast.stepFor(5,now);
  assert.ok(Math.abs(fast.lookup(64,64,0)-1.2)<1e-6);
  const fb=new FrameBudget();
  assert.equal(fb.workMs,2);
  fb.pressure=2;
  assert.equal(fb.workMs,0.3);
});

// ── PJS2 wire pack + on-device cache ───────────────────────────────────────────────────────────────────────────────────────────
import {deflateRawSync} from 'node:zlib';
import {packTower,unpackTower,unpackWire} from '../../../playkit/world/strata/packCodec';
import {decodeTower as decodeRaw} from '../../../playkit/world/strata/decode';
const wireBin=Uint8Array.from(readFileSync('games/apex/src/ironportStrata.wire.bin'));
const index=JSON.parse(readFileSync('games/apex/src/ironportStrata.json','utf8'));

test('PJS2 is lossless: every tower decodes to exactly the same draw arrays, from a pack 4x smaller',async()=>{
  assert.equal(index.wire.encoding,'pjs2-deflate-raw');
  assert.equal(index.wire.totalBytes,wireBin.length);
  assert.ok(bytes.length/wireBin.length>4,'ratio '+(bytes.length/wireBin.length).toFixed(2));
  for(const r of index.records){
    const m=decodeStrataManifest(r.manifest);
    const raw=bytes.slice(r.offset,r.offset+m.totalBytes);
    const a=decodeRaw(m,raw,3),b=decodeRaw(m,await unpackWire(m,wireBin.slice(r.wire.offset,r.wire.offset+r.wire.bytes)),3);
    assert.equal(a.batches.length,b.batches.length);
    for(let i=0;i<a.batches.length;i++){
      assert.deepEqual(b.batches[i].positions,a.batches[i].positions);
      assert.deepEqual(b.batches[i].normals,a.batches[i].normals);
      assert.deepEqual(b.batches[i].uvs,a.batches[i].uvs);
      assert.deepEqual(b.batches[i].indices,a.batches[i].indices);
    }
  }
  // corrupt or truncated wire bytes never produce a tower
  const r=index.records[0],m=decodeStrataManifest(r.manifest);
  await assert.rejects(unpackWire(m,wireBin.slice(r.wire.offset,r.wire.offset+r.wire.bytes-9)));
  assert.throws(()=>unpackTower(m,packTower(m,bytes.slice(r.offset,r.offset+m.totalBytes)).subarray(1)),/Incorrect packed/);
  assert.ok(deflateRawSync(packTower(m,bytes.slice(r.offset,r.offset+m.totalBytes))).length<m.totalBytes/4);
});

test('a tower streams from the wire pack through the worker path and shows the same triangles',async()=>{
  const r=index.records[2],scene=new T.Group();
  const pack=new StrataPack('fixture',wireBin.length,(async(_:unknown,o?:RequestInit)=>{
    const [a,b]=new Headers(o?.headers).get('Range')!.slice(6).split('-').map(Number);
    return new Response(wireBin.slice(a,b+1),{status:206,headers:{'Content-Range':`bytes ${a}-${b}/${wireBin.length}`}});
  }) as typeof fetch);
  pack.encoding='pjs2-deflate-raw';
  const stream=new TowerStream(r,0,scene,pack,()=>new T.MeshStandardMaterial(),new StrataDecoder(false));
  stream.update(1,new T.Vector3(r.x,2,r.z),1000);
  for(let i=0;i<20 && !stream.status().active;i++)await tick();
  assert.equal(stream.status().active,true);
  assert.equal(pack.bytesReceived,r.wire.bytes,'only the packed bytes crossed the network');
  const tris=scene.children.filter(o=>o.name.startsWith('strata-fine')).flatMap(g=>g.children).reduce((n,o)=>n+(o as T.Mesh).geometry.index!.count/3,0);
  const m=decodeStrataManifest(r.manifest);
  assert.equal(tris,m.clusters.filter(c=>!c.childCount).reduce((n,c)=>n+c.indexCount/3,0));
  stream.dispose();pack.dispose();
});

test('ranges persist in Cache Storage: a second visit reads from the device, and older pack versions are cleared',async()=>{
  const store=new Map<string,Response>();
  const fakeCache={
    keys:async()=>[...store.keys()].map(k=>new Request(k)),
    match:async(k:string)=>store.get(new Request(k).url)?.clone(),
    put:async(k:string,v:Response)=>{store.set(new Request(k).url,v);},
    delete:async(k:Request|string)=>store.delete(typeof k==='string'?new Request(k).url:k.url),
  };
  (globalThis as unknown as {caches:unknown}).caches={open:async()=>fakeCache};
  try{
    store.set('https://cdn.test/old-pack.bin?pjr=0-9',new Response('stale'));
    let net=0;
    const host=(async(_:unknown,o?:RequestInit)=>{net++;
      const [a,b]=new Headers(o?.headers).get('Range')!.slice(6).split('-').map(Number);
      return new Response(bytes.slice(a,b+1),{status:206,headers:{'Content-Range':`bytes ${a}-${b}/${bytes.length}`}});}) as typeof fetch;
    const first=new StrataPack('https://cdn.test/new-pack.bin',bytes.length,host,4,'plajah-strata');
    assert.deepEqual(await first.read(100,50),bytes.slice(100,150));
    await tick();
    assert.equal(net,1);
    assert.ok(![...store.keys()].some(k=>k.includes('old-pack')),'the old version is gone');
    const second=new StrataPack('https://cdn.test/new-pack.bin',bytes.length,host,4,'plajah-strata');
    assert.deepEqual(await second.read(100,50),bytes.slice(100,150));
    assert.equal(net,1,'served from the device');
    assert.equal(second.cacheHits,1);
    // a damaged entry is dropped and fetched again
    store.set('https://cdn.test/new-pack.bin?pjr=200-249',new Response('short'));
    assert.deepEqual(await second.read(200,50),bytes.slice(200,250));
    assert.equal(net,2);
  }finally{delete (globalThis as unknown as {caches?:unknown}).caches;}
});
