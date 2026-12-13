// Every named place in Otsu-no-ura, for the map (worldMap.ts) and the gazetteer doc it writes. When a new place is
// built, add it here in the same change, so the map stays a true map of the game.
import { CAMP_SPOTS } from './camps';
import * as THREE from 'three/webgpu';
import type { Place } from './worldMap';
import { CANAL, CHANNEL, HILL, roadX } from './chapter1';
import { OTSU } from './otsu';
import { COAST_DZ, type River } from './river';
import { NAVAL_SPOTS } from './naval';

type V = THREE.Vector3;
export interface PlaceSources {
  beach: V; gate: V; plaza: V; strongbox: V; broker: V;
  boats: { boat: V; pier: V }[];
  magistrate: { gate: V; yard: V };
  otemon: V; forecourt: V;
  hill: { temple: V; templeGate: V; lookout: V; lookoutFoot: V; mother: V };
  landings: { canal: { p: V }[]; channel: { p: V }[] };
  rafts: { p: V }[];
  bridges: { canal: number[]; channel: number[] };
  river: River;
  castle: { castleGate: V; keepDoor: V; yard: V; temple: V; templeGate: V; bellHouse: V; abbot: V; stable: V };
  forest: { ambush: V; bridge: V; scouts: V; camp: V; glade: V };
}

