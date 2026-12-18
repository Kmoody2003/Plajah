import test from 'node:test';
import assert from 'node:assert/strict';
import { RaceEvents } from '../src/raceEvents';
import { DRIVE_PRESETS, measurePerformance, stepCarDynamics } from '../src/vehicleDynamics';
import { createCarState } from '../src/physics';
import { CARS } from '../src/manufacturers';
import { gridShot } from '../src/gridDirector';

test('damage follows hits, repair, seek, loop and live restoration', () => {
  const events = new RaceEvents(), car = { dents: 0 };
  const reset = () => { car.dents = 0; };
  const hit = () => { car.dents++; };
  for(const [t,apply] of [[1,hit],[2,hit],[3,reset],[4,hit]] as const) {
    apply(); events.add(t, car, reset, apply);
  }
  for(const [t,n] of [[0,0],[2,2],[3,0],[1,1],[1,1],[0,0],[Infinity,1]]) {
    events.seek(t); assert.equal(car.dents,n);
  }
});

test('grid cuts return to chase before controls unlock', () => {
  assert.deepEqual([3,2,1,0.5,0].map(s=>gridShot(s,true)),['nose','driver','rear','race','race']);
  assert.equal(gridShot(1.5,false),'wheel');
});

for (const mode of ['arcade','simulation'] as const) test(mode+' launch and braking into either turn without automatic braking', () => {
  const spec = CARS.kestrel;
  const t = measurePerformance(spec,mode).zeroTo100;
  assert.ok(t>3 && t<5);
  for (const steer of [-0.55,0.55]) {
    const s = createCarState(0,0,0,0);
    s.vel.z=28;
    for(let i=0;i<60;i++) stepCarDynamics(s,spec,{throttle:0,brake:1,steer,handbrake:false},1/60,()=>0,()=>'asphalt',[],DRIVE_PRESETS[mode]);
    assert.ok(s.speedMps < 20 && s.speedMps > 7, String(s.speedMps));
    assert.ok(s.pos.x*steer>0.9 && Math.abs(s.yaw)<1.4, JSON.stringify([s.pos.x,s.yaw]));
  }
});

test('controller turn-in during sustained LT at 108 km/h', () => {
  for (const [mode, assists] of Object.entries(DRIVE_PRESETS)) {
    for(const steer of [-0.6,0.6]) {
      const s=createCarState(0,0,0,0);
      s.vel.z=30;
      for(let i=0;i<60;i++) stepCarDynamics(s,CARS.kestrel,
        {throttle:0,brake:1,steer:i<12?0:steer,handbrake:false,analogSteer:true,analogPedals:true},
        1/60,()=>0,()=>'asphalt',[],assists);
      assert.ok(s.pos.x*steer>0.85 && s.speedMps<23, JSON.stringify([mode,s.pos.x,s.speedMps]));
    }
  }
});
