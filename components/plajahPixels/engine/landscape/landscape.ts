// Quiet Places — real-time landscapes for the Flux renderer (so: Stage, Pixels, Fabula, Chora and exports alike).
//
// The ground is grown and weathered offline by playkit's terrain tools (scripts/landscapes/bake.ts), which also settle
// the sun's shadows and the planting, so a frame only shades what is seen: one fan of ground in front of the camera, a
// sky, a sheet of water with a true reflection, trees as lit cards, and blades of grass near the lens. Everything moves
// by the clock alone, so any moment can be drawn exactly for an export.
import type { SceneInst } from '../core/flux';
import { LANDSCAPES, SKIES, TREES, landscape, sunDir, type Landscape } from './scenes';
import { AIR_FS, AIR_VS, BLADE_FS, BLADE_VS, CLOUD_FS, CLOUD_VS, FLOWER_FS, FLOWER_VS, SKY_FS, SKY_VS, TERRAIN_FS, TERRAIN_VS, TREE_FS, TREE_VS, WATER_FS, WATER_VS } from './glsl';

const DIR = '/visualizers/landscapes/', CARD = { fir: 1.233, spruce: 1.244, birch: 1.132, oak: 1.574 };
const cl = (v: number, a = 0, b = 1) => v < a ? a : v > b ? b : v, ss = (a: number, b: number, v: number) => { const t = cl((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Let the page draw. */
const rest = () => new Promise<void>(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); typeof requestAnimationFrame === 'function' && !document.hidden ? requestAnimationFrame(() => c.port2.postMessage(0)) : c.port2.postMessage(0); });
const rand = (s: number) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

interface Grid { x0: number; d0: number; size: number; n: number; lo: number; st: number; h: Float32Array }
const at = (g: Grid, x: number, d: number) => { const n = g.n, k = (n - 1) / g.size, fx = cl((x - g.x0) * k, 0, n - 1.0001), fd = cl((d - g.d0) * k, 0, n - 1.0001), i = Math.floor(fx), j = Math.floor(fd), u = fx - i, v = fd - j, q = i + j * n, h = g.h; return (h[q] * (1 - u) + h[q + 1] * u) * (1 - v) + (h[q + n] * (1 - u) + h[q + n + 1] * u) * v; };
interface Ground { far: Grid; near: Grid; trees: Float32Array }
async function loadGround(id: string): Promise<Ground> {
  const r = await fetch(`${DIR}${id}.bin`); if (!r.ok || !r.body) throw new Error(`landscape ${id}: ${r.status}`);
  const buf = new Uint8Array(await r.arrayBuffer()), raw = buf[0] === 0x1f && buf[1] === 0x8b ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : buf.buffer;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 0, 512))); let off = 512;
  const grid = async (g: Omit<Grid, 'h'>): Promise<Grid> => { const m = g.n * g.n, by = new Uint8Array(raw, off, m * 2), h = new Float32Array(m); off += m * 2; for (let j = 0, k = 0; j < g.n; j++) { if (!(j & 127)) await rest(); let v = 0; for (let i = 0; i < g.n; i++, k++) { v = (v + by[k] + (by[m + k] << 8)) & 65535; h[k] = g.lo + v * g.st; } } return { ...g, h }; };
  const far = await grid(head.far), near = await grid(head.near); return { far, near, trees: new Float32Array(raw.slice(off, off + head.trees * 20)) };
}
export function groundAt(g: Ground, x: number, d: number) { const n = g.near, e = Math.max(Math.abs((x - n.x0) / n.size - .5), Math.abs((d - n.d0) / n.size - .5)) * 2; return e < 1 ? at(n, x, d) * (1 - ss(.8, .98, e)) + at(g.far, x, d) * ss(.8, .98, e) : at(g.far, x, d); }

