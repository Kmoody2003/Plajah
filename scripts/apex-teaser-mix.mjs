import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
const ff=process.env.FFMPEG||'D:/plajah-tmp/pytools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe';
const rate=48000,base='public/games/apex/';
function pcm(file){
 const b=execFileSync(ff,['-v','error','-i',base+file,'-t','75','-ac','2','-ar','48000','-f','f32le','-'],{maxBuffer:42e6});
 return new Float32Array(b.buffer,b.byteOffset,b.length/4);
}
const [idle,mid,high,decel]=['idle','mid','high','decel'].map(k=>pcm('sfx/engines/sc_v8_blower/'+k+'.mp3'));
const music=pcm('music/drive2.mp3');
const tau=Math.PI*2;
const fade=(v,a,b)=>{const k=Math.max(0,Math.min(1,(v-a)/(b-a)));return k*k*(3-2*k)};
const gate=(t,a,b,c,d)=>fade(t,a,b)*(1-fade(t,c,d));
function loop(buf,n,ch){
 const size=buf.length/2-640;
 const j=Math.floor(n)%size,f=fade(j,0,640);
 return buf[(j+640)*2+ch]*f+(1-f)*buf[(j+size)*2+ch];
}
export function soundtrack(marks,filename){
 const {pass,drift,arrival,boot,ignition,title,burst,end}=marks;
 const out=new Float32Array(Math.ceil(end*rate)*2);
 let rev=0,r=43,wind=0,gust=0,rot=0,whine=0,motor=0;
 const noise=()=>((r=(r*16807)%2147483647)/1073741824-1);
 const accents=[pass,drift,arrival,boot-.94,boot,boot+.64,boot+2.38,boot+2.87,boot+3.32,ignition,title,burst,...[19,37,53,68,82,94,105,115,124,132,138,144].map(frame=>burst+frame/24)];
 let cue=0;
 for(let i=0;i<out.length/2;i++){
  const t=i/rate,p=t-pass;
  if(cue+1<accents.length&&t>=accents[cue+1])cue++;
  const age=t-accents[cue],foot=cue>=3&&cue<9;
  const bass=age<0?0:(foot?.35:.47)*Math.exp(-age*(foot?29:6))*Math.sin(tau*(47*age+2.5*(1-Math.exp(-age*35))));
  const white=noise();
  wind=wind*.96+white*.04;gust=gust*.72+white*.28;
  const rush=Math.exp(-Math.abs(p)*5);
  const skid=gate(t,drift-.1,drift+.4,drift+1.5,drift+2.1);
  const throttle=gate(t,1.1,pass+.12,arrival+.45,boot);
  const drive=fade(t,pass-2,pass)*(1-fade(t,arrival,arrival+1.65));
  rev+=.88+.27*((t+1)%2.68)/2.68+.26*rush-.13*fade(p,0,.12)+.18*skid;
  const pan=.74*Math.tanh(6*p)*Math.exp(-Math.abs(p)*1.85);
  const spin=fade(t,ignition,ignition+3.9);
  rot+=tau*(3+19*spin)/rate;
  whine+=tau*(90+670*spin)/rate;
  motor+=tau*(1100+95*Math.sin(9*t)+36*white)/rate;
  const heli=gate(t,ignition,ignition+2.5,title-.28,title+.38)*(.13*Math.sin(rot*3)+.067*Math.sin(rot*6)+.049*Math.sin(whine)+(.09+.44*Math.max(0,Math.sin(rot))**4)*gust);
  const air=(.038+.23*throttle+.55*rush)*wind+.012*gust;
  const friction=skid*(.05*Math.sin(motor)+.12*gust);
  const score=gate(t,pass-1.5,pass+.5,end-.42,end)*(.77-.48*gate(t,arrival,arrival+2,ignition,title)+.18*fade(t,title,burst));
  const musicAt=Math.floor((t+29.05-pass)*rate)*2;
  const dive=gate(t,arrival-.5,arrival+.6,boot-1,boot-.2);
  for(let c=0;c<2;c++){
   const engine=(throttle+.38*gate(t,burst,burst+.3,burst+5.1,burst+6))*(.63*loop(mid,rev,c)+.81*drive*loop(high,rev,c)+.63*dive*loop(decel,rev,c)+.22*loop(idle,rev,c));
   const hits=age>=0?(foot?.26:.15)*white*Math.exp(-age*77):0;
   const mix=(music[musicAt+c]||0)*score+engine*(1+(c?pan:-pan))+air+heli+bass+hits+friction;
   out[i*2+c]=Math.tanh(1.22*mix)*.94*fade(t,0,.36)*(1-fade(t,end-.24,end));
  }
 }
 fs.writeFileSync(filename,Buffer.from(out.buffer));
}

