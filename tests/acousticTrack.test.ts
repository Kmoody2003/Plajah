
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acousticTrack,speechAt} from '../playkit/character/acousticTrack';
test('silence leaves the visual track available',()=>{
  assert.equal(acousticTrack(new Float32Array(16000),16000),undefined);
});
test('timing, pause, rounding, high frequencies and end of clip',()=>{
  for(const rate of [16000,44100,48000]){
    const samples=Float32Array.from({length:rate},(_,i)=>{
      const t=i/rate;
      return t>.3&&t<.6?0:.2*Math.sin(2*Math.PI*t*(t<.5?240:3400));
    });
    const track=acousticTrack(samples,rate)!;
    assert.equal(track.frames.length,150);
    const a=speechAt(track,.15),b=speechAt(track,.8);
    assert.ok(a.jawOpen>b.jawOpen&&a.mouthPucker>b.mouthPucker);
    assert.ok(b.mouthStretchLeft>a.mouthStretchLeft);
    assert.equal(speechAt(track,.45).jawOpen,0);
    assert.equal(speechAt(track,1).jawOpen,0);
  }
});
