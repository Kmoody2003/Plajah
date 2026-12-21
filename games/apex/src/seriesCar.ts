import {metallicEnamel} from '../../../playkit/materials/automotive';
import {grilleInsert} from '../../../playkit/parts/grilleInsert';
import {sweptRail,rolledInlet} from '../../../playkit/parts/vehicleDetails';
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

// A single continuous skin from tail to splitter. The return under the
// wheel lip runs inboard to the chassis, leaving a real wheel opening.
export function closedBody(axle:number,lean:boolean,opening?:[number,number][],prototype=false){
  const pos:number[]=[],idx:number[]=[];
  const samples=lean?12:22;
  const zs=[0,.45,axle-.72,axle-.52,axle-.43];
  for(let j=0;j<=samples;j++)zs.push(axle-.404*Math.cos(Math.PI*j/samples));
  zs.push(axle+.43,axle+.52,axle+.65,2.26,2.33);
  const smooth=(x:number)=>{const u=Math.min(1,Math.max(0,x));return u*u*(3-2*u)};
  let n=0;
  for(const z of [...zs.slice(1).reverse().map(x=>-x),...zs]){
    const d=Math.abs(Math.abs(z)-axle), end=smooth((Math.abs(z)-1.77)/.56);
    const hump=1-smooth(d/.77), w=.963+.081*hump-.084*end;
    const crown=.738-(z>0?.177:.05)*end-.02*smooth(Math.abs(z));
    const h=crown+.122*hump;
    const lip=d<=.404001?.357+Math.sqrt(Math.max(0,.404**2-d*d)):.15;
    const deck=z>0?.69-.161*z:.69-.08*end;
    const channel=deck-.084*smooth(z/.95);
    const side=prototype?[
      [.55,.131],[.61,.14],[.645,lip-.005],[w-.046,lip],[w-.01,lip+.015],
      [w,lip+(h-lip)*.44],[w-.007,h-.065],[w-.048,h-.016],[w-.116,h],
      [.74,h-.022],[.67,h-.091],[.60,channel+.03],[.53,channel],[.43,channel],
      [.31,deck-.025],[.235,deck],[.12,deck+.008]
    ]:[ [.55,.155],[.61,.19],[.645,lip-.015],[w-.046,lip],[w-.01,lip+.015],
      [w,lip+(h-lip)*.44],[w-.007,h-.047],[w-.029,h-.019],[w-.071,h-.005],
      [w-.133,h],[.752,crown+.10*hump],[.61,crown-.01+.057*hump],[.39,crown-.003] ];
    const ring=[...side,...side.slice().reverse().map(([x,y])=>[-x,y])];
    n=ring.length;
    const base=pos.length/3;
    for(const [x,y] of ring)pos.push(x,y,z);
    if(base)for(let i=0;i<n;i++){
      const a=base+i,b=base+(i+1)%n;
      idx.push(a-n,b-n,a,a,b-n,b);
    }
  }
  const last=pos.length/3-n;
  for(const start of [0,last]){
    const k=pos.length/3;
    pos.push(...pos.slice(start*3,(start+n)*3));
    const outline=Array.from({length:n},(_,i)=>new T.Vector2(pos[3*(k+i)],pos[3*(k+i)+1]));
    const holes:T.Vector2[][]=[];
    if(start&&opening){
      const aperture=[...opening.map(([y,x])=>new T.Vector2(x,y)),...opening.slice().reverse().map(([y,x])=>new T.Vector2(-x,y))];
      for(const pt of aperture)pos.push(pt.x,pt.y,2.33);
      holes.push(aperture);
    }
    for(const [a,b,c] of T.ShapeUtils.triangulateShape(outline,holes))
      if(start)idx.push(k+a,k+b,k+c);else idx.push(k+a,k+c,k+b);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();
  return g;
}

export function buildSeriesCar(id:string,driver:T.Group,lean=false):CarRig {
  const d=raceDesign(id)!, group=new T.Group();
  group.name=d.name;
  const v51=id==='vesper_51';
  const stock=d.kind==='stock', proto=d.kind==='endurance', formula=d.kind==='formula', open=!stock&&!proto;
  const paint=new T.MeshPhysicalMaterial({color:d.color,...metallicEnamel});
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
        for(const h of [0.23,0.46]) for(const a of [-1,1])rod(side*(front ? .10 : .15),front ? (h<.3 ? .315 : .39) : h,z+a*0.37,x,h-0.03,z);
        rod(side*0.10,front ? .439 : .36,z-0.06,x,0.22,z);
      }
    }
    if(open){
      shell(paint,[[-1.55,0.08,0.18,0.34],[-0.9,0.23,0.16,0.49],[-0.15,0.295,0.15,0.67],[0.34,0.29,0.19,0.646],[0.56,0.258,0.235,0.61],[0.598,0.212,0.292,0.567]],side*0.51);
      // Rolled sidepod inlet around a recessed carbon throat.
      const {rim,throat}=rolledInlet(.217,.118,.028,.065,lean);
      add(paint,rim.translate(side*.51,.43,.585));
      add(carbon,throat.translate(side*.51,.43,.585));
      box(stripe,side*0.78,0.129,0,0.027,0.021,1.3);
    }else if(!v51){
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
      // Sweep around the helmet and meet the central pillar at the nose.
      const halo=[
        new T.Vector3(s*.28,.98,-.2),new T.Vector3(s*.297,.97,.105),
        new T.Vector3(s*.213,.935,.331),new T.Vector3(0,.91,.42)];
      add(carbon,sweptRail(halo,.029,lean));
      rod(s*0.28,0.55,0.31,s*0.42,0.69,0.34,0.012);
      box(carbon,s*0.42,0.69,0.34,0.135,0.068,0.09);
    }
    rod(0,0.91,0.42,0,0.58,0.47,0.03);
    if(!formula)shell(glass,[[0.12,0.31,0.61,0.96],[0.5,0.21,0.6,0.74]]);
    box(rear,0,0.31,-2.03,0.12,0.13,0.036);
  } else if(v51){
    add(paint,closedBody(axle,lean,[[.153,.49],[.167,.564],[.201,.528],[.209,.412],[.257,.22]],true));
    const lime=new T.MeshStandardMaterial({color:0x9be319,roughness:.31});
    const led=new T.MeshStandardMaterial({color:0xf8ffff,emissive:0xb8dcff,emissiveIntensity:2});
    shell(glass,[[-1.35,.34,.62,.735],[-.72,.47,.625,.973],[-.31,.496,.616,1.057],[.08,.47,.593,1.038],[.49,.392,.531,.888],[.91,.24,.48,.535]]);
    shell(paint,[[-1.78,.36,.632,.72],[-1.21,.43,.648,.885],[-.69,.413,.783,1.038],[-.32,.376,1,1.076],[.06,.343,.986,1.057],[.19,.26,.986,1.019]]);
    shell(carbon,[[-2.16,.009,.601,1.03],[-1.6,.016,.644,1.055],[-.74,.025,.81,1.09],[-.38,.022,1.03,1.099]]);
    shell(paint,[[-1.18,.075,.854,.925],[-.55,.113,1.02,1.135],[-.21,.136,1.038,1.163],[-.117,.13,1.046,1.159]]);
    const scoop=rolledInlet(.111,.037,.009,.055,lean);
    add(lime,scoop.rim.translate(0,1.106,-.114));
    add(carbon,scoop.throat.translate(0,1.106,-.114));
    shell(carbon,[[1.86,.91,.081,.129],[2.26,.97,.078,.145],[2.42,.866,.081,.113]]);
    box(carbon,0,.197,2.278,1.19,.15,.018);
    for(const x of [-.34,-.15,0,.15,.34])box(carbon,x,.19,2.305,.012,.135,.062);
    box(carbon,0,.443,-2.335,1.76,.268,.038);
    // Unbranded race numbers are geometry so they survive the UV-free batches.
    function number(x:number,y:number,z:number,yaw:number,pitch:number){
      const m=new T.Matrix4().makeRotationFromEuler(new T.Euler(pitch,yaw,0)).setPosition(x,y,z);
      add(lime,new T.PlaneGeometry(.377,.267).applyMatrix4(m));
      for(const [u,v,w,h] of [[-.064,.088,.132,.036],[-.112,.044,.036,.09],[-.064,0,.132,.036],[-.016,-.044,.036,.09],[-.064,-.088,.132,.036],[.088,0,.038,.212],[.064,.082,.052,.042]])
        add(stripe,new T.PlaneGeometry(w,h).translate(u,v,.001).applyMatrix4(m));
    }
    number(0,.69-.161*1.74+.011,1.74,0,-Math.atan2(1,.161));
    for(const s of [-1,1]){
      add(lime,sweptRail([.94,1.25,1.58,1.92,2.32].map(z=>new T.Vector3(s*.236,.69-.161*z+.002,z)),.006,lean));
      add(carbon,sweptRail([new T.Vector3(s*.30,.65,.765),new T.Vector3(s*.362,.836,.479),new T.Vector3(s*.335,1.009,.111)],.018,lean));
      box(carbon,s*.976,.14,0,.098,.076,2.25);
      box(lime,s*.994,.17,0,.068,.012,2.22);
      box(carbon,s*.995,.342,.72,.051,.369,.57);
      number(s*1.022,.346,.72,s*Math.PI/2,0);
      shell(carbon,[[-1.11,.048,.185,.57],[-.73,.069,.18,.553],[.02,.041,.174,.313],[.51,.035,.168,.209]],s*.948);
      rod(s*.51,.622,.535,s*.788,.838,.451,.014);
      shell(lime,[[.377,.089,.809,.871],[.45,.103,.806,.885],[.546,.036,.831,.864]],s*.79);
      box(carbon,s*.766,.344,2.33,.205,.353,.047);
      for(const dx of [-.054,.054])box(led,s*(.766+dx),.344,2.357,.019,.292,.012);
      box(rear,s*.849,.42,-2.36,.025,.319,.018);
      box(rear,s*.615,.519,-2.36,.47,.021,.018);
      add(carbon,new T.CylinderGeometry(.059,.06,.132,20).rotateX(Math.PI/2).translate(s*.105,.441,-2.34));
      add(stripe,new T.TorusGeometry(.055,.004,6,20).translate(s*.105,.441,-2.408));
    }
  } else {
    const opening:[number,number][]=stock
      ? [[.208,.419],[.218,.454],[.258,.477],[.391,.521],[.426,.503],[.439,.475]]
      : [[.197,.574],[.213,.615],[.248,.596],[.356,.488],[.396,.389],[.402,.339]];
    add(paint,closedBody(axle,lean,opening));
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
    const grille=grilleInsert(opening,x=>2.344-.025*x*x,lean?2:1);
    const graphite=new T.MeshStandardMaterial({color:0x383e45,metalness:.72,roughness:.34});
    add(carbon,grille.back);
    add(graphite,grille.slats);
    add(stock?graphite:paint,grille.rim);
    box(carbon,0,0.122,2.12,1.94,0.042,0.58);
    box(stripe,0,0.126,2.402,1.81,0.014,0.024);
  }
  if(stock)box(carbon,0,0.75,-2.23,1.82,0.18,0.033,-0.28);
  else {
    const h=v51?1.058:formula?1.08:0.94,span=proto?1.91:formula?1.22:1.46;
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
        if(v51){
          for(const dx of [-.054,.054])an.push({p:new T.Vector3(s*(.766+dx),.344,2.37),yaw:0,w:.02,h:.292,kind:0});
          continue;
        }
        an.push({p:new T.Vector3(s*0.62,0.49,2.385),yaw:0,w:0.34,h:0.065,kind:0});
        an.push({p:new T.Vector3(s*0.62,0.535,2.38),yaw:0,w:0.36,h:0.022,kind:4});
        an.push({p:new T.Vector3(s*0.62,0.57,-2.38),yaw:Math.PI,w:0.46,h:0.075,kind:1});
      }
    } else an.push({p:new T.Vector3(0,0.31,-2.075),yaw:Math.PI,w:0.13,h:0.14,kind:1});   // the rain light
    lampGlow=createLampGlowMesh(an); if(lampGlow){lampGlow.userData.lampRedGain=0;group.add(lampGlow);}   // the red boxes carry the tail and brake glow: a red card on top burned them orange (pixel check 12-18)
    if(!open){beams=createHeadBeamMesh();group.add(beams);}
  }
  driver.position.set(-0.4,v51?-.285:open?-0.16:stock?0:-0.14,0);
  group.add(driver);
  if (!lean) {
    const track=open?0.84:0.875;
    group.updateMatrixWorld(true);
    const kit=attachCarKit(group,{wheels:{frontZ:axle,rearZ:-axle,frontX:track,rearX:track,centreY:0.355,tyreR:0.355},
      bodyMeshes:group.children.filter((m):m is T.Mesh=>m instanceof T.Mesh && m.material!==glass),accent:d.color,cockpit:false});
    group.userData.kit=kit;
    // Open cars already have exposed wishbones and pushrods. The generic upright sticks above their nose.
    if(open||v51)kit.suspension.group.visible=false;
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
