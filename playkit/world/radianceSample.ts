import { evaluateSH9, type SH9Coeffs } from '../../services/gamestudio/compiler/lightBaker';

type RGB = [number, number, number];
interface Source {
  sampleSH(x: number, y: number, z: number, sky: RGB, sun: RGB, out: SH9Coeffs): SH9Coeffs;
}

/** One exact focus sample per view. Sources are immutable baked grids.
 * Call invalidate after updating a grid in place. No direction quantization.
 */
export class RadianceSample {
  private source?: Source;
  private key = new Float64Array(9);
  private sh = Array.from({ length: 9 }, () => [0, 0, 0]) as SH9Coeffs;
  invalidate(): void { this.source = undefined; }

  update(grid: Source, x: number, y: number, z: number, sky: RGB, sun: RGB): void {
    const k = this.key;
    if (grid === this.source && x === k[0] && y === k[1] && z === k[2] &&
        sky[0] === k[3] && sky[1] === k[4] && sky[2] === k[5] &&
        sun[0] === k[6] && sun[1] === k[7] && sun[2] === k[8]) return;
    grid.sampleSH(x, y, z, sky, sun, this.sh);
    k[0] = x; k[1] = y; k[2] = z;
    k.set(sky, 3); k.set(sun, 6);
    this.source = grid;
  }

  irradiance(normal: RGB) {
    if (!this.source) throw new Error('RadianceSample needs a grid sample');
    return evaluateSH9(this.sh, normal);
  }
}
