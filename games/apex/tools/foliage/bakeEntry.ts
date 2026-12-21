// games/apex/tools/foliage/bakeEntry.ts
//
// Browser-side WebGL2 hemi-octahedral impostor baker (8×8 = 64 views, 1024×1024).
// Renders each variant's LOD0 with delit flat albedo AND tree-local world normals
// (RGB = n * 0.5 + 0.5, A = silhouette alpha), posting raw PNG blobs to the local
// Node host for RGB edge dilation and manifest persistence.

import * as THREE from 'three';
import { decodeFoliageGeometry } from '../../src/foliage/adapter';
import type { FoliageManifest, FoliageVariantManifest } from '../../src/foliage/types';

function hemiOctDecode(u: number, v: number, out = new THREE.Vector3()): THREE.Vector3 {
  const x = u * 2 - 1;
  const y = v * 2 - 1;
  const px = (x + y) * 0.5;
  const pz = (x - y) * 0.5;
  return out.set(px, 1 - Math.abs(px) - Math.abs(pz), pz).normalize();
}

async function loadTexture(url: string, srgb: boolean, wrap: boolean): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        t.anisotropy = 4;
        resolve(t);
      },
      undefined,
      reject,
    );
  });
}

function makeNormalMaterial(map: THREE.Texture | null, alphaTest: number, side: THREE.Side): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1.0 : 0.0 },
      uAlphaTest: { value: alphaTest },
    },
    vertexShader: /* glsl */ `
      varying vec3 vObjNrm;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vObjNrm = normalize(normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHasMap, uAlphaTest;
      varying vec3 vObjNrm;
      varying vec2 vUv;
      void main() {
        float a = 1.0;
        if (uHasMap > 0.5) {
          a = texture2D(uMap, vUv).a;
          if (a < uAlphaTest) discard;
        }
        vec3 n = normalize(vObjNrm);
        gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
      }
    `,
    side,
  });
}

