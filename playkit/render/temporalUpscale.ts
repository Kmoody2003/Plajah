// Temporal upscaling for the WebGPU post pipeline: the scene renders at the internal scale with a sub-pixel camera
// jitter that spans one *internal* pixel, and each frame's samples are placed where they really landed in an
// output-resolution history. Over a few frames the history gathers detail the internal resolution alone cannot hold,
// so a 0.6-scale frame resolves close to native on still and slow-moving parts of the image (the FSR 2 / TAAU idea).
//
// Built on three r184's TRAANode (MIT, three.js authors): the same Halton jitter driven from the render pipeline's
// before/after hooks, the same velocity reprojection from the closest-depth texel, disocclusion test, variance
// clipping and flicker reduction. What differs: history and resolve are at the output size; the jitter is sized to
// the internal frame; the current frame is reconstructed per output pixel from the 3x3 internal samples around it,
// each weighted by its distance from the pixel at its *jittered* position; and a new sample's blend weight follows how
// close it landed (a pixel a sample hit squarely takes more of it). Previous depth is kept at the internal size.
//
// At scale 1 it is a jitter-aware TAA. It replaces TRAA in the pipeline when used (one resolve pass at output size).

import { HalfFloatType, Vector2, RenderTarget, RendererUtils, QuadMesh, NodeMaterial, TempNode, NodeUpdateType, Matrix4, DepthTexture, FloatType } from 'three/webgpu';
import * as TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const T = TSL as any;
const { add, float, If, Fn, max, min, exp, floor, texture, uniform, uv, vec2, vec4, ivec2, luminance, convertToTexture, passTexture, velocity, getViewPosition, viewZToPerspectiveDepth, struct, mix, logarithmicDepthToViewZ, viewZToOrthographicDepth } = T;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const _quadMesh = new QuadMesh();
const _size = new Vector2();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _rendererState: any;

function halton(index: number, base: number): number {
  let f = 1, r = 0;
  while (index > 0) { f /= base; r += f * (index % base); index = Math.floor(index / base); }
  return r;
}
const HALTON = Array.from({ length: 32 }, (_, i) => [halton(i + 1, 2), halton(i + 1, 3)]);

export class TemporalUpscaleNode extends TempNode {
  static get type(): string { return 'TemporalUpscaleNode'; }

  beautyNode: N; depthNode: N; velocityNode: N; camera: N;
  depthThreshold = 0.0005;
  edgeDepthDiff = 0.001;
  maxVelocityLength = 128;
  /** internal / output; the pipeline keeps it in step with the scene pass */
  scale = 1;

  /** the camera cut: the next frame starts a new history (the last shot has nothing to add to this one) */
  cut(): void { this._reset.value = 1; }

  private _jitterIndex = 0;
  private _jitter = uniform(new Vector2());           // this frame's jitter, internal pixels
  private _reset = uniform(1);
  private _historyRT = new RenderTarget(1, 1, { depthBuffer: false, type: HalfFloatType });
  private _resolveRT = new RenderTarget(1, 1, { depthBuffer: false, type: HalfFloatType });
  private _prevDepthRT = new RenderTarget(1, 1, { depthBuffer: false, type: HalfFloatType, depthTexture: new DepthTexture(1, 1) });
  private _resolveMaterial = new NodeMaterial();
  private _textureNode: N;
  private _originalProjectionMatrix = new Matrix4();
  private _cameraNearFar = uniform(new Vector2());
  private _cameraWorldMatrix = uniform(new Matrix4());
  private _cameraWorldMatrixInverse = uniform(new Matrix4());
  private _cameraProjectionMatrixInverse = uniform(new Matrix4());
  private _previousCameraWorldMatrix = uniform(new Matrix4());
  private _previousCameraProjectionMatrixInverse = uniform(new Matrix4());
  private _previousDepthNode = texture(new DepthTexture(1, 1));
  private _needsPostProcessingSync = false;
  private _velocity: N = null;

