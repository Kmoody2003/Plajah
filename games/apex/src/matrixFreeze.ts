// Scene-graph matrix freezing for big, mostly static groups. three recomposes every object's local matrix (position, rotation, scale)
// each frame while matrixAutoUpdate is on, then multiplies it into the world matrix: the Apex street furniture alone is ~8,000 objects,
// 2.6 ms of a 16.7 ms frame on a laptop CPU (scripts/apex-replay-look.mjs, scene stats), and almost none of it ever moves.
// A freezer watches a group: an object whose transform has not changed across checks at least `stableMs` apart stops auto-updating
// (its matrix is composed once more, then left), and a rolling sweep (a slice of the objects each frame) unfreezes any frozen object
// whose position / rotation / scale differs from what it was frozen with, so code that moves something later still works (after at most
// one sweep). New children (streamed districts) are picked up by a rescan every `rescanMs`. Objects that manage their own matrix
// (matrixAutoUpdate already off when first seen) are never touched. The root is watched too: three's updateMatrix() flags the world
// matrix, which forces every descendant to multiply its world matrix again, so a still root (and a still scene above it) is what lets
// the frozen subtree skip the work.
import * as THREE from 'three';

interface Entry { o: THREE.Object3D; snap: Float64Array; seenAt: number; frozen: boolean }

function snapOf(o: THREE.Object3D, out: Float64Array): Float64Array {
  const p = o.position, q = o.quaternion, s = o.scale;
  out[0] = p.x; out[1] = p.y; out[2] = p.z; out[3] = q.x; out[4] = q.y; out[5] = q.z; out[6] = q.w; out[7] = s.x; out[8] = s.y; out[9] = s.z;
  return out;
}
function same(o: THREE.Object3D, a: Float64Array): boolean {
  const p = o.position, q = o.quaternion, s = o.scale;
  return a[0] === p.x && a[1] === p.y && a[2] === p.z && a[3] === q.x && a[4] === q.y && a[5] === q.z && a[6] === q.w && a[7] === s.x && a[8] === s.y && a[9] === s.z;
}

export class MatrixFreezer {
  private entries: Entry[] = [];
  private known = new WeakSet<THREE.Object3D>();
  private cursor = 0;
  private lastScan = -Infinity;
  frozen = 0;

  constructor(private root: THREE.Object3D, private opts: { slice?: number; stableMs?: number; rescanMs?: number } = {}) {}

  private scan(now: number): void {
    this.root.traverse((o) => {
      if (this.known.has(o)) return;
      this.known.add(o);
      if (!o.matrixAutoUpdate) return;                                   // manages its own matrix
      this.entries.push({ o, snap: snapOf(o, new Float64Array(10)), seenAt: now, frozen: false });
    });
    // drop objects no longer under the root (a district rebuilt)
    if (this.entries.length) {
      const keep: Entry[] = [];
      for (const e of this.entries) { let p: THREE.Object3D | null = e.o; while (p && p !== this.root) p = p.parent; if (p || e.o === this.root) keep.push(e); else { if (e.frozen) e.o.matrixAutoUpdate = true; this.known.delete(e.o); } }
      this.entries = keep;
      if (this.cursor >= keep.length) this.cursor = 0;
    }
    this.frozen = this.entries.reduce((n, e) => n + (e.frozen ? 1 : 0), 0);
    this.lastScan = now;
  }

  /** call once a frame (before the render); `now` in ms */
  step(now: number): void {
    if (now - this.lastScan > (this.opts.rescanMs ?? 5000)) this.scan(now);
    const n = this.entries.length;
    if (!n) return;
    const slice = Math.min(n, this.opts.slice ?? 600), stable = this.opts.stableMs ?? 3000;
    if (this.cursor >= n) this.cursor = 0;
    for (let k = 0; k < slice; k++) {
      const e = this.entries[this.cursor];
      this.cursor = (this.cursor + 1) % n;
      if (!e) continue;
      if (e.frozen) {
        if (!same(e.o, e.snap)) { e.frozen = false; e.o.matrixAutoUpdate = true; snapOf(e.o, e.snap); e.seenAt = now; this.frozen--; }
      } else if (!same(e.o, e.snap)) { snapOf(e.o, e.snap); e.seenAt = now; }
      else if (now - e.seenAt >= stable) {
        e.o.updateMatrix();                                              // the matrix as it stands, then left alone
        e.o.matrixWorldNeedsUpdate = true;
        e.o.matrixAutoUpdate = false;
        e.frozen = true; this.frozen++;
      }
    }
  }

  /** hand every object back to three's per-frame update */
  release(): void { for (const e of this.entries) if (e.frozen) { e.o.matrixAutoUpdate = true; e.frozen = false; } this.frozen = 0; }
}
