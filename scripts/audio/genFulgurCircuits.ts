// Export the FULGUR amp and pedal schematics (services/elec/ampCircuits.ts) to the Rust engine, and
// simulate each one in the Electronics Lab to make the golden numbers the engine is tested against.
//
//   npx tsx scripts/audio/genFulgurCircuits.ts            → rust/plajah-audio/src/fulgur_circuits.rs
//   npx tsx scripts/audio/genFulgurCircuits.ts --golden   → also rust/plajah-audio/src/fulgur_golden.rs
//
// The netlists are flattened to the primitives fulgur_dk.rs solves, with the lab's own device laws
// and values, so the engine plays exactly the circuit the lab simulates and a builder can solder.

import { writeFileSync } from 'node:fs';
import { ALL_STAGES, AMPS, PEDALS, taper, type StageDef } from '../../services/elec/ampCircuits';
import { TRIODES, PENTODES, JFETS, OPAMPS, SPEAKERS, bjtModel, speakerElements } from '../../services/elec/audioModels';
import { netlist, netNames, type CPart } from '../../services/elec/circuit';
import { compByKind, parseSi } from '../../services/elec/components';
import { simulate } from '../../services/elec/sim';

const num = (x: number) => { if (!Number.isFinite(x)) throw new Error(`bad number ${x}`); const s = String(x); return /[.eE]/.test(s) ? s : `${s}.0`; };
const rustId = (id: string) => id.toUpperCase().replace(/[^A-Z0-9]/g, '_');

function P(p: CPart, k: string): number {
  const def = compByKind(p.kind)!.params.find(x => x.key === k)?.default ?? 0;
  return parseSi(p.params[k] ?? def);
}

interface Flat { nodes: number; els: string[]; devs: string[]; knobs: string[]; outPos: number; outNeg: number }

