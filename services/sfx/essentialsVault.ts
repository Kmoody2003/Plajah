/**
 * services/sfx/essentialsVault.ts — 260+ Instant-Playable Plajah Essentials SFX Presets.
 *
 * Every single asset is 100% Plajah-owned physical/procedural synthesis (`licenseType: 'owned'`,
 * passes `canEnterEssentials()`), renders deterministically to 48 kHz stereo 24-bit WAV in ms,
 * opens directly into the 4-layer performative XY pad, and compiles to multi-RR KERA kits.
 */

import { hashStringToSeed } from './dspCore';
import { compilePromptToSfxDesign } from './promptToSfx';
import { createPlajahOwnedRights } from './rights';
import type { SfxDesign, SfxLibraryAsset, UcsCategoryId } from './types';

interface EssentialSeed {
  cat: UcsCategoryId;
  sub: string;
  title: string;
  prompt: string;
  dur: number;
  loop?: boolean;
  tags: string[];
}

const SEEDS: EssentialSeed[] = [
  // ── AMB: NATURAL AMBIENCES & ENVIRONMENTS (24) ────────────────────────────
  { cat: 'AMB', sub: 'Forest', title: 'Dawn Temperate Forest', prompt: 'gentle dawn forest ambience with soft breeze and distant birds', dur: 8, loop: true, tags: ['forest', 'birds', 'morning', 'nature', 'outdoor'] },
  { cat: 'AMB', sub: 'Forest', title: 'Deep Pine Woods Wind', prompt: 'deep pine forest ambient breeze swaying canopy', dur: 8, loop: true, tags: ['pine', 'woods', 'wind', 'trees'] },
  { cat: 'AMB', sub: 'Forest', title: 'Tropical Rainforest Dusk', prompt: 'lush tropical rainforest night crickets birds humidity', dur: 8, loop: true, tags: ['rainforest', 'jungle', 'insects', 'tropical'] },
  { cat: 'AMB', sub: 'Night', title: 'Summer Meadow Crickets', prompt: 'warm summer night meadow cricket chorus soft air', dur: 8, loop: true, tags: ['night', 'crickets', 'summer', 'meadow'] },
  { cat: 'AMB', sub: 'Night', title: 'Quiet Rural Night Owl', prompt: 'still rural midnight ambience with distant owl hoots', dur: 8, loop: true, tags: ['owl', 'rural', 'midnight', 'quiet'] },
  { cat: 'AMB', sub: 'City', title: 'Midnight Downtown Traffic', prompt: 'distant city street traffic night urban air hum', dur: 8, loop: true, tags: ['city', 'urban', 'traffic', 'night'] },
  { cat: 'AMB', sub: 'City', title: 'Rainy Tokyo Alleyway', prompt: 'rainy midnight city street alley with soft crowd and distant traffic', dur: 8, loop: true, tags: ['tokyo', 'cyberpunk', 'rain', 'city', 'alley'] },
  { cat: 'AMB', sub: 'City', title: 'Busy Urban Intersection', prompt: 'busy city street ambience passing vehicles and crowd murmur', dur: 8, loop: true, tags: ['intersection', 'downtown', 'street'] },
  { cat: 'AMB', sub: 'City', title: 'Elevated Rooftop Wind & City', prompt: 'high rooftop city hum with steady wind breeze', dur: 8, loop: true, tags: ['rooftop', 'skyline', 'wind', 'city'] },
  { cat: 'AMB', sub: 'Coastal', title: 'Pacific Cliffside Ocean Surf', prompt: 'wide ocean surf waves rolling onto rocky coast wind', dur: 8, loop: true, tags: ['ocean', 'coast', 'waves', 'beach'] },
  { cat: 'AMB', sub: 'Coastal', title: 'Calm Harbor Fog Morning', prompt: 'calm coastal harbor water lapping soft breeze fog', dur: 8, loop: true, tags: ['harbor', 'dock', 'calm', 'sea'] },
  { cat: 'AMB', sub: 'Mountain', title: 'High Alpine Ridge Wind', prompt: 'cold high altitude mountain ridge howling wind air', dur: 8, loop: true, tags: ['mountain', 'alpine', 'cold', 'wind'] },
  { cat: 'AMB', sub: 'Mountain', title: 'Desert Canyon Dusk Draft', prompt: 'vast desert canyon warm dry wind ambient space', dur: 8, loop: true, tags: ['desert', 'canyon', 'dry', 'western'] },
  { cat: 'AMB', sub: 'Suburban', title: 'Suburban Afternoon Yard', prompt: 'calm suburban afternoon soft wind rustling leaves distant birds', dur: 8, loop: true, tags: ['suburb', 'yard', 'daytime', 'peaceful'] },
  { cat: 'AMB', sub: 'Suburban', title: 'Empty Park Twilight', prompt: 'quiet city park dusk light wind leaves', dur: 8, loop: true, tags: ['park', 'twilight', 'leaves'] },
  { cat: 'AMB', sub: 'Industrial', title: 'Heavy Factory Floor Drone', prompt: 'industrial warehouse heavy machinery ventilation low hum', dur: 8, loop: true, tags: ['factory', 'industrial', 'machinery', 'warehouse'] },
  { cat: 'AMB', sub: 'Industrial', title: 'Power Substation 60Hz Hum', prompt: 'electrical power substation transformer hum outdoor air', dur: 8, loop: true, tags: ['substation', 'electric', 'transformer', 'hum'] },
  { cat: 'AMB', sub: 'Cavern', title: 'Underground Limestone Cave', prompt: 'deep underground cavern hollow air rumble water drips', dur: 8, loop: true, tags: ['cave', 'cavern', 'underground', 'echo'] },
  { cat: 'AMB', sub: 'Cavern', title: 'Abandoned Mine Shaft Draft', prompt: 'hollow dark mine shaft distant whistling air draft', dur: 8, loop: true, tags: ['mine', 'shaft', 'horror', 'dark'] },
  { cat: 'AMB', sub: 'Transport', title: 'Commuter Train Interior Cruise', prompt: 'steady passenger train interior low cabin rumble air', dur: 8, loop: true, tags: ['train', 'transit', 'cabin', 'travel'] },
  { cat: 'AMB', sub: 'Transport', title: 'Highway Car Interior 65mph', prompt: 'sedan car interior highway road noise cabin tone', dur: 8, loop: true, tags: ['car', 'driving', 'highway', 'interior'] },
  { cat: 'AMB', sub: 'Sci-Fi Bed', title: 'Orbital Station Observation Deck', prompt: 'sci-fi space station quiet life support air drone', dur: 8, loop: true, tags: ['space', 'station', 'scifi', 'deck'] },
  { cat: 'AMB', sub: 'Sci-Fi Bed', title: 'Alien Wasteland Dust Wind', prompt: 'eerie alien planet low howling wind resonant canyon drone', dur: 8, loop: true, tags: ['alien', 'planet', 'wasteland', 'eerie'] },
  { cat: 'AMB', sub: 'Forest', title: 'Autumn Wind Through Dry Leaves', prompt: 'crisp autumn breeze rustling dry forest leaves', dur: 8, loop: true, tags: ['autumn', 'leaves', 'rustle', 'wind'] },

  // ── ROOM: ROOM TONES & INTERIORS (22) ─────────────────────────────────────
  { cat: 'ROOM', sub: 'Studio', title: 'Dead Vocal Booth Room Tone', prompt: 'quiet room tone dead vocal recording booth ultra subtle air', dur: 6, loop: true, tags: ['booth', 'studio', 'dialogue', 'clean'] },
  { cat: 'ROOM', sub: 'Studio', title: 'Warm Living Room Silence', prompt: 'warm residential living room tone quiet interior air', dur: 6, loop: true, tags: ['living room', 'home', 'dialogue', 'interior'] },
  { cat: 'ROOM', sub: 'Studio', title: 'Bedroom Night Quiet Floor', prompt: 'quiet bedroom night room tone subtle warm air', dur: 6, loop: true, tags: ['bedroom', 'night', 'quiet', 'film'] },
  { cat: 'ROOM', sub: 'Office HVAC', title: 'Modern Office Central HVAC', prompt: 'modern office room tone gentle central air conditioning vent', dur: 6, loop: true, tags: ['office', 'hvac', 'ac', 'corporate'] },
  { cat: 'ROOM', sub: 'Office HVAC', title: 'Fluorescent Hallway Buzz', prompt: 'fluorescent office hallway room tone subtle 60hz light hum', dur: 6, loop: true, tags: ['fluorescent', 'hallway', 'hum', 'buzz'] },
  { cat: 'ROOM', sub: 'Office HVAC', title: 'Server Rack Data Center', prompt: 'server room data center cooling fans steady airflow hum', dur: 6, loop: true, tags: ['server', 'datacenter', 'fans', 'tech'] },
  { cat: 'ROOM', sub: 'Office HVAC', title: 'Hospital Corridor Night', prompt: 'quiet hospital hallway fluorescent ventilation room tone', dur: 6, loop: true, tags: ['hospital', 'corridor', 'medical', 'sterile'] },
  { cat: 'ROOM', sub: 'Subway', title: 'Tiled Subway Platform Empty', prompt: 'empty tiled subway tunnel station hollow echo room tone', dur: 6, loop: true, tags: ['subway', 'metro', 'tunnel', 'tiles'] },
  { cat: 'ROOM', sub: 'Subway', title: 'Concrete Parking Garage', prompt: 'underground concrete parking garage hollow ventilation tone', dur: 6, loop: true, tags: ['garage', 'concrete', 'underground'] },
  { cat: 'ROOM', sub: 'Cathedral', title: 'Stone Cathedral Nave Air', prompt: 'massive stone cathedral reverberant hall quiet room tone', dur: 6, loop: true, tags: ['cathedral', 'church', 'stone', 'reverb'] },
  { cat: 'ROOM', sub: 'Cathedral', title: 'Empty Concert Hall Stage', prompt: 'large empty concert hall acoustic room tone warmth', dur: 6, loop: true, tags: ['concert hall', 'stage', 'orchestra'] },
  { cat: 'ROOM', sub: 'Cathedral', title: 'Museum Marble Gallery', prompt: 'quiet marble museum gallery high ceiling room tone', dur: 6, loop: true, tags: ['museum', 'marble', 'gallery'] },
  { cat: 'ROOM', sub: 'Cabin', title: 'Wooden Mountain Cabin Tone', prompt: 'cozy wooden cabin interior quiet warm room tone', dur: 6, loop: true, tags: ['cabin', 'wood', 'cozy'] },
  { cat: 'ROOM', sub: 'Cabin', title: 'Old Attic Creaky Draft', prompt: 'dusty old wooden attic subtle air draft room tone', dur: 6, loop: true, tags: ['attic', 'old house', 'draft'] },
  { cat: 'ROOM', sub: 'Basement', title: 'Boiler Room Furnace Rumble', prompt: 'basement boiler room low furnace rumble pipe air', dur: 6, loop: true, tags: ['basement', 'boiler', 'furnace', 'rumble'] },
  { cat: 'ROOM', sub: 'Basement', title: 'Concrete Bunker Ventilation', prompt: 'sealed concrete bunker deep ventilation shaft air tone', dur: 6, loop: true, tags: ['bunker', 'vault', 'scifi', 'thriller'] },
  { cat: 'ROOM', sub: 'Theater', title: 'Empty Cinema Auditorium', prompt: 'dark empty movie theater projector room tone soft hvac', dur: 6, loop: true, tags: ['cinema', 'theater', 'auditorium'] },
  { cat: 'ROOM', sub: 'Theater', title: 'Quiet Library Reading Room', prompt: 'large wood library quiet room tone warm acoustics', dur: 6, loop: true, tags: ['library', 'study', 'quiet'] },
  { cat: 'ROOM', sub: 'Aircraft', title: 'Commercial Jet Cabin Cruise', prompt: 'commercial airplane aircraft cabin cruise air conditioning rumble', dur: 6, loop: true, tags: ['airplane', 'jet', 'cabin', 'flight'] },
  { cat: 'ROOM', sub: 'Aircraft', title: 'Submarine Control Room Tone', prompt: 'deep submarine steel hull control room quiet sonar air hum', dur: 6, loop: true, tags: ['submarine', 'naval', 'steel'] },
  { cat: 'ROOM', sub: 'Industrial Room', title: 'Empty Steel Warehouse', prompt: 'huge empty steel warehouse reverberant interior room tone', dur: 6, loop: true, tags: ['warehouse', 'steel', 'industrial'] },
  { cat: 'ROOM', sub: 'Hallway', title: 'Hotel Corridor HVAC', prompt: 'carpeted hotel hallway quiet air return room tone', dur: 6, loop: true, tags: ['hotel', 'corridor', 'interior'] },

  // ── CROWD: CROWDS & WALLA (20) ────────────────────────────────────────────
  { cat: 'CROWD', sub: 'Cafe', title: 'Cozy Coffee Shop Walla', prompt: 'cozy cafe coffee shop conversational crowd murmur with light cup clinks', dur: 8, loop: true, tags: ['cafe', 'coffee', 'walla', 'chatter'] },
  { cat: 'CROWD', sub: 'Cafe', title: 'Busy Bistro Dinner Crowd', prompt: 'lively restaurant dinner crowd chatter ceramic clinks warm room', dur: 8, loop: true, tags: ['restaurant', 'dinner', 'bistro', 'walla'] },
  { cat: 'CROWD', sub: 'Cafe', title: 'Late Night Jazz Bar Murmur', prompt: 'intimate dim bar crowd low murmur quiet conversation', dur: 8, loop: true, tags: ['bar', 'lounge', 'jazz', 'intimate'] },
  { cat: 'CROWD', sub: 'Stadium', title: 'Packed Stadium Goal Roar', prompt: 'massive packed stadium crowd roaring cheering excitement', dur: 8, loop: true, tags: ['stadium', 'sports', 'roar', 'cheer', 'arena'] },
  { cat: 'CROWD', sub: 'Stadium', title: 'Arena Pre-Game Buzz', prompt: 'large indoor sports arena crowd murmur anticipation', dur: 8, loop: true, tags: ['arena', 'pregame', 'sports'] },
  { cat: 'CROWD', sub: 'Stadium', title: 'Concert Encore Cheers', prompt: 'live concert hall crowd cheering whistling clapping excitement', dur: 8, loop: true, tags: ['concert', 'fans', 'encore', 'cheer'] },
  { cat: 'CROWD', sub: 'Market', title: 'Outdoor Street Market Bustle', prompt: 'busy outdoor street market bazaar crowd chatter voices', dur: 8, loop: true, tags: ['market', 'bazaar', 'outdoor', 'street'] },
  { cat: 'CROWD', sub: 'Market', title: 'Shopping Mall Concourse', prompt: 'wide indoor shopping mall reverberant crowd murmur footsteps', dur: 8, loop: true, tags: ['mall', 'concourse', 'echo'] },
  { cat: 'CROWD', sub: 'Theater', title: 'Theater Audience Pre-Show', prompt: 'seated theater audience quiet polite pre-show murmur', dur: 8, loop: true, tags: ['theater', 'audience', 'opera'] },
  { cat: 'CROWD', sub: 'Theater', title: 'Lecture Hall Students Settling', prompt: 'university lecture hall student chatter murmur room tone', dur: 8, loop: true, tags: ['classroom', 'college', 'students'] },
  { cat: 'CROWD', sub: 'Applause', title: 'Warm Theater Applause', prompt: 'medium theater audience warm clapping applause ovation', dur: 6, loop: true, tags: ['applause', 'clapping', 'theater'] },
  { cat: 'CROWD', sub: 'Applause', title: 'Small Room Polite Clapping', prompt: 'small conference room polite clapping applause', dur: 5, loop: false, tags: ['clapping', 'small', 'polite'] },
  { cat: 'CROWD', sub: 'Applause', title: 'Standing Ovation Cheers & Claps', prompt: 'huge hall standing ovation loud applause and stadium cheers', dur: 7, loop: true, tags: ['ovation', 'cheers', 'applause'] },
  { cat: 'CROWD', sub: 'Club', title: 'Underground Club Crowd Chatter', prompt: 'packed nightclub crowd energetic voices muffled room', dur: 8, loop: true, tags: ['club', 'party', 'nightlife'] },
  { cat: 'CROWD', sub: 'Club', title: 'House Party Living Room Walla', prompt: 'lively house party small room overlapping conversation crowd', dur: 8, loop: true, tags: ['party', 'friends', 'indoor'] },
  { cat: 'CROWD', sub: 'Tavern', title: 'Medieval Stone Tavern Crowd', prompt: 'boisterous medieval stone hall tavern crowd murmur', dur: 8, loop: true, tags: ['tavern', 'medieval', 'fantasy', 'inn'] },
  { cat: 'CROWD', sub: 'Terminal', title: 'International Airport Terminal', prompt: 'vast airport terminal hall distant crowd walla footsteps', dur: 8, loop: true, tags: ['airport', 'terminal', 'travel'] },
  { cat: 'CROWD', sub: 'Terminal', title: 'Grand Train Station Concourse', prompt: 'grand cathedral train station reverberant commuter crowd', dur: 8, loop: true, tags: ['station', 'commuters', 'reverb'] },
  { cat: 'CROWD', sub: 'Protest', title: 'Distant Street Rally Crowd', prompt: 'large outdoor street rally crowd shouting distant murmur', dur: 8, loop: true, tags: ['rally', 'protest', 'outdoor'] },
  { cat: 'CROWD', sub: 'Small Group', title: 'Office Meeting Room Murmur', prompt: 'small group 6 people quiet office discussion walla', dur: 6, loop: true, tags: ['meeting', 'small group', 'office'] },

  // ── FGHT: FIGHTS, PUNCHES & HITS (24) ─────────────────────────────────────
  { cat: 'FGHT', sub: 'Punch', title: 'Heavy Jaw Hook Punch', prompt: 'heavy cinematic boxing jaw punch leather snap deep sub impact', dur: 0.75, tags: ['punch', 'jaw', 'boxing', 'fight', 'heavy'] },
  { cat: 'FGHT', sub: 'Punch', title: 'Wet Bone-Crunch Knockout', prompt: 'brutal heavy wet bone crunch punch impact knockout', dur: 0.85, tags: ['bone', 'crunch', 'wet', 'brutal', 'punch'] },
  { cat: 'FGHT', sub: 'Punch', title: 'Fast Martial Arts Jab', prompt: 'crisp fast light jab punch snap whoosh', dur: 0.45, tags: ['jab', 'fast', 'martial arts', 'punch'] },
  { cat: 'FGHT', sub: 'Punch', title: 'Leather Boxing Glove Thump', prompt: 'heavy leather boxing glove thud padded punch impact', dur: 0.65, tags: ['glove', 'boxing', 'thump'] },
  { cat: 'FGHT', sub: 'Punch', title: 'Bare-Knuckle Face Smack', prompt: 'sharp bare knuckle face punch skin slap impact', dur: 0.55, tags: ['bare knuckle', 'smack', 'street fight'] },
  { cat: 'FGHT', sub: 'Punch', title: 'Subway Tunnel Echo Punch', prompt: 'heavy wet punch in a tiled subway tunnel echo', dur: 1.25, tags: ['tunnel', 'echo', 'punch', 'cinematic'] },
  { cat: 'FGHT', sub: 'Body Blow', title: 'Deep Gut Body Blow', prompt: 'massive deep chest gut body blow thud sub weight', dur: 0.85, tags: ['body blow', 'gut', 'chest', 'thud'] },
  { cat: 'FGHT', sub: 'Body Blow', title: 'Ribcage Knee Strike', prompt: 'hard knee strike body hit deep thud wet crunch', dur: 0.75, tags: ['knee', 'ribs', 'mma', 'strike'] },
  { cat: 'FGHT', sub: 'Body Blow', title: 'Shoulder Tackle Slam', prompt: 'heavy shoulder tackle body slam thud impact', dur: 0.9, tags: ['tackle', 'slam', 'body'] },
  { cat: 'FGHT', sub: 'Kick', title: 'Whip Roundhouse Kick', prompt: 'fast whip air whoosh heavy roundhouse kick impact', dur: 0.75, tags: ['kick', 'roundhouse', 'martial arts'] },
  { cat: 'FGHT', sub: 'Kick', title: 'Boot Chest Front Kick', prompt: 'heavy boot kick chest thump slam impact', dur: 0.8, tags: ['boot', 'kick', 'heavy'] },
  { cat: 'FGHT', sub: 'Slap', title: 'Sharp Open-Hand Face Slap', prompt: 'crisp stinging sharp open hand face slap smack', dur: 0.45, tags: ['slap', 'smack', 'hand'] },
  { cat: 'FGHT', sub: 'Slap', title: 'Comedy Whip Slap', prompt: 'bright whip crack slap impact', dur: 0.4, tags: ['whip', 'slap', 'sharp'] },
  { cat: 'FGHT', sub: 'Bone Crunch', title: 'Heavy Jaw Break Crunch', prompt: 'wet bone crack crunch heavy blunt impact', dur: 0.75, tags: ['crack', 'bone', 'gore', 'action'] },
  { cat: 'FGHT', sub: 'Bone Crunch', title: 'Joint Twist Snap', prompt: 'short sharp dry bone snap crunch foley', dur: 0.4, tags: ['snap', 'joint', 'crack'] },
  { cat: 'FGHT', sub: 'Blunt Hit', title: 'Wooden Baseball Bat Crack', prompt: 'hard wooden baseball bat hit crack impact', dur: 0.75, tags: ['wood', 'bat', 'crack', 'blunt'] },
  { cat: 'FGHT', sub: 'Blunt Hit', title: 'Steel Pipe Clang Hit', prompt: 'heavy metal steel pipe hit clang resonant impact', dur: 0.95, tags: ['metal', 'pipe', 'clang', 'blunt'] },
  { cat: 'FGHT', sub: 'Blunt Hit', title: 'Brick Concrete Smash', prompt: 'heavy stone concrete blunt smash debris impact', dur: 0.9, tags: ['stone', 'concrete', 'smash'] },
  { cat: 'FGHT', sub: 'Body Fall', title: 'Heavy Body Fall on Wood', prompt: 'heavy human body fall onto wooden floor thud', dur: 0.95, tags: ['body fall', 'wood', 'floor'] },
  { cat: 'FGHT', sub: 'Body Fall', title: 'Body Drop on Concrete', prompt: 'heavy body drop slam on concrete thud', dur: 0.85, tags: ['body fall', 'concrete', 'knockout'] },
  { cat: 'FGHT', sub: 'Armor Hit', title: 'Heavy Steel Shield Bash', prompt: 'massive metal steel shield bash clang deep thud', dur: 1.0, tags: ['shield', 'armor', 'medieval', 'metal'] },
  { cat: 'FGHT', sub: 'Armor Hit', title: 'Knight Helmet Impact', prompt: 'hard metal helmet dent ring blunt impact', dur: 0.85, tags: ['helmet', 'knight', 'metal'] },
  { cat: 'FGHT', sub: 'Wrestling', title: 'Wrestling Ring Mat Slam', prompt: 'massive wrestling canvas mat body slam boom', dur: 1.1, tags: ['wrestling', 'mat', 'slam', 'boom'] },
  { cat: 'FGHT', sub: 'Heavy Slam', title: 'Superhero Ground Pound', prompt: 'colossal superhero ground slam shockwave sub boom debris', dur: 1.6, tags: ['superhero', 'ground pound', 'shockwave', 'epic'] },

  // ── EXPL: EXPLOSIONS & DEBRIS (14) ────────────────────────────────────────
  { cat: 'EXPL', sub: 'Explosion', title: 'Close C4 Concussion Blast', prompt: 'massive close c4 concussion explosion shockwave debris', dur: 2.6, tags: ['c4', 'blast', 'explosion', 'concussion'] },
  { cat: 'EXPL', sub: 'Explosion', title: 'Fuel Tank Fireball Blast', prompt: 'deep roaring fuel fireball explosion sub boom', dur: 3.2, tags: ['fireball', 'fuel', 'explosion'] },
  { cat: 'EXPL', sub: 'Grenade', title: 'Frag Grenade Crisp Pop & Debris', prompt: 'sharp frag grenade blast crack flying shrapnel debris', dur: 2.1, tags: ['grenade', 'frag', 'shrapnel'] },
  { cat: 'EXPL', sub: 'Cannon', title: 'Naval Black-Powder Cannon', prompt: 'heavy black powder cannon blast shockwave echo', dur: 2.4, tags: ['cannon', 'naval', 'artillery'] },
  { cat: 'EXPL', sub: 'Shockwave', title: 'Deep Subsonic Shockwave', prompt: 'huge deep subsonic shockwave pressure blast canyon', dur: 3.0, tags: ['shockwave', 'sub', 'pressure'] },
  { cat: 'EXPL', sub: 'Distant Blast', title: 'Distant Artillery Rumbling', prompt: 'distant horizon explosion muffled low thunder rumble', dur: 3.0, tags: ['distant', 'war', 'artillery'] },
  { cat: 'EXPL', sub: 'Demolition', title: 'Building Concrete Collapse', prompt: 'massive building demolition rumble falling concrete debris', dur: 3.4, tags: ['demolition', 'collapse', 'rubble'] },
  { cat: 'EXPL', sub: 'Debris', title: 'Falling Gravel & Stone Cascade', prompt: 'scattered falling stones gravel rubble cascade debris', dur: 1.8, tags: ['rocks', 'stones', 'landslide'] },
  { cat: 'EXPL', sub: 'Explosion', title: 'Underwater Depth Charge', prompt: 'muffled underwater depth charge sub explosion bubbles', dur: 2.8, tags: ['underwater', 'depth charge', 'naval'] },
  { cat: 'EXPL', sub: 'Explosion', title: 'Sci-Fi Plasma Core Meltdown', prompt: 'massive sci-fi energy plasma explosion shockwave', dur: 2.8, tags: ['plasma', 'scifi', 'core'] },
  { cat: 'EXPL', sub: 'Fireball', title: 'Gas Ignition Whoosh Boom', prompt: 'sudden gas stove fireball whoosh ignition boom', dur: 1.7, tags: ['gas', 'ignition', 'fireball'] },
  { cat: 'EXPL', sub: 'Grenade', title: 'Flashbang Stun Blast', prompt: 'sharp bright flashbang stun grenade crack high ring', dur: 1.6, tags: ['flashbang', 'stun', 'tactical'] },
  { cat: 'EXPL', sub: 'Debris', title: 'Wood Structure Splinter Crash', prompt: 'wooden wall crash splintering debris explosion', dur: 1.9, tags: ['wood', 'crash', 'splinter'] },
  { cat: 'EXPL', sub: 'Distant Blast', title: 'Volcanic Eruption Rumble', prompt: 'colossal distant volcano rumble deep sub explosion', dur: 4.0, tags: ['volcano', 'earthquake', 'rumble'] },

  // ── FOLEY: FOOTSTEPS, CLOTH, GLASS & PROPS (18) ───────────────────────────
  { cat: 'FOLEY', sub: 'Footsteps Gravel', title: 'Gravel Path Boot Step', prompt: 'single crisp boot footstep crunch on dry gravel', dur: 0.45, tags: ['footstep', 'gravel', 'boot', 'crunch'] },
  { cat: 'FOLEY', sub: 'Footsteps Gravel', title: 'Gravel Walk Sequence', prompt: 'walking footsteps cadence on crunchy gravel path', dur: 3.2, tags: ['walk', 'gravel', 'footsteps'] },
  { cat: 'FOLEY', sub: 'Footsteps Wood', title: 'Hollow Hardwood Floor Step', prompt: 'heel toe footstep on resonant hollow wooden floor', dur: 0.45, tags: ['footstep', 'wood', 'hardwood', 'indoor'] },
  { cat: 'FOLEY', sub: 'Footsteps Wood', title: 'Wooden Floor Walk Sequence', prompt: 'steady walking footsteps on wooden floorboard', dur: 3.2, tags: ['walk', 'wood', 'footsteps'] },
  { cat: 'FOLEY', sub: 'Footsteps Concrete', title: 'Concrete Sidewalk Dress Shoe', prompt: 'crisp hard heel footstep on concrete pavement', dur: 0.42, tags: ['concrete', 'pavement', 'shoe'] },
  { cat: 'FOLEY', sub: 'Footsteps Concrete', title: 'Concrete Corridor Run', prompt: 'fast running footsteps on echoing concrete hallway', dur: 2.8, tags: ['run', 'chase', 'concrete', 'hallway'] },
  { cat: 'FOLEY', sub: 'Footsteps Snow', title: 'Fresh Deep Snow Crunch', prompt: 'soft muffled crunchy footstep in deep winter snow', dur: 0.5, tags: ['snow', 'winter', 'crunch'] },
  { cat: 'FOLEY', sub: 'Footsteps Metal', title: 'Industrial Metal Grate Step', prompt: 'heavy boot footstep on ringing metal catwalk grate', dur: 0.5, tags: ['metal', 'catwalk', 'industrial'] },
  { cat: 'FOLEY', sub: 'Footsteps Water', title: 'Wet Puddle Boot Splash', prompt: 'boot footstep splashing in shallow wet puddle', dur: 0.6, tags: ['puddle', 'wet', 'rain', 'splash'] },
  { cat: 'FOLEY', sub: 'Cloth', title: 'Heavy Jacket Cloth Rustle', prompt: 'tactile denim jacket cloth fabric movement rustle', dur: 0.85, tags: ['cloth', 'jacket', 'fabric', 'rustle'] },
  { cat: 'FOLEY', sub: 'Cloth', title: 'Silk Cape Fast Flutter', prompt: 'light silk cape fabric fast swish rustle', dur: 0.75, tags: ['cape', 'silk', 'hero'] },
  { cat: 'FOLEY', sub: 'Leather', title: 'Leather Saddle / Armor Creak', prompt: 'tight leather strap armor creak bend foley', dur: 0.9, tags: ['leather', 'creak', 'armor'] },
  { cat: 'FOLEY', sub: 'Props', title: 'Book Page Turn Crisp', prompt: 'crisp paper book page flip rustle foley', dur: 0.55, tags: ['paper', 'page', 'book'] },
  { cat: 'FOLEY', sub: 'Glass', title: 'Window Pane Glass Shatter', prompt: 'sharp bright window glass shatter cascading crystal shards', dur: 1.2, tags: ['glass', 'shatter', 'window', 'crash'] },
  { cat: 'FOLEY', sub: 'Glass', title: 'Bottle Smash Impact', prompt: 'heavy glass bottle smash burst crystal shards', dur: 0.95, tags: ['bottle', 'glass', 'bar fight'] },
  { cat: 'FOLEY', sub: 'Props', title: 'Dry Twig Snap Underfoot', prompt: 'sharp dry wooden twig snap crunch forest foley', dur: 0.4, tags: ['twig', 'branch', 'forest', 'stealth'] },
  { cat: 'FOLEY', sub: 'Props', title: 'Heavy Wood Table Knock', prompt: 'double knuckle knock on solid wooden door table', dur: 0.65, tags: ['knock', 'wood', 'door'] },
  { cat: 'FOLEY', sub: 'Cloth', title: 'Backpack Zipper Pull', prompt: 'fast metallic zipper pull cloth rustle', dur: 0.6, tags: ['zipper', 'bag', 'gear'] },

  // ── WSH: WHOOSHES & PASS-BYS (14) ─────────────────────────────────────────
  { cat: 'WSH', sub: 'Air Whoosh', title: 'Fast Cinematic Air Whoosh', prompt: 'fast dynamic stereo air whoosh sweep transition', dur: 0.85, tags: ['whoosh', 'air', 'transition', 'fast'] },
  { cat: 'WSH', sub: 'Air Whoosh', title: 'Deep Slow Titan Whoosh', prompt: 'massive slow deep low end air displacement whoosh', dur: 1.8, tags: ['deep', 'slow', 'giant', 'whoosh'] },
  { cat: 'WSH', sub: 'Weapon Swing', title: 'Katana Blade Air Slice', prompt: 'razor sharp fast katana sword blade air whoosh slice', dur: 0.55, tags: ['katana', 'sword', 'slice', 'blade'] },
  { cat: 'WSH', sub: 'Weapon Swing', title: 'Heavy Greatsword Swing', prompt: 'heavy broadsword metallic low air swing whoosh', dur: 0.95, tags: ['greatsword', 'axe', 'heavy swing'] },
  { cat: 'WSH', sub: 'Weapon Swing', title: 'Staff Whip Spin', prompt: 'fast wooden bo staff whip spin whoosh', dur: 0.6, tags: ['staff', 'whip', 'martial arts'] },
  { cat: 'WSH', sub: 'Cinematic Transition', title: 'Trailer Whip-Pan Cut', prompt: 'punchy short whip pan transition whoosh sub', dur: 0.65, tags: ['whip pan', 'edit', 'cut', 'trailer'] },
  { cat: 'WSH', sub: 'Cinematic Transition', title: 'Reverse Suck-In Transition', prompt: 'rising tension air swell whoosh transition', dur: 1.4, tags: ['swell', 'transition', 'riser'] },
  { cat: 'WSH', sub: 'Vehicle Pass-By', title: 'Sports Car Highway Pass-By', prompt: 'fast sports car doppler vehicle pass-by stereo', dur: 1.9, tags: ['car', 'doppler', 'racing', 'passby'] },
  { cat: 'WSH', sub: 'Vehicle Pass-By', title: 'Fighter Jet Low Flyover', prompt: 'roaring supersonic fighter jet flyby doppler air', dur: 2.6, tags: ['jet', 'aircraft', 'flyby', 'roar'] },
  { cat: 'WSH', sub: 'Vehicle Pass-By', title: 'Subway Train Rush-By', prompt: 'heavy subway train tunnel rushing pass-by wind', dur: 2.4, tags: ['train', 'subway', 'passby'] },
  { cat: 'WSH', sub: 'Sci-Fi Sweep', title: 'Starship Warp Fly-By', prompt: 'futuristic sci-fi starship doppler energy flyby whoosh', dur: 2.0, tags: ['starship', 'warp', 'scifi'] },
  { cat: 'WSH', sub: 'Fire Whoosh', title: 'Flamethrower Torch Sweep', prompt: 'roaring fire torch flame air whoosh pass', dur: 1.2, tags: ['fire', 'torch', 'dragon', 'whoosh'] },
  { cat: 'WSH', sub: 'Air Whoosh', title: 'Arrow Fly-By Whistle', prompt: 'high speed arrow whistling air pass-by', dur: 0.45, tags: ['arrow', 'archery', 'whistle'] },
  { cat: 'WSH', sub: 'Air Whoosh', title: 'Micro UI Swipe Whoosh', prompt: 'subtle soft light air swipe whoosh', dur: 0.35, tags: ['swipe', 'ui', 'light'] },

  // ── WEAP: WEAPONS & COMBAT GEAR (12) ──────────────────────────────────────
  { cat: 'WEAP', sub: 'Sword', title: 'Steel Sword Draw From Scabbard', prompt: 'bright ringing steel sword metallic draw scrape', dur: 0.9, tags: ['sword', 'draw', 'steel', 'ring'] },
  { cat: 'WEAP', sub: 'Sword', title: 'Heavy Blade Parry Clang', prompt: 'hard sharp metal steel sword clash parry clang', dur: 1.0, tags: ['clash', 'parry', 'sword', 'metal'] },
  { cat: 'WEAP', sub: 'Gunshot', title: '9mm Pistol Crack Shot', prompt: 'sharp punchy 9mm pistol gunshot crack metallic tail', dur: 1.1, tags: ['pistol', 'gunshot', '9mm', 'action'] },
  { cat: 'WEAP', sub: 'Gunshot', title: 'Heavy 12-Gauge Shotgun Blast', prompt: 'massive heavy shotgun blast deep boom mechanical crack', dur: 1.5, tags: ['shotgun', 'blast', 'heavy'] },
  { cat: 'WEAP', sub: 'Gunshot', title: 'Suppressed Tactical Shot', prompt: 'tight muted suppressed pistol mechanical click air puff', dur: 0.55, tags: ['silencer', 'suppressed', 'stealth'] },
  { cat: 'WEAP', sub: 'Gunshot', title: 'Sniper Rifle Canyon Shot', prompt: 'loud rifle gunshot crack echoing canyon reverb', dur: 2.2, tags: ['sniper', 'rifle', 'canyon', 'echo'] },
  { cat: 'WEAP', sub: 'Reload', title: 'Slide Rack & Chamber Click', prompt: 'crisp metallic gun slide rack mechanical reload clack', dur: 0.65, tags: ['reload', 'slide', 'mechanical'] },
  { cat: 'WEAP', sub: 'Reload', title: 'Brass Shell Casing Drop', prompt: 'bright small metallic shell casing tinkle drop', dur: 0.55, tags: ['shell', 'brass', 'casing'] },
  { cat: 'WEAP', sub: 'Bow & Arrow', title: 'Longbow String Release', prompt: 'taut wooden bow string twang arrow whoosh', dur: 0.65, tags: ['bow', 'arrow', 'archery'] },
  { cat: 'WEAP', sub: 'Laser Weapon', title: 'Sci-Fi Blaster Bolt', prompt: 'punchy sci-fi plasma laser blaster bolt discharge', dur: 0.6, tags: ['blaster', 'laser', 'scifi'] },
  { cat: 'WEAP', sub: 'Laser Weapon', title: 'Heavy Railgun Discharge', prompt: 'massive electromagnetic railgun discharge sub boom crack', dur: 1.6, tags: ['railgun', 'cannon', 'energy'] },
  { cat: 'WEAP', sub: 'Armor Clank', title: 'Plate Armor Chain Clank', prompt: 'heavy metal medieval plate armor clank jingle', dur: 0.75, tags: ['armor', 'knight', 'chain'] },

  // ── MECH: MECHANICAL & DOORS (16) ─────────────────────────────────────────
  { cat: 'MECH', sub: 'Wood Door', title: 'Heavy Wooden Door Slam', prompt: 'heavy solid oak wooden door slam latch thud', dur: 0.95, tags: ['door', 'slam', 'wood'] },
  { cat: 'MECH', sub: 'Wood Door', title: 'Slow Haunted Door Creak', prompt: 'eerie slow wooden rusty hinge door creak', dur: 1.8, tags: ['creak', 'hinge', 'horror', 'door'] },
  { cat: 'MECH', sub: 'Wood Door', title: 'Door Knob Latch Open', prompt: 'crisp brass doorknob turn latch click door open', dur: 0.55, tags: ['knob', 'latch', 'click'] },
  { cat: 'MECH', sub: 'Metal Door', title: 'Steel Prison Cell Slam', prompt: 'loud clanging steel prison gate door slam hall echo', dur: 1.35, tags: ['prison', 'steel', 'gate', 'slam'] },
  { cat: 'MECH', sub: 'Metal Door', title: 'Bank Vault Bolt Lock', prompt: 'massive heavy steel vault gear bolt clunk lock', dur: 1.2, tags: ['vault', 'bank', 'heavy', 'lock'] },
  { cat: 'MECH', sub: 'Hydraulic', title: 'Spaceship Airlock Pneumatic Seal', prompt: 'heavy pneumatic bulkhead airlock clamp and pressurized air hiss', dur: 1.6, tags: ['airlock', 'bulkhead', 'hydraulic', 'hiss'] },
  { cat: 'MECH', sub: 'Hydraulic', title: 'Industrial Piston Press', prompt: 'heavy hydraulic piston slam metal steam release', dur: 1.4, tags: ['piston', 'hydraulic', 'factory'] },
  { cat: 'MECH', sub: 'Servo', title: 'Robotic Arm Servo Whir', prompt: 'precise mechanical robot servo motor gear sweep', dur: 0.9, tags: ['robot', 'servo', 'mech'] },
  { cat: 'MECH', sub: 'Clockwork', title: 'Antique Grandfather Tick', prompt: 'crisp resonant wooden clock pendulum mechanical tick', dur: 0.4, tags: ['clock', 'tick', 'time'] },
  { cat: 'MECH', sub: 'Switch', title: 'Heavy Breaker Switch Clunk', prompt: 'heavy industrial metal power breaker toggle switch clunk', dur: 0.45, tags: ['breaker', 'switch', 'power'] },
  { cat: 'MECH', sub: 'Gate', title: 'Iron Garden Gate Creak & Clank', prompt: 'rusty iron metal gate creak and latch clank', dur: 1.4, tags: ['iron', 'gate', 'creak'] },
  { cat: 'MECH', sub: 'Engine', title: 'Car Door Thunk Close', prompt: 'tight solid modern car door muffled thud latch', dur: 0.55, tags: ['car door', 'thunk', 'vehicle'] },
  { cat: 'MECH', sub: 'Metal Door', title: 'Elevator Ding & Sliding Door', prompt: 'elevator bell chime metallic sliding door hum', dur: 1.5, tags: ['elevator', 'door', 'ding'] },
  { cat: 'MECH', sub: 'Switch', title: 'Mechanical Camera Shutter', prompt: 'crisp slr camera mirror shutter click snap', dur: 0.35, tags: ['camera', 'shutter', 'photo'] },
  { cat: 'MECH', sub: 'Hydraulic', title: 'Air Brake Hiss Release', prompt: 'truck pneumatic air brake pressurized hiss release', dur: 1.1, tags: ['air brake', 'truck', 'hiss'] },
  { cat: 'MECH', sub: 'Clockwork', title: 'Ratchet Wrench Click Burst', prompt: 'metallic socket wrench rapid ratchet clicks', dur: 0.8, tags: ['wrench', 'ratchet', 'tools'] },

  // ── WETH: WEATHER, RAIN & WIND (16) ───────────────────────────────────────
  { cat: 'WETH', sub: 'Light Rain', title: 'Gentle Drizzle on Pavement', prompt: 'soft gentle light rain drizzle on asphalt pavement', dur: 8, loop: true, tags: ['drizzle', 'light rain', 'pavement'] },
  { cat: 'WETH', sub: 'Heavy Rain', title: 'Torrential Monsoon Downpour', prompt: 'heavy intense monsoon rain downpour wash droplets', dur: 8, loop: true, tags: ['downpour', 'monsoon', 'heavy rain'] },
  { cat: 'WETH', sub: 'Rain Tin Roof', title: 'Rain Pattering on Tin Roof', prompt: 'steady rain droplets pattering on corrugated metal tin roof', dur: 8, loop: true, tags: ['tin roof', 'metal', 'rain', 'cozy'] },
  { cat: 'WETH', sub: 'Rain Window', title: 'Rain Tapping Apartment Window', prompt: 'cozy indoor rain tapping against glass window pane', dur: 8, loop: true, tags: ['window', 'glass', 'indoor', 'rain'] },
  { cat: 'WETH', sub: 'Heavy Rain', title: 'Forest Canopy Rain Shower', prompt: 'steady rain falling onto dense forest leaves canopy', dur: 8, loop: true, tags: ['forest', 'leaves', 'rain'] },
  { cat: 'WETH', sub: 'Thunder', title: 'Close Lightning Crack & Roll', prompt: 'sharp close lightning bolt thunderclap deep rolling storm', dur: 4.5, tags: ['lightning', 'thunder', 'clap', 'storm'] },
  { cat: 'WETH', sub: 'Thunder', title: 'Distant Rolling Summer Thunder', prompt: 'deep distant rolling thunder rumble canyon storm', dur: 5.5, tags: ['distant thunder', 'rumble', 'storm'] },
  { cat: 'WETH', sub: 'Thunder', title: 'Midnight Rainstorm Loop', prompt: 'heavy midnight thunderstorm steady rain and distant thunder roll', dur: 8, loop: true, tags: ['thunderstorm', 'rainstorm', 'loop'] },
  { cat: 'WETH', sub: 'Wind Howl', title: 'Howling Winter Gale', prompt: 'strong howling winter mountain wind whistling gusts', dur: 8, loop: true, tags: ['howling', 'gale', 'winter', 'wind'] },
  { cat: 'WETH', sub: 'Wind Howl', title: 'Eerie Window Keyhole Whistle', prompt: 'ghostly whistling wind draft through window crack', dur: 8, loop: true, tags: ['whistle', 'draft', 'horror'] },
  { cat: 'WETH', sub: 'Blizzard', title: 'Arctic Whiteout Blizzard', prompt: 'fierce arctic blizzard roaring snow wind howling gale', dur: 8, loop: true, tags: ['blizzard', 'arctic', 'snow'] },
  { cat: 'WETH', sub: 'Wind Howl', title: 'Warm Open Plains Breeze', prompt: 'gentle warm open grassland wind breeze', dur: 8, loop: true, tags: ['breeze', 'plains', 'soft'] },
  { cat: 'WETH', sub: 'Hail', title: 'Ice Hail Pelting Car Roof', prompt: 'hard crisp hail pellets hitting metal roof storm', dur: 6, loop: true, tags: ['hail', 'ice', 'storm'] },
  { cat: 'WETH', sub: 'Wind Howl', title: 'Desert Sandstorm Gusts', prompt: 'gritty harsh desert sandstorm roaring wind gusts', dur: 8, loop: true, tags: ['sandstorm', 'desert', 'wind'] },
  { cat: 'WETH', sub: 'Light Rain', title: 'Rain Under Umbrella Close', prompt: 'intimate rain drops pattering on tight umbrella cloth', dur: 6, loop: true, tags: ['umbrella', 'intimate', 'rain'] },
  { cat: 'WETH', sub: 'Thunder', title: 'Dry Heat Lightning Crack', prompt: 'high crisp electrical lightning snap dry air', dur: 2.2, tags: ['electric', 'crack', 'lightning'] },

  // ── WATR: WATER & LIQUIDS (14) ────────────────────────────────────────────
  { cat: 'WATR', sub: 'Ocean Surf', title: 'Gentle Sandy Beach Waves', prompt: 'calm gentle ocean waves washing onto sandy beach', dur: 8, loop: true, tags: ['beach', 'ocean', 'calm', 'surf'] },
  { cat: 'WATR', sub: 'Ocean Surf', title: 'Stormy Crashing Ocean Surf', prompt: 'heavy stormy crashing ocean surf foam roar', dur: 8, loop: true, tags: ['stormy', 'waves', 'sea', 'crash'] },
  { cat: 'WATR', sub: 'Stream', title: 'Mountain Babbling Brook', prompt: 'clear bubbling mountain creek stream water flowing', dur: 8, loop: true, tags: ['brook', 'stream', 'creek', 'bubbles'] },
  { cat: 'WATR', sub: 'Stream', title: 'Rushing Waterfall Cascade', prompt: 'powerful rushing waterfall steady foam spray roar', dur: 8, loop: true, tags: ['waterfall', 'river', 'rapids'] },
  { cat: 'WATR', sub: 'Splash', title: 'Deep Body Dive Splash', prompt: 'big heavy body dive water splash bubbles', dur: 1.5, tags: ['dive', 'pool', 'splash'] },
  { cat: 'WATR', sub: 'Splash', title: 'Stone Plop Into Pond', prompt: 'small stone water plop bubble splash', dur: 0.85, tags: ['plop', 'pond', 'stone'] },
  { cat: 'WATR', sub: 'Underwater', title: 'Deep Ocean Submerged Bed', prompt: 'muffled deep underwater ocean current low rumble bubbles', dur: 8, loop: true, tags: ['underwater', 'submerged', 'scuba'] },
  { cat: 'WATR', sub: 'Bubbles', title: 'Scuba Exhaled Bubbles', prompt: 'underwater bubbling stream rising air bubbles', dur: 2.0, tags: ['scuba', 'bubbles', 'water'] },
  { cat: 'WATR', sub: 'Drips', title: 'Echoing Cavern Water Drips', prompt: 'isolated resonant water droplets dripping in stone cave', dur: 6, loop: true, tags: ['drips', 'cave', 'echo'] },
  { cat: 'WATR', sub: 'Drips', title: 'Leaky Kitchen Faucet Drip', prompt: 'quiet crisp water drop dripping into sink', dur: 4, loop: true, tags: ['faucet', 'sink', 'drip'] },
  { cat: 'WATR', sub: 'Pouring', title: 'Pouring Drink Into Glass', prompt: 'liquid pouring bubbling into glass cup', dur: 2.2, tags: ['pour', 'drink', 'glass'] },
  { cat: 'WATR', sub: 'Bubbles', title: 'Boiling Cauldron Simmer', prompt: 'thick bubbling boiling pot water simmer', dur: 6, loop: true, tags: ['boil', 'kitchen', 'potion'] },
  { cat: 'WATR', sub: 'Splash', title: 'Boat Hull Cutting Waves', prompt: 'wooden boat bow slicing ocean water spray', dur: 6, loop: true, tags: ['boat', 'sailing', 'spray'] },
  { cat: 'WATR', sub: 'Stream', title: 'Calm Riverbank Current', prompt: 'wide calm river steady current gentle lapping', dur: 8, loop: true, tags: ['river', 'water', 'nature'] },

  // ── FIRE: FIRE, CRACKLES & HEAT (10) ──────────────────────────────────────
  { cat: 'FIRE', sub: 'Campfire', title: 'Cozy Night Campfire Crackle', prompt: 'warm cozy campfire crackling wood sparks low flame', dur: 8, loop: true, tags: ['campfire', 'crackle', 'night', 'wood'] },
  { cat: 'FIRE', sub: 'Fireplace', title: 'Living Room Stone Hearth', prompt: 'indoor fireplace hearth gentle flame crackle room warmth', dur: 8, loop: true, tags: ['fireplace', 'hearth', 'cozy'] },
  { cat: 'FIRE', sub: 'Wildfire', title: 'Roaring Wildfire Inferno', prompt: 'massive roaring wildfire intense flame convection crackles', dur: 8, loop: true, tags: ['wildfire', 'inferno', 'roar'] },
  { cat: 'FIRE', sub: 'Torch', title: 'Burning Dungeon Wall Torch', prompt: 'steady burning dungeon torch flickering flame stone echo', dur: 6, loop: true, tags: ['torch', 'dungeon', 'medieval'] },
  { cat: 'FIRE', sub: 'Torch', title: 'Torch Swing Flame Whoosh', prompt: 'burning torch air swing fire whoosh', dur: 1.0, tags: ['torch', 'whoosh', 'fire'] },
  { cat: 'FIRE', sub: 'Embers', title: 'Dying Glowing Charcoal Embers', prompt: 'quiet popping glowing embers subtle wood crackle', dur: 6, loop: true, tags: ['embers', 'charcoal', 'quiet'] },
  { cat: 'FIRE', sub: 'Sizzle', title: 'Hot Skillet Oil Sizzle', prompt: 'crisp hot pan cooking oil sizzle kitchen foley', dur: 4, loop: true, tags: ['sizzle', 'cooking', 'kitchen'] },
  { cat: 'FIRE', sub: 'Sizzle', title: 'Water Quenching Red-Hot Steel', prompt: 'fierce steam hiss sizzle hot metal quenched in water', dur: 2.0, tags: ['blacksmith', 'forge', 'steam', 'sizzle'] },
  { cat: 'FIRE', sub: 'Torch', title: 'Match Strike & Flare', prompt: 'sharp match strike friction ignition flare', dur: 0.8, tags: ['match', 'ignite', 'spark'] },
  { cat: 'FIRE', sub: 'Campfire', title: 'Log Splitting Pop in Fire', prompt: 'sharp wood log crack pop ember burst campfire', dur: 1.4, tags: ['log', 'pop', 'campfire'] },

  // ── CREA: CREATURES, ANIMALS & NATURE (14) ────────────────────────────────
  { cat: 'CREA', sub: 'Insects', title: 'Warm Evening Cricket Chorus', prompt: 'evening meadow crickets chirping rhythmic nature chorus', dur: 6, loop: true, tags: ['crickets', 'insects', 'night'] },
  { cat: 'CREA', sub: 'Insects', title: 'Hot Summer Cicada Drone', prompt: 'intense summer midday cicada insects high chorus', dur: 6, loop: true, tags: ['cicada', 'summer', 'japan', 'insects'] },
  { cat: 'CREA', sub: 'Birds', title: 'Morning Songbirds Forest', prompt: 'bright chirping songbirds morning woods', dur: 6, loop: true, tags: ['birds', 'morning', 'songbird'] },
  { cat: 'CREA', sub: 'Birds', title: 'Midnight Great Horned Owl', prompt: 'lonely deep owl hooting midnight forest echo', dur: 2.5, tags: ['owl', 'night', 'woods'] },
  { cat: 'CREA', sub: 'Monster Growl', title: 'Deep Apex Predator Growl', prompt: 'deep guttural monstrous beast predator low growl', dur: 2.2, tags: ['monster', 'growl', 'beast', 'boss'] },
  { cat: 'CREA', sub: 'Monster Growl', title: 'Colossal Dragon Cavern Roar', prompt: 'massive dragon monster roaring cave echo sub rumble', dur: 3.0, tags: ['dragon', 'roar', 'fantasy', 'epic'] },
  { cat: 'CREA', sub: 'Monster Growl', title: 'Snarling Wolf Pack Threat', prompt: 'raspy aggressive wolf dog low snarl growl', dur: 1.4, tags: ['wolf', 'snarl', 'dog'] },
  { cat: 'CREA', sub: 'Monster Growl', title: 'Alien Insectoid Chitter', prompt: 'eerie sci-fi alien creature clicking glitch chitter', dur: 1.6, tags: ['alien', 'insectoid', 'scifi'] },
  { cat: 'CREA', sub: 'Wings', title: 'Startled Flock Wing Flutter', prompt: 'rapid flapping bird wings air flutter burst', dur: 1.2, tags: ['wings', 'birds', 'flutter'] },
  { cat: 'CREA', sub: 'Wings', title: 'Giant Dragon Wing Beat', prompt: 'massive heavy leather dragon wing air whoosh thump', dur: 1.6, tags: ['dragon', 'wings', 'heavy'] },
  { cat: 'CREA', sub: 'Aquatic', title: 'Deep Ocean Whale Song', prompt: 'haunting deep underwater whale song resonant call', dur: 4.5, tags: ['whale', 'ocean', 'deep'] },
  { cat: 'CREA', sub: 'Wildlife', title: 'Swamp Frogs Night Chorus', prompt: 'wet marsh night frogs croaking ambience', dur: 6, loop: true, tags: ['frogs', 'swamp', 'night'] },
  { cat: 'CREA', sub: 'Beast Roar', title: 'Grizzly Bear Warning Roar', prompt: 'heavy grizzly bear deep chest roar forest', dur: 2.0, tags: ['bear', 'roar', 'wildlife'] },
  { cat: 'CREA', sub: 'Wildlife', title: 'Galloping Hooves on Dirt', prompt: 'fast rhythmic horse hooves galloping dirt gravel', dur: 3.0, tags: ['horse', 'gallop', 'western'] },

  // ── SCIFI: SCI-FI, CYBER & ENERGY (16) ────────────────────────────────────
  { cat: 'SCIFI', sub: 'Starship', title: 'Starship Bridge Engine Hum', prompt: 'deep sci-fi starship warp engine bridge ambient drone', dur: 8, loop: true, tags: ['starship', 'bridge', 'hum', 'drone'] },
  { cat: 'SCIFI', sub: 'Starship', title: 'Hyperdrive Spool-Up Jump', prompt: 'rising sci-fi hyperdrive engine charge energy jump', dur: 2.8, tags: ['hyperdrive', 'warp', 'jump'] },
  { cat: 'SCIFI', sub: 'Plasma', title: 'Plasma Rifle Burst', prompt: 'bright punchy sci-fi plasma energy bolt fire', dur: 0.65, tags: ['plasma', 'laser', 'weapon'] },
  { cat: 'SCIFI', sub: 'Plasma', title: 'Lightsaber Energy Hum', prompt: 'vibrating harmonic plasma energy blade forcefield drone', dur: 6, loop: true, tags: ['blade', 'energy', 'hum'] },
  { cat: 'SCIFI', sub: 'Forcefield', title: 'Deflector Shield Pulse', prompt: 'shimmering sci-fi energy forcefield barrier hum', dur: 6, loop: true, tags: ['shield', 'forcefield', 'barrier'] },
  { cat: 'SCIFI', sub: 'Forcefield', title: 'Shield Impact Deflect', prompt: 'heavy energy hit deflecting off sci-fi forcefield', dur: 1.0, tags: ['deflect', 'shield', 'impact'] },
  { cat: 'SCIFI', sub: 'Portal', title: 'Quantum Wormhole Rift', prompt: 'swirling deep quantum portal energy vortex drone', dur: 6, loop: true, tags: ['portal', 'wormhole', 'vortex'] },
  { cat: 'SCIFI', sub: 'Portal', title: 'Teleport Materialize Zap', prompt: 'shimmering sci-fi teleport beam flash energy sweep', dur: 1.2, tags: ['teleport', 'beam', 'warp'] },
  { cat: 'SCIFI', sub: 'Telemetry', title: 'Computer Data Stream Burst', prompt: 'rapid retro futuristic telemetry computer glitch data chirps', dur: 1.5, tags: ['telemetry', 'computer', 'data'] },
  { cat: 'SCIFI', sub: 'Glitch', title: 'Cyberpunk Hologram Glitch', prompt: 'sharp digital cyber glitch static distortion burst', dur: 0.85, tags: ['cyberpunk', 'glitch', 'hologram'] },
  { cat: 'SCIFI', sub: 'Glitch', title: 'EMP Power Down Collapse', prompt: 'heavy electromagnetic emp power shutdown pitch drop', dur: 1.9, tags: ['emp', 'power down', 'shutdown'] },
  { cat: 'SCIFI', sub: 'Drone', title: 'Dark Monolith Gravity Drone', prompt: 'ominous deep monolithic alien gravity sub drone', dur: 8, loop: true, tags: ['monolith', 'ominous', 'dark', 'drone'] },
  { cat: 'SCIFI', sub: 'Telemetry', title: 'Radar Sonar Ping Echo', prompt: 'clean submarine radar sonar ping reverberant hall', dur: 1.8, tags: ['sonar', 'radar', 'ping'] },
  { cat: 'SCIFI', sub: 'Plasma', title: 'Arc Reactor Charge', prompt: 'electric high voltage plasma capacitor rising charge', dur: 1.8, tags: ['electric', 'charge', 'tesla'] },
  { cat: 'SCIFI', sub: 'Starship', title: 'Hovercraft Thruster Idle', prompt: 'low pulsing sci-fi hovercraft turbine idle drone', dur: 6, loop: true, tags: ['hovercraft', 'thruster', 'cyberpunk'] },
  { cat: 'SCIFI', sub: 'Glitch', title: 'Radio Static Tuning Burst', prompt: 'short crackling radio frequency static interference burst', dur: 0.75, tags: ['radio', 'static', 'comms'] },

  // ── UI: UI, ALERTS & TELEMETRY (14) ───────────────────────────────────────
  { cat: 'UI', sub: 'Click', title: 'Tactile Glass Micro Click', prompt: 'crisp minimal tactile glass ui click', dur: 0.14, tags: ['click', 'minimal', 'glass', 'ui'] },
  { cat: 'UI', sub: 'Click', title: 'Mechanical Keycap Thock', prompt: 'warm tactile mechanical keyboard switch click', dur: 0.16, tags: ['keyboard', 'thock', 'switch'] },
  { cat: 'UI', sub: 'Click', title: 'Soft Wooden Toggle Tap', prompt: 'warm subtle wooden ui tap click', dur: 0.15, tags: ['wood', 'tap', 'soft'] },
  { cat: 'UI', sub: 'Hover', title: 'Airy Micro Hover Tick', prompt: 'ultra light quiet ui hover tick', dur: 0.1, tags: ['hover', 'tick', 'subtle'] },
  { cat: 'UI', sub: 'Confirm', title: 'Clean Two-Tone Confirm', prompt: 'bright clean positive ui confirm chime', dur: 0.35, tags: ['confirm', 'success', 'positive'] },
  { cat: 'UI', sub: 'Confirm', title: 'Crystal Unlock Chime', prompt: 'sparkling clear glass ui unlock confirm chime', dur: 0.55, tags: ['unlock', 'chime', 'crystal'] },
  { cat: 'UI', sub: 'Error', title: 'Muted Low Error Thud', prompt: 'soft muted low ui error deny click', dur: 0.3, tags: ['error', 'deny', 'invalid'] },
  { cat: 'UI', sub: 'Notification', title: 'Modern Message Ping', prompt: 'pleasant clean glass notification ping chime', dur: 0.45, tags: ['notification', 'message', 'ping'] },
  { cat: 'UI', sub: 'Notification', title: 'Urgent Cockpit Alert Beep', prompt: 'sharp clear hud cockpit alert warning ui', dur: 0.5, tags: ['alert', 'warning', 'cockpit'] },
  { cat: 'UI', sub: 'HUD', title: 'HUD Target Lock Chirp', prompt: 'sci-fi tactical hud target lock telemetry chirp', dur: 0.4, tags: ['hud', 'target', 'lock', 'game'] },
  { cat: 'UI', sub: 'HUD', title: 'Menu Drawer Open Swoosh', prompt: 'soft crisp ui menu drawer transition whoosh', dur: 0.28, tags: ['menu', 'drawer', 'swoosh'] },
  { cat: 'UI', sub: 'Typewriter', title: 'Vintage Typewriter Key Strike', prompt: 'crisp mechanical metal typewriter key click', dur: 0.18, tags: ['typewriter', 'vintage', 'key'] },
  { cat: 'UI', sub: 'Confirm', title: 'Level-Up Achievement Fanfare', prompt: 'bright shimmering ui achievement chime', dur: 0.85, tags: ['level up', 'game', 'reward'] },
  { cat: 'UI', sub: 'Click', title: 'Rotary Encoder Detent Click', prompt: 'precise hardware synth knob rotary click', dur: 0.12, tags: ['knob', 'dial', 'hardware'] },

  // ── CINE: CINEMATIC BRAAMS, BOOMS & RISERS (20) ───────────────────────────
  { cat: 'CINE', sub: 'Braam', title: 'Inception-Style Low Brass Braam', prompt: 'massive dark cinema low brass braam horn reverberant', dur: 3.4, tags: ['braam', 'trailer', 'epic', 'brass'] },
  { cat: 'CINE', sub: 'Braam', title: 'Distorted Industrial War Horn', prompt: 'brutal gritty distorted war horn braam impact', dur: 3.0, tags: ['war horn', 'distorted', 'trailer'] },
  { cat: 'CINE', sub: 'Braam', title: 'Sci-Fi Metallic Foghorn Braam', prompt: 'colossal alien metallic foghorn braam sub canyon', dur: 3.8, tags: ['foghorn', 'alien', 'scifi', 'braam'] },
  { cat: 'CINE', sub: 'Sub Boom', title: 'Theater Sub Bass Drop 35Hz', prompt: 'massive deep cinema sub bass drop boom impact', dur: 2.4, tags: ['sub drop', 'boom', '808', 'bass'] },
  { cat: 'CINE', sub: 'Sub Boom', title: 'Cathedral Trailer Hit Boom', prompt: 'huge orchestral trailer hit deep boom hall reverb', dur: 2.8, tags: ['trailer hit', 'boom', 'cathedral'] },
  { cat: 'CINE', sub: 'Sub Boom', title: 'Punchy Title Card Thump', prompt: 'tight punchy low sub title card boom', dur: 1.4, tags: ['title card', 'logo', 'boom'] },
  { cat: 'CINE', sub: 'Riser', title: '2-Bar Trailer Tension Riser', prompt: 'intense cinematic rising tension riser build sweep', dur: 3.5, tags: ['riser', 'build', 'tension', 'trailer'] },
  { cat: 'CINE', sub: 'Riser', title: '4-Bar Epic Climax Riser', prompt: 'massive long epic climax synth and air riser build', dur: 6.0, tags: ['epic', 'climax', 'riser'] },
  { cat: 'CINE', sub: 'Riser', title: 'Horror Metallic Screech Riser', prompt: 'unsettling horror metallic dissonant tension riser', dur: 3.2, tags: ['horror', 'screech', 'thriller'] },
  { cat: 'CINE', sub: 'Riser', title: 'Fast Glitch Swell Riser', prompt: 'fast cyber glitch stutter build riser', dur: 1.8, tags: ['glitch', 'fast', 'riser'] },
  { cat: 'CINE', sub: 'Downer', title: 'Deep Pitch-Dive Downer', prompt: 'massive heavy cinematic pitch dive downer sub boom', dur: 2.6, tags: ['downer', 'power down', 'dive'] },
  { cat: 'CINE', sub: 'Downer', title: 'Time-Slow Bass Sink', prompt: 'dramatic slow motion bass drop sink downer', dur: 2.2, tags: ['slowmo', 'time', 'sink'] },
  { cat: 'CINE', sub: 'Stinger', title: 'Horror Jump-Scare Slam', prompt: 'sharp terrifying horror metal slam screech stinger', dur: 1.8, tags: ['jumpscare', 'horror', 'stinger'] },
  { cat: 'CINE', sub: 'Stinger', title: 'Noir Mystery Reveal Hit', prompt: 'moody dark resonant hall mystery reveal hit', dur: 2.0, tags: ['noir', 'mystery', 'reveal'] },
  { cat: 'CINE', sub: 'Drone', title: 'Dark Thriller Tension Bed', prompt: 'dark ominous low cinematic thriller tension sub drone', dur: 8, loop: true, tags: ['thriller', 'tension', 'bed', 'drone'] },
  { cat: 'CINE', sub: 'Drone', title: 'Ethereal Space Wonder Pad', prompt: 'wide airy ethereal atmospheric cinema space drone', dur: 8, loop: true, tags: ['ethereal', 'wonder', 'space'] },
  { cat: 'CINE', sub: 'Sub Boom', title: 'Heartbeat Tension Pulse', prompt: 'deep cinematic slow heartbeat thump tension', dur: 2.0, tags: ['heartbeat', 'pulse', 'suspense'] },
  { cat: 'CINE', sub: 'Braam', title: 'Heroic Brass Swell Impact', prompt: 'wide heroic warm brass braam impact hall', dur: 3.0, tags: ['heroic', 'trailer', 'brass'] },
  { cat: 'CINE', sub: 'Stinger', title: 'Logo Metallic Shimmer Impact', prompt: 'clean bright metallic impact shimmer logo stinger', dur: 2.0, tags: ['logo', 'brand', 'intro'] },
  { cat: 'CINE', sub: 'Downer', title: 'Subtle Scene-Cut Reverse Boom', prompt: 'tight scene transition dark sub boom', dur: 1.3, tags: ['scene cut', 'transition', 'cinema'] },
];

