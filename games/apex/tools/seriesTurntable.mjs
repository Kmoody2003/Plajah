import {build} from 'esbuild';
import {chromium} from 'playwright';
import {existsSync,writeFileSync} from 'node:fs';
const id=process.argv[2]||'vesper_51';
if(!/^[a-z0-9_]+$/.test(id))throw Error('Expected a series car ID');
const entry=`
import * as T from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {loadScanCarById} from './games/apex/src/scancar';
import {raceDesign} from './games/apex/src/raceSeries';
import {Muxer,ArrayBufferTarget} from 'mp4-muxer';
const id=location.search.slice(1);
if(!raceDesign(id))throw Error('Unknown race car');
const rig=await loadScanCarById(id);
const width=960,height=540,fps=24,count=192;
const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
r.setSize(width,height);r.toneMapping=T.ACESFilmicToneMapping;
document.body.append(r.domElement);
const scene=new T.Scene();
scene.environment=new T.PMREMGenerator(r).fromScene(new RoomEnvironment(),.04).texture;
scene.background=new T.Color(0xabb7c2);
const floor=new T.Mesh(new T.PlaneGeometry(150,150),new T.MeshStandardMaterial({color:0x74818e,roughness:.73}));
floor.rotation.x=-Math.PI/2;floor.position.y=-.008;scene.add(floor);
scene.fog=new T.FogExp2(0xabb7c2,.051);
const light=new T.DirectionalLight(0xfff5e3,2.5);
light.position.set(4,8,2);scene.add(light);
r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;
light.castShadow=true;light.shadow.mapSize.set(1024,1024);light.shadow.normalBias=.012;
floor.receiveShadow=true;scene.add(rig.group);rig.update(0,0,.016,false);
const cam=new T.PerspectiveCamera(28,width/height,.05,160);
const mux=new Muxer({target:new ArrayBufferTarget(),video:{codec:'avc',width,height},fastStart:'in-memory'});
let failure;
const enc=new VideoEncoder({output:(c,m)=>mux.addVideoChunk(c,m),error:e=>failure=e});
enc.configure({codec:'avc1.42001f',width,height,bitrate:5500000,framerate:fps,hardwareAcceleration:'prefer-software'});
for(let i=0;i<count;i++){
 const a=.78+2*Math.PI*i/count;
 cam.position.set(6.95*Math.sin(a),1.67+.59*Math.cos(2*a),6.95*Math.cos(a));
 cam.lookAt(0,.54,0);r.render(scene,cam);
 if(i===0)window.still=r.domElement.toDataURL();
 const frame=new VideoFrame(r.domElement,{timestamp:Math.round(1e6*i/fps),duration:Math.round(1e6/fps)});
 enc.encode(frame,{keyFrame:i%48===0});frame.close();
 if(enc.encodeQueueSize>6)await enc.flush();
 if(failure)throw failure;
}
await enc.flush();enc.close();mux.finalize();
window.movie=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(new Blob([mux.target.buffer],{type:'video/mp4'}))});
`;
const code=await build({plugins:[{name:'explicit-spec',setup(b){b.onLoad({filter:/scancar[.]ts$/},async a=>({contents:(await (await import('node:fs/promises')).readFile(a.path,'utf8')).replace(/const _autoSpecModules = .*/, 'const _autoSpecModules = {};'),loader:'ts'}))}}],stdin:{contents:entry,resolveDir:process.cwd()},format:'esm',platform:'browser',bundle:true,write:false,define:{'import.meta.env.BASE_URL':'"/"'}});
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p));
const browser=await chromium.launch({headless:true,executablePath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage();
 page.on('pageerror',e=>console.error(e.message));
 await page.route('**/*',route=>route.request().url().endsWith('app.js')?route.fulfill({body:code.outputFiles[0].text,contentType:'text/javascript'}):route.fulfill({body:'<body><script type="module" src="/app.js"></script>',contentType:'text/html'}));
 await page.goto('http://127.0.0.1/?'+id);
 for(const [key,ext] of [['still','png'],['movie','mp4']]){
   await page.waitForFunction(k=>window[k],key,{timeout:180000});
   const data=await page.evaluate(k=>window[k],key);
   writeFileSync(id+'.'+ext,Buffer.from(data.split(',')[1],'base64'));
 }
}finally{await browser.close()}
