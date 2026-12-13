// Plajah Vegetation — hemi-octahedral impostors with optional dynamic relighting (docs/plajah-vegetation.md §2.3).
//
// A tree is rendered once, on the device, from F×F directions spread over the upper hemisphere (hemi-octahedral mapping
// gives foliage more side views than a full sphere would), into one atlas. Far away it is drawn as a single card that
// faces the camera and shows the baked view closest to the direction it is seen from — tens of thousands of trees for
// the cost of quads.
//
// When `relightable: true`, bakeImpostor() captures a paired delit Albedo+Alpha atlas AND a tree-local World-Normal
// atlas so distant impostor forests track real-time 24h sun direction, golden hour, cool sky shadows, and backlit SSS
// instead of staying frozen at one baked lighting angle.
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, clamp, cos, cross, dot, float, floor, max, min, mix,
  normalWorld, normalize, positionLocal, pow, sin, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Shared live sun & sky uniforms driving relightable distant impostors across a world. */
export const impostorLight = {
  /** Unit vector pointing TOWARD the sun (world space). */
  dir: uniform(new THREE.Vector3(-0.45, 0.72, -0.52).normalize()),
  /** Directional sun linear radiance (color × intensity). */
  sunColor: uniform(new THREE.Color(2.4, 2.25, 1.95)),
  /** Upper sky hemisphere ambient radiance. */
  skyColor: uniform(new THREE.Color(0.55, 0.72, 0.96)),
  /** Ground / canopy bounce lower hemisphere radiance. */
  groundColor: uniform(new THREE.Color(0.18, 0.22, 0.14)),
};

const _impDir = new THREE.Vector3();
const _impTgt = new THREE.Vector3();

/** Sync relightable impostor uniforms from the scene's active DirectionalLight & optional HemisphereLight. */
export function syncImpostorLight(
  sun: THREE.DirectionalLight | null | undefined,
  hemi?: THREE.HemisphereLight | null,
  sunGain = 0.72,
): void {
  if (sun) {
    sun.getWorldPosition(_impDir);
    sun.target.getWorldPosition(_impTgt);
    _impDir.sub(_impTgt);
    if (_impDir.lengthSq() > 1e-6) (impostorLight.dir.value as THREE.Vector3).copy(_impDir).normalize();
    (impostorLight.sunColor.value as THREE.Color).copy(sun.color).multiplyScalar(Math.max(0, sun.intensity * sunGain));
  }
  if (hemi) {
    (impostorLight.skyColor.value as THREE.Color).copy(hemi.color).multiplyScalar(Math.max(0.05, hemi.intensity * 0.65));
    (impostorLight.groundColor.value as THREE.Color).copy(hemi.groundColor).multiplyScalar(Math.max(0.03, hemi.intensity * 0.55));
  }
}

/** Direction on the upper hemisphere for atlas coords (u, v) in [0, 1]. */
export function hemiOctDecode(u: number, v: number, out = new THREE.Vector3()): THREE.Vector3 {
  const x = u * 2 - 1, y = v * 2 - 1;
  const px = (x + y) / 2, pz = (x - y) / 2;
  return out.set(px, 1 - Math.abs(px) - Math.abs(pz), pz).normalize();
}

/** Atlas coords (u, v) in [0, 1] for a direction (y ≥ 0 assumed; below the horizon is clamped to it). */
export function hemiOctEncode(d: THREE.Vector3): [number, number] {
  const y = Math.max(0, d.y), s = Math.abs(d.x) + y + Math.abs(d.z) || 1;
  const px = d.x / s, pz = d.z / s;
  return [(px + pz) * 0.5 + 0.5, (px - pz) * 0.5 + 0.5];
}

export interface ImpostorAtlas {
  texture: THREE.Texture;
  /** Optional paired tree-local normal atlas (RGB = normal * 0.5 + 0.5, A = silhouette alpha) for live sun relighting. */
  normalTexture?: THREE.Texture;
  frames: number;
  /** Bounding sphere of the baked object, in its own units: card half-size and the sphere centre's height. */
  radius: number;
  centerY: number;
  /** The atlas render target (owns the texture; readable for debugging). */
  target: THREE.RenderTarget;
  /** Optional normal atlas render target. */
  normalTarget?: THREE.RenderTarget;
}

