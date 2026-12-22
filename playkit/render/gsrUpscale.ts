// Single-pass edge-adaptive upscale for the WebGPU post pipeline, in the spirit of Snapdragon Game Super Resolution 1:
// one pass, 12 taps, a direction-aware Lanczos-2 kernel on edges and plain bilinear on flat pixels, sharpening folded
// into the kernel's negative lobe (no separate sharpen pass). Written for tile-based mobile GPUs (Adreno, Mali,
// Apple), where every extra full-screen pass costs a round trip through memory, and used on every tier that renders
// below the output size.
//
// It is evaluated inside the pass that draws the final image (the pipeline's output quad), so it adds no render
// target and no pass: the input is the internal-resolution texture the rest of the chain already made. FSR 1
// (three's FSR1Node) is two extra output-size passes (EASU then RCAS).
//
// At scale 1, or on low-contrast pixels, it takes the bilinear path (a uniform branch: coherent, so the skipped
// work is not paid).

import * as TSL from 'three/tsl';

// integer texel maths (ivec2 min/max, textureSize into ivec2) that three's TSL typings do not model: typed loosely here
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Fn, If, float, int, ivec2, vec2, vec4, uv, uniform, floor, fract, abs, max, min, clamp, saturate, sqrt, select, mix, textureSize, textureLoad } = TSL as any;

export interface GsrUpscale {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  node: any;
  /** the scene's internal scale (internal / output); at >= 0.995 the pass is a plain copy */
  setScale(scale: number): void;
  /** 0 = Lanczos only, 1 = strongest; default 0.2 */
  setSharpness(s: number): void;
}

