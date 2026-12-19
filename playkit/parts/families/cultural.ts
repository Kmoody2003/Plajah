// playkit/parts/families/cultural.ts
//
// Plajah Native Arts, Culture, Entertainment & Waterfront Architecture Family.
// Inspired directly by the Civic Riverfront reference sheets:
//   - Grand Opera House (vaulted glass shells, arched limestone colonnade, glowing foyer)
//   - Sculpted Waterfront Glass Art Museum (leaning/tapered curved drums + skybridges)
//   - Beaux-Arts Courtyard Museum / Gallery (colonnaded portico, central dome, grand stair)
//   - Botanical Glasshouse Conservatory (cross-plan vaulted glass + ribbed dome + cupolas)
//   - Waterfront Timber & Glass Pier Pavilion (cantilevered decks + stepped boardwalk terrace)
//   - Performing Arts / Symphony / Cinema Marquee Theater (cedar louvers + bronze canopy)
//   - Mediterranean Cultural Street-Grid Villa (arched storefronts, balconies, terracotta/slate roofs)
//   - Terraced Stone Sculpture Garden Pergola (limestone balustrades, fountain/sculpture, greenery)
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
  'sculpted_glass_museum',
  'beaux_arts_museum',
  'botanical_pavilion',
  'waterfront_timber_pier',
  'art_cinema_theater',
  'mediterranean_terrace_villa',
  'sculpture_garden_pergola',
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

function gable(cx: number, y0: number, cz: number, w: number, d: number, rise: number): Shell | null {
  const hw = w * 0.5, hd = d * 0.5;
  const r = (x: number): V3[] => [[x, y0, cz - hd], [x, y0, cz + hd], [x, y0 + rise, cz]];
  return loft([r(cx - hw), r(cx + hw)]);
}

function matId(id: string): string {
  return id.startsWith('b_') ? id : `b_${id}`;
}

export const CULTURAL: PartFamily = {
  id: 'cultural',
  version: 1,
  label: 'Civic, Arts & Cultural Architecture',
  category: 'building',
  budget: 'tower',
  blurb: 'Waterfront opera houses, sculpted glass art museums, Beaux-Arts galleries, botanical glasshouses, timber pier pavilions, performing arts theaters, Mediterranean street-grid villas & terraced sculpture pergolas.',
  params: [
    { key: 'archetype', label: 'Archetype', kind: 'choice', options: [...CULTURAL_ARCHETYPES], def: 'mediterranean_terrace_villa' },
    { key: 'wall', label: 'Primary stone / wall', kind: 'choice', options: ['limestone', 'travertine', 'sandstone', 'marble', 'stucco', 'terracotta', 'timber_louver'], def: 'limestone' },
    { key: 'trim', label: 'Trim / colonnade', kind: 'choice', options: ['travertine', 'marble', 'bronze', 'champagne_metal', 'copper_patina', 'timber_louver', 'aged_granite'], def: 'bronze' },
    { key: 'glass', label: 'Glazing', kind: 'choice', options: ['glass_cerulean', 'glass_silver', 'glass_warm', 'glass_blue', 'glass_emerald'], def: 'glass_cerulean' },
    { key: 'roof', label: 'Roof / dome', kind: 'choice', options: ['terracotta_red', 'copper_patina', 'slate', 'marble', 'timber_louver', 'titanium'], def: 'terracotta_red' },
    { key: 'w', label: 'Width', kind: 'number', min: 10, max: 96, step: 1, def: 28, unit: 'm' },
    { key: 'd', label: 'Depth', kind: 'number', min: 10, max: 72, step: 1, def: 20, unit: 'm' },
    { key: 'h', label: 'Height', kind: 'number', min: 5, max: 38, step: 0.5, def: 15, unit: 'm' },
    { key: 'bays', label: 'Bays / arches', kind: 'number', min: 2, max: 10, step: 1, def: 5 },
  ],
  requiredSockets: ['ground'],
  words: ['museum', 'opera', 'theater', 'gallery', 'botanical', 'pavilion', 'cultural', 'arts', 'riverfront', 'pergola'],
  generate(p, ctx) {
    return generateCultural(p, ctx);
  },
};

