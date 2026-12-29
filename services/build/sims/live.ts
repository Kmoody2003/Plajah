// A live simulation without its picture: made from its settings, stepped through time, giving positions to draw and numbers to read.
// Runs in a worker for the 3D stage, and directly in the tests.
import { AXLES, FrameMotion, bridgeLoad, makeBridge, makeTower, memberForces, noLoad, shake, solveStatic, towerHz, windLoad, worst, type Bridge, type Tower } from './structures';
import { drapePercent, dropFabric, findFabric } from './fabric';
import type { Frame } from '../../mech/frame';
import type { Settings, SimId } from './catalog';
import { designById } from '../../elec/designs';
import { simulate } from '../../elec/sim';
import { pinPos } from '../../elec/circuit';
import { compByKind } from '../../elec/components';
import { runHeat } from '../../machineAtlas/sim/brakeSim';
import { sample, traceDuration } from '../../machineAtlas/sim/runner';

export interface Reading { label: string; value: string; /** past a limit */ bad?: boolean }
/** What the stage needs to build the scene once. */
export interface Shape {
  frame?: { nodes: Float32Array; ends: Uint16Array; size: Float32Array; kinds: string[] }; deck?: Uint16Array; floors?: Uint16Array; spec: Record<string, number>;
  board?: { parts: { ref: string; kind: string; x: number; y: number; rot: number; value: string }[]; wires: { pts: number[]; net: number; part: number; /** 1 when that part's current runs along the points as listed */ way: number }[] };
  cloth?: { tris: Uint32Array; n: number; pos: Float32Array; colour: string; name: string; knit: boolean; thick: number };
}
export interface Tick { t: number; /** node movement in metres from its resting place, or cloth positions in mm */ move?: Float32Array; /** share of the limit in each member */ use?: Float32Array; nets?: Float32Array; amps?: Float32Array; at: Record<string, number>; read: Reading[] }
const pc = (v: number) => `${Math.round(v * 100)}%`, fix = (v: number, d = 0) => v.toFixed(d).replace(/^-(0(\.0+)?)$/, '$1');
const frameShape = (f: Frame) => ({ nodes: Float32Array.from(f.model.nodes.flat()), ends: Uint16Array.from(f.model.members.flatMap(m => [m.a, m.b])), size: Float32Array.from(f.model.members.flatMap(m => [m.section.w, m.section.h])), kinds: f.model.members.map(m => m.kind ?? '') });
const moved = (u: Float64Array, rest: Float64Array) => { const o = new Float32Array(u.length / 2); for (let i = 0; i < u.length / 6; i++) for (let k = 0; k < 3; k++) o[i * 3 + k] = u[i * 6 + k] - rest[i * 6 + k]; return o; };

