/**
 * Depth-of-field pass that reads the scene pass's own depth buffer.
 *
 * three's `BokehPass` renders the whole scene a second time with a depth override material just to
 * get depth — on the Opus stage that doubled every draw call. Here the composer's render targets
 * carry a `DepthTexture`, `RenderPass` fills it while drawing the picture, and this pass runs the
 * same `BokehShader` straight from it: same blur, one scene pass.
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { BokehShader } from 'three/examples/jsm/shaders/BokehShader.js';

export class SceneDepthBokehPass extends Pass {
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly material: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;

  constructor(private readonly camera: THREE.PerspectiveCamera, params: { focus: number; aperture: number; maxblur: number }) {
    super();
    const uniforms = THREE.UniformsUtils.clone(BokehShader.uniforms);
    uniforms.focus.value = params.focus;
    uniforms.aperture.value = params.aperture;
    uniforms.maxblur.value = params.maxblur;
    uniforms.aspect.value = camera.aspect;
    uniforms.nearClip.value = camera.near;
    uniforms.farClip.value = camera.far;
    this.uniforms = uniforms;
    this.material = new THREE.ShaderMaterial({
      // DEPTH_PACKING 0: read the raw depth texture (BokehPass's own depth pass packs RGBA)
      defines: { ...BokehShader.defines, DEPTH_PACKING: 0 },
      uniforms,
      vertexShader: BokehShader.vertexShader,
      fragmentShader: BokehShader.fragmentShader,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    this.uniforms.tColor.value = readBuffer.texture;
    this.uniforms.tDepth.value = readBuffer.depthTexture;
    this.uniforms.nearClip.value = this.camera.near;
    this.uniforms.farClip.value = this.camera.far;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
    }
    this.fsQuad.render(renderer);
  }

  setSize(width: number, height: number): void {
    this.uniforms.aspect.value = width / Math.max(1, height);
  }

  dispose(): void {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

/** Composer render target with a depth texture, so `SceneDepthBokehPass` can read the scene depth. */
export function makeDepthComposerTarget(width: number, height: number): THREE.WebGLRenderTarget {
  const depthTexture = new THREE.DepthTexture(width, height);
  depthTexture.type = THREE.UnsignedIntType;
  return new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthTexture });
}
