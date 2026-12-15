// The rooms of Plajah Game Studio (docs/game-studio-unified-plan.md §4; memory game_studio_suite_direction).
// Every tool and pipeline used to build Plajah's own games gets a room here, so the Studio is the one
// place games are made. Rooms that aren't built yet are listed honestly, with what they will do and
// which of today's tools they bring in.

export type StudioRoomId = 'world' | 'props' | 'characters' | 'motion' | 'logic' | 'look' | 'story' | 'worlds' | 'test';
export type StudioRoomStatus = 'live' | 'building' | 'planned';

export interface StudioRoom {
  id: StudioRoomId;
  name: string;
  status: StudioRoomStatus;
  /** One line for Simple and one for Pro. */
  door: { simple: string; pro: string };
  /** What you'll be able to do, in the order a person meets it. */
  steps: string[];
  /** Tools from our own pipeline that move into this room. */
  absorbs: string[];
  /** Phase in the plan where it lands. */
  phase: string;
}

export const STUDIO_ROOMS: StudioRoom[] = [
  { id: 'world', name: 'World', status: 'live', phase: 'A, then G',
    door: { simple: 'Build the level: place pieces, move where players start, then press Play.', pro: 'Level editor over the shipping runtime: markers, zones, prefabs, look, undoable ops, play-in-editor.' },
    steps: ['Place pieces from the palette', 'Move spawns, control points and pickups', 'Press Play to try it', 'Coming: rotate/scale handles, scatter brush, paths and tracks, terrain sculpt, play from here'],
    absorbs: ['Game Studio World view', 'Terrain (services/terrain)', 'Vegetation (services/vegetation)'] },
  { id: 'props', name: 'Props', status: 'building', phase: 'E',
    door: { simple: 'Make a prop from a photo, a sketch or a sheet of drawings, or sculpt one yourself.', pro: 'Photo→3D loop with gap report, sheet→many props, sculpt and poly modelling, procedural kits, LODs, baked maps and KTX2 export.' },
    steps: ['Drop a photo, sketch or sheet', 'Check each piece against your art', 'Fix it by sculpting or with a click', 'Send it to the library and place it in a level'],
    absorbs: ['Plajah 3D sculpt (ArgillaStudio)', 'Poly modelling (ModelingRoom)', 'Photo→3D loop (services/gamestudio/photo3d)', 'Sheet→props (buildFromSheet)', 'Organic, vegetation and architecture kits', 'KTX2 packing (ktxPack.py)'] },
  { id: 'characters', name: 'Characters', status: 'building', phase: 'D',
    door: { simple: 'Turn a portrait or turnaround into a rigged, dressed character. This is Character Forge.', pro: 'Character Forge as a room: intake, context, build, fit head/body/armour, paint, score against the art, rig on the 58-joint skeleton.' },
    steps: ['Drop a portrait, turnaround or flat-lay', 'See what the Forge read from it', 'Watch the character build', 'Fit and paint until it matches the art', 'Rig it, add springs and cloth', 'Send it to the library'],
    absorbs: ['Character Forge (scripts/eraclash3d/forge.ts)', 'Mesh re-rig (meshRig)', 'Creature system (services/argilla/creature)', 'Creature rigs (scripts/riftrealm/creatures)', 'Wings and cloth (playkit/character)'] },
  { id: 'motion', name: 'Motion', status: 'building', phase: 'F',
    door: { simple: 'Record a move with your phone camera, or pick one from the library, and try it on a character.', pro: 'Capture (one or two phones), video→clip, CMU library, trim, foot lock, retarget, creature clips from video marks.' },
    steps: ['Record yourself or drop a video', 'Trim the move', 'Try it on any character', 'Save it to the library'],
    absorbs: ['Capture room (components/mocap/CaptureRoom)', 'Mocap pipeline (services/mocap)', 'Video→clip bake (labs/mocap/riftBake)', 'CMU library (fetchMocap)', 'Creature clips (creatures/clips.py)'] },
  { id: 'logic', name: 'Logic', status: 'live', phase: 'G',
    door: { simple: 'Say what happens: "when the player reaches the gate, open the door". No code.', pro: 'Rules as sentences with chips, behaviour cards (patrol, chase, wave spawner), and an optional code view for script behaviours.' },
    steps: ['Pick a moment (when…)', 'Pick what happens (do…)', 'Add behaviours to characters', 'Optional: open the code view'],
    absorbs: ['Rules and RulePlayer (services/gamestudio/rules.ts)', 'Behaviour descriptors (playkit/core/registry)'] },
  { id: 'look', name: 'Look', status: 'building', phase: 'G',
    door: { simple: 'Set the light, the sky and the weather. Brightness is in World today.', pro: 'Exposure and view distance today (World inspector); sky, weather, fog and post grading next.' },
    steps: ['Brightness and view distance (in World now)', 'Coming: sky and time of day', 'Coming: weather and fog', 'Coming: colour grade'],
    absorbs: ['Sky (services/sky)', 'Post grade and lighting presets (playkit/render)'] },
  { id: 'story', name: 'Story', status: 'live', phase: 'live',
    door: { simple: 'Craft and discover your game’s story with Story Intelligence, then choreograph action set pieces with the Stunt & Action Council.', pro: 'Game Story breakdown, live Story Intelligence discovery & beat co-crafting, canon pacing patterns, cross-medium bridge (Fabula / Comics / Worlds), and Stunt & Action Council interactive set-piece programming.' },
    steps: ['Discover story layers directly from your game or paste a script', 'Craft character arcs, choices and cross-medium beats along the way', 'Choreograph interactive fight/action set pieces and program them straight into levels'],
    absorbs: ['Story Intelligence co-creator (services/storyIntel/storyCraft.ts)', 'Game Story breakdown (services/gamestudio/story)', 'Stunt Coordinator & Action Designer Council (services/actionCouncil)'] },
  { id: 'worlds', name: 'Worlds', status: 'building', phase: 'I',
    door: { simple: 'Link your game to a Plajah World: its characters, places and lore come in, and your game\'s events go back.', pro: 'Two-way link with Plajah Worlds: cast, places, lore and timeline in; campaign milestones, live events and store items out.' },
    steps: ['Pick a world', 'Send its characters to Characters', 'Turn its places into levels', 'Your campaign and events show on its timeline'],
    absorbs: ['World hub (services/worldHub)', 'Game Story worldRef fields'] },
  { id: 'test', name: 'Test', status: 'planned', phase: 'later',
    door: { simple: 'Play your game like a player would, and see where people get stuck.', pro: 'Playthrough tutorials, telemetry, Founding Tester builds and publishing.' },
    steps: ['Play it start to finish', 'Write the tutorial steps', 'See where testers quit', 'Publish a test build'],
    absorbs: ['Playthrough coach and telemetry (playkit/playthrough, services/gameTelemetry)'] },
];

export const studioRoom = (id: StudioRoomId): StudioRoom => STUDIO_ROOMS.find(r => r.id === id)!;
