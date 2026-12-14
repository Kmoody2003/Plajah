/**
 * splatPreview.ts — Interactive 3D Gaussian Splatting (3DGS) `.ply` parser & viewport previewer
 * for the Plajah Holistic Character Rigger (`activePreview === '3d_splat'`).
 *
 * Supports:
 *   1. Standard binary_little_endian and ASCII 3DGS `.ply` files (LHM++, GUAVA, gsplat) with
 *      SH DC colour (`f_dc_0..2`), RGB, `opacity` (logit -> sigmoid), and `scale_0..2` (log-scale).
 *   2. Instant synthetic Gaussian splat sampling from the live rigged `sceneRoot` (morphed body +
 *      mounted Plajah Build cloth + hair) so Splat View works immediately before an LHM++ `.ply` is loaded.
 */

import * as THREE from 'three';

export interface GaussianSplatData {
  count: number;
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  opacities: Float32Array;
}

const SH_C0 = 0.28209479177387814;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-Math.max(-12, Math.min(12, x))));

const PLY_TYPE_BYTES: Record<string, number> = {
  char: 1, int8: 1, uchar: 1, uint8: 1,
  short: 2, int16: 2, ushort: 2, uint16: 2,
  int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4,
  double: 8, float64: 8,
};

function readProp(view: DataView, offset: number, type: string): number {
  switch (type) {
    case 'char': case 'int8': return view.getInt8(offset);
    case 'uchar': case 'uint8': return view.getUint8(offset);
    case 'short': case 'int16': return view.getInt16(offset, true);
    case 'ushort': case 'uint16': return view.getUint16(offset, true);
    case 'int': case 'int32': return view.getInt32(offset, true);
    case 'uint': case 'uint32': return view.getUint32(offset, true);
    case 'double': case 'float64': return view.getFloat64(offset, true);
    default: return view.getFloat32(offset, true);
  }
}

/**
 * Parse a binary_little_endian or ASCII 3DGS `.ply` buffer into GPU-ready splat arrays.
 * Pure typed-array implementation (zero DOM dependency — runs in both Browser and Node tests).
 */
