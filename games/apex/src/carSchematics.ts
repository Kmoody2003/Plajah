// The grid's cars arriving as glowing schematics (playkit/render/schematic.ts): each is drawn in light on its own grid slot, stands there as a drawing while its real body
// loads, and is manufactured in one sweep of light when the body is in and the camera is on it. The broadcast is timed to it, so a load reads as part of the show.
import * as THREE from 'three/webgpu';
import { Schematic, SchematicClock, loadSchematic, type SchematicData } from '../../../playkit/render/schematic';

const BASE = '/games/apex/car/schematics/';
export const carSchematicFile = (id: string): Promise<SchematicData | null> => (/^[\w-]+$/.test(id) ? loadSchematic(`${BASE}${id}.sch`) : Promise.resolve(null));
/** when a car's moment has come: `draw` the pen starts, `reveal` it may turn into the real car (it still waits for the body) */
export interface CarCue { draw: boolean; reveal: boolean }
interface Item { car: THREE.Group; view: Schematic | null; clock: SchematicClock; ready: () => boolean; from: number; gaveUp: boolean; quick: boolean; hid: Set<THREE.Object3D> }

export class CarSchematics {
  enabled = true;
  private items = new Map<THREE.Object3D, Item>();
  private seconds = 0;
  constructor(private readonly compile?: (o: THREE.Object3D) => unknown) {}

  /** `car` holds a stand-in now and its real body later; `ready`: the body is in, its shaders too. `quick`: no show is on, so a car that is there almost at once is simply there */
  add(car: THREE.Group, id: string, paint: THREE.ColorRepresentation, ready: () => boolean, quick = false): void {
    if (!this.enabled || this.items.has(car)) return;
    const it: Item = { car, view: null, clock: new SchematicClock(), ready, from: performance.now(), gaveUp: false, quick, hid: new Set() };
    this.items.set(car, it);
    void carSchematicFile(id).then((d) => {
      if (this.items.get(car) !== it) return;
      if (!d) { it.gaveUp = true; return; }
      it.view = new Schematic(d, paint); it.view.group.userData.farCar = it.view.group.userData.schematic = it.view.group.userData.neverSitsOut = true;                 // not a body: the far-car swap leaves it alone
      car.add(it.view.group); void this.compile?.(it.view.group); it.view.set(it.clock.s, 0);
    });
  }
  /** a schematic stands for this car now: neither its stand-in nor a far copy should show */
  has(car: THREE.Object3D): boolean { return this.items.has(car); }
  /** how many cars are still waiting on their real body to replace the loading blueprint schematic */
  get activeCount(): number { return this.items.size; }
  /** every car's drawing is on hand (or its body is) */
  get drawn(): boolean { for (const i of this.items.values()) if (!i.view && !i.gaveUp && !i.ready()) return false; return true; }
  /** for the broadcast's graphics: how far along a car is, 0..1, or null once it is a car */
  progress(car: THREE.Object3D): number | null { const i = this.items.get(car); if (!i) return null; const s = i.clock.s; return s.draw * 0.6 + (s.phase === 'revealing' ? 0.3 + 0.1 * s.sweep : s.phase === 'held' ? Math.min(0.3, (performance.now() - i.from) / 40000) : 0); }

  step(dt: number, cue: (car: THREE.Object3D) => CarCue): void {
    if (!this.items.size) return;
    this.seconds += dt;
    for (const it of [...this.items.values()]) {
      const { car, clock, view } = it;
      if (!car.parent) { this.drop(it); continue; }
      if (it.gaveUp) { this.drop(it); continue; }                                      // no drawing for this one: the stand-in and the body as before
      if (it.quick && clock.s.phase === 'waiting' && it.ready()) { this.drop(it); continue; }
      const c = cue(car); if (c.draw && view && (!it.quick || performance.now() - it.from > 300)) clock.begin();
      const s = clock.step(dt, it.ready(), c.reveal), real = s.phase === 'revealing' || s.phase === 'done';
      if (real) { for (const o of it.hid) o.visible = true; it.hid.clear(); }
      else for (const o of car.children) if (o !== view?.group && o.userData.farCar !== true && o.visible) { o.visible = false; it.hid.add(o); }
      view?.set(s, this.seconds);
      if (s.phase === 'done') this.drop(it);
    }
  }
  /** the race is on: whatever is left becomes its car now */
  finish(): void { for (const it of [...this.items.values()]) this.drop(it); }
  private drop(it: Item): void { this.items.delete(it.car); it.view?.dispose(); for (const o of it.hid) o.visible = true; it.hid.clear(); }
}
