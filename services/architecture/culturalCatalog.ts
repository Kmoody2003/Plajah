// services/architecture/culturalCatalog.ts
//
// 80 Unique Arts, Culture, Entertainment & Civic Riverfront Buildings (CUL-001 .. CUL-080).
// Directly inspired by the Civic Riverfront architectural & landscape reference sheets:
//   - Grand Opera Houses & Vaulted Glass Symphony Halls
//   - Sculpted Leaning-Drum Waterfront Glass Art Museums
//   - Beaux-Arts Courtyard Museums, Libraries & Science Galleries
//   - Botanical Glasshouse Conservatories & Floral Pavilions
//   - Cantilevered Timber & Glass Waterfront Boardwalk Pier Pavilions
//   - Performing Arts, Jazz, Cinema Marquee & Dance Theaters
//   - Mediterranean Limestone & Terracotta Street-Grid Galleries, Cafes & Cultural Studios
//   - Terraced Stone Sculpture Garden Pergolas & Fountain Courts

import type { PartRecipe } from '../../playkit/parts/types';
import type { CulturalArchetype } from '../../playkit/parts/families/cultural';

export type CulturalSector = 'opera_marina' | 'museum_gardens' | 'amphitheatre_beach' | 'parklands';

export interface PlajahCulturalSpec {
  id: string;
  slug: string;
  sector: CulturalSector;
  name: string;
  archetype: CulturalArchetype;
  w: number;
  d: number;
  h: number;
  recipe: PartRecipe;
}

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const hashSeed = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h) % 999983 + 1;
};
const pick = <T,>(arr: readonly T[], i: number): T => arr[((i % arr.length) + arr.length) % arr.length];

const OPERA_NAMES = [
  'Grand Riverfront Lyric Opera', 'Ironport Philharmonic Glass Hall', 'Harbor Ballet & Chamber Palace',
  'Great Lakes Choral Pavilion', 'Waterside Symphony Conservatory', 'Belle Isle Recital Hall',
];
const GLASS_MUSEUM_NAMES = [
  'Riverwalk Museum of Glass Art', 'Contemporary Light Pavilion', 'Modern Kinetic Sculpture Hall',
  'Lakefront Digital Arts Institute', 'Aurora Design & Architecture Center', 'Foundry Glassworks Gallery',
  'New Horizon Media Art Museum', 'Crystal Basin Photography Wing', 'Harbor Reflections Art Cube',
  'Great Lakes Maritime Tech Pavilion',
];
const BEAUX_NAMES = [
  'Ironport Museum of Fine Arts', 'Civic Academy of Sciences', 'Great Lakes Natural History Hall',
  'Riverfront Heritage Library', 'Institute of Classical Antiquity', 'North Coast Maritime Museum',
  'Municipal Arts & Sculpture Archive', 'Founders Memorial Gallery', 'Michigan Conservatory of Letters',
  'Grand Esplanade Civic Rotunda',
];
const BOTANICAL_NAMES = [
  'Showcase Botanical Glasshouse', 'Orchid & Palm Conservatory', 'Alpine Flora Dome Pavilion',
  'Riverfront Fern & Lotus House', 'Great Lakes Prairie Seed Vault', 'Mediterranean Citrus Orangery',
];
const PIER_NAMES = [
  'Marina Boardwalk Timber Pavilion', 'Yacht Club Overlook Deck House', 'Pier Cafe & Oyster Terrace',
  'Riverwalk Sunset Ferry Terminal', 'East Quay Kayak & Arts Boathouse', 'Beach Promenade Gelato Pavilion',
  'Harbor Point Sail Loft & Bistro', 'Twilight Jazz Boardwalk Lounge',
];
const THEATER_NAMES = [
  'Starlight Cinema & Film Center', 'Riverfront Repertory Playhouse', 'Canal Street Jazz & Blues Club',
  'Ironport Dance & Fringe Studio', 'Grand Marquee Screening House', 'Civic Amphitheater Green Room',
  'Lakeview Acoustic Listening Room', 'Waterside Comedy & Cabaret Hall', 'Festival Media & Broadcast Hub',
  'Boulevard Independent Cinema',
];
const PERGOLA_NAMES = [
  'Terraced Fountain Belvedere', 'Limestone Sculpture Garden Court', 'Bougainvillea Promenade Pergola',
  'Marina Rose Garden Pavilion', 'Riverfront Cypress Reflection Court', 'Civic Overlook Balustrade Plaza',
  'Bronze Ribbon Sculpture Terrace', 'East Bank Botanical Pergola Walk',
];
const VILLA_NAMES = [
  'Villa Belvedere Art Gallery', 'Maison Lumiere Bistro & Loft', 'Palazzo Riviera Design Studio',
  'Promenade Atelier & Print Shop', 'Terrace Courtyard Bookshop', 'Grand Boulevard Opera Hotel',
  'Riverwalk Ceramic & Clay Guild', 'Sunlit Conservatory Tea Room', 'Marina Watchtower Residences',
  'Artisan Violin & Luthier House', 'Cypress Court Writers Guild', 'Esplanade Pastry & Espresso',
  'Villa Solare Architecture Firm', 'Harborview Textile & Fashion Loft', 'Lakeside Antique & Rare Books',
  'Colonnade Music School Annex', 'Palm Terrace Boutique Suites', 'Riviera Film Production Office',
  'Marble Arch Chamber Ensemble', 'Promenade Photography Studio', 'Civic Plaza Cultural Center',
  'Waterside Culinary Arts House',
];

let _cached80: PlajahCulturalSpec[] | null = null;