export function buildLandscape(THREE: any, renderer: any, id: string): SceneInst {
  const l = landscape(id), sky = SKIES[l.sky], scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(l.cam.fov, 16 / 9, .15, 20000), junk: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(o: T): T => { junk.push(o); return o; }, v3 = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);
  const sun = sunDir(l), az = l.sun.az * Math.PI / 180, se = sky.el / sky.mag * Math.PI / 180, vis = [Math.sin(az) * Math.cos(se), Math.sin(se), -Math.cos(az) * Math.cos(se)], level = l.water?.level ?? -1e4;
  const blank = keep(new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)); blank.needsUpdate = true;
  const U: Record<string, { value: any }> = {
    tSky: { value: blank }, tNoise: { value: blank }, uSky: { value: new THREE.Vector4(sky.u, 1, sky.turns, az) }, uSky2: { value: new THREE.Vector2(l.skyGain ?? 1, sky.mag) }, uEye: { value: new THREE.Vector3() }, uSun: { value: v3(sun) }, uSunVis: { value: v3(vis) }, uSunCol: { value: v3(l.sun.color) }, uUp: { value: v3(l.ambient.up) }, uDown: { value: v3(l.ambient.down) },
    uHaze: { value: new THREE.Vector3(l.haze.density, 1 / l.haze.height, l.haze.base) }, uHazeCol: { value: v3(l.haze.color ?? [-1, 0, 0]) }, uMist: { value: new THREE.Vector4(l.mist?.base ?? 0, l.mist?.top ?? 1, l.mist?.density ?? 0, l.mist?.patch ?? 0) }, uTime: { value: 0 }, uExpInv: { value: 1 }, uClip: { value: 0 }, uAir: { value: 1 }, uLevel: { value: level },
    tFarA: { value: blank }, tFarB: { value: blank }, tNearA: { value: blank }, tNearB: { value: blank }, uFar: { value: new THREE.Vector3(0, 0, 1) }, uNear: { value: new THREE.Vector3(0, 0, 1) }, tDetA: { value: blank }, tDetB: { value: blank },
  };
  const mat = (vs: string, fs: string, own: Record<string, { value: any }> = {}, o: object = {}) => keep(new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: { ...U, ...own }, side: THREE.DoubleSide, ...o }));
  const add = (geo: any, m: any, order: number) => { const q = new THREE.Mesh(keep(geo), m); q.frustumCulled = false; q.renderOrder = order; q.matrixAutoUpdate = false; scene.add(q); return q; };
  const noReflect: any[] = []; let water: any = null, mirror: any = null, gone = false; const mirrorCam = new THREE.PerspectiveCamera(); mirrorCam.matrixAutoUpdate = false; mirrorCam.matrixWorldAutoUpdate = false;

  const tex = async (file: string, o: { flip?: boolean; repeat?: boolean; mips?: boolean; aniso?: number } = {}) => {
    const b = await (await fetch(DIR + file)).blob(), bmp = await createImageBitmap(b, { imageOrientation: o.flip ? 'flipY' : 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = keep(new THREE.Texture(bmp));
    t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = o.repeat ? (o.flip ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping) : THREE.ClampToEdgeWrapping; t.wrapT = o.repeat && !o.flip ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.generateMipmaps = o.mips !== false; t.minFilter = o.mips === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = o.aniso ?? 1; t.needsUpdate = true;
    if (gone) t.dispose(); else { renderer.initTexture(t); bmp.close(); } return t;
  };

  let floor = 0, g: Ground;
  const build = async () => {
    const kinds = TREES.filter((_, i) => i >= 0), [ground, tSky, fa, fb, na, nb, da, db] = await Promise.all([loadGround(id), tex(`sky-${l.sky}.webp`, { flip: true, repeat: true }), tex(`${id}-far-a.webp`), tex(`${id}-far-b.webp`), tex(`${id}-near-a.webp`), tex(`${id}-near-b.webp`), tex('ground-a.webp', { repeat: true, aniso: 4 }), tex('ground-b.webp', { repeat: true, aniso: 4 }), makeNoise()]);
    if (gone) return; g = ground; floor = groundAt(g, l.cam.x, l.cam.d);
    U.tSky.value = tSky; U.tFarA.value = fa; U.tFarB.value = fb; U.tNearA.value = na; U.tNearB.value = nb; U.tDetA.value = da; U.tDetB.value = db; U.tNoise.value = noiseTex(THREE, keep);
    U.uFar.value.set(g.far.x0, g.far.d0, g.far.size); U.uNear.value.set(g.near.x0, g.near.d0, g.near.size);

    let t0 = performance.now(); const breathe = async () => { if (performance.now() - t0 > 5) { await rest(); t0 = performance.now(); } };
    // the ground: a fan in front of the camera, close rows near the lens and wide ones at the horizon
    const spread = 72 * Math.PI / 180, fan = async (cols: number, rows: number, reach: number, y: ((x: number, d: number) => number) | null, back: number) => {
      const p = new Float32Array((cols + 1) * (rows + 1) * 3), ix = new Uint32Array(cols * rows * 6); let k = 0;
      for (let j = 0; j <= rows; j++) { await breathe(); const r = back * .35 + (reach + back) * (Math.exp(j / rows * 6.2) - 1) / (Math.exp(6.2) - 1); for (let i = 0; i <= cols; i++) { const a = (i / cols * 2 - 1) * spread, x = l.cam.x + Math.sin(a) * r, d = l.cam.d - back + Math.cos(a) * r; p[k++] = x; p[k++] = y ? y(x, d) : level; p[k++] = -d; } }
      k = 0; for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = i + j * (cols + 1), b = a + cols + 1; ix[k++] = a; ix[k++] = b; ix[k++] = a + 1; ix[k++] = a + 1; ix[k++] = b; ix[k++] = b + 1; }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setIndex(new THREE.BufferAttribute(ix, 1)); return geo; };
    const G = l.ground, reach = g.far.size * .93;
    add(await fan(520, 460, reach, (x, d) => groundAt(g, x, d), 24), mat(TERRAIN_VS, TERRAIN_FS, { uGrass: { value: v3(G.grass) }, uDry: { value: v3(G.dry) }, uSoil: { value: v3(G.soil) }, uRock: { value: v3(G.rock) }, uSand: { value: v3(G.sand ?? [0, 0, 0]) }, uRows: { value: v3(G.rows ?? [0, 0, 0]) }, uKind: { value: new THREE.Vector4(G.dunes ? 1 : 0, G.sand && !G.dunes ? 1 : 0, l.blades ? .26 : .6, 0) }, uSnow: { value: new THREE.Vector2(G.snow?.from ?? 0, G.snow?.full ?? 0) } }), 0);
    add(new THREE.SphereGeometry(1, 32, 20), mat(SKY_VS, SKY_FS, { uSkyFx: { value: new THREE.Vector4(l.sky === 'aurora' ? .003 : .014, l.sky === 'aurora' ? .9 : 0, l.sky === 'aurora' ? .5 : 0, l.sky === 'moon' || l.sky === 'aurora' || l.sky === 'overcast' ? 0 : .55) } }, { depthWrite: false }), 1);

    const depth = async (q: Grid, level: number) => { const a = new Uint16Array(q.n * q.n); for (let i = 0; i < a.length; i++) { if (!(i & 32767)) await breathe(); a[i] = THREE.DataUtils.toHalfFloat(cl(level - q.h[i], -400, 400)); } const t = keep(new THREE.DataTexture(a, q.n, q.n, THREE.RedFormat, THREE.HalfFloatType)); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    if (l.clouds) add(await fan(420, 420, reach * 2.6, null, 24), mat(CLOUD_VS, CLOUD_FS, { tDepF: { value: await depth(g.far, l.clouds.level) }, uDeck: { value: new THREE.Vector3(l.clouds.level, l.clouds.billow, l.clouds.size) } }, { transparent: true, depthWrite: true }), 2);
    if (l.water) {
      mirror = keep(new THREE.WebGLRenderTarget(960, 540, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
      water = add(await fan(l.water.sea ? 300 : 90, l.water.sea ? 340 : 120, reach * 2.4, null, 24), mat(WATER_VS, WATER_FS, { tReflect: { value: mirror.texture }, tDepF: { value: await depth(g.far, level) }, tDepN: { value: await depth(g.near, level) }, uDeep: { value: v3(l.water.deep) }, uShallow: { value: v3(l.water.shallow) }, uRes: { value: new THREE.Vector2(1, 1) }, uWave: { value: l.water.wave }, uGlit: { value: l.water.glitter ?? (l.water.sea ? .5 : .1) }, uSea: { value: l.water.sea ? 1 : 0 } }, { transparent: true, depthWrite: true }), 2); noReflect.push(water);
    }
    // the trees, furthest first, so their soft edges lie over what is behind them
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), count = g.trees.length / 5, R = rand(9);
    for (const [ki, name] of kinds.entries()) {
      const mine: number[] = []; for (let i = 0; i < count; i++) if (Math.round(g.trees[i * 5 + 4]) === ki) mine.push(i); if (!mine.length) continue;
      const [tc, tn] = await Promise.all([tex(`tree-${name}-c.webp`, { flip: true, aniso: 2 }), tex(`tree-${name}-n.webp`, { flip: true })]); if (gone) return;
      const T = new Float32Array(mine.length * 4), S = new Float32Array(mine.length * 4); mine.forEach((i, k) => { T.set([g.trees[i * 5], g.trees[i * 5 + 1], -g.trees[i * 5 + 2], g.trees[i * 5 + 3]], k * 4); S.set([Math.floor(R() * 4), R(), R(), R()], k * 4); });
      const geo = new THREE.InstancedBufferGeometry(); geo.index = quad.index; geo.setAttribute('position', quad.getAttribute('position')); geo.setAttribute('aT', new THREE.InstancedBufferAttribute(T, 4)); geo.setAttribute('aS', new THREE.InstancedBufferAttribute(S, 4)); geo.instanceCount = mine.length;
      add(geo, mat(TREE_VS, TREE_FS, { tTree: { value: tc }, tTreeN: { value: tn }, uTint: { value: v3(l.treeTint?.[name] ?? (ki < 2 ? [.62, .74, .72] : [1, 1, 1])) }, uCard: { value: new THREE.Vector4(CARD[name], 0, l.water?.sea ? 1.4 : 1, 0) }, uSnowy: { value: new THREE.Vector2(ki < 2 ? l.snowyTrees ?? 0 : 0, 0) } }, { transparent: true, depthWrite: true }), 3 + ki * .1);
    }
    if (l.blades) {
      const b = l.blades, n = Math.round(b.count * 1.19), T = new Float32Array(n * 4), S = new Float32Array(n * 4), fT: number[] = [], fS: number[] = [], fC: number[] = []; let k = 0; const rows = !!G.rows, wide = Math.round(n * .84);
      for (let tries = 0; k < n && tries < n * 12; tries++) {
        if (!(tries & 1023)) await breathe();
        const r = 1.1 + (rows ? 120 : 85) * Math.pow(R(), 1.55), a = k < wide ? (R() - .5) * 1.75 : (R() < .5 ? -1 : 1) * (.875 + R() * .2); let x = l.cam.x + Math.sin(a) * r; const d = l.cam.d + Math.cos(a) * r - 1.2;
        if (rows) { const w = x + 3 * Math.sin(d * .012); x += (Math.round(w / 2.4) * 2.4 + (R() + R() - 1) * .62) - w; }
        const y = groundAt(g, x, d); if (y < level + (l.water?.sea ? 3.2 : .12)) continue;
        const clump = noiseAt(x * .21, d * .21) * .6 + noiseAt(x * .05 + 9, d * .05) * .4; if (!rows && R() > ss(.22, .56, clump) * 1.1 + .16) continue;
        const tall = b.height * (.55 + .75 * R()) * (rows ? 1 : .5 + clump) * ss(level - .1, level + .9, y); T.set([x, y, -d, tall], k * 4); S.set([R(), R(), R(), R()], k * 4); k++;
        if (b.flowers && R() < (b.share ?? .05)) { const c = b.flowers[Math.floor(noiseAt(x * .09 + 40, d * .09) * 2.2 * b.flowers.length + R() * .8) % b.flowers.length]; fT.push(x + .03, y, -d, tall * (.85 + .3 * R())); fS.push(R(), R(), R(), R()); fC.push(...c); }
      }
      const blade = new THREE.InstancedBufferGeometry(), sg = 4, p: number[] = [], ix: number[] = []; for (let i = 0; i < sg; i++) p.push(-.5, i / sg, 0, .5, i / sg, 0); p.push(0, 1, 0); for (let i = 0; i < sg - 1; i++) { const q = i * 2; ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } ix.push(sg * 2 - 2, sg * 2 - 1, sg * 2);
      blade.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); blade.setIndex(ix); blade.setAttribute('aT', new THREE.InstancedBufferAttribute(T, 4)); blade.setAttribute('aS', new THREE.InstancedBufferAttribute(S, 4)); blade.instanceCount = Math.min(k, wide); sides = far => { blade.instanceCount = far ? k : Math.min(k, wide); };
      noReflect.push(add(blade, mat(BLADE_VS, BLADE_FS, { uBlade: { value: new THREE.Vector4(rows ? .0095 : .0095, rows ? .065 : .085, rows ? 1 : 0, 0) }, uBase: { value: v3(b.base) }, uTip: { value: v3(b.tip) } }), .5));
      if (fT.length) { const f = new THREE.InstancedBufferGeometry(); f.index = quad.index; f.setAttribute('position', new THREE.Float32BufferAttribute([-1, 1, 0, 1, 1, 0, -1, -1, 0, 1, -1, 0], 3)); f.setAttribute('aT', new THREE.InstancedBufferAttribute(new Float32Array(fT), 4)); f.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(fS), 4)); f.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(fC), 3)); f.instanceCount = fT.length / 4; noReflect.push(add(f, mat(FLOWER_VS, FLOWER_FS), .6)); }
    }
    if (l.air) {
      const n = l.air.count, T = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) T[i] = R(); const kind = ['snow', 'motes', 'fireflies', 'petals'].indexOf(l.air.kind), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); geo.setAttribute('aT', new THREE.BufferAttribute(T, 4));
      const m = mat(AIR_VS, AIR_FS, { uAirBox: { value: new THREE.Vector4(...[[26, 14, 26, 1], [14, 5, 14, .4], [26, 3.2, 26, -2.4], [22, 9, 22, 1]][kind]) }, uAirCol: { value: v3(l.air.color) }, uAirKind: { value: kind }, uPx: { value: 1080 } }, { transparent: true, depthWrite: false, blending: kind === 1 || kind === 2 ? THREE.AdditiveBlending : THREE.NormalBlending }), q = new THREE.Points(keep(geo), m); q.frustumCulled = false; q.renderOrder = 9; scene.add(q); noReflect.push(q);
    }
    // Built off the page's thread, for the kind of target the scene is really drawn into: otherwise the first frame builds them all again.
    const aim = keep(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType })), was = renderer.getRenderTarget(); renderer.setRenderTarget(aim); const built = renderer.compileAsync(scene, camera); renderer.setRenderTarget(was); await built; if (gone) return;
    // hand the meshes over a few at a time, so a live show does not feel the load
    const all = [...scene.children]; for (const o of all) o.visible = false; for (const o of all) { o.visible = true; const w = renderer.getRenderTarget(), v = o.visible; renderer.setRenderTarget(aim); renderer.render(scene, camera); renderer.setRenderTarget(w); o.visible = false; void v; await rest(); if (gone) return; } for (const o of all) o.visible = true;
  };

  let yaw = 0, pitch = 0, frame = { fov: l.cam.fov, zoom: 1, lift: 0 }, sides: ((far: boolean) => void) | null = null;   // the grass past the edges of a normal screen, drawn only on wide ones
  const inst: SceneInst = {
    scene, camera, cam: { target: [0, 0, 0], radius: 1, yaw: 0, pitch: 0, fov: l.cam.fov } as SceneInst['cam'], exposure: l.exposure, brightThreshold: .8, grain: .016, bloom: () => l.bloom, vignette: .3,
    ready: null, dispose() { gone = true; junk.forEach(j => j.dispose()); },
    direct(t, _a, spec, aspect) {
      const c = l.cam, s = Math.sin(t * .031), q = Math.sin(t * .021 + 1.1), k = Math.min(1.6, Math.max(.4, spec.distance)), x = c.x + c.drift[0] * s * .5, d = c.d + c.drift[1] * (q * .5 + .5) - (k - 1) * 12; frame = framing(c.fov, aspect); yaw = c.yaw + spec.yaw + s * -1.6 + (c.tall ?? 0) * ss(1.3, .6, aspect); pitch = Math.atan(Math.tan((c.pitch + spec.pitch + Math.sin(t * .043) * .35) * Math.PI / 180) * frame.zoom + frame.lift) * 180 / Math.PI;
      const y = (g ? Math.max(groundAt(g, x, d), level > -1e3 ? level + .15 : -1e9) * .6 + Math.max(floor, level > -1e3 ? level + .15 : -1e9) * .4 : 0) + c.eye; camera.position.set(x, y, -d); camera.rotation.set(pitch * Math.PI / 180, -yaw * Math.PI / 180, Math.sin(t * .037) * .003, 'YXZ');
      camera.fov = frame.fov; sides?.(aspect > 2.1); return true;
    },
    update(t, a, spec) {
      U.uTime.value = t; U.uEye.value.copy(camera.position); U.uExpInv.value = 1 / ((inst.exposure ?? 1) * 1); void spec;
      U.uAir.value = 1 + .22 * cl(a.energy);                         // music opens the light a little, never the scene
    },
    before(w, h) {
      scene.traverse((o: any) => { if (o.material?.uniforms?.uPx) o.material.uniforms.uPx.value = h / Math.tan(camera.fov * Math.PI / 360) * .5; });
      if (!water || !mirror) return; const mw = Math.max(64, Math.round(w / 2)), mh = Math.max(36, Math.round(h / 2)); if (mirror.width !== mw || mirror.height !== mh) mirror.setSize(mw, mh); water.material.uniforms.uRes.value.set(w, h);
      // the scene again from under the surface; drawn unflipped, so the water reads it at its own place on screen
      const back = renderer.getRenderTarget(), eye = U.uEye.value as any, y = eye.y; eye.y = 2 * level - y; U.uClip.value = 1; noReflect.forEach(o => o.visible = false);
      mirrorCam.projectionMatrix.copy(camera.projectionMatrix); mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse); FLIP ??= new THREE.Matrix4(); FLIP.set(1, 0, 0, 0, 0, -1, 0, 2 * level, 0, 0, 1, 0, 0, 0, 0, 1); mirrorCam.matrixWorldInverse.copy(camera.matrixWorldInverse).multiply(FLIP); mirrorCam.matrixWorld.copy(mirrorCam.matrixWorldInverse).invert();
      renderer.setRenderTarget(mirror); renderer.clear(); renderer.render(scene, mirrorCam);
      eye.y = y; U.uClip.value = 0; noReflect.forEach(o => o.visible = true); renderer.setRenderTarget(back);
    },
  };
  let FLIP: any = null;
  inst.ready = build().then(() => { inst.ready = null; });
  return inst;
}
/** How a view made for 16:9 fits another screen. A long LED strip sees at most about 113 degrees across, so the ends do not
 *  stretch; a tall screen opens up and down until it still sees 53 degrees across. `zoom` keeps the horizon at its height;
 *  `lift` lowers it a little on a strip, where the peaks would otherwise be cut off. */
