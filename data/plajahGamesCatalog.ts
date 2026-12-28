import type { GameId as KithGameId } from '../components/kithParty/catalog';
import type { AnyLiveKind } from '../services/liveGames/client';
import { LEGEND_OF_ELOHIM_WORLD_ID } from './officialWorlds';

export type PlajahGameCategory =
  | 'ERA_CLASH'
  | 'ADVENTURE_3D'
  | 'KITH_PARTY'
  | 'PARLOR_BOARD_WORD';

export type PlajahLaunchAction =
  | { type: 'era-clash-2d' }
  | { type: 'era-clash-3d' }
  | { type: 'ravencrest' }
  | { type: 'firstlight' }
  | { type: 'iframe'; url: string; title: string }
  | { type: 'kith-party'; gameId: KithGameId }
  | { type: 'cyber-ttt' }
  | { type: 'table'; gameId: string }
  | { type: 'live-game'; kind: AnyLiveKind };

export interface CommercialScene {
  headline: string;
  subline: string;
  callout: string;
  imageUrl?: string;
  accentColor: string;
  canvasMode?: 'kart' | 'crystals' | 'rhythm' | 'tennis' | 'kombat' | 'quest' | 'ttt' | 'sketch' | 'trivia' | 'crowd' | 'impostor' | 'fighter' | 'campaign3d' | 'ravencrest';
}

export interface PlajahGameEntry {
  id: string;
  title: string;
  subtitle: string;
  category: PlajahGameCategory;
  categoryLabel: string;
  badge: string;
  engine: string;
  playersLabel: string;
  duration: string;
  accentGradient: string;
  accentColor: string;
  thumbnailUrl: string;
  screenshots: { url: string; caption: string }[];
  description: string;
  longDescription: string;
  features: string[];
  controls: string[];
  commercial: {
    tagline: string;
    durationSec: number;
    musicVibe: string;
    scenes: CommercialScene[];
  };
  achievementTriggers: string[];
  synergy: {
    inviteFriend: boolean;
    liveStream: boolean;
    postToFeed: boolean;
    choraProjectId?: string;
    combatAtlas?: boolean;
    cinemaVault?: boolean;
  };
  launch: PlajahLaunchAction;
  directUrl?: string;
  /** No real gameplay capture yet: the Games page draws a glyph cover instead of a stand-in image. */
  capturePending?: boolean;
  coverGlyph?: string;
  /** Captured gameplay commercial (MP4/WebM). Until it exists the page shows the animated scene spot. */
  commercialVideoUrl?: string;
  /** The Plajah World this game lives in (worlds/{id}). The game <-> world link runs through services/gameWorldBridge.ts. */
  worldId?: string;
}

