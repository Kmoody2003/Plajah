import {hoodDuct} from '../../../playkit/parts/hoodDuct';
import {hemPanel} from '../../../playkit/parts/hemPanel';
import {pressPanelJoint} from '../../../playkit/parts/pressPanelJoint';
import {grilleInsert} from '../../../playkit/parts/grilleInsert';
import * as T from 'three';
import {fittedLens} from '../../../playkit/parts/vehicleDetails';

type Parts=Record<string,T.BufferGeometry>;
const smooth=T.MathUtils.smoothstep;
function lamp(rear:boolean,u:number){
  const x=rear ? .319+.449*u : .452+.368*u;
  const y=rear ? .867+.006*u : .625+.045*u+.014*u*u;
  const half=(rear ? .031 : .055)*Math.pow(Math.max(0,1-(2*u-1)**6),.49)*(1-.24*u);
  const z=rear ? 2.301-.149*u-.065*u**9 : 2.224-.252*u-.074*u**5;
  return {x,y,z,half,slope:rear ? -.24 : -.22};
}

// The scanned lights are ragged material islands. Form continuous painted
// sockets beneath both lenses, retaining the original boot/bonnet split.
export function fitSovereignPanels(parts:Parts,file:string){
  for(const key of ['head','tail','trunk_tail']){
    if(!parts[key])continue;
    parts[(key==='trunk_tail'?'trunk_':'')+'paint#'+key]=parts[key];
    delete parts[key];
  }
  const normal=new T.Vector3(),original=new T.Vector3();
  for(const g of Object.values(parts)){
    const p=g.attributes.position,n=g.attributes.normal;
    for(let i=0;i<p.count;i++){
      const x=Math.abs(p.getX(i)),y=p.getY(i),z=p.getZ(i);
      // Continue the stamped bumper across the former lower emblem recess.
      if(x<.19&&y>.748&&y<.9&&z< -2.29){
        const w=(1-smooth(x,.063,.19))*smooth(y,.748,.782)*(1-smooth(y,.855,.90));
        const h=y-.82;
        p.setZ(i,T.MathUtils.lerp(z,-2.355+.55*h+.34*x*x,w));
        normal.set(.68*p.getX(i),.55,-1).normalize();
        original.fromBufferAttribute(n,i).lerp(normal,w).normalize();
        n.setXYZ(i,original.x,original.y,original.z);
      }
      if(x<.26||x>.88||Math.abs(z)<1.74||y<.51||y>1)continue;
      const rear=z<0,u=rear?(x-.319)/.449:(x-.452)/.368;
      if(u<(rear?-.13:-.08)||u>(rear?1.12:1.08))continue;
      const {y:cy,half,z:depth,slope}=lamp(rear,u);
      const margin=Math.abs(y-cy)-half;
      if(margin>.065)continue;
      const dz=depth+slope*(y-cy)-Math.abs(z);
      const weight=rear
        ? (1-smooth(margin,.009,.065))*smooth(u,-.13,-.015)*(1-smooth(u,1,1.12))*(1-smooth(Math.abs(dz),.072,.125))
        : (1-smooth(margin,.001,.038))*smooth(u,-.075,0)*(1-smooth(u,1,1.065))*(1-smooth(Math.abs(dz),.055,.095));
      p.setZ(i,z+Math.sign(z)*weight*(dz-.014*(1-smooth(margin,-.021,.003))));
      // The old scan still has lamp creases in the normals outside the new
      // gasket. Follow the tangent of the stamped quarter panel on both sides.
      const dzdu=rear ? -.149-.585*u**8 : -.252-.37*u**4;
      const dydu=rear ? .006 : .045+.028*u;
      const gradient=(dzdu-slope*dydu)/(rear ? .449 : .368);
      normal.set(-Math.sign(p.getX(i))*gradient,-slope,Math.sign(z)).normalize();
      original.fromBufferAttribute(n,i);
      const blend=(1-smooth(margin,.005,.065))*smooth(u,-.08,.05)*(1-smooth(u,.94,1.08))
        *(1-smooth(Math.abs(dz),.043,.086))*smooth(original.dot(normal),-.1,.35);
      // Let the upper shoulder roll back into the hood instead of leaving
      // a second specular ridge parallel to the top of the lamp.
      const shoulder=rear ? 1 : 1-.74*smooth(y-cy,0,.047);
      original.lerp(normal,rear?Math.max(blend,weight):blend*shoulder).normalize();
      n.setXYZ(i,original.x,original.y,original.z);
    }

  }
  fitGrille(parts,file);
  // The original upward-facing cut excluded the vertical walls of the vents.
  for(const [name,destination,vent,returnFace] of [
    // The scan's upward-normal filter left the underside of the ducktail
    // attached to the body. Carry the complete lip with the hinged skin.
    ['paint','trunk_paint#return',false,true],
    ['paint#tail','trunk_paint#socket',false,true],
    ['trim','trunk_paint#badgeBase',false,true],
    ['paint','hood_paint#vent',true],['trim','hood_trim#vent',true],
    ['trim','paint#deck',false],['trunk_trim','trunk_paint#deck',false],
  ] as const){
    const g=parts[name];
    if(!g?.index)continue;
    const p=g.attributes.position,idx=g.index.array;
    const fixed:number[]=[],moving:number[]=[];
    for(let i=0;i<idx.length;i+=3){
      const a=idx[i],b=idx[i+1],c=idx[i+2];
      const match=returnFace
        ? [a,b,c].every(j=>p.getZ(j)<-1.845&&p.getY(j)>=.8985&&Math.abs(p.getX(j))<.6631)
          &&[a,b,c].some(j=>p.getY(j)>.901&&Math.abs(p.getX(j))<.659)
        : [a,b,c].every(j=>vent
        ? Math.abs(p.getX(j))<.57&&p.getY(j)>.73&&p.getZ(j)>1.2&&p.getZ(j)<2.07
        : Math.abs(p.getX(j))<.115&&p.getY(j)>.74&&p.getY(j)<1.01&&p.getZ(j)<-2.26);
      (match?moving:fixed).push(a,b,c);
    }
    if(!moving.length)continue;
    const patch=new T.BufferGeometry();
    const vertices=[...new Set(moving)],lookup=new Map(vertices.map((v,i)=>[v,i]));
    for(const [k,attr] of Object.entries(g.attributes)){
      const data=new T.Float32BufferAttribute(new Float32Array(vertices.length*attr.itemSize),attr.itemSize);
      vertices.forEach((v,i)=>data.copyAt(i,attr as T.BufferAttribute,v));
      patch.setAttribute(k,data);
    }
    patch.setIndex(moving.map(i=>lookup.get(i)!));
    parts[destination]=patch;
    g.setIndex(fixed);
  }
  fitDucts(parts,file);
  const hood=Object.entries(parts).filter(([k])=>k.startsWith('hood_paint')).map(([,g])=>g);
  const hem=hemPanel(hood,hoodInset,.00025);
  if(hem)parts['hood_paint#hem']=hem;
  const deck=Object.entries(parts).filter(([k])=>k.startsWith('trunk_paint')).map(([,g])=>g);
  const fold=hemPanel(deck,({x,y,z})=>new T.Vector3(
    -Math.sign(x)*smooth(Math.abs(x),.634,.659),
    1-smooth(y,.901,.934),-smooth(z,-1.87,-1.841)
  ).clampLength(0,1).multiplyScalar(.0034),.00045,({z})=>{
    const roll=smooth(-z,2.08,2.235);
    return new T.Vector3(0,roll-1,roll).normalize();
  });
  if(fold)parts['trunk_paint#hem']=fold;
  for(const key of ['paint','paint#tail','paint#deck']){
    if(parts[key])pressPanelJoint(parts[key],(_x,y,z)=>z> -1.43?NaN:y-.784+.183*smooth(z,-2.04,-1.61));
  }
  for(const rear of [false,true])for(const side of [-1,1]){
    const id=rear?'tail':'head';
    const {lens,gasket}=fittedLens(side,rear?-1:1,file==='lod0'?52:file==='lod1'?32:18,u=>lamp(rear,u));
    parts[id+'#'+side]=lens;
    parts['seal#'+id+side]=gasket;
  }
}

