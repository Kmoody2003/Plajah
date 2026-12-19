
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {injectProfileMidlineDepthZ as inject} from '../services/characterRigger/headGeometryFit';

const features=[10,151,9,8,168,6,197,195,5,4,1,19,94,2,164,0,11,12,13,14,15,16,17,18,200,199,175,152];
function landmarks(){
  const pts=new Float32Array(468*3);
  features.forEach((id,i)=>{pts[id*3+1]=1.7-i*.005; pts[id*3+2]=.1});
  return pts;
}
function frame(side:1|-1,scale=1000){
  const rows:Parameters<typeof inject>[1]['rows']=[];
  for(let i=0;i<140;i++){
    const z=i<20?.103:i<70?.108:i<120?.098:.095;
    rows.push([scale*(.2+i/1000),300-z*scale,300+z*scale,side===-1,side===1]);
  }
  return {frame:0,theta:side*Math.PI/2,M:[[0,0,side*scale],[0,-scale,0]],t:[300,scale*1.9],rows} as Parameters<typeof inject>[1];
}
test('sparse profile rejection leaves every coordinate intact',()=>{
  const pts=landmarks(),before=pts.slice(),f=frame(1);
  f.rows.splice(28);
  const r=inject(pts,f,1);
  assert.ok(r.landmarks>0&&!r.applied);
  assert.deepEqual(pts,before);
});
test('both orientations and scales preserve regional depth differences',()=>{
  const expected=landmarks();
  for(const side of [1,-1] as const)for(const scale of [1000,1800]){
    const pts=landmarks(),r=inject(pts,frame(side,scale),side);
    assert.deepEqual(r.regions,['brow','nose','lips','chin']);
    assert.ok(r.applied);
    assert.ok(pts[1*3+2]>pts[9*3+2]&&pts[9*3+2]>.1);
    assert.ok(pts[13*3+2]<.1&&pts[152*3+2]<pts[13*3+2]);
    if(side===1&&scale===1000)expected.set(pts);
    assert.deepEqual(pts,expected);
  }
});
test('a gap in the silhouette does not invent lip depth',()=>{
  const pts=landmarks(),before=pts.slice(),f=frame(-1);
  f.rows.splice(65,55);
  assert.ok(inject(pts,f,-1).applied);
  assert.equal(pts[13*3+2],before[13*3+2]);
});
