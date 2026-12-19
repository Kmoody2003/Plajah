
import type {CapturedPerformanceSample} from './performanceDataset';
const unit=(n:number)=>Number.isFinite(n)?Math.max(0,Math.min(1,n)):0;

export function sampleFace(samples:CapturedPerformanceSample[],time:number){
  if(!samples.length)return {};
  let lo=0,hi=samples.length-1;
  while(lo+1<hi){
    const mid=(lo+hi)>>1;
    if(samples[mid].t<=time)lo=mid;else hi=mid;
  }
  const a=samples[lo],b=samples[hi];
  const t=unit((time-a.t)/Math.max(.001,b.t-a.t));
  const mix=(x:number,y:number)=>unit(x+(y-x)*t);
  const smile=mix(a.smile,b.smile),furrow=mix(a.browFurrow,b.browFurrow);
  return {jawOpen:mix(a.jawOpen,b.jawOpen),mouthSmileLeft:smile,mouthSmileRight:smile,
    browInnerUp:mix(a.browLift,b.browLift),browDownLeft:furrow,browDownRight:furrow};
}

// SpeechSynthesis exposes word offsets but no PCM. Approximate articulation between events.
export function wordPose(text:string,index:number){
  const c=text.charAt(Math.floor(index)).toLowerCase();
  const closed=!c||/[\s.,!?;:bmp]/.test(c);
  const round=/[ouw]/.test(c),wide=/[ei]/.test(c);
  return {jawOpen:closed?0:round?.34:wide?.28:/[ay]/.test(c)?.54:.14,
    mouthClose:/[bmp]/.test(c)?.9:0,mouthFunnel:round?.46:0,mouthPucker:round?.32:0,
    mouthStretchLeft:wide?.26:0,mouthStretchRight:wide?.26:0};
}

export function acceleration(x:number,last:number,previous:number,dt:number,prevDt:number){
  return 2*((x-last)/dt-(last-previous)/prevDt)/(dt+prevDt);
}

export class PreviewScale {
  private seconds=0;
  private frames=0;
  private stable=0;
  scale=1;
  update(dt:number){
    if(dt<=0||dt>.18)return this.scale;
    this.seconds+=dt;this.frames++;
    if(this.seconds<1)return this.scale;
    const fps=this.frames/this.seconds;
    this.seconds=0;this.frames=0;
    this.stable=fps>55?this.stable+1:0;
    if(fps<42)this.scale=Math.max(.65,this.scale-.1);
    if(this.stable>=3){this.scale=Math.min(1,this.scale+.05);this.stable=0}
    return this.scale;
  }
}
