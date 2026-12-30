// Sun and shadow on a model: which way the light comes at a time and place, how long each patch of ground is in the
// sun, and how long the sun reaches each window. Works on the solids alone, in metres, with z up.
import { solarPosition, sunTimes } from '../architecture/solar';

export interface SunPlace { lat: number; lon: number; /** Hours from UTC, standard time. */ zone: number; /** Degrees clockwise from the drawing's up to true north. */ north: number }
export interface Ray { hour: number; /** Points at the sun. */ dir: [number, number, number]; altitude: number; azimuth: number }
export interface Tris { /** Nine numbers a triangle. */ pos: Float32Array; /** Which thing each triangle belongs to. */ owner: Int32Array }
export interface Pane { id: number; name: string; at: [number, number, number]; out: [number, number, number] }
export interface SunStudy { cells: number; x: number; y: number; size: number; /** Hours of sun, row by row from the south-west corner. */ hours: Float32Array; daylight: number; panes: Array<{ name: string; hours: number }> }

export const YEAR = 2026;
export function sunAt(p: SunPlace, month: number, day: number, hour: number): Ray {
  const s = solarPosition(p.lat, p.lon, YEAR, month, day, hour, p.zone), a = (s.azimuth + p.north) * Math.PI / 180, h = s.altitude * Math.PI / 180;
  return { hour, altitude: s.altitude, azimuth: s.azimuth, dir: [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)] };
}
export const dayLight = (p: SunPlace, month: number, day: number) => sunTimes(p.lat, p.lon, YEAR, month, day, p.zone);
/** The day cut into equal steps while the sun is up, each step standing for `hours`. */
export function daySteps(p: SunPlace, month: number, day: number, step = 0.25): { rays: Ray[]; hours: number } { const n = Math.round(24 / step), rays = Array.from({ length: n }, (_, i) => sunAt(p, month, day, (i + 0.5) * step)).filter(r => r.altitude > 0.5); return { rays, hours: step }; }

/** Does the line from `o` towards the sun meet anything it does not start on? */
function blocked(t: Tris, o: number[], d: number[], skip: number): boolean {
  const { pos: p } = t; for (let i = 0, k = 0; i < p.length; i += 9, k++) { if (t.owner[k] === skip) continue; const ax = p[i], ay = p[i + 1], az = p[i + 2], ux = p[i + 3] - ax, uy = p[i + 4] - ay, uz = p[i + 5] - az, vx = p[i + 6] - ax, vy = p[i + 7] - ay, vz = p[i + 8] - az, qx = d[1] * vz - d[2] * vy, qy = d[2] * vx - d[0] * vz, qz = d[0] * vy - d[1] * vx, det = ux * qx + uy * qy + uz * qz; if (Math.abs(det) < 1e-12) continue; const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az, a = (sx * qx + sy * qy + sz * qz) / det; if (a < 0 || a > 1) continue; const rx = sy * uz - sz * uy, ry = sz * ux - sx * uz, rz = sx * uy - sy * ux, b = (d[0] * rx + d[1] * ry + d[2] * rz) / det; if (b < 0 || a + b > 1) continue; if ((vx * rx + vy * ry + vz * rz) / det > 1e-4) return true; }
  return false;
}
/** Which side of a window is outdoors: the side from which more of the horizon is open. */
export function facing(t: Tris, w: Pane): Pane {
  const open = (k: number) => { let n = 0; const o = w.at.map((v, i) => v + w.out[i] * k * 0.3); for (let i = 0; i < 16; i++) { const a = (i + 0.5) * Math.PI / 8; if (!blocked(t, o, [Math.cos(a), Math.sin(a), 0], w.id)) n++; } return n; };
  return open(1) >= open(-1) ? w : { ...w, out: [-w.out[0], -w.out[1], -w.out[2]] };
}
/** Adds the whole day up. Shadows are the solids laid flat along the light onto the ground at height `ground`. */
export function studySun(t: Tris, rays: Ray[], step: number, box: { x: number; y: number; w: number; h: number; ground: number }, panes: Pane[], cells = 256): SunStudy {
  const size = Math.max(box.w, box.h) / cells, hours = new Float32Array(cells * cells), dark = new Uint8Array(cells * cells), { pos: p } = t, x0 = box.x + box.w / 2 - size * cells / 2, y0 = box.y + box.h / 2 - size * cells / 2, seen = panes.map(() => 0);
  for (const r of rays) {
    dark.fill(0); const kx = r.dir[0] / r.dir[2], ky = r.dir[1] / r.dir[2];
    for (let i = 0; i < p.length; i += 9) {
      // Only what stands above the ground casts a shadow on it: clip each triangle there.
      let n = 0; const xs: number[] = [], ys: number[] = []; for (let k = 0; k < 3; k++) { const a = i + k * 3, b = i + (k + 1) % 3 * 3, za = p[a + 2] - box.ground, zb = p[b + 2] - box.ground, lay = (x: number, y: number, z: number) => { xs.push((x - kx * z - x0) / size); ys.push((y - ky * z - y0) / size); n++; }; if (za > 1e-4) lay(p[a], p[a + 1], za); if (za > 1e-4 !== zb > 1e-4) { const f = za / (za - zb); lay(p[a] + (p[b] - p[a]) * f, p[a + 1] + (p[b + 1] - p[a + 1]) * f, 0); } } if (n < 3) continue;
      const top = Math.max(...ys), low = Math.min(...ys), from = Math.max(0, Math.ceil(low - 0.5)), to = Math.min(cells - 1, Math.floor(top - 0.5));
      for (let y = from; y <= to; y++) { const c = y + 0.5; let a = Infinity, b = -Infinity; for (let k = 0; k < n; k++) { const j = (k + 1) % n; if (ys[k] <= c !== ys[j] <= c) { const x = xs[k] + (xs[j] - xs[k]) * (c - ys[k]) / (ys[j] - ys[k]); if (x < a) a = x; if (x > b) b = x; } } if (b < a) continue; for (let x = Math.max(0, Math.ceil(a - 0.5)), e = Math.min(cells - 1, Math.floor(b - 0.5)); x <= e; x++) dark[y * cells + x] = 1; }
    }
    for (let i = 0; i < dark.length; i++) if (!dark[i]) hours[i] += step;
    panes.forEach((w, i) => { if (w.out[0] * r.dir[0] + w.out[1] * r.dir[1] + w.out[2] * r.dir[2] < 0.02) return; if (!blocked(t, w.at.map((v, k) => v + w.out[k] * 0.02), r.dir, w.id)) seen[i] += step; });
  }
  return { cells, x: x0, y: y0, size, hours, daylight: rays.length * step, panes: panes.map((w, i) => ({ name: w.name, hours: seen[i] })) };
}
