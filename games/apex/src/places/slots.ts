// Labrosse Street's storefronts: the front row on its shop side, across from the homes (docs/APEX_REAL_BUSINESSES_PLAN.md).
//
// Each one takes the place of one ordinary city building and keeps its footprint, so collisions, the map's skyline and the pavement stay
// as they are. `at` names that building by its place in city.json; tests/places.test.ts fails when the map no longer has it. The ids
// are the ones businesses claim (services/apexPlaces/core.ts SLOTS). Pure: no three.js here.
import type { PartRecipe } from '../../../../playkit/parts/types';

export interface CityLot { kind: string; slug: string; x: number; z: number; rotY: number; w: number; d: number; h: number; bx?: number; bz?: number }
export interface Slot {
  id: string;
  at: [number, number];
  /** the invented shop's sign: its row in playkit/materials/signage.ts SHOP_SIGNS */
  shop: number;
  floors: 1 | 2 | 3;
  wall: 'brick_red' | 'brick_buff';
  /** colour washed over the brick, as painted and weathered fronts have */
  tint: number;
  paint: number;
  awning: 'none' | 'stripe_green' | 'navy' | 'red' | 'charcoal' | 'tan' | 'green';
  cornice: 'none' | 'simple' | 'classic' | 'bracketed';
  /** a counter and a back bar inside, not shelves of goods */
  eats?: boolean;
}

const s = (n: number, at: [number, number], shop: number, floors: Slot['floors'], wall: Slot['wall'], tint: number, paint: number, awning: Slot['awning'], cornice: Slot['cornice'], eats = false): Slot =>
  ({ id: `labrosse-${String(n).padStart(2, '0')}`, at, shop, floors, wall, tint, paint, awning, cornice, eats });

/** In order along the street, from the south end. The shops are ones a neighbourhood street has, and no two are the same. */
export const LABROSSE: readonly Slot[] = [
  s(1, [6936.5, -316.6], 7, 2, 'brick_buff', 0xffffff, 0x24483a, 'green', 'classic'),          // Meridian Pharmacy
  s(2, [6934.4, -301.3], 26, 3, 'brick_red', 0xffffff, 0x2b2f36, 'stripe_green', 'bracketed'), // Oakley Grocers
  s(3, [6924.4, -289.1], 46, 1, 'brick_buff', 0xd9e2e4, 0x2f5d73, 'navy', 'simple'),           // Brightwater Pets
  s(4, [6919.1, -275.1], 12, 1, 'brick_red', 0xf0dfd2, 0x7a2222, 'red', 'simple', true),        // Silver Spoon Diner
  s(5, [6913.4, -261.2], 16, 2, 'brick_red', 0xe8e0dc, 0x1f1f21, 'charcoal', 'simple', true),   // Foundry Coffee
  s(6, [6907.4, -247.5], 1, 2, 'brick_buff', 0xfff3dc, 0x5a3d28, 'tan', 'classic', true),       // Harbor Light Bakery
  s(7, [6905.1, -232.2], 18, 2, 'brick_red', 0xffffff, 0x3a2350, 'none', 'bracketed'),         // Elm Street Records
  s(8, [6891.9, -205.2], 13, 2, 'brick_buff', 0xe4e0d6, 0x20405e, 'none', 'simple'),           // Downtown Cycles
  s(9, [6889.8, -189.8], 22, 2, 'brick_red', 0xf2e4da, 0x24402c, 'green', 'classic'),          // Lantern Bookshop
  s(10, [6879.1, -178.1], 25, 1, 'brick_buff', 0xffffff, 0x3f6f86, 'navy', 'simple'),          // Pearl Laundry
  s(11, [6876.5, -162.9], 17, 1, 'brick_red', 0xe6ded8, 0x8c2a24, 'none', 'simple'),           // Northside Barber
  s(12, [6868.6, -149.9], 3, 2, 'brick_red', 0xffffff, 0x4a3420, 'tan', 'bracketed'),          // Marlowe Hardware
  s(13, [6862, -136.4], 40, 2, 'brick_buff', 0xf6ead8, 0x2d5a34, 'red', 'simple', true),        // Casa Verde
];

/** The city building each storefront takes the place of. A slot whose building is gone is left out, and the ordinary street stays. */
export function matchSlots<T extends CityLot>(items: readonly T[], slots: readonly Slot[] = LABROSSE): Map<T, Slot> {
  const out = new Map<T, Slot>();
  for (const slot of slots) {
    const it = items.find((q) => q.kind === 'generic' && Math.hypot((q.bx ?? q.x) - slot.at[0], (q.bz ?? q.z) - slot.at[1]) < 0.5);
    if (it) out.set(it, slot);
  }
  return out;
}

export interface Front { x: number; z: number; yaw: number; width: number; depth: number }
/** The middle of a lot's street front, and the way it faces. The slots' buildings already face the street. */
export function frontOf(it: CityLot): Front {
  const cx = it.bx ?? it.x, cz = it.bz ?? it.z;
  return { x: cx + Math.sin(it.rotY) * it.d / 2, z: cz + Math.cos(it.rotY) * it.d / 2, yaw: it.rotY, width: it.w, depth: it.d };
}

/** One shop across the whole front: large panes, a door, a sign, and flats or a store room above. */
export function shopRecipe(slot: Slot, f: Front, room = 0.1): PartRecipe {
  const width = Math.round((f.width - room) * 10) / 10, bays = Math.max(2, Math.min(4, Math.round(width / 3.6)));
  return {
    family: 'building', seed: 1 + slot.shop,
    params: {
      wall: slot.wall, trim: 'limestone', width, depth: Math.max(6, Math.round((f.depth - room) * 10) / 10), floors: slot.floors, floorH: 3.4, groundH: 4.4,
      bay: Math.floor(width / bays * 100) / 100, shopBays: bays, window: 'single', winW: 0.5, winH: 0.58, sash: 'white', panes: '1x2',
      base: 'storefront', awning: slot.awning, cornice: slot.cornice, bands: 'base', lintels: true, piers: false, parapet: 0.7, party: 'both', plant: false,
      balconies: 'none', rooftop: slot.floors > 1 ? 'chimneys' : 'flat', roof: 'flat',
    },
  };
}