// The four cut planes and the low nose corners follow the original hood cut.
function hoodInset({x,y,z}:T.Vector3){
  const side=smooth(Math.abs(x),.59,.619);
  const nose=Math.max(smooth(z,2.15,2.179),(1-smooth(y,.701,.723))*smooth(z,2.02,2.08));
  const back=1-smooth(z,.971,1);
  return new T.Vector3(-Math.sign(x)*side,0,back-nose).clampLength(0,1).multiplyScalar(.00145);
}

function fitGrille(parts:Parts,file:string){
  const depth=(x:number,y:number)=>2.306-.35*x*x-.063*(y-.55);
  for(const g of Object.values(parts)){
    const p=g.attributes.position,n=g.attributes.normal;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      // A continuous stamped brow from the moving hood to the fixed grille.
      // Fade out before the headlamp buckets and below the rolled leading edge.
      if(z>2.06&&y>.642&&Math.abs(x)<.45&&n.getY(i)>.05){
        const d=z-2.18;
        const w=smooth(z,2.06,2.164)*(1-smooth(Math.abs(x),.31,.45))*smooth(y,.64,.656);
        const surface=.743-.22*x*x-.555*d-.78*d*d;
        p.setY(i,T.MathUtils.lerp(y,surface,w));
        const normal=new T.Vector3(.44*x,1,.555+1.56*d).normalize();
        normal.lerp(new T.Vector3().fromBufferAttribute(n,i),1-w).normalize();
        n.setXYZ(i,normal.x,normal.y,normal.z);
      }
      if(z<2.16||y<.435||y>.675||Math.abs(x)>.45)continue;
      const edge=.416-.064*smooth(Math.abs(y-.55),.025,.094);
      const k=smooth(y,.438,.476)*(1-smooth(y,.625,.65))*(1-smooth(Math.abs(x),edge-.025,edge+.017));
      p.setZ(i,z+k*Math.min(0,depth(x,y)-.096-z));
      // Follow the lower rolled edge without flattening the bumper corners.
      if(y<.48&&n.getZ(i)>.25){
        const w=smooth(y,.376,.431)*(1-smooth(y,.452,.479))*(1-smooth(Math.abs(x),.335,.425));
        const roll=new T.Vector3(.67*x,.26+12*(y-.422),1).normalize();
        roll.lerp(new T.Vector3().fromBufferAttribute(n,i),1-w).normalize();
        n.setXYZ(i,roll.x,roll.y,roll.z);
      }
    }
  }
  const insert=grilleInsert([[.451,.326],[.455,.355],[.469,.381],[.504,.412],[.529,.423],[.561,.421],[.617,.393],[.635,.377],[.647,.352],[.65,.335]],depth,file==='lod0'?0:file==='lod1'?1:2);
  parts['seal#grille']=insert.back;
  parts['chrome#grille']=insert.rim;
  parts['gunmetal#grille']=insert.slats;
  for(const s of [-1,1]){
    // Inboard ends meet the diagonal duct wall. Outboard ends sit behind
    // the painted lip. The cross section pitches down towards the road.
    for(let i=0;i<4;i++){
      const a=.565-.016*i,b=.787;
      const vane=new T.BoxGeometry(b-a,.009,.044,5).rotateX(.22);
      const p=vane.attributes.position;
      for(let j=0;j<p.count;j++){
        const x=s*p.getX(j)+(a+b)/2;
        p.setXYZ(j,s*x,p.getY(j)+.273+.043*i+.10*(x-.65),p.getZ(j)+2.134-.71*(x-.65));
      }
      vane.computeVertexNormals();
      parts['gunmetal#duct'+s+'-'+i]=vane;
    }
    const mark=(a:number,b:number,y:number,Y:number)=>{
      const len=Math.hypot(b-a,Y-y);
      return new T.BoxGeometry(.012,len,.012).rotateZ(-Math.atan2(s*(b-a),Y-y)).translate(s*(a+b)/2,(y+Y)/2,2.298);
    };
    parts['chrome#badge'+s]=mark(0,.052,.498,.607);
    parts['chrome#wing'+s]=mark(.052,0,.607,.58);
    // Single die-cast emblem attached to the moving deck lid.
    for(const [piece,a,b,y,Y] of [['badge',0,.052,.498,.607],['wing',.052,0,.607,.58]] as const){
      parts['trunk_chrome#'+piece+s]=mark(a,b,y,Y)
        .translate(0,-.55,-2.298).scale(.68,.58,1).translate(0,.961,-2.333);
    }
  }
}

