// The two structures Museion and Compute can put to work, solved by Build's frame solver (services/mech/frame.ts).
// The 3D stage and a Compute cell call the same functions, so a picture and a number can never disagree.
import { STEEL, FrameMotion, buildFrame, hollow, memberForces, modes, noLoad, selfWeight, solveStatic, type Frame, type FrameModel, type Member, type MemberForce, type Modes, type Section, type V3 } from '../../mech/frame';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
export const worst = (f: MemberForce[]) => f.reduce((b, x, i) => (x.use > f[b].use ? i : b), 0);

// ── Bridge ───────────────────────────────────────────────────────────────────
export interface BridgeSpec { /** m */ span: number; height: number; /** panels along the span, even */ panels: number; /** outside size of the main members, mm */ size: number; /** wall thickness, mm */ wall: number }
export const BRIDGE: BridgeSpec = { span: 48, height: 6, panels: 8, size: 260, wall: 10 };
export interface Bridge { spec: BridgeSpec; width: number; model: FrameModel; frame: Frame; modes: Modes; /** deck nodes, left and right, in order */ deck: [number, number][]; dead: Float64Array; mid: number }
export function makeBridge(o: Partial<BridgeSpec> = {}): Bridge {
  const s: BridgeSpec = { span: clamp(o.span ?? BRIDGE.span, 12, 120), height: clamp(o.height ?? BRIDGE.height, 1.5, 16), panels: 2 * Math.round(clamp(o.panels ?? BRIDGE.panels, 4, 16) / 2), size: clamp(o.size ?? BRIDGE.size, 80, 600), wall: clamp(o.wall ?? BRIDGE.wall, 4, 30) };
  const n = s.panels, W = 7, nodes: V3[] = [], members: Member[] = [], b: number[][] = [[], []], t: number[][] = [[], []], w = s.size / 1000, th = Math.min(s.wall / 1000, w / 3);
  const chord = hollow(w, w, th), web = hollow(w * 0.7, w * 0.7, th * 0.8), brace = hollow(w * 0.4, w * 0.4, th * 0.6), floor = hollow(0.25, 0.5, 0.014);
  for (const side of [0, 1]) for (let i = 0; i <= n; i++) { b[side].push(nodes.push([i * s.span / n - s.span / 2, 0, (side - 0.5) * W]) - 1); t[side].push(i > 0 && i < n ? nodes.push([i * s.span / n - s.span / 2, s.height, (side - 0.5) * W]) - 1 : -1); }
  const add = (a: number, c: number, section: Section, kind: string) => { if (a >= 0 && c >= 0) members.push({ a, b: c, section, material: STEEL, kind }); };
  for (const side of [0, 1]) for (let i = 0; i <= n; i++) {
    if (i < n) { add(b[side][i], b[side][i + 1], chord, 'bottom chord'); add(t[side][i], t[side][i + 1], chord, 'top chord'); }
    add(b[side][i], t[side][i], web, 'post');
    if (i > 0 && i <= n / 2) add(t[side][i] >= 0 && i < n / 2 ? t[side][i] : -1, b[side][i + 1], web, 'diagonal');
    if (i < n && i >= n / 2) add(t[side][i] >= 0 && i > n / 2 ? t[side][i] : -1, b[side][i - 1], web, 'diagonal');
  }
  for (const side of [0, 1]) { add(b[side][0], t[side][1], chord, 'end post'); add(b[side][n], t[side][n - 1], chord, 'end post'); }
  for (let i = 0; i <= n; i++) { add(b[0][i], b[1][i], floor, 'floor beam'); add(t[0][i], t[1][i], brace, 'top bracing'); if (i < n) { add(b[i % 2][i], b[1 - i % 2][i + 1], brace, 'wind bracing'); add(t[i % 2][i], t[1 - i % 2][i + 1], brace, 'top bracing'); } }
  const deckKg = 0.2 * 2400 * W * s.span / n / 2, mass: Record<number, number> = {}; for (const side of [0, 1]) b[side].forEach((k, i) => { mass[k] = deckKg * (i === 0 || i === n ? 0.5 : 1); });
  const held: Record<number, number[]> = { [b[0][0]]: [1, 1, 1, 0, 0, 0], [b[1][0]]: [1, 1, 0, 0, 0, 0], [b[0][n]]: [0, 1, 1, 0, 0, 0], [b[1][n]]: [0, 1, 0, 0, 0, 0] };
  const model = { nodes, members, held, mass }, frame = buildFrame(model);
  return { spec: s, width: W, model, frame, modes: modes(frame, 14), deck: b[0].map((k, i) => [k, b[1][i]]), dead: selfWeight(frame), mid: b[0][n / 2] };
}
/** Axles of a five-axle lorry: distance behind the front bumper (m) and share of its weight. */
export const AXLES: [number, number][] = [[1.4, 0.16], [5, 0.21], [10.6, 0.21], [11.9, 0.21], [13.2, 0.21]];
/** Weight of the bridge plus a lorry whose front is `front` metres from the left end. */
export function bridgeLoad(br: Bridge, tonnes: number, front: number, out = new Float64Array(br.dead.length)): Float64Array {
  out.set(br.dead); const { span, panels } = br.spec, step = span / panels;
  for (const [back, share] of AXLES) { const x = front - back; if (x < 0 || x > span) continue; const i = Math.min(panels - 1, Math.floor(x / step)), r = x / step - i, F = tonnes * 9810 * share / 2; for (const side of [0, 1] as const) { out[br.deck[i][side] * 6 + 1] -= F * (1 - r); out[br.deck[i + 1][side] * 6 + 1] -= F * r; } }
  return out;
}
export interface BridgeAnswer { /** mm, the lorry's share */ sag: number; /** share of the limit in the hardest-working member */ use: number; worst: string; buckles: boolean; /** Hz, first up-and-down mode */ hz: number; steel: number }
/** The hardest moment as the lorry crosses slowly. */
export function bridgeCheck(br: Bridge, tonnes: number): BridgeAnswer {
  const dead = solveStatic(br.frame, br.dead)[br.mid * 6 + 1], a: BridgeAnswer = { sag: 0, use: 0, worst: '', buckles: false, hz: bridgeHz(br), steel: br.model.members.reduce((s, e, i) => s + e.material.rho * e.section.A * br.frame.parts[i].L, 0) / 1000 };
  for (let k = 0; k <= 40; k++) { const u = solveStatic(br.frame, bridgeLoad(br, tonnes, k / 40 * (br.spec.span + 13.2))), f = memberForces(br.frame, u), i = worst(f); a.sag = Math.max(a.sag, (dead - u[br.mid * 6 + 1]) * 1000); if (f[i].use > a.use) { a.use = f[i].use; a.worst = br.model.members[i].kind!; a.buckles = f[i].buckles; } }
  return a;
}
const bridgeHz = (br: Bridge) => { const i = br.modes.phi.findIndex(p => { const y = (k: number) => Math.abs(p[br.frame.free[k * 6 + 1]]), z = Math.abs(p[br.frame.free[br.mid * 6 + 2]] ?? 0); return y(br.mid) > 2 * z && y(br.mid) > 1.2 * y(br.deck[1][0]); }); return br.modes.omega[Math.max(0, i)] / 2 / Math.PI; };

