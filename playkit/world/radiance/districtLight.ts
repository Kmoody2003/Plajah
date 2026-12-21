import { localBands, newLocalSample, type LayeredProbeGrid, type RGB } from './localRadiance';
import type { StreetBounce } from '../../lighting/streetBounce';

/** Evaluate the grid with live daylight, then fill only the uncovered fraction
 * with street illumination. localBands already includes its edge fade. */
export class DistrictLight {
  readonly bands = new Float32Array(9);
  private readonly scratch = newLocalSample();
  private readonly sky: RGB = [1,1,1];
  private readonly sun: RGB = [0,0,0];
  private readonly options = {};
  sample(grid: LayeredProbeGrid, x:number, y:number, z:number, daylight:number, street:Float32Array) {
    this.sun.fill(Number.isFinite(daylight) ? Math.max(0,Math.min(1,daylight)) : 0);
    const {weight} = localBands(grid,x,y,z,this.sky,this.sun,this.options,this.bands,this.scratch);
    for (let i=0;i<9;i++) this.bands[i] += (street[i]-1)*(1-weight);
    return this.bands;
  }
}

/** Subtle relative contrast for ground-level vegetation. Subtract the common
 * street light at the camera so uniform lighting is never applied twice. */
export class GroveLight {
  private readonly center = new Float32Array(9);
  private readonly local = new Float32Array(9);
  private grid?: StreetBounce;
  private sun = 0;
  begin(grid: StreetBounce | undefined, x:number, z:number, daylight:number) {
    this.sun = Math.max(0,Math.min(1,daylight));
    this.grid = grid && grid.sample(x,z,this.sun,this.center) ? grid : undefined;
  }
  factor(x:number,z:number,distanceSquared:number) {
    if (!this.grid || distanceSquared >= 14400 || !this.grid.sample(x,z,this.sun,this.local)) return 1;
    // Use sky and horizon, with lower sensitivity to coloured ground bounce.
    const delta = (this.local[1]-this.center[1])*.55 + (this.local[7]-this.center[7])*.45;
    return 1 + Math.min(.09,Math.max(-.16,delta*.35))*Math.min(1,(14400-distanceSquared)/8000);
  }
}
