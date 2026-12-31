// playkit/render/cloudShadeTsl.ts
//
// cloudShade.ts on a three.js sun: the light's colour is multiplied by what the clouds let through, so every lit material has it with no change of
// its own. WebGPU only (it is the same WGSL the Plajah renderer runs). Call before the first shader is built.
import * as THREE from 'three/webgpu';
import { positionWorld, renderGroup, uniform, wgslFn } from 'three/tsl';
import { CLOUD_NOISE_WGSL, CLOUD_SHADE_WGSL, packCloudShade, type CloudShadeState } from './cloudShade';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export function shadeSunWithClouds(sun: THREE.DirectionalLight, state: CloudShadeState): void {
  const pack = new Float32Array(8), from = new THREE.Vector3(), to = new THREE.Vector3();
  const a = (uniform(new THREE.Vector4()) as N).setGroup(renderGroup), b = (uniform(new THREE.Vector4()) as N).setGroup(renderGroup);
  const dir = (uniform(new THREE.Vector3(0, 1, 0)) as N).setGroup(renderGroup);
  const colour = (uniform(new THREE.Color()) as N).setGroup(renderGroup).onRenderUpdate((_f: N, self: N) => {
    packCloudShade(state, pack); a.value.fromArray(pack, 0); b.value.fromArray(pack, 4);
    dir.value.copy(from.setFromMatrixPosition(sun.matrixWorld)).sub(to.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
    return self.value.copy(sun.color).multiplyScalar(sun.intensity);
  });
  const shade = (wgslFn as N)(CLOUD_SHADE_WGSL, [(wgslFn as N)(CLOUD_NOISE_WGSL)]);
  sun.userData.cloudShade = state;                                                    // every PJWorld lit by this sun reads it (threeHost.ts)
  (sun as N).colorNode = colour.mul(shade({ p: positionWorld, sun: dir, a, b }));
}
