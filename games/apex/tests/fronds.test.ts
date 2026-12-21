import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPlaykitGrownTreeVariantMeshes} from '../../../playkit/world/architecturalForms';
import {flattenFronds,useFlatFronds} from '../../../playkit/world/strata/fronds';

for (const [species,seed,cards] of [['pnw-douglas-fir',107,130],['great-lakes-oak',409,120],['silver-birch',521,110]] as const) {
  test(species+' bark and foliage geometry',()=>{
    const tree=buildPlaykitGrownTreeVariantMeshes(species,seed,cards);
    assert.ok(tree);
    const {bark,leaves}=tree;
    const flat=flattenFronds(leaves.positions,leaves.indices);
    assert.ok(flat);
    assert.equal(flat.index.length*2,leaves.indices.length);
    for(let i=0;i<flat.index.length;i+=6)
      assert.deepEqual([...flat.index.subarray(i,i+6)],[i,i+3,i+2,i+2,i+3,i+5]);
    const p=bark.positions;
    // Face normal dotted with the outward radius of the first trunk ring.
    const [a,b,c]=Array.from(bark.indices.slice(0,3),i=>i*3);
    const x=p[b]-p[a], y=p[b+1]-p[a+1], z=p[b+2]-p[a+2];
    const u=p[c]-p[a], v=p[c+1]-p[a+1], w=p[c+2]-p[a+2];
    assert.ok((y*w-z*v)*p[a]+(z*u-x*w)*p[a+1]+(x*v-y*u)*p[a+2]>0);
    console.log(species,leaves.indices.length/3,flat.index.length/3,flat.error,useFlatFronds(180,20,flat.error,1000,false));
  });
}
test('zoom restores arches, near ring is protected, transition has hysteresis',()=>{
  assert.ok(useFlatFronds(150,20,.01,1000,false));
  assert.ok(!useFlatFronds(150,20,.01,3000,true));
  assert.ok(!useFlatFronds(30,20,.001,1000,true));
  assert.ok(useFlatFronds(75,20,.01,1000,true));
  assert.ok(!useFlatFronds(75,20,.01,1000,false));
  assert.equal(flattenFronds(new Float32Array(18),new Uint32Array(12)),undefined);
});
