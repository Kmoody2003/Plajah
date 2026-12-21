// Alternate index stream for Playkit's two-row, three-column arched sprays.
// Keep every plane, UV corner and baked vertex attribute. Unknown layouts stay full.
export function flattenFronds(position: ArrayLike<number>, index: ArrayLike<number>) {
  if (!position.length || position.length % 18 || index.length !== position.length / 18 * 12) return;
  const expected = [0,3,1,1,3,4,1,4,2,2,4,5];
  const flat = new Uint32Array(index.length / 2);
  let error = 0;
  for (let base = 0; base < flat.length; base += 6) {
    for (let j = 0; j < 12; j++) if (index[base*2+j] !== base+expected[j]) return;
    for (let row = 0; row < 2; row++) {
      const p = base*3 + row*9;
      let d2 = 0;
      for (let axis = 0; axis < 3; axis++) {
        const i = p+axis;
        const d = position[i+3] - (position[i]+position[i+6])*.5;
        d2 += d*d;
      }
      error = Math.max(error, Math.sqrt(d2));
    }
    flat.set([base,base+3,base+2,base+2,base+3,base+5],base);
  }
  return Number.isFinite(error) ? {index:flat,error} : undefined;
}

// Horizontal distance errs toward more detail when the camera is high.
// Hysteresis keeps a steady cut through small camera movements.
export function useFlatFronds(distance:number, height:number, error:number, focalPx:number, wasFlat:boolean) {
  if (distance < 42 || !(focalPx > 0)) return false;
  return error*height*focalPx < (wasFlat ? 3.6 : 2.6)*Math.max(1,distance-height*.45);
}
