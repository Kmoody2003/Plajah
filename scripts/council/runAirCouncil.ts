import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {library,titleX,titleWidth,counts} from '../../services/motion/broadcast';
import {MUSIC_PERSONAS} from '../../services/melos/council/musicCouncilPersonas';
import {platformTemplateDirections} from '../../services/motion/council/motionTemplates';
import {localAdvice as motion} from '../../services/motion/council/motionCouncilService';
import {localAdvice as music} from '../../services/melos/council/musicCouncilService';
import {COUNCIL_LIST} from '../../services/council/councilDirectors';
import {directorSystem} from '../../services/council/councilPrompts';
import {ARIA_ACTION_STUNT_COUNCIL} from '../../services/aria/ariaCreativeRoles';
import {GAME_COUNCIL_LIST} from '../../services/game/council/gameCouncilService';
import {airScore} from '../../services/motion/airScore';

const dirs=platformTemplateDirections(library.map(p=>({...p,duration:5.8,
  format:p.j===1||p.j===2?'lower-third':'full-page',
  tags:['cinematic','3D', ['orchestral','glacial','brass','nocturne'][p.k]]})),[]);
const timings:Record<string,number>={};
const scores=new Set<string>();
const advice=new Map<string,number>();
function reference(proposal:unknown){
  const key=JSON.stringify(proposal);
  if(!advice.has(key))advice.set(key,advice.size);
  return advice.get(key)!;
}
const records=library.map((p,n)=>{
  const d=dirs[n];
  assert.equal(d.templateId,p.id);
  const enter=d.timing.enterSec;
  const score=airScore(p,enter,5.8);
  const left=titleX[p.j]-([1,3].includes(p.j)?0:titleWidth[p.j]/2);
  assert(left>=.1&&left+titleWidth[p.j]<=.9);
  assert(counts[p.i]<=180);
  const ask=p.name+' — land the cue at '+enter+' seconds. Keep the title readable over live footage.';
  const m=motion({ask,medium:p.j===1?'lower-third':'title',crew:[d.lead]},{
    tempo:score.bpm,fps:30,delivery:'broadcast',aspect:'16:9'});
  const a=music({ask,genre:'cinematic',platform:'Broadcast'});
  const film=motion({ask,medium:'logo-sting'},{tempo:score.bpm,fps:30,delivery:'broadcast'});
  const fx=motion({ask,medium:'vj-loop'},{tempo:score.bpm,fps:30,delivery:'broadcast'});
  assert(film.proposals.some(x=>x.personaId==='CINEMATIC'));
  assert(['PRODUCER','COMPOSER'].every(id=>a.proposals.some(x=>x.personaId===id)));
  const parts=score.arrangement.map(t=>{
    const notes=t.clips[0].notes!;
    assert(notes.length && notes.every(x=>x.startBeats>=0&&x.lengthBeats>0&&x.startBeats+x.lengthBeats<=5.8*score.bpm/60));
    return [t.name,notes.map(x=>[x.startBeats,x.lengthBeats,x.key,x.vel])];
  });
  scores.add(JSON.stringify([score.bpm,parts]));
  timings[p.id]=enter;
  return {id:p.id,direction:d,ask,checks:{left,right:left+titleWidth[p.j],instances:counts[p.i],lightArrival:enter},
    brief:{ask,surface:'Tela / Fabula / Anima',domain:'Broadcast 3D',constraints:[
      'Review the opening camera move and rim lighting at the score downbeat.',
      score.bpm+' BPM, 5.8 seconds, 16:9, 30 fps, live video underlay',
      'Preserve title-safe margins and real-time playback. Identify one concrete revision per discipline.']},
    adviceRefs:[...new Set([...m.proposals,...film.proposals,...fx.proposals,...a.proposals].map(reference))],
    motion:[...new Set([...m.proposals,...film.proposals].map(x=>x.personaId))],
    music:a.proposals.map(x=>x.personaId),bpm:score.bpm,parts:parts.map(x=>x[0])};
});
assert.equal(new Set(records.map(x=>x.id)).size,400);
assert.equal(scores.size,400);
mkdirSync('docs/motion',{recursive:true});
writeFileSync('docs/motion/air-review.json',JSON.stringify({
  method:'Motion template direction and local Motion and Music Council advice. No cloud deliberation or master approval.',
  advice:[...advice.keys()].map(x=>JSON.parse(x)),
  outstanding:{art:COUNCIL_LIST.map(x=>({id:x.id,system:directorSystem(x.id)})),
    game:GAME_COUNCIL_LIST.map(x=>({id:x.id,protects:x.protects,challenges:x.challenges})),
    cinematography:ARIA_ACTION_STUNT_COUNCIL.find(x=>x.id==='ACTION_CINEMATOGRAPHER'),
    lighting:MUSIC_PERSONAS.LD.questions,other:['film direction','rendered mix and master']},records},null,1));
writeFileSync('services/motion/airTiming.json',JSON.stringify(timings,null,1));
console.log(records.length,scores.size,records[0]);
