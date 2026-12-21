// Run from the repo root. Isolated WebGL test with actual Apex geometry, materials and texture assets.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { existsSync,writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const entry = `
import * as T from 'three';
import { EzTreeField } from './games/apex/src/ezforest';
import { loadHeroes } from './games/apex/src/foliage/heroTrees';
window.drawTrees=async()=>{
  const heroes=await loadHeroes();
  const scene=new T.Scene(), renderer=new T.WebGLRenderer({antialias:true});
  renderer.setSize(1200,675);
  document.body.append(renderer.domElement);
  scene.background=new T.Color(0xacc6d5);
  const cam=new T.PerspectiveCamera(66,1200/675,.1,500);
  const sun=new T.DirectionalLight(0xfff5da,2.4);
  sun.position.set(-24,36,14);
  sun.target.position.set(0,7,0);
  sun.castShadow=true;
  renderer.shadowMap.enabled=true;
  sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-24,right:24,bottom:-24,top:24,near:1,far:100});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.035;
  scene.add(sun.target);
  const ground=new T.Mesh(new T.PlaneGeometry(450,450),new T.MeshStandardMaterial({color:0x69774d,roughness:.95}));
  ground.rotation.x=-Math.PI/2;
  ground.receiveShadow=true;
  scene.add(ground);
  scene.fog=new T.FogExp2(0xacc6d5,.005);
  scene.add(sun,new T.HemisphereLight(0xf3f8ff,0xb4c2a2,1.6));
  const loaded=new Promise(resolve=>{T.DefaultLoadingManager.onLoad=resolve});
  const field=new EzTreeField([[-9,0,1,.4,1],[9,0,0,.6,1]],()=>0,()=>1,true,undefined,undefined,heroes);
  scene.add(field.group);
  await Promise.race([loaded,new Promise(r=>setTimeout(r,5000))]);
  const stats=[];
  window.previews=[];
  const preview=document.createElement('canvas');
  preview.width=1200; preview.height=450;
  const ctx=preview.getContext('2d');
  for(const [d,x,y] of [[180,0,5],[0,180,5],[-180,0,60],[120,0,5],[45,0,5],[21,0,5]]){
    cam.position.set(x,y,d); cam.lookAt(0,11,0);
    field.update(.5,cam.position,new T.Vector3(0,0,-1),1000);
    renderer.render(scene,cam);
    if(stats.length<3) {
      // Magnify the distant pair for inspection without changing the selection focal length.
      cam.fov=14; cam.updateProjectionMatrix();
      const fog=scene.fog; scene.fog=null;
      renderer.render(scene,cam);
      ctx.drawImage(renderer.domElement,300,0,600,675,stats.length*400,0,400,450);
      scene.fog=fog; cam.fov=66; cam.updateProjectionMatrix();
    }
    stats.push({d,atlas:field.group.userData.atlasTrees,levels:[...field.group.userData.heroCounts],triangles:renderer.info.render.triangles,error:renderer.getContext().getError()});
  }
  window.atlasPreview=preview.toDataURL(); return stats;
};`;
const result=await build({stdin:{contents:entry,resolveDir:process.cwd()},format:'esm',platform:'browser',bundle:true,write:false});
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p));
const browser=await chromium.launch({headless:true,executablePath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({viewport:{width:1200,height:675}});
  const errors=[];
  let missing=false;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='http://127.0.0.1')return route.abort();
    const p=url.pathname;
    if(missing && p.endsWith('white_oak_impostor_nrm.png'))return route.fulfill({contentType:'image/png',body:'invalid'});
    if(p==='/')return route.fulfill({contentType:'text/html',body:'<body style="margin:0"><script type="module" src="/entry.js"></script>'});
    if(p==='/entry.js')return route.fulfill({contentType:'text/javascript',body:result.outputFiles[0].text});
    if(!/^\/(generated|games\/ravencrest\/assets\/trees)\/[a-z0-9_./-]+$/i.test(p))return route.abort();
    const file=path.resolve((p.startsWith('/generated/')?'games/apex/src/foliage':'public')+p);
    if(!existsSync(file)){errors.push('missing '+p);return route.abort()}
    return route.fulfill({path:file});
  });
  await page.goto('http://127.0.0.1/');
  const stats=await page.evaluate(()=>window.drawTrees());
  console.log(stats,errors);
  assert.deepEqual(errors,[]);
  assert.deepEqual(stats.map(s=>s.atlas),[2,2,2,0,0,0]);
  assert.deepEqual(stats.slice(3).map(s=>s.levels),[[0,0,2],[0,2,0],[2,0,0]]);
  assert.ok(stats.every(s=>!s.error&&s.triangles>0));
  if(process.argv[2])await page.screenshot({path:process.argv[2]});
  if(process.argv[3])writeFileSync(process.argv[3],Buffer.from((await page.evaluate(()=>window.atlasPreview)).split(',')[1],'base64'));
  missing=true;
  await page.reload();
  const fallback=await page.evaluate(()=>window.drawTrees());
  assert.deepEqual(fallback.slice(0,3).map(s=>[s.atlas,s.levels[2]]),[[1,1],[1,1],[1,1]]);
  assert.deepEqual(errors,[]);
  console.log('Missing oak normal retained oak mesh and fir atlas.');
} finally {await browser.close()}
