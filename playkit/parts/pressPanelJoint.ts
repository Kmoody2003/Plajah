import * as T from 'three';

// Split only triangles crossed by the joint. Interpolate the source UVs at
// each shoulder and fold the narrow centre strip into the body.
export function pressPanelJoint(g:T.BufferGeometry,distance:(x:number,y:number,z:number)=>number,
  width=.0036,depth=.006){
  if(!g.index)return;
  const p=g.attributes.position,idx=g.index.array;
  const d=new Float32Array(p.count);
  for(let i=0;i<p.count;i++)d[i]=distance(p.getX(i),p.getY(i),p.getZ(i));
  const h=width/2,levels=[-h,-h*.58,h*.58,h];
  const out:number[]=[],attrs=Object.entries(g.attributes);
  type Point={a:number,b:number,t:number,v:number,wall:boolean};
  const extra:Point[]=[];
  const fraction=(v:number)=>1-T.MathUtils.smoothstep(Math.abs(v),h*.58,h);
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    if(!Number.isFinite(d[a]+d[b]+d[c])||Math.min(d[a],d[b],d[c])>=h||Math.max(d[a],d[b],d[c])<=-h){out.push(a,b,c);continue}
    const tri=[a,b,c];
    for(let k=0;k<=levels.length;k++){
      const lo=levels[k-1]??-Infinity,hi=levels[k]??Infinity;
      const face:number[]=[];
      for(let j=0;j<3;j++){
        const u=tri[j],v=tri[(j+1)%3],x=d[u],y=d[v];
        if(x>=lo&&x<=hi)face.push(u);
        for(const cut of x<y?[lo,hi]:[hi,lo]){
          if(cut<=Math.min(x,y)||cut>=Math.max(x,y))continue;
          face.push(p.count+extra.length);
          extra.push({a:u,b:v,t:(cut-x)/(y-x),v:cut,wall:k===1||k===3});
        }
      }
      for(let j=2;j<face.length;j++)out.push(face[0],face[j-1],face[j]);
    }
  }
  if(!extra.length)return;
  for(const [key,attr] of attrs){
    const size=attr.itemSize,data=new Float32Array((p.count+extra.length)*size);
    data.set(attr.array);
    extra.forEach(({a,b,t},i)=>{
      for(let j=0;j<size;j++)data[(p.count+i)*size+j]=T.MathUtils.lerp(attr.array[a*size+j],attr.array[b*size+j],t);
    });
    g.setAttribute(key,new T.BufferAttribute(data,size));
  }
  const pos=g.attributes.position,normal=g.attributes.normal;
  const v=new T.Vector3(),axis=new T.Vector3();
  for(let i=0;i<pos.count;i++){
    const f=fraction(i<p.count?d[i]:extra[i-p.count].v);
    if(!f)continue;
    v.fromBufferAttribute(pos,i).addScaledVector(axis.fromBufferAttribute(normal,i).normalize(),-depth*f);
    pos.setXYZ(i,v.x,v.y,v.z);
  }
  g.setIndex(out);
  // Give the folded walls their own face normals while keeping the original
  // smooth clearcoat normals on the two outer panels.
  const ab=new T.Vector3(),ac=new T.Vector3();
  for(let i=0;i<out.length;i+=3){
    const a=out[i],b=out[i+1],c=out[i+2];
    if(!extra[a-p.count]?.wall&&!extra[b-p.count]?.wall&&!extra[c-p.count]?.wall)continue;
    v.fromBufferAttribute(pos,a);
    ab.fromBufferAttribute(pos,b).sub(v).cross(ac.fromBufferAttribute(pos,c).sub(v)).normalize();
    for(const j of [a,b,c])if(extra[j-p.count]?.wall&&ab.lengthSq())normal.setXYZ(j,ab.x,ab.y,ab.z);
  }
}

