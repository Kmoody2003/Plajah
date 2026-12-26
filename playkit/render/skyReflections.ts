// playkit/render/skyReflections.ts
//
// A sky photo made into the blurred map reflections and sky light are read from, for `scene.environment`.
//
// three does this by itself, once, inside the first frame that needs it. A game that builds its shaders in the background (each draw skipped until its
// shader is ready) skips exactly those draws, and they never come again: the map stays black and the scene quietly loses its sky light. Found in
// Era Clash 3D, 12-25. Here the shaders are built on the spot for this one job. Call it while loading, outside a frame.
import * as THREE from 'three/webgpu';

export function bakeSkyReflections(renderer: THREE.WebGPURenderer, sky: THREE.Texture): THREE.Texture {
  const pipes = (renderer as unknown as { _pipelines?: Record<string, unknown> })._pipelines, patched = pipes && Object.prototype.hasOwnProperty.call(pipes, 'updateForRender') ? pipes.updateForRender : undefined;
  if (pipes && patched) delete pipes.updateForRender;   // three's own, from its class
  const make = new THREE.PMREMGenerator(renderer);
  try { return make.fromEquirectangular(sky).texture; } finally { make.dispose(); if (pipes && patched) pipes.updateForRender = patched; }
}