export function getCulturalCatalog80(): PlajahCulturalSpec[] {
  if (_cached80) return _cached80;
  const list: PlajahCulturalSpec[] = [];
  let idx = 1;

  const push = (
    sector: CulturalSector,
    name: string,
    archetype: CulturalArchetype,
    w: number, d: number, h: number,
    wall: string, trim: string, glass: string, roof: string, bays: number,
  ) => {
    const id = `CUL-${String(idx++).padStart(3, '0')}`;
    list.push({
      id,
      slug: slugify(`${id}-${name}`),
      sector,
      name,
      archetype,
      w: +w.toFixed(1), d: +d.toFixed(1), h: +h.toFixed(1),
      recipe: {
        family: 'cultural',
        seed: hashSeed(`${id}:${name}`),
        params: { archetype, wall, trim, glass, roof, w, d, h, bays },
      },
    });
  };

  OPERA_NAMES.forEach((n, i) => push(
    i < 4 ? 'opera_marina' : 'amphitheatre_beach',
    n, 'opera_glass_vault', 38 + (i % 3) * 8, 28 + (i % 2) * 6, 17 + (i % 3) * 3,
    pick(['limestone', 'travertine', 'marble'], i),
    pick(['bronze', 'champagne_metal', 'copper_patina'], i),
    pick(['glass_cerulean', 'glass_silver', 'glass_warm'], i),
    pick(['titanium', 'copper_patina', 'marble'], i),
    5 + (i % 3),
  ));

  GLASS_MUSEUM_NAMES.forEach((n, i) => push(
    i < 7 ? 'museum_gardens' : 'opera_marina',
    n, 'sculpted_glass_museum', 28 + (i % 4) * 6, 20 + (i % 3) * 4, 13 + (i % 4) * 2.5,
    pick(['limestone', 'marble', 'travertine'], i),
    pick(['champagne_metal', 'bronze', 'aged_granite'], i),
    pick(['glass_cerulean', 'glass_silver', 'glass_emerald', 'glass_blue'], i),
    'titanium', 4 + (i % 3),
  ));

  BEAUX_NAMES.forEach((n, i) => push(
    i < 6 ? 'museum_gardens' : 'parklands',
    n, 'beaux_arts_museum', 30 + (i % 4) * 7, 22 + (i % 3) * 5, 14 + (i % 3) * 2.5,
    pick(['limestone', 'travertine', 'sandstone', 'marble'], i),
    pick(['bronze', 'marble', 'travertine'], i),
    pick(['glass_warm', 'glass_silver', 'glass_blue'], i),
    pick(['copper_patina', 'slate', 'marble'], i),
    5 + (i % 4),
  ));

  BOTANICAL_NAMES.forEach((n, i) => push(
    i < 4 ? 'museum_gardens' : 'parklands',
    n, 'botanical_pavilion', 28 + (i % 3) * 8, 22 + (i % 2) * 8, 12 + (i % 3) * 2,
    pick(['travertine', 'limestone', 'marble'], i),
    pick(['copper_patina', 'champagne_metal', 'bronze'], i),
    pick(['glass_silver', 'glass_cerulean', 'glass_emerald'], i),
    'copper_patina', 4,
  ));

  PIER_NAMES.forEach((n, i) => push(
    i % 2 === 0 ? 'opera_marina' : 'amphitheatre_beach',
    n, 'waterfront_timber_pier', 20 + (i % 4) * 5, 14 + (i % 3) * 3, 10 + (i % 2) * 1.5,
    'timber_louver',
    pick(['bronze', 'timber_louver', 'champagne_metal'], i),
    pick(['glass_warm', 'glass_cerulean', 'glass_silver'], i),
    'timber_louver', 4,
  ));

  THEATER_NAMES.forEach((n, i) => push(
    i < 6 ? 'amphitheatre_beach' : 'opera_marina',
    n, 'art_cinema_theater', 24 + (i % 4) * 5, 18 + (i % 3) * 3, 13 + (i % 3) * 2.5,
    pick(['travertine', 'sandstone', 'limestone', 'stucco'], i),
    pick(['bronze', 'champagne_metal', 'timber_louver'], i),
    pick(['glass_warm', 'glass_silver', 'glass_blue'], i),
    pick(['slate', 'timber_louver', 'terracotta_red'], i),
    5 + (i % 3),
  ));

  PERGOLA_NAMES.forEach((n, i) => push(
    i < 4 ? 'parklands' : 'museum_gardens',
    n, 'sculpture_garden_pergola', 18 + (i % 3) * 5, 14 + (i % 3) * 4, 7.5 + (i % 2) * 1.5,
    pick(['travertine', 'limestone', 'sandstone'], i),
    'timber_louver', 'glass_cerulean', 'terracotta_red', 4 + (i % 3),
  ));

  VILLA_NAMES.forEach((n, i) => {
    const sectors: CulturalSector[] = ['opera_marina', 'museum_gardens', 'amphitheatre_beach', 'parklands'];
    push(
      sectors[i % 4],
      n, 'mediterranean_terrace_villa', 18 + (i % 5) * 4, 14 + (i % 3) * 3, 13 + (i % 5) * 2.5,
      pick(['sandstone', 'stucco', 'travertine', 'terracotta', 'limestone'], i),
      pick(['travertine', 'bronze', 'timber_louver'], i),
      pick(['glass_warm', 'glass_blue', 'glass_silver'], i),
      pick(['terracotta_red', 'slate', 'copper_patina'], i),
      4 + (i % 4),
    );
  });

  _cached80 = list;
  return list;
}