export function cityPlaces(s: PlaceSources): Place[] {
  const P = (id: string, name: string, kind: Place['kind'], x: number, z: number, note?: string, stills?: number[], label = true): Place => ({ id, name, kind, x, z, note, stills, label });
  const hx = (HILL.x0 + HILL.x1) / 2;
  return [
    // districts (big labels)
    P('bay', 'The bay in the fog', 'district', -40, -230 + COAST_DZ, 'The sea beyond the harbour mouth, under a fog that thins only near the shore. Chapter I begins here, in a small boat: three wakō ships to find, board and burn.'),
    P('harbour', "Fisherman's Harbour", 'district', -12, -98 + COAST_DZ, 'The stone quay, three piers, the fish market, the boatyard and the breakwater. The boat lands here after the fight at sea.', [6, 7, 9, 15, 29]),
    P('forest', 'The Forest Road', 'district', -95, -300, 'A quarter mile of dense mixed forest between the harbour and the Outer Wall, the road through it, the river across it.'),
    P('fields', 'Fields before the wall', 'district', -110, -58, 'Open ground between the forest and the Outer Wall.', undefined, true),
    P('merchant', 'Merchant Quarter', 'district', -105, -8, 'Shop streets and the Maze of Alleyways west of the road, between the Outer Wall and the canal.', [3, 5, 12, 17]),
    P('hill', 'Residential Hill', 'district', hx, 82, 'Five stone-walled terraces with stepped lanes, board fences and small houses.', [21, 24, 27]),
    P('samurai', 'Samurai District', 'district', roadX(80), 80, 'Four walled compounds either side of the avenue, behind the Samurai District gate.', [1, 23]),
    P('castle', 'Castle approach', 'district', roadX(140), 145, 'The main gate, the masugata and the forecourt below the castle hill.', [8, 18, 19, 26, 31]),
    P('castleHill', 'Castle on the hill', 'district', 62, 420, "Lord Kageyama's keep (proposed name) on its walled hilltop, 46 m up: the gate, the yard, the empty keep.", [4, 10, 14]),
    // landmarks
    P('beach', 'Beach landing', 'landmark', s.beach.x, s.beach.z, "Where Haru's warband comes ashore.", [15, 29]),
    P('market', 'Grand Marketplace', 'landmark', s.plaza.x, s.plaza.z, 'The square on the road: stalls, the broker, the first fight inside the wall.', [25]),
    P('watchtower', 'Watchtower and bell', 'landmark', roadX(36) + 6, 36, 'The alarm bell where the road meets the canal.', [14]),
    P('strongbox', "Sōbei's shop (proposed)", 'landmark', s.strongbox.x, s.strongbox.z, "The broker's raided shop: The Broker's Strongbox.", [12], false),
    P('magistrate', "Magistrate Kuroda's compound (proposed)", 'landmark', s.magistrate.yard.x, s.magistrate.yard.z, 'Where the seal for the castle gate is given.'),
    P('temple', 'Hill temple and pagoda', 'landmark', s.hill.temple.x, s.hill.temple.z, 'Hall, bell house and five-storey pagoda on the crown of the hill. The children shelter here.', [4, 10]),
    P('lookout', 'Rooftop lookout', 'landmark', s.hill.lookout.x, s.hill.lookout.z, 'A yagura over the roofs (deck 6 m up). Fire from the Roofs is fought here.', [20]),
    P('oyone', "Oyone's house (proposed)", 'landmark', s.hill.mother.x, s.hill.mother.z, 'The mother of the hidden children, at the foot of the hill lanes.', [27], false),
    P('forecourt', 'Forecourt under the keep', 'landmark', s.forecourt.x, s.forecourt.z, 'The last fight.', [19]),
    ...s.boats.map((b, i) => P(`pier${i}`, `Pier ${i + 1}`, 'landmark', b.pier.x, b.pier.z, 'A burning boat to douse (The Burning Boats).', [16, 28], false)),
    P('roadBridge', 'River bridge', 'landmark', s.river.bridge.x, s.river.bridge.z, 'The road crosses the river halfway through the forest on a timber bridge.'),
    P('ambush', 'Forest-road ambush', 'landmark', s.forest.ambush.x, s.forest.ambush.z, 'The Wakō rearguard waits on the road through the trees: the first fight after the harbour.', undefined, false),
    P('bridgeRescue', 'Bridge rescue', 'landmark', s.forest.bridge.x, s.forest.bridge.z, 'Brigands hold Ishida the merchant and his wife (proposed names) at the river bridge. His wife tells of the glade.', undefined, false),
    P('scouts', 'Wakō scouts', 'landmark', s.forest.scouts.x, s.forest.scouts.z, 'Three scouts between the bridge and the fields: the last fight before the Outer Wall.', undefined, false),
    ...CAMP_SPOTS.map((c, k) => P(k ? `camp${k + 1}` : 'camp', k ? `Raiders' camp ${k + 1}` : "Raiders' hidden camp", 'landmark', c.x, c.z, k
      ? 'Another raiders’ camp in the lower forest, west of the road (built when the machine carries more than three; Smoke in the Trees).'
      : 'Smoke in the lower forest, west of the road: guards, tents, a fire pit and a torch rack. Take a torch and burn the tents (Smoke in the Trees: three to five camps by quality tier).')),
    P('glade', "The Archangel's Glade", 'landmark', s.forest.glade.x, s.forest.glade.z, "A hidden shrine of Michael east of the road past the river bridge, found by a lantern trail. Drinking from the spring blesses Haru (+20% damage, healing out of combat) and wakes the Guiding Petals and the map's waypoints. A secret, so it carries no label on the map.", undefined, false),
    P('keep', 'The keep door', 'landmark', s.castle.keepDoor.x, s.castle.keepDoor.z, 'The keep stands empty; the search here starts the end of Act I.'),
    P('horinji', 'Hōrin-ji (proposed)', 'landmark', s.castle.temple.x, s.castle.temple.z, 'Temple on a terrace by the castle road: main hall, bell house, stable. Abbot Ennen and Sōta (proposed).'),
    P('bellhouse', 'Bell house', 'landmark', s.castle.bellHouse.x, s.castle.bellHouse.z, 'Where Sōta is bound.', undefined, false),
    P('stable', 'Temple stable', 'landmark', s.castle.stable.x, s.castle.stable.z, 'The horses for the ride to the mountain (Act II).', [23], false),
    ...NAVAL_SPOTS.raiders.map(([, , wx, wz, , cap], i) => P(`wako${i}`, cap ? "The captain's ship" : `Wakō ship ${i + 1}`, 'landmark', wx, wz + COAST_DZ, 'Heaves to off the harbour mouth to wait out the fog. Board her, kill her crew, set her alight at the mast.', undefined, false)),
    P('portShip', 'The moored ship', 'landmark', NAVAL_SPOTS.port.x, NAVAL_SPOTS.port.z + COAST_DZ, 'The raiders’ ship already in, moored west of the long pier with a gangplank down. Burning her opens the forest road.', undefined, false),
    ...NAVAL_SPOTS.hostages.map(([x, z, , dock], i) => P(`fishers${i}`, `Fishing boat ${i + 1}`, 'landmark', x, z + COAST_DZ, dock ? 'Held at the dock by the quay: The Fishermen’s Boats.' : 'Held out in the fog, the fisherman tied to his mast: The Fishermen’s Boats.', undefined, false)),
    P('mole', 'The breakwater and beacon', 'landmark', -60, -100 + COAST_DZ, 'A rubble-stone mole west of the piers, lanterns along it and a beacon at its head.', undefined, false),
    P('fishMarket', 'Fish market', 'landmark', -1, -56 + COAST_DZ, 'Plank stalls under reed awnings on the beach east of the quay, drying racks behind.', undefined, false),
    P('boatyard', 'Boatyard', 'landmark', 18, -64 + COAST_DZ, 'A hull on keel blocks, ribs standing, planks stacked.', undefined, false),
    P('fireTower', 'Harbour watchtower', 'landmark', -53, -60 + COAST_DZ, 'A fire watchtower with its alarm bell behind the west end of the quay.', undefined, false),
    // gates and walls
    P('outerGate', 'Outer Wall gatehouse', 'gate', s.gate.x, s.gate.z, 'The town gate on the forest road (z −36).', [14]),
    P('waterGate', 'Water gate (mizumon)', 'gate', CHANNEL.x, OTSU.wallZ, 'The channel passes under the Outer Wall: a raft or a swim into town that skips the gatehouse.'),
    P('samuraiGate', 'Samurai District gate', 'gate', roadX(OTSU.samuraiGateZ), OTSU.samuraiGateZ, 'Gate across the avenue at z 50.'),
    P('castleGate', 'Castle hill gate', 'gate', s.castle.castleGate.x, s.castle.castleGate.z, 'A yagura gate where the ridge road reaches the hilltop walls.'),
    P('otemon', 'Ōtemon (main castle gate)', 'gate', s.otemon.x, s.otemon.z, "Barred until the magistrate's seal is shown.", [18, 26, 31]),
    // water
    P('canal', 'The canal', 'water', -140, CANAL.z, `Stone banks and arched bridges along z ${CANAL.z}, about 1.35 m deep: swim or raft.`, [2], true),
    P('channel', 'The channel', 'water', CHANNEL.x, -12, 'South from the canal between the merchant streets to the water gate, where it becomes the river.', undefined, true),
    P('river', 'The river', 'water', -62, -150, 'From the water gate it winds south through the forest to the sea: swim it, or raft from the canal to the sea.', undefined, true),
    ...s.bridges.canal.map((x, i) => P(`cbridge${i}`, `Canal bridge ${i + 1}`, 'water', x, CANAL.z, 'Arched bridge over the canal.', undefined, false)),
    ...s.bridges.channel.map((z, i) => P(`hbridge${i}`, `Channel bridge ${i + 1}`, 'water', CHANNEL.x, z, 'Arched plank bridge over the channel.', undefined, false)),
    // landings and rafts
    ...s.landings.canal.map((l, i) => P(`cland${i}`, `Canal landing ${i + 1}`, 'travel', l.p.x, l.p.z, 'Steps down to a stone stage: climb out here.', undefined, false)),
    ...s.landings.channel.map((l, i) => P(`hland${i}`, `Channel landing ${i + 1}`, 'travel', l.p.x, l.p.z, 'Steps down to a stone stage: climb out here.', undefined, false)),
    ...s.rafts.map((r, i) => P(`raft${i}`, `Raft ${i + 1} (start)`, 'travel', r.p.x, r.p.z, ['Tied up at a canal landing.', 'Tied up at a channel landing.', 'Drawn up in the sea west of the harbour.'][i] ?? 'A log raft.', undefined, false)),
  ];
}

/** The parts of the city plan not built yet (docs/era-clash-3d-city-plan.md), listed under the map. */
export const PLANNED = [
  'West shore: the sea-wall promenade with its lanterns, the long piers and the waterfront street (stills 11, 16, 28, 30).',
  'The castle keep on its moated stone base, the ramparts over the harbour (still 8).',
  'Shop interiors you can step into in the merchant streets.',
  'Canal boats moving on the water; the Petals on the Water escort.',
  'The forest road: watchtowers, more hidden camps, wildlife (docs/era-clash-3d-forest-road.md). Built: the ambush, the bridge rescue, the scouts, three to five raiders’ camps and the shrine of Michael.',
  'Horses at the temple stable (they wait now; riding comes with the horse rig).',
  'Act II (its own area): the valley ride, the mine and Gōzan (proposed), the ascent, the crystal cave, the lava caverns, the crater oasis and Kurenai the Ash Witch (proposed).',
];
