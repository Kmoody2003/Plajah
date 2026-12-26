// playkit/world/pjworld/lampLists.ts
//
// Which of the night light's lamps can reach each 16 x 16 pixel square of the picture: one bit a lamp (nightField.ts has at most 28). The surface shader
// then works through those only. Exact: a lamp is left out of a square only when its range ends before anything that can be seen there.
// Two ways: from the square's viewing directions alone (no depth, right for every surface, costs next to nothing), or tighter, from the depth of the
// whole view (PJWorldRenderer.drawDepth), which pays only where that depth is cheap to draw: not in a dense city (docs/PLAJAH_RENDERER.md).
import { NIGHT_SOURCES } from '../radiance/nightField';
import type { PJRenderView } from './renderer';

export const LAMP_SQUARE = 16;
const CODE = (far: string): string => /* wgsl */`
struct Eye { eye: vec4f, right: vec4f, down: vec4f, ahead: vec4f, depth: vec4f };   // the ray through pixel (x, y) at depth 1; depth = the projection's z row: z' = (x * d + y) / d
@group(0) @binding(0) var<uniform> cam: Eye;
@group(0) @binding(1) var depth: texture_depth_2d;
@group(0) @binding(2) var<storage, read> night: array<vec4f>;    // nightField.ts Night: two vec4 of header, then three a lamp (position, range first)
@group(0) @binding(3) var out: texture_storage_2d<r32uint, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let size = textureDimensions(depth); let p0 = g.xy * ${LAMP_SQUARE}u; if (any(p0 >= size)) { return; }
  let p1 = min(p0 + ${LAMP_SQUARE}u, size); var near = 1e9; var last = 0.0;
  for (var y = p0.y; y < p1.y; y++) { for (var x = p0.x; x < p1.x; x++) { let z = textureLoad(depth, vec2u(x, y), 0); if (z == ${far}) { continue; } let d = cam.depth.y / (z - cam.depth.x); near = min(near, d); last = max(last, d); } }
  var bits = 0u;
  if (last > 0.0) {
    var lo = vec3f(1e9); var hi = vec3f(-1e9);
    for (var i = 0u; i < 8u; i++) { let c = vec2f(select(vec2u(p0.x, p0.y), vec2u(p1.x, p1.y), vec2<bool>((i & 1u) == 1u, (i & 2u) == 2u))); let p = cam.eye.xyz + (cam.ahead.xyz + cam.right.xyz * c.x + cam.down.xyz * c.y) * select(near, last, i > 3u); lo = min(lo, p); hi = max(hi, p); }
    for (var i = 0u; i < min(u32(night[0].x), ${NIGHT_SOURCES}u); i++) { let a = night[2u + i * 3u]; let d = a.xyz - clamp(a.xyz, lo, hi); if (dot(d, d) < a.w * a.w) { bits |= 1u << i; } }
  }
  textureStore(out, g.xy, vec4u(bits, 0u, 0u, 0u));
}`;

const DIRECTIONS = /* wgsl */`
struct Eye { eye: vec4f, right: vec4f, down: vec4f, ahead: vec4f, depth: vec4f };
@group(0) @binding(0) var<uniform> cam: Eye;
@group(0) @binding(2) var<storage, read> night: array<vec4f>;
@group(0) @binding(3) var out: texture_storage_2d<r32uint, write>;
// a side of the square's pyramid: the plane through the eye holding directions a and b, facing away from c
fn side(a: vec3f, b: vec3f, c: vec3f) -> vec3f { let n = normalize(cross(a, b)); return select(n, -n, dot(n, c) > 0.0); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= textureDimensions(out))) { return; }
  let p0 = vec2f(g.xy) * ${LAMP_SQUARE}.0; let p1 = p0 + ${LAMP_SQUARE}.0; let r = cam.right.xyz; let d = cam.down.xyz; let a = cam.ahead.xyz;
  let mid = a + r * (p0.x + p1.x) * 0.5 + d * (p0.y + p1.y) * 0.5;
  let left = side(a + r * p0.x, d, mid); let right = side(a + r * p1.x, d, mid); let top = side(a + d * p0.y, r, mid); let bottom = side(a + d * p1.y, r, mid);
  let front = normalize(cross(r, d)); let ahead = select(front, -front, dot(front, a) < 0.0);
  var bits = 0u;
  for (var i = 0u; i < min(u32(night[0].x), ${NIGHT_SOURCES}u); i++) {
    let l = night[2u + i * 3u]; let q = l.xyz - cam.eye.xyz; let reach = l.w + 0.01;
    if (dot(q, left) < reach && dot(q, right) < reach && dot(q, top) < reach && dot(q, bottom) < reach && dot(q, ahead) > -reach) { bits |= 1u << i; }
  }
  textureStore(out, g.xy, vec4u(bits, 0u, 0u, 0u));
}`;

