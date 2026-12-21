import * as THREE from 'three';
import {decodeStrataManifest} from '../../../playkit/world/strata/builder';
import {decodeTower,type DecodedTower} from '../../../playkit/world/strata/decode';
import {StrataDecoder} from '../../../playkit/world/strata/decoder';
import type {StrataManifest} from '../../../playkit/world/strata/types';
import {StrataPack} from '../../../playkit/world/strata/pack';
import type {PartMaterial} from '../../../playkit/parts/materials';
import type {PersistentTowerEntry} from './ironportTowerRuntime';
import index from './ironportStrata.json';

interface RecordEntry {
  id:string; x:number; z:number; rotY:number; offset:number; manifest:StrataManifest; materials:PartMaterial[];
  /** where this tower sits in the PJS2 wire pack (packStrataWire.ts), when one was written */
  wire?:{offset:number; bytes:number};
}
const records=index.records as unknown as RecordEntry[];
export function towerRecord(entry:PersistentTowerEntry){
  return records.find(r=>r.id===entry.id && r.x===entry.x && r.z===entry.z && r.rotY===entry.rotY);
}
const wireIndex=(index as {wire?:{encoding:string;totalBytes:number}}).wire;
/** the PJS2 wire pack (4.5x smaller, kept on the device in Cache Storage) when it was written, else the raw bake */
export function towerPack() {
  if(wireIndex?.encoding==='pjs2-deflate-raw' && records.every(r=>r.wire) && typeof DecompressionStream!=='undefined'){
    const pack=new StrataPack(new URL('./ironportStrata.wire.bin',import.meta.url).href,wireIndex.totalBytes,undefined,4,'plajah-strata');
    pack.encoding='pjs2-deflate-raw';
    return pack;
  }
  return new StrataPack(new URL('./ironportStrata.bin',import.meta.url).href,index.totalBytes);
}

const NO_SHADOW=/beacon|shop_interior|greenery|stained|gold_trim|copper_bright|timber_louver/;
/** one mesh per material batch (decode.ts merged the clusters), so a tower costs a draw per material, not per cluster */
export function towerGroup(id:string, tower:DecodedTower, material:(id:string)=>THREE.Material) {
  const group=new THREE.Group();
  group.name='strata-fine-'+id;
  for(const b of tower.batches){
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.BufferAttribute(b.positions,3));
    geo.setAttribute('normal',new THREE.BufferAttribute(b.normals,3));
    geo.setAttribute('uv',new THREE.BufferAttribute(b.uvs,2));
    geo.setIndex(new THREE.BufferAttribute(b.indices,1));
    geo.computeBoundingSphere();
    const m=new THREE.Mesh(geo,material(b.key));
    m.name=group.name+'-'+b.key;
    m.receiveShadow=true;
    m.castShadow=!NO_SHADOW.test(b.key);
    m.matrixAutoUpdate=false;
    group.add(m);
  }
  return group;
}
/** synchronous path (tests, tools): decode on this thread */
export function detailedTower(record:RecordEntry, binary:Uint8Array, ground:number,
  material:(id:string)=>THREE.Material) {
  return towerGroup(record.id,decodeTower(decodeStrataManifest(record.manifest),binary,ground),material);
}
function release(g:THREE.Group){
  g.removeFromParent();
  for(const m of g.children)(m as THREE.Mesh).geometry.dispose();
  g.clear();
}

/** decodes on this thread: the default when no shared worker decoder is passed (tests, tools) */
const inlineDecoder=new StrataDecoder(false);
const _ahead=new THREE.Vector3();

