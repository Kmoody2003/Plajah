// Quiet Places — the twelve landscapes, as data. PURE: the bake (scripts/landscapes/bake.ts) reads the ground, sun and
// planting from here, and the renderer (engine/landscape/landscape.ts) reads the light, water, air and camera.
//
// The world: x right, y up, the camera near the origin looking toward -z. `d` is the distance ahead (-z), in metres.
import type { FluxLandscapeId } from '../../../../services/fabula/fluxLandscapeCatalog';

export type SkyName = 'clear' | 'golden' | 'sunrise' | 'sunset' | 'overcast' | 'moon' | 'aurora';
/** The panoramas (cut at their horizon): where the sun is across and up (degrees), how many times the width goes round, and
 *  how much smaller than life the height is drawn. The two together keep the clouds' shapes and use the picture's sharpness. */
export const SKIES: Record<SkyName, { u: number; el: number; turns: number; mag: number }> = {
  clear: { u: .524, el: 34.6, turns: 1.75, mag: 1.5 }, golden: { u: .51, el: 9, turns: 2.2, mag: 1 }, sunrise: { u: .521, el: 3.4, turns: 1.9, mag: 1.6 },
  sunset: { u: .506, el: 7, turns: 2.2, mag: 1 }, overcast: { u: .631, el: 50, turns: 2.1, mag: 1 }, moon: { u: .64, el: 34, turns: 1.8, mag: 1.8 }, aurora: { u: .5, el: 20, turns: 1.8, mag: 1.8 },
};
export const TREES = ['fir', 'spruce', 'birch', 'oak'] as const;
export type RGB = [number, number, number];

export interface Landscape {
  id: FluxLandscapeId;
  sky: SkyName;
  /** Degrees: to the right of straight ahead, above the horizon. */
  sun: { az: number; el: number; color: RGB };
  /** Light from the whole sky, from above and from the ground. */
  ambient: { up: RGB; down: RGB };
  skyGain?: number; exposure: number; bloom: number;
  /** Camera: eye height over the ground (or over the water), degrees, and how far it drifts (m). */
  cam: { x: number; d: number; eye: number; yaw: number; pitch: number; fov: number; drift: [number, number]; /** turn this many degrees on a tall screen, to keep the sun or the peak in view */ tall?: number };
  haze: { density: number; height: number; base: number; color?: RGB };
  /** A low bank of mist: thickness (m), how thick, how patchy. */
  mist?: { base: number; top: number; density: number; patch: number };
  water?: { level: number; deep: RGB; shallow: RGB; wave: number; sea?: boolean; glitter?: number };
  /** A sea of cloud: its level, how high it billows and how wide the billows are (m). */
  clouds?: { level: number; billow: number; size: number };
  ground: { grass: RGB; dry: RGB; soil: RGB; rock: RGB; sand?: RGB; snow?: { from: number; full: number }; dunes?: boolean; rows?: RGB };
  blades?: { height: number; base: RGB; tip: RGB; count: number; flowers?: RGB[]; share?: number };
  treeTint?: Partial<Record<(typeof TREES)[number], RGB>>;
  snowyTrees?: number;
  air?: { kind: 'snow' | 'motes' | 'fireflies' | 'petals'; count: number; color: RGB };
}

