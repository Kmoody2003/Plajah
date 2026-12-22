import {chromium} from 'playwright';
import express from 'express';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
const code=buildSync({stdin:{contents:`
  import * as THREE from 'three';
  import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
  import {streamKtx} from './playkit/stream/ktxLevels';
  export async function check(){
    const renderer=new THREE.WebGLRenderer();
    const loader=new KTX2Loader().setTranscoderPath('/games/apex/basis/').detectSupport(renderer);
    const parse=data=>new Promise((res,rej)=>loader.parse(data,res,rej));
    const result=[];
    try {
      for(const url of ['/games/apex/car/apex_sw08_hy/base_2048.ktx2','/games/apex/tex/cliff/asphalt_diff.ktx2']){
        let preview;
        const data=await streamKtx(url, async bytes=>{
          preview=await parse(bytes);
          renderer.initTexture(preview);
        });
        const full=await parse(data);
        const offset=full.mipmaps.length-preview.mipmaps.length;
        const equal=preview.mipmaps.every((m,i)=>m.data.length===full.mipmaps[i+offset].data.length && m.data.every((v,j)=>v===full.mipmaps[i+offset].data[j]));
        result.push({url,preview:preview.image.width,full:full.image.width,equal});
        preview.dispose();
        preview.image=full.image;
        preview.mipmaps=full.mipmaps;
        preview.needsUpdate=true;
        renderer.initTexture(preview);
        if(renderer.getContext().getError())throw Error('GPU upload error');
        preview.dispose();
      }
      return result;
    } finally {loader.dispose();renderer.dispose()}
  }
`,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'Probe'}).outputFiles[0].text;
const app=express();
app.get('/',(_,res)=>res.send('<html></html>'));
app.use(express.static('public'));
const server=app.listen(0,'127.0.0.1');
await new Promise(r=>server.once('listening',r));
const browser=await chromium.launch({executablePath:chromium.executablePath(),args:['--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.addScriptTag({content:code});
  const rows=await page.evaluate(()=>Probe.check());
  for(const row of rows){console.log(row);assert.ok(row.equal && row.preview<=256 && row.full>row.preview)}
} finally {await browser.close();server.closeAllConnections();server.close()}
