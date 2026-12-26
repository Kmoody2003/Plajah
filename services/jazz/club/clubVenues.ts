// Channel 8.9 Blue Lantern: the four rooms of the night, as dressings of ONE Art Deco club.
//
// Why one room and not four: every stop venue in services/jazz/styles.ts shares the same
// vocabulary (stepped and fluted columns, a sunburst bandshell, brass on black lacquer, a mirrored
// bar, blue light), and the cast, lights and cameras all work from each chair's normalised
// stageX/stageDepth. So clubRoom.ts builds every room from a spec: the spec sets the size (taken
// from the acoustic venue, so the picture matches the reverb you hear), the bandstand, how the
// audience sits, and the dressing that makes each stop its own place. A room is built once per
// page and kept, so moving between stops is a swap, not a rebuild.
//
// Venue names are invented (the acoustic venues in services/opus/chamberAcoustics.ts).

import type { AcousticVenueId } from '../../opus/types';

export type ClubVenueId = 'blue-cellar' | 'crescent-dance-hall' | 'starlight-ballroom' | 'marquee-theatre';

export interface ClubVenueSpec {
  id: ClubVenueId;
  name: string;
  /** Where the room stands in Forth America (the Apex map): the district as the channel and the game both say it, where to look for its site (world metres),
   *  and the building's footprint (across the front, deep). One place, whoever draws it. */
  district: string;
  site: { at: [number, number]; w: number; d: number };
  /** Room size in metres (width across, length from the back of the bandstand to the back wall, height). */
  width: number;
  length: number;
  height: number;
  /** The bandstand: width, depth (front edge at z = 0, band toward -z), deck height. */
  bandW: number;
  bandD: number;
  deckH: number;
  /** Riser step height for the rows behind the front line. */
  riserH: number;
  /** How the room sits: cabaret tables, theatre rows, or tables around a dance floor. */
  seating: 'tables' | 'rows' | 'dance';
  /** Number of small round tables (tables / dance). */
  tables: number;
  /** Bandshell style: stepped deco arches, a theatre proscenium with curtain, or a tall ballroom shell. */
  shell: 'arches' | 'proscenium' | 'ballroom';
  /** Mirrored back bar along the left wall. */
  bar: boolean;
  /** Colours: lacquer (wainscot / trim), wall upper, ceiling, floor tint, metal (brass), shell plaster. */
  palette: { lacquer: number; wall: number; ceiling: number; floor: number; brass: number; shell: number; velvet: number };
  /** The blue of the room's key and rim (always blue: it's the Blue Lantern), and the cove neon. */
  blue: number;
  cove: number;
  /** House haze density (FogExp2). */
  haze: number;
  /** Ceiling fixtures: none, a mirror ball, or paddle fans. */
  ceilingPiece: 'none' | 'mirrorBall' | 'fans' | 'chandelier';
  /** Column count per side wall. */
  columns: number;
  /** Horseshoe booths, open towards the bandstand: centre, outer radius, the way each opens (radians: -PI/2 is straight at the band; 0 is +x) and, for a
   *  box hung on the side wall, the height of its floor. The first is the one the game seats you in from its menu. */
  booths: { x: number; z: number; r: number; face: number; up?: number }[];
  /** an open way through the wall behind the house, in place of the street doors (the lounge in front of the pool room) */
  archway?: { w: number; h: number };
}