export function flatten(st: StageDef): Flat {
  const c = st.circuit; const nl = netlist(c); let next = nl.netCount;
  const els: string[] = []; const devs: string[] = []; const knobIdx = new Map<string, number>();
  st.knobs.forEach((k, i) => knobIdx.set(k.ref, i));
  const used = new Set<string>();
  for (const p of c.parts) {
    const N = (pin: string) => { const v = nl.pinNet[p.id]?.[pin]; if (v === undefined) throw new Error(`${st.id}: ${p.ref}.${pin} has no net`); return v; };
    switch (p.kind) {
      case 'resistor': els.push(`El::R(${N('1')}, ${N('2')}, ${num(Math.max(1e-3, P(p, 'R')))})`); break;
      case 'potentiometer': {
        const R = Math.max(1e-3, P(p, 'R')); const ki = knobIdx.get(p.ref);
        if (ki !== undefined) { els.push(`El::Pot(${N('1')}, ${N('W')}, ${N('2')}, ${num(R)}, ${ki})`); used.add(p.ref); }
        else { const pos = Math.min(1, Math.max(0, Number(p.params.pos ?? 0.5))); els.push(`El::R(${N('1')}, ${N('W')}, ${num(Math.max(0.1, R * pos))})`, `El::R(${N('W')}, ${N('2')}, ${num(Math.max(0.1, R * (1 - pos)))})`); }
        break;
      }
      case 'capacitor': case 'electrolytic': { const [a, b] = compByKind(p.kind)!.pins.map(q => q.name); els.push(`El::C(${N(a)}, ${N(b)}, ${num(P(p, 'C'))})`); break; }
      case 'dcsupply': case 'battery': {
        const R = p.kind === 'dcsupply' ? 0.05 : Math.max(0.01, P(p, 'Rint'));
        els.push(`El::R(${N('+')}, ${N('-')}, ${num(R)})`, `El::Idc(${N('+')}, ${N('-')}, ${num(P(p, 'V') / R)})`); break;
      }
      case 'signal': {
        const g = 1 / Math.max(1, P(p, 'Rout'));
        if (p.ref === st.input) els.push(`El::Iin(${N('+')}, ${N('-')}, ${num(g)})`); else els.push(`El::R(${N('+')}, ${N('-')}, ${num(1 / g)})`);
        break;
      }
      case 'jack': els.push(`El::R(${N('T')}, ${N('S')}, ${num(Math.max(1, P(p, 'Rin')))})`, `El::C(${N('T')}, ${N('S')}, ${num(P(p, 'Cc'))})`); break;
      case 'triode': {
        const m = TRIODES[String(p.params.tube ?? '12AX7')] ?? TRIODES['12AX7']; const [pl, g, k] = [N('P'), N('G'), N('K')];
        devs.push(`Dev::Triode { p: ${pl}, g: ${g}, k: ${k}, mu: ${num(m.mu)}, ex: ${num(m.ex)}, kg1: ${num(m.kg1)}, kp: ${num(m.kp)}, kvb: ${num(m.kvb)}, gk: ${num(m.gridK)} }`);
        if (st.parasitics !== false) els.push(`El::C(${g}, ${k}, ${num(m.cgk)})`, `El::C(${g}, ${pl}, ${num(m.cgp)})`, `El::C(${pl}, ${k}, ${num(m.cpk)})`);
        break;
      }
      case 'pentode': {
        const m = PENTODES[String(p.params.tube ?? 'EL34')] ?? PENTODES.EL34;
        devs.push(`Dev::Pentode { p: ${N('P')}, g1: ${N('G1')}, g2: ${N('G2')}, k: ${N('K')}, mu: ${num(m.mu)}, ex: ${num(m.ex)}, kg1: ${num(m.kg1)}, kg2: ${num(m.kg2)}, kp: ${num(m.kp)}, kvb: ${num(m.kvb)}, gk: ${num(m.gridK)} }`);
        break;
      }
      case 'diode': { const rect = p.params.type === 'rectifier'; devs.push(`Dev::Diode { a: ${N('A')}, k: ${N('K')}, is: ${num(rect ? 1e-9 : 2.5e-9)}, n: ${num(rect ? 1.8 : 1.75)} }`); break; }
      case 'npn': case 'pnp': {
        const m = bjtModel(String(p.params.material ?? 'silicon'), Math.max(1, Number(p.params.beta ?? 100)));
        devs.push(`Dev::Bjt { c: ${N('C')}, b: ${N('B')}, e: ${N('E')}, s: ${p.kind === 'pnp' ? '-1.0' : '1.0'}, is: ${num(m.is)}, bf: ${num(m.bf)}, br: ${num(m.br)}, n: ${num(m.n)}, leak: ${num(m.leak)} }`);
        break;
      }
      case 'njfet': { const m = JFETS[String(p.params.type ?? 'J201')] ?? JFETS.J201; devs.push(`Dev::Jfet { d: ${N('D')}, g: ${N('G')}, s: ${N('S')}, idss: ${num(m.idss)}, vp: ${num(m.vp)}, lambda: ${num(m.lambda)} }`); break; }
      case 'opamp': {
        const m = OPAMPS[String(p.params.type ?? 'TL072')] ?? OPAMPS.TL072; const x = next++;
        const RX = 1e3, gm = m.a0 / RX, CX = m.a0 / (2 * Math.PI * m.gbw * RX);
        els.push(`El::R(${N('+')}, ${N('-')}, ${num(m.rin)})`, `El::R(${x}, 0, ${num(RX)})`, `El::Vccs(${x}, ${N('+')}, ${N('-')}, ${num(gm)})`, `El::C(${x}, 0, ${num(CX)})`, `El::R(${N('OUT')}, 0, ${num(m.rout)})`);
        devs.push(`Dev::Opamp { x: ${x}, out: ${N('OUT')}, vpos: ${N('V+')}, vneg: ${N('V-')}, headroom: ${num(m.headroom)}, rout: ${num(m.rout)} }`);
        break;
      }
      case 'transformer': {
        const ct = p.params.ct !== 'no'; const Lp = P(p, 'Lp'), ratio = Math.max(1e-3, P(p, 'ratio')), k = Math.min(0.99999, Math.max(0.5, P(p, 'k')));
        const Rp = Math.max(1e-3, P(p, 'Rp')), Rs = Math.max(1e-3, P(p, 'Rs'));
        const ints = Array.from({ length: ct ? 3 : 2 }, () => next++);
        let wind: Array<[number, number]>; let Ls: number[];
        if (ct) {
          wind = [[ints[0], N('CT')], [N('CT'), ints[1]], [ints[2], N('S2')]]; Ls = [Lp / 4, Lp / 4, Lp / (ratio * ratio)];
          els.push(`El::R(${N('P1')}, ${ints[0]}, ${num(Rp / 2)})`, `El::R(${ints[1]}, ${N('P2')}, ${num(Rp / 2)})`, `El::R(${N('S1')}, ${ints[2]}, ${num(Rs)})`);
        } else {
          wind = [[ints[0], N('P2')], [ints[1], N('S2')]]; Ls = [Lp, Lp / (ratio * ratio)];
          els.push(`El::R(${N('P1')}, ${ints[0]}, ${num(Rp)})`, `El::R(${N('S1')}, ${ints[1]}, ${num(Rs)})`);
        }
        const Lm = Ls.flatMap((a, i) => Ls.map((b, j) => (i === j ? a : k * Math.sqrt(a * b))));
        els.push(`El::L(&[${wind.map(([a, b]) => `(${a}, ${b})`).join(', ')}], &[${Lm.map(num).join(', ')}])`);
        break;
      }
      case 'gspeaker': {
        const e = speakerElements(SPEAKERS[String(p.params.model)] ?? Object.values(SPEAKERS)[0], P(p, 'R')); const n1 = next++, n2 = next++;
        els.push(`El::R(${N('+')}, ${n1}, ${num(e.re)})`, `El::L(&[(${n1}, ${n2})], &[${num(e.le)}])`, `El::R(${n2}, ${N('-')}, ${num(e.res)})`, `El::L(&[(${n2}, ${N('-')})], &[${num(e.lces)}])`, `El::C(${n2}, ${N('-')}, ${num(e.cmes)})`);
        break;
      }
      case 'inductor': els.push(`El::L(&[(${N('1')}, ${N('2')})], &[${num(P(p, 'L'))}])`); break;
      case 'ground': case 'probe': case 'label': break;
      default: throw new Error(`${st.id}: part kind ${p.kind} (${p.ref}) is not supported by the real-time engine`);
    }
  }
  for (const k of st.knobs) if (!used.has(k.ref)) throw new Error(`${st.id}: knob ${k.name} → ${k.ref} is not a potentiometer in the circuit`);
  const pinOf = (spec: string) => {
    if (c.nets) { const id = netNames(c).get(spec); if (id === undefined) throw new Error(`${st.id}: no net ${spec}`); return id; }
    const [ref, pin] = spec.split('.'); const part = c.parts.find(q => q.ref === ref); if (!part) throw new Error(`${st.id}: no part ${ref}`); return nl.pinNet[part.id][pin];
  };
  const knobs = st.knobs.map(k => `Knob { name: "${k.name}", taper: Taper::${k.taper === 'lin' ? 'Lin' : k.taper === 'log' ? 'Log' : 'RevLog'}, invert: ${!!k.invert}, default: ${num(k.default)} }`);
  return { nodes: next - 1, els, devs, knobs, outPos: pinOf(st.output.pos), outNeg: st.output.neg ? pinOf(st.output.neg) : 0 };
}

