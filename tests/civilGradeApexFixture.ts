// Apex's road grading on a fixed synthetic map: a hash of the graded heights. Used to prove the shared civil
// grading service (services/civil/grade.ts) leaves Apex's roads exactly as they were.
import { gradeRoads, type GradeRoad } from '../games/apex/src/roadGrade';

export function apexGradeHash(): { hash: string; cells: number } {
  const W = 256, H = 256, mpp = 4;
  const h = new Float32Array(W * H);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = i / W, z = j / H;
    h[j * W + i] = 30 * Math.sin(x * 7) * Math.cos(z * 5) + 18 * Math.sin(x * 23 + z * 11) + 40 * x - 4 + rnd() * 2;
  }
  const roads: GradeRoad[] = [
    { cls: 'freeway', half: 8, xz: [[-480, -300], [-100, -40], [200, 120], [480, 400]] },
    { cls: 'street', half: 5, xz: [[-400, 300], [0, 0], [300, -350]] },
    { cls: 'lane', half: 2, xz: [[-200, -450], [-150, -200], [-60, 100], [100, 460]] },
    { cls: 'drive', half: 1.5, xz: [[0, 0], [40, 30], [60, 90]] },
    { cls: 'rural', half: 3.5, xz: [[-470, 0], [470, 10]] },
  ];
  const st = gradeRoads(h, W, H, mpp, roads, (x, z) => x > 300 && z < -300);
  let a = 2166136261;
  for (let k = 0; k < h.length; k++) { a ^= Math.round(h[k] * 1000); a = Math.imul(a, 16777619) >>> 0; }
  return { hash: a.toString(16), cells: st.cells };
}

if (process.argv[1]?.includes('civilGradeApexFixture')) console.log(JSON.stringify(apexGradeHash()));
