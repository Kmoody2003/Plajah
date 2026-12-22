// The city's instanced building parts (InstanceVisibility batches) drawn from WebGPU render bundles (playkit/render/renderBundles.ts).
//
// A batch joins a bundle only once it is warm: it has had instances on screen (so its shaders were asked for) and the background shader builder
// has nothing pending. Recording a bundle builds any missing shader in-frame, which would freeze the drive. Batches join in chunks of CHUNK, so a
// newcomer re-records only its chunk. Inside a bundle a batch stays visible; culling writes its instance count into its indirect argument buffer.
//
// Measured before this (2026-12-22, RTX 4070 laptop, Ironport race): 1,550 city draws in the view pass at ~50 µs of CPU each.
import * as THREE from 'three/webgpu';
import type { InstanceVisibility } from './instanceVisibility';

const CHUNK = 256;
/** most batches moved in per step: each move re-records its chunk on the next frame */
const MOVES_PER_STEP = 512;

export class CityBundles {
  private chunks: Array<{ group: THREE.BundleGroup; members: InstanceVisibility[] }> = [];
  private waiting: InstanceVisibility[] = [];
  private nextAt = 0;
  /** batches drawn from bundles */
  adopted = 0;
  enabled = true;

  constructor(private readonly parent: THREE.Object3D) {}

  /** a new city batch (indirect ones only; others stay as they are) */
  track(b: InstanceVisibility): void { if (b.isIndirect) this.waiting.push(b); }

  /** call once a frame; `buildsIdle`: no shader build pending or queued */
  step(nowMs: number, buildsIdle: boolean): void {
    if (!this.enabled || !this.waiting.length || !buildsIdle || nowMs < this.nextAt) return;
    this.nextAt = nowMs + 400;
    let moved = 0;
    for (let i = 0; i < this.waiting.length && moved < MOVES_PER_STEP; ) {
      const b = this.waiting[i];
      if (!b.everLive || b.mesh.parent !== this.parent) { i++; continue; }   // not warm yet, or the city was rebuilt under it
      let c = this.chunks[this.chunks.length - 1];
      if (!c || c.members.length >= CHUNK) {
        const group = new THREE.BundleGroup();
        group.name = 'city-bundle';
        this.parent.add(group);
        c = { group, members: [] };
        this.chunks.push(c);
      }
      b.bundled = true;
      b.mesh.visible = true;                                     // its instance count (indirect) decides what draws
      c.group.add(b.mesh);                                       // moves it out of the plain city group
      c.members.push(b);
      c.group.needsUpdate = true;
      this.waiting[i] = this.waiting[this.waiting.length - 1];
      this.waiting.pop();
      moved++; this.adopted++;
    }
  }

  /** the city is being rebuilt: forget everything (its group is cleared by the caller) */
  reset(): void {
    for (const c of this.chunks) c.group.removeFromParent();
    this.chunks = [];
    this.waiting = [];
    this.adopted = 0;
  }

  /** take every batch back out of the bundles (regionViewer.bundles(false), A/B) */
  release(): void {
    for (const c of this.chunks) {
      for (const b of c.members) {
        this.parent.add(b.mesh);
        b.bundled = false;
        b.mesh.visible = false;                                  // the next culling pass shows it again if it has instances
        this.waiting.push(b);
      }
      c.group.removeFromParent();
    }
    this.chunks = [];
    this.adopted = 0;
  }

  stats(): { chunks: number; adopted: number; waiting: number } { return { chunks: this.chunks.length, adopted: this.adopted, waiting: this.waiting.length }; }
}
