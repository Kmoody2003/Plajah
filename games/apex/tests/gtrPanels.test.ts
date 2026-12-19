import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const spec = JSON.parse(fs.readFileSync(new URL('../car/legacy_gtr/spec.json',import.meta.url),'utf8'));
const base = new URL('../../../public'+spec.textured.dir,import.meta.url);
function read(file:string, root=base){
  const raw=fs.readFileSync(new URL(file,root));
  const end=20+raw.readUInt32LE(12);
  assert.equal(raw.readUInt32LE(8),raw.length);
  const doc=JSON.parse(raw.subarray(20,end).toString());
  function array(i:number){
    const a=doc.accessors[i], view=doc.bufferViews[a.bufferView];
    const Type=a.componentType===5126?Float32Array:Uint32Array;
    return new Type(raw.buffer,raw.byteOffset+end+8+(view.byteOffset??0),view.byteLength/4);
  }
  const areas=new Map<string,number>();
  for(const node of doc.nodes){
    const prim=doc.meshes[node.mesh].primitives[0],p=array(prim.attributes.POSITION),idx=array(prim.indices);
    let area=0;
    for(let i=0;i<idx.length;i+=3){
      const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
      const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
      const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
      area+=Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)/2;
    }
    assert.ok(Number.isFinite(area)&&area>0,node.name);
    areas.set(node.name,area);
  }
  return areas;
}
for(const [,lod] of spec.textured.lods)test('Legacy GTR '+lod+' cuts preserve the shell surface',()=>{
  const input=read('zones/'+lod+'.glb'),out=read(spec.textured.zones+lod+'.glb');
  for(const name of ['doorL','doorR','hood','trunk']){
    assert.ok(spec.textured.panels[name].hinge.length===3);
    assert.ok(out.get(name+'_paint')!>0.05);
    assert.ok(out.get(name+'_seal')!>0.005);
  }
  for(const name of ['doorL_glass','doorR_glass','glass'])assert.ok(out.get(name)!>0.05,name);
  const sum=(map:Map<string,number>)=>[...map].reduce((s,[k,a])=>s+(k.endsWith('_seal')?0:a),0);
  assert.ok(Math.abs(sum(input)-sum(out))<0.0001);
});

for (const id of 'vanguard aurelia solstice_r helios solstice veloce voltstrike kuronuma sidewinder corsair apex_tcr zephyr_emotion ironhide stratos_wrc terracorsa continental'.split(' ')) {
  const t = JSON.parse(fs.readFileSync(new URL('../car/'+id+'/spec.json', import.meta.url),'utf8')).textured;
  const root = new URL('../../../public'+t.dir, import.meta.url);
  for (const [,lod] of t.lods) test(id+' '+lod+' has complete movable panels', () => {
    const parts = read(t.panelDir+lod+'.glb', root);
    for (const name of ['doorL','doorR','hood','trunk']) {
      assert.ok(t.panels[name].hinge.every(Number.isFinite));
      assert.ok(parts.has(name+'_seal'));
      const area = [...parts].reduce((a,[key,v]) => a+(key.startsWith(name+'_') && !key.endsWith('_seal') ? v : 0),0);
      assert.ok(area > .05, name+' surface '+area);
    }
    if (!t.solidMaterials) {
      const original = read((t.zones || t.racePaint)+lod+'.glb', root);
      const sum = (m:Map<string,number>) => [...m].reduce((a,[k,v]) => a+(k.endsWith('_seal') ? 0 : v),0);
      assert.ok(Math.abs(sum(original)-sum(parts)) < .0001);
    }
  });
}
