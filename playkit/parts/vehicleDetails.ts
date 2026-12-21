import * as T from 'three';

// Project mirrored lens pairs in model space before hinge transforms or damage.
// Map dimensions are metres. The caller supplies the measured light signature.
export function projectLens(g:T.BufferGeometry,start:number,width:number,height:number,center:(x:number)=>number){
  const p=g.attributes.position,uv=new T.BufferAttribute(new Float32Array(p.count*2),2);
  for(let i=0;i<p.count;i++){
    const x=Math.abs(p.getX(i));
    uv.setXY(i,(x-start)/width,.5+(p.getY(i)-center(x))/height);
  }
  g.setAttribute('uv',uv);
}

export function sweptRail(points:T.Vector3[],radius:number,lean=false){
  return new T.TubeGeometry(new T.CatmullRomCurve3(points),lean?8:16,radius,8,false);
}

export function rolledInlet(rx:number,ry:number,lip:number,depth:number,lean=false){
  const shape=new T.Shape(),hole=new T.Path();
  shape.absellipse(0,0,rx,ry,0,2*Math.PI,false,0);
  hole.absellipse(0,0,rx-lip,ry-lip,0,2*Math.PI,true,0);
  shape.holes.push(hole);
  const bevel=lip*.18;
  const rim=new T.ExtrudeGeometry(shape,{depth,curveSegments:lean?8:16,bevelThickness:bevel,bevelSize:bevel,bevelSegments:2});
  const throat=new T.CircleGeometry(1,lean?16:32).scale(rx-lip+bevel,ry-lip+bevel,1).translate(0,0,depth*.28);
  return {rim,throat};
}

// Profile coordinates are radius and distance outward along the exhaust axis.
export function rolledOutlet(radius:number,segments:number){
  const turn=(profile:number[][])=>new T.LatheGeometry(
    profile.map(([r,z])=>new T.Vector2(radius*r,z)),segments).rotateX(-Math.PI/2);
  return {
    metal:turn([[1,-.079],[1,-.004],[.984,-.001],[.94,0],[.88,-.001],[.86,-.004],[.86,-.012]]),
    bore:turn([[.86,-.012],[.84,-.034],[0,-.034]]),
  };
}

// Raised lettering shares the existing trim and chrome batches.
export function raisedPlate(label:string,alphabet:Record<string,string[]>,lean=false){
  const backing=new T.BoxGeometry(.49,.149,.018);
  const strokes:T.BufferGeometry[]=[];
  const pitch=.386/label.length;
  for(const [i,letter] of [...label].entries()){
    const rows=alphabet[letter];
    if(!rows)continue;
    for(const [row,bits] of rows.entries()){
      for(const match of bits.matchAll(/1+/g)){
        const x=(label.length/2-i-(match.index!+match[0].length/2)/6)*pitch;
        strokes.push(new T.BoxGeometry(pitch*match[0].length/6,.013,.004).translate(x,(3-row)*.0125,-.01));
      }
    }
  }
  for(const x of [-.22,.22])for(const y of [-.05,.05])
    strokes.push(new T.CylinderGeometry(.006,.006,.005,lean?6:10).rotateX(Math.PI/2).translate(x,y,-.01));
  return {backing,strokes};
}

// Build a curved lens with a raised perimeter and a separate gasket. Each
// station describes the measured surface in metres, from inner to outer tip.
export function fittedLens(side:number,face:number,steps:number,
  section:(u:number)=>{x:number,y:number,z:number,half:number,slope:number}){
  const strip=(profile:number[][])=>{
    const p:number[]=[],indices:number[]=[],n=profile.length;
    for(let i=0;i<=steps;i++){
      const u=.5-.5*Math.cos(Math.PI*i/steps);
      const {x,y,z,half,slope}=section(u);
      for(const [t,depth] of profile){
        const dy=t*half;
        p.push(side*x,y+dy,face*(z+depth+slope*dy));
      }
      if(!i)continue;
      for(let j=0;j<n-1;j++){
        const a=(i-1)*n+j,b=a+n;
        if(side===face)indices.push(a,b,b+1,a,b+1,a+1);
        else indices.push(a,b+1,b,a,a+1,b+1);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(p.length/3*2),2));
    g.setIndex(indices);g.computeVertexNormals();
    return g;
  };
  return {
    lens:strip([[-.87,.003],[-.77,.005],[0,.007],[.77,.005],[.87,.003]]),
    gasket:strip([[-1.04,-.018],[-1,.003],[-.92,.006],[-.84,.002],[.84,.002],[.92,.006],[1,.003],[1.04,-.018]])
  };
}