export function parseGaussianPlyBuffer(buffer: ArrayBuffer, maxPoints = 120_000): GaussianSplatData {
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('ascii');
  const headerSlice = decoder.decode(bytes.subarray(0, Math.min(bytes.length, 16384)));
  const endMarker = 'end_header';
  const endIdx = headerSlice.indexOf(endMarker);
  if (endIdx < 0) throw new Error('Invalid PLY: missing end_header');

  let bodyStart = endIdx + endMarker.length;
  if (bytes[bodyStart] === 13) bodyStart++;
  if (bytes[bodyStart] === 10) bodyStart++;

  const headerLines = headerSlice.slice(0, endIdx).split(/\r?\n/);
  let format: 'ascii' | 'binary_little_endian' = 'binary_little_endian';
  let vertexCount = 0;
  let inVertex = false;
  const props: Array<{ name: string; type: string; byteOffset: number; bytes: number }> = [];
  let stride = 0;

  for (const rawLine of headerLines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('comment')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'format') {
      format = parts[1] === 'ascii' ? 'ascii' : 'binary_little_endian';
    } else if (parts[0] === 'element') {
      inVertex = parts[1] === 'vertex';
      if (inVertex) vertexCount = parseInt(parts[2] ?? '0', 10) || 0;
    } else if (parts[0] === 'property' && inVertex && parts[1] !== 'list') {
      const type = parts[1];
      const name = parts[2];
      const sz = PLY_TYPE_BYTES[type] ?? 4;
      props.push({ name, type, byteOffset: stride, bytes: sz });
      stride += sz;
    }
  }

  const propIdx = new Map(props.map((p, i) => [p.name, i]));
  const step = Math.max(1, Math.ceil(vertexCount / Math.max(1, maxPoints)));
  const outCount = Math.ceil(vertexCount / step);
  const positions = new Float32Array(outCount * 3);
  const colors = new Float32Array(outCount * 3);
  const sizes = new Float32Array(outCount);
  const opacities = new Float32Array(outCount);

  const ix = propIdx.get('x') ?? 0;
  const iy = propIdx.get('y') ?? 1;
  const iz = propIdx.get('z') ?? 2;
  const idc0 = propIdx.get('f_dc_0');
  const idc1 = propIdx.get('f_dc_1');
  const idc2 = propIdx.get('f_dc_2');
  const ir = propIdx.get('red');
  const ig = propIdx.get('green');
  const ib = propIdx.get('blue');
  const iop = propIdx.get('opacity');
  const is0 = propIdx.get('scale_0');
  const is1 = propIdx.get('scale_1');
  const is2 = propIdx.get('scale_2');

  if (format === 'ascii') {
    const bodyText = decoder.decode(bytes.subarray(bodyStart));
    const lines = bodyText.split(/\r?\n/);
    let out = 0;
    for (let i = 0; i < vertexCount && i < lines.length && out < outCount; i += step) {
      const cols = lines[i].trim().split(/\s+/);
      if (cols.length < 3) continue;
      const get = (idx: number | undefined, def = 0) => (idx !== undefined && cols[idx] !== undefined ? parseFloat(cols[idx]) : def);
      positions[out * 3] = get(ix);
      positions[out * 3 + 1] = get(iy);
      positions[out * 3 + 2] = get(iz);
      if (idc0 !== undefined && idc1 !== undefined && idc2 !== undefined) {
        colors[out * 3] = clamp01(0.5 + SH_C0 * get(idc0));
        colors[out * 3 + 1] = clamp01(0.5 + SH_C0 * get(idc1));
        colors[out * 3 + 2] = clamp01(0.5 + SH_C0 * get(idc2));
      } else if (ir !== undefined && ig !== undefined && ib !== undefined) {
        const scale = props[ir].type.includes('char') || props[ir].type.includes('int8') ? 1 / 255 : 1;
        colors[out * 3] = clamp01(get(ir) * scale);
        colors[out * 3 + 1] = clamp01(get(ig) * scale);
        colors[out * 3 + 2] = clamp01(get(ib) * scale);
      } else {
        colors[out * 3] = 0.85; colors[out * 3 + 1] = 0.82; colors[out * 3 + 2] = 0.9;
      }
      opacities[out] = iop !== undefined ? clamp01(sigmoid(get(iop))) : 0.92;
      if (is0 !== undefined) {
        const sAvg = (Math.exp(get(is0, -5)) + Math.exp(get(is1, -5)) + Math.exp(get(is2, -5))) / 3;
        sizes[out] = Math.max(0.004, Math.min(0.04, sAvg * 2.2));
      } else {
        sizes[out] = 0.012;
      }
      out++;
    }
    return {
      count: out,
      positions: positions.subarray(0, out * 3),
      colors: colors.subarray(0, out * 3),
      sizes: sizes.subarray(0, out),
      opacities: opacities.subarray(0, out),
    };
  }

  const view = new DataView(buffer, bodyStart);
  let out = 0;
  for (let i = 0; i < vertexCount && out < outCount; i += step) {
    const base = i * stride;
    if (base + stride > view.byteLength) break;
    const get = (idx: number | undefined, def = 0) =>
      idx !== undefined ? readProp(view, base + props[idx].byteOffset, props[idx].type) : def;

    positions[out * 3] = get(ix);
    positions[out * 3 + 1] = get(iy);
    positions[out * 3 + 2] = get(iz);

    if (idc0 !== undefined && idc1 !== undefined && idc2 !== undefined) {
      colors[out * 3] = clamp01(0.5 + SH_C0 * get(idc0));
      colors[out * 3 + 1] = clamp01(0.5 + SH_C0 * get(idc1));
      colors[out * 3 + 2] = clamp01(0.5 + SH_C0 * get(idc2));
    } else if (ir !== undefined && ig !== undefined && ib !== undefined) {
      const div = props[ir].bytes === 1 ? 255 : 1;
      colors[out * 3] = clamp01(get(ir) / div);
      colors[out * 3 + 1] = clamp01(get(ig) / div);
      colors[out * 3 + 2] = clamp01(get(ib) / div);
    } else {
      colors[out * 3] = 0.85; colors[out * 3 + 1] = 0.82; colors[out * 3 + 2] = 0.9;
    }

    opacities[out] = iop !== undefined ? clamp01(sigmoid(get(iop))) : 0.92;
    if (is0 !== undefined) {
      const sAvg = (Math.exp(get(is0, -5)) + Math.exp(get(is1, -5)) + Math.exp(get(is2, -5))) / 3;
      sizes[out] = Math.max(0.004, Math.min(0.04, sAvg * 2.2));
    } else {
      sizes[out] = 0.012;
    }
    out++;
  }

  return {
    count: out,
    positions: positions.subarray(0, out * 3),
    colors: colors.subarray(0, out * 3),
    sizes: sizes.subarray(0, out),
    opacities: opacities.subarray(0, out),
  };
}

