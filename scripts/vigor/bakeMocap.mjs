// Bake the Vigor exercise clips from CMU takes:  npx tsx scripts/vigor/bakeMocap.mjs
// Writes services/vigor/mocapClips.json (layout in services/vigor/mocap.ts).
// Data from mocap.cs.cmu.edu (funded by NSF EIA-0196217). May ship inside products; do not resell the data itself.

import fs from 'node:fs';
import * as T from 'three';
import { readTake, legLength } from './cmu.mjs';

const OUT = 'services/vigor/mocapClips.json';
const v = (x, y, z) => new T.Vector3(x, y, z);
const mid = (a, b) => a.clone().add(b).multiplyScalar(0.5);

/**
 * Convert time ranges of a take, one array of frames each. All ranges share one facing, floor and stance;
 * `plant` holds both feet flat where they stood at the start of the first.
 */
function convert(take, ranges, { plant = false } = {}) {
  const { frames, fps } = readTake(take);
  const parts = ranges.map(([from, to]) => frames.slice(Math.round(from * fps), Math.round(to * fps) + 1));
  const part = parts.flat();
  const L = legLength(frames[0]);

  // presenter space: x to the performer's left, y up, z forward, averaged over the range
  const left = part.reduce((s, f) => s.add(f.lThigh.clone().sub(f.rThigh)), v(0, 0, 0)).setY(0).normalize();
  const up = v(0, 1, 0);
  const forward = new T.Vector3().crossVectors(left, up).normalize();
  const turn = (d) => v(d.dot(left), d.y, d.dot(forward));

  const centre = part.reduce((s, f) => s.add(mid(f.lFoot, f.rFoot)), v(0, 0, 0)).multiplyScalar(1 / part.length);
  const floor = Math.min(...part.flatMap((f) => [f.lFoot.y, f.rFoot.y]));
  const place = (p) => turn(v(p.x - centre.x, p.y - floor, p.z - centre.z)).multiplyScalar(1 / L);
  const dir = (a, b) => turn(b.clone().sub(a)).normalize();
  /** which way the knee bends; leans forward so a straight leg still has an answer */
  const knee = (hip, k, ankle) => turn(k.clone().sub(mid(hip, ankle))).multiplyScalar(1 / L).add(v(0, 0, 0.12)).normalize();

  const stood = { l: place(part[0].lFoot), r: place(part[0].rFoot) };
  const pose = (f) => {
    const pelvis = mid(f.lThigh, f.rThigh);
    const hip = place(pelvis);
    let lAnkle = place(f.lFoot), rAnkle = place(f.rFoot);
    if (plant) { lAnkle = stood.l.clone().setY(0); rAnkle = stood.r.clone().setY(0); }
    return [
      hip, lAnkle, rAnkle, knee(f.lThigh, f.lShin, f.lFoot), knee(f.rThigh, f.rShin, f.rFoot),
      dir(pelvis, f.neck), dir(f.neck, f.head),
      dir(f.lShldr, f.lForeArm), dir(f.lForeArm, f.lHand), dir(f.rShldr, f.rForeArm), dir(f.rForeArm, f.rHand),
    ].flatMap((p) => p.toArray().map((n) => +n.toFixed(4)));
  };
  return parts.map((frames) => frames.map(pose));
}

/** close a cycle: ease the last frames into the first so the loop has no jump */
function seamless(frames, n = 6) {
  const cycle = frames.slice(0, -1);
  for (let i = 0; i < n; i++) {
    const at = cycle.length - n + i, k = (i + 1) / (n + 1);
    cycle[at] = cycle[at].map((x, j) => +(x + (cycle[0][j] - x) * k).toFixed(4));
  }
  return cycle;
}

/**
 * Performers stand with soft knees and land jumps low, so they measure shorter than a coached straight leg.
 * Set the hip's height above the lower ankle so its tallest frame stands tall, keeping `give` of the bend below it.
 */
function standTall(groups, give, tall = 0.985) {
  const above = (f) => f[1] - Math.min(f[4], f[7]);
  const high = Math.max(...groups.flat().map(above));
  return groups.map((g) => g.map((f) => {
    const y = Math.min(f[4], f[7]) + tall - (high - above(f)) * give;
    return f.map((x, i) => (i === 1 ? +y.toFixed(4) : x));
  }));
}

/** the performer holds their hands up between reps: rest the arms at the sides at the top, raise them with the depth */
function armsWithDepth(groups) {
  const ys = groups.flat().map((f) => f[1]);
  const low = Math.min(...ys), high = Math.max(...ys);
  return groups.map((g) => g.map((f) => {
    const k = (high - f[1]) / (high - low);
    const out = [...f];
    for (const [at, x] of [[21, 0.16], [24, 0.1], [27, -0.16], [30, -0.1]]) {
      const d = v(x, -1, 0.1).normalize().lerp(v(f[at], f[at + 1], f[at + 2]), k).normalize();
      d.toArray().forEach((n, i) => { out[at + i] = +n.toFixed(4); });
    }
    return out;
  }));
}

// a coached squat: arms reach forward, knees out. Trimmed at about thighs-parallel both ways
const [down, up] = armsWithDepth(standTall(convert('86_08', [[9.9, 10.4], [10.8, 11.3]], { plant: true }), 0.93));
const clips = {
  // closed to closed, one jack
  jacks: { kind: 'loop', source: 'CMU 14_14 1.6-2.7s', frames: seamless(standTall(convert('14_14', [[1.6, 2.7]]), 0.55)[0]) },
  squat: { kind: 'rep', source: 'CMU 86_08 9.9-10.45s, 10.75-11.3s', down, up },
};

fs.writeFileSync(OUT, `${JSON.stringify(clips)}\n`);
for (const [id, c] of Object.entries(clips)) console.log(id, c.kind, c.kind === 'loop' ? `${c.frames.length} frames` : `${c.down.length} down, ${c.up.length} up`);
console.log(`${OUT}: ${(fs.statSync(OUT).size / 1024).toFixed(1)} KB`);
