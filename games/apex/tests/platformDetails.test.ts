import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {industrialMaps,type PlatformTextureSet} from '../../../playkit/materials/platformTextures';
import {fitSovereignOutlets,projectSovereignLights,sovereignOptics} from '../src/sovereignOptics';

test('public texture records point to shipped maps and group variants',()=>{
 const sets:PlatformTextureSet[]=JSON.parse(fs.readFileSync('public/playkit/materials/catalog.json','utf8')).items;
 const ids=new Map(sets.map(s=>[s.id,s]));
 assert.equal(ids.size,sets.length);
 for(const s of sets)for(const url of Object.values(s.maps).flat()){
   assert.ok(url&&fs.existsSync('public'+url),url);
 }
 const iron=ids.get('games/apex/car/ironhide_hy')!;
 assert.equal(iron.usage,'asset');
 assert.ok(iron.maps.normal!.some(url=>url.endsWith('.ktx2')));
 for(const id of ['board-concrete','red-brick','corrugated-steel'] as const){
   const set=ids.get('playkit/materials/industrial/'+id)!;
   for(const [role,url] of Object.entries(industrialMaps(id)))assert.ok(set.maps[role]?.includes(url));
 }
});

test('hero lamps mirror across the centre and use separate reflector and emission maps',()=>{
 const g=new T.BufferGeometry().setFromPoints([new T.Vector3(.58,.64,2),new T.Vector3(-.58,.64,2)]);
 projectSovereignLights({head:g});
 assert.equal(g.attributes.uv.getX(0),g.attributes.uv.getX(1));
 for(const rear of [true,false]){
   const mat=new T.MeshPhysicalMaterial();
   sovereignOptics(mat,rear);
   assert.notEqual(mat.map,mat.emissiveMap);
   assert.equal(mat.map!.colorSpace,T.SRGBColorSpace);
 }
});

test('four GT-R tips keep recessed bores at each detail level',()=>{
 for(const file of ['lod0','lod1','lod2']){
   const parts:Record<string,T.BufferGeometry>={};
   fitSovereignOutlets(parts,file);
   assert.equal(Object.keys(parts).length,8);
   for(const key of Object.keys(parts).filter(k=>k.startsWith('chrome'))){
     const rim=parts[key],bore=parts[key.replace('chrome#tip','seal#bore')];
     rim.computeBoundingBox();bore.computeBoundingBox();
     assert.ok(bore.boundingBox!.min.z>rim.boundingBox!.min.z+.01);
   }
 }
});

test('shared texture selection respects resolution and decoder support',async()=>{
 const {selectTextureUrl}=await import('../../../playkit/materials/platformTextures');
 const set:PlatformTextureSet={id:'demo',usage:'surface',maps:{base:['/base_2k.jpg','/base_1024.ktx2','/base_1024.jpg']}};
 assert.equal(selectTextureUrl(set,'base',1024),'/base_1024.jpg');
 assert.equal(selectTextureUrl(set,'base',1024,true),'/base_1024.ktx2');
 assert.equal(selectTextureUrl(set,'base',2048),'/base_2k.jpg');
 assert.equal(selectTextureUrl(set,'base',512),undefined);
});

test('Sovereign grille, hood reveal and fitted lamps batch across three levels',async()=>{
 const {fitSovereignPanels}=await import('../src/sovereignPanels');
 const {mergeGeometries}=await import('three/addons/utils/BufferGeometryUtils.js');
 for(const file of ['lod0','lod1','lod2']){
   const parts:Record<string,T.BufferGeometry>={};
   fitSovereignPanels(parts,file);
   for(const kind of ['seal','gunmetal','chrome','head','tail']){
     const geo=mergeGeometries(Object.entries(parts).filter(([name])=>name.startsWith(kind+'#')).map(([,g])=>g));
     assert.ok(geo.index&&geo.index.count>0);
     assert.ok(geo.attributes.position.array.every(Number.isFinite));
     assert.equal(geo.attributes.uv.count,geo.attributes.position.count);
   }
   for(const side of [1,-1]){
     assert.ok(parts['head#'+side].attributes.normal.getZ(42)>0);
     assert.ok(parts['tail#'+side].attributes.normal.getZ(42)<0);
   }
 }
});

