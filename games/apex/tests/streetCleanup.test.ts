import test from 'node:test';
import assert from 'node:assert/strict';
import { uniqueStreetLinks, repairNetwork, type RepairRoad } from '../src/civil/networkRepair';
import { retirePavement } from '../src/civil/retirePavement';

test('a connector along asphalt is redundant but a transverse access road stays',()=>{
  const street: RepairRoad={kind:'paved',town:true,xz:[[0,0],[100,0]]};
  const along={...street,connector:true,xz:[[20,0],[80,2]]};
  const across={...street,connector:true,xz:[[20,0],[20,60]]};
  assert.deepEqual(uniqueStreetLinks([street,along,across]),[street,across]);
  assert.equal(uniqueStreetLinks([street,{...along,fixed:true}]).length,2);
});

test('street cleanup preserves the junction and trench beneath a removed spur',()=>{
  const data=new Uint8ClampedArray(100*100*4).fill(255);
  data[4*(50*100+75)+3]=47;
  retirePavement({width:100,height:100,data},{x:0,y:0,z:100,w:100},
    [{c:'street',p:[[50,50],[90,50]]}],[{c:'street',p:[[50,10],[50,90]]}]);
  const at=(x:number)=>Array.from(data.slice(4*(5000+x),4*(5001+x)));
  assert.deepEqual(at(75),[0,0,0,47]);
  assert.deepEqual(at(50),[255,255,255,255]);
  assert.deepEqual(at(10),[255,255,255,255]);
});

test('street ends serving sites survive while short unused spurs are removed',()=>{
  const city=[{c:'street',p:[[0,0],[200,0]]},{c:'street',p:[[100,0],[100,40]]}];
  const plan=(r:number)=>repairNetwork([],{city,destinations:[{x:100,z:40,r,kind:'site'}]});
  assert.equal(plan(10).removedCity.length,0);
  assert.equal(repairNetwork([],{city}).removedCity.length,1);
});

test('reversed duplicate links keep the wider carriageway',()=>{
  const narrow: RepairRoad={kind:'paved',connector:true,town:true,half:3.4,xz:[[0,0],[20,0]]};
  const wide={...narrow,half:5,xz:[[20,0],[0,0]]};
  assert.deepEqual(uniqueStreetLinks([narrow,wide]),[wide]);
  assert.deepEqual(uniqueStreetLinks([wide,narrow]),[wide]);
});
