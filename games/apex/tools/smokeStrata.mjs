import {build} from 'esbuild';
import {chromium} from 'playwright';
import {existsSync,readFileSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const entry=`
import * as T from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {buildIronportStreetscape} from './games/apex/src/ironportStreetscape';
import {towerPack,TowerStream} from './games/apex/src/ironportStrataStream';
import data from './games/apex/src/ironportStrata.json';
import {createPhotorealWebGLArchMaterials} from './playkit/parts/photorealArchMaterials';
window.renderTowers=async()=>{
  const pack=towerPack(),scene=new T.Scene(),camera=new T.PerspectiveCamera(38, .72, .5,1000);
  const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(1296,600);
  renderer.toneMapping=T.ACESFilmicToneMapping;
  document.body.append(renderer.domElement);
  scene.background=new T.Color(0xbed4df);
  const sun=new T.DirectionalLight(0xffedd3,2.7);
  sun.position.set(150,180,-50);
  scene.add(sun,new T.HemisphereLight(0xd5e6ff,0xb99c78,1.55));
  const set=createPhotorealWebGLArchMaterials({maxTexSize:1024});
  const streams=data.records.map(r=>{
    const g=new T.Group();scene.add(g);
    const s=new TowerStream(r,0,g,pack,key=>set.getMaterial(key,r.materials.find(m=>m.id===key)));
    s.update(1,new T.Vector3(r.x,5,r.z),1000);
    return {s,g,r};
  });
  for(let n=0;n<400 && streams.some(o=>o.s.status().loading);n++)await new Promise(r=>setTimeout(r,25));
  if(!streams.every(o=>o.s.status().active))throw Error('incomplete tower page');
  const street=location.search.includes('street');
  const lamp=new T.PointLight(0xffe3be,18,9);
  if(street){
    scene.add(lamp);
    scene.environmentIntensity=.58;
    scene.environment=new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment(),.04).texture;
    const plaza=buildIronportStreetscape([{entry:{style:'deco',era:'1920',x:0,z:0,rotY:.23,w:22,d:18},groundY:0}],{material:id=>set.getMaterial(id)});
    scene.add(plaza.group);
    const wall=new T.Mesh(new T.BoxGeometry(22,20,18),set.getMaterial('b_brick_red'));
    wall.rotation.y=.23;wall.position.y=10;scene.add(wall);
    const surfaces=['plaza','curb','entry','frame'].map(id=>set.getMaterial('street_'+id));
    if(new Set(surfaces.map(m=>m.map)).size!==4)throw Error('Missing surface variation');
  }
  const loaded=()=>{let ready=true;scene.traverse(o=>{for(const k of ['map','roughnessMap','normalMap'])if(o.material?.[k]&&!(o.material[k].image?.width>32))ready=false});return ready};
  for(let i=0;i<200&&!loaded();i++)await new Promise(r=>setTimeout(r,50));
  renderer.setScissorTest(true);
  for(const [i,{g,r}] of streams.slice(location.search.includes("second")?3:0).slice(0,3).entries()){
    streams.forEach(o=>o.g.visible=!street&&o.g===g);
    renderer.setViewport(432*i,0,432,600);
    renderer.setScissor(432*i,0,432,600);
    const h=r.manifest.bounds.max[1];
    camera.position.set(r.x+h*.84,h*.31,r.z+h*1.52);
    camera.lookAt(r.x,h*.5,r.z);
    if(street){
      sun.intensity=.55;
      lamp.position.set([-.8,2.65,5.8][i],1.85,10.75);
      camera.position.set(8,1.58,17);camera.lookAt(3,1.55,11);
    }
    renderer.render(scene,camera);
  }
  const maps=new Set();
  scene.traverse(o=>{for(const k of ['map','roughnessMap','normalMap'])if(o.material?.[k])maps.add(o.material[k])});
  return {maps:maps.size,ready:[...maps].filter(t=>t.image?.width>32).length,bytes:pack.bytesReceived,encoding:pack.encoding,cacheHits:pack.cacheHits,gl:renderer.getContext().getError()};
};`;
const output=await build({stdin:{contents:entry,resolveDir:process.cwd()},format:'esm',platform:'browser',bundle:true,write:false});
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p));
const browser=await chromium.launch({headless:true,executablePath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:1296,height:600}});
 const errors=[],ranges=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());if(m.text().includes('Strata'))console.log(m.text())});
 await page.route('**/*',route=>{
   const url=new URL(route.request().url()), p=url.pathname;
   if(url.origin!=='http://127.0.0.1')return route.abort();
   if(p==='/')return route.fulfill({contentType:'text/html',body:'<body style="margin:0"><script type="module" src="/entry.js"></script>'});
   if(p==='/entry.js')return route.fulfill({contentType:'text/javascript',body:output.outputFiles[0].text});
   // the raw bake or the PJS2 wire pack (towerPack() picks the wire pack when packStrataWire.ts has written it)
   if(p==='/ironportStrata.bin'||p==='/ironportStrata.wire.bin'){
     const buf=readFileSync('games/apex/src/'+p.slice(1));
     const range=route.request().headers().range;
     const [start,end]=range.slice(6).split('-').map(Number);
     ranges.push(p.slice(1)+' '+range);
     return route.fulfill({status:206,headers:{'Content-Range':'bytes '+start+'-'+end+'/'+buf.length},body:buf.subarray(start,end+1)});
   }
   if(/^\/games\/apex\/tex\/bld\/[a-z0-9_.-]+$/i.test(p)&&existsSync('public'+p))return route.fulfill({path:path.resolve('public'+p)});
   errors.push(p);return route.abort();
 });
 await page.goto('http://127.0.0.1/'+(process.argv[3]==='street'?'?street':process.argv[3]==='second'?'?second':''));
 const stats=await page.evaluate(()=>window.renderTowers());
 console.log(stats,ranges,errors.slice(0,4));
 assert.ok(stats.maps>0);assert.equal(stats.ready,stats.maps);assert.equal(stats.gl,0);assert.equal(ranges.length,6);assert.equal(errors.length,0);
 if(process.argv[2])await page.screenshot({path:process.argv[2]});
 if(process.argv.includes('--revisit')){
   // a returning player: the same page again must stream every tower from Cache Storage, with no network ranges
   const before=ranges.length;
   await page.reload();
   const again=await page.evaluate(()=>window.renderTowers());
   console.log('revisit',again,'new ranges',ranges.length-before);
   assert.equal(ranges.length,before);assert.equal(again.bytes,0);assert.equal(again.gl,0);
 }
}finally{await browser.close()}
