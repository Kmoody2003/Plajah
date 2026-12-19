import { raceLoft, type Station } from './raceLoft';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { attachCarKit } from './carKit';
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wheel,wheelLayoutFrom,makeWheelDrive,stepWheelDrive,setDiscGlow,type CarRig } from './car';
import { raceDesign } from './raceSeries';
import { getRegionTslContext } from './tsl/webgpuRuntime';
import { createHeadBeamMesh } from './tsl/headBeamTsl';
import { createLampGlowMesh, setLampState, type LampAnchor } from './tsl/lampGlowTsl';

export function buildSeriesCar(id:string,driver:T.Group,lean=false):CarRig {
  const d=raceDesign(id)!, group=new T.Group();
  group.name=d.name;
  const stock=d.kind==='stock', proto=d.kind==='endurance', formula=d.kind==='formula', open=!stock&&!proto;
  const paint=new T.MeshPhysicalMaterial({color:d.color,metalness:0.38,roughness:0.25,clearcoat:0.9,clearcoatRoughness:0.13});
  const carbon=new T.MeshStandardMaterial({color:0x171b22,roughness:0.45,metalness:0.45});
  const stripe=new T.MeshStandardMaterial({color:0xf0ebdc,roughness:0.23});
  const glass=new T.MeshPhysicalMaterial({color:0x182636,roughness:0.09,metalness:0.55,transparent:true,opacity:0.75,side:T.DoubleSide});
  const rear=new T.MeshStandardMaterial({color:0x8a0a0a,emissive:0x990302});   // measured: brighter burns orange through the tone map
  const batches=new Map<T.Material,T.BufferGeometry[]>();
  function add(mat:T.Material,g:T.BufferGeometry){
    const geo=g.index?g.toNonIndexed():g;
    geo.deleteAttribute("uv");
    if(!batches.has(mat)) batches.set(mat,[]);
    batches.get(mat)!.push(geo);
  }
  function box(mat:T.Material,x:number,y:number,z:number,w:number,h:number,l:number,pitch=0){
    add(mat,new RoundedBoxGeometry(w,h,l,lean?1:2,Math.min(0.032,0.36*Math.min(w,h,l))).rotateX(pitch).translate(x,y,z));
  }
  function rod(x:number,y:number,z:number,X:number,Y:number,Z:number,r=0.022){
    const v=new T.Vector3(X-x,Y-y,Z-z);
    add(carbon,new T.CylinderGeometry(r,r,v.length(),8).applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.normalize())).translate((x+X)/2,(y+Y)/2,(z+Z)/2));
  }
  // Cross sections in metres, rear to nose. A rounded shoulder blends into each flank.
  function shell(mat:T.Material,stations:Station[],x=0){
    add(mat,raceLoft(stations,x,lean));
  }
  function foil(mat:T.Material,span:number,y:number,z:number,chord:number,pitch:number){
    // Cambered section, thin trailing edge, rounded leading edge.
    const shape=new T.Shape();
    shape.moveTo(0.5,0.04);
    shape.bezierCurveTo(0.12,-0.15,-0.55,-0.12,-0.5,0);
    shape.bezierCurveTo(-0.46,0.10,-0.13,0.035,0.5,0.055);
    shape.closePath();
    const blade=new T.ExtrudeGeometry(shape,{depth:span,bevelEnabled:false,curveSegments:lean?5:10});
    blade.scale(chord,chord,1).translate(0,0,-span/2).rotateY(Math.PI/2).rotateX(pitch).translate(0,y,z);
    add(mat,blade);
  }
  // Profile in longitudinal and vertical coordinates, extruded across the car.
  function endplate(x:number,y:number,z:number,front:boolean){
    const profile=new T.Shape();
    profile.moveTo(-.235,-.10);
    profile.quadraticCurveTo(-.24,-.132,-.196,-.132);
    profile.lineTo(.174,-.132);
    profile.quadraticCurveTo(.25,-.128,.238,-.067);
    profile.bezierCurveTo(.217,.048,.084,.094,-.062,.125);
    profile.lineTo(-.199,.143);
    profile.quadraticCurveTo(-.235,.145,-.235,.11);
    profile.closePath();
    const g=new T.ExtrudeGeometry(profile,{depth:.014,curveSegments:lean?3:7,
      bevelEnabled:true,bevelThickness:.004,bevelSize:.004,bevelSegments:lean?1:2});
    add(paint,g.scale(1,front ? .76 : 1,1).translate(0,0,-.007).rotateY(-Math.PI/2).translate(x,y,z));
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
      shell(paint,[[-1.55,0.08,0.18,0.34],[-0.9,0.23,0.16,0.49],[-0.15,0.295,0.15,0.67],[0.34,0.29,0.19,0.646],[0.56,0.258,0.235,0.61],[0.598,0.212,0.292,0.567]],side*0.51);
      box(carbon,side*0.51,0.43,0.599,0.364,0.194,0.018);
      box(stripe,side*0.78,0.129,0,0.027,0.021,1.3);
    }else{
      const sill=axle-0.41;
      shell(paint,[[-sill,0.172,0.16,0.68],[-sill*0.62,0.182,0.15,0.72],[0,0.171,0.15,0.715],[sill*0.68,0.176,0.15,0.70],[sill,0.17,0.16,0.68]],side*0.79);
      box(carbon,side*0.97,0.15,0,0.105,0.09,2*axle-0.79);
      box(stripe,side*0.97,0.17,0,0.11,0.014,2*axle-0.85);
      box(rear,side*0.60,0.56,-2.35,0.435,0.049,0.025);
      box(stripe,side*0.62,0.49,2.353,0.366,0.035,0.018);
    }
  }
  box(carbon,0,0.106,0,open?1.59:1.86,0.062,2*axle-0.72);
  if(open){
    shell(paint,[[-2,0.17,0.18,0.37],[-1.3,0.31,0.16,0.7],[-0.63,0.34,0.15,1.04],[-0.35,0.36,0.13,0.6],[0.52,0.34,0.14,0.62],[1.24,0.218,0.273,0.563],[1.66,0.162,0.28,0.497],[2.13,0.119,0.179,0.327],[2.31,0.096,0.16,0.27],[2.366,0.054,0.175,0.232]]);
    shell(carbon,[[-2.26,0.59,0.112,0.154],[-1.78,0.57,0.085,0.13],[-1.16,0.76,0.084,0.135]]);
    shell(carbon,[[-0.67,0.11,0.8,0.95],[-0.51,0.14,0.79,0.979],[-0.46,0.12,0.803,0.954]]);
    box(carbon,0,0.61,0,0.57,0.055,0.72);
    for(let j=0;j<(formula?4:2);j++)foil(j===0?paint:carbon,1.88-j*0.08,0.126+j*0.045,2.31-j*0.113,0.175,0.19);
    for(const s of [-1,1]){
      endplate(s*.93,.202,2.15,true);
      rod(s*0.29,0.61,-0.3,s*0.28,0.98,-0.2,0.03);
      rod(s*0.28,0.98,-0.2,0,0.91,0.42,0.03);
      rod(s*0.28,0.55,0.31,s*0.42,0.69,0.34,0.012);
      box(carbon,s*0.42,0.69,0.34,0.135,0.068,0.09);
    }
    rod(0,0.91,0.42,0,0.58,0.47,0.03);
    if(!formula)shell(glass,[[0.12,0.31,0.61,0.96],[0.5,0.21,0.6,0.74]]);
    box(rear,0,0.31,-2.03,0.12,0.13,0.036);
  } else {
    shell(paint,[[-2.33,0.87,0.17,0.68],[-1.91,0.96,0.16,0.71],[-1.7,0.65,0.15,0.74],[1.73,0.65,0.16,0.71],[1.89,0.94,0.16,0.64],[2.33,0.87,0.16,0.54]]);
    const roof=stock?1.31:1.04,w=stock?0.74:0.53;
    shell(glass,[[-1.47,w*0.85,0.67,0.75],[-0.65,w,0.65,roof],[0.28,w,0.65,roof],[1.1,w,0.65,0.74]]);
    shell(paint,[[-0.78,w*0.55,roof-0.083,roof-0.01],[-0.62,w*0.75,roof-0.058,roof+0.024],[-0.2,w*0.79,roof-0.046,roof+0.041],[0.27,w*0.74,roof-0.059,roof+0.023],[0.39,w*0.56,roof-0.086,roof-0.012]]);
    for(const s of [-1,1]){
      rod(s*w*0.72,roof,0.28,s*w,0.7,1.08,0.048);
      rod(s*w*0.72,roof,-0.64,s*w*0.86,0.71,-1.46,0.06);
      rod(s*w,0.7,-0.36,s*w*0.74,roof,-0.36,0.045);
      rod(s*0.78,0.665,0.62,s*0.89,0.80,0.66,0.016);
      shell(carbon,[[0.59,0.096,0.78,0.86],[0.65,0.104,0.772,0.864],[0.75,0.047,0.80,0.834]],s*0.89);
    }
    if(proto)shell(paint,[[-2.04,0.012,0.68,0.84],[-1.52,0.021,0.68,0.96],[-0.74,0.026,0.72,1.061],[-0.59,0.025,0.78,1.066]]);
    // Recessed tail panel, louvres, exhaust sleeves and lower valance.
    box(carbon,0,0.535,-2.328,1.65,0.16,0.034);
    box(carbon,0,0.277,-2.326,1.52,0.196,0.044);
    for(let i=-1;i<=1;i++)box(carbon,0,0.532+i*0.036,-2.351,0.66,0.013,0.022,-0.24);
    for(const side of [-1,1]){
      for(const dx of [0,0.112]){
        const x=side*((proto?0.24:0.45)+dx);
        add(carbon,new T.CylinderGeometry(0.051,0.048,0.122,16).rotateX(Math.PI/2).translate(x,0.293,-2.34));
        add(stripe,new T.TorusGeometry(0.046,0.004,6,20).translate(x,0.293,-2.402));
      }
      box(carbon,side*0.62,0.485,2.328,0.43,0.106,0.045);
    }
    box(carbon,0,0.33,2.34,1.03,0.23,0.044);
    box(carbon,0,0.122,2.12,1.94,0.042,0.58);
    // Recessed grille vanes and a splitter lip seated on the nose.
    for(let i=-5;i<=5;i++)box(carbon,i*0.085,0.331,2.364,0.012,0.192,0.024);
    box(stripe,0,0.126,2.402,1.81,0.014,0.024);
  }
  if(stock)box(carbon,0,0.75,-2.23,1.82,0.18,0.033,-0.28);
  else {
    const h=formula?1.08:0.94,span=proto?1.91:formula?1.22:1.46;
    for(const s of [-1,1]){
      rod(s*0.18,0.3,-1.89,s*0.18,h,-2.14,0.037);
      endplate(s*span/2,h,-2.12,false);
    }
    foil(carbon,span,h,-2.12,0.39,0.18);
    foil(stripe,span,h+0.079,-2.27,0.14,0.29);
  }
  for(let i=-3;i<=3;i++)box(carbon,i*0.17,0.146,-1.99,0.023,0.16,0.65,0.09);
  for(const [mat,list] of batches){
    const mesh=new T.Mesh(mergeGeometries(list),mat);
    mesh.castShadow=mat!==glass;mesh.receiveShadow=true;group.add(mesh);
  }
  // the lamps lit (WebGPU): fitted emissive cards over the lamp boxes above, plus the headlight beams on closed-wheel cars (one draw each)
  let lampGlow:T.Mesh|null=null, beams:T.Mesh|null=null;
  if(getRegionTslContext()){
    const an:LampAnchor[]=[];
    if(!open){
      for(const s of [-1,1]){
        an.push({p:new T.Vector3(s*0.62,0.49,2.385),yaw:0,w:0.34,h:0.065,kind:0});
        an.push({p:new T.Vector3(s*0.62,0.535,2.38),yaw:0,w:0.36,h:0.022,kind:4});
        an.push({p:new T.Vector3(s*0.62,0.57,-2.38),yaw:Math.PI,w:0.46,h:0.075,kind:1});
      }
    } else an.push({p:new T.Vector3(0,0.31,-2.075),yaw:Math.PI,w:0.13,h:0.14,kind:1});   // the rain light
    lampGlow=createLampGlowMesh(an); if(lampGlow){lampGlow.userData.lampRedGain=0;group.add(lampGlow);}   // the red boxes carry the tail and brake glow: a red card on top burned them orange (pixel check 12-18)
    if(!open){beams=createHeadBeamMesh();group.add(beams);}
  }
  driver.position.set(-0.4,open?-0.16:stock?0:-0.14,0);
  group.add(driver);
  if (!lean) {
    const track=open?0.84:0.875;
    group.updateMatrixWorld(true);
    const kit=attachCarKit(group,{wheels:{frontZ:axle,rearZ:-axle,frontX:track,rearX:track,centreY:0.355,tyreR:0.355},
      bodyMeshes:group.children.filter((m):m is T.Mesh=>m instanceof T.Mesh && m.material!==glass),accent:d.color,cockpit:false});
    group.userData.kit=kit;
    // Open cars already have exposed wishbones and pushrods. The generic upright sticks above their nose.
    if(open)kit.suspension.group.visible=false;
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
      rear.emissiveIntensity=(lights?0.32:0.1)+(brake>0.05?0.3+brake*0.9:0);
      setLampState(lampGlow,dt,!!lights,brake,speed);
      if(beams){const b=lights?Math.max(0,Math.min(1,(_wet-0.15)/0.6)):0;beams.userData.beam=b;beams.visible=b>0.01;}
    }};
}
