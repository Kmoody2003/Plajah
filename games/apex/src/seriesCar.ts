import { attachCarKit } from './carKit';
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wheel,wheelLayoutFrom,makeWheelDrive,stepWheelDrive,setDiscGlow,type CarRig } from './car';
import { raceDesign } from './raceSeries';

export function buildSeriesCar(id:string,driver:T.Group,lean=false):CarRig {
  const d=raceDesign(id)!, group=new T.Group();
  group.name=d.name;
  const stock=d.kind==='stock', proto=d.kind==='endurance', formula=d.kind==='formula', open=!stock&&!proto;
  const paint=new T.MeshPhysicalMaterial({color:d.color,metalness:0.38,roughness:0.25,clearcoat:0.9,clearcoatRoughness:0.13});
  const carbon=new T.MeshStandardMaterial({color:0x171b22,roughness:0.45,metalness:0.45});
  const stripe=new T.MeshStandardMaterial({color:0xf0ebdc,roughness:0.23});
  const glass=new T.MeshPhysicalMaterial({color:0x182636,roughness:0.09,metalness:0.55,transparent:true,opacity:0.75,side:T.DoubleSide});
  const rear=new T.MeshStandardMaterial({color:0x9d1211,emissive:0xff1406});
  const batches=new Map<T.Material,T.BufferGeometry[]>();
  function add(mat:T.Material,g:T.BufferGeometry){
    const geo=g.index?g.toNonIndexed():g;
    geo.deleteAttribute("uv");
    if(!batches.has(mat)) batches.set(mat,[]);
    batches.get(mat)!.push(geo);
  }
  function box(mat:T.Material,x:number,y:number,z:number,w:number,h:number,l:number,pitch=0){
    add(mat,new T.BoxGeometry(w,h,l).rotateX(pitch).translate(x,y,z));
  }
  function rod(x:number,y:number,z:number,X:number,Y:number,Z:number,r=0.022){
    const v=new T.Vector3(X-x,Y-y,Z-z);
    add(carbon,new T.CylinderGeometry(r,r,v.length(),8).applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.normalize())).translate((x+X)/2,(y+Y)/2,(z+Z)/2));
  }
  // Cross sections in metres, rear to nose. A rounded shoulder blends into each flank.
  type Station=[number,number,number,number];
  function shell(mat:T.Material,stations:Station[],x=0){
    const verts:number[]=[],indices:number[]=[];
    stations.forEach(([z,w,lo,hi],i)=>{
      const base=verts.length/3;
      for(let j=0;j<24;j++){
        const a=j*Math.PI/12,curve=(t:number)=>Math.sign(t)*Math.abs(t)**0.58;
        verts.push(x+w*curve(Math.cos(a)),(hi+lo)/2+(hi-lo)*0.5*curve(Math.sin(a)),z);
        if(i){const k=base+j,n=base+(j+1)%24;indices.push(k-24,n-24,k,k,n-24,n);}
      }
    });
    const end=verts.length/3-24;
    for(let j=1;j<23;j++) indices.push(0,j+1,j,end,end+j,end+j+1);
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(verts,3)); g.setIndex(indices);g.computeVertexNormals();
    add(mat,g);
  }
  const axle=stock?1.4:proto?1.54:formula?1.72:1.56;
  const wheels: (ReturnType<typeof wheel> & {front:boolean; left:boolean})[]=[];
  for(const side of [-1,1]){
    for(const front of [true,false]){
      const w=wheel(front,side>0,'forged-dark',lean);
      const z=front?axle:-axle, x=side*(open?0.84:0.875);
      w.root.position.set(x,front?0.352:0.358,z);
      if(open) w.root.scale.x=front?1.06:1.17;
      group.add(w.root); wheels.push({...w,front,left:side>0});
      if(open){
        for(const h of [0.23,0.46]) for(const a of [-1,1])rod(side*0.18,h,z+a*0.37,x,h-0.03,z);
        rod(side*0.16,0.55,z-0.06,x,0.22,z);
      } else {
        shell(paint,[[z-0.63,0.16,0.39,0.56],[z-0.39,0.21,0.53,0.72],[z,0.23,0.715,0.82],[z+0.39,0.21,0.53,0.72],[z+0.63,0.16,0.39,0.56]],side*0.79);
      }
    }
    if(open){
      shell(paint,[[-1.55,0.08,0.18,0.34],[-0.9,0.23,0.16,0.49],[-0.15,0.295,0.15,0.67],[0.56,0.28,0.23,0.61]],side*0.51);
      box(carbon,side*0.51,0.43,0.57,0.42,0.22,0.03);
      box(stripe,side*0.805,0.32,-0.15,0.014,0.065,0.68);
    }else{
      box(paint,side*0.826,0.413,0,0.27,0.55,2*axle-0.82);
      box(carbon,side*0.97,0.15,0,0.105,0.09,2*axle-0.79);
      box(stripe,side*0.965,0.46,0,0.012,0.095,1.85);
      box(rear,side*0.62,0.57,-2.335,0.48,0.072,0.036);
      box(stripe,side*0.62,0.49,2.335,0.38,0.067,0.044);
    }
  }
  box(carbon,0,0.106,0,open?1.59:1.86,0.062,2*axle-0.72);
  if(open){
    shell(paint,[[-2,0.17,0.18,0.37],[-1.3,0.31,0.16,0.7],[-0.63,0.34,0.15,1.04],[-0.35,0.36,0.13,0.6],[0.52,0.34,0.14,0.62],[1.54,0.18,0.29,0.54],[2.34,0.105,0.16,0.27]]);
    box(carbon,0,0.89,-0.62,0.22,0.18,0.2);
    box(carbon,0,0.61,0,0.57,0.055,0.72);
    for(let j=0;j<(formula?4:2);j++)box(j===0?paint:carbon,0,0.126+j*0.045,2.31-j*0.113,1.88-j*0.08,0.032,0.15,0.19);
    for(const s of [-1,1]){
      box(paint,s*0.93,0.216,2.15,0.04,0.22,0.49);
      rod(s*0.29,0.61,-0.3,s*0.28,0.98,-0.2,0.03);
      rod(s*0.28,0.98,-0.2,0,0.91,0.42,0.03);
      box(carbon,s*0.42,0.69,0.34,0.135,0.068,0.09);
    }
    rod(0,0.91,0.42,0,0.58,0.47,0.03);
    if(!formula)shell(glass,[[0.12,0.31,0.61,0.96],[0.5,0.21,0.6,0.74]]);
    box(rear,0,0.31,-2.03,0.12,0.13,0.036);
  } else {
    shell(paint,[[-2.33,0.87,0.17,0.68],[-1.91,0.96,0.16,0.71],[-1.7,0.65,0.15,0.74],[1.73,0.65,0.16,0.71],[1.89,0.94,0.16,0.64],[2.33,0.87,0.16,0.54]]);
    const roof=stock?1.31:1.04,w=stock?0.74:0.53;
    shell(glass,[[-1.47,w*0.85,0.67,0.75],[-0.65,w,0.65,roof],[0.28,w,0.65,roof],[1.1,w,0.65,0.74]]);
    box(paint,0,roof, -0.19,w*1.42,0.052,0.93);
    for(const s of [-1,1]){
      rod(s*w*0.72,roof,0.28,s*w,0.7,1.08,0.048);
      rod(s*w*0.72,roof,-0.64,s*w*0.86,0.71,-1.46,0.06);
      rod(s*w,0.7,-0.36,s*w*0.74,roof,-0.36,0.045);
      box(carbon,s*0.87,0.81,0.66,0.19,0.09,0.16);
    }
    if(proto)box(paint,0,0.9,-1.28,0.04,0.37,1.4);
    box(carbon,0,0.33,2.34,1.03,0.23,0.044);
    box(carbon,0,0.122,2.12,1.94,0.042,0.58);
    box(stripe,0,0.731,1.36,0.17,0.021,0.9,0.042);
  }
  if(stock)box(carbon,0,0.75,-2.23,1.82,0.18,0.033,-0.28);
  else {
    const h=formula?1.08:0.94,span=proto?1.91:formula?1.22:1.46;
    for(const s of [-1,1]){
      rod(s*0.18,0.3,-1.89,s*0.18,h,-2.14,0.037);
      box(paint,s*span/2,h,-2.12,0.035,0.32,0.47);
    }
    box(carbon,0,h,-2.12,span,0.062,0.39,0.18);
    box(stripe,0,h+0.079,-2.27,span,0.036,0.115,0.29);
  }
  for(let i=-3;i<=3;i++)box(carbon,i*0.17,0.146,-1.99,0.023,0.16,0.65,0.09);
  for(const [mat,list] of batches){
    const mesh=new T.Mesh(mergeGeometries(list),mat);
    mesh.castShadow=mat!==glass;mesh.receiveShadow=true;group.add(mesh);
  }
  driver.position.set(-0.4,open?-0.16:stock?0:-0.14,0);
  group.add(driver);
  if (!lean) {
    const track=open?0.84:0.875;
    group.updateMatrixWorld(true);
    group.userData.kit=attachCarKit(group,{wheels:{frontZ:axle,rearZ:-axle,frontX:track,rearX:track,centreY:0.355,tyreR:0.355},
      bodyMeshes:group.children.filter((m):m is T.Mesh=>m instanceof T.Mesh && m.material!==glass),accent:d.color,cockpit:false});
  }
  // the four corners in the game's order (FL FR RL RR): the contact solve seats each tyre on the road and each wheel rides its own travel
  const corner=[true,false].flatMap(front=>[true,false].map(left=>wheels.find(w=>w.front===front&&w.left===left)!));
  const baseY=corner.map(w=>w.root.position.y);
  group.userData.wheelLayout=wheelLayoutFrom(corner.map(w=>w.root));
  const wd=makeWheelDrive();
  return {group,paint:{set:o=>{if(o.color!==undefined)paint.color.setHex(o.color);}},
    update(speed,steer,dt,lights,brake=0,_wet=0,wheelComp?:readonly number[]|null,wheelSpeed?:readonly number[],brakeHeat?:readonly number[]){
      // per-wheel spin (a lock stops it), Ackermann steer and disc heat from the sim (car.ts stepWheelDrive)
      stepWheelDrive(wd,speed,steer,dt,0.355,axle*2,(open?0.84:0.875)*2,brake,wheelSpeed,brakeHeat);
      for(let i=0;i<4;i++){const w=corner[i];w.spin.rotation.x=w.left?-wd.ang[i]:wd.ang[i];w.steer.rotation.y=w.front?wd.steer[i]:0;setDiscGlow(w.discMat,wd.glow[i]);}
      if(wheelComp)for(let i=0;i<4;i++){const c=wheelComp[i];corner[i].root.position.y=baseY[i]+(Number.isFinite(c)?Math.max(-0.15,Math.min(0.16,c)):0);}
      if(wheelComp)(group.userData.kit as {suspension:{update:(c:readonly number[]|undefined,s:number)=>void}}|undefined)?.suspension.update(wheelComp,steer);
      rear.emissiveIntensity=(lights?0.65:0.14)+brake*3;
    }};
}
