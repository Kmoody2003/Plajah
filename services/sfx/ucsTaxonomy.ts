/**
 * services/sfx/ucsTaxonomy.ts — Universal Category System (UCS) taxonomy for Plajah Sound Studio.
 *
 * Standardized 16-category Hollywood / UCS-compatible taxonomy so every procedural preset,
 * open-source recording, KERA clone, and user import lands in predictable buckets.
 */

import type { UcsCategoryId } from './types';

export interface UcsCategory {
  id: UcsCategoryId;
  name: string;
  shortName: string;
  accent: string;
  description: string;
  subcategories: string[];
  keywords: string[];
}

export const UCS_CATEGORIES: UcsCategory[] = [
  {
    id: 'AMB',
    name: 'Ambiences & Environments',
    shortName: 'Ambience',
    accent: '#06D6A0',
    description: 'Outdoor beds, forests, cities, coastlines, interiors, nightscapes, and sci-fi locales',
    subcategories: ['Forest', 'City', 'Night', 'Coastal', 'Mountain', 'Suburban', 'Industrial', 'Cavern', 'Sci-Fi Bed', 'Transport'],
    keywords: ['ambience', 'ambient', 'atmosphere', 'environment', 'forest', 'city', 'traffic', 'street', 'jungle', 'park', 'harbor', 'desert', 'meadow', 'night', 'urban', 'nature', 'soundscape'],
  },
  {
    id: 'ROOM',
    name: 'Room Tones & Interiors',
    shortName: 'Room Tone',
    accent: '#38BDF8',
    description: 'Seamless indoor acoustic floors, HVAC air, studio booths, halls, tunnels, and cabins',
    subcategories: ['Studio', 'Office HVAC', 'Hallway', 'Cathedral', 'Subway', 'Cabin', 'Basement', 'Theater', 'Aircraft', 'Industrial Room'],
    keywords: ['room tone', 'roomtone', 'hvac', 'air conditioning', 'vent', 'booth', 'interior', 'hallway', 'cathedral', 'tunnel', 'subway', 'cabin', 'fluorescent', 'hum', 'quiet room', 'silence'],
  },
  {
    id: 'CROWD',
    name: 'Crowds & Walla',
    shortName: 'Crowds',
    accent: '#F59E0B',
    description: 'Conversational walla, café murmurs, stadium roars, markets, applause, and chants',
    subcategories: ['Cafe', 'Stadium', 'Market', 'Theater', 'Club', 'Applause', 'Tavern', 'Terminal', 'Protest', 'Small Group'],
    keywords: ['crowd', 'walla', 'chatter', 'murmur', 'cafe', 'coffee shop', 'restaurant', 'stadium', 'cheer', 'applause', 'clapping', 'market', 'audience', 'party', 'tavern', 'people', 'voices'],
  },
  {
    id: 'FGHT',
    name: 'Fights, Punches & Hits',
    shortName: 'Punches & Hits',
    accent: '#EF4444',
    description: 'Punches, kicks, slaps, bone crunches, body slams, shield hits, and blunt impacts',
    subcategories: ['Punch', 'Body Blow', 'Kick', 'Slap', 'Bone Crunch', 'Blunt Hit', 'Body Fall', 'Armor Hit', 'Wrestling', 'Heavy Slam'],
    keywords: ['punch', 'hit', 'fight', 'combat', 'slap', 'kick', 'smack', 'thud', 'crunch', 'bone', 'flesh', 'body blow', 'knockout', 'impact', 'slam', 'bash', 'boxing', 'martial'],
  },
  {
    id: 'EXPL',
    name: 'Explosions & Debris',
    shortName: 'Explosions',
    accent: '#FF5722',
    description: 'Blasts, shockwaves, cannon shots, fireballs, collapsing rubble, and distant detonations',
    subcategories: ['Explosion', 'Shockwave', 'Cannon', 'Fireball', 'Debris', 'Demolition', 'Grenade', 'Distant Blast'],
    keywords: ['explosion', 'explode', 'blast', 'detonation', 'bomb', 'grenade', 'cannon', 'shockwave', 'debris', 'rubble', 'collapse', 'kaboom', 'fireball'],
  },
  {
    id: 'FOLEY',
    name: 'Foley, Footsteps & Cloth',
    shortName: 'Foley',
    accent: '#A78BFA',
    description: 'Surface-accurate footsteps, cloth rustles, leather creaks, paper, glass, and props',
    subcategories: ['Footsteps Gravel', 'Footsteps Wood', 'Footsteps Concrete', 'Footsteps Snow', 'Footsteps Water', 'Footsteps Metal', 'Cloth', 'Leather', 'Props', 'Glass'],
    keywords: ['footstep', 'footsteps', 'walk', 'run', 'step', 'gravel', 'snow', 'wood', 'puddle', 'cloth', 'fabric', 'rustle', 'leather', 'paper', 'page', 'foley', 'glass', 'shatter', 'keys', 'chair'],
  },
  {
    id: 'WSH',
    name: 'Whooshes & Pass-Bys',
    shortName: 'Whooshes',
    accent: '#00DAF3',
    description: 'Dynamic air sweeps, blade swings, vehicle Doppler fly-bys, and scene transitions',
    subcategories: ['Air Whoosh', 'Weapon Swing', 'Cinematic Transition', 'Vehicle Pass-By', 'Sci-Fi Sweep', 'Fire Whoosh'],
    keywords: ['whoosh', 'swoosh', 'swish', 'sweep', 'passby', 'pass-by', 'flyby', 'doppler', 'transition', 'whip', 'swing', 'air'],
  },
  {
    id: 'WEAP',
    name: 'Weapons & Combat Gear',
    shortName: 'Weapons',
    accent: '#FB7185',
    description: 'Swords, bows, gunshots, mechanical slides, shell casings, and heavy artillery',
    subcategories: ['Sword', 'Gunshot', 'Reload', 'Bow & Arrow', 'Laser Weapon', 'Artillery', 'Armor Clank'],
    keywords: ['sword', 'blade', 'knife', 'gun', 'gunshot', 'pistol', 'rifle', 'shotgun', 'reload', 'cock', 'shell', 'arrow', 'bow', 'weapon', 'spear', 'axe'],
  },
  {
    id: 'MECH',
    name: 'Mechanical & Doors',
    shortName: 'Mechanical',
    accent: '#94A3B8',
    description: 'Doors, latches, hydraulics, servos, gears, gates, switches, and heavy machinery',
    subcategories: ['Wood Door', 'Metal Door', 'Hydraulic', 'Servo', 'Clockwork', 'Engine', 'Gate', 'Switch'],
    keywords: ['door', 'slam', 'creak', 'latch', 'lock', 'hydraulic', 'pneumatic', 'bulkhead', 'airlock', 'servo', 'motor', 'gear', 'machine', 'mechanical', 'clock', 'engine', 'elevator', 'gate', 'metal'],
  },
  {
    id: 'WETH',
    name: 'Weather, Rain & Wind',
    shortName: 'Weather',
    accent: '#60A5FA',
    description: 'Rain on surfaces, thunderclaps, rolling storms, mountain gales, and whistling wind',
    subcategories: ['Light Rain', 'Heavy Rain', 'Rain Tin Roof', 'Rain Window', 'Thunder', 'Wind Howl', 'Blizzard', 'Hail'],
    keywords: ['rain', 'storm', 'thunder', 'lightning', 'wind', 'gale', 'breeze', 'blizzard', 'hail', 'weather', 'downpour', 'drizzle'],
  },
  {
    id: 'WATR',
    name: 'Water & Liquids',
    shortName: 'Water',
    accent: '#22D3EE',
    description: 'Ocean surf, rivers, splashes, bubbles, drips, pouring, and underwater beds',
    subcategories: ['Ocean Surf', 'Stream', 'Splash', 'Underwater', 'Bubbles', 'Drips', 'Pouring'],
    keywords: ['water', 'ocean', 'wave', 'surf', 'sea', 'river', 'stream', 'brook', 'splash', 'dive', 'bubble', 'drip', 'drop', 'pour', 'underwater', 'submerged'],
  },
  {
    id: 'FIRE',
    name: 'Fire, Crackles & Heat',
    shortName: 'Fire',
    accent: '#FB923C',
    description: 'Campfires, roaring hearths, torches, ember crackles, and sizzling sparks',
    subcategories: ['Campfire', 'Fireplace', 'Wildfire', 'Torch', 'Embers', 'Sizzle'],
    keywords: ['fire', 'flame', 'campfire', 'fireplace', 'hearth', 'crackle', 'ember', 'spark', 'torch', 'burn', 'inferno', 'sizzle'],
  },
  {
    id: 'CREA',
    name: 'Creatures, Animals & Nature',
    shortName: 'Creatures',
    accent: '#4ADE80',
    description: 'Birds, night insects, wolves, monster growls, wings, horses, and wildlife',
    subcategories: ['Birds', 'Insects', 'Monster Growl', 'Wings', 'Beast Roar', 'Aquatic', 'Wildlife'],
    keywords: ['bird', 'cricket', 'cicada', 'owl', 'wolf', 'dog', 'cat', 'monster', 'creature', 'growl', 'roar', 'dragon', 'wing', 'flutter', 'whale', 'frog', 'animal'],
  },
  {
    id: 'SCIFI',
    name: 'Sci-Fi, Cyber & Energy',
    shortName: 'Sci-Fi',
    accent: '#C084FC',
    description: 'Starship drones, plasma bolts, forcefields, portals, holograms, and cyber glitches',
    subcategories: ['Starship', 'Plasma', 'Forcefield', 'Portal', 'Telemetry', 'Glitch', 'Drone'],
    keywords: ['scifi', 'sci-fi', 'space', 'starship', 'laser', 'plasma', 'energy', 'portal', 'warp', 'forcefield', 'shield', 'cyber', 'glitch', 'robot', 'hologram', 'alien', 'telemetry'],
  },
  {
    id: 'UI',
    name: 'UI, Alerts & Telemetry',
    shortName: 'UI & Alerts',
    accent: '#F472B6',
    description: 'Tactile clicks, notifications, HUD confirmations, typewriters, timers, and chimes',
    subcategories: ['Click', 'Hover', 'Confirm', 'Error', 'Notification', 'Typewriter', 'HUD'],
    keywords: ['ui', 'click', 'tap', 'button', 'beep', 'boop', 'chime', 'ding', 'alert', 'notification', 'typewriter', 'tick', 'switch', 'hud', 'confirm', 'menu'],
  },
  {
    id: 'CINE',
    name: 'Cinematic Braams, Booms & Risers',
    shortName: 'Cinematic',
    accent: '#FF2E88',
    description: 'Trailer sub drops, brass braams, tension risers, horror stingers, and downers',
    subcategories: ['Sub Boom', 'Braam', 'Riser', 'Downer', 'Stinger', 'Drone'],
    keywords: ['cinematic', 'trailer', 'braam', 'boom', 'sub drop', 'riser', 'build', 'downer', 'stinger', 'horror', 'tension', 'dramatic', 'drone', 'impact drop'],
  },
];

const BY_ID = new Map<UcsCategoryId, UcsCategory>(UCS_CATEGORIES.map((c) => [c.id, c]));

export function getUcsCategory(id: UcsCategoryId): UcsCategory {
  return BY_ID.get(id) ?? UCS_CATEGORIES[0];
}

/** Infer the best UCS category from a filename, folder path, or free-text prompt. */
export function inferUcsCategory(text: string): { category: UcsCategoryId; subcategory: string } {
  const lower = text.toLowerCase();
  let best: UcsCategory = UCS_CATEGORIES[0];
  let bestScore = 0;

  for (const cat of UCS_CATEGORIES) {
    let score = 0;
    for (const kw of cat.keywords) {
      if (lower.includes(kw)) score += kw.includes(' ') ? 3 : 2;
    }
    for (const sub of cat.subcategories) {
      if (lower.includes(sub.toLowerCase())) score += 4;
    }
    if (score > bestScore) {
      bestScore = score;
      best = cat;
    }
  }

  const matchedSub =
    best.subcategories.find((s) => lower.includes(s.toLowerCase())) ?? best.subcategories[0];

  return { category: best.id, subcategory: matchedSub };
}
