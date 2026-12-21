import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {meadowbrook} from './airfieldFilm';
import {loadSovereignScan} from './scancar';
export async function playFilm(ctx:AudioContext,pause:(active:boolean)=>void){
  const rig=await loadSovereignScan(true);
  const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(1280,536);renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.82;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(30,1280/536,.025,1700);
  scene.background=new T.Color(0xb5cbd3);scene.fog=new T.FogExp2(0xffe5c4,.0027);
  const sun=new T.DirectionalLight(0xffdb91,4);
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-21,right:21,top:21,bottom:-21,near:.5,far:110});sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.012;
  scene.add(sun,sun.target,new T.HemisphereLight(0xfff4e0,0x635949,1.25),rig.group);
  scene.environment=new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture;
  const road=await new T.TextureLoader().loadAsync('/games/apex/tex/venue_asphalt.jpg');
  road.wrapS=road.wrapT=T.RepeatWrapping;road.repeat.set(250,250);
  const c=document.createElement('canvas');c.width=c.height=128;
  const brush=c.getContext('2d')!;
  brush.fillStyle='#323323';brush.fillRect(60,53,7,76);
  for(let i=0;i<600;i++){brush.fillStyle='hsl(84,27%,'+(15+Math.random()*18)+'%)';brush.fillRect(59+Math.sin(i)*Math.random()*46,8+Math.random()*79,8,7)}
  const air=await meadowbrook(scene,rig,ctx,road,new T.CanvasTexture(c));
  scene.add(air.stage);rig.group.userData.setHero?.(true);
  const dummy=rig.group.getObjectByName('driver');if(dummy)dummy.visible=false;
  pause(true);document.body.append(renderer.domElement);
  (window as any).filmSeek=(t:number)=>{
    air.frame(t,1/24,cam);cam.updateProjectionMatrix();renderer.render(scene,cam);
    if(renderer.getContext().isContextLost())throw Error('Context lost');
    return renderer.domElement.toDataURL('image/jpeg',.96).split(',')[1];
  };
  await new Promise(()=>{});
}
