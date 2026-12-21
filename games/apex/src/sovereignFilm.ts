import {meadowbrook} from './airfieldFilm';
import {cliffRun} from './cliffRun';
import * as T from 'three';
import { buildCurvedBladeClusterGeo } from '../../../services/realtimeSim/strandFurEngine';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { sequence } from '../../../services/realtimeSim/cinematicSequence';
import { loadSovereignScan } from './scancar';


const ease = (t:number,a=0,b=1)=>T.MathUtils.smoothstep(t,a,b);

function dawn(scene:T.Scene) {
  let seed=71;
  const rnd=()=> (seed=seed*16807%2147483647)/2147483647;
  scene.background=new T.Color(0xffddb0);
  scene.fog=new T.FogExp2(0xffdeb7,.012);
  scene.add(new T.HemisphereLight(0xfff4e0,0x635949,1.25));
  const sun=new T.DirectionalLight(0xffdb91,4);
  sun.position.set(-9,4,-4);
  scene.add(sun);
  function strip(width:number,x:number,y:number,color:number) {
    const mesh=new T.Mesh(new T.PlaneGeometry(width,1200),new T.MeshStandardMaterial({color}));
    mesh.rotation.x=-Math.PI/2;
    mesh.position.set(x,y,0);
    scene.add(mesh);
    return mesh;
  }
  strip(500,0,-.018,0x62742d);
  const road=strip(7,0,0,0x393737);
  const pixels=new Uint8Array(256*256*4);
  for(let i=0;i<pixels.length;i+=4){
    const n=110+rnd()*145;
    pixels.set([n,n,n,255],i);
  }
  const map=new T.DataTexture(pixels,256,256);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(3,500);
  map.generateMipmaps=true;
  map.magFilter=T.LinearFilter;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.anisotropy=8;
  map.needsUpdate=true;
  road.material.map=map;
  road.material.bumpMap=map;
  road.material.bumpScale=.008;
  for(const s of [-1,1]){
    strip(.105,s*3.24,.004,0xe7e4ca);
    strip(.075,s*.10,.004,0xe8a343);
  }
  // Crossed tree silhouettes with individually backlit leaf clusters.
  const atlas=document.createElement('canvas');
  atlas.width=atlas.height=512;
  const brush=atlas.getContext('2d')!;
  function branch(x:number,y:number,a:number,len:number,depth:number){
    const u=x+Math.sin(a)*len,v=y-Math.cos(a)*len;
    brush.strokeStyle='#392d25';
    brush.lineWidth=depth*depth*.32;
    brush.beginPath(); brush.moveTo(x,y); brush.lineTo(u,v); brush.stroke();
    if(depth>1){
      for(const turn of [-.57,.05,.61])branch(u,v,a+turn+rnd()*.5-.25,len*.69,depth-1);
    }else{
      for(let k=0;k<34;k++){
        const dx=(rnd()+rnd()-1)*32,dy=(rnd()+rnd()-1)*27;
        brush.fillStyle='hsl('+(60+rnd()*37)+' 41% '+(16+rnd()*25-dy*.44)+'%)';
        brush.beginPath();brush.ellipse(u+dx,v+dy,2+rnd()*4,2,rnd()*3,0,Math.PI*2);brush.fill();
      }
    }
  }
  branch(256,512,0,158,7);
  const foliage=new T.CanvasTexture(atlas);
  foliage.colorSpace=T.SRGBColorSpace;
  const trees=new T.InstancedMesh(new T.PlaneGeometry(1,1),
    new T.MeshBasicMaterial({map:foliage,alphaTest:.38,side:T.DoubleSide}),1800);
  const obj=new T.Object3D();
  for(let i=0;i<900;i++){
    const x=(i%2?1:-1)*(12+rnd()*48),z=rnd()*650-300,h=5+rnd()*13;
    obj.position.set(x,h*.5,z);
    obj.scale.set(h*(.69+rnd()*.5),h,1);
    for(let j=0;j<2;j++){
      obj.rotation.y=j*Math.PI/2;
      obj.updateMatrix();
      trees.setMatrixAt(i*2+j,obj.matrix);
    }
  }
  scene.add(trees);
  const verge=new T.InstancedMesh(buildCurvedBladeClusterGeo(7,2,true),
    new T.MeshStandardMaterial({side:T.DoubleSide}),48000);
  for(let i=0;i<verge.count;i++){
    const d=rnd()**2;
    obj.position.set((i%2?1:-1)*(3.58+d*6),-.018,rnd()*330-45);
    if(Math.abs(obj.position.z)<1 && Math.abs(obj.position.x-4)<.8) obj.position.x+=2;
    obj.scale.set(.48,.095+d*.19+rnd()*.04,.48);
    obj.rotation.y=rnd()*6;
    obj.updateMatrix();
    verge.setMatrixAt(i,obj.matrix);
    verge.setColorAt(i,new T.Color().setHSL(.18+rnd()*.09,.52,.12+rnd()*.16));
  }
  scene.add(verge);
  obj.rotation.y=0;
  seed=71;

  // Macro patch in metres. Each bead sits on the same curved spine as its leaf.
  const pos:number[]=[],colors:number[]=[],idx:number[]=[];
  const dew=new T.InstancedMesh(new T.SphereGeometry(1,16,12),
    new T.MeshPhysicalMaterial({color:0xc9f8ef,roughness:.035,clearcoat:1,metalness:.52,envMapIntensity:2}),450);
  let count=0;
  for(let i=0;i<18000;i++){
    const x=i===0?4:3.51+rnd()*1.1,z=i===0?0:rnd()*2-1;
    const h=i===0?.123:.04+rnd()*.065;
    if(x>4 && Math.abs(z)<.045 && h>.07) continue;
    const bend=i===0?.016:(rnd()-.5)*.065,lean=i?(rnd()-.5)*.042:0,w=i?.001+rnd()*.002:.0036;
    const tint=new T.Color().setHSL(.19+rnd()*.09,.62,.18+rnd()*.27);
    for(let j=0;j<=5;j++){
      const t=j/5,b=pos.length/3;
      for(const side of [-1,1]){
        pos.push(x+lean*t*t,t*h-.017,z+bend*t*t+side*w*(1-.48*t));
        const c=tint.clone().multiplyScalar(.04+t*t*.81);
        colors.push(c.r,c.g,c.b);
      }
      if(j) idx.push(b-2,b-1,b,b,b-1,b+1);
    }
    if(count<450 && (!i||rnd()<.03)){
      const t=i?.55+rnd()*.44:.89,r=i?.0005+rnd()*.0014:.0027;
      obj.position.set(x+lean*t*t+r*.7,t*h-.017,z+bend*t*t);
      obj.scale.set(r,r*1.14,r);
      obj.updateMatrix();
      dew.setMatrixAt(count++,obj.matrix);
    }
  }
  dew.count=count;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const patch=new T.Group();
  patch.add(dew,new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})));
  scene.add(patch);
  return {patch,map,foliage};
}