  constructor(beautyNode: N, depthNode: N, velocityNode: N, camera: N) {
    super('vec4');
    this.updateBeforeType = NodeUpdateType.FRAME;
    this.beautyNode = beautyNode;
    this.depthNode = depthNode;
    this.velocityNode = velocityNode;
    this.camera = camera;
    this._historyRT.texture.name = 'TemporalUpscale.history';
    this._resolveRT.texture.name = 'TemporalUpscale.resolve';
    this._resolveMaterial.name = 'TemporalUpscale.resolve';
    this._textureNode = passTexture(this, this._resolveRT.texture);
  }

  getTextureNode(): N { return this._textureNode; }

  /** jitter by one internal pixel: the view offset is given in internal pixels (output size x scale) */
  private setViewOffset(outW: number, outH: number): void {
    this.camera.updateProjectionMatrix();
    this._originalProjectionMatrix.copy(this.camera.projectionMatrix);
    this._velocity?.setProjectionMatrix(this._originalProjectionMatrix);
    const w = Math.max(1, outW * this.scale), h = Math.max(1, outH * this.scale);
    const [jx, jy] = HALTON[this._jitterIndex];
    this._jitter.value.set(jx - 0.5, jy - 0.5);
    this.camera.setViewOffset(w, h, jx - 0.5, jy - 0.5, w, h);
  }