export const PLAJAH_GAMES_CATALOG: PlajahGameEntry[] = [
  // ── ERA CLASH: 2D FIGHTING MODE ───────────────────────────────────────────
  {
    id: 'era-clash-2d',
    commercialVideoUrl: '/games/commercials/era-clash-2d.mp4',
    title: 'Era Clash: 2D Arcade Fighter',
    subtitle: 'Six warriors across six historical ages · Frame-tight 2D combat',
    category: 'ERA_CLASH',
    categoryLabel: '2D Fighting Mode',
    badge: 'Plajah Original · 2D',
    engine: 'HTML5 Canvas + WebRTC Netplay',
    playersLabel: '1–2 Players (Local & Online Duel)',
    duration: 'Best of 3 Rounds',
    accentGradient: 'from-amber-500/30 via-rose-600/25 to-stone-950',
    accentColor: '#f59e0b',
    thumbnailUrl: '/games/screens/era-clash-2d-ko.jpg',
    screenshots: [
      { url: '/games/screens/era-clash-2d-ko.jpg', caption: 'Colosseum · Maximus lands the K.O. on Haru' },
      { url: '/games/screens/era-clash-2d-fight.jpg', caption: 'Colosseum · Haru vs Maximus, Renewal relic active' },
      { url: '/games/screens/era-clash-2d-select.jpg', caption: 'Choose your warrior · six ages, six fighting styles' },
      { url: '/games/screens/era-clash-2d-menu.jpg', caption: 'Title screen · Single Player, Versus, Online Duel, Campaign' },
    ],
    description: 'Six warriors from six ages clash in fast 2D arcade combat — Story Mode, vs CPU, 2-player local, or WebRTC online duels.',
    longDescription: 'Era Clash 2D brings crisp frame-driven martial arts combat to the Plajah Arcade. Master parries, guard breaks, era-specific specials, and momentum meters across 15+ historical arenas—from Kyoto bamboo courtyards to the Colosseum. Every arena features an original Chora Studio soundtrack and direct links to the Combat Atlas.',
    features: [
      '6+ historical warriors with distinct movesets & super arts',
      'Online WebRTC peer-to-peer duels & local 2P shared keyboard',
      'Direct Chora Studio soundtrack project integration per arena',
      'Verified Plajah Gamer Ledger achievements & XP',
    ],
    controls: [
      'Move / Jump / Crouch: Arrow Keys or WASD',
      'Light / Heavy / Special: J / K / L (or Z / X / C)',
      'Block / Parry: Hold Back or Space',
    ],
    commercial: {
      tagline: 'SIX ERAS. ONE ARENA. ZERO MERCY.',
      durationSec: 12,
      musicVibe: 'Taiko & Shamisen Battle Cadence',
      scenes: [
        {
          headline: 'SIX WARRIORS ACROSS TIME',
          subline: 'Samurai · Viking · Knight · Jaguar · Shaolin · Gladiator',
          callout: 'CAPTURED 2D GAMEPLAY',
          imageUrl: '/games/screens/era-clash-2d-ko.jpg',
          accentColor: '#f59e0b',
          canvasMode: 'fighter',
        },
        {
          headline: 'FRAME-TIGHT PARRIES & SUPERS',
          subline: 'Punish openings and unleash Era Overdrives',
          callout: '60 FPS ARCADE COMBAT',
          imageUrl: '/games/screens/era-clash-2d-fight.jpg',
          accentColor: '#ef4444',
          canvasMode: 'fighter',
        },
        {
          headline: 'DUEL FRIENDS ONLINE OR COUCH',
          subline: 'WebRTC netplay + Plajah Gamer Score ranked',
          callout: 'PLAY NOW ON PLAJAH',
          imageUrl: '/games/screens/era-clash-2d-select.jpg',
          accentColor: '#fbbf24',
          canvasMode: 'fighter',
        },
      ],
    },
    achievementTriggers: ['ERACLASH_FIRST_WIN', 'ERACLASH_PERFECT_VICTORY', 'ERACLASH_TALE_COMPLETE'],
    synergy: {
      inviteFriend: true,
      liveStream: true,
      postToFeed: true,
      choraProjectId: 'eraclash-japan',
      combatAtlas: true,
    },
    launch: { type: 'era-clash-2d' },
    directUrl: '/games/era-clash/index.html',
  },

  // ── ERA CLASH: 3D CAMPAIGN MODE ───────────────────────────────────────────
  {
    id: 'era-clash-3d',
    worldId: LEGEND_OF_ELOHIM_WORLD_ID,
    commercialVideoUrl: '/games/commercials/era-clash-3d.mp4',
    title: 'Era Clash: Tales of the Ages (3D)',
    subtitle: 'Full 3D Action-Adventure Campaign · WebGPU / Three.js',
    category: 'ERA_CLASH',
    categoryLabel: '3D Campaign Mode',
    badge: '3D Campaign · Live',
    engine: 'Three.js WebGPU / TSL',
    playersLabel: '1 Player Story Campaign',
    duration: 'Multi-Chapter Saga',
    accentGradient: 'from-amber-600/35 via-orange-900/30 to-stone-950',
    accentColor: '#fb923c',
    thumbnailUrl: '/games/era-clash/3d/screenshots/ch1_hilltop.jpg',
    screenshots: [
      { url: '/games/era-clash/3d/screenshots/ch1_hilltop.jpg', caption: 'Chapter 1 · Hilltop Stronghold Overlook' },
      { url: '/games/era-clash/3d/screenshots/ch1_fight.jpg', caption: '3D Melee Combat · Raiders on the Road' },
      { url: '/games/era-clash/3d/screenshots/arch2_street.jpg', caption: 'Walled Market Town · Era Architecture' },
      { url: '/games/era-clash/3d/screenshots/c1_haru.jpg', caption: 'Haru · Playable 3D Warrior Rig' },
    ],
    description: 'Step into the 3D world of Era Clash. Traverse forest roads, market towns, and castle hills in a third-person historical action campaign.',
    longDescription: 'Tales of the Ages 3D transforms the Era Clash universe into an expansive third-person 3D action campaign. Built on Plajah’s custom Three.js WebGPU & BVH engine, battle waves of raiders alongside allies, explore living townsfolk markets, and unlock historical lore chapters.',
    features: [
      'Full 3D third-person sword & martial combat with ally squads',
      'Hand-crafted historical settlements, canals, and forest roads',
      'Cinematic story cards, wave encounters, and custom keybind editor',
      'Scored by Chora Studio’s orchestral & period ensembles',
    ],
    controls: [
      'Move: WASD · Camera: Mouse / Right Stick',
      'Light / Heavy Strike: Left Click / Right Click (or J / K)',
      'Dodge / Parry / Special: Space / Shift / E',
    ],
    commercial: {
      tagline: 'WALK THE ROAD OF LEGENDS IN FULL 3D.',
      durationSec: 12,
      musicVibe: 'Epic Orchestral & Taiko Campaign',
      scenes: [
        {
          headline: 'ENTER THE 3D CAMPAIGN',
          subline: 'Forest roads, hilltop keeps, and living market towns',
          callout: 'CAPTURED 3D GAMEPLAY',
          imageUrl: '/games/era-clash/3d/screenshots/ch1_hilltop.jpg',
          accentColor: '#fb923c',
          canvasMode: 'campaign3d',
        },
        {
          headline: 'REAL-TIME 3D SQUAD COMBAT',
          subline: 'Chain combos, build momentum, and command allies',
          callout: 'WEBGPU 3D ENGINE',
          imageUrl: '/games/era-clash/3d/screenshots/ch1_fight.jpg',
          accentColor: '#ef4444',
          canvasMode: 'campaign3d',
        },
        {
          headline: 'FORGED FOR PLAJAH',
          subline: 'Full-screen 3D adventure straight in your browser',
          callout: 'PLAY CAMPAIGN NOW',
          imageUrl: '/games/era-clash/3d/screenshots/arch2_street.jpg',
          accentColor: '#f59e0b',
          canvasMode: 'campaign3d',
        },
      ],
    },
    achievementTriggers: ['ERACLASH_TALE_COMPLETE', 'ERACLASH_FIRST_WIN'],
    synergy: {
      inviteFriend: true,
      liveStream: true,
      postToFeed: true,
      choraProjectId: 'eraclash-title',
      combatAtlas: true,
    },
    launch: { type: 'era-clash-3d' },
    directUrl: '/games/era-clash/3d/play/index.html',
  },

  // ── RAVENCREST (CURRENT LIVE BUILD) ───────────────────────────────────────
  {
    id: 'ravencrest',
    worldId: LEGEND_OF_ELOHIM_WORLD_ID,
    commercialVideoUrl: '/games/commercials/ravencrest.mp4',
    title: 'Ravencrest',
    subtitle: 'Gothic 3D Horror-Adventure · Current Live Build',
    category: 'ADVENTURE_3D',
    categoryLabel: '3D Gothic Adventure',
    badge: 'Current Build · WebGPU',
    engine: 'Three.js WebGPU + FSR1 / Ultra',
    playersLabel: '1 Player + VR / XR Support',
    duration: 'Full Estate & Bosses',
    accentGradient: 'from-purple-700/35 via-rose-900/30 to-black',
    accentColor: '#c084fc',
    thumbnailUrl: '/games/ravencrest/screenshots/viaduct_view_v1.png',
    screenshots: [
      { url: '/games/ravencrest/screenshots/viaduct_view_v1.png', caption: 'The Haunted Viaduct · Bridge Troll Encounter' },
      { url: '/games/ravencrest/screenshots/yard_v4.png', caption: 'Ravencrest Courtyard · Moonlit Approach' },
      { url: '/games/ravencrest/screenshots/terrace_view_v2.png', caption: 'Castle Terrace & Gargoyle Overlook' },
      { url: '/games/ravencrest/screenshots/wing2_banquet.png', caption: 'Grand Banquet Hall · Dracula’s Domain' },
    ],
    description: 'Explore the cursed Ravencrest estate in full 3D. Confront the Bridge Troll, survive the Nightmare, and break Dracula’s curse.',
    longDescription: 'Ravencrest is Plajah’s flagship 3D gothic action-adventure, featuring dynamic WebGPU rendering (720p FSR1 baseline in browsers and Ultra tier on Plajah Desktop), full-body VRM/GLB cast performances, and direct integration with Plajah’s Classic Cinema Vault.',
    features: [
      'Explore the Viaduct, Courtyard, Banquet Hall, Cinema & Library',
      'Boss encounters: Bridge Troll, Werewolf, Dracula & Curse Breaker',
      'Interactive paintings & billboards that launch Classic Cinema films',
      'WebGPU + WebXR spatial mode + Plajah Achievement Ledger',
    ],
    controls: [
      'Move: WASD · Sprint: Shift · Jump: Space',
      'Interact / Watch Film Painting: E · Attack / Banish: Left Click',
      'Pause / Quality / Exit to Plajah: Esc or P',
    ],
    commercial: {
      tagline: 'THE VIADUCT CALLS. BREAK THE CURSE OF RAVENCREST.',
      durationSec: 12,
      musicVibe: 'Gothic Organ & Haunted Strings',
      scenes: [
        {
          headline: 'CROSS THE CURSED VIADUCT',
          subline: 'Face the Bridge Troll in moonlit WebGPU 3D',
          callout: 'CURRENT LIVE BUILD',
          imageUrl: '/games/ravencrest/screenshots/viaduct_view_v1.png',
          accentColor: '#c084fc',
          canvasMode: 'ravencrest',
        },
        {
          headline: 'ENTER THE GRAND ESTATE',
          subline: 'Courtyards, banquet halls, and living portraits',
          callout: 'CAPTURED 3D GAMEPLAY',
          imageUrl: '/games/ravencrest/screenshots/wing2_banquet.png',
          accentColor: '#f43f5e',
          canvasMode: 'ravencrest',
        },
        {
          headline: 'CINEMA MEETS GAMEPLAY',
          subline: 'Unlock Troll Slayer, Dracula Slain & Curse Breaker',
          callout: 'PLAY RAVENCREST NOW',
          imageUrl: '/games/ravencrest/screenshots/yard_v4.png',
          accentColor: '#a855f7',
          canvasMode: 'ravencrest',
        },
      ],
    },
    achievementTriggers: ['RAVENCREST_TROLL_SLAYER', 'RAVENCREST_DRACULA_SLAIN', 'RAVENCREST_CURSE_BREAKER'],
    synergy: {
      inviteFriend: true,
      liveStream: true,
      postToFeed: true,
      cinemaVault: true,
    },
    launch: { type: 'ravencrest' },
    directUrl: '/games/ravencrest/play/index.html',
  },

  // ── PLAJAH MOTORSPORT: APEX (open-world racing, Plajah first-party; id stays apex-elohim for saves and links) ─────────────────────────
  {
    id: 'apex-elohim',
    worldId: LEGEND_OF_ELOHIM_WORLD_ID,
    title: 'Plajah Motorsport: Apex',
    subtitle: 'Pre-alpha · Open-world racing · Ironport streets, the Great Lakes coast, dynamic weather · Plajah Music Festival coming',
    category: 'ADVENTURE_3D',
    categoryLabel: 'Racing · Open World · Pre-alpha',
    badge: 'PRE-ALPHA · Plajah Original · Racing',
    engine: 'Three.js · own vehicle physics · dynamic weather',
    playersLabel: '1 Player',
    duration: 'Circuits, free roam & replays',
    accentGradient: 'from-orange-600/35 via-fuchsia-800/30 to-black',
    accentColor: '#FF8C00',
    thumbnailUrl: '/games/apex/screenshots/rain-chase.jpg',
    screenshots: [
      { url: '/games/apex/screenshots/rain-chase.jpg', caption: 'Ironport Grand Circuit · wet streets in a storm' },
      { url: '/games/apex/screenshots/map-forecast.jpg', caption: 'The map previews the race forecast' },
      { url: '/games/apex/screenshots/driver-view.jpg', caption: 'First-person cockpit, helmeted driver' },
    ],
    description: 'Race the Kestrel Sovereign GT-R through downtown Ironport and out along the Great Lakes coast, with weather that changes during the race.',
    longDescription: 'Plajah Motorsport: Apex is Plajah’s open-world racing game, set in a fictional Michigan in the world of Elohim. A city street circuit through Ironport, a lakeside road course and a rally stage sit in a 150 km² region. The Sovereign has a full vehicle model: gears, supercharger, weight transfer and four-corner suspension with Comfort, Sport, Track and Rally tunes. The sky is dynamic: each race has a weather plan (overcast to rain to thunderstorm), and the map shows the forecast before you start. After the race, a broadcast-style replay cuts between aerial, trackside, kerb and chase cameras.',
    features: [
      'Ironport Grand Circuit on real city streets, Great Lakes Cliff Raceway, Pinewood Rally Stage and free roam',
      'Dynamic weather: clear to fog, rain and thunderstorm, with wet roads and lower grip',
      'Race forecasts on the map screen that foreshadow the weather',
      'Broadcast replay with a camera director and TV overlays',
      'Near and far chase, hood, dash and first-person cockpit cameras',
    ],
    controls: [
      'Pre-alpha: expect rough edges, missing art and performance changes between builds',
      'Controller: sticks and triggers · Touch: on-screen wheel, gas and brake',
      'Throttle / Brake & Reverse: W / S · Steer: A / D · Handbrake: Space',
      'Camera: C or 1–5 · Look: drag the mouse · Look back: B',
      'Replay: P · Reset: R · Menu: Esc',
    ],
    commercial: {
      tagline: 'THE STREETS OF IRONPORT. THE STORM HAS OTHER PLANS.',
      durationSec: 12,
      musicVibe: 'Detroit techno & synth-driven racing',
      scenes: [
        { headline: 'RACE IN THE RAIN', subline: 'Wet streets, thunderstorms and real grip loss', callout: 'DYNAMIC WEATHER', imageUrl: '/games/apex/screenshots/rain-chase.jpg', accentColor: '#FF8C00' },
        { headline: 'READ THE FORECAST', subline: 'The map shows what the race will bring', callout: 'RACE FORECAST', imageUrl: '/games/apex/screenshots/map-forecast.jpg', accentColor: '#D40055' },
        { headline: 'GET IN THE COCKPIT', subline: 'First-person view with the driver at the wheel', callout: 'PLAY APEX', imageUrl: '/games/apex/screenshots/driver-view.jpg', accentColor: '#00DAF3' },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/apex/play/region.html', title: 'Plajah Motorsport: Apex' },
    directUrl: '/games/apex/play/region.html',
  },

  // ── POOL (Playkit table physics in the Blue Lantern pool room; docs/POOL_PLAN.md) ─────────────────
  {
    id: 'pool',
    coverGlyph: '⑧',
    title: 'Pool',
    subtitle: '8-Ball and 9-Ball in the Blue Lantern Pool Room',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Table Sports',
    badge: 'New',
    engine: 'Plajah Playkit (3D)',
    playersLabel: '1 or 2 Players · vs Computer · Online Ranked · Invite a Friend',
    duration: '5–20 Min Matches',
    accentGradient: 'from-emerald-600/30 via-emerald-950/30 to-black',
    accentColor: '#f2c94c',
    thumbnailUrl: '/games/pool/screenshots/break.jpg',
    screenshots: [
      { url: '/games/pool/screenshots/break.jpg', caption: 'Lining up the break, with the club stage through the arch' },
      { url: '/games/pool/screenshots/match.jpg', caption: 'Deacon Price, the house pro, takes his shot' },
      { url: '/games/pool/screenshots/lesson.jpg', caption: 'A challenge: pot the ball and stop in the ring' },
      { url: '/games/pool/screenshots/locker.jpg', caption: 'The locker: cues, cloths, ball sets and table woods you earn by playing' },
    ],
    description: 'Real 8-ball and 9-ball in a jazz club back room. Draw the cue back, let go, and the balls roll, spin and bank as they should.',
    longDescription: 'Pool in the back room of the Blue Lantern, with the band playing through the arch. The physics covers follow, draw, side spin, banks and jump shots, and 8-ball and 9-ball are played by the full rules with every foul called for you. Play four club regulars from friendly to house pro, a friend on the same screen, or people online. Ten lessons teach the game on the real table, and a coach suggests shots and tells you why you missed.',
    features: [
      '8-ball and 9-ball with fouls, called pockets, safeties and push-outs',
      'Four computer players: Junie, Otis, Carmen and Deacon',
      'Online ranked matches, or invite a friend with a link or code',
      'Ten lessons on the real table and twelve three-star challenges',
      'A coach that suggests a shot and explains a miss',
      'Cues, cloths, ball sets and table woods earned by playing, never bought',
    ],
    controls: [
      'Mouse or touch: click where to aim, draw the cue back and let go to shoot',
      'Strike point: drag the dot on the white ball for spin · Raise the cue with the slider beside it',
      'Controller: left stick aims and tips the cue, right stick sets power, A shoots',
      'Keyboard: arrows aim, hold Space for power, W A S D spin, G asks the coach',
    ],
    commercial: {
      tagline: 'THE BAND IS ON. THE TABLE IS OPEN.',
      durationSec: 12,
      musicVibe: 'Blue Lantern jazz',
      scenes: [
        { headline: 'RACK THEM UP', subline: '8-ball and 9-ball by the full rules', callout: 'BLUE LANTERN POOL ROOM', imageUrl: '/games/pool/screenshots/break.jpg', accentColor: '#f2c94c' },
        { headline: 'BEAT THE HOUSE PRO', subline: 'Four regulars, or someone online', callout: 'RANKED OR WITH A FRIEND', imageUrl: '/games/pool/screenshots/match.jpg', accentColor: '#4fb58a' },
        { headline: 'LEARN EVERY SHOT', subline: 'Lessons, challenges and a coach', callout: 'PLAY POOL', imageUrl: '/games/pool/screenshots/lesson.jpg', accentColor: '#f2c94c' },
      ],
    },
    achievementTriggers: ['pool8.first-win', 'pool8.streak-3', 'pool8.wins-10', 'pool8.rating-1400', 'pool9.first-win', 'pool9.streak-3', 'pool9.wins-10', 'pool9.rating-1400'],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/pool/play/index.html', title: 'Pool' },
    directUrl: '/games/pool/play/index.html',
  },

  // ── TABLE TENNIS (Blue Lantern Table Sports) ───────────────────────────────
  {
    id: 'table-tennis',
    coverGlyph: '🏓',
    title: 'Table Tennis',
    subtitle: '3D ITTF Ping-Pong with Magnus Spin in the Blue Lantern Club',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Table Sports',
    badge: 'New · 3D',
    engine: 'Plajah Playkit (3D)',
    playersLabel: '1–2 Players · vs Club Regulars',
    duration: '5–12 Min Matches',
    accentGradient: 'from-sky-600/30 via-blue-950/30 to-black',
    accentColor: '#38bdf8',
    thumbnailUrl: '/games/table-tennis/screenshots/match.jpg',
    screenshots: [
      { url: '/games/table-tennis/screenshots/match.jpg', caption: 'Rallying with heavy topspin in the Blue Lantern Club' },
      { url: '/games/table-tennis/screenshots/broadcast.jpg', caption: 'Broadcast angle across the ITTF tournament table' },
    ],
    description: 'Fast 3D table tennis with true Magnus topspin, backspin chop, sidespin curves, net-cord lets, and full 11-point rules.',
    longDescription: 'Step up to the regulation 2.74 m table inside the Blue Lantern Club. Carve looping topspins that dip onto the paint, float low backspin chops, or snap smashes past Junie, Otis, Carmen, and Deacon. Includes Best of 3 / 5 rules, three skill challenges, and earned paddle & table finishes.',
    features: [
      'Real 3D Magnus spin physics: topspin dip, backspin float, sidespin curve',
      'Official 11-point scoring with deuce, 2-serve rotation & net-cord lets',
      'Four Blue Lantern regulars + local 2-player & three star challenges',
      'Earned blades, rubbers, and tournament table tops in the Locker',
    ],
    controls: [
      'Mouse / Touch: Move paddle across table · Left Click / Space for Topspin · Right Click / Shift for Slice',
      'Keyboard: WASD / Arrows move · Space topspin · Shift slice · E lob',
      'Gamepad: Left stick moves · A topspin · B slice · Y lob',
    ],
    commercial: {
      tagline: 'SPIN IT. LOOP IT. OWN THE TABLE.',
      durationSec: 10,
      musicVibe: 'Blue Lantern club percussion',
      scenes: [
        { headline: 'TRUE MAGNUS SPIN', subline: 'Topspin loops, chops & net cords in 3D', callout: 'BLUE LANTERN CLUB', imageUrl: '/games/table-tennis/screenshots/match.jpg', accentColor: '#38bdf8' },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/table-tennis/play/index.html', title: 'Table Tennis' },
    directUrl: '/games/table-tennis/play/index.html',
  },

  // ── FOOSBALL (Blue Lantern Table Sports) ───────────────────────────────────
  {
    id: 'foosball',
    coverGlyph: '⚽',
    title: 'Foosball',
    subtitle: '3D Walnut & Brass Tournament Foosball in the Blue Lantern Club',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Table Sports',
    badge: 'New · 3D',
    engine: 'Plajah Playkit (3D)',
    playersLabel: '1–2 Players · vs Club Regulars',
    duration: '5–10 Min Matches',
    accentGradient: 'from-amber-600/30 via-emerald-950/30 to-black',
    accentColor: '#f2c94c',
    thumbnailUrl: '/games/foosball/screenshots/match.jpg',
    screenshots: [
      { url: '/games/foosball/screenshots/match.jpg', caption: 'Eight chrome rods and 22 sculpted players on a walnut cabinet' },
      { url: '/games/foosball/screenshots/overhead.jpg', caption: 'Overhead tournament view for bank shots and 5-bar passes' },
    ],
    description: 'Eight chrome rods, 22 sculpted players, sloped anti-stall corners, and crisp pull-shots, bank shots, and steel goal clanks.',
    longDescription: 'Authentic 1-2-5-3 tournament foosball on a polished walnut and brass cabinet inside the Blue Lantern. Slide rods laterally, tilt up to pass underneath, snap wrist-flick pull-shots, and track goals on the sliding brass abacus beads.',
    features: [
      'Full 8-rod, 22-player continuous collision & tilt-pass physics',
      'Sloped corner ramps, wall banks, and sliding brass abacus scorers',
      'Four Blue Lantern regulars + local 2-player & three star challenges',
      'Earned club jersey kits and walnut/ebony cabinets in the Locker',
    ],
    controls: [
      'Mouse / Touch: Move slides active rod · Click kicks (hold for power) · Right-click tilts up for passes · 1–4 or Wheel switches rods',
      'Keyboard: W/S slide · A/D switch rod · Space kick · Shift power shot (P2: Arrows + Enter)',
      'Gamepad: Left stick slides · LB/RB switch rod · A kick · RT power shot',
    ],
    commercial: {
      tagline: 'SNAP THE ROD. RING THE STEEL.',
      durationSec: 10,
      musicVibe: 'Blue Lantern brass & groove',
      scenes: [
        { headline: 'TOURNAMENT FOOSBALL', subline: '22 sculpted players, pull-shots & banks', callout: 'BLUE LANTERN CLUB', imageUrl: '/games/foosball/screenshots/match.jpg', accentColor: '#f2c94c' },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/foosball/play/index.html', title: 'Foosball' },
    directUrl: '/games/foosball/play/index.html',
  },

  // ── DARTS (Blue Lantern Table Sports) ──────────────────────────────────────
  {
    id: 'darts',
    coverGlyph: '🎯',
    title: 'Darts',
    subtitle: '3D Bristle Dartboard · 501, 301, Cricket & Around the Clock',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Table Sports',
    badge: 'New · 3D',
    engine: 'Plajah Playkit (3D)',
    playersLabel: '1–2 Players · vs Club Regulars',
    duration: '5–15 Min Matches',
    accentGradient: 'from-rose-600/30 via-stone-950/30 to-black',
    accentColor: '#e05b73',
    thumbnailUrl: '/games/darts/screenshots/match.jpg',
    screenshots: [
      { url: '/games/darts/screenshots/match.jpg', caption: 'Open walnut cabinet, sisal board, and live chalkboards at the oche' },
      { url: '/games/darts/screenshots/closeup.jpg', caption: 'Close-up on steel spider wires and tungsten barrels' },
    ],
    description: 'Step to the oche in the Blue Lantern Club. Play 501 Double Out, 301, Cricket, or Around the Clock with true 3D dart ballistics.',
    longDescription: 'A regulation sisal bristle dartboard housed in an open walnut cabinet with live chalkboard doors and a warm brass gallery lamp. Time your breathing sway, pull back and release, follow smart checkout hints, and chase the 180 Club against the Blue Lantern regulars.',
    features: [
      '501 (Double Out & Straight Out), 301, Cricket & Around the Clock',
      'True 3D gravity + drag dart ballistics with spider-wire deflections',
      'Live checkout suggester & animated chalkboard cabinet doors',
      'Earned tungsten barrels & crest flight sets in the Locker',
    ],
    controls: [
      'Mouse / Touch: Aim on board · Pull down and release to throw',
      'Keyboard: Arrows aim · Hold Space for power, release to throw',
      'Gamepad: Left stick aims · Hold A or RT and release to throw',
    ],
    commercial: {
      tagline: 'STEP TO THE OCHE. CHECK OUT IN STYLE.',
      durationSec: 10,
      musicVibe: 'Blue Lantern late-night acoustic',
      scenes: [
        { headline: '501 & CRICKET IN 3D', subline: 'Sisal board, wire bounces & live checkouts', callout: 'BLUE LANTERN CLUB', imageUrl: '/games/darts/screenshots/match.jpg', accentColor: '#e05b73' },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/darts/play/index.html', title: 'Darts' },
    directUrl: '/games/darts/play/index.html',
  },

  // ── AIR HOCKEY (Blue Lantern Table Sports) ─────────────────────────────────
  {
    id: 'air-hockey',
    coverGlyph: '🏒',
    title: 'Air Hockey',
    subtitle: '3D High-Speed Air Hockey in the Blue Lantern Lounge',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Table Sports',
    badge: 'New · 3D',
    engine: 'Plajah Playkit (3D)',
    playersLabel: '1–2 Players · vs Club Regulars',
    duration: '3–8 Min Matches',
    accentGradient: 'from-cyan-500/30 via-indigo-950/30 to-black',
    accentColor: '#38bdf8',
    thumbnailUrl: '/games/air-hockey/screenshots/match.jpg',
    screenshots: [
      { url: '/games/air-hockey/screenshots/match.jpg', caption: 'Perforated ice rink, overhead LED gantry, and reactive rails' },
      { url: '/games/air-hockey/screenshots/broadcast.jpg', caption: 'High-speed bank shot across the Blue Lantern Lounge' },
    ],
    description: 'Silky 1:1 striker control, zero-tunneling slap shots, reactive LED rails, and an overhead LED scoreboard gantry.',
    longDescription: 'Lightning-fast 3D Air Hockey on a perforated clearcoat acrylic rink under the cobalt glow of the Blue Lantern Lounge. Snap clean rail banks, absorb slap shots in the crease, and battle First to 7, First to 11, or 2-Minute Blitz with Sudden Death overtime.',
    features: [
      'Sub-stepped zero-tunneling puck-vs-mallet & rail bank physics',
      'Reactive neon rail strips, impact sparks, and live 3D LED gantry scoreboard',
      'Silky 1:1 mouse/touch striker control + dual-touch 2P tablet play',
      'Earned strikers & rink finishes in the Club Locker',
    ],
    controls: [
      'Mouse / Touch: Direct 1:1 striker glide across your half (dual-touch supported for 2P)',
      'Keyboard: WASD (P1) / Arrows (P2) move striker',
      'Gamepad: Left stick moves striker',
    ],
    commercial: {
      tagline: 'FAST HANDS. CLEAN BANKS. ZERO MERCY.',
      durationSec: 10,
      musicVibe: 'Lounge electro-jazz pulse',
      scenes: [
        { headline: 'LIGHTNING AIR HOCKEY', subline: '1:1 mallet feel & reactive LED rails', callout: 'BLUE LANTERN LOUNGE', imageUrl: '/games/air-hockey/screenshots/match.jpg', accentColor: '#38bdf8' },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/air-hockey/play/index.html', title: 'Air Hockey' },
    directUrl: '/games/air-hockey/play/index.html',
  },

  // ── BOWLING (Blue Lantern Alley Sports) ────────────────────────────────────
  {
    id: 'bowling',
    coverGlyph: '🎳',
    title: 'Bowling',
    subtitle: '3D Boutique 10-Pin Bowling at Blue Lantern Lanes',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Alley Sports',
    badge: 'New · 3D',
    engine: 'Plajah Playkit (3D)',
    playersLabel: '1–2 Players · vs Club Regulars',
    duration: '8–15 Min Matches',
    accentGradient: 'from-amber-500/30 via-stone-950/30 to-black',
    accentColor: '#f59e0b',
    thumbnailUrl: '/games/bowling/screenshots/match.jpg',
    screenshots: [
      { url: '/games/bowling/screenshots/match.jpg', caption: 'Oiled honey-maple boards and backlit Blue Lantern Lanes masking unit' },
      { url: '/games/bowling/screenshots/pins.jpg', caption: 'Cinematic follow-cam into the 1–3 pocket strike' },
    ],
    description: 'Authentic skid-hook-roll lane oil physics, 10-pin rigid scatter, mechanical pinsetter sweeps, and full 10-frame scoring.',
    longDescription: 'Line up your stance on the polished honey-maple boards of Blue Lantern Lanes. Dial in your hook spin so the ball skids smoothly through the oil and snaps hard on the dry backend into the 1–3 pocket. Features full 10-frame scoring, 5-Frame Sprints, Strike Derby, spare-pickup challenges like the 7–10 Split, and swirled urethane balls in the Locker.',
    features: [
      'True skid → hook → roll lane oil transition & 10-pin scatter physics',
      'Full 10-frame official scoring (up to 300), 5-Frame Sprint & Strike Derby',
      'Animated pinsetter sweep bar, backlit overhead scoreboard & follow-cam',
      'Spare pickup challenges (7–10 Split, Bucket, Turkey) & earned ball finishes',
    ],
    controls: [
      'Mouse / Touch: Drag stance & aim · Adjust Hook dial · Flick up or pull & release power meter',
      'Keyboard: A/D stance · Q/E aim · Z/C hook spin · Hold Space to bowl',
      'Gamepad: Left stick stance/aim · Triggers hook · Hold A to bowl',
    ],
    commercial: {
      tagline: 'SKID THE OIL. HOOK THE POCKET.',
      durationSec: 10,
      musicVibe: 'Blue Lantern vintage alley swing',
      scenes: [
        { headline: 'BLUE LANTERN LANES', subline: 'Real lane oil hook & 10-pin scatter', callout: 'ALLEY SPORTS', imageUrl: '/games/bowling/screenshots/match.jpg', accentColor: '#f59e0b' },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/bowling/play/index.html', title: 'Bowling' },
    directUrl: '/games/bowling/play/index.html',
  },

  // ── SKEE BALL (Blue Lantern Alley Sports) ──────────────────────────────────
  {
    id: 'skee-ball',
    coverGlyph: '◎',
    title: 'Skee Ball',
    subtitle: '3D Vintage Mahogany & Brass Alley Roller at the Blue Lantern',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Alley Sports',
    badge: 'New · 3D',
    engine: 'Plajah Playkit (3D)',
    playersLabel: '1–2 Players · vs Club Regulars',
    duration: '3–6 Min Matches',
    accentGradient: 'from-amber-600/30 via-rose-950/30 to-black',
    accentColor: '#f2c94c',
    thumbnailUrl: '/games/skee-ball/screenshots/match.jpg',
    screenshots: [
      { url: '/games/skee-ball/screenshots/match.jpg', caption: 'Mahogany cabinet, curved maple ramp, and brass-rimmed 100 pockets' },
      { url: '/games/skee-ball/screenshots/rings.jpg', caption: 'Close-up on the lit target rings and backlit ticket marquee' },
    ],
    description: 'Flick hardwood balls up the curved maple ramp, rattle the brass target rings, and bank straight into the corner 100-point pockets.',
    longDescription: 'Crafted mahogany, warm cork decking, gleaming brass protective side rails, and glowing concentric pockets from 10 to 50 — plus the daring dual 100-point corners. Play Classic 9-Ball, 60-Second Arcade Blitz, or High-Roller Shootout, earn Golden Club Tickets, and conquer Bank Shot Wizard challenges.',
    features: [
      'True 3D curved ramp launch, parabolic flight, rim rattles & brass rail banks',
      'Classic 9-Ball, 60-Second Blitz & High-Roller 2× 100s modes',
      'Backlit Art Deco score & ticket marquee with glowing ring flashes',
      'Trick-shot challenges (100 Club, Bank Shot Wizard) & earned Locker finishes',
    ],
    controls: [
      'Mouse / Touch: Slide to aim · Flick upward on the lane or pull & release the power meter',
      'Keyboard: A/D position · Q/E aim · Hold Space and release to roll',
      'Gamepad: Left stick aims · Hold A and release to roll',
    ],
    commercial: {
      tagline: 'ROLL THE RAMP. HUNT THE HUNDREDS.',
      durationSec: 10,
      musicVibe: 'Blue Lantern parlor bells & ragtime',
      scenes: [
        { headline: 'VINTAGE SKEE BALL', subline: 'Curved ramp arcs, banks & corner 100s', callout: 'BLUE LANTERN ALLEY', imageUrl: '/games/skee-ball/screenshots/match.jpg', accentColor: '#f2c94c' },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/skee-ball/play/index.html', title: 'Skee Ball' },
    directUrl: '/games/skee-ball/play/index.html',
  },

  // ── RIFT REALM (rhythm shooter, Plajah first-party; bridge config 'rift-realm' in first-party-games) ─────────────────
  {
    id: 'rift-realm',
    worldId: LEGEND_OF_ELOHIM_WORLD_ID,
    title: 'Vesselbound',
    subtitle: 'Very early build · Third-person rhythm shooter · Elderwood Hollow under a nebula and aurora sky',
    category: 'ADVENTURE_3D',
    categoryLabel: 'Shooter · 3D · Very early build',
    badge: 'VERY EARLY BUILD · Plajah Original · Shooter',
    engine: 'Three.js WebGPU · Plajah Vegetation · motion-captured rigs',
    playersLabel: '1 Player',
    duration: 'Domination matches, about 10 minutes',
    accentGradient: 'from-cyan-600/35 via-violet-800/30 to-black',
    accentColor: '#38BDF8',
    thumbnailUrl: '/games/rift-realm/screenshots/key-art.jpg',
    screenshots: [
      { url: '/games/rift-realm/screenshots/key-art.jpg', caption: 'Key art (concept, not gameplay)' },
      { url: '/games/rift-realm/screenshots/elderwood-aurora.jpg', caption: 'In-game: Elderwood Hollow under the nebula and aurora' },
      { url: '/games/rift-realm/screenshots/elderwood-hollow.jpg', caption: 'In-game: the grown forest floor, glowing grass and fungi' },
    ],
    description: 'Banished between worlds, souls fight in forged vessels on a 124 BPM pulse. Shots on the beat hit harder.',
    longDescription: 'Vesselbound is a third-person shooter set in the Rift Realm, where the music sets the pace: firing on the beat builds resonance, which powers the Soul Surge and the Soul-Rend finisher. Elderwood Hollow is the first playable level, a Domination match in a glowing cyber-forest under a nebula and aurora sky. Everything you see is a work in progress, built in the open: the forest, characters, controls and enemies change from build to build, and some things will break.',
    features: [
      'Elderwood Hollow: Domination on three control points in a grown cyber-forest',
      'Rhythm combat: on-beat shots and strikes build resonance',
      'Lock-on targeting you can run and gun with',
      'Three vessels: Aegis Automaton, Void Stalker, Seraph',
    ],
    controls: [
      'Very early build: expect bugs, missing art and big changes between builds',
      'Move: WASD · Fire: right mouse (hold) · Melee / finisher: left mouse or F',
      'Lock-on: middle mouse or Tab · Dash: Shift · Soul Surge: Q · Vessel: 1 / 2 / 3',
      'Controller: RT fire · X melee · LT hold to lock on · Y Soul Surge · B dash',
      'View: V switches 1st / 3rd person · Esc pauses',
    ],
    commercial: {
      tagline: 'FIGHT ON THE PULSE.',
      durationSec: 10,
      musicVibe: 'Dark synth at 124 BPM',
      scenes: [
        { headline: 'ELDERWOOD HOLLOW', subline: 'A glowing forest under a living sky', callout: 'FIRST LEVEL', imageUrl: '/games/rift-realm/screenshots/elderwood-aurora.jpg', accentColor: '#38BDF8' },
        { headline: 'SHOOT ON THE BEAT', subline: 'Resonance builds with every on-beat shot', callout: 'RHYTHM COMBAT', imageUrl: '/games/rift-realm/screenshots/elderwood-hollow.jpg', accentColor: '#A855F7' },
      ],
    },
    achievementTriggers: ['rift_realm_first_blood', 'rift_realm_perfect_resonance', 'rift_realm_soul_surge', 'rift_realm_soul_rend'],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/rift-realm/play/index.html', title: 'Vesselbound' },
    directUrl: '/games/rift-realm/play/index.html',
  },

  // ── LEXICON: THE UNWRITING (adventure template, built in the Game Studio) ──────────────────────
  {
    id: 'lexicon',
    title: 'Lexicon: The Unwriting',
    subtitle: 'Early build · A 3D word and math adventure · Rescue words, save language',
    category: 'ADVENTURE_3D',
    categoryLabel: 'Adventure · Words & Math',
    badge: 'Plajah Original · Early Build',
    engine: 'Three.js · Plajah Game Studio project',
    playersLabel: '1 Player',
    duration: 'About 30 minutes for the first temple',
    accentGradient: 'from-amber-400/30 via-indigo-800/25 to-slate-950',
    accentColor: '#E8C26A',
    thumbnailUrl: '/games/screens/lexicon-cast-lyra.jpg',
    screenshots: [
      { url: '/games/screens/lexicon-cast-lyra.jpg', caption: 'Glossa Hollow · the Scribe meets Lyra the Bard by the Word Well' },
      { url: '/games/screens/lexicon-cast-mira.jpg', caption: 'Elder Mira, the village chronicler, sends you after the stolen words' },
      { url: '/games/screens/lexicon-cast-oren.jpg', caption: 'Oren the Archivist and Pip on the village green' },
      { url: '/games/screens/lexicon-cast-tolo.jpg', caption: 'Tolo the Blacksmith at the forge by the river bridge' },
      { url: '/games/screens/lexicon-cast-night.jpg', caption: 'Night falls, and Bram the Guard keeps watch for the Unwriting' },
    ],
    description: 'Something is unwriting the world. Lock on, strike, then answer what binds each stolen word: a missing letter, a sum, a word’s weight. Every word you save is kept in the Archive.',
    longDescription: 'Lexicon is a 3D adventure in which words are living things and the Unwriting is erasing them, and with them the minds of the people who spoke them. Lock on to the Unwritten, strike until they falter, then answer what binds the word while time slows: restore a missing letter, break a sum, or weigh a word with A = 1 to Z = 26. Saved words return villagers’ voices, open the Cipher Gate, and become songs you type on the Lyre to wake sigils and turn day to night. The first dungeon, the Temple of Numerals, ends in a fight with the Redactor, who can only be hurt by striking the right word. The game is built in the Plajah Game Studio, so its levels and rules are open to edit.',
    features: [
      'Lock-on combat where every rescue is a word or math puzzle',
      'The Lyre: type a saved word to play it as a song (Light, Time, Growing, Rain, Opening)',
      'Glossa Hollow with a day and night cycle, villagers to help and sigils to wake',
      'The Temple of Numerals and the Redactor boss fight',
      'Built from a Game Studio project: levels, markers and rules are editable',
    ],
    controls: [
      'Early build: placeholder art and synth sound, more temples to come',
      'Move: WASD · Camera: mouse or arrows · Strike: J or click · Roll: Space',
      'Lock on: Shift or right mouse (R cycles) · Talk / use: E · Lyre: Q · Archive: Tab · Answer: 1–4',
      'Controller: X strike · B roll · A talk · LT lock on · Y lyre · Back archive · D-pad answers',
    ],
    commercial: {
      tagline: 'SAVE THE WORDS. SAVE THE WORLD.',
      durationSec: 10,
      musicVibe: 'Plucked lyre over a warm pad',
      scenes: [
        { headline: 'THE UNWRITING', subline: 'Words are going blank', callout: 'RESCUE THEM', imageUrl: '/games/screens/lexicon-cast-lyra.jpg', accentColor: '#E8C26A' },
        { headline: 'SAVE THE VILLAGE', subline: 'Twelve villagers need their words back', callout: 'MEET THEM', imageUrl: '/games/screens/lexicon-cast-mira.jpg', accentColor: '#9FB4D9' },
        { headline: 'WHEN NIGHT FALLS', subline: 'The Unwriting walks', callout: 'KEEP WATCH', imageUrl: '/games/screens/lexicon-cast-night.jpg', accentColor: '#E8C26A' },
      ],
    },
    achievementTriggers: ['lexicon_first_word', 'lexicon_ten_words', 'lexicon_villagers', 'lexicon_cipher', 'lexicon_redactor'],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/lexicon/play/index.html', title: 'Lexicon: The Unwriting' },
    directUrl: '/games/lexicon/play/index.html',
  },

  // ── PROJECT FIRSTLIGHT (Plajah Sports 3D football; same game as the Sports page) ─────────────────
  {
    id: 'firstlight',
    worldId: LEGEND_OF_ELOHIM_WORLD_ID,
    title: 'Project Firstlight',
    subtitle: 'Early build · Plajah Sports 3D football · SOL League simulation and Fever Jam arcade',
    category: 'ADVENTURE_3D',
    categoryLabel: 'Plajah Sports · 3D Football',
    badge: 'Plajah Sports · Early Build',
    engine: 'Three.js · rigged players with motion capture',
    playersLabel: '1 Player vs CPU',
    duration: '2, 3 or 5 Minute Quarters',
    accentGradient: 'from-orange-500/30 via-fuchsia-700/25 to-slate-950',
    accentColor: '#FF8C00',
    thumbnailUrl: '/games/screens/firstlight-snap.jpg',
    screenshots: [
      { url: '/games/screens/firstlight-snap.jpg', caption: 'Firstlight Citadel · Aurora at the line with route art showing' },
      { url: '/games/screens/firstlight-menu.jpg', caption: 'Title screen · SOL League simulation, Fever Jam arcade and Blocky Classic' },
      { url: '/games/screens/firstlight-setup.jpg', caption: 'Matchup setup · eight original franchises, skill level and quarter length' },
    ],
    description: 'Original 3D American football: 11-on-11 SOL League simulation or turbo Fever Jam arcade, with eight fictional franchises and four skill levels.',
    longDescription: 'Project Firstlight is Plajah Sports’ football game, set in the SOL League of the Legend of Elohim timeline. Pick a franchise, an opponent and a skill level from Rookie to Elohim Legend, then call audibles, read the route art and throw to your receivers before the rush arrives. Fever Jam turns it into an arcade game with turbo, jukes, spins and hot streaks, and Blocky Classic swaps in retro block players. The stadium creator lets you change the time of day and camera.',
    features: [
      'SOL League simulation: full 11-on-11 games with pre-snap audibles',
      'Fever Jam arcade mode: turbo, juke, 360 spin, truck and hot streaks',
      'Eight original franchises, four skill levels, pro or blocky player models',
      'Stadium creator: Aurora, day, sunset and night lighting, action camera',
    ],
    controls: [
      'Snap / juke: Space · Pass to a receiver: 1–4',
      'Turbo: Shift · Spin: X · Truck: F · Dive: E',
      'Switch defender: Tab · Flip play: Q',
    ],
    commercial: {
      tagline: 'LEARN THE GAME. MAKE YOUR PLAY.',
      durationSec: 12,
      musicVibe: 'Stadium Drums & Brass Hits',
      scenes: [
        { headline: 'READ THE COVERAGE', subline: 'Route art, audibles and four receivers', callout: 'SOL LEAGUE', imageUrl: '/games/screens/firstlight-snap.jpg', accentColor: '#FF8C00' },
        { headline: 'PICK YOUR FRANCHISE', subline: 'Eight original teams, Rookie to Elohim Legend', callout: 'PLAJAH SPORTS', imageUrl: '/games/screens/firstlight-setup.jpg', accentColor: '#D40055' },
        { headline: 'TURN IT UP', subline: 'Fever Jam arcade: turbo, jukes and hot streaks', callout: 'PLAY FIRSTLIGHT', imageUrl: '/games/screens/firstlight-menu.jpg', accentColor: '#00DAF3' },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'firstlight' },
  },

  // ── KITH PARTY GAMES (6 GAMES) ────────────────────────────────────────────
  {
    id: 'kith-circuit',
    commercialVideoUrl: '/games/commercials/kith-circuit.mp4',
    title: 'Kith Racing',
    subtitle: '3D Kart Racing across 6 wild worlds · Drift boosts & Kith Specials',
    category: 'KITH_PARTY',
    categoryLabel: 'Kith Party · 3D Racing',
    badge: '3D Kart Racing',
    engine: 'Three.js 3D Physics',
    playersLabel: '1–2 Local Players + Bots',
    duration: '3 Laps / Sprint',
    accentGradient: 'from-lime-500/25 via-emerald-800/25 to-slate-950',
    accentColor: '#84cc16',
    thumbnailUrl: '/games/screens/kith-racing-tunnel.jpg',
    screenshots: [
      { url: '/games/screens/kith-racing-tunnel.jpg', caption: 'Crestfall Gardens · ring tunnel at 142 km/h' },
      { url: '/games/screens/kith-racing-crestfall.jpg', caption: 'Crestfall Gardens · guardian banners and afterburner' },
      { url: '/games/screens/kith-racing-sprint.jpg', caption: 'Crestfall Gardens · final sprint to the line' },
    ],
    description: 'Six wild 3D courses with jumps, 360° loops, tunnels, bridges, item boxes, 3-tier drift boosts, and Kith Type Specials.',
    longDescription: 'Tear through Prism Parkway, Crestfall Gardens, and Amazonian loops with real kart physics, launch torque, glider segments, and twist-kicker aerial stunts. Powered by Lyria AI note-driven music.',
    features: [
      '6 3D circuits & point-to-point sprint worlds',
      '3-tier drift mini-turbos, rocket starts & glider flight',
      '10 playable Kith characters with unique Type Specials',
      'Local 2-player split-screen + Party Cup tournament mode',
    ],
    controls: [
      'Steer: ← → · Gas: ↑ · Brake/Reverse: ↓',
      'Hop & Drift: Space · Fire Item: Enter · Kith Special: Right Shift',
    ],
    commercial: {
      tagline: 'TRIPLE-TIER DRIFT. 360° LOOPS. PURE KITH CHAOS.',
      durationSec: 10,
      musicVibe: 'Lyria AI High-BPM Kart Synth',
      scenes: [
        {
          headline: '6 WILD 3D RACING WORLDS',
          subline: 'Loops, gliders, shortcuts & rocket starts',
          callout: 'CAPTURED KITH GAMEPLAY',
          accentColor: '#84cc16',
          canvasMode: 'kart',
        },
        {
          headline: 'UNLEASH KITH TYPE SPECIALS',
          subline: 'Charge your meter and blast past the pack',
          callout: '1–2 PLAYERS · PARTY CUP',
          accentColor: '#f97316',
          canvasMode: 'kart',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'kith-party', gameId: 'circuit' },
  },
  {
    id: 'kith-tennis',
    commercialVideoUrl: '/games/commercials/kith-tennis.mp4',
    title: 'Kith Tennis',
    subtitle: '3D Singles & Doubles on 6 scenic courts',
    category: 'KITH_PARTY',
    categoryLabel: 'Kith Party · 3D Sports',
    badge: '3D Tennis',
    engine: 'Three.js 3D Court Engine',
    playersLabel: '1–2 Local Players',
    duration: 'Quick Match / Set',
    accentGradient: 'from-sky-500/25 via-cyan-800/25 to-slate-950',
    accentColor: '#38bdf8',
    thumbnailUrl: '/games/screens/kith-tennis-rally.jpg',
    screenshots: [
      { url: '/games/screens/kith-tennis-rally.jpg', caption: 'Crestfall Garden Court · rally from the baseline' },
      { url: '/games/screens/kith-tennis-serve.jpg', caption: 'Crestfall Garden Court · serve to open the set' },
    ],
    description: 'Singles or doubles on six 3D courts: grass, clay, ice, neon, and basalt. Charge shots, smashes, dives, and Kith Specials.',
    longDescription: 'Real tennis scoring (deuce, tie-breaks, sets) meets arcade Kith energy. Time your toss serve at the apex, charge topspins or slices, and trigger your Kith Special when the rally heats up.',
    features: [
      '6 3D courts with distinct surface physics (Grass, Clay, Ice, Neon, Basalt)',
      'Topspin, Slice, Lob, Drop Shot & Diving Saves',
      'Singles or Doubles with real tennis scoring',
    ],
    controls: [
      'Move: Arrow Keys (P2: WASD)',
      'Topspin: Space · Slice: Enter · Lob: Left Shift · Special: Right Shift',
    ],
    commercial: {
      tagline: 'SERVE. SMASH. DOMINATE SIX 3D COURTS.',
      durationSec: 10,
      musicVibe: 'Upbeat Court Rally Synth',
      scenes: [
        {
          headline: 'SIX 3D COURTS & SURFACES',
          subline: 'From Neon Night Courts to Frozen Glaciers',
          callout: '3D SPORTS GAMEPLAY',
          accentColor: '#38bdf8',
          canvasMode: 'tennis',
        },
        {
          headline: 'CHARGE SHOTS & KITH SPECIALS',
          subline: 'Singles or doubles on one screen',
          callout: 'PLAY KITH TENNIS NOW',
          accentColor: '#22d3ee',
          canvasMode: 'tennis',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'kith-party', gameId: 'tennis' },
  },
  {
    id: 'kith-kombat',
    commercialVideoUrl: '/games/commercials/kith-kombat.mp4',
    title: 'Kart Kombat',
    subtitle: '8-Kart Battle Royale inside a closing storm',
    category: 'KITH_PARTY',
    categoryLabel: 'Kith Party · Battle Royale',
    badge: 'Battle Royale',
    engine: 'Kith Arena Engine',
    playersLabel: '1–2 Players vs AI Pack',
    duration: '3:30 Max',
    accentGradient: 'from-rose-500/30 via-red-900/25 to-slate-950',
    accentColor: '#f43f5e',
    thumbnailUrl: '/games/screens/kart-kombat-arena.jpg',
    screenshots: [
      { url: '/games/screens/kart-kombat-arena.jpg', caption: 'Kombat arena · item crate and the closing storm' },
      { url: '/games/screens/kart-kombat-ramp.jpg', caption: 'Kombat arena · ramp line with three lives left' },
    ],
    description: 'Eight karts, one arena, a closing storm. Loot crates, blast rivals with items and Type Specials, and be the last kart rolling.',
    longDescription: 'Drop into the arena with 3 lives each. Race for gold crates in the center, dodge the shrinking storm ring, and outlast 7 rival karts in high-speed vehicular mayhem.',
    features: [
      '8-kart arena battle royale with shrinking storm circle',
      'Gold center crates with high-tier powerups',
      '3-life survival or KO score victory',
    ],
    controls: [
      'Drive: Arrow Keys (P2: WASD) · Drift: Space / F',
      'Fire Item: Enter / G · Kith Special: Right Shift / H',
    ],
    commercial: {
      tagline: 'EIGHT KARTS ENTER. ONE KART LEAVES.',
      durationSec: 10,
      musicVibe: 'High-Octane Arena Bass',
      scenes: [
        {
          headline: 'LOOT CRATES. DODGE THE STORM.',
          subline: '8-kart vehicular battle royale',
          callout: 'BATTLE ROYALE',
          accentColor: '#f43f5e',
          canvasMode: 'kombat',
        },
        {
          headline: 'BLAST RIVALS WITH SPECIALS',
          subline: 'Three lives. Last kart rolling wins.',
          callout: 'PLAY KART KOMBAT',
          accentColor: '#fb7185',
          canvasMode: 'kombat',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'kith-party', gameId: 'kombat' },
  },
  {
    id: 'kith-crystals',
    commercialVideoUrl: '/games/commercials/kith-crystals.mp4',
    title: 'Crystal Scramble',
    subtitle: '60-second arena dash for sparkling crystals',
    category: 'KITH_PARTY',
    categoryLabel: 'Kith Party · Arena',
    badge: 'Party Arena',
    engine: 'Kith Party 2D/3D',
    playersLabel: '1–2 Local Players',
    duration: '60 Seconds',
    accentGradient: 'from-violet-500/25 via-fuchsia-800/25 to-slate-950',
    accentColor: '#d946ef',
    thumbnailUrl: '/games/screens/crystal-scramble-field.jpg',
    screenshots: [
      { url: '/games/screens/crystal-scramble-field.jpg', caption: 'The Sparkle Commons · crystals and crates' },
      { url: '/games/screens/crystal-scramble-chase.jpg', caption: 'The Sparkle Commons · stealing the lead' },
    ],
    description: 'A pocketful of sparkle. A field full of friendly chaos. Dash to snatch glowing crystals and dodge roaming bumpers.',
    longDescription: 'Pure 60-second arcade adrenaline. Time your invulnerable dash through roaming orange bumpers, steal crystal clusters before rivals, and rack up the highest haul.',
    features: [
      'Fast 60-second party rounds',
      'Invulnerable dash mechanic to outplay bumpers',
      'Shared-screen 2-player local competition',
    ],
    controls: [
      'Move: Arrow Keys · Dash (Protects from bumpers): Space',
    ],
    commercial: {
      tagline: '60 SECONDS. ONE ARENA. GRAB EVERY CRYSTAL.',
      durationSec: 9,
      musicVibe: 'Sparkling Arcade Chiptune',
      scenes: [
        {
          headline: 'DASH THROUGH THE CHAOS',
          subline: 'Snatch glowing crystals in 60-second sprints',
          callout: 'PARTY ARENA',
          accentColor: '#d946ef',
          canvasMode: 'crystals',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'kith-party', gameId: 'crystals' },
  },
  {
    id: 'kith-rhythm',
    commercialVideoUrl: '/games/commercials/kith-rhythm.mp4',
    title: 'Chora’s Beat Garden',
    subtitle: '4-lane flower rhythm party powered by Chora tracks',
    category: 'KITH_PARTY',
    categoryLabel: 'Kith Party · Rhythm',
    badge: 'Rhythm Party',
    engine: 'Chora Beat Sync',
    playersLabel: '1–2 Local Players',
    duration: '45 Seconds / Song',
    accentGradient: 'from-pink-500/25 via-orange-700/25 to-slate-950',
    accentColor: '#f472b6',
    thumbnailUrl: '/games/screens/beat-garden-lanes.jpg',
    screenshots: [
      { url: '/games/screens/beat-garden-lanes.jpg', caption: 'Glowmoss Gallop · 138 BPM flower lanes' },
      { url: '/games/screens/beat-garden-groove.jpg', caption: 'Glowmoss Gallop · Chora keeps the beat' },
    ],
    description: 'Follow the flowers. Find your groove. Make a little noise in Chora’s 4-lane rhythm garden.',
    longDescription: 'Built around Plajah’s Chora music engine, hit the 4 beat lanes as flowers bloom into their target rings. Play solo or head-to-head on one keyboard.',
    features: [
      'Multiple Chora-composed songs & difficulty tiers',
      '1-player and 2-player simultaneous rhythm lanes',
      'Combo multipliers for Perfect timing',
    ],
    controls: [
      'Player 1: Keys 1 2 3 4 (or Arrow Keys / WASD)',
      'Player 2: Keys 7 8 9 0',
    ],
    commercial: {
      tagline: 'FOLLOW THE FLOWERS. RIDE THE CHORA GROOVE.',
      durationSec: 9,
      musicVibe: 'Chora Garden Groove',
      scenes: [
        {
          headline: 'SYNC TO CHORA’S BEAT',
          subline: '4-lane rhythm battles on one keyboard',
          callout: 'RHYTHM PARTY',
          accentColor: '#f472b6',
          canvasMode: 'rhythm',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'kith-party', gameId: 'rhythm' },
  },
  {
    id: 'kith-quest',
    commercialVideoUrl: '/games/commercials/kith-quest.mp4',
    title: 'Kith Quest',
    subtitle: 'Hand-built 2D Action Platformer · 3 Stages + Hollow Warden Boss',
    category: 'KITH_PARTY',
    categoryLabel: 'Kith Party · Platformer',
    badge: '2D Platformer',
    engine: 'Custom 2D Physics & Sim',
    playersLabel: '1 Player Adventure',
    duration: '3 Stages + Boss',
    accentGradient: 'from-indigo-500/25 via-blue-800/25 to-slate-950',
    accentColor: '#60a5fa',
    thumbnailUrl: '/games/screens/kith-quest-forest.jpg',
    screenshots: [
      { url: '/games/screens/kith-quest-forest.jpg', caption: 'Glowmoss Hollow · lantern forest' },
      { url: '/games/screens/kith-quest-run.jpg', caption: 'Glowmoss Hollow · first gap and the brick row' },
    ],
    description: 'Run, roll, glide, wall-jump and bash across three hand-built stages, then face the Hollow Warden at the top of Lanternkeep.',
    longDescription: 'A tight, responsive 2D action-platformer starring the Kith crew. Collect all three Star Seeds per stage, chain wall-jumps and air-glides, and defeat the Hollow Warden.',
    features: [
      '3 hand-built platforming stages + multi-phase boss fight',
      'Glide, dash-bash, roll, and sub-weapon combat',
      'Hidden Star Seeds & speedrun scoring',
    ],
    controls: [
      'Move: Arrows / WASD · Jump / Glide: Space',
      'Lash: X · Dash/Bash: Shift · Roll: ↓ · Sub-weapon: C',
    ],
    commercial: {
      tagline: 'RUN. GLIDE. CONQUER LANTERNKEEP.',
      durationSec: 10,
      musicVibe: 'Quest Chiptune & Orchestral Synth',
      scenes: [
        {
          headline: 'CLIMB TO LANTERNKEEP',
          subline: 'Wall-jump, glide & bash through 3 stages',
          callout: '2D ACTION PLATFORMER',
          accentColor: '#60a5fa',
          canvasMode: 'quest',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: false, liveStream: true, postToFeed: true },
    launch: { type: 'kith-party', gameId: 'quest' },
  },

  // ── KITH PRISM (3D Rotating Block-Rescue Puzzle Game) ──────────────────────
  {
    id: 'kith-prism',
    coverGlyph: '❖',
    title: 'Kith Prism',
    subtitle: '3D Rotating Tower Puzzle · Free Caged Kith, Build Escape Paths & Shield Against the Warden',
    category: 'KITH_PARTY',
    categoryLabel: 'Kith Party · 3D Puzzle',
    badge: 'New · 3D Puzzle',
    engine: 'Three.js WebGPU · 4-Face 3D Prism Engine',
    playersLabel: '1 Player · Campaign, Endless & Zen',
    duration: '8 Worlds + Endless Rescue',
    accentGradient: 'from-cyan-500/30 via-fuchsia-800/30 to-indigo-950',
    accentColor: '#38f2ff',
    thumbnailUrl: '/games/kith-prism/screenshots/rescue.jpg',
    screenshots: [
      { url: '/games/kith-prism/screenshots/rescue.jpg', caption: 'Rotating the 4-face 3D Prism Tower to shatter cages and build Kith escape bridges' },
      { url: '/games/kith-prism/screenshots/shield.jpg', caption: 'Aegis Forcefield Dome blocking the Hollow Warden’s crimson Corruption Sweep' },
    ],
    description: 'Rotate a luminous 4-face 3D crystal tower in space. Shatter energy cages to free enslaved Kith, build block bridges around 3D corners to the Sanctuary Portal, and time Aegis Forcefield domes to block the Warden’s sweep!',
    longDescription: 'Kith Prism reimagines falling-block puzzles in full rotating 3D space. Spin the 4-sided Prism Tower to wrap pieces across all four faces, crack obsidian cages holding all 10 Kith characters, and watch freed Kith autonomously hop, climb, and sprint across the bridges you build toward the Escape Portal. When the Hollow Warden’s crimson Corruption Sweep counts down, drop glowing Aegis Forcefield blocks right in time to shield escaping Kith — or clear a shielded row to unleash a Phase Pulse that freezes the timer! Every Kith you liberate joins your collectible Sanctuary and unlocks a unique companion perk.',
    features: [
      'Rotating 4-face 3D wrap-around Prism Tower with full dynamic camera angles & crystal FX',
      'Free all 10 canonical Kith from obsidian energy cages & collect them in your Sanctuary',
      'Real-time Kith escape AI: build bridges, 1-step stairs & corner paths to the Sanctuary Portal',
      'Timing-driven Aegis Forcefield domes & Phase Pulses that deflect the Hollow Warden’s sweeps',
      '8 hand-crafted Campaign stages across Kith worlds + Endless Rescue + Zen Prism modes',
    ],
    controls: [
      'Move & Wrap Faces: ← → (or A / D) · Rotate Piece: ↑ / W / X · Soft Drop: ↓ / S · Hard Drop: Space',
      'Rotate 3D Tower: Q / E (or drag canvas to peek) · Hold Piece: C / Shift',
      'Activate Aegis Forcefield Shield: F (when charged)',
      'Touch & Gamepad: Full on-screen controls and standard controller support',
    ],
    commercial: {
      tagline: 'SPIN THE PRISM. BUILD THE BRIDGE. FREE THE KITH.',
      durationSec: 12,
      musicVibe: '124 BPM Lydian Crystal Synth',
      scenes: [
        { headline: 'ROTATING 3D PRISM PUZZLE', subline: 'Wrap blocks across all four glowing faces', callout: 'KITH PRISM 3D', imageUrl: '/games/kith-prism/screenshots/rescue.jpg', accentColor: '#38f2ff' },
        { headline: 'SHIELD & LIBERATE THE KITH', subline: 'Time Aegis Forcefield domes to save escaping Kith', callout: 'COLLECT ALL 10 KITH', imageUrl: '/games/kith-prism/screenshots/shield.jpg', accentColor: '#f472b6' },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'iframe', url: '/games/kith-prism/play/index.html', title: 'Kith Prism' },
    directUrl: '/games/kith-prism/play/index.html',
  },

  // ── PARLOR, BOARD & WORD GAMES (5 GAMES) ──────────────────────────────────
  {
    id: 'cyber-ttt',
    commercialVideoUrl: '/games/commercials/cyber-ttt.mp4',
    coverGlyph: '✕ ◯',
    title: 'Cyber Tic Tac Toe',
    subtitle: 'Neon Parlor & Board Strategy · Ranked ELO & Verified Ledger',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Parlor & Board Game',
    badge: 'Ranked · Ledger Verified',
    engine: 'Plajah GamerNet Rules Engine',
    playersLabel: 'vs CPU · 2P Local · Online Ranked',
    duration: '1–3 Min Matches',
    accentGradient: 'from-cyan-500/25 via-fuchsia-600/20 to-slate-950',
    accentColor: '#22d3ee',
    thumbnailUrl: '/games/screens/cyber-ttt-win.jpg',
    screenshots: [
      { url: '/games/screens/cyber-ttt-win.jpg', caption: 'Three in a row on the neon grid · the CPU takes the round' },
      { url: '/games/screens/cyber-ttt-draw.jpg', caption: 'Grid locked · scoreboard tracks wins, draws and losses' },
    ],
    description: 'Classic parlor board strategy supercharged with neon aesthetics, smart CPU AI, same-device 2P, and server-refereed online ranked matches.',
    longDescription: 'Cyber Tic Tac Toe is the flagship parlor board game on Plajah’s decentralized Gamer Network. Every online match is refereed server-side and recorded onto your cryptographic Gamer Ledger, moving your ELO rating and unlocking Plajah Achievements.',
    features: [
      'Server-refereed online ranked matchmaking & ELO rating',
      'Instant Playable Card posting right into the Plajah Social Feed',
      'Direct friend challenges from profiles, chats, or game pages',
      'vs CPU and 2-player same-device couch mode',
    ],
    controls: [
      'Click or Tap any open cell on the 3×3 neon grid',
      '45-second per-move clock in online ranked matches',
    ],
    commercial: {
      tagline: 'EVERY MOVE REFEREED. EVERY WIN ON THE LEDGER.',
      durationSec: 9,
      musicVibe: 'Neon Synthwave Parlor',
      scenes: [
        {
          headline: 'RANKED PARLOR STRATEGY',
          subline: 'Play vs CPU, 2P on one device, or Ranked Online',
          callout: 'GAMER LEDGER VERIFIED',
          accentColor: '#22d3ee',
          canvasMode: 'ttt',
        },
        {
          headline: 'CHALLENGE ANYONE ON PLAJAH',
          subline: 'Drop playable boards straight into your social feed',
          callout: 'PLAY CYBER TTT NOW',
          accentColor: '#e879f9',
          canvasMode: 'ttt',
        },
      ],
    },
    achievementTriggers: ['ttt.first-win', 'ttt.streak-3', 'ttt.wins-10', 'ttt.rating-1400'],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'cyber-ttt' },
  },
  ...TABLE_ENTRIES(),
  {
    id: 'sketch-rush',
    commercialVideoUrl: '/games/commercials/sketch-rush.mp4',
    coverGlyph: '✎',
    title: 'Sketch Rush',
    subtitle: 'Live Drawing & Word-Guessing Party · Streamed to Your Feed',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Drawing & Word Game',
    badge: 'Live Stream Party',
    engine: 'Plajah LiveGames Canvas',
    playersLabel: '1 Host + Unlimited Audience',
    duration: '5–10 Min Rooms',
    accentGradient: 'from-pink-500/25 via-violet-700/25 to-slate-950',
    accentColor: '#ec4899',
    thumbnailUrl: '/games/screens/sketch-rush-guess.jpg',
    screenshots: [
      { url: '/games/screens/sketch-rush-guess.jpg', caption: 'Live drawing streams to every phone · guesses roll in' },
      { url: '/games/screens/sketch-rush-draw.jpg', caption: 'Hints reveal letters as the clock runs down' },
    ],
    description: 'Go live and draw! Your audience guesses the secret word from the stream or right inside their Plajah feed for Gamer Score.',
    longDescription: 'Sketch Rush turns your live stream into an interactive parlor party. Draw on the studio canvas while viewers type guesses in real time—faster guesses earn more points on the Plajah Gamer Ledger.',
    features: [
      'Burns the live drawing board directly into your video stream',
      'Audience joins straight from the Plajah feed—no extra app needed',
      'Earns verified Live Game points toward your Plajah Gamer Score',
    ],
    controls: [
      'Host: Draw with mouse, pen, or touch; pick brush size & color',
      'Players: Type word guesses in the live room or feed card',
    ],
    commercial: {
      tagline: 'YOU DRAW. THE FEED GUESSES. GO LIVE IN SECONDS.',
      durationSec: 9,
      musicVibe: 'Playful Studio Groove',
      scenes: [
        {
          headline: 'DRAW LIVE ON STREAM',
          subline: 'Your audience plays directly from their feed',
          callout: 'LIVE WORD & SKETCH PARTY',
          accentColor: '#ec4899',
          canvasMode: 'sketch',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'live-game', kind: 'sketch' },
  },
  {
    id: 'brain-rush',
    commercialVideoUrl: '/games/commercials/brain-rush.mp4',
    coverGlyph: '?',
    title: 'Brain Rush',
    subtitle: 'Rapid-Fire Live Trivia Parlor · Speed & Accuracy Win',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Parlor Trivia Game',
    badge: 'Live Trivia',
    engine: 'Plajah LiveParty Engine',
    playersLabel: '1 Host + Room / Feed Crowd',
    duration: '5–20 Rounds',
    accentGradient: 'from-sky-500/25 via-indigo-800/25 to-slate-950',
    accentColor: '#0ea5e9',
    thumbnailUrl: '/games/screens/brain-rush-question.jpg',
    screenshots: [
      { url: '/games/screens/brain-rush-question.jpg', caption: 'Rapid-fire trivia played right from the feed' },
      { url: '/games/screens/brain-rush-reveal.jpg', caption: 'Ten questions a round · right and fast wins' },
    ],
    description: 'Rapid-fire trivia for your stream or friend group. Right and fast wins the round and climbs the live room leaderboard.',
    longDescription: 'Host a trivia night in seconds. Pick a question pack, set round timers (8–20s), post to your feed or go live on video, and watch scores update live.',
    features: [
      'Curated question packs with configurable rounds & timers',
      'Feed-native join + live video overlay mode',
      'Verified Gamer Score payouts for top finishers',
    ],
    controls: [
      'Tap or click the right answer before the round clock hits zero',
    ],
    commercial: {
      tagline: 'THINK FAST. LOCK IN. OWN THE LEADERBOARD.',
      durationSec: 9,
      musicVibe: 'Game Show Countdown Pulse',
      scenes: [
        {
          headline: 'RAPID-FIRE TRIVIA NIGHT',
          subline: 'Host for friends or your entire live audience',
          callout: 'LIVE TRIVIA PARLOR',
          accentColor: '#0ea5e9',
          canvasMode: 'trivia',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'live-game', kind: 'trivia' },
  },
  {
    id: 'crowd-says',
    commercialVideoUrl: '/games/commercials/crowd-says.mp4',
    coverGlyph: '#1',
    title: 'Crowd Says',
    subtitle: 'Word & Survey Party · The Room Makes the Board',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Word & Survey Parlor',
    badge: 'Word Party',
    engine: 'Plajah LiveParty Engine',
    playersLabel: '3+ Players / Live Room',
    duration: '3–10 Rounds',
    accentGradient: 'from-amber-500/25 via-orange-800/25 to-slate-950',
    accentColor: '#f59e0b',
    thumbnailUrl: '/games/screens/crowd-says-board.jpg',
    screenshots: [
      { url: '/games/screens/crowd-says-board.jpg', caption: 'The crowd’s top answers, ranked live' },
      { url: '/games/screens/crowd-says-answer.jpg', caption: 'Lock in what you think most people said' },
    ],
    description: 'Answer like the crowd! Every player submits a word or phrase—the room’s own answers build the scoring board.',
    longDescription: 'A modern parlor word game where the audience IS the survey. Type the answer you think everyone else will say; matching answers cluster together for massive points.',
    features: [
      'Dynamic word-clustering board built from live player answers',
      'Zero sign-up friction for feed & stream participants',
      'Custom round count & answer timers',
    ],
    controls: [
      'Type your best crowd-pleasing word or phrase before time expires',
    ],
    commercial: {
      tagline: 'READ THE ROOM. MATCH THE CROWD. WIN THE BOARD.',
      durationSec: 9,
      musicVibe: 'Funky Parlor Brass',
      scenes: [
        {
          headline: 'THE ROOM MAKES THE BOARD',
          subline: 'Match the crowd’s words to sweep the round',
          callout: 'WORD & SURVEY PARTY',
          accentColor: '#f59e0b',
          canvasMode: 'crowd',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'live-game', kind: 'crowd' },
  },
  {
    id: 'impostor-night',
    commercialVideoUrl: '/games/commercials/impostor-night.mp4',
    coverGlyph: '◐',
    title: 'Impostor Night',
    subtitle: 'Social Deduction Word Game · Clue, Bluff, Vote',
    category: 'PARLOR_BOARD_WORD',
    categoryLabel: 'Word Deduction Parlor',
    badge: 'Social Deduction',
    engine: 'Plajah LiveParty Engine',
    playersLabel: '4+ Players / Live Stream',
    duration: '2–8 Rounds',
    accentGradient: 'from-emerald-500/25 via-teal-900/25 to-slate-950',
    accentColor: '#10b981',
    thumbnailUrl: '/games/screens/impostor-night-clues.jpg',
    screenshots: [
      { url: '/games/screens/impostor-night-clues.jpg', caption: 'Everyone gets the secret word except the impostor' },
      { url: '/games/screens/impostor-night-vote.jpg', caption: 'One-word clues, then the vote' },
    ],
    description: 'Everyone knows the secret word except the Impostor. Drop a subtle clue, spot the bluff, and vote them out.',
    longDescription: 'A razor-sharp parlor word deduction game. Crew members give one-word clues without giving away the secret word; the Impostor has to blend in or guess the word before getting voted out.',
    features: [
      'Secret word assignment with hidden Impostor role',
      'Timed clue phase, debate, and live room voting',
      'Stream-ready overlay for creators & friend groups',
    ],
    controls: [
      'Submit a 1-word clue during the clue phase, then vote for the suspect',
    ],
    commercial: {
      tagline: 'ONE SECRET WORD. ONE LIAR. TRUST NOBODY.',
      durationSec: 9,
      musicVibe: 'Mystery Synth Tension',
      scenes: [
        {
          headline: 'CLUE. ARGUE. VOTE.',
          subline: 'Everyone knows the word—except one',
          callout: 'SOCIAL DEDUCTION WORD GAME',
          accentColor: '#10b981',
          canvasMode: 'impostor',
        },
      ],
    },
    achievementTriggers: [],
    synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'live-game', kind: 'impostor' },
  },
];

export const getPlajahGameById = (id: string) =>
  PLAJAH_GAMES_CATALOG.find((g) => g.id === id) ?? null;

/** Chess, checkers, dominoes and the partnership card games — server-refereed online on the Gamer Network
 *  (services/gamerNet/games). One compact builder so the six entries stay consistent. */
function TABLE_ENTRIES(): PlajahGameEntry[] {
  const rows: { id: string; title: string; glyph: string; accent: string; players: string; duration: string; blurb: string; features: string[]; controls: string[]; solo?: boolean }[] = [
    { id: 'chess', title: 'Chess', glyph: '♞', accent: '#a5b4fc', players: 'vs CPU · Online Ranked · Invite a Friend', duration: '10–30 Min Matches',
      blurb: 'Full-rules chess refereed by the server: castling, en passant, promotion, checkmate, stalemate, repetition and the 50-move rule.',
      features: ['Server-refereed online ranked matches & ELO', 'Invite a friend with a 6-letter code', 'Practice against the CPU'], controls: ['Tap a piece, then a highlighted square', '90-second per-move clock online'] },
    { id: 'checkers', title: 'Checkers', glyph: '⛀', accent: '#fca5a5', players: 'vs CPU · Online Ranked · Invite a Friend', duration: '5–15 Min Matches',
      blurb: 'American checkers: forced jumps, multi-jumps in one move, kings on the back row.',
      features: ['Forced captures enforced by the referee', 'Multi-jump paths', 'Ranked online & vs CPU'], controls: ['Tap a piece, then each landing square', '60-second per-move clock online'] },
    { id: 'dominoes', title: 'Dominoes', glyph: '🁫', accent: '#fde68a', players: 'vs CPU · Online Ranked · Invite a Friend', duration: '10–20 Min Games',
      blurb: 'Draw dominoes with a double-six set. Go out or block the line; first to 100 wins.',
      features: ['Hidden hands and boneyard — only the server sees them', 'Seeded, replayable deals', 'Ranked online & vs CPU'], controls: ['Tap a tile to play it; pick an end if it fits both', 'Draw when you cannot play'] },
    { id: 'spades', title: 'Spades', glyph: '♠', accent: '#93c5fd', players: 'You + CPU Partner · Online Ranked · vs CPU', duration: '20–40 Min Games',
      blurb: 'Partnership Spades: bids, nil, bags and the 10-bag penalty. First team to 500.',
      features: ['You and a CPU partner against another player and theirs', 'Nil bids and bags', 'Ranked online & vs CPU'], controls: ['Bid with the number row', 'Tap a lit card to play it'] },
    { id: 'euchre', title: 'Euchre', glyph: '♣', accent: '#86efac', players: 'You + CPU Partner · Online Ranked · vs CPU', duration: '15–25 Min Games',
      blurb: 'Euchre with bowers, order-up and stick-the-dealer. First team to 10.',
      features: ['Right and left bowers', 'Stick the dealer', 'Ranked online & vs CPU'], controls: ['Order up, pass or name trump', 'Tap a lit card to play it'] },
    { id: 'bidwhist', title: 'Bid Whist', glyph: '♦', accent: '#f9a8d4', players: 'You + CPU Partner · Online Ranked · vs CPU', duration: '20–40 Min Games',
      blurb: 'Bid Whist the Detroit way: jokers, uptown, downtown and no trump, the kitty and Boston. First team to 7.',
      features: ['Uptown, downtown and no trump (double)', 'Kitty and lay-away', 'Ranked online & vs CPU'], controls: ['Bid books and direction, or pass', 'Lay away 6 cards and name trump when you win the bid'] },
    { id: 'tunk', title: 'Tunk', glyph: '🃏', accent: '#fdba74', players: 'vs CPU · Online Ranked · Invite a Friend', duration: '10–20 Min Games',
      blurb: 'Tunk, the fast rummy: draw, lay spreads, hit any spread on the table, and tunk when your hand is lowest. First to 100.',
      features: ['Spreads, hits, tunking and the lock rule', 'Going out scores double', 'Ranked online & vs CPU'], controls: ['Tap the stock or discard pile to draw, or TUNK', 'Select cards to lay a spread; tap a card then a spread to hit'] },
    { id: 'hearts', title: 'Hearts', glyph: '♥', accent: '#fb7185', players: 'vs CPU · Online Ranked · Invite a Friend', duration: '15–30 Min Games',
      blurb: 'Hearts: pass three cards, dodge every heart and the queen of spades — or shoot the moon. Lowest score when someone hits 100 wins.',
      features: ['Pass left, right, across, hold', 'Shoot the moon', 'Ranked online & vs CPU'], controls: ['Pick 3 cards to pass', 'Tap a lit card to play it'] },
    { id: 'holdem', title: "Texas Hold'em", glyph: '♥', accent: '#fca5a5', players: 'vs CPU · Online Ranked · Invite a Friend', duration: '15–30 Min Games',
      blurb: "Heads-up no-limit Texas Hold'em with play chips only — no real money, nothing to buy. Win all the chips.",
      features: ['Play chips only — no real money', 'Blinds rise every 10 hands', 'Ranked online & vs CPU'], controls: ['Fold, check/call, or bet/raise with the slider', 'Your best hand is shown under your cards'] },
    { id: 'solitaire', title: 'Solitaire', glyph: '🂡', accent: '#a7f3d0', players: 'Solo', duration: '5–15 Min Games', solo: true,
      blurb: 'Classic Klondike solitaire: Draw 1 or Draw 3, tap-to-move, unlimited undo, hints and auto-finish.',
      features: ['Draw 1 or Draw 3', 'Hints and a coach mode', 'Unlimited undo'], controls: ['Tap a card to send it to its best spot', 'Tap the stock to turn cards'] },
    { id: 'blackjack', title: 'Blackjack', glyph: '🂮', accent: '#fde047', players: 'Solo vs the Dealer', duration: '5–20 Min Sessions', solo: true,
      blurb: 'Blackjack against the dealer with play chips only — no real money. 6 decks, dealer stands on 17, blackjack pays 3 to 2.',
      features: ['Play chips only — no real money', 'Double and split', 'Basic-strategy coach'], controls: ['Pick chips and Deal', 'Hit, Stand, Double or Split'] },
  ];
  return rows.map(r => ({
    id: r.id, title: r.title, subtitle: r.solo ? 'Table Classic · Solo · How to Play included' : 'Table Classic · Ranked ELO & Verified Ledger', category: 'PARLOR_BOARD_WORD', categoryLabel: 'Table Classic',
    badge: r.solo ? 'Solo · Learn to Play' : 'Ranked · Ledger Verified', engine: 'Plajah GamerNet Rules Engine', playersLabel: r.players, duration: r.duration,
    accentGradient: 'from-indigo-500/25 via-slate-800/30 to-slate-950', accentColor: r.accent, thumbnailUrl: '', screenshots: [],
    description: r.blurb, longDescription: `${r.blurb} ${r.solo ? 'Your games are kept on your Gamer Ledger.' : `Every online match is refereed on the server and written to your Gamer Ledger, moving your ${r.title} rating.`} Open How to Play for the rules and step-by-step lessons.`,
    features: [...r.features, 'How to Play: rules + interactive lessons'], controls: r.controls,
    commercial: { tagline: 'EVERY MOVE REFEREED. EVERY WIN ON THE LEDGER.', durationSec: 9, musicVibe: 'Parlor Soul', scenes: [{ headline: r.title.toUpperCase(), subline: r.blurb, callout: 'PLAY NOW', accentColor: r.accent }] },
    achievementTriggers: [], synergy: { inviteFriend: true, liveStream: true, postToFeed: true },
    launch: { type: 'table', gameId: r.id }, capturePending: true, coverGlyph: r.glyph,
  }));
}
