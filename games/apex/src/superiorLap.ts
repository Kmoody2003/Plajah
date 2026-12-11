// The Superior Range Circuit's lap: a closed loop made of two designed roads. North on the Superior Coast Highway along the cliffs and over the
// fjord bridges, back south over Glacier Pass (the saddle between the glaciated peaks, 430 m), down through the giant forest to the junction,
// then up the highway to the line. Glacier Pass meets the highway in a hairpin, its last ~40 m running beside the highway 7 m away the other
// way, so the line sits GRID_BACK_PTS points (~120 m) north of the junction: a full 12-car grid (56 m deep) stands on straight highway, clear
// of the hairpin (at 60 m the back rows stood in it and the AI's lookahead locked onto the other leg). No closing point: the lap is closed.
export interface ScenicRoadLike { name: string; xz: number[][]; y: number[] }

export const GRID_BACK_PTS = 30;

export function superiorRangeLap(hw: ScenicRoadLike, gp: ScenicRoadLike): { xz: number[][]; y: number[] } {
  const j0 = gp.xz[0];
  let j = 0, best = Infinity;
  hw.xz.forEach((p, i) => { const d = (p[0] - j0[0]) ** 2 + (p[1] - j0[1]) ** 2; if (d < best) { best = d; j = i; } });
  const g = Math.min(hw.xz.length - 1, j + GRID_BACK_PTS);
  // hw[g] starts the lap, so the run up from the junction stops one point short of it (the old lap repeated it at the end)
  const xz = [...hw.xz.slice(g), ...gp.xz.slice(0, -1).reverse(), ...hw.xz.slice(j, g)];
  const y = [...hw.y.slice(g), ...gp.y.slice(0, -1).reverse(), ...hw.y.slice(j, g)];
  return { xz, y };
}
