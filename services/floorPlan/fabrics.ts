/**
 * Linens and fabrics — the sizing math planners do by hand, plus per-piece rental ranges.
 *
 * Linen size = table top + 2 × drop. Standard drops at 30" table height: lap 10-12", half 15-16", floor 29-30"
 * (rounded down to the nearest stocked size so cloths don't puddle). Rental houses stock fixed sizes, so we pick the
 * smallest stocked cloth that reaches the target drop without exceeding the floor.
 */
import type { EventBrief, FabricId } from './model';
import type { Fixture } from './fixtures';

export interface Fabric { id: FabricId; name: string; multiplier: number; note: string; sheen: number }

/** Price multipliers are relative to standard polyester. */
export const FABRICS: Fabric[] = [
  { id: 'POLYESTER', name: 'Polyester (standard)', multiplier: 1, sheen: 0.1, note: 'Most affordable; widest color range.' },
  { id: 'LAMOUR', name: 'Lamour (matte satin)', multiplier: 1.6, sheen: 0.35, note: 'Soft drape, subtle sheen; wedding standard upgrade.' },
  { id: 'SATIN', name: 'Bridal satin', multiplier: 1.8, sheen: 0.6, note: 'High sheen; shows wrinkles — steam on site.' },
  { id: 'CRINKLE_TAFFETA', name: 'Crinkle taffeta', multiplier: 2.2, sheen: 0.5, note: 'Textured; hides wrinkles well.' },
  { id: 'VELVET', name: 'Velvet', multiplier: 3, sheen: 0.4, note: 'Heavy, rich; autumn/winter galas.' },
  { id: 'SEQUIN', name: 'Sequin', multiplier: 3.5, sheen: 0.9, note: 'Statement; best for sweetheart/cake/head tables.' },
  { id: 'LINEN', name: 'Linen-look / natural', multiplier: 2.2, sheen: 0.05, note: 'Organic, rustic-luxe; wrinkles by design.' },
  { id: 'SPANDEX', name: 'Spandex (fitted)', multiplier: 1.3, sheen: 0.2, note: 'Highboys and modern looks; no ironing.' },
  { id: 'BURLAP', name: 'Burlap', multiplier: 1.2, sheen: 0, note: 'Rustic; runners and overlays more than full cloths.' },
  { id: 'CHIFFON', name: 'Chiffon (overlay/drape)', multiplier: 1.8, sheen: 0.3, note: 'Ceiling swags, chair sashes, sheer overlays.' },
];
export const fabric = (id: FabricId): Fabric => FABRICS.find(f => f.id === id) || FABRICS[0];

/** Stocked round cloth diameters (in) and rental [eco, std, prem] for polyester. */
export const ROUND_CLOTHS: { size: number; price: [number, number, number] }[] = [
  { size: 70, price: [6, 9, 14] }, { size: 85, price: [7, 10, 15] }, { size: 90, price: [8, 12, 18] },
  { size: 96, price: [9, 13, 19] }, { size: 108, price: [10, 15, 22] }, { size: 120, price: [12, 18, 28] },
  { size: 126, price: [13, 20, 30] }, { size: 132, price: [14, 22, 34] },
];
/** Stocked rectangular cloths (w × l in). */
export const RECT_CLOTHS: { w: number; l: number; price: [number, number, number] }[] = [
  { w: 54, l: 54, price: [5, 7, 11] }, { w: 60, l: 120, price: [8, 11, 16] }, { w: 90, l: 132, price: [12, 17, 26] },
  { w: 90, l: 156, price: [14, 19, 30] }, { w: 120, l: 120, price: [14, 20, 30] }, { w: 90, l: 90, price: [9, 13, 19] },
];

export const DROP_IN: Record<EventBrief['linenDrop'], number> = { LAP: 12, HALF: 15, FLOOR: 30 };

export interface LinenSpec {
  kind: 'ROUND' | 'RECT' | 'SPANDEX' | 'NONE';
  label: string;
  /** Actual drop achieved (in) after snapping to stock. */
  dropIn: number;
  price: [number, number, number];
}

