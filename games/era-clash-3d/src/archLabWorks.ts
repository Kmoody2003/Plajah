// The smaller structures on the bench (arch-lab.html?set=works): x 0 town bridge, 14 storehouse, 26 lanterns, 34 shrine gate, 60 the glade, 90 a camp.
import * as THREE from 'three/webgpu';
import { bridge, kura, toro, torii } from './outworksKit';
import { builtMaterial, WOODS } from './builtSurfaces';
import { weatherBuilding } from './buildingWeather';
import { TownKit } from './townKit';
import { Camps, CAMP_SPOTS } from './camps';
import { Shrine, SHRINE } from './shrine';
import type { Surf } from './sengokuKit';

export function works(surf: Record<Surf, THREE.Material>) {
  const kit = new TownKit(surf, () => 0, true), F = (x: number, z = 0, yaw = 0, y = 0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  bridge(kit.at(F(0, 0, 0, 0.9)), 4.2, 10.6, (u) => 0.55 * Math.cos(Math.PI * u / 10.6), { piers: [-1.6, 1.6], bed: -1.2, foot: -1.4, finials: true });
  kura(kit.at(F(14)), 8, 7, 5.2, { porch: true });
  const paper = new THREE.MeshStandardNodeMaterial({ color: 0xf2d9a8, emissive: 0xffa548, emissiveIntensity: 1.2 });
  toro(kit.at(F(24, 2, 0.4), { wood: paper })); toro(kit.at(F(26, 2, 1.1), { wood: paper }), 1.1);
  torii(kit.at(F(33), { timber: weatherBuilding(builtMaterial('timber', { tint: WOODS.red, rough: 1.25, bump: 0.6 }), 'timber', { silver: 0.08, moss: 0, stain: 0.35 }) }));
  kit.merge(); kit.finish(); const g = new THREE.Group(); g.add(kit.group, kit.relief);
  const sh = new Shrine(() => 0).group; sh.position.set(60 - SHRINE.x, 0.02, -SHRINE.z); g.add(sh);
  const ca = new Camps(() => 0, 1).group; ca.position.set(90 - CAMP_SPOTS[0].x, 0.02, -CAMP_SPOTS[0].z); g.add(ca); return g;
}
