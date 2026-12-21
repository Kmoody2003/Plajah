import * as T from 'three';
import { designAirfield,buildAirfield } from './air/airfield';
import { makeHeliRig } from './air/models';
import { createPlayerAvatar } from './avatar/playerAvatar';
import type { CarRig } from './car';
import field from '../../../public/games/apex/region/airfield.json';

const V=T.Vector3, ease=T.MathUtils.smoothstep;
export async function meadowbrook(scene:T.Scene,rig:CarRig,ctx:AudioContext,road:T.Texture,foliage:T.Texture){
  const avatar=await createPlayerAvatar();
  if(!avatar)throw Error('The Apex driver could not be loaded');
  const actor=avatar;
  await actor.skinReady;
  const stage=new T.Group();
  const design=designAirfield({...field,road:[field.road[0],field.road[1]]},field.level);
  const site=buildAirfield(design,()=>field.level);
  // Work in runway coordinates so all cameras share the aircraft parking reference.
  site.group.rotation.y=-field.heading;
  site.group.position.copy(new V(-field.x,-field.level-.06,-field.z).applyAxisAngle(new V(0,1,0),-field.heading));
  stage.add(site.group);
  const spot=design.spots.find(s=>s.kind==='heron')!;
  const pad=new V(spot.x-field.x,.014,spot.z-field.z).applyAxisAngle(new V(0,1,0),-field.heading);
  const heli=makeHeliRig(false);
  // The traced helicopter has an opaque hull. Cut a pilot opening in local coordinates.
  const hatch={value:0};
  heli.group.traverse(o=>{
    if(!(o instanceof T.Mesh)||!o.material.vertexColors)return;
    o.material.onBeforeCompile=(shader:T.WebGLProgramParametersWithUniforms)=>{
      shader.uniforms.hatch=hatch;
      shader.vertexShader='varying vec3 cabin;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n cabin=position;');
      shader.fragmentShader='uniform float hatch;varying vec3 cabin;\n'+shader.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\n if(cabin.x>.22&&cabin.y>.59&&cabin.y<2.11&&cabin.z>.29&&cabin.z<.29+hatch*1.18)discard;');
    };
  });
  const door=new T.Group();heli.group.add(door);
  function panel(y:number,h:number,color:number){
    const part=new T.Mesh(new T.BoxGeometry(.075,h,1.15),new T.MeshStandardMaterial({color,metalness:.3}));
    part.position.y=y;door.add(part);
  }
  panel(1,.78,0xe6a620);panel(1.73,.68,0x254255);
  const floor=new T.Mesh(new T.BoxGeometry(1.82,.08,1.28),new T.MeshStandardMaterial({color:0x272b2c}));
  floor.position.set(0,.6,.87);heli.group.add(floor);
  heli.group.rotation.y=spot.heading-field.heading;
  stage.add(heli.group);
  const base=new T.Mesh(new T.PlaneGeometry(3000,3000),new T.MeshStandardMaterial({color:0x747339,map:road}));
  base.rotation.x=-Math.PI/2;base.position.y=-.085;base.receiveShadow=true;
  stage.add(base);
  const trees=new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:foliage,alphaTest:.43,side:T.DoubleSide}),2100);
  const dummy=new T.Object3D();
  for(let i=0;i<2100;i++){
    const h=11+Math.sin(i*8.7)*5;
    dummy.position.set((i%2?172:-65)+Math.sin(i*4.9)*20,h*.45,i*.52-540);
    dummy.scale.set(h,h,1);dummy.rotation.y=i*2.37;dummy.updateMatrix();trees.setMatrixAt(i,dummy.matrix);
  }
  stage.add(trees);
  const wrap=new T.Group();
  wrap.add(actor.root);stage.add(wrap);
  const head=actor.root.getObjectByName('head');
  const cockpit=new T.Group();stage.add(cockpit);
  function box(x:number,y:number,z:number,w:number,h:number,d:number,col:number){
    const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color:col,roughness:.52}));
    m.position.set(x,y,z);cockpit.add(m);return m;
  }
  box(0,.9,-.25,.58,1.14,.16,0x15191b);
  box(0,.66,.72,1.8,.52,.29,0x222429);
  box(0,1.62,0,2,.09,1.8,0x191d1f);
  box(0,.75,-.51,2,1.8,.08,0x1d2024);
  for(const x of [-.72,.72]){
    box(x,1.14,.64,.08,1.08,.08,0x292a2d).rotation.x=-.26;
    box(x,.52,0,.07,.99,1.3,0x383a39);
  }
  for(let i=0;i<8;i++)box(-.36+i*.1,.88,.565,.058,.016,.01,i%3?0x5fbbcc:0xf75b18);
  const cyclic=box(.16,.48,.37,.035,.62,.035,0x14191b);
  cyclic.rotation.x=-.2;
  const wheel=new T.Mesh(new T.TorusGeometry(.17,.017,12,48),new T.MeshStandardMaterial({color:0x131518}));
  wheel.position.set(0,.86,.48);cockpit.add(wheel);
  stage.traverse(o=>{if(o instanceof T.Mesh){o.receiveShadow=true;o.castShadow=o!==base}});
  const sun=scene.children.find(o=>o instanceof T.DirectionalLight) as T.DirectionalLight;
  const fill=new T.HemisphereLight(0xffe9cd,0xa8adba,.85);
  stage.add(fill);
  const rotor=ctx.createGain();rotor.gain.value=0;rotor.connect(ctx.destination);
  const motor=[1,2,4,12,29].map(n=>{
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    gain.gain.value=.075/Math.sqrt(n);
    osc.connect(gain).connect(rotor);osc.start();
    return {n,osc};
  });
  const pulse=ctx.createOscillator(),mod=ctx.createGain();
  mod.gain.value=0;pulse.connect(mod).connect(rotor.gain);pulse.start();
  let last=0;
  function impact(hz:number,volume:number){
    const o=ctx.createOscillator(),g=ctx.createGain(),now=ctx.currentTime;
    o.frequency.setValueAtTime(hz,now);o.frequency.exponentialRampToValueAtTime(43,now+.12);
    g.gain.setValueAtTime(volume,now);g.gain.exponentialRampToValueAtTime(.001,now+.18);
    o.connect(g).connect(ctx.destination);o.start();o.stop(now+.2);
  }
  function frame(t:number,dt:number,cam:T.PerspectiveCamera){
    const ramp=ease(t,35.3,39.5),lift=8*ease(t,37.8,41.9);
    for(const {osc,n} of motor)osc.frequency.setTargetAtTime((7+ramp*17)*n,ctx.currentTime,.05);
    pulse.frequency.value=4+20*ramp;
    const volume=ease(t,35.3,37.4)*(1-ease(t,40.5,42.4));
    rotor.gain.setTargetAtTime(volume,ctx.currentTime,.04);mod.gain.value=volume*.59;
    for(const cue of [28.4,29.43,30.12,32.1,32.56,33.02,33.48,34,34.65,35.3])
      if(last<cue&&t>=cue)impact(cue===28.4||cue===35.3?195:108,.19);
    last=t;
    const runway=t<25.1,car=rig.group;
    const z=runway?-153+52*(t-23):58-5.65*Math.max(0,27.6-t)**2;
    car.position.set(runway?1:89,.018,z);
    car.rotation.set(0,0,0);
    rig.panels?.set('doorL',ease(t,28.35,29.15));
    rig.update(runway?52:11.3*Math.max(0,27.6-t),0,dt,true,t>25.1&&t<27.7?.82:0);
    heli.group.position.copy(pad);heli.group.position.y+=lift;
    heli.group.position.x-=lift*.35;heli.group.rotation.z=-.048*ease(t,38,40);
    hatch.value=ease(t,33.6,34.3)*(1-ease(t,35.24,35.75));
    door.position.set(.935+.08*hatch.value,0,.87-1.22*hatch.value);
    heli.update(dt,ramp);
    site.windsock.rotation.y=.17*Math.sin(t*2);
    const insideCar=t>=25.1&&t<26.45, insideHeli=t>=36.6&&t<38.25;
    const inside=insideCar||insideHeli;
    car.visible=!inside;
    heli.group.visible=!insideHeli;
    cockpit.visible=inside;
    wheel.visible=insideCar;cyclic.visible=insideHeli;
    const ref=t<29.1?car.position:heli.group.position;
    sun.target.position.copy(ref);sun.target.updateMatrixWorld();
    sun.position.copy(ref).add(new V(-38,25,-18));
    const enter=ease(t,34.25,35.35),exit=ease(t,29.45,29.8),walk=ease(t,31.65,34.05);
    wrap.rotation.set(0,0,0);
    wrap.visible=t<35.35||insideHeli;
    if(t<29.45||insideHeli){
      wrap.position.copy(car.position).add(new V(.39,-.05,-.19));
      if(insideHeli){wrap.position.copy(heli.group.position).add(new V(-1.7,.59,.3));wrap.rotation.y=-Math.PI/2}
      cockpit.position.copy(wrap.position);cockpit.rotation.copy(wrap.rotation);
      const leg=ease(t,28.85,29.45);
      actor.sit({pelvis:new V(.45*leg,.53,0),handL:new V(.16+.67*leg,.87,.47),handR:new V(-.16,.85,.47),
        footL:new V(.12+1.02*leg,.26-.14*leg,.63-.53*leg),footR:new V(-.11,.25,.64),recline:.21});
    }else{
      actor.root.children[0].position.set(0,0,0);
      const stride=ease(t,31.62,31.94)*(1-ease(t,33.92,34.28));
      actor.walk({phase:(t-31.65)*6.9,amp:stride,run:false,air:0,speed:stride*1.95,t});
      wrap.position.set(90.53+walk*6.54,.015+.61*enter+.085*(1-exit),57.78+walk*2.02-enter*1.47);
      wrap.rotation.y=1.28+.52*Math.sin((t-30)*3)*(1-stride)*(1-walk);
      wrap.rotation.x=.35*(1-exit)+.25*enter;
      wrap.rotation.y+=1.35*ease(t,33.6,34.22);
      if(head)head.rotation.y+=.45*Math.sin((t-30)*3)*(1-stride);
    }
    actor.tick(dt);
    const shot=(p:T.Vector3,q:T.Vector3,fov:number)=>{cam.position.copy(p);cam.lookAt(q);cam.fov=fov};
    const rel=(x:number,y:number,d:number)=>new V(x,y,d).add(car.position);
    if(runway)shot(rel(5-(t-23)*2.6,.52+(t-23)*.7,8),rel(0,.61,0),24);
    else if(inside) {
      const local=(x:number,y:number,z:number)=>new V(x,y,z).applyQuaternion(wrap.quaternion).add(wrap.position);
      shot(local(-.59,1.16,.39),local(0,1.09,.1),insideCar?50:44);
    }
    else if(t<27.6)shot(new V(81,3.5,65),rel(3,1,0),44);
    else if(t<28)shot(rel(-1.38,.58,3.2),rel(-.52,.62,2),23);
    else if(t<28.42)shot(rel(2.05,.35,1.78),rel(.93,.36,1.42),32);
    else if(t<29.44)shot(rel(3.9,1.05,-2.1),rel(.85,.82,0),32);
    else if(t<29.97)shot(new V(91.35,.13,58.33),new V(90.51,.17,57.86),30);
    else if(t<30.64)shot(new V(93.6,1.24,55.1),new V(90.25,.95,57.8),31);
    else if(t<31.8)shot(wrap.position.clone().add(new V(1.54,1.38,.54-(t-30.64)*.45)),wrap.position.clone().add(new V(0,1.53,0)),27);
    else if(t<34)shot(new V(89.1+walk*2.7,1.39,62),wrap.position.clone().add(new V(.95,1,0)),33);
    else if(t<35.4)shot(new V(94.5,1.27,63.7),new V(97,1.27,59),31);
    else if(t<36.6)shot(new V(96,2.6,65),new V(98,heli.group.userData.rotor.position.y,58),27);
    else shot(new V(83,2.7+(t-38.25)*1.05,75),heli.group.position.clone().add(new V(0,1.2,0)),30);
  }
  return {stage,frame};
}

