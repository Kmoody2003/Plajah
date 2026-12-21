import {build} from 'esbuild';
import {chromium} from 'playwright';
import {existsSync,readFileSync} from 'node:fs';
const entry=`
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
r.setSize(1200,600);r.toneMapping=T.ACESFilmicToneMapping;document.body.append(r.domElement);
const scene=new T.Scene(),cam=new T.OrthographicCamera(-1.17,1.17,.585,-.585,.01,30);
scene.background=new T.Color(0xc8ced1);
scene.environment=new T.PMREMGenerator(r).fromScene(new RoomEnvironment(),.04).texture;
const shell=(await new GLTFLoader().loadAsync('/shell.glb')).scene;
const mat=new T.MeshStandardMaterial({color:0x315346,metalness:.36,roughness:.45});
shell.traverse(m=>{if(m.isMesh){m.material=mat;m.geometry.computeVertexNormals()}});
const b=new T.Box3().setFromObject(shell),size=b.getSize(new T.Vector3());
shell.position.sub(b.getCenter(new T.Vector3()));
const pivot=new T.Group();pivot.add(shell);pivot.scale.setScalar(2/Math.max(size.x,size.z));scene.add(pivot);
pivot.rotation.y=(size.x>size.z?Math.PI/2:0)+(location.search.includes('flip')?Math.PI:0);
r.setScissorTest(true);
for(const [i,p] of [[3,1.4,4],[-3,1.4,-4],[-5,0,0],[0,5,.001]].entries()){
 cam.position.set(...p);cam.lookAt(0,0,0);if(i===3)cam.rotateZ(Math.PI/2);const x=i%2*600,y=i<2?300:0;
 r.setViewport(x,y,600,300);r.setScissor(x,y,600,300);r.render(scene,cam);
}
window.done=true;`;
const code=await build({stdin:{contents:entry,resolveDir:process.cwd()},format:'esm',platform:'browser',bundle:true,write:false});
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p));
const browser=await chromium.launch({headless:true,executablePath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:1200,height:600}});
 page.on('pageerror',e=>console.error(e.message));
 const mesh=readFileSync(process.argv[2]);
 await page.route('**/*',route=>{
   const path=new URL(route.request().url()).pathname;
   return route.fulfill(path==='/shell.glb'?{body:mesh,contentType:'model/gltf-binary'}:path==='/app.js'?{body:code.outputFiles[0].text,contentType:'text/javascript'}:{body:'<body style="margin:0"><script type="module" src="/app.js"></script>',contentType:'text/html'});
 });
 await page.goto('http://127.0.0.1/?'+(process.argv[4]||''));
 await page.waitForFunction(()=>window.done);
 await page.screenshot({path:process.argv[3]});
}finally{await browser.close()}