function sound(ctx:AudioContext, teaser:boolean) {
  const level=ctx.createGain(),pan=ctx.createStereoPanner();
  level.gain.value=0;
  level.connect(pan).connect(ctx.destination);
  const voices=[1,2,3,4,6,8,12].map(n=>{
    const osc=ctx.createOscillator(),g=ctx.createGain();
    g.gain.value=.11/Math.sqrt(n);
    osc.connect(g).connect(level);
    osc.start();
    return {osc,n};
  });
  const noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
  const samples=noise.getChannelData(0);
  for(let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1;
  const wind=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),air=ctx.createGain();
  wind.buffer=noise; wind.loop=true; filter.type='bandpass'; filter.frequency.value=1200;
  wind.connect(filter).connect(air).connect(ctx.destination);
  air.gain.value=.022; wind.start();
  return (t:number)=>{
    const pass=t-5.8,now=ctx.currentTime,track=ease(t,6.2,6.9);
    const slip=teaser?ease(t,17.6,19.4)*(1-ease(t,20.7,22.8)):0;
    filter.frequency.setTargetAtTime(1200+1900*slip,now,.055);
    const rush=Math.exp(-Math.abs(pass)*6);
    const rpm=(1-.28*slip)*(83+4*t-19*ease(t,7.6,7.7)-24*ease(t,13.8,14)-27*ease(t,20.5,20.7)-25*ease(t,26,26.2))*(1.15-.31*ease(pass,-.1,.15)+track*.16);
    for(const {osc,n} of voices) osc.frequency.setTargetAtTime(n*rpm,now,.025);
    const fade=1-(teaser?ease(t,25.1,28.1):ease(t,9.8,10.6));
    level.gain.setTargetAtTime(fade*(ease(t,1.6,5.8)/Math.hypot(1,pass*2.4)+track*.39),now,.03);
    pan.pan.setTargetAtTime((ease(pass,-.23,.23)*2-1)*.85*(1-track),now,.02);
    air.gain.setTargetAtTime((.022+rush*.65+track*.08+slip*.24)*fade,now,.025);
  };
}
export async function playFilm(ctx:AudioContext, pause:(active:boolean)=>void, teaser=false) {
  const rig=await loadSovereignScan(teaser);
  const pack=teaser?await Promise.all([loadSovereignScan(),loadSovereignScan(),loadSovereignScan()]):[];
  const renderer=new T.WebGLRenderer({antialias:true});
  const canvas=renderer.domElement;
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(27,2.39,.008,700);
  const card=document.createElement('div');
  card.style.cssText='position:fixed;inset:0;z-index:2147483647;display:grid;place-content:center;text-align:center;letter-spacing:normal;background:radial-gradient(ellipse at 50% 110%,#53230e,transparent 55%),#060709;color:#faf8ef;font:700 min(1.6vw,3vh) Arial;opacity:0;pointer-events:none';
  card.innerHTML='<img alt="Plajah Motorsport Apex" style="width:min(62vw,106vh);margin:auto" src="/games/apex/brand/apex-logo.svg"><div style="margin:1.6em 0 .7em;letter-spacing:.23em">BE FIRST ON THE GRID.</div><div style="font-weight:400">Play developer builds now at <b style="color:#ff9357">plajah.com</b></div>';
  const resources:{dispose:()=>void}[]=[];
  try {
    const width=Math.min(teaser?1920:3200,Math.ceil(innerWidth*Math.max(1.25,devicePixelRatio)));
    renderer.setSize(width,Math.round(width/2.39));
    renderer.toneMapping=T.ACESFilmicToneMapping;
    renderer.toneMappingExposure=.81;
    canvas.style.cssText='position:fixed;inset:0;width:100%;height:100%;object-fit:contain;background:black;z-index:2147483647;opacity:0;transition:opacity .32s;cursor:none';
    const pm=new T.PMREMGenerator(renderer),room=new RoomEnvironment();
    const env=pm.fromScene(room);
    resources.push(env,room,pm);
    scene.environment=env.texture;
    const {patch,map,foliage}=dawn(scene);
    resources.push(map,foliage);
    rig.group.userData.setHero?.(true);
    scene.add(rig.group);
    const shadow=new T.Mesh(new T.CircleGeometry(1,48),new T.MeshBasicMaterial({color:0x080708,transparent:true,opacity:.76}));
    shadow.rotation.x=-Math.PI/2;
    shadow.scale.set(1.12,2.36,1);
    scene.add(shadow);
    const opening=scene.children.filter(o=>o!==rig.group&&!(o instanceof T.Light));
    const run=teaser?cliffRun(scene,[rig,...pack],foliage,map):null;
    if(run){
      run.group.visible=false;
      resources.push(run.mist,run.land);
      for(const rival of pack){run.group.add(rival.group)}
    }
    const air=teaser?await meadowbrook(scene,rig,ctx,map,foliage):null;
    if(air){air.stage.visible=false;scene.add(air.stage)}
    const composer=new EffectComposer(renderer);
    const lens=new BokehPass(scene,cam,{focus:.15,aperture:.18,maxblur:.027});
    const output=new OutputPass();
    resources.push(composer,lens,output);
    composer.addPass(new RenderPass(scene,cam));
    composer.addPass(lens);
    composer.addPass(output);
    const mix=sound(ctx,teaser);
    const roadside=(u:number,t:number)=>{
      const rise=ease(t,4.78,5.69),z=rig.group.position.z;
      patch.position.z=Math.sin(t*2)*.0015+.022*Math.exp(-Math.abs(t-5.84)*9);
      cam.position.set(4.19-.04*ease(t,0,5),.077+.49*rise,-.022+.034*ease(t,0,5));
      cam.fov=25+36*rise;
      const angle=Math.atan2(z,cam.position.x-1.55)*rise;
      cam.lookAt(cam.position.x-Math.cos(angle),cam.position.y+.036,cam.position.z+Math.sin(angle));
      lens.materialBokeh.uniforms.focus.value=cam.position.x-4.001+rise*Math.hypot(2.6,z);
      lens.materialBokeh.uniforms.aperture.value= .05*(1-rise)+.00065;
    };
    function tracking(name:string,seconds:number,a:number[],b:number[],aim:number[],fov:number){
      return {name,seconds,sample(u:number,time:number){
        const {p,l,f}=run!.pose(time-20,0);
        const at=(i:number)=>T.MathUtils.lerp(a[i],b[i],u);
        cam.position.copy(p).addScaledVector(l,at(0)).addScaledVector(f,at(2));
        cam.position.y+=at(1);
        const target=p.clone().addScaledVector(l,aim[0]).addScaledVector(f,aim[2]);
        target.y+=aim[1];
        cam.lookAt(target);
        cam.fov=fov;
        lens.materialBokeh.uniforms.focus.value=cam.position.distanceTo(target);
        lens.materialBokeh.uniforms.aperture.value=.000038;
      }};
    }
    const timeline=sequence([
      {name:'Morning dew',seconds:4.78,sample:roadside},
      {name:'Pass',seconds:1.54,sample:roadside},
      {name:'Sovereign',seconds:4.28,sample(u){
        const z=rig.group.position.z;
        patch.visible=false;
        cam.position.set(5.8-1.65*ease(u),.46+.45*ease(u),z+4.8+1.7*ease(u));
        cam.lookAt(1.55,.72,z+.32);
        cam.fov=26;
        lens.materialBokeh.uniforms.focus.value=Math.hypot(cam.position.x-1.55,cam.position.z-z)-1;
        lens.materialBokeh.uniforms.aperture.value=.00036;
      }},
      ...(teaser?[
        tracking('Cliff ascent',3.1,[48,53,-121],[14,9,-32],[0,12,32],46),
        tracking('Load transfer',2.1,[2.9,.27,2.5],[2.35,.57,.85],[.89,.4,1.43],34),
        tracking('Closing pack',2.4,[-2,1.3,6],[2,.65,7],[0,.85,-2],34),
        tracking('Countersteer',3.4,[-2.8,.46,7],[2.85,1.3,8],[0,.72,0],31),
        tracking('Switchback',1.4,[-18,42,-25],[15,59,-30],[0,0,-19],52),
        {name:'Meadowbrook',seconds:18,sample:(_u:number,t:number,dt:number)=>air!.frame(t,dt,cam)},
        {name:'Apex',seconds:4,sample:(_u:number,t:number,dt:number)=>air!.frame(t,dt,cam)}
      ]:[])
    ]);
    function draw(t:number,dt:number){
      if(air&&run&&t>=23){
        if(!air.stage.visible){
          opening.forEach(o=>o.visible=false);
          run.group.visible=false;air.stage.visible=true;
          renderer.shadowMap.enabled=true;
          const sun=scene.children.find(o=>o instanceof T.DirectionalLight) as T.DirectionalLight;
          sun.castShadow=true;air.stage.add(sun.target);
          scene.fog=new T.FogExp2(0xffe5c4,.0027);
          scene.background=new T.Color(0xb5cbd3);
          lens.enabled=false;cam.near=.025;
          const dummy=rig.group.getObjectByName('driver');if(dummy)dummy.visible=false;
        }
        card.style.opacity=String(ease(t,40.55,41));
      }else if(run&&t>=10.6){
        if(!run.group.visible){
          opening.forEach(o=>o.visible=false);
          renderer.shadowMap.enabled=true;
          renderer.shadowMap.type=T.PCFShadowMap;
          run.group.visible=true;
          scene.fog=new T.FogExp2(0xffe3c6,.0009);
          scene.background=new T.Color(0xa6cbe2);
          cam.far=3300;cam.near=.12;
        }
        run.update(t,dt);
      }else{
        rig.group.position.set(1.55,.008,(t-5.8)*54);
        shadow.position.set(1.55,.009,rig.group.position.z);
        rig.update(54,0,dt,true);
      }
      timeline.sample(t,dt);
      cam.updateProjectionMatrix();
      if(t<41) composer.render(dt);
      mix(t);
    }
    draw(0,0);
    // QA: ?filmqa freezes the clock; window.filmSeek(t) renders any moment of the cut.
    const qa=new URLSearchParams(location.search).has('filmqa');
    if(qa)(window as unknown as {filmSeek:(t:number)=>void}).filmSeek=t=>{draw(t,.05);canvas.style.opacity='1'};
    document.body.append(canvas);
    if(teaser) document.body.append(card);
    pause(true);
    await new Promise<void>((resolve,reject)=>{
      let elapsed=0,last=performance.now(),skip=false;
      const key=(e:KeyboardEvent)=>{
        if(e.code==='Escape'){ skip=true; e.preventDefault(); }
        e.stopImmediatePropagation();
      };
      window.addEventListener('keydown',key,true);
      const end=()=>window.removeEventListener('keydown',key,true);
      function frame(now:number){
        try {
          if(skip||elapsed>=timeline.duration){end();resolve();return}
          const dt=Math.min(.065,Math.max(0,(now-last)/1000));
          last=now;
          if(!document.hidden&&!qa) elapsed+=dt;
          if(!qa) draw(elapsed,dt);
          canvas.style.opacity='1';
          requestAnimationFrame(frame);
        } catch(e){end();reject(e)}
      }
      requestAnimationFrame(frame);
    });
  } finally {
    pause(false);
    canvas.style.opacity='0';
    // The end card fades with the frame behind it, not cut away after it.
    card.style.transition='opacity .32s';
    card.style.opacity='0';
    if(canvas.isConnected) await new Promise(r=>setTimeout(r,350));
    canvas.remove();
    card.remove();
    rig.group.userData.setHero?.(false);
    scene.remove(rig.group);
    for(const rival of pack) rival.group.removeFromParent();
    scene.traverse(o=>{
      if(o instanceof T.Sprite)o.material.dispose();
      if(o instanceof T.Mesh){o.geometry.dispose();for(const mat of [o.material].flat()) mat.dispose()}
      if(o instanceof T.InstancedMesh)o.dispose();
    });
    resources.forEach(r=>r.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
