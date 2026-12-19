import type {SpeechTrack} from './acousticTrack';

const shapes={
  rest:[0,0,0,0,0], shut:[0,.95,0,0,0], teeth:[.11,0,0,.16,.48],
  round:[.26,0,.62,0,0], open:[.63,0,.04,0,0], wide:[.32,0,0,.45,0],
  hiss:[.1,0,.06,.26,0], soft:[.17,0,0,.08,0]
};
type Shape=keyof typeof shapes;
export interface MouthCue {start:number;end:number;shape:Shape}
function classify(token:string):Shape{
  if(/^[bmp]$/.test(token))return 'shut';
  if(/^(ph|f|v)$/.test(token))return 'teeth';
  if(/^(oo|ou|ow|sh|ch|wh|[ouw])$/.test(token))return 'round';
  if(/^(ee|ea|ie|[eiy])$/.test(token))return 'wide';
  if(/^[a]$/.test(token))return 'open';
  return /^[szx]$/.test(token)?'hiss':'soft';
}

// Approximate English articulation in voiced time. Never stretch a cue across a pause.
export function alignDialogue(text:string,track:SpeechTrack):MouthCue[]{
  const tokens=text.toLowerCase().match(/ph|ee|ea|ie|oo|ou|ow|sh|ch|wh|[a-z]/g)??[];
  if(!tokens.length||!track.hz)return [];
  const units=tokens.map(classify);
  const weights=units.map(s=>['open','wide','round'].includes(s)?2:1);
  const total=weights.reduce<number>((a,b)=>a+b,0);
  const active:number[]=[];
  for(let i=0;i<track.frames.length;i+=3)if(track.frames[i]>6)active.push(i/3);
  const cues:MouthCue[]=[];
  let index=0,limit=weights[0];
  for(let n=0;n<active.length;n++){
    while(index<units.length-1&&(n+.5)*total>=limit*active.length)limit+=weights[++index];
    const start=active[n]/track.hz,end=(active[n]+1)/track.hz;
    const prev=cues[cues.length-1],shape=units[index];
    if(prev&&prev.shape===shape&&prev.end===start)prev.end=end;
    else cues.push({start,end,shape});
  }
  return cues;
}
export function dialoguePose(cues:MouthCue[],time:number){
  let lo=0,hi=cues.length;
  while(lo<hi){
    const m=(lo+hi)>>1;
    if(cues[m].end<=time)lo=m+1;else hi=m;
  }
  const cue=cues[lo];
  const current=cue&&cue.start<=time?cue:undefined;
  const next=cues[lo+1];
  const a=shapes[current?.shape??'rest'];
  const b=shapes[next?.shape??'rest'];
  const blend=current&&next&&current.end===next.start?
    Math.max(0,1-(current.end-time)/Math.min(.045,(current.end-current.start)*.45)):0;
  const value=(i:number)=>a[i]+(b[i]-a[i])*blend;
  return {jawOpen:value(0),mouthClose:value(1),mouthPucker:value(2),mouthFunnel:value(2)*.8,
    mouthStretchLeft:value(3),mouthStretchRight:value(3),mouthRollLower:value(4)};
}
