// Ironport buildings as recipes, read off Kenne's architectural design sheets (docs/plajah-3d-asset-pipeline.md §3.3).
//
// Each entry: the sheet it came from, where its front elevation sits on the sheet (px on the 1920 × 1280 original), and
// the recipe measured from it: floors and bays counted, proportions from the elevation's aspect and the sheet's stated
// height, materials from its swatch panel. The lab renders the recipe's front elevation orthographically next to the
// crop and scores it (elevationScore). Read by hand for phase 1; phase 2 reads them automatically (§6).
import type { PartRecipe } from '../types';

export interface SheetRecipe {
  id: string;
  name: string;
  /** Sheet file under the ironport-complete package (sheets/generic|hero). */
  sheet: string;
  /** Elevation crop on the 1920 × 1280 sheet (the side elevation where the front is drawn in perspective): x, y, w, h (px). */
  front: [number, number, number, number];
  recipe: PartRecipe;
  /** What the generator can't draw yet (next grammar steps). */
  missing: string[];
}

export const IRONPORT_SHEETS: SheetRecipe[] = [
  {
    id: 'g02-brick-office', name: 'Brick Office Block (1920s Chicago school)',
    sheet: 'sheets/generic/media-generation-generic-02-brick-office-block-0-0acf06b9-5874-4e54-bf61-2af4148c5809.webp',
    front: [186, 180, 640, 455],
    recipe: {
      family: 'building', seed: 2,
      params: {
        wall: 'brick_red', trim: 'limestone', width: 48, depth: 23, floors: 10, floorH: 3.55, groundH: 4.6, bay: 5.0,
        window: 'paired', winW: 0.86, winH: 0.58, sash: 'white', panes: '3x3', base: 'lobby', awning: 'none',
        cornice: 'simple', bands: 'sills', lintels: false, piers: true, parapet: 0.9, party: 'none', plant: true, balconies: 'none',
      },
    },
    missing: ['entrance marquee (steel frame + canvas canopy)', 'rooftop water tank', 'rear fire escape', 'taller corner piers at the parapet'],
  },
  {
    id: 'b35-woodward-row', name: 'Woodward Row (1910s brick retail block)',
    sheet: 'sheets/hero/media-generation-building-35-woodward-row-0-a6b8f77b-9c01-42ca-bd7d-b152455d672f.webp',
    front: [171, 248, 795, 405],
    recipe: {
      family: 'building', seed: 35,
      params: {
        wall: 'brick_red', trim: 'limestone', width: 33, depth: 16, floors: 4, floorH: 3.5, groundH: 4.6, bay: 4.4,
        window: 'paired', winW: 0.62, winH: 0.6, sash: 'white', panes: '1x2', base: 'storefront', shopBays: 1, awning: 'stripe_green',
        cornice: 'bracketed', bands: 'sills', lintels: true, piers: true, parapet: 0.3, party: 'none', plant: false, balconies: 'none',
      },
    },
    missing: ['corner entrance pavilion with pediment', 'pilaster capitals', 'eyebrow lintels with keystones', 'awning stripes'],
  },
  {
    id: 'g07-mixed-use', name: 'Mixed-Use Block (2010s)',
    sheet: 'sheets/generic/media-generation-generic-07-mixed-use-block-0-6bb7a753-2ab2-4194-869b-e3afb0c96d7b.webp',
    front: [226, 154, 566, 477],
    recipe: {
      family: 'building', seed: 7,
      params: {
        wall: 'metal_panel', trim: 'brick_brown', width: 34, depth: 22, floors: 8, floorH: 3.3, groundH: 5.4, bay: 5.6,
        window: 'paired', winW: 0.74, winH: 0.72, sash: 'dark', panes: '2x2', base: 'storefront', shopBays: 2, awning: 'charcoal',
        cornice: 'none', bands: 'none', lintels: false, piers: false, parapet: 1.1, party: 'none', plant: true, balconies: 'continuous',
      },
    },
    missing: ['brick piers framing the shopfronts (trim stands in)', 'sidewalk cafe furniture and planters', 'rooftop terrace + PV'],
  },
  {
    id: 'g10-corner-office', name: 'Corner Office Building (1930s Art Deco)',
    sheet: 'sheets/generic/media-generation-generic-10-corner-office-build-0-84de7313-b628-4dc6-a8f5-c33b3ef81cca.webp',
    front: [1053, 192, 716, 487],
    recipe: {
      family: 'building', seed: 10,
      params: {
        wall: 'limestone', trim: 'metal_dark', width: 40, depth: 24, floors: 8, floorH: 3.7, groundH: 5.2, bay: 4.6,
        window: 'triple', winW: 0.74, winH: 0.62, sash: 'dark', panes: '3x2', base: 'plinth', awning: 'none',
        cornice: 'none', bands: 'none', lintels: false, piers: true, parapet: 1.2, party: 'none', plant: false, balconies: 'none',
      },
    },
    missing: ['stepped setbacks (levels 8–10)', 'bronze relief spandrels', 'rounded corner + stepped deco canopy', 'granite base course'],
  },
];