function makeDelitAlbedoMaterial(map: THREE.Texture, alphaTest: number, side: THREE.Side, applyAo: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uAlphaTest: { value: alphaTest },
      uApplyAo: { value: applyAo ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aCrownAo;
      varying vec2 vUv;
      varying float vAo;
      void main() {
        vUv = uv;
        vAo = aCrownAo;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uAlphaTest, uApplyAo;
      varying vec2 vUv;
      varying float vAo;
      void main() {
        vec4 col = texture2D(uMap, vUv);
        if (col.a < uAlphaTest) discard;
        // Preserve subtle baked crown depth AO in delit albedo so impostor canopy interiors stay dark!
        float ao = uApplyAo > 0.5 ? mix(0.32, 1.0, smoothstep(0.18, 0.96, vAo)) : vAo;
        vec3 lin = col.rgb * ao;
        // Encode linear back to sRGB for PNG storage so WebGL SRGBColorSpace load is exact.
        vec3 srgb = pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2));
        gl_FragColor = vec4(srgb, 1.0);
      }
    `,
    side,
  });
}

async function bakeVariant(
  renderer: THREE.WebGLRenderer,
  v: FoliageVariantManifest,
  frames: number,
  atlasSize: number,
): Promise<{
  id: string;
  frames: number;
  atlasSize: number;
  cellSize: number;
  radius: number;
  centerY: number;
  albedoRgba: Uint8Array;
  normalRgba: Uint8Array;
}> {
  const cell = atlasSize / frames;
  const bin = await (await fetch(`/gen/${v.binaryFile}`)).arrayBuffer();
  const bTex = await loadTexture(`/gen/${v.textures.bark.albedo}`, true, true);
  const lTex = await loadTexture(`/gen/${v.textures.leaves.albedo}`, true, false);

  const bGeo = decodeFoliageGeometry(bin, v.lods[0].bark);
  const lGeo = decodeFoliageGeometry(bin, v.lods[0].leaves);

  const box = new THREE.Box3();
  bGeo.computeBoundingBox();
  lGeo.computeBoundingBox();
  if (bGeo.boundingBox) box.union(bGeo.boundingBox);
  if (lGeo.boundingBox) box.union(lGeo.boundingBox);
  // Tight vertex bounding sphere fills each 128px atlas cell maximally (vs box diagonal slack).
  const c = box.getCenter(new THREE.Vector3());
  let maxR2 = 0;
  for (const g of [bGeo, lGeo]) {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - c.x, dy = pos.getY(i) - c.y, dz = pos.getZ(i) - c.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > maxR2) maxR2 = d2;
    }
  }
  const R = Math.sqrt(maxR2) * 1.03;

  const scene = new THREE.Scene();
  const bMesh = new THREE.Mesh(bGeo);
  const lMesh = new THREE.Mesh(lGeo);
  scene.add(bMesh, lMesh);

  const cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.1, R * 6);
  const rtOpts: THREE.RenderTargetOptions = {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
  };
  const cellRT = new THREE.WebGLRenderTarget(cell, cell, rtOpts);
  const cellPx = new Uint8Array(cell * cell * 4);
  const albedoOut = new Uint8Array(atlasSize * atlasSize * 4);
  const normalOut = new Uint8Array(atlasSize * atlasSize * 4);

  const copyCell = (dst: Uint8Array, fi: number, fj: number): void => {
    renderer.readRenderTargetPixels(cellRT, 0, 0, cell, cell, cellPx);
    // WebGL readRenderTargetPixels row 0 is bottom -> flip Y inside cell to match standard PNG + Three flipY=true!
    for (let y = 0; y < cell; y++) {
      const srcRow = (cell - 1 - y) * cell * 4;
      const dstY = (frames - 1 - fj) * cell + y;
      const dstRow = (dstY * atlasSize + fi * cell) * 4;
      dst.set(cellPx.subarray(srcRow, srcRow + cell * 4), dstRow);
    }
  };

  // Pass 1: Delit albedo + silhouette alpha
  const bAlbMat = makeDelitAlbedoMaterial(bTex, 0.0, THREE.FrontSide, false);
  const lAlbMat = makeDelitAlbedoMaterial(lTex, v.textures.leaves.alphaCutoff ?? 0.38, THREE.DoubleSide, true);
  bMesh.material = bAlbMat;
  lMesh.material = lAlbMat;

  const dir = new THREE.Vector3();
  renderer.setClearColor(0x000000, 0);
  for (let fj = 0; fj < frames; fj++) {
    for (let fi = 0; fi < frames; fi++) {
      hemiOctDecode(fi / (frames - 1), fj / (frames - 1), dir);
      cam.position.copy(c).addScaledVector(dir, R * 3);
      cam.up.set(0, 1, 0);
      if (Math.abs(dir.y) > 0.985) cam.up.set(0, 0, -1);
      cam.lookAt(c);
      cam.updateMatrixWorld();
      renderer.setRenderTarget(cellRT);
      renderer.clear(true, true, true);
      renderer.render(scene, cam);
      copyCell(albedoOut, fi, fj);
    }
  }

  // Pass 2: Tree-local object normals + silhouette alpha
  const bNrmMat = makeNormalMaterial(null, 0.0, THREE.FrontSide);
  const lNrmMat = makeNormalMaterial(lTex, v.textures.leaves.alphaCutoff ?? 0.38, THREE.DoubleSide);
  bMesh.material = bNrmMat;
  lMesh.material = lNrmMat;
  for (let fj = 0; fj < frames; fj++) {
    for (let fi = 0; fi < frames; fi++) {
      hemiOctDecode(fi / (frames - 1), fj / (frames - 1), dir);
      cam.position.copy(c).addScaledVector(dir, R * 3);
      cam.up.set(0, 1, 0);
      if (Math.abs(dir.y) > 0.985) cam.up.set(0, 0, -1);
      cam.lookAt(c);
      cam.updateMatrixWorld();
      renderer.setRenderTarget(cellRT);
      renderer.clear(true, true, true);
      renderer.render(scene, cam);
      copyCell(normalOut, fi, fj);
    }
  }

  renderer.setRenderTarget(null);
  cellRT.dispose();
  bGeo.dispose(); lGeo.dispose();
  bAlbMat.dispose(); lAlbMat.dispose(); bNrmMat.dispose(); lNrmMat.dispose();
  bTex.dispose(); lTex.dispose();

  return {
    id: v.id,
    frames,
    atlasSize,
    cellSize: cell,
    radius: Number(R.toFixed(4)),
    centerY: Number(c.y.toFixed(4)),
    albedoRgba: albedoOut,
    normalRgba: normalOut,
  };
}

(async () => {
  const manifest: FoliageManifest = await (await fetch('/gen/foliage-manifest.json')).json();
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  document.body.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const frames = 8;
  const atlasSize = 1024;
  const summary: unknown[] = [];

  for (const v of manifest.variants) {
    const res = await bakeVariant(renderer, v, frames, atlasSize);
    await fetch(`/upload/${v.id}/albedo?frames=${frames}&size=${atlasSize}&radius=${res.radius}&centerY=${res.centerY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: res.albedoRgba,
    });
    await fetch(`/upload/${v.id}/normal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: res.normalRgba,
    });
    summary.push({ id: v.id, frames, atlasSize, radius: res.radius, centerY: res.centerY });
  }
  renderer.dispose();
  (window as unknown as { __BAKE_DONE__: unknown }).__BAKE_DONE__ = summary;
})();
