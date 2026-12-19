import {response} from './dynamics';
import timing from './airTiming.json';
import * as T from 'three';
import {FluidSimulator} from '../anima/fluids';
import {evalCurve} from '../fabula/gradeCurves';
import type {TelaMotionTemplateSpec as Spec} from '../../types';

export const scenes='Orrery|Cathedral|Aurora|Parallax|Coronet|Helix|Monolith|Equinox|Ripple|Meridian|Prism|Cascade|Pulse|Vortex|Horizon|Facet|Ink current|Wind silk|Elastic core|Crowd wave'.split('|');
export const layouts=['Premiere','Lower third','Corner ident','Headline','End credit'];
export const looks=['Champagne','Glacier','Ember','Ultraviolet'];
const colors=['#edc182','#75dcff','#ff7753','#c796ff'];
export const library=scenes.flatMap((scene,i)=>layouts.flatMap((layout,j)=>looks.map((look,k)=>({
 id:'air-'+i+'-'+j+'-'+k,name:[scene,layout,look].join(' / '),i,j,k
}))));
const index=new Map(library.map(x=>[x.id,x]));
export const preset=(s:Spec)=>index.get(s.templateId||'');
export function broadcastSpec(id:string,fields:Record<string,string>={}):Spec{
 const p=index.get(id)!;
 const enterSec=(timing as Record<string,number>)[id]??1.1;
 return {kind:'slide',templateId:id,name:p.name,fields:{title:'AFTERLIGHT',subtitle:'A PLAJAH ORIGINAL',...fields},timing:{enterSec,holdSec:5.1-enterSec,exitSec:.7}};
}
export const titleX=[.5,.105,.735,.105,.5], titleWidth=[.78,.67,.31,.54,.76];
export const counts=[9,38,23,28,44,88,14,6,15,60,32,70,42,100,64,60,40,80,96,160];
function engine(){
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true,premultipliedAlpha:true});
 const world=new T.Scene(),camera=new T.PerspectiveCamera(36,1,.1,50);
 camera.position.z=6;
 const geo=[new T.TorusGeometry(1,.025,8,72),new T.BoxGeometry(),new T.OctahedronGeometry(),new T.SphereGeometry(1,12,8)];
 const mat=new T.MeshStandardMaterial({metalness:.54,roughness:.27});
 const mesh=new T.InstancedMesh(geo[0],mat,180);
 mesh.frustumCulled=false;
 const key=new T.DirectionalLight(0xfff1df,4),rim=new T.DirectionalLight(0xb2cbff,5);
 key.position.set(-3,4,3);rim.position.set(4,-1,-2);
 world.add(mesh,key,rim,new T.HemisphereLight(0xffffff,0x383248,1.2));
 const o=new T.Object3D(),color=new T.Color();
 return (i:number,k:number,t:number,size:number,contrast:boolean,enter:number)=>{
 const hit=Math.exp(-((enter-1)**2)*45);
 key.intensity=2.5+1.5*enter;
 rim.intensity=2+3*hit;
 rim.color.set(['#ffe6b6','#adf6ff','#ff9775','#c9a6ff'][k]);
 camera.position.z=6+(1-enter)**2*[.65,-.25,.4,.2][k];
 if(renderer.domElement.width!==size)renderer.setSize(size,size,false);
 const kind=[0,1,0,1,2,3,1,0,0,1,2,2,1,2,1,2,3,1,3,3][i];
 mesh.geometry=geo[kind];mesh.count=counts[i];
 for(let n=0;n<mesh.count;n++){
 const u=n/mesh.count,a=u*6.283185,p=a+t*.22,b=Math.sin(a*3+t),r=1.16;
 const x=Math.cos(p),y=Math.sin(p);
 o.position.set(0,0,0);o.rotation.set(0,0,0);o.scale.setScalar(.1);
 switch(i){
 case 0:o.rotation.set(.6*Math.sin(p),.8*Math.cos(p),p);o.scale.setScalar(1.1+u*.44);break;
 case 1:o.position.set(x*r,0,y*r);o.scale.set(.07,1.5+b,.08);o.rotation.y=p;break;
 case 2:o.position.y=(u-.5)*1.6;o.rotation.set(1.2,.4*b,p);o.scale.setScalar(1+.25*b);break;
 case 3:o.position.set((u-.5)*3,0,b);o.scale.set(.065,1.8,.2);o.rotation.z=.45;break;
 case 4:o.position.set(x*r,y*r,b*.3);o.scale.set(.1,.2+.12*b,.13);o.rotation.z=p-1.57;break;
 case 5:o.position.set(Math.cos(p*3),3*u-1.5,Math.sin(p*3));break;
 case 6:o.position.set((u-.5)*2.5,b*.3,0);o.rotation.y=p;o.scale.set(.14,1.7,.45);break;
 case 7:o.rotation.set(p,a,p*.2);o.scale.setScalar(1.42);break;
 case 8:o.position.z=b*.3;o.scale.setScalar(.22+u*1.45);break;
 case 9:o.position.set(x*1.4,y*1.4,0);o.rotation.z=p;o.scale.set(n%5?.13:.4,.028,.08);break;
 case 10:o.position.set(x,y,b);o.rotation.set(p,t,a);o.scale.set(.3,.7,.19);break;
 case 11:o.position.set(1.2*b,1.7-((u*3.4+t*.6)%3.4),x);o.rotation.z=p;break;
 case 12:o.position.x=u*3-1.5;o.scale.set(.04,.2+Math.abs(Math.sin(5*p))*1.5,.1);break;
 case 13:o.position.set(Math.cos(p+a*4)*u*1.7,Math.sin(p+a*4)*u*1.7,2*u-1);o.rotation.z=p*3; break;
 case 14:o.position.set(0,u*2-1,b*.4);o.scale.set(2+b,.014,.2);o.rotation.z=.12*b;break;
 case 15:o.position.set(x*Math.sin(n),y*Math.sin(n),Math.cos(n));o.scale.setScalar(.31);o.rotation.set(a,p,t*.3);break;
 case 16:o.position.set(2.6*u-1.3,b*.34,x);o.scale.setScalar(.14+.09*Math.sin(p));break;
 case 17:{const wind=response(i,mesh.count,n,t);o.position.set(u*3-1.5,wind,b*.3);o.scale.set(.033,.84,.06);o.rotation.x=wind;break;}
 case 18:{const stretch=1+response(i,mesh.count,n,t);o.position.set(x*stretch,y*stretch,b*.2);o.scale.setScalar(.14);break;}
 case 19:{const row=Math.floor(n/20),col=n%20;const wave=response(i,mesh.count,n,t);o.position.set((col-9.5)*.15,(row-4)*.21+wave*.24,-row*.21);o.scale.set(.054,.09+wave*.05,.055);break;}
 }
 o.updateMatrix();mesh.setMatrixAt(n,o.matrix);
 const l=.35+.65*(.5+.5*Math.cos(p*2+t));
 color.set(colors[k]).multiplyScalar(contrast?evalCurve([[0,0],[.45,.22],[.8,.95],[1,1]],l):l);
 mesh.setColorAt(n,color);
 }
 mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor!.needsUpdate=true;
 renderer.render(world,camera);return renderer.domElement;
 };
}
let draw:ReturnType<typeof engine>|null|undefined;
let fluid:FluidSimulator|undefined, tick=-1,ink:HTMLCanvasElement;
function flow(c:CanvasRenderingContext2D,t:number,size:number){
 const frame=Math.floor(t*24)%192;
 if(!fluid||frame<tick){fluid=new FluidSimulator({gridResolution:32});tick=-1;}
 ink??=document.createElement('canvas');
 while(tick<frame){tick++;const x=.5+.29*Math.sin(tick*.07);
 fluid.addVelocity(x,.55,.04*Math.cos(tick*.07),-.08);fluid.addDye(x,.55,.13,.07,.035,2);fluid.step(1/24);}
 fluid.paintToSmallCanvas(ink);c.drawImage(ink,-size/2,-size/2,size,size);
}
export function renderAir(c:CanvasRenderingContext2D,s:Spec,w:number,h:number,time:number,enter:number,exit:number){
 const item=preset(s);if(!item)return;
 const {i,j,k}=item,f=s.fields||{},t=time*(f.speed==='Fast'?2:f.speed==='Slow'?.5:1);
 const alpha=(1-(1-enter)**3)*(1-exit**2);
 if(alpha<=0)return;
 const unit=Math.min(w,h*1.78),accent=colors[k],left=j===1||j===3;
 c.save();
 try{
 c.globalAlpha*=alpha;
 const y=h*[.5,.79,.19,.49,.72][j],x=w*titleX[j];
 const size=unit*[.55,.25,.19,.52,.38][j];
 const cx=w*[.5,.16,.735,.73,.5][j];
 c.save();c.translate(cx,y);c.scale(.8+.2*alpha,.8+.2*alpha);
 const glow=c.createRadialGradient(0,0,0,0,0,size*.5);
 glow.addColorStop(0,accent+'55');glow.addColorStop(1,accent+'00');c.fillStyle=glow;c.fillRect(-size/2,-size/2,size,size);
 if(i===16)flow(c,t,size);
 if(draw===undefined){try{draw=engine()}catch{draw=null}}
 if(draw){
 const cap=f.quality==='Detail'?1024:f.quality==='Speed'?320:576;
 const image=draw(i,k,t,cap,f.grade==='Contrast',enter);
 c.drawImage(image,-size/2,-size/2,size,size);
 }else{c.strokeStyle=accent;for(let n=1;n<10;n++){c.rotate(t*.05+.27);c.beginPath();c.ellipse(0,0,size*.38,size*n*.034,0,0,Math.PI*2);c.stroke()}}
 c.restore();
 const fs=unit*[.062,.043,.027,.059,.045][j],max=w*titleWidth[j];
 c.translate(x,y+(1-alpha)*fs);
 const grad=c.createLinearGradient(left?-fs: -max*.65,0,left?max:max*.65,0);
 grad.addColorStop(0,left?'#070b14ed':'#070b1400');grad.addColorStop(.5,'#070b14df');grad.addColorStop(1,'#070b1400');
 c.fillStyle=grad;c.fillRect(left?-fs:-max*.65,-fs*1.04,left?max+fs:max*1.3,fs*2.08);
 c.textAlign=left?'left':'center';c.textBaseline='middle';
 const line=fs*2*alpha;c.fillStyle=accent;c.fillRect(left?0:-line/2,-fs*.85,line,Math.max(1,fs*.023));
 c.font=(k===0?'500 ':'800 ')+fs+'px '+(k===0?'Georgia':'Arial');
 const metal=c.createLinearGradient(0,-fs*.55,0,fs*.42);
 metal.addColorStop(0,'#fff');metal.addColorStop(.56,'#fff');metal.addColorStop(1,accent);
 c.fillStyle=metal;c.shadowColor='#000';c.shadowBlur=fs*.12;
 c.fillText(f.title??'AFTERLIGHT',0,-fs*.13,max);
 c.font='600 '+fs*.29+'px Arial';c.fillStyle=accent;
 c.fillText(f.subtitle??'A PLAJAH ORIGINAL',0,fs*.57,max);
 }finally{c.restore()}
}

