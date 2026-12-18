import test from 'node:test';
import assert from 'node:assert/strict';
import { WetRoad, waterContact } from '../src/wetRoad';
import { LensRain } from '../src/lensRain';

test('wet roads retain water after rain and dry faster in sun and wind', () => {
  const road = new WetRoad();
  for (let i = 0; i < 3600; i++) road.update(1 / 60, 1, 0.1, 0.3);
  assert.ok(road.wetness > 0.9);
  assert.ok(road.pooling > 0.3);
  const wet = road.wetness, pool = road.pooling;
  road.update(1 / 60, 0, 1, 1);
  assert.ok(road.wetness > wet - 0.001 && road.pooling > pool - 0.001);
  const shade = new WetRoad(); shade.wetness = road.wetness; shade.pooling = road.pooling;
  for (let i = 0; i < 1800; i++) { road.update(1 / 60, 0, 1, 1); shade.update(1 / 60, 0, 0, 0); }
  assert.ok(road.wetness < shade.wetness);
  assert.ok(road.wetness >= 0 && road.pooling >= 0);
});

test('water buildup is consistent at 30 and 120 Hz', () => {
  const a = new WetRoad(), b = new WetRoad();
  for (let i = 0; i < 30 * 90; i++) a.update(1 / 30, 0.75, 0.2, 0.4);
  for (let i = 0; i < 120 * 90; i++) b.update(1 / 120, 0.75, 0.2, 0.4);
  assert.ok(Math.abs(a.wetness - b.wetness) < 0.002);
  assert.ok(Math.abs(a.pooling - b.pooling) < 0.002);
});

test('aquaplaning needs standing water and speed; unloaded tyres lose contact earlier', () => {
  assert.equal(waterContact(70, 0, 0).hydro, 0);
  assert.equal(waterContact(4, 1, 6).hydro, 0);
  assert.ok(waterContact(40, 1, 6).hydro > waterContact(20, 1, 6).hydro);
  assert.ok(waterContact(25, 1, 4, 0.55).hydro > waterContact(25, 1, 4, 1.4).hydro);
  assert.ok(waterContact(40, 1, 6).grip < waterContact(40, 1, 0).grip);
});

import { createCanvas } from '@napi-rs/canvas';

test('rain leaves most of the chase view clear and a replay seek clears water and pending splash', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{ configurable:true, value:{createElement:()=>createCanvas(1,1)} });
  try {
    let seed = 98;
    const lens = new LensRain(() => (seed = seed * 16807 % 2147483647) / 2147483647);
    const input = {dt:1/30,rain:1,speed:50,crossWind:0,headWind:0,gust:0,exposed:true,mode:'lens' as const,aspect:16/9};
    const c = lens.texture.image as HTMLCanvasElement;
    const ctx = c.getContext('2d')!;
    let peak = 0;
    for (let i=0;i<300;i++) {
      lens.update(input);
      if(i%15) continue;
      const pixels = ctx.getImageData(0,0,c.width,c.height).data;
      let wet = 0, centre = 0;
      for(let j=3;j<pixels.length;j+=4) if(pixels[j]) {
        const k = (j-3)/4;
        wet++;
        if(Math.abs(k%c.width/c.width-0.5)<0.15 && Math.abs(Math.floor(k/c.width)/c.height-0.5)<0.25) centre++;
      }
      peak = Math.max(peak,wet);
      assert.ok(centre < c.width*c.height*0.15*0.08);
    }
    assert.ok(peak>0 && peak<c.width*c.height*0.08);
    lens.splash(1);
    lens.clear();
    assert.equal(lens.uniforms.uLensWaterOn.value,0);
    lens.update({...input,rain:0});
    assert.equal(lens.amount,0);
    lens.texture.dispose();
  } finally {
    if (old) Object.defineProperty(globalThis,'document',old);
    else Reflect.deleteProperty(globalThis,'document');
  }
});
