// Near the player the loose roads and shoulders sink a little, so the soft ground laid over them (tyreGround.ts) can be driven into without the old surface showing.
import * as THREE from 'three/webgpu';
import { distance, float, modelWorldMatrix, positionLocal, smoothstep, vec3, vec4 } from 'three/tsl';
import { frameUniform as uniform } from '../../../../playkit/render/frameUniform';
/* eslint-disable @typescript-eslint/no-explicit-any */
/** player x, z; metres; how much of the soft ground shows */
export const groundCut = uniform(new THREE.Vector4(0, 0, 0, 0));
/** for a mesh that is only moved, never turned or scaled */
export function sinkNear(): any { const at: any = modelWorldMatrix.mul(vec4(positionLocal, 1)).xz, c: any = groundCut; return positionLocal.sub(vec3(0, c.z.mul(c.w).mul(float(1).sub(smoothstep(float(19), float(27), distance(at, c.xy)))), 0)); }
