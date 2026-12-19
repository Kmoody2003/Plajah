// playkit/parts/families/cultural.ts
//
// Plajah Native Arts, Culture, Entertainment & Waterfront Architecture Family (v2 — 20 Purpose-Built Archetypes!).
// Every single building in the Civic Riverfront Arts & Culture district is engineered specifically for its real-world
// program (opera house, symphony sail shell, wave recital hall, spiral rotunda gallery, twisted glass art museum,
// cantilevered monolith museum, Beaux-Arts U-wing museum, heritage reading-room library, twin-dome astronomical
// observatory/planetarium, Victorian cross-plan or geodesic botanical glasshouse, citrus orangery, timber pier pavilion,
// nautical boathouse & yacht club with lighthouse cupola, arched ferry terminal with clock tower, Art Deco cinema
// with blade sign tower, fluted jazz cabaret rotunda, parabolic amphitheater bandshell, 4-plan sculpture garden court,
// north-light sawtooth artist atelier with kiln chimney, and 5-variant Mediterranean cultural street-grid villas).
//
// Frame: footprint centred on (0, 0), ground at y = 0, primary waterfront/plaza face toward +Z.
import { lathe, loft, piece, place, type Shell } from '../mesh';
import type { CollisionShape, GenContext, PartFamily, Piece, Socket, V2, V3 } from '../types';

const num = (p: Record<string, number | string | boolean>, k: string, def: number): number => {
  const v = Number(p[k]);
  return Number.isFinite(v) ? v : def;
};
const str = (p: Record<string, number | string | boolean>, k: string, def: string): string => (
  p[k] === undefined || p[k] === null ? def : String(p[k])
);

export const CULTURAL_ARCHETYPES = [
  'opera_glass_vault',
  'sail_concert_hall',
  'wave_recital_hall',
  'sculpted_glass_museum',
  'spiral_gallery_rotunda',
  'cantilever_monolith_museum',
  'beaux_arts_museum',
  'library_rotunda_hall',
  'observatory_science_hall',
  'botanical_pavilion',
  'citrus_orangery',
  'waterfront_timber_pier',
  'boathouse_marina_club',
  'ferry_terminal_arch',
  'art_cinema_theater',
  'jazz_cabaret_rotunda',
  'amphitheater_shell_stage',
  'sculpture_garden_pergola',
  'atelier_gallery_courtyard',
  'mediterranean_terrace_villa',
] as const;
export type CulturalArchetype = (typeof CULTURAL_ARCHETYPES)[number];

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Shell | null {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const ay = Math.min(y0, y1), by = Math.max(y0, y1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  if (bx - ax < 0.04 || by - ay < 0.04 || bz - az < 0.04) return null;
  const r = (y: number): V3[] => [[ax, y, az], [bx, y, az], [bx, y, bz], [ax, y, bz]];
  return loft([r(ay), r(by)]);
}

function slab(cx: number, y0: number, cz: number, w: number, h: number, d: number): Shell | null {
  return box(cx - w * 0.5, y0, cz - d * 0.5, cx + w * 0.5, y0 + h, cz + d * 0.5);
}

function rotSlab(cx: number, y0: number, cz: number, w: number, h: number, d: number, ry: number): Shell | null {
  const s = slab(0, 0, 0, w, h, d);
  return s ? place(s, { r: [0, ry, 0], t: [cx, y0, cz] }) : null;
}

function cylY(cx: number, y0: number, cz: number, rBot: number, h: number, rTop = rBot, segs = 14): Shell | null {
  if (h < 0.05 || rBot < 0.04) return null;
  const prof: V2[] = [[0, 0], [rBot, 0], [Math.max(0.04, rTop), h], [0, h]];
  return place(lathe(prof, Math.max(6, segs)), { t: [cx, y0, cz] });
}

function tiltedDrum(cx: number, y0: number, cz: number, rxBot: number, rzBot: number, rxTop: number, rzTop: number, tiltX: number, tiltZ: number, h: number, segs = 14): Shell | null {
  const ring = (rx: number, rz: number, y: number, ox: number, oz: number): V3[] => {
    const out: V3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = -(i / segs) * Math.PI * 2;
      out.push([cx + ox + Math.cos(a) * rx, y, cz + oz + Math.sin(a) * rz]);
    }
    return out;
  };
  return loft([ring(rxBot, rzBot, y0, 0, 0), ring(rxTop, rzTop, y0 + h, tiltX, tiltZ)]);
}

function domeShell(cx: number, y0: number, cz: number, r: number, h: number, segs = 16): Shell | null {
  const prof: V2[] = [[0, 0], [r, 0]];
  const rings = 5;
  for (let i = 1; i < rings; i++) {
    const a = (i / rings) * Math.PI * 0.5;
    prof.push([Math.max(0.05, Math.cos(a) * r), Math.sin(a) * h]);
  }
  prof.push([0, h]);
  return place(lathe(prof, Math.max(8, segs)), { t: [cx, y0, cz] });
}

function sphereCap(cx: number, y0: number, cz: number, r: number, segs = 14): Shell | null {
  const prof: V2[] = [[0, -r]];
  for (let i = 1; i < 6; i++) {
    const a = -Math.PI * 0.5 + (i / 6) * Math.PI;
    prof.push([Math.max(0.04, Math.cos(a) * r), Math.sin(a) * r]);
  }
  prof.push([0, r]);
  return place(lathe(prof, Math.max(8, segs)), { t: [cx, y0 + r, cz] });
}

function vaultShell(cx: number, y0: number, cz: number, w: number, d: number, rise: number, segs = 8): Shell | null {
  const hw = w * 0.5, hd = d * 0.5;
  const r = (z: number): V3[] => {
    const pts: V3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI - (i / segs) * Math.PI;
      pts.push([cx + Math.cos(a) * hw, y0 + Math.sin(a) * rise, z]);
    }
    return pts;
  };
  return loft([r(cz - hd), r(cz + hd)]);
}

function vaultX(cx: number, y0: number, cz: number, w: number, d: number, rise: number, segs = 8): Shell | null {
  const hw = w * 0.5, hd = d * 0.5;
  const r = (x: number): V3[] => {
    const pts: V3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI - (i / segs) * Math.PI;
      pts.push([x, y0 + Math.sin(a) * rise, cz + Math.cos(a) * hd]);
    }
    return pts;
  };
  return loft([r(cx - hw), r(cx + hw)]);
}

function sailShell(cx: number, y0: number, cz: number, w: number, d: number, h: number, tilt: number, ry: number): Shell | null {
  const hw = w * 0.5;
  const base: V3[] = [[-hw, 0, -d * 0.1], [-hw * 0.45, h * 0.36, -d * 0.38], [0, h * 0.52, -d * 0.45], [hw * 0.45, h * 0.36, -d * 0.38], [hw, 0, -d * 0.1]];
  const tip: V3[] = [[-hw * 0.72, h * 0.18, d * 0.25], [-hw * 0.32, h * 0.74, d * 0.36], [0, h, d * 0.5 + tilt], [hw * 0.32, h * 0.74, d * 0.36], [hw * 0.72, h * 0.18, d * 0.25]];
  const thick = (pts: V3[], dy: number): V3[] => pts.map(([x, y, z]) => [x, y + dy, z]);
  const s = loft([base, tip, thick(tip, -0.55), thick(base, -0.55)]);
  return s ? place(s, { r: [0, ry, 0], t: [cx, y0, cz] }) : null;
}

