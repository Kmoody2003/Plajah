// One line drawing per showcased pioneer, each an idea of theirs. Paths fit a 300 x 300 box.
type Pt = [number, number];
const n1 = (x: number) => x.toFixed(1);
const ring = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const trace = (n: number, f: (u: number) => Pt) => Array.from({ length: n + 1 }, (_, i) => f(i / n)).map((p, i) => `${i ? 'L' : 'M'}${n1(p[0])} ${n1(p[1])}`).join('');
const gear = (x: number, y: number, r: number, t: number) => trace(t * 4, u => { const k = Math.floor(u * t * 4 + 0.01) % 4 < 2 ? r : r - 9, a = u * 6.2832; return [x + Math.cos(a) * k, y + Math.sin(a) * k]; });
const branch = (x: number, y: number, a: number, l: number, n: number): string => { if (!n) return ''; const u = x + Math.cos(a) * l, v = y + Math.sin(a) * l; return `M${n1(x)} ${n1(y)}L${n1(u)} ${n1(v)}${branch(u, v, a - 0.42, l * 0.74, n - 1)}${branch(u, v, a + 0.36, l * 0.7, n - 1)}`; };
const orbit = (a: number): Pt => [150 + Math.cos(a) * 125, 150 + Math.sin(a) * 88];
const sweep = (a: number, b: number) => [orbit(a), orbit(b)].map(p => `M239 150L${n1(p[0])} ${n1(p[1])}`).join('');
const shell = (a: number, r = 5 * Math.exp(a * 0.171)): Pt => [150 + Math.cos(a) * r, 155 + Math.sin(a) * r];

export const LINE_ART: Record<string, { d: string; of: string }> = {
  James_Watt: { of: 'the sun-and-planet gears of a Watt engine', d: gear(150, 190, 62, 18) + gear(150, 82, 48, 14) + ring(150, 190, 12) + ring(150, 82, 12) + 'M150 82L262 30M150 190L150 82' },
  Santiago_Ramón_y_Cajal: { of: 'a branching nerve cell', d: ring(150, 178, 17) + branch(150, 162, -1.57, 48, 6) + branch(138, 190, 2.6, 26, 4) + branch(162, 190, 0.5, 26, 4) + 'M150 195V290' },
  Euclid: { of: 'the first proposition of the Elements: a triangle from two circles', d: ring(108, 165, 84) + ring(192, 165, 84) + 'M108 165H192L150 92.3Z' },
  Ada_Lovelace: { of: 'the number wheels of the Analytical Engine', d: [0, 1, 2, 3].flatMap(c => [0, 1, 2, 3, 4].map(r => `M${30 + c * 64} ${48 + r * 51}a24 9 0 1 0 48 0a24 9 0 1 0 -48 0v22a24 9 0 0 0 48 0v-22`)).join('') },
  Mary_Anning: { of: 'an ammonite', d: trace(260, u => shell(u * 19)) + Array.from({ length: 26 }, (_, i) => { const a = 12.9 + i * 0.235, p = shell(a), q = shell(a - 0.1, 5 * Math.exp((a - 6.283) * 0.171)); return `M${n1(p[0])} ${n1(p[1])}L${n1(q[0])} ${n1(q[1])}`; }).join('') },
  Eunice_Newton_Foote: { of: 'two glass cylinders with thermometers', d: [85, 215].map((x, i) => { const y = i ? 95 : 150; return `M${x - 40} 70a40 13 0 1 0 80 0a40 13 0 1 0 -80 0v170a40 13 0 0 0 80 0v-170M${x} 30V205${ring(x, 214, 9)}M${x - 5} ${y}H${x + 5}M${x - 9} ${y}V205M${x + 9} ${y}V205`; }).join('') },
  Johannes_Kepler: { of: 'an orbit, with equal areas swept in equal times', d: trace(120, u => orbit(u * 6.2832)) + ring(239, 150, 13) + sweep(-0.35, 0.35) + sweep(2.98, 3.3) + 'M25 150H275' },
  Michael_Faraday: { of: 'the lines of force around a magnet', d: 'M105 130H195V170H105ZM150 130V170' + [1, 2, 3, 4].map(k => `M195 ${150 - k * 3}C${215 + k * 18} ${150 - k * 32} ${85 - k * 18} ${150 - k * 32} 105 ${150 - k * 3}M195 ${150 + k * 3}C${215 + k * 18} ${150 + k * 32} ${85 - k * 18} ${150 + k * 32} 105 ${150 + k * 3}`).join('') + 'M195 150H285M105 150H15' },
};
