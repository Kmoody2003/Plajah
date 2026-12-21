import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameBudget, TexturePages, selectDetail, groveTint } from '../../../playkit/world/renderBudget';

test('slow frames reduce uploads before gradual recovery',()=>{
  const b = new FrameBudget();
  let t=1000; b.tick(t);
  for(let i=0;i<120;i++) b.tick(t+=24);
  assert.equal(b.uploads,1); assert.equal(b.probeStride,7);
  for(let i=0;i<600;i++) b.tick(t+=16);
  assert.equal(b.pressure,0); assert.equal(b.report().p95,16);
  assert.equal(b.report().fps,62.5);
});

test('failed and late pages cannot alias resident slots',()=>{
  const p = new TexturePages(3), visible = new Set(['b']);
  const a=p.reserve('a',visible)!, b=p.reserve('b',visible)!;
  p.finish('a',a.epoch,false); p.finish('b',b.epoch,true);
  const c=p.reserve('c',visible)!;
  assert.equal(c.slot,a.slot);
  assert.equal(p.lookup('c'),0);
  assert.equal(p.reserve('d',visible),undefined);
  p.finish('c',c.epoch,true);
  const d=p.reserve('d',visible)!;
  assert.equal(d.slot,c.slot);
  p.finish('d',c.epoch,true);
  assert.equal(p.lookup('d'),0);
  assert.equal(p.lookup('b'),b.slot);
});

test('hierarchy keeps coarse geometry until all siblings arrive',()=>{
  const leaf={id:1,x:0,y:0,z:0,radius:0,error:0};
  const root={...leaf,id:0,error:1,children:[leaf,{...leaf,id:2}]};
  const resident=new Set([0,1]), refined=new Set<number>(), request=new Set<number>();
  function draw(z:number) {
    const ids:number[]=[];
    selectDetail(root,{x:0,y:0,z},100,resident,refined,request,ids);
    return ids;
  }
  assert.deepEqual(draw(20),[0]); assert.ok(request.has(2));
  resident.add(2); assert.deepEqual(draw(20),[1,2]);
  assert.deepEqual(draw(50),[1,2]); assert.deepEqual(draw(80),[0]);
  assert.deepEqual(draw(50),[0]);
});
test('regional leaf tint is deterministic and bounded',()=>{
  for(let i=-200;i<=200;i++){
    const rgb=groveTint(i,37);
    assert.deepEqual(rgb,groveTint(i,37));
    assert.ok(rgb.every(x=>x>=.93-1e-8 && x<=1.07));
  }
});