/** Build a lightweight world-normal baking material that preserves an original leaf material's alpha cutout. */
function makeNormalBakeMaterial(orig: THREE.Material): THREE.MeshBasicNodeMaterial {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const src = orig as any;
  const m = new THREE.MeshBasicNodeMaterial({
    side: orig.side,
    alphaTest: src.alphaTest ?? 0,
    transparent: false,
  });
  m.colorNode = normalize(normalWorld).mul(0.5).add(0.5);
  if (src.opacityNode) m.opacityNode = src.opacityNode;
  else if (src.map && (src.alphaTest ?? 0) > 0) m.opacityNode = texture(src.map, uv()).a;
  return m;
}

/**
 * Bake a hemi-octahedral impostor atlas for `objects` (meshes in the object's own frame: base at origin, facing +Z).
 * Pass `relightable: true` to bake delit albedo + tree-local normals for dynamic 24h sun & golden-hour relighting.
 */
export async function bakeImpostor(
  renderer: THREE.WebGPURenderer,
  objects: THREE.Object3D[],
  o: { frames?: number; size?: number; environment?: THREE.Texture | null; envIntensity?: number; relightable?: boolean } = {},
): Promise<ImpostorAtlas> {
  const frames = o.frames ?? 6, size = o.size ?? 1024, cell = Math.floor(size / frames);
  const relightable = !!o.relightable;
  const scene = new THREE.Scene();
  const holder = new THREE.Group();
  for (const ob of objects) holder.add(ob);
  scene.add(holder);

  if (relightable) {
    // Delit flat neutral illumination so directional sun shadows aren't frozen into the albedo atlas
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd8dcd4, 1.55));
  } else {
    // lit by the level's own sky when it has one (far trees then match the near ones), else a neutral studio light
    if (o.environment) { scene.environment = o.environment; scene.environmentIntensity = o.envIntensity ?? 1; }
    scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x2a3a30, o.environment ? 0.6 : 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, o.environment ? 1.1 : 1.6); sun.position.set(-4, 10, 6); scene.add(sun);
  }

  const box = new THREE.Box3().setFromObject(holder), sphere = box.getBoundingSphere(new THREE.Sphere());
  const R = sphere.radius, c = sphere.center;
  const cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.01, R * 6);
  const cellRT = new THREE.RenderTarget(cell, cell, { colorSpace: THREE.SRGBColorSpace });
  const atlas = new THREE.RenderTarget(size, size, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });

  const prevTarget = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color() as N) as N, prevAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(atlas); renderer.clear();

  const d = new THREE.Vector3();
  const renderGrid = (dst: THREE.RenderTarget, cellTarget: THREE.RenderTarget) => {
    for (let j = 0; j < frames; j++) for (let i = 0; i < frames; i++) {
      hemiOctDecode(i / (frames - 1), j / (frames - 1), d);
      cam.position.copy(c).addScaledVector(d, R * 3);
      cam.up.set(0, 1, 0);
      if (Math.abs(d.y) > 0.985) cam.up.set(0, 0, -1);
      cam.lookAt(c);
      cam.updateMatrixWorld();
      renderer.setRenderTarget(cellTarget);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.copyTextureToTexture(cellTarget.texture, dst.texture, null, new THREE.Vector2(i * cell, j * cell));
    }
  };

  renderGrid(atlas, cellRT);

  // Optional Pass 2: Bake tree-local world normals (linear color space) for live 24h dynamic relighting
  let normalTarget: THREE.RenderTarget | undefined;
  if (relightable) {
    const nrmCellRT = new THREE.RenderTarget(cell, cell, { colorSpace: THREE.NoColorSpace });
    normalTarget = new THREE.RenderTarget(size, size, { colorSpace: THREE.NoColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    renderer.setRenderTarget(normalTarget); renderer.clear();

    const savedMats: { mesh: THREE.Mesh; mat: THREE.Material | THREE.Material[] }[] = [];
    const tempMats: THREE.Material[] = [];
    holder.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      savedMats.push({ mesh: m, mat: m.material });
      const orig = Array.isArray(m.material) ? m.material[0] : m.material;
      const nMat = makeNormalBakeMaterial(orig);
      tempMats.push(nMat);
      m.material = nMat;
    });

    renderGrid(normalTarget, nrmCellRT);

    for (const s of savedMats) s.mesh.material = s.mat;
    for (const tm of tempMats) tm.dispose();
    nrmCellRT.dispose();
  }

  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClear, prevAlpha);
  cellRT.dispose();
  for (const ob of objects) holder.remove(ob);
  return {
    texture: atlas.texture,
    normalTexture: normalTarget?.texture,
    frames,
    radius: R,
    centerY: c.y,
    target: atlas,
    normalTarget,
  };
}

