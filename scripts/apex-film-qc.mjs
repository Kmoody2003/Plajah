import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
const root=process.env.APEX_SHOOT||'D:/plajah-tmp/temp/ApexLiftoff';
const {shots}=JSON.parse(fs.readFileSync(path.join(root,'timeline.json')));
const tiles=[];
for(const shot of shots){
 let prior,diff=0,min=255,max=0;
 for(let n=0;n<shot.count;n+=3){
  const file=path.join(root,'timeline',String(shot.frame+n).padStart(5,'0')+'.jpg');
  const pix=await sharp(file).resize(80,34).greyscale().raw().toBuffer();
  min=Math.min(min,...pix);max=Math.max(max,...pix);
  if(prior)diff+=pix.reduce((s,v,i)=>s+Math.abs(v-prior[i]),0)/pix.length;
  prior=pix;
 }
 const index=tiles.length,file=path.join(root,'timeline',String(shot.frame+Math.floor(shot.count/2)).padStart(5,'0')+'.jpg');
 tiles.push({input:await sharp(file).resize(228,96).toBuffer(),left:index%4*228,top:Math.floor(index/4)*96});
 console.log(shot.name,shot.frame,'range',min,max,'motion',diff.toFixed(1));
}
await sharp({create:{width:912,height:Math.ceil(tiles.length/4)*96,channels:3,background:'black'}}).composite(tiles).jpeg().toFile(path.join(root,'filmQC.jpg'));