  private clearViewOffset(): void {
    this.camera.clearViewOffset();
    this._velocity?.setProjectionMatrix(null);
    this._jitterIndex = (this._jitterIndex + 1) % (HALTON.length - 1);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  updateBefore(frame: any): undefined {
    const { renderer } = frame;
    this._previousCameraWorldMatrix.value.copy(this._cameraWorldMatrix.value);
    this._previousCameraProjectionMatrixInverse.value.copy(this._cameraProjectionMatrixInverse.value);
    this._cameraNearFar.value.set(this.camera.near, this.camera.far);
    this._cameraWorldMatrix.value.copy(this.camera.matrixWorld);
    this._cameraWorldMatrixInverse.value.copy(this.camera.matrixWorldInverse);
    this._cameraProjectionMatrixInverse.value.copy(this.camera.projectionMatrixInverse);

    const out = renderer.getDrawingBufferSize(_size);
    if (this._needsPostProcessingSync) { this.setViewOffset(out.width, out.height); this._needsPostProcessingSync = false; }

    _rendererState = RendererUtils.resetRendererState(renderer, _rendererState);
    if (this._historyRT.width !== out.width || this._historyRT.height !== out.height) {
      this._historyRT.setSize(out.width, out.height);
      this._resolveRT.setSize(out.width, out.height);
      renderer.initRenderTarget(this._historyRT);
      renderer.initRenderTarget(this._resolveRT);
      this._reset.value = 1;
    }
    renderer.setRenderTarget(this._resolveRT);
    _quadMesh.material = this._resolveMaterial;
    _quadMesh.name = 'TemporalUpscale';
    _quadMesh.render(renderer);
    renderer.setRenderTarget(null);
    renderer.copyTextureToTexture(this._resolveRT.texture, this._historyRT.texture);
    this._reset.value = 0;

    // previous depth at the internal size (the history is at the output size, so it cannot carry it)
    const cur = this.depthNode.value;
    if (cur?.image?.width) {
      const iw = cur.image.width, ih = cur.image.height;
      if (this._prevDepthRT.width !== iw || this._prevDepthRT.height !== ih) {
        this._prevDepthRT.setSize(iw, ih);
        renderer.initRenderTarget(this._prevDepthRT);
        this._reset.value = 1;
      }
      renderer.copyTextureToTexture(cur, this._prevDepthRT.depthTexture);
      this._previousDepthNode.value = this._prevDepthRT.depthTexture;
    }
    RendererUtils.restoreRendererState(renderer, _rendererState);
    return undefined;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setup(builder: any): N {
    const renderPipeline = builder.context.renderPipeline;
    if (renderPipeline) {
      this._needsPostProcessingSync = true;
      renderPipeline.context.onBeforeRenderPipeline = () => {
        const s = builder.renderer.getDrawingBufferSize(_size);
        this.setViewOffset(s.width, s.height);
      };
      renderPipeline.context.onAfterRenderPipeline = () => { this.clearViewOffset(); };
    }
    if (builder.renderer.reversedDepthBuffer === true) this._prevDepthRT.depthTexture!.type = FloatType;
    this._velocity = builder.context.velocity !== undefined ? builder.context.velocity : velocity;

    const toPerspective = (depth: N): N => {
      const { x: near, y: far } = this._cameraNearFar;
      return viewZToPerspectiveDepth(logarithmicDepthToViewZ(depth, near, far), near, far);
    };
    const depthStruct = struct({ closestDepth: 'float', closestPositionTexel: 'vec2', farthestDepth: 'float' });
    const sampleCurrentDepth = Fn(([positionTexel]: N[]) => {
      const closestDepth = float(2).toVar();
      const closestPositionTexel = vec2(0).toVar();
      const farthestDepth = float(-1).toVar();
      for (let x = -1; x <= 1; ++x) {
        for (let y = -1; y <= 1; ++y) {
          const neighbor = positionTexel.add(vec2(x, y)).toVar();
          let depth = this.depthNode.load(neighbor).r;
          if (builder.renderer.reversedDepthBuffer) depth = depth.oneMinus();
          if (builder.renderer.logarithmicDepthBuffer) depth = toPerspective(depth);
          depth = depth.toVar();
          If(depth.lessThan(closestDepth), () => { closestDepth.assign(depth); closestPositionTexel.assign(neighbor); });
          If(depth.greaterThan(farthestDepth), () => { farthestDepth.assign(depth); });
        }
      }
      return depthStruct(closestDepth, closestPositionTexel, farthestDepth);
    });
    const samplePreviousDepth = (u: N): N => {
      let depth = this._previousDepthNode.sample(u).r;
      if (builder.renderer.logarithmicDepthBuffer) depth = toPerspective(depth);
      const positionView = getViewPosition(u, depth, this._previousCameraProjectionMatrixInverse);
      const positionWorld = this._previousCameraWorldMatrix.mul(vec4(positionView, 1)).xyz;
      const viewZ = this._cameraWorldMatrixInverse.mul(vec4(positionWorld, 1)).z;
      return this.camera.isOrthographicCamera
        ? viewZToOrthographicDepth(viewZ, this._cameraNearFar.x, this._cameraNearFar.y)
        : viewZToPerspectiveDepth(viewZ, this._cameraNearFar.x, this._cameraNearFar.y);
    };
    const clipAABB = Fn(([currentColor, historyColor, minColor, maxColor]: N[]) => {
      const pClip = maxColor.rgb.add(minColor.rgb).mul(0.5);
      const eClip = maxColor.rgb.sub(minColor.rgb).mul(0.5).add(1e-7);
      const vClip = historyColor.sub(vec4(pClip, currentColor.a));
      const vUnit = vClip.xyz.div(eClip);
      const absUnit = vUnit.abs();
      const maxUnit = max(absUnit.x, absUnit.y, absUnit.z);
      return maxUnit.greaterThan(1).select(vec4(pClip, currentColor.a).add(vClip.div(maxUnit)), historyColor);
    }).setLayout({ name: 'tupClipAABB', type: 'vec4', inputs: [
      { name: 'currentColor', type: 'vec4' }, { name: 'historyColor', type: 'vec4' }, { name: 'minColor', type: 'vec4' }, { name: 'maxColor', type: 'vec4' },
    ] });
    const flickerReduction = Fn(([currentColor, historyColor, currentWeight]: N[]) => {
      const historyWeight = currentWeight.oneMinus().toVar();
      const cw = currentWeight.toVar();
      const cc = currentColor.mul(float(1).div(max(currentColor.r, currentColor.g, currentColor.b).add(1)));
      const ch = historyColor.mul(float(1).div(max(historyColor.r, historyColor.g, historyColor.b).add(1)));
      cw.mulAssign(float(1).div(luminance(cc.rgb).add(1)));
      historyWeight.mulAssign(float(1).div(luminance(ch.rgb).add(1)));
      return add(currentColor.mul(cw), historyColor.mul(historyWeight)).div(max(cw.add(historyWeight), 0.00001));
    });

    const historyNode = texture(this._historyRT.texture);
    const resolve = Fn(() => {
      const uvNode = uv();
      const inSize = vec2(this.beautyNode.size()).toConst();          // internal size
      const p = uvNode.mul(inSize).toConst();                          // this output pixel's centre, in internal pixels
      const base = floor(p).toConst();
      const hi = inSize.sub(1).toConst();

      const cd = sampleCurrentDepth(base);
      const closestDepth = cd.get('closestDepth');
      const farthestDepth = cd.get('farthestDepth');
      const offsetUV = this.velocityNode.load(cd.get('closestPositionTexel')).xy.mul(vec2(0.5, -0.5));
      const historyUV = uvNode.sub(offsetUV);

      // the current frame at this output pixel: the 3x3 internal samples around it at their jittered positions, a tight Gaussian
      // (sigma ~0.47 internal px, about FSR 2's Lanczos main lobe), plus their mean and variance for the history clip
      const acc = vec4(0).toVar();
      const wsum = float(0).toVar();
      const wmax = float(0).toVar();
      const m1 = vec4(0).toVar();
      const m2 = vec4(0).toVar();
      for (let dy = -1; dy <= 1; ++dy) {
        for (let dx = -1; dx <= 1; ++dx) {
          const t = min(max(base.add(vec2(dx, dy)), vec2(0)), hi);
          const c = this.beautyNode.load(ivec2(t)).max(0);
          const d = t.add(0.5).add(this._jitter).sub(p);
          const w = exp(d.dot(d).mul(-2.26));
          acc.addAssign(c.mul(w));
          wsum.addAssign(w);
          wmax.assign(max(wmax, w));
          m1.addAssign(c);
          m2.addAssign(c.mul(c));
        }
      }
      const current = acc.div(max(wsum, 1e-5)).toConst();

      const previousDepth = samplePreviousDepth(historyUV);
      const isValidUV = historyUV.greaterThanEqual(0).all().and(historyUV.lessThanEqual(1).all());
      const depthDiff = closestDepth.sub(previousDepth);
      const isEdge = farthestDepth.sub(closestDepth).greaterThan(this.edgeDepthDiff);
      const isDisocclusion = depthDiff.greaterThan(this.depthThreshold);
      // Strong disocclusion (e.g. sky or far towers revealed behind a turning skyscraper silhouette) MUST reject history even on silhouette edges -> eliminates building ghosting!
      const isHardDisocclusion = depthDiff.greaterThan(this.depthThreshold * 4.5);
      const hasValidHistory = isValidUV.and(isHardDisocclusion.not()).and(isEdge.or(isDisocclusion.not())).and(this._reset.lessThan(0.5));

      const historyColor = historyNode.sample(historyUV);
      const motionFactor = uvNode.sub(historyUV).mul(inSize).length().div(this.maxVelocityLength).saturate();
      // Smoothly blend more current frame during rapid camera turns (up to 0.80) so skyscrapers never drag ghost trails,
      // while slow pans and straight-line driving stay at 0.06..0.32 for silky temporal anti-aliasing!
      const currentWeight = mix(float(0.06), float(0.30), wmax).add(motionFactor.mul(2.6)).min(0.80).toVar();
      currentWeight.assign(hasValidHistory.select(currentWeight, 1));

      const mean = m1.div(9);
      const gamma = mix(0.5, 1.0, motionFactor.oneMinus().pow2());    // TRAA's range: a looser box let thin lines (cables) ghost in motion
      const sd = m2.div(9).sub(mean.mul(mean)).max(0).sqrt().mul(gamma);
      const clipped = clipAABB(current.clamp(mean.sub(sd), mean.add(sd)), historyColor, mean.sub(sd), mean.add(sd));
      return flickerReduction(current, clipped, currentWeight);
    });
    this._resolveMaterial.colorNode = resolve();
    return this._textureNode;
  }

  dispose(): void {
    this._historyRT.dispose();
    this._resolveRT.dispose();
    this._prevDepthRT.dispose();
    this._resolveMaterial.dispose();
  }
}

/** temporal upscale: beauty at the internal size (with the scene pass's depth and velocity), resolved at the output size */
export const temporalUpscale = (beautyNode: N, depthNode: N, velocityNode: N, camera: N): TemporalUpscaleNode =>
  new TemporalUpscaleNode(convertToTexture(beautyNode), depthNode, velocityNode, camera);
