import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {series} from '../src/raceSeries';
import {buildSeriesCar} from '../src/seriesCar';
import {CAR_BY_ID,stockSpec} from '../src/garage/catalog';
import {tunnelLining} from '../src/tunnelLining';

for(const d of series) test(d.id+' has complete geometry and a matching drivetrain',()=>{
  const spec=stockSpec(CAR_BY_ID[d.id]);
  assert.equal(spec.engine.soundBank,d.bank);
  assert.equal(spec.massKg,d.kg);
  const rig=buildSeriesCar(d.id,new T.Group());
  rig.update(32,0.18,1/60,true,1);
  const size=new T.Box3().setFromObject(rig.group).getSize(new T.Vector3());
  assert.ok(size.x>1.8 && size.x<2.2 && size.z>4 && size.z<5.5);
  assert.ok(rig.group.userData.kit.damage);
});

test('tunnel wall has no directional light input and has two bright portals',()=>{
  const g=new T.PlaneGeometry(10,100,2,20);
  const m=tunnelLining(g,3,2,0xffffff);
  assert.ok(m.isMeshBasicMaterial);
  const tl=g.attributes.tl;
  assert.ok(tl, 'tunnel lining should carry baked lamp/portal attribute tl');
  assert.ok(tl.getY(0)>tl.getY(30) && tl.getY(60)>tl.getY(30));
});

test('closed race bodies have an actual aperture behind the grille',async()=>{
  const {closedBody}=await import('../src/seriesCar');
  const g=closedBody(1.4,false,[[.2,.4],[.4,.5]]);
  const body=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide}));
  const hits=(x:number)=>new T.Raycaster(new T.Vector3(x,.31,3),new T.Vector3(0,0,-1),0,1).intersectObject(body);
  assert.equal(hits(0).length,0);
  assert.ok(hits(.7).length);
});
