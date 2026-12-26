// playkit/render/plajahSurface.ts
//
// What a material written in nodes amounts to, said by whoever wrote it, so the Plajah world renderer can draw it without reading its nodes
// (plajahScenery.ts). Kept apart from that file so a game can say it without loading the renderer, and off `userData`, which three copies through JSON.
import type * as THREE from 'three/webgpu';

/** the pictures share one repeat and offset (the first one's); `ormMap` holds occlusion, roughness and metalness in r, g and b */
export interface PlajahSurface { map?: THREE.Texture | null; normalMap?: THREE.Texture | null; normalScale?: number; ormMap?: THREE.Texture | null; aoIntensity?: number; color?: THREE.Color }

const said = new WeakMap<THREE.Material, PlajahSurface>();
/** Say it only of a material whose nodes do nothing more than this. A clone has to be described again. */
export function describeSurface(material: THREE.Material, surface: PlajahSurface): void { said.set(material, surface); }
export function describedSurface(material: THREE.Material): PlajahSurface | undefined { return said.get(material); }