// Programmatically expand with curated acoustic variants (Close / Distant / Wet / Heavy) for flagship
// categories to bring the instant zero-download Plajah Essentials vault past 260 distinct presets!
const VARIATION_EXPANSIONS: Array<{
  cat: UcsCategoryId;
  sub: string;
  base: string;
  modifiers: Array<{ suffix: string; promptAdd: string; durMul?: number }>;
}> = [
  {
    cat: 'FGHT',
    sub: 'Punch',
    base: 'Combat Hit',
    modifiers: [
      { suffix: 'Close Mic Dry', promptAdd: 'close dry tight punch impact' },
      { suffix: 'Warehouse Reverb', promptAdd: 'heavy punch impact echoing warehouse hall' },
      { suffix: 'Leather Heavy Bag', promptAdd: 'heavy leather boxing bag punch thud' },
      { suffix: 'Wet Flesh Crunch', promptAdd: 'brutal wet bone crunch melee hit' },
      { suffix: 'Metal Gauntlet', promptAdd: 'heavy iron gauntlet metal punch clang' },
      { suffix: 'Quick Combo Double', promptAdd: 'fast sharp double jab punch snap' },
    ],
  },
  {
    cat: 'ROOM',
    sub: 'Interior',
    base: 'Room Tone',
    modifiers: [
      { suffix: 'Small Concrete Cell', promptAdd: 'small concrete cell quiet hollow room tone' },
      { suffix: 'Warm Wood Studio', promptAdd: 'warm acoustic wood studio quiet room tone' },
      { suffix: 'Night Kitchen Fridge Hum', promptAdd: 'quiet night kitchen refrigerator 60hz hum room tone' },
      { suffix: 'Old Elevator Shaft', promptAdd: 'hollow metal elevator shaft subtle ventilation tone' },
      { suffix: 'Gymnasium Empty', promptAdd: 'large empty school gymnasium reverberant room tone' },
      { suffix: 'Recording Control Room', promptAdd: 'quiet studio control room faint gear fan air tone' },
    ],
  },
  {
    cat: 'CROWD',
    sub: 'Walla',
    base: 'Crowd Bed',
    modifiers: [
      { suffix: 'Outdoor Festival Field', promptAdd: 'huge outdoor music festival crowd murmur excitement' },
      { suffix: 'Gallery Cocktail Reception', promptAdd: 'indoor art gallery cocktail party polite walla clinks' },
      { suffix: 'Subway Rush Hour Platform', promptAdd: 'busy echoing subway platform crowd chatter footsteps' },
      { suffix: 'Sports Bar Big Play', promptAdd: 'packed sports bar crowd cheering excitement walla' },
      { suffix: 'School Cafeteria Lunch', promptAdd: 'lively echoing cafeteria student crowd chatter' },
      { suffix: 'Quiet Church Congregation', promptAdd: 'cathedral quiet congregation subtle murmur coughs' },
    ],
  },
  {
    cat: 'AMB',
    sub: 'Environment',
    base: 'Ambience',
    modifiers: [
      { suffix: 'Misty Bamboo Grove', promptAdd: 'peaceful misty bamboo forest wind rustle birds' },
      { suffix: 'Late Night Diner Rain', promptAdd: 'rainy night quiet street distant diner hum' },
      { suffix: 'Harbor Seagulls & Surf', promptAdd: 'coastal pier gentle ocean waves breeze birds' },
      { suffix: 'Mountain Meadow Creek', promptAdd: 'alpine meadow bubbling creek soft breeze birds' },
      { suffix: 'Industrial Dockyard Night', promptAdd: 'night industrial harbor low crane hum water wind' },
      { suffix: 'Volcanic Sulfur Vent', promptAdd: 'deep geothermal vent steam hiss low earth rumble' },
    ],
  },
  {
    cat: 'FOLEY',
    sub: 'Footsteps',
    base: 'Foley Surface',
    modifiers: [
      { suffix: 'Dry Autumn Leaves Step', promptAdd: 'crisp footstep crunching dry autumn leaves' },
      { suffix: 'Wet Cobblestone Step', promptAdd: 'hard boot footstep on wet rainy cobblestone' },
      { suffix: 'Sand Beach Step', promptAdd: 'soft dry sand shuffling footstep beach' },
      { suffix: 'Wooden Porch Creak Step', promptAdd: 'heavy footstep on creaking wooden porch' },
      { suffix: 'Marble Lobby Heel', promptAdd: 'crisp heel footstep echoing marble hall' },
      { suffix: 'Thick Carpet Stealth', promptAdd: 'soft muffled stealth footstep on carpet' },
    ],
  },
];