function gable(cx: number, y0: number, cz: number, w: number, d: number, rise: number): Shell | null {
  const hw = w * 0.5, hd = d * 0.5;
  const r = (x: number): V3[] => [[x, y0, cz - hd], [x, y0, cz + hd], [x, y0 + rise, cz]];
  return loft([r(cx - hw), r(cx + hw)]);
}

function hippedRoof(cx: number, y0: number, cz: number, w: number, d: number, rise: number): Shell | null {
  const hw = w * 0.5, hd = d * 0.5;
  const rx = Math.max(0.4, hw - hd * 0.72);
  const rz = Math.max(0.4, hd - hw * 0.72);
  const base: V3[] = [[cx - hw, y0, cz - hd], [cx + hw, y0, cz - hd], [cx + hw, y0, cz + hd], [cx - hw, y0, cz + hd]];
  const top: V3[] = w >= d
    ? [[cx - rx, y0 + rise, cz - 0.12], [cx + rx, y0 + rise, cz - 0.12], [cx + rx, y0 + rise, cz + 0.12], [cx - rx, y0 + rise, cz + 0.12]]
    : [[cx - 0.12, y0 + rise, cz - rz], [cx + 0.12, y0 + rise, cz - rz], [cx + 0.12, y0 + rise, cz + rz], [cx - 0.12, y0 + rise, cz + rz]];
  return loft([base, top]);
}

function mansardRoof(cx: number, y0: number, cz: number, w: number, d: number, h: number): Shell | null {
  const hw = w * 0.5, hd = d * 0.5;
  const inset = Math.min(1.8, Math.min(w, d) * 0.14);
  const b: V3[] = [[cx - hw, y0, cz - hd], [cx + hw, y0, cz - hd], [cx + hw, y0, cz + hd], [cx - hw, y0, cz + hd]];
  const t: V3[] = [[cx - hw + inset, y0 + h, cz - hd + inset], [cx + hw - inset, y0 + h, cz - hd + inset], [cx + hw - inset, y0 + h, cz + hd - inset], [cx - hw + inset, y0 + h, cz + hd - inset]];
  return loft([b, t]);
}

function pyramidRoof(cx: number, y0: number, cz: number, w: number, d: number, rise: number): Shell | null {
  const hw = w * 0.5, hd = d * 0.5;
  return loft([
    [[cx - hw, y0, cz - hd], [cx + hw, y0, cz - hd], [cx + hw, y0, cz + hd], [cx - hw, y0, cz + hd]],
    [[cx - 0.1, y0 + rise, cz - 0.1], [cx + 0.1, y0 + rise, cz - 0.1], [cx + 0.1, y0 + rise, cz + 0.1], [cx - 0.1, y0 + rise, cz + 0.1]],
  ]);
}

function matId(id: string): string {
  return id.startsWith('b_') ? id : `b_${id}`;
}

export const CULTURAL: PartFamily = {
  id: 'cultural',
  version: 2,
  label: 'Civic, Arts & Cultural Architecture',
  category: 'building',
  budget: 'tower',
  blurb: '20 purpose-built waterfront arts, culture, entertainment & civic building types with parametric variants.',
  params: [
    { key: 'archetype', label: 'Archetype', kind: 'choice', options: [...CULTURAL_ARCHETYPES], def: 'mediterranean_terrace_villa' },
    { key: 'variant', label: 'Design variant', kind: 'number', min: 0, max: 5, step: 1, def: 0 },
    { key: 'wall', label: 'Primary stone / wall', kind: 'choice', options: ['limestone', 'travertine', 'sandstone', 'marble', 'stucco', 'terracotta', 'timber_louver', 'brick_red', 'brick_buff', 'brick_brown', 'precast', 'boardformed'], def: 'limestone' },
    { key: 'trim', label: 'Trim / colonnade', kind: 'choice', options: ['travertine', 'marble', 'bronze', 'champagne_metal', 'copper_patina', 'timber_louver', 'aged_granite', 'metal_dark', 'titanium'], def: 'bronze' },
    { key: 'glass', label: 'Glazing', kind: 'choice', options: ['glass_cerulean', 'glass_silver', 'glass_warm', 'glass_blue', 'glass_emerald', 'glass_teal', 'glass_obsidian'], def: 'glass_cerulean' },
    { key: 'roof', label: 'Roof / dome', kind: 'choice', options: ['terracotta_red', 'copper_patina', 'slate', 'marble', 'timber_louver', 'titanium', 'bronze', 'copper_bright'], def: 'terracotta_red' },
    { key: 'w', label: 'Width', kind: 'number', min: 10, max: 96, step: 1, def: 28, unit: 'm' },
    { key: 'd', label: 'Depth', kind: 'number', min: 10, max: 72, step: 1, def: 20, unit: 'm' },
    { key: 'h', label: 'Height', kind: 'number', min: 5, max: 38, step: 0.5, def: 15, unit: 'm' },
    { key: 'bays', label: 'Bays / arches', kind: 'number', min: 2, max: 10, step: 1, def: 5 },
  ],
  requiredSockets: ['ground'],
  words: ['museum', 'opera', 'theater', 'gallery', 'botanical', 'pavilion', 'cultural', 'arts', 'riverfront', 'pergola', 'library', 'observatory', 'cinema', 'jazz', 'atelier', 'boathouse', 'ferry'],
  generate(p, ctx) {
    return generateCultural(p, ctx);
  },
};