export function framing(fov: number, aspect: number) {
  const own = Math.tan(fov * Math.PI / 360), a = Math.max(.05, aspect || 16 / 9), v = a >= 16 / 9 ? Math.min(own, Math.max(own * 16 / 9, 1.5) / a) : Math.max(own, Math.min(.87, .5 / a));
  return { fov: Math.atan(v) * 360 / Math.PI, zoom: Math.min(1, v / own), lift: Math.max(0, 1 - v / own) * v * .75 };
}
export const landscapeBuilders = () => Object.fromEntries(LANDSCAPES.map((l: Landscape) => [l.id, (T: any, r: any) => buildLandscape(T, r, l.id)]));

// ── noise: four tiling fields in one small picture, made once ──
const NS = 256; let field: Uint8Array | null = null, making: Promise<void> | null = null;
/** A few milliseconds a frame, once for all the landscapes. */
const makeNoise = () => making ??= (async () => {
  const R = rand(77), out = new Uint8Array(NS * NS * 4);
  for (let c = 0; c < 4; c++) {
    const v = new Float32Array(NS * NS); let amp = 1;
    for (let cells = 4 + c; cells <= NS / 2; cells *= 2, amp *= .55) {
      const T = Float32Array.from({ length: cells * cells }, R), a = new Int32Array(NS), a1 = new Int32Array(NS), u = new Float32Array(NS); for (let i = 0; i < NS; i++) { const x = i / NS * cells; a[i] = Math.floor(x); a1[i] = (a[i] + 1) % cells; u[i] = ss(0, 1, x - a[i]); }
      for (let j = 0; j < NS; j++) { const p = a[j] * cells, q = a1[j] * cells, w = u[j]; for (let i = 0; i < NS; i++) { const k = u[i], top = T[a[i] + p] * (1 - k) + T[a1[i] + p] * k, low = T[a[i] + q] * (1 - k) + T[a1[i] + q] * k; v[i + j * NS] += amp * (top * (1 - w) + low * w - .5); } }
      await rest();
    }
    let q = 0; for (const x of v) q += x * x; q = Math.sqrt(q / v.length); for (let i = 0; i < v.length; i++) out[i * 4 + c] = Math.round(cl(.5 + v[i] / q * .16) * 255);
  }
  field = out;
})();
function noiseTex(THREE: any, keep: <T extends { dispose(): void }>(o: T) => T) { const t = keep(new THREE.DataTexture(field!, NS, NS)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; }
function noiseAt(x: number, y: number) { const q = field!, i = ((Math.floor(x * 16) % NS) + NS) % NS, j = ((Math.floor(y * 16) % NS) + NS) % NS; return q[(i + j * NS) * 4] / 255; }
