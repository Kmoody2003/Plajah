import sharp from 'sharp';
import {mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
// Pass the Industrial Circuit directory. Coordinates measured on 820px previews.
const root=process.argv[2], out='public/playkit/materials/industrial';
mkdirSync(out,{recursive:true});
for(const [name,id,base,norm,rough] of [
  ['board-concrete','1a4b0ca1',[38,56,396,418],[424,56,589,220],[617,56,782,220]],
  ['red-brick','e7c896b8',[45,65,396,415],[429,65,589,225],[615,65,775,225]],
  ['corrugated-steel','ce398c2b',[34,52,396,415],[424,52,594,218],[617,52,786,218]]
]){
  const file=join(root,readdirSync(root).find(f=>f.endsWith(id+'.jpg')));
  const {width}=await sharp(file).metadata();
  for(const [channel,rect,size] of [['base',base,1024],['normal',norm,512],['roughness',rough,512]]){
    const [left,top,x,y]=rect.map(v=>Math.round(v*width/820));
    const crop=sharp(file).extract({left,top,width:x-left,height:y-top}).resize(size,size,{fit:'fill'});
    // Compress presentation-sheet contrast into a plausible weathered finish.
    if(channel==='roughness')crop.greyscale().linear(.49,name==='corrugated-steel'?81:129);
    await crop.webp({quality:channel==='normal'?96:91,smartSubsample:true}).toFile(join(out,name+'-'+channel+'.webp'));
  }
}