const L = (o: Landscape) => o;
export const LANDSCAPES: Landscape[] = [
  L({ id: 'land-mirror-lake', sky: 'sunrise', sun: { az: 24, el: 9, color: [3.4, 2.2, 1.5] }, ambient: { up: [.42, .44, .6], down: [.16, .13, .13] }, exposure: 1.05, bloom: .25,
    cam: { x: 0, d: 27, eye: 1.7, yaw: 0, pitch: 6, fov: 46, drift: [14, 5] }, haze: { density: .000085, height: 900, base: 0 }, mist: { base: 0, top: 16, density: .0016, patch: .95 },
    water: { level: 0, deep: [.012, .03, .04], shallow: [.07, .1, .085], wave: .16, glitter: 0 },
    ground: { grass: [.1, .115, .05], dry: [.22, .19, .09], soil: [.13, .1, .075], rock: [.24, .225, .22], snow: { from: 620, full: 1050 } },
    blades: { height: .5, base: [.035, .05, .015], tip: [.25, .25, .09], count: 26000 } }),
  L({ id: 'land-golden-meadow', sky: 'golden', sun: { az: -14, el: 8, color: [5, 2.9, 1.2] }, ambient: { up: [.36, .4, .52], down: [.16, .13, .07] }, exposure: 1.02, bloom: .3,
    cam: { x: 0, d: 0, eye: 1.45, yaw: 0, pitch: 1.5, fov: 48, drift: [10, 6], tall: -12 }, haze: { density: .00022, height: 260, base: 0 }, mist: { base: 0, top: 26, density: .0011, patch: .6 },
    ground: { grass: [.12, .12, .04], dry: [.3, .22, .085], soil: [.15, .11, .07], rock: [.26, .24, .2] },
    treeTint: { oak: [.75, .66, .42], birch: [.8, .7, .5] },
    blades: { height: .72, base: [.04, .042, .012], tip: [.4, .3, .1], count: 90000, flowers: [[.9, .82, .62], [.86, .3, .22], [.5, .4, .86]], share: .05 }, air: { kind: 'motes', count: 260, color: [1, .8, .45] } }),
  L({ id: 'land-pine-mist', sky: 'sunrise', sun: { az: 20, el: 12, color: [3, 2.2, 1.7] }, ambient: { up: [.46, .5, .62], down: [.15, .15, .15] }, exposure: 1.02, bloom: .22,
    cam: { x: 0, d: 0, eye: 62, yaw: 0, pitch: -5, fov: 36, drift: [40, 0], tall: 14 }, haze: { density: .00022, height: 500, base: 0 }, mist: { base: 0, top: 150, density: .0042, patch: .7 },
    ground: { grass: [.05, .075, .03], dry: [.1, .1, .05], soil: [.09, .075, .055], rock: [.2, .2, .2] } }),
  L({ id: 'land-quiet-shore', sky: 'sunset', sun: { az: 12, el: 8, color: [5, 2.3, .95] }, ambient: { up: [.36, .34, .5], down: [.17, .12, .09] }, exposure: 1, bloom: .3,
    cam: { x: 0, d: 0, eye: 2, yaw: 0, pitch: 0, fov: 50, drift: [12, 4], tall: 12 }, haze: { density: .00016, height: 300, base: 0 },
    water: { level: 0, deep: [.012, .035, .055], shallow: [.1, .17, .17], wave: 1, sea: true },
    ground: { grass: [.1, .12, .05], dry: [.3, .25, .14], soil: [.3, .23, .15], rock: [.17, .15, .14], sand: [.36, .27, .18] },
    blades: { height: .8, base: [.1, .09, .045], tip: [.5, .42, .24], count: 26000 } }),
  L({ id: 'land-first-snow', sky: 'sunrise', sun: { az: 74, el: 21, color: [3.5, 2.5, 1.85] }, ambient: { up: [.36, .43, .66], down: [.3, .31, .38] }, exposure: .62, bloom: .24,
    cam: { x: 0, d: 0, eye: 3, yaw: 0, pitch: 2, fov: 46, drift: [12, 5] }, haze: { density: .0002, height: 420, base: 0 }, mist: { base: 0, top: 34, density: .0016, patch: .7 },
    ground: { grass: [.16, .15, .1], dry: [.26, .22, .15], soil: [.14, .12, .1], rock: [.2, .2, .22], snow: { from: -500, full: -300 } }, snowyTrees: .85, air: { kind: 'snow', count: 2600, color: [.95, .97, 1] } }),
  L({ id: 'land-silk-dunes', sky: 'golden', sun: { az: 36, el: 15, color: [5.4, 3.2, 1.7] }, ambient: { up: [.3, .32, .46], down: [.2, .11, .06] }, exposure: .95, bloom: .22,
    cam: { x: 0, d: 0, eye: 34, yaw: 0, pitch: -6, fov: 40, drift: [22, 6] }, haze: { density: .00016, height: 300, base: 0 },
    ground: { grass: [.4, .27, .14], dry: [.5, .33, .18], soil: [.45, .29, .16], rock: [.45, .29, .16], sand: [.44, .235, .1], dunes: true } }),
  L({ id: 'land-highland-loch', sky: 'overcast', sun: { az: 30, el: 26, color: [2.5, 2.3, 2.0] }, ambient: { up: [.5, .54, .6], down: [.14, .14, .13] }, exposure: 1.02, bloom: .18,
    cam: { x: 0, d: 30, eye: 4, yaw: 0, pitch: -1, fov: 48, drift: [18, 5] }, haze: { density: .00017, height: 700, base: 0 }, mist: { base: 60, top: 420, density: .0005, patch: .95 },
    water: { level: 0, deep: [.012, .02, .024], shallow: [.07, .065, .045], wave: .42 },
    ground: { grass: [.12, .105, .045], dry: [.24, .145, .06], soil: [.11, .085, .06], rock: [.17, .17, .17] },
    blades: { height: .42, base: [.07, .06, .025], tip: [.36, .27, .1], count: 60000, flowers: [[.42, .2, .42], [.5, .26, .46]], share: .16 } }),
  L({ id: 'land-aurora-fjord', sky: 'aurora', sun: { az: -30, el: 42, color: [.14, .22, .25] }, ambient: { up: [.045, .1, .105], down: [.02, .03, .035] }, skyGain: 1.5, exposure: 1.25, bloom: .5,
    cam: { x: 0, d: 0, eye: 3, yaw: 0, pitch: 7, fov: 58, drift: [12, 4] }, haze: { density: .00005, height: 700, base: 0, color: [.012, .04, .04] },
    water: { level: 0, deep: [.004, .012, .014], shallow: [.02, .035, .035], wave: .12, glitter: 0 },
    ground: { grass: [.1, .1, .09], dry: [.15, .14, .12], soil: [.1, .09, .08], rock: [.13, .13, .14], snow: { from: -20, full: 60 } }, snowyTrees: .5 }),
  L({ id: 'land-autumn-water', sky: 'clear', sun: { az: -38, el: 27, color: [4, 3.4, 2.6] }, ambient: { up: [.4, .52, .74], down: [.18, .15, .09] }, exposure: .95, bloom: .16,
    cam: { x: 0, d: 17, eye: 1.8, yaw: 0, pitch: 5, fov: 46, drift: [14, 4] }, haze: { density: .00007, height: 700, base: 0 }, mist: { base: 0, top: 9, density: .0014, patch: .95 },
    water: { level: 0, deep: [.012, .025, .028], shallow: [.09, .08, .045], wave: .14 },
    ground: { grass: [.11, .1, .04], dry: [.26, .15, .055], soil: [.15, .1, .06], rock: [.25, .24, .23], snow: { from: 900, full: 1300 } }, treeTint: { birch: [1.05, .8, .5], oak: [2.6, .62, .5] },
    blades: { height: .5, base: [.05, .055, .02], tip: [.42, .32, .12], count: 26000 }, air: { kind: 'petals', count: 60, color: [.9, .5, .12] } }),
  L({ id: 'land-above-clouds', sky: 'sunrise', sun: { az: -10, el: 7, color: [3.8, 2.3, 1.45] }, ambient: { up: [.46, .46, .64], down: [.38, .3, .34] }, exposure: 1, bloom: .28,
    cam: { x: 0, d: 0, eye: 210, yaw: 0, pitch: -4, fov: 44, drift: [60, 10], tall: -14 }, haze: { density: .00005, height: 1400, base: 0 }, clouds: { level: 60, billow: 210, size: 6000 },
    ground: { grass: [.1, .11, .06], dry: [.2, .17, .11], soil: [.14, .12, .1], rock: [.2, .185, .19], snow: { from: 420, full: 800 } } }),
  L({ id: 'land-lavender-evening', sky: 'sunset', sun: { az: 26, el: 9, color: [4.6, 2.5, 1.3] }, ambient: { up: [.4, .36, .54], down: [.17, .12, .13] }, exposure: 1.02, bloom: .26,
    cam: { x: 0, d: 0, eye: 2.3, yaw: 0, pitch: -1, fov: 48, drift: [9, 7], tall: 16 }, haze: { density: .0002, height: 300, base: 0 }, mist: { base: 0, top: 40, density: .0007, patch: .6 },
    ground: { grass: [.12, .15, .05], dry: [.32, .25, .11], soil: [.2, .14, .095], rock: [.28, .24, .2], rows: [.1, .075, .27] },
    blades: { height: .62, base: [.035, .045, .025], tip: [.15, .1, .31], count: 170000 }, air: { kind: 'motes', count: 120, color: [1, .7, .5] } }),
  L({ id: 'land-moonlit-cove', sky: 'moon', sun: { az: 18, el: 33, color: [.72, .84, 1.05] }, ambient: { up: [.075, .1, .16], down: [.03, .035, .05] }, skyGain: 1.35, exposure: 1.2, bloom: .35,
    cam: { x: 0, d: 24, eye: 7, yaw: 0, pitch: 2, fov: 50, drift: [14, 4], tall: 15 }, haze: { density: .00012, height: 500, base: 0 }, mist: { base: 0, top: 14, density: .002, patch: .85 },
    water: { level: 0, deep: [.006, .014, .024], shallow: [.02, .035, .045], wave: .5, glitter: 1.1 },
    ground: { grass: [.05, .06, .035], dry: [.09, .085, .055], soil: [.1, .09, .07], rock: [.16, .16, .17], sand: [.14, .135, .125] },
    blades: { height: .5, base: [.015, .02, .012], tip: [.07, .08, .05], count: 24000 }, air: { kind: 'fireflies', count: 46, color: [.75, 1, .35] } }),
];
export const landscape = (id: string) => LANDSCAPES.find(l => l.id === id)!;

/** Unit vector toward the sun. */
export function sunDir(l: Landscape): RGB {
  const a = l.sun.az * Math.PI / 180, e = l.sun.el * Math.PI / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}