// The scan divides the intake rims between painted and textured triangles.
// Form the wells before folding the hood so their returns move with it.
function fitDucts(parts:Parts,file:string){
  for(const key of Object.keys(parts)){
    if(!key.startsWith('hood_trim'))continue;
    parts[key.replace('hood_trim','hood_paint#ductSkin')]=parts[key];
    delete parts[key];
  }
  for(const front of [false,true]){
    const cx=front ? .338:.356,cz=front?1.906:1.576;
    const width=front ? .259:.273,length=front ? .108:.115;
    const surface=(x:number,z:number)=>(front ? .831:.909)-(z-cz)*(front ? .31:.18)-(Math.abs(x)-cx)*.127;
    for(const [name,g] of Object.entries(parts)){
      if(!name.startsWith('hood_paint'))continue;
      const p=g.attributes.position,n=g.attributes.normal;
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
        const dx=Math.abs(Math.abs(x)-cx)-width/2+.022,dz=Math.abs(z-cz)-length/2+.022;
        const d=Math.hypot(Math.max(dx,0),Math.max(dz,0))+Math.min(0,Math.max(dx,dz))-.022;
        if(d>.052)continue;
        const t=1-smooth(d,.002,.052),depth=.039*(1-smooth(d,-.021,.002));
        p.setY(i,T.MathUtils.lerp(y,surface(x,z)-depth,t));
        const normal=new T.Vector3(Math.sign(x)*.127,1,front ? .31:.18).normalize();
        normal.lerp(new T.Vector3().fromBufferAttribute(n,i),1-t).normalize();
        n.setXYZ(i,normal.x,normal.y,normal.z);
      }
    }
    for(const side of [-1,1]){
      const {frame,slats}=hoodDuct(width,length,file!=='lod0');
      for(const geom of [frame,slats]){
        geom.translate(side*cx,0,cz);
        const p=geom.attributes.position;
        for(let i=0;i<p.count;i++)p.setY(i,p.getY(i)+surface(p.getX(i),p.getZ(i)));
        geom.computeVertexNormals();
      }
      parts['hood_seal#duct'+front+side]=frame;
      parts['hood_gunmetal#duct'+front+side]=slats;
    }
  }
}
