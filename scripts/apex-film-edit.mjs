// Apex native cinema conform. All shot boundaries are 24 fps frame numbers.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import sharp from 'sharp';
import {soundtrack} from './apex-teaser-mix.mjs';
const ff=process.env.FFMPEG||'D:/plajah-tmp/pytools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe';
const root=process.env.APEX_SHOOT||'D:/plajah-tmp/temp/ApexLiftoff', sequence=[],marks={},shots=[];
function cut(name,start,count,rate=1){
 const dir=[root+'/game/',root+'/inserts/',root+'/world/','.apex-film/game/','.apex-film/takes/'].map(d=>d+name).find(d=>fs.existsSync(d));
 if(!dir)throw Error(name+' missing');
 const frames=fs.readdirSync(dir).filter(f=>f.endsWith('.jpg')).sort();
 const n=sequence.length;
 for(let k=0;k<count;k++){
   const frame=frames[start+Math.floor(k*rate)];
   if(!frame)throw Error(name+' missing frame '+(start+Math.floor(k*rate)));
   const file=dir+'/'+frame;
   if(fs.statSync(file).size<10000)throw Error('Check render: '+file);
   sequence.push(file);
 }
 shots.push({name,frame:n,count,start,rate});
}
const mark=(key)=>marks[key]=sequence.length/24;
const world=i=>'world_0'+i;
cut('dew',31,108);mark('pass');cut('dew',139,12);
cut('race_act1',1,58);
cut('wheel',0,34);
cut('race_act1',69,56);
cut('race_act1',137,49);
mark('drift');cut('drift',3,62);
cut('race_act1',195,28);
mark('arrival');
cut('runway',1,47);
cut('pilot',2,26);
cut('apron',0,26);
cut('details',0,34);
mark('boot');cut('boot',0,11);
cut('driver',0,42);
cut('walk',0,68);
mark('ignition');cut('rotor',0,25);
cut('cabin',3,31);
cut('takeoff',0,64);
mark('title');cut('card',0,91);
mark('burst');
// Twelve beats, six seconds exactly. Accelerate into the last skyline reveal.
const flash=[['race_act1',3],['runway',22],['race_act1',112],['wheel',31],[world(1),16],['race_act1',81],['takeoff',29],['drift',59],[world(0),1],['race_act1',161],['details',0],['race_act1',211]];
const holds=[19,18,16,15,14,12,11,10,9,8,6,6];
for(let i=0;i<flash.length;i++)cut(...flash[i],holds[i]);
if(sequence.length/24-marks.burst!==6)throw Error('montage length');
cut('endlogo',0,32);
mark('end');
console.log(marks);
fs.writeFileSync(root+'/timeline.json',JSON.stringify({marks,shots},null,2));
const frames=root+'/timeline';fs.mkdirSync(frames,{recursive:true});
for(const [i,src] of sequence.entries())fs.copyFileSync(src,frames+'/'+String(i).padStart(5,'0')+'.jpg');
for(const {frame,count} of shots){
 const {channels}=await sharp(sequence[frame+Math.floor(count/2)]).stats();
 if(channels.every(c=>c.stdev<3))throw Error('Flat take '+sequence[frame]);
}
const audio=root+'/mix.f32';
soundtrack(marks,audio);
execFileSync(ff,['-y','-v','error','-framerate','24','-i',frames+'/%05d.jpg','-f','f32le','-ar','48000','-ac','2','-i',audio,
'-vf','scale=1280:536:flags=lanczos:out_color_matrix=bt709,setsar=1,eq=contrast=1.055:saturation=1.085:brightness=-0.008,vignette=PI/6,fade=in:0:12,fade=out:'+ (sequence.length-9)+':9,format=yuv420p',
'-frames:v',String(sequence.length),'-af','loudnorm=I=-15:TP=-1.4:LRA=9','-ar','48000','-c:a','aac','-b:a','224k','-c:v','libx264','-threads','5','-preset','fast','-crf','16','-colorspace','bt709','-movflags','+faststart',root+'/Apex-Liftoff.mp4'],{stdio:'inherit'});