export class LampLists {
  readonly texture: GPUTexture;
  private pipe: GPUComputePipeline; private uni: GPUBuffer; private cache: { depth: GPUTexture | null; night: GPUBuffer; group: GPUBindGroup } | null = null;
  constructor(private device: GPUDevice, private width: number, private height: number, private how: 'depth' | 'directions' = 'depth', reversedDepth = false) {
    this.texture = device.createTexture({ label: 'pjworld-lamps', size: [Math.ceil(width / LAMP_SQUARE), Math.ceil(height / LAMP_SQUARE)], format: 'r32uint', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING });
    this.uni = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.pipe = device.createComputePipeline({ label: 'pjworld-lamps', layout: 'auto', compute: { module: device.createShaderModule({ label: 'pjworld-lamps', code: how === 'directions' ? DIRECTIONS : CODE(reversedDepth ? '0.0' : '1.0') }), entryPoint: 'main' } });
  }
  /** depth: null when made from directions; projection: the camera's perspective matrix as drawn, anti-aliasing jitter included (column-major, depth 0..1 or reversed) */
  run(enc: GPUCommandEncoder, v: Pick<PJRenderView, 'axes' | 'camera'>, depth: GPUTexture | null, night: GPUBuffer, projection: ArrayLike<number>, timestampWrites?: GPUComputePassTimestampWrites): void {
    this.device.queue.writeBuffer(this.uni, 0, new Float32Array([...projectionRays(v, this.width, this.height, projection), -projection[10], projection[14], 0, 0]));
    if (this.cache?.depth !== depth || this.cache.night !== night) this.cache = { depth, night, group: this.device.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.uni } }, ...(this.how === 'depth' ? [{ binding: 1, resource: depth!.createView({ aspect: 'depth-only' }) }] : []), { binding: 2, resource: { buffer: night } }, { binding: 3, resource: this.texture.createView() }] }) };
    const p = enc.beginComputePass({ timestampWrites }); p.setPipeline(this.pipe); p.setBindGroup(0, this.cache.group); p.dispatchWorkgroups(Math.ceil(this.texture.width / 8), Math.ceil(this.texture.height / 8)); p.end();
  }
  dispose(): void { this.texture.destroy(); this.uni.destroy(); }
}

/** the rays of pixelRays for any perspective matrix, off-centre ones included */
export function projectionRays(v: Pick<PJRenderView, 'axes' | 'camera'>, width: number, height: number, P: ArrayLike<number>): number[] {
  const a = v.axes, sx = 2 / (width * P[0]), sy = -2 / (height * P[5]), x0 = (P[8] - 1) / P[0], y0 = (P[9] + 1) / P[5], i3 = [0, 1, 2];
  return [v.camera[0], v.camera[1], v.camera[2], 0, ...i3.map((i) => a[i] * sx), 0, ...i3.map((i) => a[3 + i] * sy), 0, ...i3.map((i) => a[i] * x0 + a[3 + i] * y0 - a[6 + i]), 0];
}

/** eye (and one spare number), then the ray through pixel (x, y) = ahead + right * x + down * y, one metre deep: four vec4 */
export function pixelRays(v: PJRenderView, width: number, height: number, tan: number, spare: number): number[] {
  const a = v.axes, s = 2 * tan / height, x = [0, 1, 2].map((i) => a[i] * s), y = [0, 1, 2].map((i) => -a[3 + i] * s);
  return [v.camera[0], v.camera[1], v.camera[2], spare, ...x, 0, ...y, 0, ...[0, 1, 2].map((i) => -a[6 + i] - x[i] * width / 2 - y[i] * height / 2), 0];
}
