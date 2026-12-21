import * as T from 'three';
import data from './cliffFilmData.json';
import {createCarState,stepChassisVertical} from './physics';
import {CARS} from './manufacturers';
import type {CarRig} from './car';

const V=T.Vector3, smooth=T.MathUtils.smoothstep;
// Great Lakes Cliff Raceway, samples 138–206, centre at the uphill hairpin.
// height2.u16 sampled on a 12 m grid, origin (-7248,-258), stored in decimetres.
export function cliffRun(scene:T.Scene, rigs:CarRig[], foliage:T.Texture, asphalt:T.Texture){
  const group=new T.Group();
  scene.add(group);
  const points=data.road.map(([x,y,z])=>new V(x,y,z));
  const path=new T.CatmullRomCurve3(points);
  path.arcLengthDivisions=3000;
  const len=path.getLength(), origin=path.getLengths(660)[330];
  path.updateArcLengths();
  const point=(s:number)=>path.getPointAt((origin+s)/len);
  const direction=(s:number)=>point(s+1).sub(point(s-1)).normalize();
  const side=(f:T.Vector3)=>new V(f.z,0,-f.x).normalize();
  function lane(s:number,offset=0,y=0){
    const p=point(s).addScaledVector(side(direction(s)),offset);
    p.y+=y;
    return p;
  }
  let seed=91;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const land=new T.TextureLoader().load(data.albedo);
  land.colorSpace=T.SRGBColorSpace;
  land.anisotropy=4;
  const ground=new T.PlaneGeometry(3072,3072,256,256).rotateX(-Math.PI/2);
  const attr=ground.attributes.position,colors:number[]=[];
  const near=new Map<number,number>();
  const key=(x:number,z:number)=>Math.round((x+7248)/12)+257*Math.round((z+258)/12);
  for(let s=-610;s<610;s+=2){
    const p=point(s);
    for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++){
      const id=key(p.x,p.z)+j+k*257;
      const old=near.get(id);
      near.set(id,Math.min(old??Infinity,p.y-.6));
    }
  }
  const trees=new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:foliage,side:T.DoubleSide,alphaTest:.38}),24000);
  let n=0;
  const m=new T.Object3D();
  for(let i=0;i<attr.count;i++){
    const x=attr.getX(i)-5712,z=attr.getZ(i)+1278;
    const y=Math.min(data.heights[i]/10,near.get(i)??Infinity);
    attr.setXYZ(i,x,y,z);
    const c=new T.Color(y>115?0xd5cbb3:y<5?0xfff1db:0xd2ddaf).multiplyScalar(.68+.43*rand());
    colors.push(c.r,c.g,c.b);
    if(y>6&&!near.has(i)&&Math.abs(x+5680)<810&&Math.abs(z-1600)<760&&rand()<.75&&n<24000){
      m.position.set(x+rand()*8,y+3,z+rand()*8);
      const size=8+rand()*14;
      m.scale.set(size*.82,size,1);
      for(let j=0;j<2;j++){
        m.rotation.y=j*Math.PI/2+.1; m.updateMatrix();trees.setMatrixAt(n++,m.matrix);
      }
    }
  }
  trees.count=n;
  ground.setAttribute('color',new T.Float32BufferAttribute(colors,3));ground.computeVertexNormals();
  const soil=new T.MeshStandardMaterial({vertexColors:true,map:land});
  soil.onBeforeCompile=shader=>{
    shader.uniforms.grit={value:asphalt};
    shader.fragmentShader='uniform sampler2D grit;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec3 turf=vec3(.09,.117,.032);
      float gritA=texture2D(grit,vMapUv*vec2(100.,100.)).r;
      float gritB=texture2D(grit,vMapUv*vec2(8.,8.)).r;
      diffuseColor.rgb=mix(turf,diffuseColor.rgb,.19)*(.23+gritA*gritB*1.5);
    `);
  };
  group.add(trees,new T.Mesh(ground,soil));
  const sky=new T.Mesh(new T.SphereGeometry(2400,48,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    vertexShader:'varying vec3 ray; void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 ray;
      void main(){
        vec3 d=normalize(ray);
        float h=clamp(d.y*2.4,0.,1.);
        float light=max(0.,dot(d,normalize(vec3(-.93,.23,-.29))));
        vec3 c=mix(vec3(1.65,1.14,.76),vec3(.12,.44,.92),pow(h,.48));
        c+=vec3(1.,.63,.21)*(pow(light,26.)*.8+pow(light,380.)*4.+smoothstep(.99989,.99994,light)*9.);
        gl_FragColor=vec4(c,1.);
      }`
  }));
  sky.position.set(-5712,80,1278);
  group.add(sky);
  const water=new T.Mesh(new T.PlaneGeometry(6000,6000),new T.MeshStandardMaterial({color:0x1a566e,roughness:.32,normalMap:asphalt,normalScale:new T.Vector2(.09,.09)}));
  water.rotation.x=-Math.PI/2;water.position.set(-5712,.5,1278);group.add(water);
  function ribbon(a:number,b:number,low:number,high:number,color:number,map?:T.Texture){
    const pos:number[]=[],uv:number[]=[],idx:number[]=[];
    for(let s=-600;s<=600;s+=2){
      const i=pos.length/3;
      for(const p of [lane(s,a,low),lane(s,b,high)])pos.push(...p.toArray());
      uv.push(0,s/1200,1,s/1200);
      if(i)idx.push(i-2,i,i+1,i+1,i-1,i-2);
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();
    group.add(new T.Mesh(geo,new T.MeshStandardMaterial({color,map:map??null,side:T.DoubleSide})));
  }
  ribbon(-5,5,0,0,0x444447,asphalt);
  const posts=new T.InstancedMesh(new T.BoxGeometry(.13,.84,.15),new T.MeshStandardMaterial({color:0x575754}),602);
  let post=0;
  for(const sign of [-1,1]){
    ribbon(sign*4.48,sign*4.61,.012,.012,0xfaf2df);
    ribbon(sign*5,sign*12,-.01,-3.6,0x4b4c27,asphalt);
    ribbon(sign*5.12,sign*5.12,.43,.73,0x575659);
    ribbon(sign*5.12,sign*5.23,.73,.73,0xdedbd2);
    for(let s=-600;s<=600;s+=4)posts.setMatrixAt(post++,new T.Matrix4().makeTranslation(...lane(s,sign*5.2,.34).toArray()));
  }
  group.add(posts);
  // Low-angle, car-centred sun frustum keeps the tire contact patch legible.
  const sun=scene.children.find(o=>o instanceof T.DirectionalLight) as T.DirectionalLight;
  group.add(sun.target);
  sun.shadow.mapSize.set(1536,1536);
  Object.assign(sun.shadow.camera,{left:-22,right:22,top:22,bottom:-22,near:1,far:160});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias=-.00015;
  sun.shadow.normalBias=.012;
  group.traverse(o=>{
    if(o instanceof T.Mesh&&o!==sky&&o!==water){
      o.receiveShadow=true;
      o.castShadow=o===trees||o===posts;
    }
  });
  for(const rig of rigs)rig.group.traverse(o=>{if(o instanceof T.Mesh)o.castShadow=true});
  const actors=rigs.map((rig,i)=>{
    if(i)rig.paint?.set({color:[0,0x164aaf,0xf2eee3,0x9c1712][i]});
    const shadow=new T.Mesh(new T.CircleGeometry(1,32),new T.MeshBasicMaterial({color:0x080706,transparent:true,opacity:.82}));
    shadow.geometry.rotateX(-Math.PI/2);shadow.scale.set(1.09,1,2.34);
    group.add(shadow);
    return {rig,shadow,state:createCarState()};
  });
  // Continuous distance through the apex. Entry braking and exit throttle drive load transfer.
  function distance(t:number){
    const a=Math.abs(t),r=Math.max(0,a-2.6);
    return Math.sign(t)*(19*a+2.1*Math.min(r,5)**2+21*Math.max(0,r-5));
  }
  const smokeCanvas=document.createElement('canvas');smokeCanvas.width=smokeCanvas.height=96;
  const ctx=smokeCanvas.getContext('2d')!,g=ctx.createRadialGradient(48,48,0,48,48,48);
  g.addColorStop(0,'#fff');g.addColorStop(1,'#ffffff00');ctx.fillStyle=g;ctx.fillRect(0,0,96,96);
  const mist=new T.CanvasTexture(smokeCanvas);
  const smoke=Array.from({length:64},()=>{
    const cloud=new T.Sprite(new T.SpriteMaterial({map:mist,depthWrite:false,transparent:true}));
    group.add(cloud);return cloud;
  });
  function pose(t:number,i:number){
    const s=distance(t)-[0,13,24,37][i];
    const f=direction(s),l=side(f);
    const angle=direction(s-6).cross(direction(s+6)).y/12;
    const slide=smooth(s,-54,-12)*(1-smooth(s,12,56));
    const offset=(i?Math.sin(i*2+t*.58)*1.9:1.25*Math.cos(s*.031));
    const p=lane(s,offset);
    return {s,f,l,p,angle,slide,yaw:Math.atan2(f.x,f.z)-slide*(i?.16:.47)};
  }
  const tracks=[-1,1].map(sign=>{
    const vertices:number[]=[],indices:number[]=[];
    for(let i=0;i<=210;i++){
      const {p,yaw,f}=pose(-2.5+i/42,0);
      const axle=new V(Math.cos(yaw),0,-Math.sin(yaw));
      for(const width of [-.115,.115]){
        const q=p.clone().addScaledVector(axle,sign*.84+width)
          .addScaledVector(new V(Math.sin(yaw),0,Math.cos(yaw)),-1.36);
        q.y+=.029+q.clone().sub(p).dot(f)*f.y;
        vertices.push(...q.toArray());
      }
      const j=i*2;
      if(j)indices.push(j-2,j,j+1,j+1,j-1,j-2);
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geo.setIndex(indices);
    group.add(new T.Mesh(geo,new T.MeshBasicMaterial({color:0x101010,transparent:true,opacity:.55,side:T.DoubleSide})));
    return geo;
  });
  function update(time:number,dt:number){
    const t=time-20;
    for(const geo of tracks)geo.setDrawRange(0,6*Math.floor(T.MathUtils.clamp((t+2.5)*42,0,210)));
    const centre=pose(t,0).p;
    sun.castShadow=true;
    sun.target.position.copy(centre);
    sun.position.copy(centre).add(new V(-65,31,-20));
    const speed=(distance(t+.01)-distance(t-.01))*50;
    const accel=(distance(t+.05)+distance(t-.05)-2*distance(t))/.0025;
    actors.forEach(({rig,shadow,state},i)=>{
      const {p,f,angle,yaw,slide}=pose(t,i);
      const grade=Math.asin(f.y);
      state.pos.copy(p);state.speedMps=speed;state.surface='asphalt';state.wheelSpin+=speed*dt/.35;
      const fx=Math.sin(yaw),fz=Math.cos(yaw);
      const count=Math.max(1,Math.ceil(dt*90));
      for(let k=0;k<count;k++)stepChassisVertical(state,CARS.kestrel,Math.max(.0001,dt/count),accel,
        T.MathUtils.clamp(angle*speed*speed,-13,13),0,fx,fz,fz,-fx,
        (x,z)=>p.y+((x-p.x)*f.x+(z-p.z)*f.z)*f.y,[]);
      rig.group.position.copy(p);rig.group.position.y+=.018;
      rig.group.rotation.set(-grade+state.pitch,yaw,state.roll,'YXZ');
      shadow.position.copy(p);shadow.position.y+=.024;
      shadow.rotation.set(-grade,yaw,0,'YXZ');
      rig.update(speed,angle*2.75+slide*(i?.14:.38),dt,true,Math.max(0,-accel/5),0,state.wheelCompression);
    });
    smoke.forEach((cloud,i)=>{
      const age=(i/64+time*.7)%1;
      const {p,l,f,slide}=pose(t-age*1.4,0);
      cloud.position.copy(p).addScaledVector(l,(i%2?1:-1)*(.84+age)).addScaledVector(f,-1.6);
      cloud.position.y+=.23+age*1.5;
      cloud.scale.setScalar(.75+age*4);
      cloud.material.opacity=.32*slide*(1-age);
    });
  }
  return {group,update,pose,mist,land};
}

