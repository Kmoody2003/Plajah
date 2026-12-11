// Starter-design plumbing shared by designs.ts and guitarDesigns.ts: the Design record and the
// Builder that places parts and draws orthogonal wires pin to pin.

import { type Pt, compByKind, compDefaults } from './components';
import { type Circuit, type CPart, type CWire, pinPos } from './circuit';
import type { SimOptions } from './sim';

export interface Design { id: string; title: string; about: string; circuit: Circuit; sim: SimOptions; licence: 'CC0-1.0'; tags: string[]; pairs: Array<[string, string]> }

type PinRef = [string, string];
export class Builder {
  parts: CPart[] = []; wires: CWire[] = []; pairs: Array<[string, string]> = []; private g = 0;
  part(kind: string, ref: string, x: number, y: number, rot = 0, params: Record<string, number | string> = {}) {
    const def = compByKind(kind)!; this.parts.push({ id: ref, kind, ref, x, y, rot, params: { ...compDefaults(def), ...params } }); return this;
  }
  /** A ground symbol whose pin sits at (x, y). */
  gnd(x: number, y: number): string { const ref = `GND${++this.g}`; this.part('ground', ref, x, y + 1); return ref; }
  pin([ref, name]: PinRef): Pt {
    const p = this.parts.find(q => q.ref === ref)!; const at = compByKind(p.kind)!.pins.find(q => q.name === name)!.at; return pinPos(p, at);
  }
  /** Orthogonal wire from pin to pin through optional waypoints; corners go horizontal-first ('hv') or vertical-first ('vh'). */
  w(a: PinRef, b: PinRef, via: Pt[] = [], mode: 'hv' | 'vh' = 'hv') {
    const raw = [this.pin(a), ...via, this.pin(b)]; const pts: Pt[] = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      const p = pts[pts.length - 1], q = raw[i];
      if (p[0] !== q[0] && p[1] !== q[1]) pts.push(mode === 'hv' ? [q[0], p[1]] : [p[0], q[1]]);
      pts.push(q);
    }
    // Drop repeated and collinear middle points.
    const out: Pt[] = [];
    for (const p of pts) {
      if (out.length && out[out.length - 1][0] === p[0] && out[out.length - 1][1] === p[1]) continue;
      if (out.length >= 2) { const [a0, b0] = [out[out.length - 2], out[out.length - 1]]; if ((a0[0] === b0[0] && b0[0] === p[0]) || (a0[1] === b0[1] && b0[1] === p[1])) out.pop(); }
      out.push(p);
    }
    this.wires.push({ id: `w${this.wires.length + 1}`, pts: out }); this.pairs.push([`${a[0]}.${a[1]}`, `${b[0]}.${b[1]}`]); return this;
  }
  done(name: string): Circuit { return { name, parts: this.parts, wires: this.wires }; }
}
