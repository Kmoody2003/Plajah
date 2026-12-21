import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {pressPanelJoint} from '../../../playkit/parts/pressPanelJoint';
import {hemPanel} from '../../../playkit/parts/hemPanel';
import type {ScanSpec} from './scancar';

type Parts=Record<string,T.BufferGeometry>;
const coupes=new Set(['vortex_gt42','transam_19','kronos_88','vortex_wrc05',
  'vanguard','solstice','veloce','voltstrike','kuronuma','sidewinder','apex_tcr',
  'zephyr_emotion','ironhide','terracorsa','continental']);
export function hasRaceJoints(spec:ScanSpec){
  return coupes.has(spec.id);
}

// Distances in the shell's coordinate frame. Keep clear of the wheel sweep,
// mirrors and undertray. Press both sides of every paint/trim UV boundary.
export function formRaceJoints(spec:ScanSpec,parts:Parts,file:string){
  if(!hasRaceJoints(spec)||file==='lod2')return;
  const panels=spec.textured?.panels as Record<string,{box?:number[][]}>|undefined;
  if(panels){
    // Retain existing hinges and rubber seals. Only roll the exposed outer
    // edges of the combined paint and trim, never internal livery boundaries.
    for(const key of ['hood','trunk']){
      const box=panels[key]?.box;
      const skins=[parts[key+'_paint'],parts[key+'_trim']].filter(Boolean);
      if(!box||!skins.length)continue;
      const [lo,hi]=box;
      const at=(d:number)=>1-T.MathUtils.smoothstep(Math.abs(d),.001,.019);
      const hem=hemPanel(skins,({x,z})=>new T.Vector3(
        at(x-lo[0])-at(x-hi[0]),0,at(z-lo[2])-at(z-hi[2])
      ).clampLength(0,1).multiplyScalar(.0016),.00038);
      if(hem)parts[key+'_paint#hem']=hem;
    }
  }
  const w=spec.wheels,b=spec.glass,r=w.tyreR+.075;
  const rear=Math.max(w.rearZ+r,b.doorRear),front=Math.min(w.frontZ-r,b.doorFront);
  const edge=Math.min(w.frontX,w.rearX);
  const hoodHalf=edge*.735,base=Math.max(b.windBase+.04,w.frontZ-.55);
  const tip=w.frontZ+w.tyreR+.16;
  for(const key of ['paint','trim']){
    const g=parts[key];
    if(!g)continue;
    pressPanelJoint(g,(x,y,z)=>{
      const side=Math.abs(x);
      if(!panels&&side>edge*.83&&y<b.belt+.012&&y>.205&&z<front+.15&&z>rear-.15){
        const kick=Math.max(0,.49-y);
        return Math.max(.307-y,rear+.43*kick-z,z-front+.2*kick);
      }
      if(!panels&&side<hoodHalf+.105&&y>w.centreY+.2&&z>base-.11&&z<tip+.12){
        return Math.max(side-hoodHalf+.06*(z-base),base-z,z-tip);
      }
      if(z<w.rearZ-.42&&y>.36&&y<b.belt)
        return y-(b.belt-.235+.046*side*side);
      if(panels&&z>w.frontZ+.42&&y>.28&&y<b.belt)
        return y-(b.belt-.341+.071*side*side);
      return NaN;
    },.0032,.0044);
  }
}