// A complete tower is the atomic cut here. Never expose a partially loaded facade.
//
// Latency hiding: the fetch starts when the tower *will* be detailed by the time its bytes arrive and decode, judged from the camera's
// velocity and the pack's measured round trip, throughput and decode time. The swap itself still follows the current camera, so a
// prefetch never shows the fine tower early. Requested swaps go out at high fetch priority, prefetches at low.
export class TowerStream {
  readonly parent=new THREE.Group();
  private fine?: THREE.Group;
  private pending=false;
  private disposed=false;
  private retryAt=0;
  private lastNear=0;
  private want=false;
  private visibility=new Map<THREE.Mesh,{at:number;hidden:boolean}>();
  private deferred=false;
  private prefetched=0;
  // Late GPU feedback may defer a speculative prefetch, never a requested swap.
  observe(mesh:THREE.Mesh,mainCamera:THREE.Camera){
    const sample={at:-Infinity,hidden:false};
    this.visibility.set(mesh,sample);
    Object.assign(mesh,{occlusionTest:true});
    mesh.onBeforeRender=(renderer,_scene,camera)=>{
      if(camera!==mainCamera)return;
      const gpu=renderer as unknown as {isOccluded?:(obj:THREE.Object3D)=>boolean|null};
      sample.at=performance.now();
      sample.hidden=gpu.isOccluded?.(mesh)===true;
    };
  }
  constructor(readonly record:RecordEntry,private ground:number,private scene:THREE.Group,
    private pack:StrataPack,private material:(id:string)=>THREE.Material,private decoder:StrataDecoder=inlineDecoder){
    this.parent.name='strata-base-'+record.id;
    this.parent.userData.dynamicInstanced=true;
    scene.add(this.parent);
  }
  status(){return {id:this.record.id,queries:this.visibility.size,deferred:this.deferred,loading:this.pending,resident:!!this.fine,
    active:!!this.fine?.visible,packBytes:this.pack.bytesReceived,prefetched:this.prefetched,draws:this.fine?.children.length??0};}
  private distance(p:THREE.Vector3){
    const {min,max}=this.record.manifest.bounds;
    return Math.hypot(Math.max(min[0]-p.x,0,p.x-max[0]),
      Math.max(min[1]+this.ground-p.y,0,p.y-max[1]-this.ground),
      Math.max(min[2]-p.z,0,p.z-max[2]));
  }
  /** seconds from asking for this tower to having it ready: network + decode + the caller's update cadence, bounded */
  /** the byte range this tower is read from, and whether it is PJS2 wire bytes */
  private range(){
    const w=this.pack.encoding==='pjs2-deflate-raw'?this.record.wire:undefined;
    return w?{offset:w.offset,bytes:w.bytes,packed:true}:{offset:this.record.offset,bytes:this.record.manifest.totalBytes,packed:false};
  }
  leadSeconds(cadence=.25){
    return Math.min(3,Math.max(.25,this.pack.leadSeconds(this.range().bytes)+this.decoder.decodeMs/1000+cadence));
  }
  /** `velocity` (m/s) is optional: without it the tower loads on its current distance alone */
  update(t:number,cam:THREE.Vector3,focalPx:number,velocity?:THREE.Vector3){
    if(this.disposed)return;
    const d=this.distance(cam);
    // Project a 0.45 metre facade feature with a deadband for zoom and replay cuts.
    const pixels=.45*focalPx/Math.max(1,d);
    let ahead=pixels;
    if(velocity && velocity.lengthSq()>1){
      const dAhead=this.distance(_ahead.copy(velocity).multiplyScalar(this.leadSeconds()).add(cam));
      ahead=Math.max(pixels,.45*focalPx/Math.max(1,dAhead));
    }
    this.want=pixels>(this.want?1.6:2.1);
    this.swap();
    this.deferred=false;
    if(!this.want && !this.fine && !this.pending && this.visibility.size && ahead>=1.15){
      const now=performance.now();
      this.deferred=true;
      for(const sample of this.visibility.values()){
        if(!sample.hidden || now-sample.at>150){ this.deferred=false; break; }
      }
      if(this.deferred)return;
    }
    if(ahead<1.15){
      if(this.fine && !this.want && t-this.lastNear>20){release(this.fine);this.fine=undefined;}
      return;
    }
    this.lastNear=t;
    if(this.fine||this.pending||t<this.retryAt)return;
    this.pending=true;
    if(pixels<1.15)this.prefetched++;
    const r=this.range();
    void this.pack.read(r.offset,r.bytes,this.want?'high':'low')
      .then(bytes=>this.decoder.decode(decodeStrataManifest(this.record.manifest),bytes,this.ground,r.packed))
      .then(tower=>{
        if(this.disposed)return;
        const next=towerGroup(this.record.id,tower,this.material);
        next.userData.dynamicInstanced=true;
        this.scene.add(next);
        this.fine=next;
        this.swap();
      }).catch(error=>{
        this.retryAt=t+15;
        if(!this.disposed)console.warn('[Strata] retaining original tower',this.record.id,error);
      }).finally(()=>{this.pending=false;});
  }
  private swap(){
    if(this.fine)this.fine.visible=this.want;
    this.parent.visible=!this.fine?.visible;
  }
  dispose(){
    this.disposed=true;
    for(const mesh of this.visibility.keys()){
      Object.assign(mesh,{occlusionTest:false});
      mesh.onBeforeRender=()=>{};
    }
    this.visibility.clear();
    if(this.fine)release(this.fine);
    this.fine=undefined;
    this.parent.visible=true;
  }
}