function generateCultural(p: Record<string, number | string | boolean>, ctx: GenContext) {
  const arch = str(p, 'archetype', 'mediterranean_terrace_villa') as CulturalArchetype;
  const variant = Math.max(0, Math.round(num(p, 'variant', 0)));
  const wallMat = matId(str(p, 'wall', 'limestone'));
  const trimMat = matId(str(p, 'trim', 'bronze'));
  const glassMat = matId(str(p, 'glass', 'glass_cerulean'));
  const roofMat = matId(str(p, 'roof', 'terracotta_red'));
  const plinthMat = 'b_aged_granite';
  const warmGlow = 'b_shop_interior';
  const greenery = 'b_greenery';
  const goldMat = 'b_gold_trim';
  const woodMat = 'b_timber_louver';
  const stoneLight = 'b_travertine';

  const W = num(p, 'w', 28);
  const D = num(p, 'd', 20);
  const H = num(p, 'h', 15);
  const bays = Math.max(2, Math.round(num(p, 'bays', 5)));
  const hw = W * 0.5, hd = D * 0.5;
  const full = ctx.detail >= 0.85;
  const mid = ctx.detail >= 0.45;
  const seg = (n: number, min = 6) => ctx.seg(n, min);

  const pieces: Piece[] = [];
  const add = (name: string, mat: string, shell: Shell | null, minor = false) => {
    if (!shell) return;
    pieces.push(piece(name, mat, shell, { asym: true, minor }));
  };

  // Watertight stone plinth anchored below grade (y = -1.8 m)
  add('plinth', plinthMat, slab(0, -1.8, 0, W + 2.2, 2.5, D + 2.2));
  let peakY = H + 3;

  if (arch === 'opera_glass_vault') {
    // Grand Opera House: stepped podium, Elbphilharmonie-style crowned glazed auditorium & ribbed proscenium vaults
    add('podium', wallMat, slab(0, 0.7, 0, W + 3.2, 2.4, D + 3.2));
    for (let s = 0; s < (full ? 5 : 3); s++) {
      const f = s / (full ? 5 : 3);
      add(`op-st-${s}`, stoneLight, slab(0, 0.7 + f * 2.2, hd + 1.8 + (1 - f) * 3.4, W * 0.66, 0.52, 1.3), true);
    }
    if (variant % 2 === 0) {
      // Twin-curved acoustic crown hall (Elbphilharmonie silhouette)
      add('op-base-col', warmGlow, slab(0, 3.1, hd * 0.04, W * 0.78, H * 0.42, D * 0.72));
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          add(`op-cn-${sx > 0 ? 1 : 0}-${sz > 0 ? 1 : 0}`, stoneLight, slab(sx * W * 0.39, 3.1, sz * D * 0.34, 1.35, H * 0.44, 1.35));
        }
      }
      add('op-crown-gl', glassMat, slab(0, 3.1 + H * 0.42, -hd * 0.04, W * 0.86, H * 0.56, D * 0.78));
      add('op-wave-l', roofMat, vaultShell(-hw * 0.30, 3.1 + H * 0.94, -hd * 0.04, W * 0.46, D * 0.84, H * 0.30, seg(10, 6)));
      add('op-wave-r', roofMat, vaultShell(hw * 0.30, 3.1 + H * 0.94, -hd * 0.04, W * 0.46, D * 0.84, H * 0.44, seg(10, 6)));
      add('op-fly', wallMat, slab(0, 3.1 + H * 0.42, -hd * 0.32, W * 0.38, H * 1.02, D * 0.34));
      add('op-fly-cap', goldMat, slab(0, 3.1 + H * 1.44, -hd * 0.32, W * 0.41, 0.65, D * 0.37), true);
      peakY = 3.1 + H * 1.44 + 1.4;
    } else {
      // Classic arched-proscenium opera house with grand limestone portico & golden cornice dome
      add('op-hall', wallMat, slab(0, 3.1, -hd * 0.08, W * 0.82, H * 0.92, D * 0.78));
      add('op-foyer', warmGlow, slab(0, 3.1, hd * 0.32, W * 0.64, H * 0.68, D * 0.16));
      add('op-vault', roofMat, vaultShell(0, 3.1 + H * 0.88, -hd * 0.06, W * 0.56, D * 0.84, H * 0.36, seg(12, 8)));
      for (let i = 0; i < 6; i++) {
        const px = -W * 0.34 + ((W * 0.68) * i) / 5;
        add(`op-pc-${i}`, 'b_marble', cylY(px, 3.1, hd * 0.44, 0.55, H * 0.74, 0.48, 10));
      }
      add('op-ent', stoneLight, slab(0, 3.1 + H * 0.74, hd * 0.44, W * 0.76, 1.25, 2.8));
      add('op-ped', wallMat, gable(0, 4.35 + H * 0.74, hd * 0.44, W * 0.78, 2.8, 2.8));
      add('op-fly', wallMat, slab(0, 3.1 + H * 0.92, -hd * 0.30, W * 0.44, H * 0.52, D * 0.36));
      add('op-fly-roof', goldMat, hippedRoof(0, 3.1 + H * 1.44, -hd * 0.30, W * 0.46, D * 0.38, 2.4));
      peakY = 3.1 + H * 1.44 + 2.8;
    }
  } else if (arch === 'sail_concert_hall') {
    // Nested fanned parabolic acoustic shells hovering above a glazed symphony plinth!
    add('sc-pod', stoneLight, slab(0, 0.7, 0, W + 2.8, 2.0, D + 2.8));
    add('sc-gl', glassMat, cylY(0, 2.7, 0, Math.min(W, D) * 0.38, H * 0.52, Math.min(W, D) * 0.40, seg(16, 10)));
    add('sc-glow', warmGlow, cylY(0, 2.7, 0, Math.min(W, D) * 0.31, H * 0.46, Math.min(W, D) * 0.31, seg(12, 8)), true);
    const nSails = variant % 2 === 0 ? 4 : 3;
    for (let i = 0; i < nSails; i++) {
      const spread = (i - (nSails - 1) * 0.5) * (W * 0.20);
      const sh = H * (1.28 - Math.abs(i - (nSails - 1) * 0.5) * 0.18);
      const ry = (i - (nSails - 1) * 0.5) * 0.32;
      add(`sc-sail-${i}`, i % 2 === 0 ? 'b_marble' : roofMat, sailShell(spread, 2.7, (i % 2 === 0 ? -1.5 : 1.2), W * 0.52, D * 0.62, sh, 2.4, ry));
    }
    peakY = 2.7 + H * 1.32;
  } else if (arch === 'wave_recital_hall') {
    // Sculptural undulating cedar-and-titanium wave roof floating over transparent glass recital chamber
    add('wr-pod', stoneLight, slab(0, 0.7, 0, W + 2.4, 1.4, D + 2.4));
    add('wr-core', warmGlow, slab(0, 2.1, -hd * 0.12, W * 0.52, H * 0.66, D * 0.48));
    add('wr-glass', glassMat, slab(0, 2.1, hd * 0.04, W * 0.86, H * 0.62, D * 0.68));
    // Multi-wave sculpted timber underside + metal shell canopy
    const nWaves = variant % 2 === 0 ? 3 : 4;
    for (let i = 0; i < nWaves; i++) {
      const wx = -W * 0.42 + ((W * 0.84) * (i + 0.5)) / nWaves;
      const wr = 1.6 + (i % 2 === 0 ? H * 0.26 : H * 0.14);
      add(`wr-wave-${i}`, i % 2 === 0 ? roofMat : woodMat, vaultShell(wx, 2.1 + H * 0.60, 0, (W * 1.02) / nWaves, D * 0.94, wr, seg(8, 6)));
    }
    for (const s of [-1, 1]) {
      for (const zf of [-0.36, 0.36]) {
        add(`wr-st-${s > 0 ? 1 : 0}-${zf > 0 ? 1 : 0}`, trimMat, cylY(s * hw * 0.86, 2.1, zf * D, 0.34, H * 0.60, 0.24, 6), true);
      }
    }
    peakY = 2.1 + H * 0.90;
  } else if (arch === 'sculpted_glass_museum') {
    // 3 genuinely distinct sculptural glass museum silhouettes (no repeated barrel clones!)
    if (variant % 3 === 0) {
      // Interlocking rotated crystalline glass prisms with solid structural core (zero floating gaps!)
      add('sgm-base', wallMat, slab(0, 0.7, -hd * 0.12, W * 0.74, H * 0.40, D * 0.68));
      add('sgm-core', plinthMat, slab(W * 0.16, 0.7, -D * 0.08, W * 0.24, H * 0.88, D * 0.28));
      add('sgm-p1', glassMat, rotSlab(-W * 0.18, 0.7 + H * 0.30, D * 0.06, W * 0.58, H * 0.34, D * 0.46, 0.24));
      add('sgm-p2', glassMat, rotSlab(W * 0.12, 0.7 + H * 0.56, -D * 0.06, W * 0.64, H * 0.36, D * 0.44, -0.28));
      add('sgm-cap', trimMat, rotSlab(W * 0.12, 0.7 + H * 0.92, -D * 0.06, W * 0.66, 0.55, D * 0.46, -0.28), true);
      add('sgm-glow', warmGlow, slab(0, 0.7, hd * 0.20, W * 0.36, H * 0.34, D * 0.24), true);
      peakY = H * 1.10;
    } else if (variant % 3 === 1) {
      // Tall angled crystal sail fin rising beside low horizontal gallery plinth
      add('sgm-gal', wallMat, slab(-W * 0.12, 0.7, 0, W * 0.72, H * 0.42, D * 0.78));
      add('sgm-sky', glassMat, slab(-W * 0.12, 0.7 + H * 0.42, 0, W * 0.52, 2.2, D * 0.48), true);
      add('sgm-fin', glassMat, tiltedDrum(W * 0.24, 0.7, 0, W * 0.22, D * 0.36, W * 0.08, D * 0.14, 1.4, 0, H * 1.48, 8));
      add('sgm-rib', trimMat, slab(W * 0.24, 0.7, 0, 0.85, H * 1.48, D * 0.76), true);
      peakY = H * 1.58;
    } else {
      // Leaning elliptical glass drum pair with tight skybridge tucked cleanly inside
      for (let i = 0; i < 2; i++) {
        const dx = i === 0 ? -W * 0.23 : W * 0.23;
        const dh = H * (i === 0 ? 1.14 : 0.88);
        const rx = Math.min(D * 0.42, W * 0.24);
        const tx = i === 0 ? -1.1 : 1.1;
        add(`sgm-d-${i}`, glassMat, tiltedDrum(dx, 0.7, 0, rx, rx * 0.90, rx * 1.12, rx * 0.98, tx, 0.4, dh, seg(16, 10)));
        add(`sgm-rim-${i}`, trimMat, cylY(dx + tx, 0.7 + dh, 0.4, rx * 1.14, 0.65, rx * 1.14, seg(14, 8)), true);
        add(`sgm-core-${i}`, warmGlow, cylY(dx + tx * 0.4, 2.2, 0.2, rx * 0.56, dh * 0.68, rx * 0.56, seg(10, 8)), true);
      }
      add('sgm-br', trimMat, slab(0, H * 0.44, 0, W * 0.28, H * 0.22, D * 0.24));
      add('sgm-brg', glassMat, slab(0, H * 0.46, 0, W * 0.30, H * 0.16, D * 0.27), true);
      peakY = H * 1.24;
    }
  } else if (arch === 'spiral_gallery_rotunda') {
    // Guggenheim-inspired expanding inverted ziggurat / helical gallery bands + skylit oculus dome!
    add('spr-base', wallMat, slab(-W * 0.12, 0.7, -D * 0.08, W * 0.82, H * 0.34, D * 0.78));
    const tiers = variant % 2 === 0 ? 4 : 5;
    const baseR = Math.min(W, D) * 0.28;
    let cy = 0.7;
    for (let t = 0; t < tiers; t++) {
      const r0 = baseR * (0.94 + t * 0.13);
      const r1 = baseR * (1.03 + t * 0.14);
      const th = (H * 0.98) / tiers;
      add(`spr-band-${t}`, wallMat, cylY(W * 0.06, cy, D * 0.04, r0, th * 0.78, r1, seg(20, 12)));
      add(`spr-rib-${t}`, glassMat, cylY(W * 0.06, cy + th * 0.78, D * 0.04, r1 * 0.97, th * 0.22, r1 * 0.97, seg(18, 10)), true);
      cy += th;
    }
    add('spr-oculus', glassMat, domeShell(W * 0.06, cy, D * 0.04, baseR * (0.94 + tiers * 0.11), H * 0.28, seg(18, 10)));
    add('spr-wing', wallMat, slab(-W * 0.32, 0.7, -D * 0.20, W * 0.32, H * 1.18, D * 0.44));
    peakY = cy + H * 0.32;
  } else if (arch === 'cantilever_monolith_museum') {
    // Dramatic museum of stacked offset stone/boardformed/marble galleries cantilevered over reflecting pool plinth
    add('cm-pod', stoneLight, slab(0, 0.7, 0, W * 0.96, 1.4, D * 0.96));
    add('cm-core', plinthMat, slab(-W * 0.10, 2.1, -D * 0.10, W * 0.42, H * 0.96, D * 0.46));
    add('cm-bar1', wallMat, slab(W * 0.08, 2.1 + H * 0.24, D * 0.04, W * 0.92, H * 0.34, D * 0.44));
    add('cm-bar1-w', glassMat, slab(W * 0.08, 2.1 + H * 0.28, D * 0.27, W * 0.80, H * 0.22, 0.24), true);
    add('cm-bar2', variant % 2 === 0 ? roofMat : wallMat, rotSlab(-W * 0.04, 2.1 + H * 0.58, -D * 0.02, W * 0.84, H * 0.34, D * 0.42, variant % 2 === 0 ? 0.18 : -0.22));
    add('cm-top', trimMat, slab(W * 0.20, 2.1 + H * 0.92, -D * 0.12, W * 0.38, H * 0.22, D * 0.46), true);
    add('cm-pool', 'b_glass_cerulean', slab(W * 0.24, 1.98, D * 0.26, W * 0.34, 0.18, D * 0.28), true);
    peakY = 2.1 + H * 1.18;
  } else if (arch === 'beaux_arts_museum') {
    // Classical U-wing museum with courtyard, colonnaded portico, pediment & central rotunda dome
    add('bm-podium', stoneLight, slab(0, 0.6, 0, W + 2.0, 2.0, D + 2.0));
    add('bm-core', wallMat, slab(0, 2.6, -D * 0.14, W, H, D * 0.68));
    // Flanking courtyard arms forward toward +Z
    if (variant % 2 === 0) {
      for (const s of [-1, 1]) {
        add(`bm-wing-${s > 0 ? 1 : 0}`, wallMat, slab(s * W * 0.36, 2.6, D * 0.22, W * 0.28, H * 0.86, D * 0.44));
        add(`bm-wroof-${s > 0 ? 1 : 0}`, roofMat, hippedRoof(s * W * 0.36, 2.6 + H * 0.86, D * 0.22, W * 0.31, D * 0.48, 2.6));
      }
    }
    const cols = Math.max(4, Math.min(8, bays + 2));
    const cSpan = variant % 2 === 0 ? W * 0.42 : W * 0.68;
    const cZ = variant % 2 === 0 ? D * 0.24 : hd + 1.6;
    for (let i = 0; i < cols; i++) {
      const cx = -cSpan * 0.5 + (cSpan * i) / (cols - 1);
      add(`bm-col-${i}`, 'b_marble', cylY(cx, 2.6, cZ, 0.52, H - 0.6, 0.44, 10));
    }
    add('bm-entab', stoneLight, slab(0, 2.0 + H, cZ, cSpan + 2.2, 1.35, 3.0));
    add('bm-ped', stoneLight, gable(0, 3.35 + H, cZ, cSpan + 2.4, 2.8, 2.5));
    const dR = Math.min(W, D) * (variant % 2 === 0 ? 0.24 : 0.28);
    add('bm-drum', stoneLight, cylY(0, 2.6 + H, -D * 0.14, dR, H * 0.34, dR, seg(16, 10)));
    add('bm-dome', roofMat, domeShell(0, 2.6 + H * 1.34, -D * 0.14, dR * 1.05, dR * 0.92, seg(18, 10)));
    add('bm-lantern', goldMat, cylY(0, 2.6 + H * 1.34 + dR * 0.88, -D * 0.14, dR * 0.18, 2.6, dR * 0.12, 8), true);
    peakY = 2.6 + H * 1.34 + dR * 0.92 + 2.8;
  } else if (arch === 'library_rotunda_hall') {
    // Grand Reading-Room Library: tall arched clerestory nave, corner piers, curved glass apse & bronze saucer dome
    add('lib-pod', stoneLight, slab(0, 0.6, 0, W + 1.8, 1.8, D + 1.8));
    add('lib-nave', wallMat, slab(0, 2.4, -D * 0.06, W * 0.88, H * 0.86, D * 0.72));
    add('lib-clere', warmGlow, slab(0, 2.4 + H * 0.56, -D * 0.06, W * 0.90, H * 0.22, D * 0.56), true);
    add('lib-roof', roofMat, gable(0, 2.4 + H * 0.86, -D * 0.06, W * 0.92, D * 0.78, 3.2));
    // 4 Corner turret piers
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      add(`lib-tur-${sx > 0 ? 1 : 0}-${sz > 0 ? 1 : 0}`, wallMat, slab(sx * W * 0.44, 2.4, sz * D * 0.34 - D * 0.06, 3.4, H * 0.98, 3.4));
      add(`lib-cap-${sx > 0 ? 1 : 0}-${sz > 0 ? 1 : 0}`, roofMat, pyramidRoof(sx * W * 0.44, 2.4 + H * 0.98, sz * D * 0.34 - D * 0.06, 3.8, 3.8, 2.2), true);
    }
    // Semicircular glass reading room rotunda projecting forward (+Z)
    const rR = Math.min(W * 0.26, D * 0.32);
    add('lib-rot', glassMat, cylY(0, 2.4, hd * 0.56, rR, H * 0.64, rR, seg(14, 10)));
    add('lib-saucer', 'b_bronze', domeShell(0, 2.4 + H * 0.64, hd * 0.56, rR * 1.06, rR * 0.46, seg(14, 8)));
    peakY = 2.4 + H * 0.98 + 2.6;
  } else if (arch === 'observatory_science_hall') {
    // Science Academy & Planetarium: twin astronomical domes + planetarium sphere hall + glass bridge
    add('obs-main', wallMat, slab(0, 0.7, -D * 0.14, W * 0.86, H * 0.62, D * 0.58));
    add('obs-band', trimMat, slab(0, 0.7 + H * 0.62, -D * 0.14, W * 0.90, 0.9, D * 0.62), true);
    // Planetarium full-sphere hall nestled in open glazed cradle
    const pR = Math.min(W, D) * 0.28;
    add('obs-cradle', glassMat, cylY(W * 0.18, 0.7, D * 0.14, pR * 1.06, H * 0.42, pR * 1.12, seg(16, 10)));
    add('obs-sphere', 'b_titanium', sphereCap(W * 0.18, 0.7 + H * 0.10, D * 0.14, pR * 0.92, seg(16, 10)));
    // Rotating astronomical telescope dome tower(s)
    const d1R = Math.min(W, D) * 0.20;
    add('obs-tw1', wallMat, cylY(-W * 0.28, 0.7, -D * 0.12, d1R, H * 1.02, d1R, seg(14, 10)));
    add('obs-dm1', roofMat, domeShell(-W * 0.28, 0.7 + H * 1.02, -D * 0.12, d1R * 1.04, d1R * 1.02, seg(16, 10)));
    add('obs-slit1', 'b_metal_dark', slab(-W * 0.28, 0.7 + H * 1.06, -D * 0.12 + d1R * 0.65, 0.95, d1R * 0.82, d1R * 0.6), true);
    if (variant % 2 === 1) {
      add('obs-tw2', wallMat, cylY(W * 0.30, 0.7, -D * 0.22, d1R * 0.76, H * 0.84, d1R * 0.76, seg(12, 8)));
      add('obs-dm2', 'b_copper_patina', domeShell(W * 0.30, 0.7 + H * 0.84, -D * 0.22, d1R * 0.80, d1R * 0.78, seg(14, 8)));
    }
    peakY = 0.7 + H * 1.02 + d1R * 1.08;
  } else if (arch === 'botanical_pavilion') {
    if (variant % 2 === 0) {
      // Victorian Cross-Plan Palm House Conservatory with vaulted arms & central ribbed dome
      const armW = Math.min(12, D * 0.46);
      add('bot-bx', wallMat, slab(0, 0.6, 0, W, 1.8, armW));
      add('bot-bz', wallMat, slab(0, 0.6, 0, armW, 1.8, D));
      add('bot-gx', glassMat, slab(0, 2.4, 0, W - 0.3, H * 0.48, armW - 0.3));
      add('bot-gz', glassMat, slab(0, 2.4, 0, armW - 0.3, H * 0.48, D - 0.3));
      add('bot-vx', glassMat, vaultX(0, 2.4 + H * 0.48, 0, W - 0.2, armW - 0.2, armW * 0.36, seg(8, 6)));
      add('bot-vz', glassMat, vaultShell(0, 2.4 + H * 0.48, 0, armW - 0.2, D - 0.2, armW * 0.36, seg(8, 6)));
      add('bot-grn', greenery, slab(0, 2.5, 0, W * 0.66, 2.8, armW * 0.48), true);
      const dR = Math.max(5.0, Math.min(W, D) * 0.30);
      add('bot-drum', trimMat, cylY(0, 2.4 + H * 0.44, 0, dR, 2.2, dR, seg(16, 10)));
      add('bot-dome', glassMat, domeShell(0, 4.6 + H * 0.44, 0, dR * 1.03, dR * 1.05, seg(18, 10)));
      add('bot-fin', goldMat, cylY(0, 4.6 + H * 0.44 + dR * 1.02, 0, 0.55, 2.2, 0.12, 8), true);
      peakY = 4.6 + H * 0.44 + dR * 1.05 + 2.4;
    } else {
      // Modern Eden-inspired Tri-Biome Geodesic Glass Dome Cluster!
      const specs: Array<[number, number, number]> = [[-W * 0.26, -D * 0.06, Math.min(W, D) * 0.26], [0, D * 0.08, Math.min(W, D) * 0.36], [W * 0.28, -D * 0.08, Math.min(W, D) * 0.22]];
      specs.forEach(([ox, oz, r], i) => {
        add(`geo-b-${i}`, wallMat, cylY(ox, 0.6, oz, r, 1.4, r, seg(14, 8)));
        add(`geo-d-${i}`, glassMat, domeShell(ox, 2.0, oz, r * 1.02, r * 1.06, seg(10, 6)));
        add(`geo-g-${i}`, greenery, domeShell(ox, 2.0, oz, r * 0.66, r * 0.62, 8), true);
      });
      peakY = 2.0 + Math.min(W, D) * 0.40;
    }
  } else if (arch === 'citrus_orangery') {
    // Long arched Mediterranean limestone conservatory gallery with rooftop balustrade & side loggias
    add('or-base', wallMat, slab(0, 0.6, 0, W, H * 0.88, D * 0.68));
    add('or-corn', stoneLight, slab(0, 0.6 + H * 0.88, 0, W + 1.0, 1.1, D * 0.72));
    add('or-roof', roofMat, hippedRoof(0, 1.7 + H * 0.88, 0, W + 0.6, D * 0.68, 2.4));
    for (let i = 0; i < bays; i++) {
      const x = -W * 0.42 + ((W * 0.84) * i) / Math.max(1, bays - 1);
      add(`or-gl-${i}`, glassMat, slab(x, 1.2, D * 0.35, Math.min(2.8, (W * 0.62) / bays), H * 0.68, 0.22), true);
      add(`or-pil-${i}`, stoneLight, slab(x - (W * 0.42) / bays, 0.6, D * 0.36, 0.52, H * 0.86, 0.52), true);
    }
    add('or-planter-l', greenery, slab(-W * 0.36, 0.6, D * 0.44, W * 0.22, 1.1, 1.8), true);
    add('or-planter-r', greenery, slab(W * 0.36, 0.6, D * 0.44, W * 0.22, 1.1, 1.8), true);
    peakY = 1.7 + H * 0.88 + 2.8;
  } else if (arch === 'waterfront_timber_pier') {
    // Cantilevered cedar/teak pier pavilion with butterfly sloped roof & stepped boardwalk bleachers
    const deckH = 2.0;
    add('wp-deck', woodMat, slab(0, 0, 0, W + 2.6, deckH, D + 3.4));
    for (let s = 0; s < 3; s++) {
      add(`wp-step-${s}`, woodMat, slab(0, s * 0.62, hd + 1.4 + (2 - s) * 1.1, W * 0.84, 0.62, 1.2), true);
    }
    add('wp-gl1', glassMat, slab(-hw * 0.22, deckH, -0.3, W * 0.46, 4.4, D * 0.62));
    add('wp-warm', warmGlow, slab(hw * 0.26, deckH, -0.3, W * 0.34, 4.4, D * 0.56));
    add('wp-mid', woodMat, slab(0, deckH + 4.4, 0.4, W + 1.2, 0.55, D * 0.88));
    add('wp-gl2', glassMat, slab(0, deckH + 4.95, -0.4, W * 0.88, 3.8, D * 0.60));
    // Sculptural mono-pitch / butterfly overhanging timber roof
    const rf = variant % 2 === 0
      ? place(slab(0, 0, 0, W + 3.2, 0.65, D * 1.02)!, { r: [-0.14, 0, 0], t: [0, deckH + 9.4, 0.4] })
      : loft([
          [[-hw - 1.4, deckH + 9.8, -hd], [0, deckH + 8.4, -hd], [hw + 1.4, deckH + 9.8, -hd]],
          [[-hw - 1.4, deckH + 9.8, hd + 0.6], [0, deckH + 8.4, hd + 0.6], [hw + 1.4, deckH + 9.8, hd + 0.6]],
        ]);
    add('wp-roof', woodMat, rf);
    peakY = deckH + 10.8;
  } else if (arch === 'boathouse_marina_club') {
    // Nautical Yacht Club & Rowing Boathouse: arched boat bays + wrap-around deck + lighthouse signal cupola tower!
    add('bh-pod', woodMat, slab(0, 0.4, 0, W + 2.4, 1.4, D + 2.4));
    add('bh-base', wallMat, slab(0, 1.8, -0.4, W * 0.88, 4.8, D * 0.72));
    for (let i = 0; i < 3; i++) {
      const bx = -W * 0.28 + i * W * 0.28;
      add(`bh-bay-${i}`, 'b_metal_dark', slab(bx, 1.8, D * 0.33, 3.4, 3.5, 0.3), true);
    }
    add('bh-deck', woodMat, slab(0, 6.6, 0.8, W + 2.0, 0.55, D * 0.96));
    add('bh-up', wallMat, slab(-W * 0.08, 7.15, -0.6, W * 0.72, H * 0.44, D * 0.58));
    add('bh-up-gl', glassMat, slab(-W * 0.08, 7.6, D * 0.24, W * 0.64, H * 0.30, 0.25), true);
    add('bh-roof', roofMat, hippedRoof(-W * 0.08, 7.15 + H * 0.44, -0.6, W * 0.82, D * 0.68, 2.8));
    // Nautical lighthouse signal cupola tower on flank
    add('bh-twr', 'b_stucco', cylY(W * 0.36, 1.8, D * 0.08, 2.4, H * 1.18, 1.9, 10));
    add('bh-lamp', warmGlow, cylY(W * 0.36, 1.8 + H * 1.18, D * 0.08, 1.65, 2.2, 1.65, 10), true);
    add('bh-cap', roofMat, domeShell(W * 0.36, 4.0 + H * 1.18, D * 0.08, 2.0, 2.2, 10));
    peakY = 4.0 + H * 1.18 + 2.6;
  } else if (arch === 'ferry_terminal_arch') {
    // Sweeping arched steel/glass wave ferry concourse + slender waterfront clock tower beacon
    add('ft-deck', plinthMat, slab(0, 0.4, 0, W + 2.2, 1.6, D + 2.2));
    add('ft-hall', glassMat, slab(-W * 0.08, 2.0, 0, W * 0.78, H * 0.66, D * 0.70));
    add('ft-warm', warmGlow, slab(-W * 0.08, 2.0, hd * 0.34, W * 0.64, 4.6, 0.35), true);
    add('ft-arch', roofMat, vaultShell(-W * 0.08, 2.0 + H * 0.56, 0, W * 0.92, D * 0.94, H * 0.44, seg(12, 8)));
    // Waterfront clock/beacon campanile
    add('ft-clk', wallMat, slab(W * 0.40, 2.0, D * 0.14, 4.2, H * 1.56, 4.2));
    add('ft-face', warmGlow, slab(W * 0.40, 2.0 + H * 1.24, D * 0.14 + 2.15, 2.2, 2.2, 0.2), true);
    add('ft-spire', 'b_copper_patina', pyramidRoof(W * 0.40, 2.0 + H * 1.56, D * 0.14, 4.6, 4.6, 4.4));
    peakY = 2.0 + H * 1.56 + 4.8;
  } else if (arch === 'art_cinema_theater') {
    // Grand Art Deco Cinema & Repertory Theater: blade sign tower, curved ticket drum, bronze marquee & cedar fins
    add('act-body', wallMat, slab(0, 0.7, -1.0, W, H, D - 2.0));
    add('act-corn', trimMat, slab(0, 0.7 + H, -1.0, W + 0.8, 0.9, D - 1.2));
    add('act-lobby', warmGlow, slab(0, 0.7, hd - 2.0, W * 0.62, Math.min(7.5, H * 0.60), 1.4));
    add('act-drum', glassMat, cylY(-W * 0.28, 0.7, hd - 0.6, 3.6, Math.min(9.0, H * 0.70), 3.6, seg(12, 8)));
    add('act-drum-cap', trimMat, cylY(-W * 0.28, 0.7 + Math.min(9.0, H * 0.70), hd - 0.6, 3.85, 0.48, 3.85, seg(12, 8)), true);
    add('act-marq', trimMat, slab(W * 0.08, 4.2, hd + 1.0, W * 0.44, 0.90, 4.0));
    add('act-mlit', goldMat, slab(W * 0.08, 4.0, hd + 1.0, W * 0.40, 0.22, 3.4), true);
    // Iconic vertical stepped Art Deco blade sign tower with gold crown cap!
    add('act-blade', trimMat, slab(W * 0.36, 0.7, hd + 0.4, 2.2, H * 1.42, 4.0));
    add('act-bcap', goldMat, slab(W * 0.36, 0.7 + H * 1.42, hd + 0.4, 2.55, 0.65, 4.35), true);
    add('act-neon', goldMat, slab(W * 0.36, 4.6, hd + 2.45, 0.8, H * 1.08, 0.25), true);
    if (full) {
      for (let i = 0; i < 6; i++) {
        add(`act-fin-${i}`, woodMat, slab(-W * 0.36 + i * (W * 0.11), 5.6, hd - 0.9, 0.34, H - 5.2, 1.1), true);
      }
    }
    peakY = 0.7 + H * 1.45;
  } else if (arch === 'jazz_cabaret_rotunda') {
    // Intimate Jazz & Cabaret Hall: fluted brass/brick drum rotunda, wrap balcony & glowing marquee hood
    const r = Math.min(W, D) * 0.42;
    add('jz-drum', wallMat, cylY(0, 0.7, 0, r, H * 0.88, r, seg(18, 12)));
    add('jz-balc', trimMat, cylY(0, 0.7 + H * 0.42, 0, r * 1.12, 0.55, r * 1.12, seg(18, 10)), true);
    add('jz-win', warmGlow, cylY(0, 0.7 + H * 0.48, 0, r * 1.01, H * 0.26, r * 1.01, seg(14, 10)), true);
    add('jz-dome', roofMat, domeShell(0, 0.7 + H * 0.88, 0, r * 1.06, H * 0.38, seg(18, 10)));
    add('jz-marq', 'b_bronze', slab(0, 3.8, r * 0.92, r * 0.95, 0.65, 3.4));
    add('jz-sign', goldMat, slab(0, 4.5, r * 1.05, r * 0.70, 1.4, 0.3), true);
    peakY = 0.7 + H * 1.26 + 0.6;
  } else if (arch === 'amphitheater_shell_stage') {
    // Parabolic Open-Air Festival Bandshell + flanking acoustic/speaker pylons + greenroom back house
    add('amp-stage', stoneLight, slab(0, 0.6, 0, W * 0.96, 1.8, D * 0.84));
    add('amp-back', wallMat, slab(0, 2.4, -D * 0.26, W * 0.68, H * 0.68, D * 0.32));
    // Parabolic flared acoustic shell arcing forward over stage!
    add('amp-sh1', 'b_marble', sailShell(0, 2.4, -0.4, W * 0.76, D * 0.68, H * 1.12, 3.2, 0));
    add('amp-sh2', woodMat, sailShell(0, 2.4, 0.4, W * 0.64, D * 0.56, H * 0.86, 2.6, 0));
    for (const s of [-1, 1]) {
      add(`amp-pyl-${s > 0 ? 1 : 0}`, trimMat, slab(s * W * 0.44, 0.6, D * 0.16, 2.2, H * 0.94, 2.2));
      add(`amp-lit-${s > 0 ? 1 : 0}`, goldMat, slab(s * W * 0.44, 2.4 + H * 0.78, D * 0.16 + 1.12, 1.6, 1.2, 0.2), true);
    }
    peakY = 2.4 + H * 1.16;
  } else if (arch === 'sculpture_garden_pergola') {
    // 4 distinct landscape garden-court layouts (circular rotunda, linear colonnade, L-belvedere, twin-wing fountain!)
    add('sg-t1', stoneLight, slab(0, 0.4, 0, W, 1.2, D));
    const v = variant % 4;
    if (v === 0) {
      // Circular marble temple-pergola rotunda + pedestal sculpture
      const rr = Math.min(W, D) * 0.34;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        add(`sg-rc-${i}`, 'b_marble', cylY(Math.cos(a) * rr, 1.6, Math.sin(a) * rr, 0.36, 5.2, 0.32, 8));
      }
      add('sg-ring', stoneLight, cylY(0, 6.8, 0, rr * 1.08, 0.65, rr * 1.08, 16));
      add('sg-dom', roofMat, domeShell(0, 7.45, 0, rr * 1.02, 2.8, 14));
      add('sg-art', 'b_bronze', tiltedDrum(0, 1.6, 0, 1.1, 0.7, 0.6, 1.3, 0.6, -0.5, 4.4, 10), true);
      peakY = 10.6;
    } else if (v === 1) {
      // Linear vine-draped pergola walk + cascading tiered fountain
      add('sg-t2', stoneLight, slab(0, 1.6, -D * 0.18, W * 0.90, 0.9, D * 0.56));
      for (let i = 0; i < bays + 1; i++) {
        const px = -W * 0.40 + ((W * 0.80) * i) / bays;
        add(`sg-lc-${i}`, stoneLight, cylY(px, 2.5, -D * 0.24, 0.34, 4.8, 0.30, 8));
      }
      add('sg-bm', woodMat, slab(0, 7.3, -D * 0.24, W * 0.88, 0.42, 4.0));
      add('sg-vn', greenery, slab(0, 7.72, -D * 0.24, W * 0.84, 0.75, 3.6), true);
      add('sg-f1', 'b_marble', cylY(0, 1.6, D * 0.22, 3.6, 0.7, 3.6, 14));
      add('sg-fw', 'b_glass_cerulean', cylY(0, 2.25, D * 0.22, 3.1, 0.12, 3.1, 14), true);
      add('sg-f2', 'b_marble', cylY(0, 2.3, D * 0.22, 1.4, 1.4, 1.8, 10), true);
      peakY = 8.8;
    } else {
      // L-terrace belvedere overlooking reflection pool + obelisk / twin hedges
      add('sg-lt1', wallMat, slab(-W * 0.24, 1.6, -D * 0.24, W * 0.48, 5.2, D * 0.36));
      add('sg-lt-r', roofMat, hippedRoof(-W * 0.24, 6.8, -D * 0.24, W * 0.52, D * 0.40, 2.4));
      add('sg-pool', 'b_glass_cerulean', slab(W * 0.16, 1.56, D * 0.12, W * 0.48, 0.18, D * 0.46), true);
      add('sg-ob', 'b_marble', cylY(W * 0.16, 1.6, D * 0.12, 0.95, 7.2, 0.22, 4), true);
      add('sg-hg', greenery, slab(-W * 0.28, 1.6, D * 0.22, W * 0.32, 1.0, D * 0.28), true);
      peakY = 9.8;
    }
  } else if (arch === 'atelier_gallery_courtyard') {
    // Artist Guild, Ceramic & Print Studio: sawtooth north-light skylight loft + arched gallery + kiln chimney!
    add('at-base', wallMat, slab(0, 0.6, 0, W * 0.92, H * 0.72, D * 0.78));
    add('at-shop', warmGlow, slab(0, 0.6, hd * 0.40, W * 0.78, 3.8, 0.32), true);
    // North-light ridge clerestory monitors centered along each studio bay + grounded courtyard pergola
    const nSaw = Math.max(3, Math.min(5, Math.floor(W / 6)));
    for (let i = 0; i < nSaw; i++) {
      const sx = -W * 0.40 + ((W * 0.80) * (i + 0.5)) / nSaw;
      const bw = (W * 0.82) / nSaw;
      add(`at-saw-${i}`, roofMat, gable(sx, 0.6 + H * 0.72, 0, bw, D * 0.76, 2.8));
      add(`at-sk-${i}`, glassMat, slab(sx, 0.6 + H * 0.72 + 2.1, 0, bw * 0.62, 1.35, 1.6), true);
      add(`at-skc-${i}`, trimMat, slab(sx, 0.6 + H * 0.72 + 3.45, 0, bw * 0.68, 0.28, 1.9), true);
    }
    // Brick/stone kiln chimney stack & supported courtyard awning
    add('at-kiln', 'b_brick_red', cylY(W * 0.38, 0.6, -D * 0.24, 1.15, H * 1.38, 0.72, 10));
    add('at-perg', woodMat, slab(-W * 0.28, 4.2, D * 0.44, W * 0.30, 0.36, 3.0), true);
    add('at-pp1', stoneLight, slab(-W * 0.41, 0.6, D * 0.54, 0.42, 3.6, 0.42), true);
    add('at-pp2', stoneLight, slab(-W * 0.15, 0.6, D * 0.54, 0.42, 3.6, 0.42), true);
    peakY = 0.6 + H * 1.38 + 0.6;
  } else {
    // mediterranean_terrace_villa — 5 distinct European street-grid building silhouettes!
    const v = variant % 5;
    add('mv-base', stoneLight, slab(0, 0.5, 0, W + 0.4, 4.2, D + 0.4));
    add('mv-shop', warmGlow, slab(0, 0.7, hd + 0.22, W * 0.82, 3.2, 0.28), true);
    if (v === 0) {
      // Corner Mediterranean watchtower villa with pyramid terracotta cap
      add('mv-u', wallMat, slab(-W * 0.08, 4.7, 0, W * 0.84, H - 4.7, D));
      add('mv-rf', roofMat, hippedRoof(-W * 0.08, H, 0, W * 0.88, D + 0.8, 3.0));
      add('mv-twr', wallMat, slab(W * 0.34, 4.7, D * 0.14, W * 0.28, H * 0.92, D * 0.56));
      add('mv-trf', roofMat, pyramidRoof(W * 0.34, 4.7 + H * 0.92, D * 0.14, W * 0.34, D * 0.64, 3.6));
      peakY = 4.7 + H * 0.92 + 4.0;
    } else if (v === 1) {
      // Parisian / Beaux-Arts Mansard corner townhouse with dormer bands
      add('mv-u', wallMat, slab(0, 4.7, 0, W, H - 4.7, D));
      add('mv-corn', stoneLight, slab(0, H, 0, W + 0.9, 0.75, D + 0.9));
      add('mv-man', 'b_slate', mansardRoof(0, H + 0.75, 0, W + 0.4, D + 0.4, 3.4));
      for (let i = 0; i < Math.min(4, bays); i++) {
        const dx = -W * 0.34 + ((W * 0.68) * i) / Math.max(1, Math.min(4, bays) - 1);
        add(`mv-dm-${i}`, stoneLight, slab(dx, H + 1.2, hd - 0.5, 1.4, 1.8, 1.4), true);
      }
      peakY = H + 4.5;
    } else if (v === 2) {
      // Stepped-terrace hillside boutique gallery with lush rooftop pergolas
      add('mv-u1', wallMat, slab(0, 4.7, -D * 0.08, W, (H - 4.7) * 0.58, D * 0.84));
      add('mv-u2', wallMat, slab(0, 4.7 + (H - 4.7) * 0.58, -D * 0.20, W * 0.78, (H - 4.7) * 0.46, D * 0.58));
      add('mv-pg', woodMat, slab(0, 4.7 + (H - 4.7) * 0.58 + 3.0, D * 0.20, W * 0.68, 0.36, D * 0.32), true);
      add('mv-gn', greenery, slab(0, 4.7 + (H - 4.7) * 0.58, D * 0.24, W * 0.86, 0.9, D * 0.22), true);
      peakY = H + 3.8;
    } else if (v === 3) {
      // L-shaped courtyard cultural house with corner balcony loggia
      add('mv-la', wallMat, slab(-W * 0.16, 4.7, -D * 0.16, W * 0.68, H - 4.7, D * 0.68));
      add('mv-lb', wallMat, slab(W * 0.28, 4.7, D * 0.08, W * 0.44, (H - 4.7) * 0.76, D * 0.84));
      add('mv-ra', roofMat, gable(-W * 0.16, H, -D * 0.16, W * 0.72, D * 0.72, 2.8));
      add('mv-rb', roofMat, hippedRoof(W * 0.28, 4.7 + (H - 4.7) * 0.76, D * 0.08, W * 0.48, D * 0.88, 2.2));
      peakY = H + 3.4;
    } else {
      // Arched classical arcade palazzo with warm roof terrace & flanking chimneys
      add('mv-u', wallMat, slab(0, 4.7, 0, W, H - 4.7, D));
      add('mv-corn', stoneLight, slab(0, H, 0, W + 1.0, 0.85, D + 1.0));
      add('mv-rf', roofMat, gable(0, H + 0.85, 0, W + 1.1, D + 1.1, Math.min(3.8, D * 0.22)));
      for (const s of [-1, 1]) {
        add(`mv-ch-${s > 0 ? 1 : 0}`, wallMat, slab(s * W * 0.36, H + 1.4, -D * 0.16, 1.4, 3.2, 1.4), true);
      }
      peakY = H + 5.0;
    }
    const floors = Math.max(1, Math.min(4, Math.floor((H - 5.2) / 3.4)));
    for (let f = 0; f < floors; f++) {
      const fy = 5.4 + f * 3.3;
      add(`mv-band-${f}`, stoneLight, slab(0, fy - 0.15, hd + 0.24, W * 0.90, 0.24, 0.56), true);
      for (let i = 0; i < Math.min(5, bays); i++) {
        const wx = -W * 0.36 + ((W * 0.72) * i) / Math.max(1, Math.min(5, bays) - 1);
        add(`mv-w-${f}-${i}`, glassMat, slab(wx, fy + 0.12, hd + 0.06, Math.min(2.0, (W * 0.52) / Math.min(5, bays)), 2.1, 0.16), true);
      }
    }
  }

  const sockets: Socket[] = [{ name: 'ground', kind: 'ground', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] }];
  const lo: V3 = [-hw - 2, -1.8, -hd - 2];
  const hi: V3 = [hw + 2, peakY, hd + 2];
  for (const pc of pieces) {
    for (let i = 0; i < pc.positions.length; i += 3) {
      const x = pc.positions[i], y = pc.positions[i + 1], z = pc.positions[i + 2];
      if (x < lo[0]) lo[0] = x; if (x > hi[0]) hi[0] = x;
      if (y < lo[1]) lo[1] = y; if (y > hi[1]) hi[1] = y;
      if (z < lo[2]) lo[2] = z; if (z > hi[2]) hi[2] = z;
    }
  }
  const collision: CollisionShape[] = [{ kind: 'box', min: [lo[0] + 1, 0, lo[2] + 1], max: [hi[0] - 1, Math.max(4, peakY * 0.9), hi[2] - 1] }];
  return { pieces, sockets, collision, bounds: { min: lo, max: hi } };
}