function emit(): string {
  const out: string[] = [
    '//! GENERATED by scripts/audio/genFulgurCircuits.ts from services/elec/ampCircuits.ts — do not edit.',
    '//! The FULGUR amps and pedals, as the Electronics Lab simulates them.',
    '#![allow(clippy::all)]',
    'use crate::fulgur_dk::{Circuit, Dev, El, Knob, Taper};',
    '',
  ];
  for (const st of ALL_STAGES()) {
    const f = flatten(st);
    out.push(`/// ${st.title} (${st.id})`, `pub static ${rustId(st.id)}: Circuit = Circuit {`, `    id: "${st.id}",`, `    nodes: ${f.nodes},`,
      `    els: &[\n${f.els.map(e => `        ${e},`).join('\n')}\n    ],`, `    devs: &[\n${f.devs.map(e => `        ${e},`).join('\n')}\n    ],`,
      `    knobs: &[${f.knobs.join(', ')}],`, `    out_pos: ${f.outPos},`, `    out_neg: ${f.outNeg},`, `    os: ${st.os},`, '};', '');
  }
  out.push('/// An amp: its stages in signal order, and the source impedance each one sees from the last.', 'pub struct AmpDef { pub id: &\'static str, pub name: &\'static str, pub stages: &\'static [(&\'static Circuit, f64)] }', '');
  out.push('pub static AMPS: &[AmpDef] = &[');
  for (const a of AMPS) out.push(`    AmpDef { id: "${a.id}", name: "${a.name}", stages: &[${a.stages.map(s => `(&${rustId(s.id)}, ${num(srcZ(s))})`).join(', ')}] },`);
  out.push('];', '', 'pub static PEDALS: &[(&str, &Circuit)] = &[');
  for (const p of PEDALS()) out.push(`    ("${p.name}", &${rustId(p.id)}),`);
  out.push('];', '');
  return out.join('\n');
}
function srcZ(st: StageDef): number {
  const p = st.circuit.parts.find(q => q.ref === st.input)!; return Math.max(1, P(p, 'Rout'));
}

