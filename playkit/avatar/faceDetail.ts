// Estimate high-frequency relief from the de-lit face. This is not measured displacement.
// Alpha gating and bounded residuals avoid engraving silhouettes, brows or strong shadows.
export function faceDetail(rgba: Uint8ClampedArray,width:number,height:number) {
  if (width*height*4!==rgba.length || width<1 || height<1) throw Error('Invalid face dimensions');
  const size=width*height;
  const lum=new Float32Array(size), heightField=new Float32Array(size);
  for(let i=0;i<size;i++) lum[i]=0.299*rgba[i*4]+0.587*rgba[i*4+1]+0.114*rgba[i*4+2];
  const r=Math.max(1,Math.round(width/512));
  for(let y=r;y<height-r;y++) for(let x=r;x<width-r;x++) {
    const i=y*width+x, dy=r*width;
    if(rgba[4*i+3]<235 || lum[i]<24 || lum[i]>235) continue;
    const avg=(lum[i-r]+lum[i+r]+lum[i-dy]+lum[i+dy])*0.25;
    const residual=lum[i]-avg;
    const gate=Math.max(0,1-Math.abs(residual)/20);
    heightField[i]=residual*gate/12;
  }
  const map=new Uint8ClampedArray(size*4), normals=new Uint8ClampedArray(size*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const i=y*width+x, p=4*i;
    const dx=x && x<width-1 ? (heightField[i-1]-heightField[i+1])*0.45 : 0;
    const dy=y && y<height-1 ? (heightField[i+width]-heightField[i-width])*0.45 : 0;
    const scale=127/Math.sqrt(1+dx*dx+dy*dy);
    normals[p]=128+dx*scale; normals[p+1]=128+dy*scale; normals[p+2]=128+scale; normals[p+3]=255;
    map[p]=map[p+1]=map[p+2]=128+heightField[i]*220; map[p+3]=255;
  }
  return {map,normals};
}
