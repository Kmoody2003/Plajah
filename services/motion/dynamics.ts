// Periodic force fields, baked once per scene. Scrubbing never integrates from zero.
const frames = 240;
const cache = new Map<number, Float32Array>();
function bake(scene:number, count:number) {
  const table = new Float32Array(count*frames);
  const x = new Float32Array(count), v = x.slice(), force = x.slice();
  // Warm up for two cycles before sampling the damped response.
  for(let step=-frames*2;step<frames;step++){
    const phase = step*Math.PI*2/frames;
    for(let n=0;n<count;n++){
      const a = n*Math.PI*2/count;
      if(scene===19){
        // Spectators react to their immediate neighbours and a passing cue.
        const col=n%20;
        const neighbour = (col?x[n-1]:0)+(col<19?x[n+1]:0);
        const cue = Math.max(0,Math.sin(col*.31-phase*2+.23*Math.sin(n*75)))**6;
        force[n]=85*(cue-x[n])+36*(neighbour-2*x[n])-12*v[n];
      }else{
        const ring=scene===18;
        const prev=n?x[n-1]:ring?x[count-1]:0;
        const next=n<count-1?x[n+1]:ring?x[0]:x[n];
        const gust=7*Math.sin(2*a-2*phase)+4*Math.sin(5*a-3*phase);
        const load=ring?9*Math.cos(2*a)*Math.cos(4*phase):gust*n/count;
        force[n]=load+240*(prev+next-2*x[n])-32*x[n]-6*v[n];
      }
    }
    for(let n=0;n<count;n++){
      v[n]+=force[n]/30;
      x[n]+=v[n]/30;
      if(step>=0)table[step*count+n]=x[n];
    }
  }
  return table;
}
export function response(scene:number,count:number,n:number,t:number){
  let table=cache.get(scene);
  if(!table||table.length!==frames*count){
    table=bake(scene,count);
    cache.set(scene,table);
  }
  const frame=((t*30)%frames+frames)%frames, i=Math.floor(frame);
  return table[i*count+n]*(1-frame+i)+table[((i+1)%frames)*count+n]*(frame-i);
}
