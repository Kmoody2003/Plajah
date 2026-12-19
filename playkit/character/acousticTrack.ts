// 50 Hz packed jaw, rounding and stretch. These are acoustic estimates.
export interface SpeechTrack { hz:number; frames:number[] }
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
export function acousticTrack(pcm:Float32Array,rate:number):SpeechTrack|undefined{
  if(!Number.isFinite(rate)||rate<8000||!pcm.length)return;
  const hz=50,frames:number[]=[],levels:number[]=[];
  const low=1-Math.exp(-2*Math.PI*650/rate),mid=1-Math.exp(-2*Math.PI*2600/rate);
  let l=0,m=0;
  for(let i=0;i*rate/hz<pcm.length;i++){
    const start=Math.floor(i*rate/hz),end=Math.min(pcm.length,Math.floor((i+1)*rate/hz));
    let power=0,bass=0,high=0;
    for(let j=start;j<end;j++){
      const x=pcm[j]||0;
      l+=(x-l)*low;m+=(x-m)*mid;
      power+=x*x;bass+=l*l;high+=(x-m)*(x-m);
    }
    const level=Math.sqrt(power/(end-start));
    levels.push(level);
    frames.push(level,clamp(bass/(power+1e-10)),clamp(high/(power+1e-10)));
  }
  levels.sort((a,b)=>a-b);
  const peak=levels[Math.floor(levels.length*.97)];
  if(peak<.002)return;
  const floor=Math.max(.001,Math.min(.14*peak,levels[Math.floor(levels.length*.1)]*1.6));
  for(let i=0;i<frames.length;i+=3){
    const gain=Math.sqrt(clamp((frames[i]-floor)/(peak-floor)));
    const round=frames[i+1],bright=frames[i+2];
    frames[i]=Math.round(255*gain*(.22+.52*(1-bright)));
    frames[i+1]=Math.round(255*gain*round*.48);
    frames[i+2]=Math.round(255*gain*(1-round)*.43);
  }
  return {hz,frames};
}
export function speechAt(track:SpeechTrack,time:number){
  const {frames,hz}=track;
  const f=Math.max(0,time*hz),i=Math.floor(f)*3,t=f-Math.floor(f);
  const read=(k:number)=>((frames[i+k]||0)*(1-t)+(frames[i+k+3]||0)*t)/255;
  return {jawOpen:read(0),mouthPucker:read(1),mouthFunnel:read(1)*.8,
    mouthStretchLeft:read(2),mouthStretchRight:read(2)};
}
