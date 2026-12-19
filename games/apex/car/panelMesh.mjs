// Indexed shell writer for the fleet cutter.
export function panelMesh(){
  const bins=new Map();
  function emit(name,poly){
    if(poly.length<3)return;
    if(!bins.has(name))bins.set(name,{name,ids:new Map(),pos:[],normal:[],uv:[],indices:[]});
    const b=bins.get(name);
    const ids=poly.map(v=>{
      if(!b.ids.has(v)){
        b.ids.set(v,b.pos.length/3);
        const [x,y,z,u,w,i,j,k]=v.a,l=Math.hypot(i,j,k)||1;
        b.pos.push(x,y,z);b.uv.push(u,w);b.normal.push(i/l,j/l,k/l);
      }
      return b.ids.get(v);
    });
    for(let j=2;j<ids.length;j++)b.indices.push(ids[0],ids[j-1],ids[j]);
  }
  // Rolled rubber edge and inward return, in the moving panel's frame.
  function reveal(name,a,b){
    const [x,y,z,,,i,j,k]=a.a;
    const d=b.a.map((v,t)=>v-a.a[t]);
    const tangent=[j*d[2]-k*d[1],k*d[0]-i*d[2],i*d[1]-j*d[0]];
    const l=Math.hypot(...tangent);
    if(l<1e-7)return;
    function offset(v,w,h){
      const p=v.a.slice();
      for(let t=0;t<3;t++)p[t]+=h*p[t+5]+w*tangent[t]/l;
      return {a:p};
    }
    const key=name+'_seal';
    emit(key,[offset(a,-0.002,0.0012),offset(b,-0.002,0.0012),offset(b,0.002,0.0012),offset(a,0.002,0.0012)]);
    emit(key,[a,b,offset(b,0,-0.018),offset(a,0,-0.018)]);
  }
  return {bins,emit,reveal};
}