let cachedVault: SfxLibraryAsset[] | null = null;

function buildAssetFromSeed(s: EssentialSeed, index: number): SfxLibraryAsset {
  const id = `ess_${s.cat.toLowerCase()}_${String(index + 1).padStart(3, '0')}_${hashStringToSeed(s.title).toString(36).slice(0, 5)}`;
  return {
    id,
    title: s.title,
    description: s.prompt,
    category: s.cat,
    subcategory: s.sub,
    tags: Array.from(new Set([s.cat.toLowerCase(), s.sub.toLowerCase(), ...s.tags])),
    durationSec: s.dur,
    sampleRate: 48000,
    channels: 2,
    format: 'procedural',
    rights: createPlajahOwnedRights(id),
  };
}

/** Return the full 260+ instant-playable Plajah Essentials vault (lazy-initialized, fast). */
export function getEssentialsVault(): SfxLibraryAsset[] {
  if (cachedVault) return cachedVault;
  const allSeeds: EssentialSeed[] = [...SEEDS];
  for (const group of VARIATION_EXPANSIONS) {
    for (const mod of group.modifiers) {
      allSeeds.push({
        cat: group.cat,
        sub: group.sub,
        title: `${group.base} — ${mod.suffix}`,
        prompt: mod.promptAdd,
        dur: group.cat === 'ROOM' || group.cat === 'CROWD' || group.cat === 'AMB' ? 6.0 : 0.75,
        loop: group.cat === 'ROOM' || group.cat === 'CROWD' || group.cat === 'AMB',
        tags: mod.suffix.toLowerCase().split(/\s+/),
      });
    }
  }
  cachedVault = allSeeds.map((s, idx) => buildAssetFromSeed(s, idx));
  return cachedVault;
}