export const CLUB_VENUES: Record<ClubVenueId, ClubVenueSpec> = {
  // KC, bebop, cool, after hours: a low basement room, tables right up to the stand.
  'blue-cellar': {
    id: 'blue-cellar', name: 'The Blue Cellar', district: 'Downtown Ironport', site: { at: [5750, 1500], w: 16, d: 24 },
    width: 7.0, length: 14.0, height: 3.2,
    bandW: 5.4, bandD: 3.4, deckH: 0.38, riserH: 0.16,
    seating: 'tables', tables: 9, shell: 'arches', bar: true,
    palette: { lacquer: 0x07070a, wall: 0x0d1630, ceiling: 0x05070d, floor: 0x3a2618, brass: 0xd9ad5a, shell: 0x1a2440, velvet: 0x14183a },
    blue: 0x2f5cff, cove: 0x3a7bff, haze: 0.05, ceilingPiece: 'none', columns: 3,
    booths: [{ x: 2.28, z: 6.42, r: 1.05, face: -1.87 }],
  },
  // New Orleans and the tent-show blues: a pine-floored dance hall on the river.
  'crescent-dance-hall': {
    id: 'crescent-dance-hall', name: 'Crescent Dance Hall', district: 'Cedar Creek', site: { at: [967, -4172], w: 20, d: 30 },
    width: 13.0, length: 22.0, height: 6.0,
    bandW: 8.0, bandD: 4.4, deckH: 0.62, riserH: 0.2,
    seating: 'dance', tables: 12, shell: 'arches', bar: true,
    palette: { lacquer: 0x0a0807, wall: 0x152038, ceiling: 0x0a0c14, floor: 0x7a5432, brass: 0xe0b462, shell: 0x2a2a3a, velvet: 0x3a1418 },
    blue: 0x3a64ff, cove: 0x4a86ff, haze: 0.036, ceilingPiece: 'fans', columns: 4,
    booths: [{ x: 1.75, z: 11.1, r: 1.25, face: -1.7 }, { x: -1.9, z: 12.3, r: 1.25, face: -1.44 }],
  },
  // The big band: a tall ballroom, the band on tiers, the floor full of dancers.
  'starlight-ballroom': {
    id: 'starlight-ballroom', name: 'The Starlight Ballroom', district: 'Lumina', site: { at: [-3700, 6850], w: 34, d: 50 },
    width: 24.0, length: 40.0, height: 11.0,
    bandW: 13.0, bandD: 6.8, deckH: 0.9, riserH: 0.3,
    seating: 'dance', tables: 18, shell: 'ballroom', bar: true,
    palette: { lacquer: 0x060609, wall: 0x101a36, ceiling: 0x070a16, floor: 0x5a3a22, brass: 0xe8c66a, shell: 0x1c2442, velvet: 0x161a44 },
    blue: 0x3360ff, cove: 0x4f8dff, haze: 0.022, ceilingPiece: 'mirrorBall', columns: 5,
    booths: [{ x: 0, z: 12.0, r: 1.3, face: -Math.PI / 2 }, { x: -3.5, z: 12.3, r: 1.3, face: -1.35 }, { x: 3.5, z: 12.3, r: 1.3, face: -1.79 }],
  },
  // Broadway: the show band on the stage of a theatre, proscenium and curtain behind them.
  'marquee-theatre': {
    id: 'marquee-theatre', name: 'The Marquee Theatre', district: 'Downtown Ironport', site: { at: [5504, 2805], w: 32, d: 40 },
    width: 26.0, length: 30.0, height: 14.0,
    bandW: 13.0, bandD: 6.4, deckH: 1.0, riserH: 0.26,
    seating: 'rows', tables: 0, shell: 'proscenium', bar: false,
    palette: { lacquer: 0x08060a, wall: 0x111a34, ceiling: 0x080a14, floor: 0x2a1a14, brass: 0xe6bf62, shell: 0x221a2a, velvet: 0x5a0f1e },
    blue: 0x3a62ff, cove: 0x4a80ff, haze: 0.02, ceilingPiece: 'chandelier', columns: 4,
    booths: [{ x: 11.45, z: 9.2, r: 1.2, face: -2.42, up: 2.9 }],
  },
};

export function clubVenueFor(venue: AcousticVenueId | string | undefined): ClubVenueSpec {
  return (venue && (CLUB_VENUES as Record<string, ClubVenueSpec>)[venue]) || CLUB_VENUES['blue-cellar'];
}

/** World position (metres) of a chair's normalised stage position on a venue's bandstand. */
export function stageToWorld(v: ClubVenueSpec, stageX: number, stageDepth: number): { x: number; y: number; z: number; tier: number } {
  const x = Math.max(-0.5, Math.min(0.5, stageX)) * v.bandW * 0.9;
  const z = -0.55 - Math.max(0, Math.min(1, stageDepth)) * (v.bandD - 1.2);
  const tier = riserTier(stageDepth);
  return { x, y: v.deckH + tier * v.riserH, z, tier };
}

/** Rows behind the front line stand on risers: front line on the deck, rhythm and sections up a step. */
export function riserTier(stageDepth: number): number {
  return stageDepth < 0.45 ? 0 : stageDepth < 0.6 ? 1 : stageDepth < 0.75 ? 2 : 3;
}

/** z of the front edge of each riser tier (tier 1..3), for building them. */
export function riserFrontZ(v: ClubVenueSpec, tier: number): number {
  const depthAt = tier === 1 ? 0.45 : tier === 2 ? 0.6 : 0.75;
  return -0.55 - depthAt * (v.bandD - 1.2) + 0.35;
}
