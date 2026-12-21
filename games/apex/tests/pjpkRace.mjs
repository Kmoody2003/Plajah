import express from 'express';
import {chromium} from 'playwright';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const root = process.argv[2];
const dir = process.env.PJPK_APEX_DIR || 'D:/plajah-tmp/pjpk/apex';
assert.ok(root && existsSync(join(root,'region.html')), 'Pass the built Apex directory');
assert.ok(existsSync(join(dir,'stream.json')), 'Missing PJPK build');
const app = express();
const streaming = process.env.PJPK !== '0';
const bake = process.argv.includes('--bake');
const output = process.env.PJPK_GRID_DIR || 'D:/plajah-tmp/temp/pjpk-terrain';
const endpoint = '/bake-'+randomUUID();
let baked;
const capture = new Promise(resolve=>{baked=resolve});
if (bake) app.post(endpoint,express.raw({type:'application/octet-stream',limit:'128mb'}),(req,res)=>{
  const key=req.get('x-grid-key'), bytes=req.body;
  if (!/^[a-f0-9]{64}$/.test(key) || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length%32) return res.sendStatus(400);
  mkdirSync(output,{recursive:true});
  const digest=createHash('sha256').update(bytes).digest('hex');
  const data=gzipSync(bytes,{level:3});
  writeFileSync(join(output,key+'.grid.gz'),Buffer.concat([Buffer.from(digest,'hex'),data]));
  console.log('Terrain snapshot',key,bytes.length/32,'vertices',data.length,'compressed bytes');
  res.sendStatus(200);baked();
});
app.use('/games/apex/stream/terrain',express.static(output));
app.use('/games/apex/play',express.static(root));
app.use('/games/apex/stream',express.static(dir));
app.use('/cars',express.static('games/apex/assets-src/cars'));
app.use('/props',express.static('games/apex/assets-src/props'));
app.use('/ironport-assets',express.static('D:/plajah game assets deign from promtps/racer/ironport-complete'));
app.use(express.static('public'));
const server = app.listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
const origin = 'http://127.0.0.1:'+server.address().port;
// BROWSER=chrome runs installed Chrome. On a hybrid laptop the two pick different GPUs (bundled Chromium: the integrated Intel Arc;
// Chrome: the discrete NVIDIA), which separates GPU-bound from main-thread-bound stalls. The adapter actually used is printed below.
const useChrome = process.env.BROWSER === 'chrome';
const browser = await chromium.launch({...(useChrome?{channel:'chrome'}:{executablePath:chromium.executablePath()}),headless:process.env.HEADED!=='1',args:['--enable-gpu','--ignore-gpu-blocklist','--enable-unsafe-webgpu','--autoplay-policy=no-user-gesture-required','--enable-unsafe-swiftshader']});
const watchdog = setTimeout(()=>{ console.error('Race watchdog'); void browser.close(); },380000);
try {
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  if (bake) await page.addInitScript(path=>{
    const original=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(input,...args){
      if(input?.heights instanceof Float32Array && input.exag!==undefined && input.mpp){
        const {width,height,ox,oz,mpp,exag,heights}=input;
        const hash=crypto.subtle.digest('SHA-256',heights);
        this.addEventListener('message',async ({data})=>{
          if (!data?.nor) return;
          const key=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([1,width,height,ox,oz,mpp,exag,...new Uint8Array(await hash)])));
          const hex=Array.from(new Uint8Array(key),b=>b.toString(16).padStart(2,'0')).join('');
          await fetch(path,{method:'POST',headers:{'X-Grid-Key':hex},body:new Blob([data.pos,data.uv,data.nor],{type:'application/octet-stream'})});
        },{once:true});
      }
      return original.call(this,input,...args);
    };
  },endpoint);
  await page.addInitScript(()=>{
    // main-thread long tasks, so a slow sample can be told apart: long tasks => CPU/main thread, few long tasks => GPU or driver
    const lt=window.__longTasks={count:0,ms:0,max:0};
    try{new PerformanceObserver(l=>{for(const e of l.getEntries()){lt.count++;lt.ms+=e.duration;lt.max=Math.max(lt.max,e.duration);}}).observe({type:'longtask',buffered:true});}catch{}
    const raf=window.requestAnimationFrame.bind(window);
    const sums=window.__work={};
    window.requestAnimationFrame=fn=>raf(t=>{
      const start=performance.now();
      try { fn(t); } finally {
        const ms=performance.now()-start;
        const key=fn.name||'anonymous';
        const row=sums[key]??={ms:0,max:0,count:0};
        row.ms+=ms;row.count++;row.max=Math.max(ms,row.max);
      }
    });
  });
  let errors = 0, ranges = 0;
  page.on('pageerror',e=>{if(errors++<8)console.error(e.stack?.slice(0,520))});
  page.on('response',r=>{if(r.url().endsWith('.pjpk') && r.status()===206)ranges++});
  page.on('console',m=>{if(m.text().includes('[apex-stream]') || (m.type()==='error' && !m.text().includes('Failed to load resource') && errors++<10))console.log(m.text().slice(0,200))});
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
  const start = Date.now();
  await page.goto(origin+'/games/apex/play/region.html?stream='+Number(streaming)+'&baked='+(bake || process.env.BAKED==='0'?'0':'1')+'&intro='+(process.env.APEX_INTRO||'on')+'&telemetry=off&tier=mid&renderer='+(process.env.RENDERER||'webgpu'),{waitUntil:'commit',timeout:30000});
  console.log('HTML',Date.now()-start);
  await page.evaluate(()=>{const gl=document.createElement('canvas').getContext('webgl2');const ext=gl?.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'no webgl'}).then(console.log);
  await page.evaluate(async()=>{const a=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});return a?'webgpu adapter '+JSON.stringify({vendor:a.info?.vendor,arch:a.info?.architecture,fallback:a.info?.isFallbackAdapter??false}):'webgpu: no adapter'}).then(console.log).catch(e=>console.log('webgpu probe failed',e.message));
  let stage='';
  const timer = setInterval(()=>{void page.evaluate(()=>document.querySelector('#bootStage')?.textContent).then(s=>{if(s!==stage){console.log(Date.now()-start,s);stage=s}}).catch(()=>{})},5000);
  timer.unref();
  if (bake && !process.argv.includes('--race')) {
    await Promise.race([capture,page.waitForTimeout(90000).then(()=>{throw Error('Missing terrain capture')})]);
    clearInterval(timer);
  } else {
  await page.waitForFunction(()=>!!window.regionViewer,null,{timeout:175000,polling:500});
  clearInterval(timer);
  if (bake) await Promise.race([capture,page.waitForTimeout(90000).then(()=>{throw Error('Missing terrain capture')})]);
  console.log('viewer',Date.now()-start,ranges);
  assert.equal(ranges>0,streaming,'Unexpected PJPK routing');
  await page.waitForTimeout(5000);
  await page.evaluate(()=>window.regionViewer.startDrive('ironport_grand_circuit'));
  await page.waitForTimeout(1200);
  await page.evaluate(()=>window.postMessage({type:'plajah.tutorial.skip'},'*'));
  await page.getByRole('button',{name:'Skip'}).first().click({timeout:2000}).catch(()=>{});
  const progress=setInterval(()=>void page.evaluate(()=>{const d=window.regionViewer.drive();return [d?.lock,d?.readyHold,d?.gridCompiled,document.querySelector("#raceCount")?.textContent]}).then(console.log).catch(()=>{}),10000);
  progress.unref();
  await page.waitForFunction(()=>{window.plajahPlaythrough?.skip?.(); const d=window.regionViewer.drive();return d && d.lock<=0 && d.readyHold<=0},null,{timeout:170000,polling:250});
  clearInterval(progress);
  console.log('GO',Date.now()-start);
  await page.keyboard.down('w');
  const result=await page.evaluate(async()=>{
    const report=()=>Object.entries(window.__work).sort((a,b)=>b[1].ms-a[1].ms).slice(0,5);
    const before=report();
    for(const key of Object.keys(window.__work)) delete window.__work[key];
    const lt=window.__longTasks;lt.count=0;lt.ms=0;lt.max=0;
    const atGO=window.regionViewer.frameStats();
    const frames=[], begin=performance.now();let last=begin;
    while(last-begin<20000){
      const t=await new Promise(resolve=>requestAnimationFrame(resolve));
      if(t>last){frames.push(t-last);last=t}
    }
    const stats=window.regionViewer.frameStats();
    const top=[];
    window.regionViewer.scene.traverseVisible(o=>{
      if(!o.isMesh||!o.geometry)return;
      const n=(o.geometry.index?.count??o.geometry.attributes.position?.count??0)*(o.isInstancedMesh?o.count:1)/3;
      if(n>50000)top.push([Math.round(n),o.name||o.parent?.name||o.parent?.parent?.name||o.material?.name]);
    });
    console.log('sample complete');
    return {longTasks:{...window.__longTasks},before,work:report(),top:top.sort((a,b)=>b[0]-a[0]).slice(0,8),sampleFrames:frames.length,initialCalls:atGO.calls,initialTriangles:atGO.triangles,fps:frames.length*1000/(last-begin),p95Ms:frames.sort((a,b)=>a-b)[Math.floor(frames.length*.95)],backend:stats.backend,tier:stats.tier,scale:stats.scale,calls:stats.calls,triangles:stats.triangles,stream:stats.stream,uploads:stats.streamUploads ?? stats.uploads,mips:stats.mips};
  });
  console.log(JSON.stringify(result));
  if(result.fps<59.5 || result.p95Ms>18)process.exitCode=2;
  }
} finally { clearTimeout(watchdog);await browser.close();server.closeAllConnections();server.close(); }
