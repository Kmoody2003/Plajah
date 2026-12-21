import {build} from 'esbuild';
import {chromium} from 'playwright';
import {existsSync} from 'node:fs';
const entry=`
import * as T from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {buildSeriesCar} from './games/apex/src/seriesCar';
import {metroCar} from './games/apex/src/metroCar';
import {layoutRail} from './games/apex/src/sim/rail';
import {planRailStructures,buildRailStructures} from './games/apex/src/structures/railStructures';
import {series} from './games/apex/src/raceSeries';
const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
const selected=series.filter(d=>location.search.includes(d.id));
const rows=selected.length?selected:series;
const height=location.search.includes('metro')?1080:270*rows.length;
r.setSize(1200,height);r.toneMapping=T.ACESFilmicToneMapping;
document.body.append(r.domElement);
const scene=new T.Scene();
scene.background=new T.Color(0x889499);
scene.environment=new T.PMREMGenerator(r).fromScene(new RoomEnvironment(),.04).texture;
const sun=new T.DirectionalLight(0xfff8ea,2.1);
sun.position.set(3,6,4);scene.add(sun);
const cam=new T.PerspectiveCamera(24,600/270,.05,60);
r.setScissorTest(true);
if(location.search.includes('metro')){
 const net=layoutRail([{id:'metro',city:true,kind:'double',service:'passenger',pts:[[0,-200],[0,200]],sections:[{mode:'viaduct',a:[0,-170],b:[0,170]}]}],[],()=>0);
 const concrete=new T.MeshStandardMaterial({color:0x8d887e});
 scene.add(buildRailStructures(planRailStructures(net),{concrete,steel:concrete}));
 const y=net.lines[0].profile.y[20];
 const deck=new T.Mesh(new T.BoxGeometry(9,1.82,300),concrete);
 deck.position.y=y-1.04;scene.add(deck);
 for(const x of [1.54,3.06,-1.54,-3.06]){
   const rail=new T.Mesh(new T.BoxGeometry(.10,.13,300),new T.MeshStandardMaterial({color:0x41484b}));
   rail.position.set(x,y-.065,0);scene.add(rail);
 }
 for(let i=0;i<3;i++){
   const car=metroCar(23.4,['front','middle','rear'][i]);
   car.position.set(2.3,y,-24*i);scene.add(car);
 }
 r.setScissorTest(false);
 cam.aspect=1200/1080;cam.fov=45;cam.far=400;cam.updateProjectionMatrix();
 cam.position.set(22,6,25);cam.lookAt(0,y-1,0);r.render(scene,cam);
}else for(const [i,d] of rows.entries()){
 const rig=buildSeriesCar(d.id,new T.Group(),location.search.includes('lean'));
 scene.add(rig.group);
 for(const [j,sign] of [1,-1].entries()){
 cam.position.set(5.2,2.35,sign*4.5);cam.lookAt(0,.51,0);
 r.setViewport(600*j,height-(i+1)*270,600,270);r.setScissor(600*j,height-(i+1)*270,600,270);r.render(scene,cam);
 }
 scene.remove(rig.group);
}
window.done=true;`;
const code=await build({stdin:{contents:entry,resolveDir:process.cwd()},format:'esm',platform:'browser',bundle:true,write:false,define:{'import.meta.env.BASE_URL':'"/"'}});
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p));
const browser=await chromium.launch({headless:true,executablePath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
const page=await browser.newPage({viewport:{width:1200,height:1080}});
page.on('pageerror',e=>console.error(e.message));
page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,200))});
await page.route('**/*',route=>route.request().url().endsWith('app.js')?route.fulfill({body:code.outputFiles[0].text,contentType:'text/javascript'}):route.fulfill({body:'<body style="margin:0"><script type="module" src="/app.js"></script>',contentType:'text/html'}));
await page.goto('http://127.0.0.1/?'+(process.argv[3]||''));
await page.waitForFunction(()=>window.done,null,{timeout:20000});
await page.locator('canvas').screenshot({path:process.argv[2]});
}finally{await browser.close()}
