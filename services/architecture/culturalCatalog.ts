// services/architecture/culturalCatalog.ts
//
// 80 Unique, Purpose-Built Arts, Culture, Entertainment & Civic Riverfront Buildings (CUL-001 .. CUL-080).
// Every single building uses one of 20 distinct architectural archetypes + parametric silhouette variants,
// matched to its exact civic program (opera, symphony sail hall, recital wave hall, twisted glass museum,
// spiral rotunda gallery, cantilevered monolith museum, Beaux-Arts U-wing museum, heritage library, twin-dome
// astronomical observatory, cross-plan/geodesic botanical glasshouse, citrus orangery, timber pier pavilion,
// nautical yacht club boathouse, ferry terminal arch, Art Deco cinema, fluted jazz rotunda, parabolic bandshell,
// 4-plan sculpture garden pergola, north-light sawtooth artist atelier, and 5-variant Mediterranean terrace villas).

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

interface SpecRow {
  sector: CulturalSector;
  name: string;
  archetype: CulturalArchetype;
  variant: number;
  w: number;
  d: number;
  h: number;
  wall: string;
  trim: string;
  glass: string;
  roof: string;
  bays: number;
}

const ROWS_80: SpecRow[] = [
  // ── 1. Opera, Symphony & Choral Halls (6 buildings · 3 distinct archetypes!) ──
  { sector: 'opera_marina', name: 'Grand Riverfront Lyric Opera', archetype: 'opera_glass_vault', variant: 0, w: 46, d: 34, h: 19, wall: 'limestone', trim: 'bronze', glass: 'glass_cerulean', roof: 'titanium', bays: 7 },
  { sector: 'opera_marina', name: 'Ironport Philharmonic Crown Hall', archetype: 'opera_glass_vault', variant: 1, w: 42, d: 30, h: 18, wall: 'travertine', trim: 'champagne_metal', glass: 'glass_warm', roof: 'copper_patina', bays: 6 },
  { sector: 'opera_marina', name: 'Harbor Ballet & Sail Palace', archetype: 'sail_concert_hall', variant: 0, w: 44, d: 32, h: 21, wall: 'marble', trim: 'champagne_metal', glass: 'glass_silver', roof: 'marble', bays: 6 },
  { sector: 'opera_marina', name: 'Great Lakes Acoustic Sail Hall', archetype: 'sail_concert_hall', variant: 1, w: 38, d: 28, h: 18, wall: 'limestone', trim: 'bronze', glass: 'glass_cerulean', roof: 'titanium', bays: 5 },
  { sector: 'amphitheatre_beach', name: 'Waterside Symphony Wave Hall', archetype: 'wave_recital_hall', variant: 0, w: 36, d: 24, h: 15, wall: 'timber_louver', trim: 'bronze', glass: 'glass_warm', roof: 'timber_louver', bays: 6 },
  { sector: 'amphitheatre_beach', name: 'Belle Isle Choral Recital Pavilion', archetype: 'wave_recital_hall', variant: 1, w: 32, d: 22, h: 14, wall: 'travertine', trim: 'titanium', glass: 'glass_blue', roof: 'titanium', bays: 5 },

  // ── 2. Modern Art Museums & Galleries (10 buildings · 3 distinct archetypes!) ──
  { sector: 'museum_gardens', name: 'Riverwalk Museum of Glass Art', archetype: 'sculpted_glass_museum', variant: 0, w: 36, d: 26, h: 16, wall: 'limestone', trim: 'champagne_metal', glass: 'glass_cerulean', roof: 'titanium', bays: 5 },
  { sector: 'museum_gardens', name: 'Contemporary Crystal Fin Pavilion', archetype: 'sculpted_glass_museum', variant: 1, w: 34, d: 24, h: 19, wall: 'marble', trim: 'metal_dark', glass: 'glass_silver', roof: 'titanium', bays: 4 },
  { sector: 'opera_marina', name: 'Lakefront Digital Arts Drums', archetype: 'sculpted_glass_museum', variant: 2, w: 42, d: 22, h: 17, wall: 'travertine', trim: 'bronze', glass: 'glass_teal', roof: 'titanium', bays: 5 },
  { sector: 'museum_gardens', name: 'Spiral Rotunda of Modern Art', archetype: 'spiral_gallery_rotunda', variant: 0, w: 32, d: 30, h: 18, wall: 'stucco', trim: 'travertine', glass: 'glass_silver', roof: 'marble', bays: 5 },
  { sector: 'museum_gardens', name: 'Aurora Helical Design Museum', archetype: 'spiral_gallery_rotunda', variant: 1, w: 36, d: 32, h: 20, wall: 'limestone', trim: 'champagne_metal', glass: 'glass_warm', roof: 'titanium', bays: 6 },
  { sector: 'parklands', name: 'Foundry Glassworks Spiral Wing', archetype: 'spiral_gallery_rotunda', variant: 0, w: 28, d: 26, h: 15, wall: 'boardformed', trim: 'bronze', glass: 'glass_emerald', roof: 'titanium', bays: 4 },
  { sector: 'museum_gardens', name: 'New Horizon Cantilever Museum', archetype: 'cantilever_monolith_museum', variant: 0, w: 38, d: 26, h: 17, wall: 'boardformed', trim: 'bronze', glass: 'glass_obsidian', roof: 'copper_patina', bays: 5 },
  { sector: 'museum_gardens', name: 'Kinetic Sculpture Monolith Hall', archetype: 'cantilever_monolith_museum', variant: 1, w: 34, d: 24, h: 15, wall: 'marble', trim: 'metal_dark', glass: 'glass_blue', roof: 'slate', bays: 4 },
  { sector: 'opera_marina', name: 'Crystal Basin Photography Cube', archetype: 'cantilever_monolith_museum', variant: 0, w: 30, d: 22, h: 14, wall: 'precast', trim: 'champagne_metal', glass: 'glass_silver', roof: 'titanium', bays: 4 },
  { sector: 'museum_gardens', name: 'Maritime Architecture Center', archetype: 'cantilever_monolith_museum', variant: 1, w: 40, d: 28, h: 18, wall: 'travertine', trim: 'aged_granite', glass: 'glass_teal', roof: 'bronze', bays: 5 },

  // ── 3. Classical Museums, Libraries & Science Observatories (10 buildings · 3 archetypes!) ──
  { sector: 'museum_gardens', name: 'Ironport Museum of Fine Arts', archetype: 'beaux_arts_museum', variant: 0, w: 44, d: 30, h: 17, wall: 'limestone', trim: 'marble', glass: 'glass_warm', roof: 'copper_patina', bays: 8 },
  { sector: 'museum_gardens', name: 'Great Lakes Natural History Hall', archetype: 'beaux_arts_museum', variant: 1, w: 40, d: 28, h: 16, wall: 'travertine', trim: 'bronze', glass: 'glass_silver', roof: 'slate', bays: 7 },
  { sector: 'parklands', name: 'Institute of Classical Antiquity', archetype: 'beaux_arts_museum', variant: 0, w: 36, d: 24, h: 15, wall: 'sandstone', trim: 'travertine', glass: 'glass_warm', roof: 'copper_patina', bays: 6 },
  { sector: 'parklands', name: 'Founders Memorial Art Rotunda', archetype: 'beaux_arts_museum', variant: 1, w: 32, d: 26, h: 15, wall: 'marble', trim: 'bronze', glass: 'glass_blue', roof: 'marble', bays: 6 },
  { sector: 'museum_gardens', name: 'Riverfront Heritage Library', archetype: 'library_rotunda_hall', variant: 0, w: 38, d: 28, h: 16, wall: 'limestone', trim: 'bronze', glass: 'glass_warm', roof: 'copper_patina', bays: 7 },
  { sector: 'parklands', name: 'Municipal Letters & Archive Hall', archetype: 'library_rotunda_hall', variant: 1, w: 34, d: 24, h: 14, wall: 'brick_buff', trim: 'travertine', glass: 'glass_silver', roof: 'slate', bays: 6 },
  { sector: 'museum_gardens', name: 'Maritime Rare Manuscript Library', archetype: 'library_rotunda_hall', variant: 0, w: 30, d: 22, h: 13, wall: 'sandstone', trim: 'bronze', glass: 'glass_warm', roof: 'terracotta_red', bays: 5 },
  { sector: 'museum_gardens', name: 'Civic Academy of Sciences', archetype: 'observatory_science_hall', variant: 0, w: 38, d: 28, h: 16, wall: 'limestone', trim: 'titanium', glass: 'glass_blue', roof: 'titanium', bays: 5 },
  { sector: 'parklands', name: 'Great Lakes Twin Observatory', archetype: 'observatory_science_hall', variant: 1, w: 42, d: 30, h: 17, wall: 'travertine', trim: 'bronze', glass: 'glass_cerulean', roof: 'copper_patina', bays: 6 },
  { sector: 'museum_gardens', name: 'Riverfront Planetarium Sphere', archetype: 'observatory_science_hall', variant: 0, w: 32, d: 26, h: 14, wall: 'boardformed', trim: 'champagne_metal', glass: 'glass_obsidian', roof: 'copper_bright', bays: 4 },

  // ── 4. Botanical Glasshouses & Citrus Orangeries (6 buildings · 2 archetypes!) ──
  { sector: 'museum_gardens', name: 'Showcase Victorian Palm House', archetype: 'botanical_pavilion', variant: 0, w: 42, d: 30, h: 15, wall: 'travertine', trim: 'copper_patina', glass: 'glass_silver', roof: 'copper_patina', bays: 6 },
  { sector: 'museum_gardens', name: 'Orchid & Eden Geodesic Biomes', archetype: 'botanical_pavilion', variant: 1, w: 40, d: 28, h: 14, wall: 'limestone', trim: 'champagne_metal', glass: 'glass_emerald', roof: 'titanium', bays: 5 },
  { sector: 'parklands', name: 'Fern & Lotus Conservatory Domes', archetype: 'botanical_pavilion', variant: 1, w: 34, d: 26, h: 13, wall: 'marble', trim: 'bronze', glass: 'glass_cerulean', roof: 'copper_patina', bays: 4 },
  { sector: 'parklands', name: 'Mediterranean Citrus Orangery', archetype: 'citrus_orangery', variant: 0, w: 34, d: 18, h: 11, wall: 'sandstone', trim: 'travertine', glass: 'glass_warm', roof: 'terracotta_red', bays: 7 },
  { sector: 'museum_gardens', name: 'Alpine Flora Glass Orangery', archetype: 'citrus_orangery', variant: 1, w: 30, d: 16, h: 10, wall: 'limestone', trim: 'bronze', glass: 'glass_emerald', roof: 'slate', bays: 6 },
  { sector: 'parklands', name: 'Prairie Heritage Seed Conservatory', archetype: 'citrus_orangery', variant: 0, w: 28, d: 16, h: 9.5, wall: 'stucco', trim: 'timber_louver', glass: 'glass_silver', roof: 'terracotta_red', bays: 5 },

  // ── 5. Waterfront Piers, Yacht Clubs & Ferry Terminal (8 buildings · 3 archetypes!) ──
  { sector: 'opera_marina', name: 'Marina Boardwalk Timber Pavilion', archetype: 'waterfront_timber_pier', variant: 0, w: 28, d: 18, h: 11, wall: 'timber_louver', trim: 'bronze', glass: 'glass_warm', roof: 'timber_louver', bays: 5 },
  { sector: 'amphitheatre_beach', name: 'Beach Promenade Butterfly Deck', archetype: 'waterfront_timber_pier', variant: 1, w: 26, d: 16, h: 10, wall: 'timber_louver', trim: 'champagne_metal', glass: 'glass_cerulean', roof: 'timber_louver', bays: 4 },
  { sector: 'amphitheatre_beach', name: 'Twilight Jazz Boardwalk Lounge', archetype: 'waterfront_timber_pier', variant: 1, w: 30, d: 18, h: 11.5, wall: 'timber_louver', trim: 'metal_dark', glass: 'glass_warm', roof: 'copper_patina', bays: 5 },
  { sector: 'opera_marina', name: 'Ironport Yacht Club Boathouse', archetype: 'boathouse_marina_club', variant: 0, w: 30, d: 20, h: 12, wall: 'stucco', trim: 'timber_louver', glass: 'glass_blue', roof: 'slate', bays: 5 },
  { sector: 'opera_marina', name: 'East Quay Rowing & Sail Loft', archetype: 'boathouse_marina_club', variant: 1, w: 26, d: 18, h: 11, wall: 'brick_buff', trim: 'bronze', glass: 'glass_warm', roof: 'terracotta_red', bays: 4 },
  { sector: 'amphitheatre_beach', name: 'Harbor Point Lighthouse Club', archetype: 'boathouse_marina_club', variant: 0, w: 24, d: 16, h: 11.5, wall: 'limestone', trim: 'champagne_metal', glass: 'glass_cerulean', roof: 'copper_patina', bays: 4 },
  { sector: 'opera_marina', name: 'Riverwalk Sunset Ferry Terminal', archetype: 'ferry_terminal_arch', variant: 0, w: 36, d: 22, h: 14, wall: 'travertine', trim: 'bronze', glass: 'glass_cerulean', roof: 'titanium', bays: 6 },
  { sector: 'amphitheatre_beach', name: 'Oyster Pier Campanile Terminal', archetype: 'ferry_terminal_arch', variant: 1, w: 30, d: 18, h: 12.5, wall: 'sandstone', trim: 'copper_patina', glass: 'glass_silver', roof: 'copper_patina', bays: 5 },

  // ── 6. Cinemas, Jazz Rotundas & Amphitheater Bandshells (10 buildings · 3 archetypes!) ──
  { sector: 'amphitheatre_beach', name: 'Starlight Deco Film Palace', archetype: 'art_cinema_theater', variant: 0, w: 30, d: 22, h: 16, wall: 'travertine', trim: 'bronze', glass: 'glass_warm', roof: 'slate', bays: 6 },
  { sector: 'opera_marina', name: 'Grand Marquee Repertory House', archetype: 'art_cinema_theater', variant: 1, w: 28, d: 20, h: 15, wall: 'brick_red', trim: 'champagne_metal', glass: 'glass_warm', roof: 'copper_patina', bays: 5 },
  { sector: 'amphitheatre_beach', name: 'Boulevard Independent Cinema', archetype: 'art_cinema_theater', variant: 0, w: 24, d: 18, h: 13.5, wall: 'limestone', trim: 'metal_dark', glass: 'glass_silver', roof: 'slate', bays: 5 },
  { sector: 'opera_marina', name: 'Festival Media & Broadcast Hall', archetype: 'art_cinema_theater', variant: 1, w: 32, d: 22, h: 15.5, wall: 'precast', trim: 'bronze', glass: 'glass_blue', roof: 'titanium', bays: 6 },
  { sector: 'opera_marina', name: 'Canal Street Jazz Rotunda', archetype: 'jazz_cabaret_rotunda', variant: 0, w: 24, d: 24, h: 14, wall: 'brick_red', trim: 'bronze', glass: 'glass_warm', roof: 'copper_patina', bays: 6 },
  { sector: 'amphitheatre_beach', name: 'Lakeview Acoustic Cabaret Club', archetype: 'jazz_cabaret_rotunda', variant: 1, w: 22, d: 22, h: 13, wall: 'terracotta', trim: 'champagne_metal', glass: 'glass_warm', roof: 'copper_bright', bays: 5 },
  { sector: 'parklands', name: 'Velvet Brass Listening Room', archetype: 'jazz_cabaret_rotunda', variant: 0, w: 20, d: 20, h: 12, wall: 'brick_brown', trim: 'bronze', glass: 'glass_warm', roof: 'slate', bays: 5 },
  { sector: 'amphitheatre_beach', name: 'Civic Amphitheater Bandshell', archetype: 'amphitheater_shell_stage', variant: 0, w: 38, d: 26, h: 16, wall: 'limestone', trim: 'metal_dark', glass: 'glass_silver', roof: 'timber_louver', bays: 5 },
  { sector: 'parklands', name: 'Riverwalk Festival Shell Stage', archetype: 'amphitheater_shell_stage', variant: 1, w: 32, d: 22, h: 14, wall: 'travertine', trim: 'bronze', glass: 'glass_warm', roof: 'titanium', bays: 4 },
  { sector: 'amphitheatre_beach', name: 'Twilight Dance Acoustic Pavilion', archetype: 'amphitheater_shell_stage', variant: 0, w: 28, d: 20, h: 12.5, wall: 'stucco', trim: 'copper_patina', glass: 'glass_cerulean', roof: 'timber_louver', bays: 4 },

  // ── 7. Sculpture Garden Courts & Belvederes (8 buildings · 4 plaza layouts!) ──
  { sector: 'parklands', name: 'Marble Rotunda Sculpture Court', archetype: 'sculpture_garden_pergola', variant: 0, w: 22, d: 22, h: 9.5, wall: 'marble', trim: 'bronze', glass: 'glass_cerulean', roof: 'copper_patina', bays: 6 },
  { sector: 'museum_gardens', name: 'Bougainvillea Promenade Walk', archetype: 'sculpture_garden_pergola', variant: 1, w: 28, d: 16, h: 8.5, wall: 'travertine', trim: 'timber_louver', glass: 'glass_cerulean', roof: 'terracotta_red', bays: 6 },
  { sector: 'parklands', name: 'Reflection Pool Obelisk Terrace', archetype: 'sculpture_garden_pergola', variant: 2, w: 26, d: 20, h: 9.0, wall: 'limestone', trim: 'bronze', glass: 'glass_blue', roof: 'terracotta_red', bays: 5 },
  { sector: 'museum_gardens', name: 'Bronze Ribbon Fountain Court', archetype: 'sculpture_garden_pergola', variant: 0, w: 20, d: 20, h: 8.5, wall: 'travertine', trim: 'copper_patina', glass: 'glass_silver', roof: 'slate', bays: 5 },
  { sector: 'parklands', name: 'Cypress Garden Belvedere Plaza', archetype: 'sculpture_garden_pergola', variant: 1, w: 24, d: 15, h: 8.0, wall: 'sandstone', trim: 'timber_louver', glass: 'glass_cerulean', roof: 'terracotta_red', bays: 5 },
  { sector: 'museum_gardens', name: 'Rose Conservatory Pergola Court', archetype: 'sculpture_garden_pergola', variant: 2, w: 22, d: 18, h: 8.5, wall: 'stucco', trim: 'timber_louver', glass: 'glass_emerald', roof: 'copper_patina', bays: 4 },
  { sector: 'parklands', name: 'Civic Overlook Balustrade Dome', archetype: 'sculpture_garden_pergola', variant: 0, w: 18, d: 18, h: 9.0, wall: 'limestone', trim: 'champagne_metal', glass: 'glass_silver', roof: 'copper_patina', bays: 6 },
  { sector: 'museum_gardens', name: 'East Bank Botanical Pergola', archetype: 'sculpture_garden_pergola', variant: 1, w: 30, d: 16, h: 8.5, wall: 'travertine', trim: 'timber_louver', glass: 'glass_teal', roof: 'terracotta_red', bays: 7 },

  // ── 8. North-Light Artist Guilds, Ateliers & Kiln Studios (8 buildings!) ──
  { sector: 'opera_marina', name: 'Riverwalk Ceramic & Kiln Guild', archetype: 'atelier_gallery_courtyard', variant: 0, w: 26, d: 18, h: 12, wall: 'brick_red', trim: 'bronze', glass: 'glass_silver', roof: 'terracotta_red', bays: 5 },
  { sector: 'museum_gardens', name: 'Foundry Printmaking Atelier', archetype: 'atelier_gallery_courtyard', variant: 1, w: 30, d: 20, h: 13, wall: 'brick_brown', trim: 'metal_dark', glass: 'glass_blue', roof: 'slate', bays: 6 },
  { sector: 'parklands', name: 'Artisan Glassblowing Foundry', archetype: 'atelier_gallery_courtyard', variant: 0, w: 24, d: 18, h: 11.5, wall: 'terracotta', trim: 'aged_granite', glass: 'glass_warm', roof: 'copper_patina', bays: 4 },
  { sector: 'amphitheatre_beach', name: 'Textile & Tapestry Loft Guild', archetype: 'atelier_gallery_courtyard', variant: 1, w: 28, d: 18, h: 12.5, wall: 'brick_buff', trim: 'timber_louver', glass: 'glass_silver', roof: 'slate', bays: 5 },
  { sector: 'opera_marina', name: 'Ironport Violin & Luthier Works', archetype: 'atelier_gallery_courtyard', variant: 0, w: 22, d: 16, h: 11, wall: 'sandstone', trim: 'bronze', glass: 'glass_warm', roof: 'terracotta_red', bays: 4 },
  { sector: 'museum_gardens', name: 'Sculpture Foundry Casting Loft', archetype: 'atelier_gallery_courtyard', variant: 1, w: 32, d: 20, h: 13.5, wall: 'brick_red', trim: 'metal_dark', glass: 'glass_teal', roof: 'copper_patina', bays: 6 },
  { sector: 'parklands', name: 'North-Light Painting Studio Row', archetype: 'atelier_gallery_courtyard', variant: 0, w: 28, d: 16, h: 11, wall: 'limestone', trim: 'timber_louver', glass: 'glass_silver', roof: 'slate', bays: 5 },
  { sector: 'amphitheatre_beach', name: 'Lakeside Pottery & Glaze Studio', archetype: 'atelier_gallery_courtyard', variant: 1, w: 22, d: 16, h: 10.5, wall: 'terracotta', trim: 'travertine', glass: 'glass_warm', roof: 'terracotta_red', bays: 4 },

  // ── 9. 5-Variant Mediterranean Cultural Street-Grid Villas, Galleries & Bistros (14 buildings!) ──
  { sector: 'opera_marina', name: 'Villa Belvedere Art Gallery', archetype: 'mediterranean_terrace_villa', variant: 0, w: 22, d: 16, h: 15, wall: 'sandstone', trim: 'travertine', glass: 'glass_warm', roof: 'terracotta_red', bays: 5 },
  { sector: 'museum_gardens', name: 'Maison Lumiere Mansard Bistro', archetype: 'mediterranean_terrace_villa', variant: 1, w: 24, d: 16, h: 16.5, wall: 'limestone', trim: 'marble', glass: 'glass_silver', roof: 'slate', bays: 5 },
  { sector: 'amphitheatre_beach', name: 'Palazzo Riviera Terrace Studio', archetype: 'mediterranean_terrace_villa', variant: 2, w: 26, d: 18, h: 14, wall: 'stucco', trim: 'timber_louver', glass: 'glass_cerulean', roof: 'terracotta_red', bays: 6 },
  { sector: 'parklands', name: 'Promenade Courtyard Bookshop', archetype: 'mediterranean_terrace_villa', variant: 3, w: 24, d: 18, h: 13.5, wall: 'travertine', trim: 'bronze', glass: 'glass_warm', roof: 'terracotta_red', bays: 5 },
  { sector: 'opera_marina', name: 'Grand Boulevard Opera Hotel', archetype: 'mediterranean_terrace_villa', variant: 4, w: 30, d: 20, h: 19, wall: 'marble', trim: 'champagne_metal', glass: 'glass_blue', roof: 'copper_patina', bays: 7 },
  { sector: 'museum_gardens', name: 'Marina Watchtower Residences', archetype: 'mediterranean_terrace_villa', variant: 0, w: 20, d: 16, h: 16, wall: 'terracotta', trim: 'travertine', glass: 'glass_warm', roof: 'terracotta_red', bays: 4 },
  { sector: 'amphitheatre_beach', name: 'Cypress Court Writers Guild', archetype: 'mediterranean_terrace_villa', variant: 1, w: 22, d: 15, h: 14.5, wall: 'brick_buff', trim: 'limestone', glass: 'glass_warm', roof: 'slate', bays: 5 },
  { sector: 'parklands', name: 'Esplanade Pastry & Espresso', archetype: 'mediterranean_terrace_villa', variant: 2, w: 18, d: 14, h: 11.5, wall: 'stucco', trim: 'timber_louver', glass: 'glass_warm', roof: 'terracotta_red', bays: 4 },
  { sector: 'opera_marina', name: 'Villa Solare Architecture Firm', archetype: 'mediterranean_terrace_villa', variant: 3, w: 26, d: 18, h: 15, wall: 'limestone', trim: 'bronze', glass: 'glass_silver', roof: 'copper_patina', bays: 5 },
  { sector: 'museum_gardens', name: 'Lakeside Rare Books House', archetype: 'mediterranean_terrace_villa', variant: 4, w: 20, d: 14, h: 13.5, wall: 'brick_red', trim: 'travertine', glass: 'glass_warm', roof: 'slate', bays: 4 },
  { sector: 'amphitheatre_beach', name: 'Palm Terrace Boutique Suites', archetype: 'mediterranean_terrace_villa', variant: 0, w: 28, d: 18, h: 17, wall: 'sandstone', trim: 'champagne_metal', glass: 'glass_cerulean', roof: 'terracotta_red', bays: 6 },
  { sector: 'parklands', name: 'Riviera Film Production Office', archetype: 'mediterranean_terrace_villa', variant: 1, w: 24, d: 16, h: 15.5, wall: 'travertine', trim: 'bronze', glass: 'glass_blue', roof: 'slate', bays: 5 },
  { sector: 'opera_marina', name: 'Marble Arch Chamber Ensemble', archetype: 'mediterranean_terrace_villa', variant: 2, w: 22, d: 16, h: 13, wall: 'marble', trim: 'bronze', glass: 'glass_warm', roof: 'copper_patina', bays: 5 },
  { sector: 'museum_gardens', name: 'Waterside Culinary Arts House', archetype: 'mediterranean_terrace_villa', variant: 3, w: 24, d: 18, h: 12.5, wall: 'terracotta', trim: 'timber_louver', glass: 'glass_warm', roof: 'terracotta_red', bays: 5 },
];

let _cached80: PlajahCulturalSpec[] | null = null;

export function getCulturalCatalog80(): PlajahCulturalSpec[] {
  if (_cached80) return _cached80;
  _cached80 = ROWS_80.map((r, idx) => {
    const id = `CUL-${String(idx + 1).padStart(3, '0')}`;
    return {
      id,
      slug: slugify(`${id}-${r.name}`),
      sector: r.sector,
      name: r.name,
      archetype: r.archetype,
      w: +r.w.toFixed(1),
      d: +r.d.toFixed(1),
      h: +r.h.toFixed(1),
      recipe: {
        family: 'cultural',
        seed: hashSeed(`${id}:${r.name}:${r.archetype}:${r.variant}`),
        params: {
          archetype: r.archetype,
          variant: r.variant,
          wall: r.wall,
          trim: r.trim,
          glass: r.glass,
          roof: r.roof,
          w: r.w,
          d: r.d,
          h: r.h,
          bays: r.bays,
        },
      },
    };
  });
  return _cached80;
}