function generateCultural(p: Record<string, number | string | boolean>, ctx: GenContext) {
  const arch = str(p, 'archetype', 'mediterranean_terrace_villa') as CulturalArchetype;
  const wallMat = matId(str(p, 'wall', 'limestone'));
  const trimMat = matId(str(p, 'trim', 'bronze'));
  const glassMat = matId(str(p, 'glass', 'glass_cerulean'));
  const roofMat = matId(str(p, 'roof', 'terracotta_red'));
  const plinthMat = 'b_aged_granite';
  const warmGlow = 'b_shop_interior';
  const greenery = 'b_greenery';
  const goldMat = 'b_gold_trim';
  const woodMat = 'b_timber_louver';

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

  // Grounded stone waterfront plinth extending safely below grade (y = -1.8 m)
  add('plinth', plinthMat, slab(0, -1.8, 0, W + 2.2, 2.55, D + 2.2));
  let peakY = H + 3;

  if (arch === 'opera_glass_vault') {
    // Grand vaulted limestone & diagrid-glass symphony/opera hall inspired by reference!
    add('podium', wallMat, slab(0, 0.7, 0, W + 4.0, 2.2, D + 4.0));
    // Grand front stair flight descending toward +Z riverfront
    for (let s = 0; s < (full ? 5 : 3); s++) {
      const f = s / (full ? 5 : 3);
      add(`stair-${s}`, 'b_travertine', slab(0, f * 2.1, hd + 2.2 + (1 - f) * 3.8, W * 0.62, 0.45, 1.3), true);
    }
    // Fly-tower limestone core behind
    add('fly-tower', wallMat, slab(0, 2.8, -hd * 0.36, W * 0.48, H * 1.45, D * 0.44));
    add('fly-crown', trimMat, slab(0, 2.8 + H * 1.45, -hd * 0.36, W * 0.51, 0.9, D * 0.47));
    // Sweeping central vaulted glass foyer + two flanking wings
    add('foyer-glow', warmGlow, slab(0, 3.0, hd * 0.16, W * 0.56, H * 0.68, D * 0.50));
    add('vault-c', glassMat, vaultShell(0, 2.9 + H * 0.52, hd * 0.18, W * 0.62, D * 0.68, H * 0.52, seg(12, 8)));
    add('vault-l', glassMat, vaultShell(-hw * 0.58, 2.9 + H * 0.34, hd * 0.08, W * 0.40, D * 0.56, H * 0.38, seg(10, 6)));
    add('vault-r', glassMat, vaultShell(hw * 0.58, 2.9 + H * 0.34, hd * 0.08, W * 0.40, D * 0.56, H * 0.38, seg(10, 6)));
    // Arched limestone framing ribs / piers
    const nPier = Math.max(4, Math.min(8, bays + 1));
    for (let i = 0; i < nPier; i++) {
      const px = -hw * 0.88 + ((W * 0.88) * i) / (nPier - 1);
      add(`op-pier-${i}`, wallMat, slab(px, 2.8, hd * 0.48, 1.15, H * 0.65, 1.35));
      add(`op-cap-${i}`, goldMat, slab(px, 2.8 + H * 0.65, hd * 0.48, 1.45, 0.55, 1.6), true);
    }
    peakY = 2.8 + H * 1.45 + 1.5;
  } else if (arch === 'sculpted_glass_museum') {
    // Leaning/tapered curved glass drums joined by sky-galleries (reference: Glass_art_museum_on_waterfront!)
    const drums = W >= 32 ? 3 : 2;
    const baseD = Math.min(D * 0.44, W / (drums * 1.4));
    for (let i = 0; i < drums; i++) {
      const dx = drums === 3 ? (i - 1) * (W * 0.30) : (i === 0 ? -W * 0.22 : W * 0.22);
      const dz = (i % 2 === 0 ? 1 : -1) * D * 0.08;
      const dh = H * (i === 1 ? 1.18 : 0.86 + (ctx.rand() * 0.22));
      const rxB = baseD * (0.95 + (i === 1 ? 0.14 : 0));
      const rxT = rxB * (i % 2 === 0 ? 1.16 : 0.82);
      const tiltX = (i === 0 ? -1.4 : i === drums - 1 ? 1.6 : 0.8);
      add(`gm-drum-${i}`, glassMat, tiltedDrum(dx, 0.6, dz, rxB, rxB * 0.88, rxT, rxT * 0.90, tiltX, i === 1 ? 1.2 : -0.6, dh, seg(16, 10)));
      // Warm glowing interior exhibition floors visible through glass
      for (let fl = 0; fl < (full ? 3 : 2); fl++) {
        const fy = 2.2 + fl * (dh * 0.28);
        add(`gm-flr-${i}-${fl}`, warmGlow, cylY(dx + tiltX * (fy / dh), fy, dz, rxB * 0.72, 1.35, rxB * 0.72, seg(12, 8)), true);
      }
      add(`gm-rim-${i}`, trimMat, cylY(dx + tiltX, 0.6 + dh, dz + (i === 1 ? 1.2 : -0.6), rxT * 1.02, 0.55, rxT * 1.02, seg(14, 8)), true);
    }
    // Glazed connecting gallery bridge & cantilevered entry canopy
    add('gm-bridge', glassMat, slab(0, H * 0.36, -D * 0.04, W * 0.72, H * 0.30, D * 0.28));
    add('gm-back', wallMat, slab(0, 0.6, -hd * 0.62, W * 0.66, H * 0.72, D * 0.26));
    add('gm-canopy', trimMat, slab(0, 4.4, hd * 0.58, W * 0.42, 0.32, 3.8), true);
    peakY = H * 1.26;
  } else if (arch === 'beaux_arts_museum') {
    // Grand limestone courtyard museum with classical colonnade & copper/marble dome!
    add('bm-podium', 'b_travertine', slab(0, 0.6, 0, W + 2.0, 2.0, D + 2.0));
    add('bm-main', wallMat, slab(0, 2.6, 0, W, H, D));
    add('bm-cornice', 'b_travertine', slab(0, 2.6 + H, 0, W + 1.4, 1.35, D + 1.4));
    add('bm-attic', wallMat, slab(0, 3.95 + H, -D * 0.06, W * 0.64, H * 0.26, D * 0.60));
    // Classical front portico colonnade (+Z)
    const cols = Math.max(4, Math.min(10, bays + 2));
    const cSpan = W * 0.66;
    for (let i = 0; i < cols; i++) {
      const cx = -cSpan * 0.5 + (cSpan * i) / (cols - 1);
      add(`bm-col-${i}`, 'b_marble', cylY(cx, 2.6, hd + 1.9, 0.56, H - 0.8, 0.48, seg(10, 6)));
    }
    add('bm-entab', 'b_travertine', slab(0, 1.8 + H, hd + 1.9, cSpan + 2.4, 1.45, 3.4));
    // Pediment crown triangle
    add('bm-ped', 'b_travertine', gable(0, 3.25 + H, hd + 1.9, cSpan + 2.6, 3.2, 2.6));
    // Recessed warm-lit tall gallery windows along wings
    const nWin = Math.max(3, bays);
    for (let i = 0; i < nWin; i++) {
      const wx = -W * 0.42 + ((W * 0.84) * i) / Math.max(1, nWin - 1);
      add(`bm-win-f-${i}`, warmGlow, slab(wx, 4.6, hd + 0.06, 1.8, H * 0.54, 0.16), true);
      add(`bm-win-b-${i}`, glassMat, slab(wx, 4.6, -hd - 0.06, 1.8, H * 0.54, 0.16), true);
    }
    // Central copper-patina / limestone rotunda dome
    const dR = Math.min(W, D) * 0.26;
    add('bm-drum', 'b_travertine', cylY(0, 3.95 + H + H * 0.26, -D * 0.06, dR, H * 0.28, dR, seg(16, 10)));
    add('bm-dome', roofMat, domeShell(0, 3.95 + H + H * 0.54, -D * 0.06, dR * 1.04, dR * 0.86, seg(18, 10)));
    add('bm-lantern', goldMat, cylY(0, 3.95 + H + H * 0.54 + dR * 0.82, -D * 0.06, dR * 0.18, 2.4, dR * 0.12, 8), true);
    peakY = 4 + H * 1.54 + dR * 0.86 + 2.6;
  } else if (arch === 'botanical_pavilion') {
    // Cross-plan glasshouse conservatory crowned with ribbed dome & interior palms!
    const armW = Math.min(12, D * 0.48);
    add('bot-base-x', wallMat, slab(0, 0.4, 0, W, 1.8, armW));
    add('bot-base-z', wallMat, slab(0, 0.4, 0, armW, 1.8, D));
    add('bot-gl-x', glassMat, slab(0, 2.2, 0, W - 0.3, H * 0.52, armW - 0.3));
    add('bot-gl-z', glassMat, slab(0, 2.2, 0, armW - 0.3, H * 0.52, D - 0.3));
    add('bot-vx', glassMat, vaultShell(0, 2.2 + H * 0.52, 0, armW - 0.2, W - 0.2, armW * 0.38, seg(8, 6)));
    add('bot-green', greenery, slab(0, 2.3, 0, W * 0.72, 2.6, armW * 0.52), true);
    const dR = Math.max(5.2, Math.min(W, D) * 0.32);
    add('bot-dome-drum', trimMat, cylY(0, 2.2 + H * 0.46, 0, dR, 2.4, dR, seg(16, 10)));
    add('bot-dome', glassMat, domeShell(0, 4.6 + H * 0.46, 0, dR * 1.03, dR * 1.08, seg(18, 10)));
    add('bot-finial', goldMat, cylY(0, 4.6 + H * 0.46 + dR * 1.04, 0, 0.65, 2.2, 0.12, 8), true);
    // Corner cupolas
    if (mid) {
      for (const sx of [-hw * 0.72, hw * 0.72]) {
        add(`bot-cup-${sx > 0 ? 1 : 0}`, glassMat, domeShell(sx, 2.2 + H * 0.52, 0, armW * 0.42, armW * 0.46, 10), true);
      }
    }
    peakY = 4.6 + H * 0.46 + dR * 1.08 + 2.4;
  } else if (arch === 'waterfront_timber_pier') {
    // Cantilevered warm cedar/teak timber & glass gallery pavilion over stepped pier!
    const deckH = 2.0;
    add('wp-deck', woodMat, slab(0, 0, 0, W + 3.0, deckH, D + 4.0));
    // Stepped boardwalk amphitheater down toward +Z water edge
    for (let s = 0; s < 3; s++) {
      add(`wp-step-${s}`, woodMat, slab(0, s * 0.62, hd + 1.8 + (2 - s) * 1.2, W * 0.88, 0.62, 1.3), true);
    }
    // Lower glazed waterfront café/gallery level
    add('wp-l1-gl', glassMat, slab(-hw * 0.24, deckH, 0, W * 0.42, 4.6, D * 0.68));
    add('wp-l1-glow', warmGlow, slab(hw * 0.26, deckH, 0, W * 0.36, 4.6, D * 0.62));
    // Mid cantilevered timber wrap-around terrace deck
    add('wp-mid-deck', woodMat, slab(0, deckH + 4.6, 0.6, W + 1.6, 0.65, D * 0.92));
    // Upper cantilevered twin timber/glass lounge wings spanning over central breezeway
    add('wp-l2-gl', glassMat, slab(0, deckH + 5.25, -0.4, W * 0.94, 4.4, D * 0.66));
    add('wp-roof', woodMat, slab(0, deckH + 9.65, 0.4, W + 2.8, 0.82, D * 0.96));
    add('wp-fascia', trimMat, slab(0, deckH + 10.47, 0.4, W + 2.9, 0.28, D * 0.97), true);
    peakY = deckH + 11.2;
  } else if (arch === 'art_cinema_theater') {
    // Contemporary performing arts / jazz / cinema marquee pavilion with warm cedar louvers & bronze canopy
    add('act-body', wallMat, slab(0, 0.6, -1.0, W, H, D - 2.0));
    add('act-cornice', trimMat, slab(0, 0.6 + H, -1.0, W + 0.8, 0.9, D - 1.2));
    // Glowing tall double-height glazed lobby facing +Z
    add('act-lobby', warmGlow, slab(0, 0.6, hd - 2.0, W * 0.72, Math.min(8.5, H * 0.65), 1.6));
    // Sculptural vertical cedar-louver sun-screen fins across upper facade
    const finN = full ? Math.max(6, Math.min(14, Math.floor(W / 2.2))) : 6;
    for (let i = 0; i < finN; i++) {
      const fx = -W * 0.42 + ((W * 0.84) * i) / Math.max(1, finN - 1);
      add(`act-fin-${i}`, woodMat, slab(fx, 4.8, hd - 0.8, 0.36, H - 4.2, 1.35), true);
    }
    // Iconic cantilevered bronze theater marquee canopy with warm under-glow
    add('act-marquee', trimMat, slab(0, 4.4, hd + 1.4, W * 0.68, 0.85, 4.8));
    add('act-marq-lit', goldMat, slab(0, 4.18, hd + 1.4, W * 0.64, 0.22, 4.2), true);
    // Rooftop terrace pergola greenery
    add('act-green', greenery, slab(0, 1.5 + H, -hd * 0.2, W * 0.62, 1.3, D * 0.36), true);
    peakY = H + 3.2;
  } else if (arch === 'sculpture_garden_pergola') {
    // Terraced Mediterranean limestone garden court with arched pergola, central fountain & bronze sculpture!
    add('sg-t1', 'b_travertine', slab(0, 0.4, 0, W, 1.3, D));
    add('sg-t2', 'b_travertine', slab(0, 1.7, -D * 0.16, W * 0.88, 1.2, D * 0.68));
    // Stone balustrade rails around perimeter
    add('sg-bal-f', wallMat, slab(0, 1.7, hd - 0.45, W * 0.96, 1.05, 0.55));
    add('sg-bal-l', wallMat, slab(-hw + 0.45, 1.7, 0, 0.55, 1.05, D * 0.94));
    add('sg-bal-r', wallMat, slab(hw - 0.45, 1.7, 0, 0.55, 1.05, D * 0.94));
    // Colonnaded limestone pergola across rear terrace
    const pN = Math.max(4, Math.min(8, bays + 1));
    for (let i = 0; i < pN; i++) {
      const px = -W * 0.38 + ((W * 0.76) * i) / (pN - 1);
      add(`sg-col-${i}`, 'b_travertine', cylY(px, 2.9, -D * 0.26, 0.34, 4.6, 0.30, 8));
    }
    add('sg-beam', woodMat, slab(0, 7.5, -D * 0.26, W * 0.84, 0.42, 4.2));
    add('sg-vines', greenery, slab(0, 7.92, -D * 0.26, W * 0.80, 0.85, 3.8), true);
    // Central tiered fountain & abstract bronze sculpture
    add('sg-basin', 'b_marble', cylY(0, 1.7, D * 0.16, Math.min(4.2, W * 0.18), 0.75, Math.min(4.2, W * 0.18), seg(14, 8)));
    add('sg-water', 'b_glass_cerulean', cylY(0, 2.40, D * 0.16, Math.min(3.6, W * 0.15), 0.12, Math.min(3.6, W * 0.15), seg(14, 8)), true);
    add('sg-sculpt', 'b_bronze', tiltedDrum(0, 2.5, D * 0.16, 0.95, 0.65, 0.55, 1.15, 0.55, -0.4, 4.6, 10), true);
    // Lush flanking planter hedges
    add('sg-hedge-l', greenery, slab(-hw * 0.66, 1.7, D * 0.18, W * 0.20, 1.1, D * 0.36), true);
    add('sg-hedge-r', greenery, slab(hw * 0.66, 1.7, D * 0.18, W * 0.20, 1.1, D * 0.36), true);
    peakY = 9.0;
  } else {
    // mediterranean_terrace_villa: warm European street-grid building (cafés, galleries, cultural studios, boutique hotels!)
    add('mv-base', 'b_travertine', slab(0, 0.4, 0, W + 0.5, 4.4, D + 0.5));
    // Warm-lit ground-floor café/gallery colonnade arcade
    add('mv-shop', warmGlow, slab(0, 0.7, hd + 0.22, W * 0.86, 3.4, 0.26));
    add('mv-upper', wallMat, slab(0, 4.8, 0, W, H - 4.8, D));
    add('mv-cornice', 'b_travertine', slab(0, H, 0, W + 1.0, 0.82, D + 1.0));
    add('mv-roof', roofMat, gable(0, H + 0.82, 0, W + 1.2, D + 1.2, Math.min(4.2, D * 0.19)));
    // Rhythmic recessed arched/tall shuttered window bays & limestone balcony ledges
    const floors = Math.max(1, Math.min(5, Math.floor((H - 5.2) / 3.4)));
    for (let f = 0; f < floors; f++) {
      const fy = 5.4 + f * 3.3;
      add(`mv-band-${f}`, 'b_travertine', slab(0, fy - 0.15, hd + 0.25, W * 0.94, 0.28, 0.65), true);
      for (let i = 0; i < bays; i++) {
        const wx = -W * 0.38 + ((W * 0.76) * i) / Math.max(1, bays - 1);
        add(`mv-w-${f}-${i}`, glassMat, slab(wx, fy + 0.15, hd + 0.06, Math.min(2.1, (W * 0.56) / bays), 2.15, 0.16), true);
      }
    }
    if (mid && ctx.rand() < 0.65) {
      add('mv-pergola', woodMat, slab(0, H + 0.82, 0, W * 0.42, 0.35, D * 0.36), true);
      add('mv-green', greenery, slab(0, H + 1.15, 0, W * 0.38, 0.75, D * 0.32), true);
    }
    peakY = H + 5.0;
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
  const collision: CollisionShape[] = [{
    type: 'box',
    center: [(lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5, (lo[2] + hi[2]) * 0.5],
    half: [(hi[0] - lo[0]) * 0.5 + 0.05, (hi[1] - lo[1]) * 0.5 + 0.05, (hi[2] - lo[2]) * 0.5 + 0.05],
  }];
  return { pieces, sockets, collision };
}