export interface Live { shape: Shape; step(dt: number, s: Settings): Tick; act?(): void }
const LORRY = 13.2;
class BridgeLive implements Live {
  shape: Shape; private br: Bridge; private m: FrameMotion; private rest: Float64Array; private F: Float64Array; private x = -4; private peak = 0; private high = 0; private hz: number;
  constructor(s: Settings) {
    this.br = makeBridge({ span: +s.span, size: +s.size, height: Math.max(4, +s.span / 8), wall: +s.size / 26 }); const b = this.br; this.m = new FrameMotion(b.frame, b.modes, 0.012); this.rest = solveStatic(b.frame, b.dead); this.F = new Float64Array(b.dead.length); this.m.settle(b.dead);
    this.hz = b.modes.omega[0] / 2 / Math.PI; let best = 0; b.modes.phi.forEach((p, i) => { const v = Math.abs(p[b.frame.free[b.mid * 6 + 1]]); if (v > best * 1.5) { best = v; this.hz = b.modes.omega[i] / 2 / Math.PI; } });
    this.shape = { frame: frameShape(b.frame), deck: Uint16Array.from(b.deck.flat()), spec: { span: b.spec.span, height: b.spec.height, panels: b.spec.panels, width: b.width } };
  }
  step(dt: number, s: Settings): Tick {
    const b = this.br, v = +s.speed / 3.6; this.x += v * dt; if (this.x > b.spec.span + LORRY + 10) { this.x = -4; this.peak = this.high = 0; }
    const u = this.m.step(dt, bridgeLoad(b, +s.load, this.x, this.F)), f = memberForces(b.frame, u), i = worst(f), sag = (this.rest[b.mid * 6 + 1] - u[b.mid * 6 + 1]) * 1000; this.peak = Math.max(this.peak, sag); this.high = Math.max(this.high, f[i].use);
    return { t: this.m.t, move: moved(u, this.rest), use: Float32Array.from(f, q => q.use), at: { front: this.x }, read: [{ label: 'Sag in the middle', value: `${fix(sag, 1)} mm` }, { label: 'Most sag this crossing', value: `${fix(this.peak, 1)} mm` }, { label: `Hardest-working part: ${b.model.members[i].kind}`, value: pc(f[i].use), bad: f[i].use > 1 }, { label: 'Highest this crossing', value: pc(this.high), bad: this.high > 1 }, { label: 'Its natural rhythm', value: `${fix(this.hz, 2)} a second` }] };
  }
}
class TowerLive implements Live {
  shape: Shape; private tw: Tower; private m: FrameMotion; private rest: Float64Array; private t0 = 0; private t = -0.8; private peak = 0; private high = 0; private unit: Float64Array;
  constructor(s: Settings) { this.tw = makeTower({ storeys: +s.storeys, braced: s.braced === 'yes' }); const w = this.tw; this.m = new FrameMotion(w.frame, w.modes, 0.03); this.rest = solveStatic(w.frame, w.dead); this.m.settle(w.dead); this.unit = this.m.groundForce([1, 0, 0]); this.shape = { frame: frameShape(w.frame), floors: Uint16Array.from(w.floors.flat()), spec: { storeys: w.spec.storeys, bay: w.bay, storey: w.storey } }; }
  act() { this.t0 = this.t; this.peak = this.high = 0; }
  step(dt: number, s: Settings): Tick {
    const w = this.tw, since = (this.t += dt) - this.t0, a = shake(since, +s.quake, +s.rhythm), F = noLoad(w.frame); for (let k = 0; k < F.length; k++) F[k] = w.dead[k] + this.unit[k] * a; if (+s.wind) windLoad(w, +s.wind, this.t, F);
    const u = this.m.step(dt, F), f = memberForces(w.frame, u), i = worst(f), top = w.floors[w.spec.storeys][0] * 6, sway = u[top] * 1000; this.peak = Math.max(this.peak, Math.abs(sway)); this.high = Math.max(this.high, f[i].use); let lean = 0; for (let k = 1; k <= w.spec.storeys; k++) lean = Math.max(lean, Math.abs(u[w.floors[k][0] * 6] - u[w.floors[k - 1][0] * 6]) / w.storey);
    return { t: this.t, move: moved(u, this.rest), use: Float32Array.from(f, q => q.use), at: { ground: a, on: since < 24 ? 1 : 0 }, read: [{ label: 'Its natural rhythm', value: `${fix(towerHz(w), 2)} a second` }, { label: 'Roof is off centre by', value: `${fix(sway)} mm` }, { label: 'Furthest so far', value: `${fix(this.peak)} mm` }, { label: 'Most lean in one storey', value: `${fix(lean * 100, 2)}%`, bad: lean > 0.02 }, { label: `Hardest-working part: ${w.model.members[i].kind}`, value: pc(f[i].use), bad: f[i].use > 1 }, { label: 'Highest so far', value: pc(this.high), bad: this.high > 1 }] };
  }
}
class CircuitLive implements Live {
  shape: Shape; private r: ReturnType<typeof simulate>; private ids: string[]; private t = 0; private from: number; private len: number; private want: number; private hz: number; private led: number; private cap: number;
  constructor(s: Settings) {
    const c = structuredClone(designById('555-led-blinker')!.circuit), p = (ref: string) => c.parts.find(x => x.ref === ref)!; p('R2').params.R = `${s.r2}k`; p('C1').params.C = String(s.c1); const C = parseFloat(String(s.c1)) * 1e-6;
    this.want = 1.44 / ((1000 + 2 * +s.r2 * 1000) * C); const T = 1 / this.want; this.r = simulate(c, { mode: 'tran', tEnd: T * 4.2, steps: 4000 }); this.ids = c.parts.map(x => x.id); this.led = c.parts.indexOf(p('D1')); this.cap = this.r.netlist.pinNet[p('C1').id]['+'] ?? 0; this.hz = Object.values(this.r.freq)[0] || this.want;
    this.len = 1 / this.hz; this.from = T * 4.2 - 2 * this.len;
    const pins = c.parts.flatMap((x, i) => (compByKind(x.kind)?.pins ?? []).map((q, k) => ({ i, k, at: pinPos(x, q.at) }))), near = (q: number[]) => pins.find(a => Math.hypot(a.at[0] - q[0], a.at[1] - q[1]) < 0.05);
    this.shape = { spec: {}, board: { parts: c.parts.map(x => ({ ref: x.ref, kind: x.kind, x: x.x, y: x.y, rot: x.rot, value: String(x.params.R ?? x.params.C ?? x.params.V ?? '') })), wires: c.wires.map(w => { const a = near(w.pts[0]), b = near(w.pts[w.pts.length - 1]); return { pts: w.pts.flat(), net: this.r.netlist.wireNet[w.id] ?? 0, ...((q => ({ part: q?.i ?? -1, way: q ? ((q === b) === (q.k === 0) ? 1 : -1) : 0 }))([a, b].find(q => q && ['resistor', 'led', 'electrolytic'].includes(c.parts[q.i].kind)))) }; }) } };
  }
  step(dt: number, s: Settings): Tick {
    this.t += dt / +s.slow; const { time, nets, parts } = this.r, at = this.from + this.t % this.len; let lo = 0, hi = time.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (time[m] <= at) lo = m; else hi = m; }
    const amps = Float32Array.from(this.ids, id => parts[id]?.i[lo] ?? 0), v = Float32Array.from(nets, n => n?.[lo] ?? 0), led = Math.abs(amps[this.led]) * 1000;
    return { t: this.t, nets: v, amps, at: { led }, read: [{ label: 'Blinks, measured', value: `${fix(this.hz, 2)} a second` }, { label: 'Blinks, by the formula', value: `${fix(this.want, 2)} a second` }, { label: 'Current in the light', value: `${fix(led, 1)} mA` }, { label: 'Charge on C1', value: `${fix(v[this.cap], 2)} V` }] };
  }
}
class FabricLive implements Live {
  shape: Shape; private f; private size: number; private sim; private n = 0; private pct = 0;
  constructor(s: Settings) { this.f = findFabric(String(s.fabric)) ?? findFabric('silk')!; this.size = +s.size; this.sim = this.fresh(); this.shape = { spec: {}, cloth: { tris: this.sim.m.tris.slice(), n: this.sim.m.n, pos: this.sim.m.pos.slice(), colour: this.f.colour, name: this.f.name, knit: this.f.knit, thick: this.f.thickness } }; }
  private fresh() { const c = dropFabric(this.f, this.size, 24); c.o.substeps = 8; return c; }
  act() { this.sim = this.fresh(); this.n = this.pct = 0; }
  step(dt: number): Tick {
    if (this.sim.t < 9) this.sim.frame(Math.min(dt, 1 / 50)); if (this.n++ % 30 === 0) this.pct = drapePercent(this.sim); let low = Infinity; for (let i = 1; i < this.sim.m.pos.length; i += 3) low = Math.min(low, this.sim.m.pos[i]);
    return { t: this.sim.t, move: this.sim.m.pos.slice(), at: {}, read: [{ label: 'Weight', value: `${this.f.gsm} g/m²` }, { label: 'Stiffness', value: `${this.f.bend} gf·cm²/cm` }, { label: 'Stands out over the edge', value: this.sim.t > 1 ? `${fix(this.pct)}%` : '–' }, { label: 'Hangs down', value: `${fix(420 - low)} mm` }] };
  }
}
class BrakesLive implements Live {
  shape: Shape = { spec: {} }; private tr; private t = 0; private turn = 0;
  constructor(s: Settings) { this.tr = runHeat(s.state ? [String(s.state)] : [], { stops: 10 }); }
  act() { this.t = 0; }
  step(dt: number, s: Settings): Tick {
    const d = dt * +s.fast; this.t += d; if (this.t > traceDuration(this.tr)) this.t = 0; const g = (c: string) => sample(this.tr, c, this.t), v = g('speed'), mu = g('mu'); this.turn += v / 0.31 * d;
    return { t: this.t, at: { turn: this.turn, rotor: g('T_rotor'), pad: g('T_pad'), braking: g('braking'), v }, read: [{ label: 'Speed', value: `${fix(v * 3.6)} km/h` }, { label: 'Disc', value: `${fix(g('T_rotor'))} °C`, bad: g('T_rotor') > 500 }, { label: 'Pads', value: `${fix(g('T_pad'))} °C`, bad: g('T_pad') > 300 }, { label: 'Pad grip', value: fix(mu, 2), bad: mu < 0.336 }, { label: `Brake fluid (boils at ${fix(g('boil'))} °C)`, value: `${fix(g('T_fluid'))} °C`, bad: g('vapor') > 0.5 }] };
  }
}
export const makeLive = (id: SimId, s: Settings): Live => new ({ bridge: BridgeLive, tower: TowerLive, circuit: CircuitLive, fabric: FabricLive, brakes: BrakesLive }[id])(s);
export { AXLES, LORRY };