/**
 * @param input a texture node at the internal resolution (an rtt(), a pass texture, TRAA's resolve)
 * @param scale the internal scale it was rendered at
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function gsrUpscale(input: any, scale = 1, sharpness = 0.2): GsrUpscale {
  const uScale = uniform(scale);
  const uSharp = uniform(sharpness);
  const inputTex = input.value;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type N = any;

  const node = Fn(() => {
    const isz = ivec2(textureSize(input)).toConst();
    const hi = isz.sub(ivec2(1, 1)).toConst();
    const pp = uv().mul(vec2(isz)).sub(0.5).toConst();
    const fp = floor(pp).toConst();
    const f = fract(pp).toConst();
    const ifp = ivec2(int(fp.x), int(fp.y)).toConst();
    const tap = (dx: number, dy: number): N => textureLoad(inputTex, max(min(ifp.add(ivec2(dx, dy)), hi), ivec2(0, 0)));

    // the 2x2 the bilinear path needs; the other 8 taps only on edges
    const sF = tap(0, 0).toConst(), sG = tap(1, 0).toConst(), sJ = tap(0, 1).toConst(), sK = tap(1, 1).toConst();
    const luma = (s: N): N => s.r.mul(0.5).add(s.g).add(s.b.mul(0.5));
    const fL = luma(sF).toConst(), gL = luma(sG).toConst(), jL = luma(sJ).toConst(), kL = luma(sK).toConst();
    const mn = min(min(fL, gL), min(jL, kL)), mx = max(max(fL, gL), max(jL, kL));
    const out = mix(mix(sF, sG, f.x), mix(sJ, sK, f.x), f.y).toVar();

    // edges only: contrast above 1/16 of the local brightness (HDR-safe: relative, with a floor for near-black)
    If(uScale.lessThan(0.995).and(mx.sub(mn).greaterThan(mx.mul(0.0625).add(0.002))), () => {
      const sB = tap(0, -1), sC = tap(1, -1), sE = tap(-1, 0), sH = tap(2, 0);
      const sI = tap(-1, 1), sL = tap(2, 1), sN = tap(0, 2), sO = tap(1, 2);
      const bL = luma(sB), cL = luma(sC), eL = luma(sE), hL = luma(sH), iL = luma(sI), lL = luma(sL), nL = luma(sN), oL = luma(sO);

      // edge direction and strength from the four bilinear quadrants around the sample point
      const dir = vec2(0).toVar();
      const len = float(0).toVar();
      const edge = (w: N, aL: N, bL2: N, cL2: N, dL: N, eL2: N): void => {
        const dirX = dL.sub(bL2);
        const lenX = max(abs(dL.sub(cL2)), abs(cL2.sub(bL2)));
        const sx = saturate(abs(dirX).div(max(lenX, 1.0 / 65536.0)));
        const dirY = eL2.sub(aL);
        const lenY = max(abs(eL2.sub(cL2)), abs(cL2.sub(aL)));
        const sy = saturate(abs(dirY).div(max(lenY, 1.0 / 65536.0)));
        dir.addAssign(vec2(dirX, dirY).mul(w));
        len.addAssign(sx.mul(sx).add(sy.mul(sy)).mul(w));
      };
      const ix = float(1).sub(f.x), iy = float(1).sub(f.y);
      edge(ix.mul(iy), bL, eL, fL, gL, jL);
      edge(f.x.mul(iy), cL, fL, gL, hL, kL);
      edge(ix.mul(f.y), fL, iL, jL, kL, nL);
      edge(f.x.mul(f.y), gL, jL, kL, lL, oL);

      const d2 = dir.dot(dir);
      const flat = d2.lessThan(1.0 / 32768.0);
      const nd = select(flat, vec2(1, 0), dir.mul(float(1).div(sqrt(max(d2, 1.0 / 32768.0))))).toConst();
      const l = len.mul(0.5).toVar();
      l.mulAssign(l);
      const stretch = nd.dot(nd).div(max(abs(nd.x), abs(nd.y)));
      const len2 = vec2(float(1).add(stretch.sub(1).mul(l)), float(1).sub(l.mul(0.5))).toConst();
      // negative lobe: 0.5 flat, 0.21 on hard edges (FSR's EASU shape); sharpening deepens it on the softer parts, where it reads as detail
      const lob = clamp(mix(float(0.5), float(0.21), l).sub(uSharp.mul(0.14).mul(float(1).sub(l))), 0.21, 0.5).toConst();
      const clp = float(1).div(lob).toConst();

      const acc = vec4(0).toVar();
      const wsum = float(0).toVar();
      const add = (ox: number, oy: number, s: N): void => {
        const o = vec2(ox, oy).sub(f);
        const vx = o.x.mul(nd.x).add(o.y.mul(nd.y)).mul(len2.x);
        const vy = o.x.mul(nd.y).negate().add(o.y.mul(nd.x)).mul(len2.y);
        const dd = min(vx.mul(vx).add(vy.mul(vy)), clp);
        const wB = dd.mul(2.0 / 5.0).sub(1.0);
        const wA = dd.mul(lob).sub(1.0);
        const w = wB.mul(wB).mul(25.0 / 16.0).sub(25.0 / 16.0 - 1.0).mul(wA.mul(wA));
        acc.addAssign(s.mul(w));
        wsum.addAssign(w);
      };
      add(0, -1, sB); add(1, -1, sC);
      add(-1, 0, sE); add(0, 0, sF); add(1, 0, sG); add(2, 0, sH);
      add(-1, 1, sI); add(0, 1, sJ); add(1, 1, sK); add(2, 1, sL);
      add(0, 2, sN); add(1, 2, sO);
      // no ringing past the four nearest texels
      out.assign(clamp(acc.div(max(wsum, 1e-5)), min(min(sF, sG), min(sJ, sK)), max(max(sF, sG), max(sJ, sK))));
    });
    return vec4(out.rgb, 1.0);
  })();

  return {
    node,
    setScale: (s: number) => { uScale.value = s; },
    setSharpness: (s: number) => { uSharp.value = Math.max(0, Math.min(1, s)); },
  };
}