/**
 * Pick the stocked cloth for a table. Highboys default to fitted spandex; farm tables go bare (runner only).
 * For floor-length, the cloth must not exceed the table height (would puddle) — we pick the largest stock size
 * whose drop ≤ height, and the smallest ≥ target otherwise.
 */
export function linenFor(f: Fixture, drop: EventBrief['linenDrop'], fabricId: FabricId): LinenSpec {
  const mult = fabric(fabricId).multiplier;
  const scale = (p: [number, number, number]) => p.map(v => Math.round(v * mult * 100) / 100) as [number, number, number];
  if (!f.top) return { kind: 'NONE', label: 'No linen', dropIn: 0, price: [0, 0, 0] };
  if (f.id === 'farm_8') return { kind: 'NONE', label: 'Bare wood (runner only)', dropIn: 0, price: [0, 0, 0] };
  if (f.id.startsWith('highboy') && (fabricId === 'SPANDEX' || drop === 'FLOOR')) {
    // Fitted covers are priced as spandex whatever fabric the room's rounds use.
    return { kind: 'SPANDEX', label: `Spandex fitted cover (${f.top.kind === 'ROUND' ? f.top.diameter : 30}" × 42")`, dropIn: f.top.heightIn, price: [9, 14, 22] };
  }
  const target = Math.min(DROP_IN[drop], f.top.heightIn);
  if (f.top.kind === 'ROUND') {
    const top = f.top.diameter;
    const ok = ROUND_CLOTHS.filter(c => (c.size - top) / 2 <= f.top!.heightIn);
    const pick = ok.find(c => (c.size - top) / 2 >= target - 1) || ok[ok.length - 1] || ROUND_CLOTHS[ROUND_CLOTHS.length - 1];
    const achieved = (pick.size - top) / 2;
    return { kind: 'ROUND', label: `${pick.size}" round ${fabric(fabricId).name.toLowerCase()}`, dropIn: achieved, price: scale(pick.price) };
  }
  const { widthIn, lengthIn, heightIn } = f.top;
  const fits = RECT_CLOTHS.filter(c => (c.w - widthIn) / 2 <= heightIn && (c.l - lengthIn) / 2 <= heightIn && c.w >= widthIn && c.l >= lengthIn);
  const pick = fits.find(c => Math.min((c.w - widthIn) / 2, (c.l - lengthIn) / 2) >= target - 1)
    || fits.sort((a, b) => b.w * b.l - a.w * a.l)[0] || RECT_CLOTHS[3];
  return { kind: 'RECT', label: `${pick.w}"×${pick.l}" ${fabric(fabricId).name.toLowerCase()}`, dropIn: Math.min((pick.w - widthIn) / 2, (pick.l - lengthIn) / 2), price: scale(pick.price) };
}

/** Table-dressing add-ons, per unit [eco, std, prem] USD. */
export const DRESSING = {
  napkin: { name: 'Cloth napkin (20"×20")', price: [0.6, 1, 1.75] as [number, number, number] },
  runner: { name: 'Table runner', price: [4, 8, 18] as [number, number, number] },
  overlay: { name: 'Overlay (sequin / chiffon / lace)', price: [8, 15, 30] as [number, number, number] },
  chairCover: { name: 'Chair cover (spandex/poly)', price: [1.5, 2.5, 4] as [number, number, number] },
  chairSash: { name: 'Chair sash', price: [0.75, 1.5, 3] as [number, number, number] },
  charger: { name: 'Charger plate', price: [0.75, 1.5, 3.5] as [number, number, number] },
  placeSetting: { name: 'Place setting (china + flatware + 2 glasses)', price: [3.5, 5.5, 9] as [number, number, number] },
  centerpiece: { name: 'Centerpiece (florals/candles, designer-built)', price: [45, 95, 275] as [number, number, number] },
  votive: { name: 'Votive candles (set of 3)', price: [1.5, 3, 6] as [number, number, number] },
  tableNumber: { name: 'Table number + stand', price: [1.5, 3, 8] as [number, number, number] },
  drapePerFt: { name: 'Wall / ceiling drape (per linear ft)', price: [6, 10, 22] as [number, number, number] },
};
