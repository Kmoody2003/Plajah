import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StreetBounce } from '../../../playkit/lighting/streetBounce';
import { DistrictLight, GroveLight } from '../../../playkit/world/radiance/districtLight';

test('district keeps street lighting at boundaries and removes baked sun at night',()=>{
  const grid={meta:{origin:[0,0,0],spacing:[1,null,1],dims:[5,2,5],layers:[1,5]},
    sh:new Float32Array(50*54),ground:new Float32Array(25)};
  for(let i=0;i<50;i++) {
    grid.sh.fill(1,i*54,i*54+3);
    grid.sh.fill(i<25 ? 0 : 1,i*54+27,i*54+30);
  }
  const street=new Float32Array(9).fill(.75), light=new DistrictLight();
  assert.deepEqual(light.sample(grid,0,1,2,1,street),street);
  const noon=light.sample(grid,2,1,2,1,street)[0];
  const dusk=light.sample(grid,2,1,2,.5,street)[0];
  const night=light.sample(grid,2,1,2,0,street)[0];
  assert.ok(noon<dusk && dusk<night);
  assert.equal(night,1);
  grid.sh.fill(NaN);
  assert.deepEqual(light.sample(grid,2,1,2,1,street),street);
});

test('Ironport street bake gives bounded local contrast without changing uniform lighting',()=>{
  const base='public/games/apex/region/ironport-bounce';
  const grid=new StreetBounce(JSON.parse(readFileSync(base+'.json','utf8')),readFileSync(base+'.bin'));
  const light=new GroveLight();
  const {width,depth,spacing,origin}=grid.meta;
  let changed=0,total=0;
  for(let i=5;i<width-10;i+=6) for(let j=5;j<depth-5;j+=6){
    const x=origin[0]+spacing*i,z=origin[1]+spacing*j;
    light.begin(grid,x,z,1);
    assert.equal(light.factor(x,z,0),1);
    const k=light.factor(x+48,z,48**2);
    assert.ok(k>=.84 && k<=1.09);
    assert.equal(light.factor(x+120,z,120**2),1);
    if(Math.abs(k-1)>.01)changed++;
    total++;
  }
  console.log({changed,total});
  assert.ok(changed>0);
  light.begin(undefined,0,0,1);
  assert.equal(light.factor(1,0,1),1);
});