/** Instantiate a playable 4-layer performative `SfxDesign` from any Plajah Essentials asset. */
export function instantiateEssentialDesign(asset: SfxLibraryAsset): SfxDesign {
  const isLoop =
    asset.category === 'AMB' ||
    asset.category === 'ROOM' ||
    asset.category === 'CROWD' ||
    asset.tags.includes('loop') ||
    asset.durationSec >= 5.5;
  const design = compilePromptToSfxDesign(asset.description || asset.title, {
    durationSec: asset.durationSec,
    sampleRate: asset.sampleRate || 48000,
    seed: hashStringToSeed(asset.id),
    seamlessLoop: isLoop,
  });
  return {
    ...design,
    id: asset.id,
    name: asset.title,
    category: asset.category,
    subcategory: asset.subcategory,
    tags: asset.tags,
    rights: asset.rights,
  };
}

/** Fast sub-5ms local full-text + UCS category search across the Essentials vault. */
export function searchEssentialsVault(opts: {
  query?: string;
  category?: UcsCategoryId | 'ALL';
  loopOnly?: boolean;
  limit?: number;
} = {}): SfxLibraryAsset[] {
  const vault = getEssentialsVault();
  const q = (opts.query || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const cat = opts.category && opts.category !== 'ALL' ? opts.category : null;

  const scored: Array<{ asset: SfxLibraryAsset; score: number }> = [];
  for (const a of vault) {
    if (cat && a.category !== cat) continue;
    if (opts.loopOnly && a.durationSec < 4.0) continue;
    if (!tokens.length) {
      scored.push({ asset: a, score: 1 });
      continue;
    }
    const hay = `${a.title} ${a.description} ${a.category} ${a.subcategory} ${a.tags.join(' ')}`.toLowerCase();
    let score = 0;
    let matchedAll = true;
    for (const tok of tokens) {
      if (a.title.toLowerCase().includes(tok)) score += 5;
      else if (a.tags.some((t) => t.includes(tok))) score += 3;
      else if (hay.includes(tok)) score += 1;
      else matchedAll = false;
    }
    if (matchedAll && score > 0) scored.push({ asset: a, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, opts.limit ?? 120).map((s) => s.asset);
}
