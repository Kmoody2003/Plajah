// One Action button for everything the world offers (G / RB by default; binds.ts 'grab'): lift a jar, take a torch,
// set a tent or a ship alight, cut a captive free, board a boat, climb a wall, drink at the spring.
//
// Each system that owns something usable registers a *source*: asked every scan with where Haru stands and faces,
// it returns what could be done near him (an Offer: a verb, where, how far it reaches, what it does). The scan keeps
// the best (nearest, most in front, highest priority) and the HUD always shows its button hint. Pressing Action
// does exactly the offer the hint shows, so hint and deed never disagree.
//
// Sources are cheap closures over their own systems (props.ts, camps.ts, naval.ts, quests.ts, traverse.ts …), so
// a new kind of thing to use is one `add()` in the place that builds it.
import * as THREE from 'three/webgpu';

export type OfferKind = 'lift' | 'throw' | 'fire' | 'torch' | 'free' | 'board' | 'climb' | 'use' | 'talk' | 'drink' | 'open';

export interface Offer {
  /** What the button does, as the hint shows it ("Take a torch", "Scale the wall"). */
  label: string;
  kind: OfferKind;
  /** Where it is (the hint's marker; distance and facing are scored from here). null: wherever Haru is. */
  at: THREE.Vector3 | null;
  /** How near Haru must be (m). Default 2. */
  reach?: number;
  /** Ties and overlaps: higher wins (quest steps 5, rescues 4, fire 3, climbing 2, lifting 1). */
  priority?: number;
  /** Must Haru face it? (in front within ~70°). Default true for things on the ground, false for `at: null`. */
  facing?: boolean;
  /** Do it. Return false if it turned out it couldn't (the press then falls through to the next offer). */
  act(): boolean | void;
}

export interface InteractSource {
  name: string;
  /** Offers near `p` (feet), facing `fwd` (unit, flat). Return [] when there's nothing. */
  offers(p: THREE.Vector3, fwd: THREE.Vector3): Offer[] | Offer | null;
}

export class Interactions {
  private sources: InteractSource[] = [];
  private ranked: Offer[] = [];
  /** The offer the hint shows now (null: nothing in reach). */
  current: Offer | null = null;
  /** Off while a cut-scene, a menu or a fight beat owns the button. */
  enabled = true;
  private _to = new THREE.Vector3();

  add(src: InteractSource) { this.remove(src.name); this.sources.push(src); return src; }
  remove(name: string) { this.sources = this.sources.filter((s) => s.name !== name); }

  /** Score every offer in reach and keep them best first. Call once a frame (it is a few distance checks). */
  scan(p: THREE.Vector3, fwd: THREE.Vector3) {
    this.ranked.length = 0;
    if (!this.enabled) { this.current = null; return null; }
    const scored: { o: Offer; s: number }[] = [];
    for (const src of this.sources) {
      let got: Offer[] | Offer | null = null;
      try { got = src.offers(p, fwd); } catch (e) { console.warn('[interact]', src.name, e); }
      if (!got) continue;
      for (const o of Array.isArray(got) ? got : [got]) {
        const reach = o.reach ?? 2;
        let d = 0, face = 1;
        if (o.at) {
          this._to.set(o.at.x - p.x, 0, o.at.z - p.z);
          d = this._to.length();
          if (d > reach || Math.abs(o.at.y - p.y) > Math.max(2.6, reach)) continue;
          face = d > 0.35 ? this._to.divideScalar(d).dot(fwd) : 1;
          if ((o.facing ?? true) && face < 0.3) continue;
        }
        // nearer, more in front, higher priority
        scored.push({ o, s: (o.priority ?? 0) * 10 - d / reach * 4 + face * 1.5 });
      }
    }
    scored.sort((a, b) => b.s - a.s);
    for (const x of scored) this.ranked.push(x.o);
    this.current = this.ranked[0] ?? null;
    return this.current;
  }

  /** The Action button: do the best offer (falling through any that decline). True if something happened. */
  press(): boolean {
    if (!this.enabled) return false;
    for (const o of this.ranked) if (o.act() !== false) return true;
    return false;
  }
}
