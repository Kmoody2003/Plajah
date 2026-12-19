export interface FitOverlay {
  overlap:string;
  missing:string;
  excess:string;
  worstBand:number;
  missingCount:number;
  excessCount:number;
}

// Encode horizontal runs instead of storing or shipping source pixels. Coordinates are
// generated exclusively from the normalized 96 x 192 grid used by the silhouette score.
export function outlineDifference(ref:Uint8Array,render:Uint8Array):FitOverlay {
  if(ref.length!==96*192 || render.length!==ref.length) throw Error('Invalid silhouette grid');
  const paths=['','','',''];
  const bands=new Uint32Array(8);
  let missingCount=0,excessCount=0;
  for(let y=0;y<192;y++){
    let previous=0, start=0;
    for(let x=0;x<=96;x++){
      const p=y*96+x;
      const kind=x===96?0:(ref[p]?1:0)+(render[p]?2:0);
      if(kind===1) missingCount++;
      if(kind===2) excessCount++;
      if(kind===1||kind===2) bands[Math.floor(y/24)]++;
      if(previous!==kind){
        if(previous) paths[previous]+='M'+start+' '+y+'h'+(x-start)+'v1H'+start+'Z';
        start=x; previous=kind;
      }
    }
  }
  const peak=Math.max(...bands);
  return {overlap:paths[3],missing:paths[1],excess:paths[2],worstBand:peak?bands.indexOf(peak):-1,missingCount,excessCount};
}
