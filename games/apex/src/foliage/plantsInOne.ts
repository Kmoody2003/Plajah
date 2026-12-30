// Every grown tree of the map in two draws (bark, leaves), every distant tree card in one, every palm crown in one (playkit/render/manyShapes.ts).
// The fields and the map's squares fill and hide their own meshes as before; this draws them. Off: ?oneplant=0, or window.plantsInOne.turn(false).
import * as THREE from 'three/webgpu';
import { frameUniform as uniform } from '../../../../playkit/render/frameUniform';
import { canDrawMany, canJoin, ManyShapes } from '../../../../playkit/render/manyShapes';
import { layerSize, PictureLayers } from '../../../../playkit/render/pictureLayers';
import { createApexEzTreeTslMaterial, createApexTreeCardLodTslMaterial } from '../tsl/worldTsl';
import type { ApexRegionTslContext } from '../tsl/webgpuRuntime';

interface Wear { kind: 'bark' | 'leaf'; type: string; map: THREE.Texture; normalMap: THREE.Texture; roughnessMap?: THREE.Texture; color: number; own: boolean }
const u = { uTime: uniform(0), uWind: uniform(0.3), uFadeStart: uniform(234), uFadeEnd: uniform(260) };
const grove: THREE.InstancedMesh[] = []; let changed = false, clock: object | null = null, clockAt = 0;

/** a tree field's mesh, with what it wears noted on its material; one with a material of its own keeps its own draw */
export function joinGrove(im: THREE.InstancedMesh | import('three').InstancedMesh, m: import('three').Material): void { if (m.userData.grove) { grove.push(im as THREE.InstancedMesh); im.userData.grove = m.userData.grove; } }
export const groveChanged = (): void => { changed = true; };
export function groveFade(start: number, end: number): void { u.uFadeStart.value = start; u.uFadeEnd.value = end; }
/** the time every field sways by: whichever field ticks first carries it on, another takes over when that one is gone */
export function groveTime(field: object, dt: number, had: number, wind: number): number {
  const now = performance.now(); if (clock !== field && (!clock || now - clockAt > 1000)) { clock = field; u.uTime.value = Math.max(u.uTime.value as number, had); }
  if (clock === field) { (u.uTime.value as number) += dt; clockAt = now; u.uWind.value = wind; } return u.uTime.value as number;
}

export interface PlantsInOneOptions { renderer: object; scene: THREE.Object3D; ctx: ApexRegionTslContext; player: () => THREE.Camera; hidden: (m: THREE.InstancedMesh) => boolean; /** the map's squares of plants */ squares: () => { m: THREE.InstancedMesh }[]; /** where palms stand, and what their crowns wear */ roots: () => THREE.Object3D[]; palm: () => THREE.Material }

export class PlantsInOne {
  readonly sets: Partial<Record<'bark' | 'leaf' | 'cards' | 'palms', ManyShapes>> = {}; on = true;
  private readonly layers: Partial<Record<string, { type: string[]; pics: PictureLayers[] }>> = {}; private frame = 0; private looks = 0; private readonly lengths = new Map<string, number>(); private had = new Map<string, THREE.InstancedMesh[]>();
  static can(renderer: object): boolean { return canDrawMany(renderer); }
  constructor(private readonly o: PlantsInOneOptions) {}

  update(): void {
    if (this.frame++ % 20 === 0) this.look();
    if (changed) { changed = false; this.sets.bark?.refresh(); this.sets.leaf?.refresh(); }
  }
  turn(on: boolean): void { this.on = on; for (const s of Object.values(this.sets)) s.turn(on); }
  get stats(): Record<string, ManyShapes['stats']> { return Object.fromEntries(Object.entries(this.sets).map(([k, s]) => [k, s.stats])); }