/** Golden numbers: each stage in the lab at 192 kHz, a 480 Hz sine at two levels. */
const GF = 480, GFS = 192000, GT = 0.04;
export function measure(y: number[], fs: number, f: number) {
  const per = Math.round(fs / f); const n = per * 8; const tail = y.slice(y.length - n);
  const dc = tail.reduce((s, v) => s + v, 0) / n;
  const h = [1, 2, 3].map(k => { let re = 0, im = 0; for (let i = 0; i < n; i++) { const ph = 2 * Math.PI * k * i / per; re += (tail[i] - dc) * Math.cos(ph); im += (tail[i] - dc) * Math.sin(ph); } return 2 * Math.hypot(re, im) / n; });
  return [dc, h[0], h[1], h[2], Math.max(...tail), Math.min(...tail)];
}
function golden(): string {
  const rows: string[] = [];
  for (const st0 of ALL_STAGES()) {
    // the lab plays the stage at the engine's default knob settings
    const st: StageDef = { ...st0, circuit: structuredClone(st0.circuit) };
    for (const k of st.knobs) { const p = st.circuit.parts.find(q => q.ref === k.ref)!; const t = taper(k.taper, k.default); p.params.pos = k.invert ? 1 - t : t; }
    const nl = netlist(st.circuit); const f = flatten(st);
    for (const lvl of [st.testLevel * 0.02, st.testLevel]) {
      const r = simulate(st.circuit, { mode: 'tran', tEnd: GT, steps: Math.round(GT * GFS), init: 'dc', inputs: { [st.input]: t => lvl * Math.sin(2 * Math.PI * GF * t) } });
      if (!r.converged) throw new Error(`${st.id} did not converge in the lab`);
      const y = r.nets[f.outPos].map((v, i) => v - (f.outNeg ? r.nets[f.outNeg][i] : 0)); void nl;
      const m = measure(y, GFS, GF);
      rows.push(`    ("${st.id}", ${num(lvl)}, [${m.map(x => num(+x.toPrecision(6))).join(', ')}]),`);
      console.log(st.id, lvl, m.map(x => +x.toPrecision(4)).join(' '));
    }
  }
  return ['//! GENERATED by scripts/audio/genFulgurCircuits.ts --golden: each stage simulated in the Electronics Lab', '//! (192 kHz, 480 Hz sine): (stage, input volts peak, [dc, h1, h2, h3, max, min]).', `pub const GOLDEN_FS: f64 = ${num(GFS)};`, `pub const GOLDEN_F: f64 = ${num(GF)};`, `pub const GOLDEN_T: f64 = ${num(GT)};`, 'pub static GOLDEN: &[(&str, f64, [f64; 6])] = &[', ...rows, '];', ''].join('\n');
}

const root = new URL('../../rust/plajah-audio/src/', import.meta.url);
writeFileSync(new URL('fulgur_circuits.rs', root), emit());
console.log('wrote fulgur_circuits.rs');
if (process.argv.includes('--golden')) { writeFileSync(new URL('fulgur_golden.rs', root), golden()); console.log('wrote fulgur_golden.rs'); }
