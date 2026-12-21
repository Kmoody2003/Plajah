import * as THREE from 'three';
import {readClusterGeometry,decodeStrataManifest} from '../../../playkit/world/strata/builder';
import type {StrataManifest} from '../../../playkit/world/strata/types';
import {StrataPack} from '../../../playkit/world/strata/pack';
import type {PartMaterial} from '../../../playkit/parts/materials';
import type {PersistentTowerEntry} from './ironportTowerRuntime';
import index from './ironportStrata.json';

interface RecordEntry {
  id:string; x:number; z:number; rotY:number; offset:number; manifest:StrataManifest; materials:PartMaterial[];
}
const records=index.records as unknown as RecordEntry[];
export function towerRecord(entry:PersistentTowerEntry){
  return records.find(r=>r.id===entry.id && r.x===entry.x && r.z===entry.z && r.rotY===entry.rotY);
}
export function towerPack() {
  return new StrataPack(new URL('./ironportStrata.bin',import.meta.url).href,index.totalBytes);
}

export function detailedTower(record:RecordEntry, binary:Uint8Array, ground:number,
  material:(id:string)=>THREE.Material) {
  const asset={...decodeStrataManifest(record.manifest),binary};
  if(binary.length!==asset.totalBytes)throw Error('Incorrect tower length');
  const group=new THREE.Group();
  group.name='strata-fine-'+record.id;
  try {
    for(const c of asset.clusters){
      if(c.childCount)continue;
      const data=readClusterGeometry(asset,c.id);
      for(let j=1;j<data.positions.length;j+=3)data.positions[j]+=ground;
      if(!data.positions.every(Number.isFinite)||!data.normals.every(Number.isFinite)||
         !data.uvs.every(Number.isFinite)||data.indices.some(i=>i>=c.vertexCount))throw Error('Invalid tower cluster');
      const key=asset.materials[c.materialId].name;
      const mat=material(key);
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.BufferAttribute(data.positions,3));
      geo.setAttribute('normal',new THREE.BufferAttribute(data.normals,3));
      geo.setAttribute('uv',new THREE.BufferAttribute(data.uvs,2));
      geo.setIndex(new THREE.BufferAttribute(data.indices,1));
      geo.computeBoundingSphere();
      const m=new THREE.Mesh(geo,mat);
      m.name=group.name+'-'+c.id;
      m.receiveShadow=true;
      m.castShadow=!/beacon|shop_interior|greenery|stained|gold_trim|copper_bright|timber_louver/.test(key);
      m.matrixAutoUpdate=false;
      group.add(m);
    }
    if(!group.children.length)throw Error('Empty tower');
    return group;
  } catch(e){ release(group);throw e; }
}
function release(g:THREE.Group){
  g.removeFromParent();
  for(const m of g.children)(m as THREE.Mesh).geometry.dispose();
  g.clear();
}

// A complete tower is the atomic cut here. Never expose a partially loaded facade.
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
    private pack:StrataPack,private material:(id:string)=>THREE.Material){
    this.parent.name='strata-base-'+record.id;
    this.parent.userData.dynamicInstanced=true;
    scene.add(this.parent);
  }
  status(){return {id:this.record.id,queries:this.visibility.size,deferred:this.deferred,loading:this.pending,resident:!!this.fine,active:!!this.fine?.visible,packBytes:this.pack.bytesReceived};}
  update(t:number,cam:THREE.Vector3,focalPx:number){
    if(this.disposed)return;
    const {min,max}=this.record.manifest.bounds;
    const d=Math.hypot(Math.max(min[0]-cam.x,0,cam.x-max[0]),
      Math.max(min[1]+this.ground-cam.y,0,cam.y-max[1]-this.ground),
      Math.max(min[2]-cam.z,0,cam.z-max[2]));
    // Project a 0.45 metre facade feature with a deadband for zoom and replay cuts.
    const pixels=.45*focalPx/Math.max(1,d);
    this.want=pixels>(this.want?1.6:2.1);
    this.swap();
    this.deferred=false;
    if(!this.want && !this.fine && !this.pending && this.visibility.size && pixels>=1.15){
      const now=performance.now();
      this.deferred=true;
      for(const sample of this.visibility.values()){
        if(!sample.hidden || now-sample.at>150){ this.deferred=false; break; }
      }
      if(this.deferred)return;
    }
    if(pixels<1.15){
      if(this.fine && !this.want && t-this.lastNear>20){release(this.fine);this.fine=undefined;}
      return;
    }
    this.lastNear=t;
    if(this.fine||this.pending||t<this.retryAt)return;
    this.pending=true;
    void this.pack.read(this.record.offset,this.record.manifest.totalBytes).then(bytes=>{
      if(this.disposed)return;
      const next=detailedTower(this.record,bytes,this.ground,this.material);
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