test('Sovereign hood has a folded paint edge and carries both vent inserts at every LOD',async()=>{
  const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
  const {fitSovereignPanels}=await import('../src/sovereignPanels');
  for(const file of ['lod0','lod1','lod2']){
    const bytes=fs.readFileSync('public/games/apex/car/sovereign_hy/zones/'+file+'.glb');
    const end=20+bytes.readUInt32LE(12);
    const doc=JSON.parse(bytes.subarray(20,end).toString());
    // Keep the GLB chunk offsets intact while skipping browser image decoding.
    for(const mesh of doc.meshes)for(const prim of mesh.primitives)delete prim.material;
    bytes.write(JSON.stringify(doc).padEnd(end-20),20,end-20,'utf8');
    const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
    const parts:Record<string,T.BufferGeometry>={};
    for(const m of scene.children as T.Mesh[])parts[m.name]=m.geometry;
    const skin=parts.hood_paint.attributes.position;
    const original=skin.clone();
    const bodyVertices=parts.paint.attributes.position.count;
    fitSovereignPanels(parts,file);
    assert.ok(parts['trunk_paint#hem']?.index?.count,file+' folded deck');
    assert.ok(parts['trunk_paint#return']?.index?.count,file+' moving spoiler underside');
    const bumper=parts.paint.attributes.position;
    assert.ok(bumper.count>bodyVertices);
    for(const side of [-1,1]){
      let corner=false;
      for(let i=bodyVertices;i<bumper.count;i++){
        if(side*bumper.getX(i)>.74&&bumper.getZ(i)<-1.6)corner=true;
      }
      assert.ok(corner,file+' bumper joint '+side);
    }
    let samples=0;
    for(let i=0;i<skin.count;i++){
      const x=Math.abs(original.getX(i)),z=original.getZ(i);
      if(x<.619||z<1.1||z>1.9)continue;
      const inset=x-Math.abs(skin.getX(i));
      assert.ok(inset>.0013&&inset<.0016,file+' hood side inset '+inset);
      samples++;
    }
    assert.ok(samples>0);
    const hem=parts['hood_paint#hem'];
    assert.ok(hem?.index?.count);
    for(const side of [-1,1]){
      assert.ok(parts['trunk_chrome#badge'+side]?.index?.count);
      assert.ok(parts['trunk_chrome#wing'+side]?.index?.count);
    }
    for(const name of ['paint','paint#head','paint#tail','trunk_paint#trunk_tail']){
      if(!parts[name])continue;
      const normals=parts[name].attributes.normal;
      assert.ok(normals.array.every(Number.isFinite),file+' '+name);
    }
    for(const kind of ['hood_seal#duct','hood_gunmetal#duct']){
      const inserts=Object.entries(parts).filter(([k])=>k.startsWith(kind));
      assert.equal(inserts.length,4);
      for(const [,g] of inserts){
        assert.ok(g.index?.count);
        assert.ok(g.attributes.position.array.every(Number.isFinite));
        g.computeBoundingBox();
        assert.ok(g.boundingBox!.min.y>.75 && g.boundingBox!.max.y<.96);
      }
    }
    assert.ok(!parts['hood_seal#return']);
    const p=hem.attributes.position;
    for(let i=0;i<p.count;i+=10)assert.ok(Math.abs(p.getY(i)-p.getY(i+8)-.014)<1e-5);
    for(const k of ['paint','trim']){
      const g=parts[k],pos=g.attributes.position;
      for(const j of g.index!.array)assert.ok(!(Math.abs(pos.getX(j))<.5&&pos.getZ(j)>1.5&&pos.getZ(j)<1.96&&pos.getY(j)>.76),file+' fixed '+k);
    }
  }
});