/**
 * The card material. Instances carry aCenter (world x, y, z, scale) and aYaw; the instance matrices stay identity —
 * the card is built in the vertex stage facing the camera, and the frame for the view direction is chosen per pixel.
 * When `atlas.normalTexture` is present, relights dynamically from `impostorLight` (sun + sky/ground hemi + backlit SSS)!
 */
export function impostorMaterial(
  atlas: ImpostorAtlas,
  o: { alphaTest?: number; brightness?: number; flipV?: boolean; translucency?: number } = {},
): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: false, alphaTest: o.alphaTest ?? 0.35, side: THREE.DoubleSide });
  const F = atlas.frames, R = atlas.radius;
  const c: N = attribute('aCenter', 'vec4'), yaw: N = attribute('aYaw', 'float');
  const center: N = c.xyz.add((vec3 as N)(0, float(atlas.centerY).mul(c.w), 0));
  const view: N = normalize(cameraPosition.sub(center));
  const right: N = normalize(cross(vec3(0, 1, 0), view));
  const up: N = cross(view, right);
  m.positionNode = center.add(right.mul(positionLocal.x.mul(R * 2).mul(c.w))).add(up.mul(positionLocal.y.mul(R * 2).mul(c.w)));
  // view direction in the tree's own frame → hemi-octahedral coords → nearest baked frame
  const cy: N = cos(yaw), sy: N = sin(yaw);
  const lx: N = view.x.mul(cy).sub(view.z.mul(sy)), lz: N = view.x.mul(sy).add(view.z.mul(cy)), ly: N = max(view.y, float(0));
  const s: N = max(lx.abs().add(ly).add(lz.abs()), float(1e-4));
  const px: N = lx.div(s), pz: N = lz.div(s);
  const oct: N = vec2(px.add(pz), px.sub(pz)).mul(0.5).add(0.5);
  const frame: N = min(max(floor(oct.mul(F - 1).add(0.5)), vec2(0, 0)), vec2(F - 1, F - 1));
  const local: N = o.flipV ? vec2(uv().x, float(1).sub(uv().y)) : uv();
  const sampleUv: N = frame.add(local).div(F);
  const a: N = texture(atlas.texture, sampleUv);

  if (atlas.normalTexture) {
    // Rotate baked tree-local normal into world space by instance yaw (+Y axis)
    const nRaw: N = texture(atlas.normalTexture, sampleUv).rgb.mul(2.0).sub(1.0);
    const nW: N = normalize(vec3(
      nRaw.x.mul(cy).add(nRaw.z.mul(sy)),
      nRaw.y,
      nRaw.z.mul(cy).sub(nRaw.x.mul(sy)),
    ));
    const nDotL: N = clamp(dot(nW, impostorLight.dir).mul(0.75).add(0.25), 0.0, 1.0);
    const hemiMix: N = clamp(nW.y.mul(0.5).add(0.5), 0.0, 1.0);
    const ambient: N = mix(impostorLight.groundColor, impostorLight.skyColor, hemiMix);
    const direct: N = impostorLight.sunColor.mul(nDotL);
    // Subtle backlit rim scattering when looking toward the sun through the canopy edge
    const backRaw: N = clamp(dot(view, impostorLight.dir.negate()), 0.0, 1.0);
    const sss: N = impostorLight.sunColor.mul(pow(backRaw, float(4.0))).mul(o.translucency ?? 0.24).mul(vec3(1.05, 1.2, 0.45));
    m.colorNode = a.rgb.mul(ambient.add(direct).add(sss)).mul(o.brightness ?? 1);
  } else {
    m.colorNode = a.rgb.mul(o.brightness ?? 1);
  }
  m.opacityNode = a.a;
  return m;
}

/** An instanced impostor mesh for `count` placements (fill with setImpostor). */
export function impostorMesh(atlas: ImpostorAtlas, count: number, mat = impostorMaterial(atlas)): THREE.InstancedMesh {
  const g = new THREE.PlaneGeometry(1, 1);
  g.setAttribute('aCenter', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
  g.setAttribute('aYaw', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  const im = new THREE.InstancedMesh(g, mat, count);
  im.frustumCulled = false; im.count = 0;
  const I = new THREE.Matrix4();
  for (let i = 0; i < count; i++) im.setMatrixAt(i, I);
  return im;
}

export function setImpostor(im: THREE.InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, scale: number) {
  const c = im.geometry.getAttribute('aCenter') as THREE.InstancedBufferAttribute, w = im.geometry.getAttribute('aYaw') as THREE.InstancedBufferAttribute;
  c.setXYZW(i, x, y, z, scale); w.setX(i, yaw);
  c.needsUpdate = true; w.needsUpdate = true;
}
