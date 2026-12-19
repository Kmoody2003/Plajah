
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {alignDialogue,dialoguePose} from '../playkit/character/dialogueAlignment';
const track={hz:50,frames:Array.from({length:50},(_,i)=>[i>=20&&i<30?0:140,20,20]).flat()};
test('text estimates closures, vowels and transitions without bridging silence',()=>{
 const c=alignDialogue('boo fee',track);
 assert.ok(dialoguePose(c,.04).mouthClose>.9);
 assert.ok(dialoguePose(c,.3).mouthPucker>.5);
 assert.ok(Object.values(dialoguePose(c,.5)).every(v=>v===0));
 assert.ok(dialoguePose(c,.61).mouthRollLower>.4);
 assert.ok(dialoguePose(c,.95).mouthStretchLeft>.4);
 assert.equal(dialoguePose(c,1).jawOpen,0);
});
test('silent and empty inputs return no articulation',()=>{
 assert.deepEqual(alignDialogue('a',{hz:50,frames:[0,0,0]}),[]);
 assert.deepEqual(alignDialogue('',track),[]);
});
