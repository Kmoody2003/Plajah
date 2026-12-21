import {build} from 'esbuild';
import {chromium} from 'playwright';
import {existsSync} from 'node:fs';
const entry=`
import * as T from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {loadScanCar} from './games/apex/src/scancar';
const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
r.setSize(1200,1080);r.toneMapping=T.ACESFilmicToneMapping;
document.body.append(r.domElement);
const scene=new T.Scene();
scene.background=new T.Color(0x889499);
scene.environment=new T.PMREMGenerator(r).fromScene(new RoomEnvironment(),.04).texture;
const sun=new T.DirectionalLight(0xfff8ea,2.1);
sun.position.set(3,6,4);scene.add(sun);
const cam=new T.PerspectiveCamera(24,600/270,.05,60);
r.setScissorTest(true);
if(location.hash.includes('showroom'))window.perfTier='high';
const ids=location.search.slice(1).split(',');
for(const [i,id] of ids.entries()){
 const spec=await (await fetch('/spec/'+id)).json();
 const rig=await loadScanCar({...spec,id});
 let paint;
 rig.group.traverse(o=>{if(o.material?.name===id+'-paint')paint=o.material});
 if(!paint)throw Error('No paint for '+id);
 const original=[paint.metalness,paint.roughness,paint.clearcoat];
 rig.paint.set({finish:3});
 if(paint.metalness!==1)throw Error('Chrome failed '+id);
 rig.paint.set({finish:0});
 if([paint.metalness,paint.roughness,paint.clearcoat].some((v,k)=>v!==original[k]))throw Error('Gloss restoration failed '+id);
 rig.update(0,0,.016,false);
 scene.add(rig.group);
 for(const [j,sign] of [1,-1].entries()){
 if(location.hash.includes('sides'))cam.position.set(sign*7.8,1.12,sign*.45);else cam.position.set(5.7,2.3,sign*5);cam.lookAt(0,.62,0);
 r.setViewport(600*j,810-i*270,600,270);r.setScissor(600*j,810-i*270,600,270);if(location.hash.includes('detail')){
   cam.position.set(1.48,.84,sign*4.07);cam.lookAt(.35,.57,sign*2.1);
   rig.update(0,0,.1,true,1);
 }
 if(location.hash.includes('arch')&&id==='sidewinder'){
   cam.fov=7;cam.updateProjectionMatrix();cam.position.set(sign*9.6,.44,-1.32);cam.lookAt(0,.44,-1.32);
 }
 if(location.hash.includes('trunk')){
   if(!rig.panels.names.includes('trunk'))throw Error('Missing trunk');
   rig.panels.set('trunk',j);rig.update(0,0,.21,false);
   cam.position.set(1.27,j?2.32:1.83,-4.26);cam.lookAt(0,j?1.04:.83,-2.03);
 }
 if(location.hash.includes('hood')){
   if(!rig.panels.names.includes('hood'))throw Error('Missing hood');
   rig.panels.set('hood',j);rig.update(0,0,.21,false);
   cam.position.set(1.25,j?2.4:2.16,j?4.7:3.55);cam.lookAt(0,j?1.15:.81,1.58);
 }
 if(location.hash.includes('brow')){cam.position.set(j?1.12:.15,j?1.9:1.06,3.91);cam.lookAt(0,.729,1.95);}
 if(location.hash.includes('sweep')){
   if(ids.length!==1)throw Error('Light sweep takes one model');
   cam.position.set(j?1.64:1.26,1.04,sign*4.05);cam.lookAt(.32,.685,sign*2.07);
   for(let row=0;row<4;row++){
     const angle=(row-1.5)*.79;
     sun.position.set(6*Math.sin(angle),2.3,sign*6*Math.cos(angle));
     scene.environmentRotation.y=angle;
     r.setViewport(600*j,810-row*270,600,270);r.setScissor(600*j,810-row*270,600,270);
     r.render(scene,cam);
   }
 }else r.render(scene,cam);
 cam.fov=24;cam.updateProjectionMatrix();
 }
 scene.remove(rig.group);
}
window.done=true;`;
const code=await build({plugins:[{name:'explicit-spec',setup(b){b.onLoad({filter:/scancar[.]ts$/},async a=>({contents:(await (await import('node:fs/promises')).readFile(a.path,'utf8')).replace(/const _autoSpecModules = .*/, 'const _autoSpecModules = {};'),loader:'ts'}))}}],stdin:{contents:entry,resolveDir:process.cwd()},format:'esm',platform:'browser',bundle:true,write:false,define:{'import.meta.env.BASE_URL':'"/"'}});
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p));
const browser=await chromium.launch({headless:true,executablePath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
const page=await browser.newPage({viewport:{width:1200,height:1080}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))});
await page.route('**/*',route=>{
 const p=new URL(route.request().url()).pathname;
 if(p==='/app.js')return route.fulfill({body:code.outputFiles[0].text,contentType:'text/javascript'});
 if(p==='/')return route.fulfill({body:'<body style="margin:0"><script type="module" src="/app.js"></script>',contentType:'text/html'});
 const path=/^\/spec\/[a-z_0-9]+$/.test(p)?'games/apex/car/'+p.slice(6)+'/spec.json':'public'+p;
 if(existsSync(path))return route.fulfill({path});
 console.log('missing',p);return route.abort();
});
await page.goto('http://127.0.0.1/?'+(process.argv[3]||'vanguard,veloce,kuronuma,legacy_gtr')+'#'+(process.argv[4]||''));
for(let i=0;i<900&&!errors.length;i++){
 if(await page.evaluate(()=>window.done))break;
 await page.waitForTimeout(100);
}
if(errors.length||!await page.evaluate(()=>window.done))throw Error(errors.join(' ')||'Timeout');
await page.screenshot({path:process.argv[2],clip:{x:0,y:0,width:1200,height:process.argv[4]?.includes('sweep')?1080:270*(process.argv[3]?.split(',').length??4)}});
}finally{await browser.close()}