// Longitudinal limits from the three fitted turntables, not the catalogue length.
const single:Record<string,[number,number,number,number]>={
  vortex_f27:[2.70,-2.70,.98,1.02],apex_sw08:[2.56,-2.56,.89,.94],kinetix_r33:[2.51,-2.51,.89,.96]
};
export function fitChampionship(spec:ScanSpec,parts:Parts,file:string){
  const layout=single[spec.id],w=spec.wheels;
  const simple=file!=='lod0';
  // Rounded carbon laminates with a swept leading edge in plan view.
  function blade(x:number,y:number,z:number,width:number,thickness:number,chord:number,sweep:number,pitch=0){
    const g=new RoundedBoxGeometry(width,thickness,chord,simple?1:3,thickness*.42);
    const p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      const t=p.getX(i)*2/width;
      p.setZ(i,p.getZ(i)-sweep*t*t);
    }
    g.computeVertexNormals();
    pieces.push(g.rotateX(pitch).translate(x,y,z));
  }
  const pieces:T.BufferGeometry[]=[];
  const accent=new Set<T.BufferGeometry>();
  function vane(x:number,y:number,z:number,front:boolean){
    const profile=new T.Shape();
    profile.moveTo(-.21,-.108);
    profile.lineTo(.205,-.108);
    profile.quadraticCurveTo(.263,-.108,.232,-.041);
    profile.lineTo(.122,.094);
    profile.quadraticCurveTo(.08,.15,-.039,.15);
    profile.lineTo(-.218,.15);
    profile.quadraticCurveTo(-.249,.14,-.234,.091);
    profile.closePath();
    const plate=new T.ExtrudeGeometry(profile,{depth:.011,bevelThickness:.003,bevelSize:.003,bevelSegments:1,curveSegments:simple?3:6})
      .scale(1,front?.72:1,1).translate(0,0,-.0055).rotateY(-Math.PI/2).translate(x,y,z);
    pieces.push(plate);accent.add(plate);
  }
  const box=(x:number,y:number,z:number,width:number,h:number,l:number,pitch=0)=>{
    pieces.push(new RoundedBoxGeometry(width,h,l,1,Math.min(h,width,l)*.22).rotateX(pitch).translate(x,y,z));
  };
  function arm(a:T.Vector3,b:T.Vector3,r:number){
    const dir=b.clone().sub(a),mid=a.clone().lerp(b,.5);
    const q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.clone().normalize());
    pieces.push(new T.CylinderGeometry(r,r,dir.length(),simple?5:9).applyQuaternion(q).translate(mid.x,mid.y,mid.z).toNonIndexed());
  }
  if(layout){
    const [nose,tail,half,top]=layout;
    // Remove the disconnected projection floor, filled suspension bays and
    // warped wing tips before installing the physical aero package.
    for(const g of Object.values(parts)){
      const p=g.attributes.position,ix=g.index;
      if(!ix)continue;
      const keep:number[]=[];
      for(let i=0;i<ix.count;i+=3){
        const a=ix.getX(i),b=ix.getX(i+1),c=ix.getX(i+2);
        const x=Math.abs(p.getX(a)+p.getX(b)+p.getX(c))/3;
        const y=(p.getY(a)+p.getY(b)+p.getY(c))/3,z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
        if(y<.137||z<tail+.86&&y>.515||z>nose-.705&&x>.138)continue;
        if(z<tail+.77&&x>.29)continue;
        if(z<tail+.58&&x>.181)continue;
        const front=Math.abs(z-w.frontZ)<.46,back=Math.abs(z-w.rearZ)<.45;
        if((front||back)&&x>(front?.205:.29)&&y<.69)continue;
        keep.push(a,b,c);
      }
      g.setIndex(keep);
    }
    const start=w.rearZ+.4,end=w.frontZ-.4;
    blade(0,.132,(start+end)/2,half*1.52,.052,end-start,.028);
    box(0,.352,tail+.462,.32,.24,.644,.04);
    blade(0,.189,tail+.594,.78,.046,.925,-.043,.126);
    for(let i=-2;i<=2;i++)box(i*.167,.194,tail+.383,.018,.169,.495,.114);
    blade(0,.132,nose-.205,2*half,.037,.355,.155,.081);
    blade(0,top-.116,tail+.308,1.05,.044,.348,.051,-.18);
    blade(0,top-.018,tail+.123,1.05,.025,.173,.028,-.45);
    for(const s of [-1,1]){
      vane(s*.523,top-.119,tail+.228,false);
      box(s*.112,(top-.116+.278)/2,tail+.409,.027,top-.34,.113,.27);
      vane(s*(half-.014),.2,nose-.42,true);
      box(s*.089,.211,nose-.262,.024,.165,.205,.235);
      for(let j=0;j<(simple?2:3);j++)blade(s*half*.562,.165+j*.049,nose-.333-j*.085,half*.84,.019,.164,.047,.25+j*.09);
      box(s*half*.757,.161,(start+end)/2,.019,.042,end-start);
      for(const front of [true,false]){
        const z=front?w.frontZ:w.rearZ,x=front?w.frontX:w.rearX;
        for(const h of [-.107,.108])for(const k of [-1,1]){
          arm(new T.Vector3(s*.127,w.centreY+h,z+k*.32),new T.Vector3(s*(x-.094),w.centreY+h*.69,z),.018);
        }
        arm(new T.Vector3(s*.13,w.centreY+.183,z+.055),new T.Vector3(s*(x-.09),w.centreY-.069,z),.014);
      }
    }
  }else{

    const [nose,tail,span,floor]=({
      vesper_51:[2.10,-2.10,.977,.067],vortex_gt42:[2.40,-2.4,.968,.077],
      transam_19:[2.34,-2.34,.892,.09],kronos_88:[2.12,-2.12,.855,.152],
      vortex_wrc05:[2.10,-2.10,.851,.14]
    } as Record<string,number[]>)[spec.id]??[];
    if(!nose)return;
    const rally=floor>.12;
    const length=w.frontZ-w.rearZ-2*w.tyreR-.14;
    for(const s of [-1,1]){
      const sill=spec.id==='transam_19'?.224:floor+.075;
      box(s*(span-.054),sill,(w.frontZ+w.rearZ)/2,.115,.038,length);
      if(!rally)box(s*(span-.015),sill+.031,w.rearZ+w.tyreR+.146,.024,.092,.173,.21);
      if(rally)for(const z of [w.frontZ,w.rearZ])box(s*(w.frontX+.017),.193,z-w.tyreR-.066,.248,.234,.022,-.13);
    }
    if(!rally){
      const classic=spec.id==='transam_19';
      blade(0,floor+.012,nose-.135,span*(classic?1.45:1.83),.028,.322,classic?.131:.207);
      if(!classic){
        blade(0,floor+.076,tail+.339,span*1.18,.036,.42,-.054,.147);
        for(let j=-3;j<=3;j++)box(j*.139,floor+.082,tail+.249,.014,.119,.328,.14);
      }
    }
  }
  // One indexed batch across all the carbon parts, including both axles.
  const pigment=new T.Color(Number(spec.accent??spec.paint)),carbon=new T.Color(0x191d23);
  for(const g of pieces){
    const rgb=accent.has(g)?pigment:carbon;
    const colors=new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
    for(let i=0;i<colors.count;i++)colors.setXYZ(i,rgb.r,rgb.g,rgb.b);
    g.setAttribute('color',colors);
  }
  const merged=mergeGeometries(pieces);
  if(!merged)throw Error('Invalid aero batch '+spec.id);
  merged.setIndex(Array.from({length:merged.attributes.position.count},(_,i)=>i));
  parts['gunmetal#aero']=merged;
}