/** Sample a rigged Three.js character scene (body + Plajah Build cloth + hair) into a Gaussian Splat cloud. */
export function sampleSceneToGaussianSplats(root: THREE.Object3D, maxPoints = 26_000): GaussianSplatData {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  let totalVerts = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const pos = m.geometry?.getAttribute('position');
    if (!pos) return;
    meshes.push(m);
    totalVerts += pos.count;
  });

  if (totalVerts === 0) {
    return { count: 0, positions: new Float32Array(0), colors: new Float32Array(0), sizes: new Float32Array(0), opacities: new Float32Array(0) };
  }

  const step = Math.max(1, Math.ceil(totalVerts / maxPoints));
  const est = Math.ceil(totalVerts / step) + meshes.length;
  const positions = new Float32Array(est * 3);
  const colors = new Float32Array(est * 3);
  const sizes = new Float32Array(est);
  const opacities = new Float32Array(est);

  const v = new THREE.Vector3();
  const c = new THREE.Color();
  let out = 0;

  for (const m of meshes) {
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = m.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const matCol = (mat as THREE.MeshStandardMaterial | undefined)?.color;
    const baseR = matCol ? matCol.r : 0.85;
    const baseG = matCol ? matCol.g : 0.8;
    const baseB = matCol ? matCol.b : 0.78;
    const isCloth = m.name.startsWith('build_cloth:') || m.parent?.name === 'plajah_build_wardrobe';

    for (let i = 0; i < pos.count && out < est; i += step) {
      if ((m as THREE.SkinnedMesh).isSkinnedMesh && typeof (m as any).getVertexPosition === 'function') {
        (m as any).getVertexPosition(i, v);
      } else {
        v.fromBufferAttribute(pos, i);
      }
      v.applyMatrix4(m.matrixWorld);
      positions[out * 3] = v.x;
      positions[out * 3 + 1] = v.y;
      positions[out * 3 + 2] = v.z;

      if (col) {
        c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
        colors[out * 3] = clamp01(c.r * baseR);
        colors[out * 3 + 1] = clamp01(c.g * baseG);
        colors[out * 3 + 2] = clamp01(c.b * baseB);
      } else {
        colors[out * 3] = baseR;
        colors[out * 3 + 1] = baseG;
        colors[out * 3 + 2] = baseB;
      }
      sizes[out] = isCloth ? 0.015 : 0.011;
      opacities[out] = 0.92;
      out++;
    }
  }

  return {
    count: out,
    positions: positions.subarray(0, out * 3),
    colors: colors.subarray(0, out * 3),
    sizes: sizes.subarray(0, out),
    opacities: opacities.subarray(0, out),
  };
}

/** Custom Three.js Gaussian Splat point cloud viewport object with soft radial Gaussian falloff. */
export class SplatPreviewStage {
  readonly group = new THREE.Group();
  private points: THREE.Points | null = null;
  private material: THREE.ShaderMaterial | null = null;
  count = 0;
  sourceLabel = '';

  constructor(scene: THREE.Scene) {
    this.group.name = 'plajah_3dgs_splat_preview';
    this.group.visible = false;
    scene.add(this.group);
  }

  setSplats(data: GaussianSplatData, label: string): void {
    this.clear();
    if (data.count === 0) return;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(data.sizes, 1));
    geom.setAttribute('aOpacity', new THREE.BufferAttribute(data.opacities, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      vertexColors: true,
      uniforms: {
        uScale: { value: 420.0 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aOpacity;
        varying vec3 vColor;
        varying float vOpacity;
        uniform float uScale;
        void main() {
          vColor = color;
          vOpacity = aOpacity;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / max(0.35, -mv.z), 2.0, 28.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vOpacity;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(p, p);
          if (r2 > 1.0) discard;
          float g = exp(-r2 * 3.6);
          float alpha = g * vOpacity;
          if (alpha < 0.08) discard;
          vec3 lit = vColor * (0.88 + 0.22 * g);
          gl_FragColor = vec4(lit, alpha);
        }
      `,
    });

    const pts = new THREE.Points(geom, mat);
    pts.frustumCulled = false;
    this.points = pts;
    this.material = mat;
    this.count = data.count;
    this.sourceLabel = label;
    this.group.add(pts);
  }

  showFromScene(root: THREE.Object3D): number {
    const data = sampleSceneToGaussianSplats(root);
    this.setSplats(data, 'Live Rigged Mesh -> 3DGS Splat Preview');
    this.group.visible = true;
    return data.count;
  }

  async loadPlyFile(file: Blob): Promise<number> {
    const buf = await file.arrayBuffer();
    const data = parseGaussianPlyBuffer(buf);
    this.setSplats(data, 'Loaded 3DGS .ply');
    this.group.visible = true;
    return data.count;
  }

  setVisible(on: boolean): void {
    this.group.visible = on;
  }

  clear(): void {
    if (this.points) {
      this.group.remove(this.points);
      this.points.geometry.dispose();
      this.points = null;
    }
    if (this.material) {
      this.material.dispose();
      this.material = null;
    }
    this.count = 0;
    this.sourceLabel = '';
  }
}