  /** what there is to draw now; a set starts once all its pictures are there */
  private look(): void {
    const inScene = (m: THREE.Object3D): boolean => { let p: THREE.Object3D | null = m; while (p && p !== this.o.scene) p = p.parent; return !!p; };
    for (let i = grove.length - 1; i >= 0; i--) if (!grove[i].parent) grove.splice(i, 1);
    const trees = grove.filter((m) => inScene(m) && canJoin(m)), squares = this.o.squares().map((c) => c.m).filter((m) => m.count > 0 && inScene(m) && canJoin(m)), palm = this.o.palm();
    for (const kind of ['bark', 'leaf'] as const) this.join(kind, trees.filter((m) => m.userData.grove.kind === kind), (m) => m.userData.grove as Wear);
    this.join('cards', squares.filter((m) => m.userData.card), (m) => m.userData.card as Wear);
    if (this.looks++ % 6 === 0) { const palms: THREE.InstancedMesh[] = []; for (const r of this.o.roots()) r.traverse((o) => { const m = o as THREE.InstancedMesh; if (m.material === palm && m.isInstancedMesh && m.count && inScene(m) && canJoin(m)) palms.push(m); }); this.join('palms', palms, null); }
  }
  private join(name: 'bark' | 'leaf' | 'cards' | 'palms', list: THREE.InstancedMesh[], wear: ((m: THREE.InstancedMesh) => Wear) | null): void {
    const was = this.had.get(name); let set = this.sets[name]; const lay = this.layers[name]; if (lay) for (const p of lay.pics) p.step();
    const n = this.lengths.get(name); this.lengths.set(name, list.length); if (n !== list.length && list.length < 1.25 * (was?.length ?? 0) && list.length > 0.75 * (was?.length ?? 0)) return;   // the map is still coming in: what is new draws itself until the list has settled, or grown by a quarter
    if (set && wear && list.some((m) => !lay!.type.includes(wear(m).type))) {     // more pictures have come with a new part of the map: begin again with all of them
      if (list.some((m) => !(wear(m).map.image as { width?: number } | null)?.width)) return; set.dispose(); set = undefined; for (const p of lay!.pics) p.dispose(); delete this.sets[name]; delete this.layers[name]; this.had.delete(name);
    }
    if (!list.length && !set || (set && was && was.length === list.length && was.every((m, i) => m === list[i]))) return;
    if (!set) {
      let material: THREE.Material, layer: ((m: THREE.InstancedMesh) => { layer: number; scale: [number, number] }) | undefined;
      if (wear) { const made = this.wearLayers(name as 'bark', list, wear); if (!made) return; ({ material, layer } = made); } else material = list[0].material as THREE.Material;
      set = this.sets[name] = new ManyShapes({ name: 'plants-in-one-' + name, material, layer, castShadow: name !== 'cards', copies: name === 'cards' ? 16_000 : name === 'palms' ? 1024 : 1600, root: this.o.scene, player: this.o.player, hidden: this.o.hidden,
        own: name === 'leaf' ? (m) => { const c = (m.userData.grove as Wear).own ? m.geometry.attributes.color : null; return c ? (i) => c.getX(i) : null; } : undefined });
      this.o.scene.add(set.mesh); set.enabled = this.on;
    }
    set.set(list); this.had.set(name, list);
  }
  private wearLayers(name: 'bark' | 'leaf' | 'cards', list: THREE.InstancedMesh[], wear: (m: THREE.InstancedMesh) => Wear): { material: THREE.Material; layer: (m: THREE.InstancedMesh) => { layer: number; scale: [number, number] } } | null {
    let lay = this.layers[name];
    if (!lay) {
      const kinds = new Map<string, Wear>(); for (const m of list) kinds.set(wear(m).type, wear(m)); const all = [...kinds.values()], sizes = all.map((w) => w.map.image as { width: number; height: number });
      if (sizes.some((s) => !s?.width)) return null; const size = layerSize(sizes), wraps = name !== 'cards'; if (wraps && sizes.some((s) => s.width !== size || s.height !== size)) return null;   // a picture that repeats must fill its layer
      const make = (pick: (w: Wear) => THREE.Texture, srgb: boolean, label: string): PictureLayers => new PictureLayers(this.o.renderer, all.map(pick), { size, srgb, wrap: all[0].map.wrapS, anisotropy: pick(all[0]).anisotropy, label: `${name}-${label}` });
      const pics = [make((w) => w.map, true, 'colour')]; if (wraps) pics.push(make((w) => w.normalMap, false, 'normal')); if (name === 'leaf') pics.push(make((w) => w.roughnessMap!, false, 'rough'));
      lay = this.layers[name] = { type: [...kinds.keys()], pics }; (lay as { colors?: number[] }).colors = all.map((w) => w.color);
    }
    for (const p of lay.pics) p.step(); if (!lay.pics.every((p) => p.ready)) return null;
    const { ctx } = this.o, [map, normalMap, roughnessMap] = lay.pics.map((p) => p.texture), colors = (lay as { colors?: number[] }).colors, { type, pics } = lay;
    const material = name === 'cards' ? createApexTreeCardLodTslMaterial({ map }, ctx.foliage, ctx.gi)
      : createApexEzTreeTslMaterial({ kind: name, map, colorHex: 0xffffff, roughness: name === 'bark' ? 0.92 : 0.84, alphaTest: 0.35, ...u, fU: ctx.foliage, gi: ctx.gi, layers: { map, normalMap, roughnessMap, colors } });
    return { material: material as unknown as THREE.Material, layer: (m) => { const i = type.indexOf(wear(m).type); return { layer: i, scale: pics[0].scale(i) }; } };
  }
}