// ── Tower ────────────────────────────────────────────────────────────────────
export interface TowerSpec { storeys: number; /** outside size of the columns, mm */ column: number; braced: boolean }
export const TOWER: TowerSpec = { storeys: 14, column: 500, braced: false };
export interface Tower { spec: TowerSpec; bay: number; storey: number; model: FrameModel; frame: Frame; modes: Modes; /** four corner nodes per floor, ground first */ floors: number[][]; dead: Float64Array }
export function makeTower(o: Partial<TowerSpec> = {}): Tower {
  const s: TowerSpec = { storeys: Math.round(clamp(o.storeys ?? TOWER.storeys, 2, 20)), column: clamp(o.column ?? TOWER.column, 200, 1000), braced: !!(o.braced ?? TOWER.braced) }, B = 9, H = 3.6, c = s.column / 1000;
  const nodes: V3[] = [], members: Member[] = [], floors: number[][] = [], col = hollow(c, c, Math.max(0.012, c * 0.05)), beam = hollow(0.3, 0.6, 0.016), br = hollow(0.25, 0.25, 0.012), mass: Record<number, number> = {};
  for (let f = 0; f <= s.storeys; f++) { floors.push([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => nodes.push([x * B / 2, f * H, z * B / 2]) - 1)); if (f) for (const k of floors[f]) mass[k] = 0.18 * 2400 * B * B / 4 + 3000; }
  for (let f = 1; f <= s.storeys; f++) for (let k = 0; k < 4; k++) {
    const a = floors[f - 1], b = floors[f], n = (k + 1) % 4, m = (x: number, y: number, section: Section, kind: string) => members.push({ a: x, b: y, section, material: STEEL, kind });
    m(a[k], b[k], col, 'column'); m(b[k], b[n], beam, 'beam'); if (s.braced) { m(a[k], b[n], br, 'brace'); m(a[n], b[k], br, 'brace'); }
  }
  const model: FrameModel = { nodes, members, mass, held: Object.fromEntries(floors[0].map(k => [k, [1, 1, 1, 1, 1, 1]])) }, frame = buildFrame(model);
  return { spec: s, bay: B, storey: H, model, frame, modes: modes(frame, 9), floors, dead: selfWeight(frame) };
}
export const towerHz = (t: Tower) => t.modes.omega[0] / 2 / Math.PI;
/** Ground shaking made for teaching: the chosen rhythm plus faster ripples, growing and fading over 24 s. Not a recorded earthquake. */
export function shake(t: number, peakG: number, hz: number): number {
  if (t < 0 || t > 24) return 0; const env = Math.min(1, t / 3) * (t > 14 ? Math.exp(-(t - 14) / 3) : 1), w = 2 * Math.PI * hz;
  return 9.81 * peakG * env * (0.7 * Math.sin(w * t) + 0.18 * Math.sin(2.7 * w * t + 1) + 0.12 * Math.sin(5.3 * w * t + 2));
}
/** Steady wind with gusts, shared to the windward corners. Speed at roof height, m/s. */
export function windLoad(t: Tower, speed: number, time: number, out: Float64Array): Float64Array {
  const top = t.spec.storeys * t.storey, gust = 1 + 0.18 * Math.sin(0.9 * time) + 0.12 * Math.sin(2.3 * time + 1) + 0.08 * Math.sin(5.1 * time + 2);
  for (let f = 1; f <= t.spec.storeys; f++) { const v = speed * (f * t.storey / top) ** 0.2 * gust, F = 0.5 * 1.225 * v * v * 1.3 * t.bay * t.storey * (f === t.spec.storeys ? 0.5 : 1) / 4; for (const k of t.floors[f]) out[k * 6] += F; }
  return out;
}
export interface TowerAnswer { hz: number; /** mm */ sway: number; /** worst lean of one storey, percent of its height */ drift: number; use: number; roof: number[]; t: number[] }
export function towerShake(tw: Tower, peakG: number, hz: number, damping = 0.03): TowerAnswer {
  const m = new FrameMotion(tw.frame, tw.modes, damping), a: TowerAnswer = { hz: towerHz(tw), sway: 0, drift: 0, use: 0, roof: [], t: [] }, dt = 0.02, roof = tw.floors[tw.spec.storeys][0] * 6; m.settle(tw.dead);
  for (let i = 0; i < 1300; i++) {
    const t = i * dt, F = m.groundForce([shake(t, peakG, hz), 0, 0]); for (let k = 0; k < F.length; k++) F[k] += tw.dead[k];
    const u = m.step(dt, F); a.t.push(t); a.roof.push(u[roof] * 1000); a.sway = Math.max(a.sway, Math.abs(u[roof]) * 1000);
    for (let f = 1; f <= tw.spec.storeys; f++) a.drift = Math.max(a.drift, Math.abs(u[tw.floors[f][0] * 6] - u[tw.floors[f - 1][0] * 6]) / tw.storey * 100);
    if (i % 4 === 0) { const q = memberForces(tw.frame, u); a.use = Math.max(a.use, q[worst(q)].use); }
  }
  return a;
}
export { FrameMotion, memberForces, noLoad, solveStatic };
