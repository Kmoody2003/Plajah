import {industrialMaps} from '../../../playkit/materials/platformTextures';
import * as THREE from 'three';
import { asGroundPaint } from '../../../playkit/render/groundPaint';
import { getRegionTslContext } from './tsl/webgpuRuntime';
import { createApexBarrierTslMaterial } from './tsl/apexMaterialsTsl';
import { polishedProfile } from './courseProfile';

const _structTexCache = new Map<string, THREE.Texture>();
function loadStructTex(file: string, srgb: boolean, repeat = 1): THREE.Texture {
  const key = `${file}|${srgb ? 1 : 0}|${repeat}`;
  const hit = _structTexCache.get(key);
  if (hit) return hit;
  const tl = new THREE.TextureLoader();
  const tx = tl.load(file.startsWith("/") ? file : `/games/apex/tex/bld/${file}`);
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.repeat.set(repeat, repeat);
  tx.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tx.anisotropy = 4;
  _structTexCache.set(key, tx);
  return tx;
}

const _structMatCache = new Map<string, THREE.Material>();
/** Photo-scanned weathered cast-concrete material for industrial overpasses, retaining walls, piers & caps. */
export function concreteStructMat(doubleSide = false): THREE.Material {
  const k = `conc:${doubleSide ? 2 : 1}`;
  const hit = _structMatCache.get(k);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({
    color: 0xaead9e,
    map: loadStructTex('tex-shared-16-concrete-weathered_base.jpg', true, 1),
    normalMap: loadStructTex('tex-shared-16-concrete-weathered_nrm.jpg', false, 1),
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: loadStructTex('tex-shared-16-concrete-weathered_rgh.jpg', false, 1),
    roughness: 0.92,
    metalness: 0.04,
    side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });
  _structMatCache.set(k, m);
  return m;
}

/** Photo-scanned weathered riveted structural steel for overpass girders, flanges, railings & rail bridges. */
export function girderSteelMat(): THREE.Material {
  const k = 'steel:girder';
  const hit = _structMatCache.get(k);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({
    color: 0x4f565a,
    map: loadStructTex('tex-shared-14-steel-panel_base.jpg', true, 1),
    normalMap: loadStructTex('tex-shared-14-steel-panel_nrm.jpg', false, 1),
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: loadStructTex('tex-shared-14-steel-panel_rgh.jpg', false, 1),
    roughness: 0.62,
    metalness: 0.72,
  });
  _structMatCache.set(k, m);
  return m;
}

/** Photo-scanned crushed track ballast / slag gravel for industrial rail bridges. */
export function ballastStructMat(): THREE.Material {
  const k = 'slag:ballast';
  const hit = _structMatCache.get(k);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({
    color: 0x5d5750,
    map: loadStructTex('tex-shared-24-stone-rubble_base.jpg', true, 2),
    normalMap: loadStructTex('tex-shared-24-stone-rubble_nrm.jpg', false, 2),
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughnessMap: loadStructTex('tex-shared-24-stone-rubble_rgh.jpg', false, 2),
    roughness: 0.98,
    metalness: 0.02,
  });
  _structMatCache.set(k, m);
  return m;
}

type BarrierScan = { albedo: HTMLCanvasElement; normal: HTMLCanvasElement; rough: HTMLCanvasElement; tile: number };
let _barrierScan: Promise<BarrierScan | null> | null = null;
/** The scanned concrete (playkit/materials, ?scans=0 keeps the code-made one) as canvases, levelled to precast grey. */
function barrierScan(): Promise<BarrierScan | null> {
  if (/[?&]scans=0/.test(location.search)) return Promise.resolve(null);
  return (_barrierScan ??= import('../../../playkit/materials/library').then(async ({ materialMaps }) => {
    const m = await materialMaps('concrete', 'high');
    if (!m.albedo) return null;
    const n = m.size, toCanvas = (px: Uint8ClampedArray, f?: (o: Uint8ClampedArray) => void): HTMLCanvasElement => {
      const cv = document.createElement('canvas'); cv.width = cv.height = n;
      const out = new Uint8ClampedArray(px); f?.(out);
      cv.getContext('2d')!.putImageData(new ImageData(out, n, n), 0, 0);
      return cv;
    };
    let sum = 0; for (let i = 0; i < m.albedo.length; i += 4) sum += (m.albedo[i] + m.albedo[i + 1] + m.albedo[i + 2]) / 3;
    const k = 168 / (sum / (m.albedo.length / 4));
    return {
      albedo: toCanvas(m.albedo, (o) => { for (let i = 0; i < o.length; i += 4) { o[i] *= k; o[i + 1] *= k; o[i + 2] *= k; o[i + 3] = 255; } }),
      normal: toCanvas(m.normal, (o) => { for (let i = 3; i < o.length; i += 4) o[i] = 255; }),
      rough: toCanvas(m.orm, (o) => { for (let i = 0; i < o.length; i += 4) { const r = o[i + 1]; o[i] = o[i + 1] = o[i + 2] = r; o[i + 3] = 255; } }),
      tile: m.tile[0],
    };
  }).catch((e) => { console.warn('[barrier] scan failed', e); return null; }));
}

type BarrierProof = { albedo: HTMLImageElement; rough: HTMLImageElement };
let _barrierProof: Promise<BarrierProof | null> | null = null;
/** Trackside barrier proof set (2026-12-16, public/games/apex/tex/tex-trackside-barrier-concrete_*.jpg):
 *  one weathered Jersey face, tiles left-right. Composited onto both profile face bands in draw(). */
function barrierProof(): Promise<BarrierProof | null> {
  if (/[?&]barrierproof=0/.test(location.search)) return Promise.resolve(null);
  const img = (src: string): Promise<HTMLImageElement> => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  return (_barrierProof ??= Promise.all([
    img('/games/apex/tex/tex-trackside-barrier-concrete_base.jpg'),
    img('/games/apex/tex/tex-trackside-barrier-concrete_rgh.jpg'),
  ]).then(([albedo, rough]) => ({ albedo, rough })).catch((e) => { console.warn('[barrier] proof failed', e); return null; }));
}

let _barrierMats: Record<'grey' | 'hazard' | 'red', THREE.MeshStandardMaterial> | null = null;

/**
 * Procedural weathered cast-concrete Jersey barrier PBR material set (albedo + normal + roughness):
 * vertical panel joints every 3.05 m, dark tire-rub bands at wheel height, subtle water/rust staining at the footing,
 * and optional motorsport red/white or amber hazard stripe accents along the upper slope.
 */
export function concreteBarrierMaterial(variant: 'grey' | 'hazard' | 'red' = 'grey'): THREE.MeshStandardMaterial {
  if (_barrierMats) return _barrierMats[variant];
  // One texture repeat = one 3.05 m precast section (u) × the whole profile (v: 0 and 1 at the buried footings, 0.5 the top
  // ridge, ~2.6 m of surface). Was 8 sections per repeat at 1024 px (42 px/m, smeared at driving distance); now ~335 px/m
  // along the wall and ~390 px/m up it, over a CC0 photo-scanned concrete (playkit/materials scans) once it loads.
  const make = (v: 'grey' | 'hazard' | 'red'): THREE.MeshStandardMaterial => {
    const W = 1024, H = 1024, SEC = 3.05, PERIM = 2.62;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    const nC = document.createElement('canvas'); nC.width = W; nC.height = H;
    const nCtx = nC.getContext('2d')!;
    const rC = document.createElement('canvas'); rC.width = W; rC.height = H;
    const rCtx = rC.getContext('2d')!;
    const mx = (m: number) => (m / SEC) * W;      // metres along the wall -> px
    const my = (m: number) => (m / PERIM) * H;    // metres up the profile -> px

    const draw = (scan?: { albedo: HTMLCanvasElement; normal: HTMLCanvasElement; rough: HTMLCanvasElement; tile: number }, proof?: BarrierProof | null): void => {
      // base: the scanned concrete tiled at its real size, else a flat precast tone
      const tileBase = (g: CanvasRenderingContext2D, src: HTMLCanvasElement | null, fill: string): void => {
        g.globalAlpha = 1; g.filter = 'none';
        g.fillStyle = fill; g.fillRect(0, 0, W, H);
        if (!src || !scan) return;
        const tw = mx(scan.tile), th = my(scan.tile);
        for (let y = 0; y < H; y += th) for (let x = 0; x < W; x += tw) g.drawImage(src, x, y, tw, th);
      };
      tileBase(ctx, scan?.albedo ?? null, '#aba8a0');
      tileBase(nCtx, scan?.normal ?? null, 'rgb(128,128,255)');
      tileBase(rCtx, scan?.rough ?? null, 'rgb(228,228,228)');
      if (proof) {
        // proof face onto both profile faces: footing at canvas outer edges, ridge at centre (v=0.5).
        // One 3.05 m section per repeat vs proof's ~4 m tile: slight horizontal squeeze, joints drawn over.
        const face = (g: CanvasRenderingContext2D, src: HTMLImageElement): void => {
          g.globalAlpha = 0.88;
          g.save(); g.translate(0, H * 0.5); g.scale(1, -1); g.drawImage(src, 0, 0, W, H * 0.34); g.restore();
          g.drawImage(src, 0, H * 0.5, W, H * 0.34);
          g.globalAlpha = 1;
        };
        face(ctx, proof.albedo); face(rCtx, proof.rough);
      }

      let s = v === 'grey' ? 1031 : v === 'hazard' ? 2053 : 3079;
      const rnd = (): number => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
      if (!scan) {
        // code-made aggregate speckle until the scan arrives
        for (let i = 0; i < 1400; i++) {
          const x = rnd() * W, y = rnd() * H, sz = 1 + rnd() * 4;
          const g = Math.floor(136 + rnd() * 62);
          ctx.fillStyle = `rgba(${g},${g - 2},${g - 6},0.28)`; ctx.fillRect(x, y, sz, sz);
          const nx = Math.floor(116 + rnd() * 24), ny = Math.floor(116 + rnd() * 24);
          nCtx.fillStyle = `rgba(${nx},${ny},250,0.35)`; nCtx.fillRect(x, y, sz, sz);
        }
      }
      // rain runoff from the top ridge down both faces
      for (let i = 0; i < 42; i++) {
        const x = rnd() * W, w = 3 + rnd() * 16, len = my(0.22 + rnd() * 0.72);
        ctx.fillStyle = `rgba(54,50,44,${0.08 + rnd() * 0.14})`;
        ctx.fillRect(x, H * 0.5 - len, w, len * 2);
      }
      // footing grime / road-contact band above the buried apron (both faces)
      for (const [y0, y1] of [[0, H * 0.31], [H, H * 0.69]] as const) {
        const gr = ctx.createLinearGradient(0, y0, 0, y1);
        gr.addColorStop(0, 'rgba(26,25,23,0.82)'); gr.addColorStop(0.55, 'rgba(42,40,37,0.45)'); gr.addColorStop(1, 'rgba(42,40,37,0)');
        ctx.fillStyle = gr; ctx.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
      }
      // tyre scuffs at wheel height
      for (let i = 0; i < 26; i++) {
        const x = rnd() * W, len = mx(0.35 + rnd() * 1.45), h = my(0.018 + rnd() * 0.052);
        const side = rnd() < 0.5 ? 0.22 + rnd() * 0.16 : 0.60 + rnd() * 0.16, a = 0.14 + rnd() * 0.28;
        ctx.fillStyle = `rgba(20,20,22,${a})`; ctx.fillRect(x, side * H, len, h);
        rCtx.fillStyle = `rgba(115,115,115,${Math.min(1, a * 1.6)})`; rCtx.fillRect(x, side * H, len, h);
      }
      // the chamfered joint between precast sections (at u = 0) and the two lifting slots near each footing
      ctx.fillStyle = 'rgba(38,37,34,0.7)'; ctx.fillRect(0, 0, 8, H);
      ctx.fillStyle = 'rgba(220,218,210,0.3)'; ctx.fillRect(8, 0, 5, H);
      nCtx.fillStyle = 'rgb(70,128,225)'; nCtx.fillRect(0, 0, 6, H);
      nCtx.fillStyle = 'rgb(185,128,225)'; nCtx.fillRect(6, 0, 6, H);
      for (const fy of [H * 0.05, H * 0.91]) {
        ctx.fillStyle = 'rgba(30,29,27,0.75)';
        ctx.fillRect(mx(0.8), fy, mx(0.38), my(0.06)); ctx.fillRect(mx(1.87), fy, mx(0.38), my(0.06));
      }
      if (v === 'red') {
        // red/white kerb paint, 1.52 m blocks: two per section
        for (const y0 of [H * 0.34, H * 0.55]) for (let i = 0; i < 2; i++) {
          ctx.fillStyle = i === 0 ? 'rgba(196,38,32,0.88)' : 'rgba(235,233,225,0.86)';
          ctx.fillRect(i * W / 2, y0, W / 2, H * 0.11);
        }
      } else if (v === 'hazard') {
        for (const y0 of [H * 0.36, H * 0.55]) {
          const bh = H * 0.09;
          ctx.save(); ctx.beginPath(); ctx.rect(0, y0, W, bh); ctx.clip();
          ctx.fillStyle = 'rgba(226,166,24,0.92)'; ctx.fillRect(0, y0, W, bh);
          ctx.fillStyle = 'rgba(26,26,28,0.88)';
          const step = W / 3;           // three chevrons per section (~1 m)
          for (let x = -step; x < W + step; x += step) {
            ctx.beginPath(); ctx.moveTo(x, y0 + bh); ctx.lineTo(x + step * 0.45, y0 + bh); ctx.lineTo(x + step * 0.88, y0); ctx.lineTo(x + step * 0.42, y0); ctx.closePath(); ctx.fill();
          }
          ctx.restore();
        }
      } else {
        // amber cat's-eye reflector mid-section on each face
        ctx.fillStyle = '#e8a82e';
        ctx.fillRect(W / 2 - 24, H * 0.39, 48, 16); ctx.fillRect(W / 2 - 24, H * 0.59, 48, 16);
        rCtx.fillStyle = 'rgb(75,75,75)';
        rCtx.fillRect(W / 2 - 24, H * 0.39, 48, 16); rCtx.fillRect(W / 2 - 24, H * 0.59, 48, 16);
      }
    };
    draw();

    const mkT = (el: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture => {
      const t = new THREE.CanvasTexture(el);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    const albedoTex = mkT(c, true);
    const normalTex = mkT(nC, false);
    const roughTex = mkT(rC, false);
    // swap in the photo-scanned concrete when it loads (same canvases, so both material paths pick it up)
    let scanCache: BarrierScan | null = null, proofCache: BarrierProof | null = null;
    const redraw = (): void => { draw(scanCache ?? undefined, proofCache); albedoTex.needsUpdate = normalTex.needsUpdate = roughTex.needsUpdate = true; };
    void barrierScan().then((scan) => { if (scan) { scanCache = scan; redraw(); } });
    void barrierProof().then((proof) => { if (proof) { proofCache = proof; redraw(); } });
    const tslCtx = getRegionTslContext();
    if (tslCtx) {
      return createApexBarrierTslMaterial({
        map: albedoTex,
        normalMap: normalTex,
        roughnessMap: roughTex,
        shared: tslCtx.shared,
      }) as unknown as THREE.MeshStandardMaterial;
    }
    return new THREE.MeshStandardMaterial({
      map: albedoTex,
      normalMap: normalTex,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: roughTex,
      roughness: 0.90,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
  };
  _barrierMats = { grey: make('grey'), hazard: make('hazard'), red: make('red') };
  return _barrierMats[variant];
}

/**
 * Extrude a continuous, strictly vertical F-shape concrete Jersey barrier wall along a polyline of
 * edge points `[x, y, z]`. Eliminates block-to-block staggering, air gaps on slopes, and tilted angles.
 */
export function buildJerseyBarrierRibbon(
  runs: [number, number, number][][],
  mat: THREE.Material,
  name = 'concrete-jersey-barriers',
): THREE.Mesh | null {
  // True F-shape concrete Jersey profile: bottom root apron sinks 0.32 m into ground so barriers never hover on slopes
  const prof: [number, number][] = [
    [-0.31, -0.75], [-0.31, 0.08], [-0.25, 0.34], [-0.12, 0.92],
    [0.12, 0.92], [0.25, 0.34], [0.31, 0.08], [0.31, -0.75],
  ];
  const pn = prof.length;
  const cum = [0];
  let perim = 0;
  for (let i = 1; i < pn; i++) {
    perim += Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]);
    cum.push(perim);
  }
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const REPEAT_M = 3.05; // one precast section per texture repeat (concreteBarrierMaterial)

  for (const run of runs) {
    if (run.length < 2) continue;
    const rn = run.length;
    const baseVert = pos.length / 3;
    let dist = 0;
    for (let i = 0; i < rn; i++) {
      const cur = run[i];
      if (i > 0) dist += Math.hypot(cur[0] - run[i - 1][0], cur[2] - run[i - 1][2]);
      const prev = run[Math.max(0, i - 1)], next = run[Math.min(rn - 1, i + 1)];
      let tx = next[0] - prev[0], tz = next[2] - prev[2];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      // Strict horizontal normal (cross-section stays 100% upright / vertical, never pointing skyward!)
      const nx = -tz, nz = tx;
      const u = dist / REPEAT_M;
      for (let k = 0; k < pn; k++) {
        const [lat, h] = prof[k];
        pos.push(cur[0] + nx * lat, cur[1] + h, cur[2] + nz * lat);
        uv.push(u, cum[k] / perim);
      }
    }
    for (let i = 0; i < rn - 1; i++) {
      const a0 = baseVert + i * pn, b0 = baseVert + (i + 1) * pn;
      for (let k = 0; k < pn - 1; k++) {
        const a = a0 + k, b = a0 + k + 1, c = b0 + k, d = b0 + k + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    // End caps so open ends look solid cast concrete
    const cap = (startV: number, flip: boolean): void => {
      for (let k = 1; k < pn - 1; k++) {
        if (flip) idx.push(startV, startV + k + 1, startV + k);
        else idx.push(startV, startV + k, startV + k + 1);
      }
    };
    cap(baseVert, true);
    cap(baseVert + (rn - 1) * pn, false);
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true; mesh.userData.nearOnly = true;
  return mesh;
}

/**
 * The Ironworks Industrial Circuit: a short street course cut through the port's industrial yards (route planned by tools/plan_industrial_circuit.py).
 * Asphalt with white edge lines and a chequered start line, concrete barriers 6.9 m from the centre line (the same distance the city circuit's physics uses),
 * and tyre walls on the outside of the tight corners.
 */
export interface IndustrialCircuit { event: THREE.Group; publicRails: THREE.Group; railMask: Uint8Array; group: THREE.Group; road: THREE.Mesh; path: { x: number; z: number }[];
  /** the barrier across each road crossing: shown only while the circuit is raced (in free roam the crossing road runs through) */
  raceFill: THREE.Object3D | null }
/** where a road crosses the course (graded flush with it): the point, the course's direction there and how far along it the road's width reaches */
export interface CourseCrossing { x: number; z: number; ax: number; az: number; along: number }

/** where the road leaves the ground (region/industrial_circuit.json `grade`): over a railway/highway on a bridge, or under it in a cutting */
export interface GradeFeature { kind: 'bridge' | 'underpass'; at: number[]; clear: number; ramp: number; /** true when crossing a highway/road rather than a rail line (the highway builds its own overpass bridge) */ road?: boolean }

/**
 * The road's design height along the path: the ground, except over a bridge (the rail's height + clearance + the deck) and in an underpass (the rail's
 * height - clearance - the rail bridge's depth), each held level for 18 m either side of the crossing and eased back to the ground over `ramp` metres
 * (a cosine ease: the grade is steepest mid-ramp, about 9 % for a 7.5 m rise over 120 m). Worked out once from the ground as it is before any cutting.
 */
export function industrialProfile(P: { x: number; z: number }[], grade: GradeFeature[], ground: (x: number, z: number) => number, opts: { polish?: boolean; levels?: (number | undefined)[] } = {}): number[] {
  if (opts.polish) return polishedProfile(P, grade, ground, { levels: opts.levels }).ys;
  const n = P.length, cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z));
  const total = cum[n - 1] + Math.hypot(P[0].x - P[n - 1].x, P[0].z - P[n - 1].z);
  const ys = P.map((p) => ground(p.x, p.z));
  const base = ys.slice();
  for (const f of grade) {
    let k = 0, bd = 1e18; P.forEach((p, i) => { const d = (p.x - f.at[0]) ** 2 + (p.z - f.at[1]) ** 2; if (d < bd) { bd = d; k = i; } });
    const rail = ground(f.at[0], f.at[1]), FLAT = 18;
    const target = f.kind === 'bridge' ? rail + f.clear + 1.3 : rail - f.clear - 1.4;
    for (let i = 0; i < n; i++) {
      let d = Math.abs(cum[i] - cum[k]); d = Math.min(d, total - d);
      if (d > FLAT + f.ramp) continue;
      const w = d <= FLAT ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (d - FLAT) / f.ramp);
      const cand = base[i] + (target - base[i]) * w;
      // Combine overlapping grade features cleanly (bridges keep max height, adjacent underpasses keep min depth)
      ys[i] = f.kind === 'bridge' ? Math.max(ys[i], cand) : Math.min(ys[i], cand);
    }
  }
  // never below the water: where the line crosses the edge of the inlet the road is carried over it at least 3.6 m up (a low bridge: the deck and piers
  // are built wherever the road stands clear of the ground)
  for (let i = 0; i < n; i++) ys[i] = Math.max(ys[i], 3.6);
  // Smooth out 12 m height-grid ripples and elevation mini-humps along the circuit while keeping bridge/underpass deck zones exact
  const locked = new Uint8Array(n);
  for (const f of grade) {
    let k = 0, bd = 1e18; P.forEach((p, i) => { const d = (p.x - f.at[0]) ** 2 + (p.z - f.at[1]) ** 2; if (d < bd) { bd = d; k = i; } });
    for (let i = 0; i < n; i++) {
      let d = Math.abs(cum[i] - cum[k]); d = Math.min(d, total - d);
      if (d <= 22) locked[i] = 1;
    }
  }
  const tmp = new Array<number>(n);
  for (let pass = 0; pass < 8; pass++) {
    for (let i = 0; i < n; i++) {
      if (locked[i]) { tmp[i] = ys[i]; continue; }
      const p2 = ys[(i - 2 + n) % n], p1 = ys[(i - 1 + n) % n], c0 = ys[i], n1 = ys[(i + 1) % n], n2 = ys[(i + 2) % n];
      tmp[i] = Math.max(3.6, p2 * 0.12 + p1 * 0.23 + c0 * 0.30 + n1 * 0.23 + n2 * 0.12);
    }
    for (let i = 0; i < n; i++) ys[i] = tmp[i];
  }
  // ease every rise that is steeper than 8 % (the raised edge of the inlet, a ramp meeting a rise of the ground) by lifting the low side, round the loop
  const G = 0.08;
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 1; i < n + 1; i++) { const a = (i - 1) % n, b = i % n, d = Math.hypot(P[b].x - P[a].x, P[b].z - P[a].z); ys[b] = Math.max(ys[b], ys[a] - G * d); }
    for (let i = n - 1; i >= 0; i--) { const a = (i + 1) % n, b = i, d = Math.hypot(P[b].x - P[a].x, P[b].z - P[a].z); ys[b] = Math.max(ys[b], ys[a] - G * d); }
  }
  return ys;
}

/** cut the ground down under the road where it runs below it (the underpass and its ramps). The height map is a 12 m grid and the drawn terrain coarser
 *  still, so a narrow cut with vertical sides cannot exist in it (the ground would close over the road): it is an open cutting, at road level for 26 m
 *  either side of the centre line and easing back up to the ground by 52 m; the rail crosses it on a long span (buildIndustrialCircuit) */
export function carveIndustrialCutting(heights: Float32Array, W: number, H: number, mpp: number, ox: number, oz: number, P: { x: number; z: number }[], ys: number[], ground: (x: number, z: number) => number,
  /** the civil pass: each cell is cut to the formation of the course point nearest it, so a cutting's deep floor never digs out from under the
   *  ramp climbing out of it (it left the road 2.5 m over a hole on the underpass approaches) */
  opts: { nearest?: boolean } = {}): number {
  let cells = 0;
  if (opts.nearest) {
    const R0 = 26, R = 52, near = new Map<number, [number, number]>();
    P.forEach((p, i) => {
      if (ys[i] > ground(p.x, p.z) - 0.4) return;
      const ci = Math.round((p.x - ox) / mpp + W / 2), cj = Math.round((p.z - oz) / mpp + H / 2), rc = Math.ceil(R / mpp);
      for (let j = Math.max(0, cj - rc); j <= Math.min(H - 1, cj + rc); j++) for (let ii = Math.max(0, ci - rc); ii <= Math.min(W - 1, ci + rc); ii++) near.set(j * W + ii, [1e9, -1]);
    });
    // the nearest course point (any point, in the cutting or out of it) to every cell the cutting can reach
    P.forEach((p, i) => {
      const ci = Math.round((p.x - ox) / mpp + W / 2), cj = Math.round((p.z - oz) / mpp + H / 2), rc = Math.ceil(R / mpp);
      for (let j = Math.max(0, cj - rc); j <= Math.min(H - 1, cj + rc); j++) for (let ii = Math.max(0, ci - rc); ii <= Math.min(W - 1, ci + rc); ii++) {
        const k = j * W + ii, e = near.get(k); if (!e) continue;
        const d = Math.hypot(((ii - W / 2) * mpp) + ox - p.x, ((j - H / 2) * mpp) + oz - p.z); if (d < e[0]) { e[0] = d; e[1] = i; }
      }
    });
    for (const [k, [d, i]] of near) {
      if (i < 0 || d > R) continue;
      const w = d <= R0 ? 1 : 1 - ((d - R0) / (R - R0)) ** 2 * (3 - 2 * (d - R0) / (R - R0));
      const nh = heights[k] + (ys[i] - 0.3 - heights[k]) * w;
      if (nh < heights[k]) { heights[k] = nh; cells++; }
    }
    return cells;
  }
  P.forEach((p, i) => {
    const g = ground(p.x, p.z); if (ys[i] > g - 0.4) return;
    const R0 = 26, R = 52, ci = Math.round((p.x - ox) / mpp + W / 2), cj = Math.round((p.z - oz) / mpp + H / 2), rc = Math.ceil(R / mpp);
    for (let j = Math.max(0, cj - rc); j <= Math.min(H - 1, cj + rc); j++) for (let ii = Math.max(0, ci - rc); ii <= Math.min(W - 1, ci + rc); ii++) {
      const x = ((ii - W / 2) * mpp) + ox, z = ((j - H / 2) * mpp) + oz;
      const d = Math.hypot(x - p.x, z - p.z); if (d > R) continue;
      const w = d <= R0 ? 1 : 1 - ((d - R0) / (R - R0)) ** 2 * (3 - 2 * (d - R0) / (R - R0));
      const k = j * W + ii, t = ys[i] - 0.3, nh = heights[k] + (t - heights[k]) * w;
      if (nh < heights[k]) { heights[k] = nh; cells++; }
    }
  });
  return cells;
}

/**
 * The road's formation, the way a civil engineer builds one: the ground under the course and its verges is made flat at the road's own design height
 * across the whole width (cut on the high side, fill on the low side), then eased back into the land with a cut slope and a fill embankment. The cutting
 * above only digs where the course runs below ground; on a hillside the 12 m terrain grid otherwise rose through the pavement on the uphill edge.
 * Fill first, cut second, so where two legs meet (the bridge over the underpass) the lower leg's cutting wins; no fill under a deck (> 4 m up) or into the water (piers stand out over it).
 */
export function carveCourseFormation(heights: Float32Array, W: number, H: number, mpp: number, ox: number, oz: number, P: { x: number; z: number }[], ys: number[],
  /** the civil pass (Ironworks): the formation's level under the road surface (-0.3 m: 0.72 m under the pavement), the highest fill (an embankment up to the
   *  abutments instead of a low deck over a 2 m gap), and where no fill may go (under the bridges over the rail and the highway) */
  opts: { level?: number; fillMax?: number; noFill?: (x: number, z: number) => boolean } = {}): { cut: number; filled: number } {
  const FLAT = 20, CUT_R = 52, FILL_R = 44, n = H * W;
  const ease = (t: number): number => 1 - t * t * (3 - 2 * t);
  const each = (R: number, fn: (k: number, d: number, i: number) => void): void => P.forEach((p, i) => {
    const ci = Math.round((p.x - ox) / mpp + W / 2), cj = Math.round((p.z - oz) / mpp + H / 2), rc = Math.ceil(R / mpp);
    for (let j = Math.max(0, cj - rc); j <= Math.min(H - 1, cj + rc); j++) for (let ii = Math.max(0, ci - rc); ii <= Math.min(W - 1, ci + rc); ii++) {
      const d = Math.hypot((ii - W / 2) * mpp + ox - p.x, (j - H / 2) * mpp + oz - p.z); if (d <= R) fn(j * W + ii, d, i);
    }
  });
  // fill: the nearest course point sets the level (an embankment), raise only
  const best = new Float32Array(n).fill(1e9), lvl = new Float32Array(n);
  const LV = opts.level ?? -0.3, FMAX = opts.fillMax ?? 4;
  each(FILL_R, (k, d, i) => { if (d < best[k]) { best[k] = d; lvl[k] = ys[i] + LV; } });
  let filled = 0, cut = 0;
  for (let k = 0; k < n; k++) {
    if (best[k] > FILL_R) continue;
    const t = lvl[k], h = heights[k]; if (t <= h || t - h > FMAX || h < 2.5) continue;   // and never fill the water under a pier or a wharf
    if (opts.noFill) { const j = Math.floor(k / W), i = k - j * W; if (opts.noFill((i - W / 2) * mpp + ox, (j - H / 2) * mpp + oz)) continue; }
    const w = best[k] <= FLAT ? 1 : ease((best[k] - FLAT) / (FILL_R - FLAT));
    heights[k] = h + (t - h) * w; filled++;
  }
  // cut: every course point digs down to its level, lower only (the lowest leg wins)
  each(CUT_R, (k, d, i) => {
    const t = ys[i] + LV, h = heights[k]; if (t >= h) return;
    const w = d <= FLAT ? 1 : ease((d - FLAT) / (CUT_R - FLAT)), nh = h + (t - h) * w;
    if (nh < h) { heights[k] = nh; cut++; }
  });
  return { cut, filled };
}

export function buildIndustrialCircuit(o: { path: { x: number; z: number }[]; ground: (x: number, z: number) => number; pitOpening?: (x:number,z:number)=>boolean; roadMaterial?: THREE.Material; ys?: number[]; grade?: GradeFeature[]; crossings?: CourseCrossing[]; pierClear?: (x: number, z: number) => boolean;
  /** the civil pass (?iwpolish=0 turns it off): the road laid every 2 m on its profile's curve (not 6 m chords), a paved shoulder out past the barriers so
   *  they stand flush on it, a concrete edge down to the land, open steel rail bridges; `levels` = each grade feature's rail/road height (polishedProfile) */
  polish?: boolean; levels?: number[];
  /** with the civil pass, per grade feature: the railway's own bridge run over the underpass (its abutments' points and rail-head heights, and the deck's
   *  half width); the girder span is laid along it, end to end, and the line's own deck is left out (railScenes setCarriedRailBridges) */
  railSpans?: ({ pts: [number, number, number][]; half: number } | undefined)[] }): IndustrialCircuit {
  const P = o.path, n = P.length;
  const group = new THREE.Group(); group.name = 'industrial-circuit';
  const event = new THREE.Group(), publicRails = new THREE.Group();
  event.name = 'race-equipment'; event.visible = false;
  publicRails.name = 'permanent-bridge-rails';
  group.add(event, publicRails);
  const LIFT = 0.42;                                              // over the yard pads (0.3 m above the ground)
  const asphalt = o.roadMaterial ?? new THREE.MeshStandardMaterial({ color: 0x2a2b2d, roughness: 0.85 });
  // the road's own height: its design profile where it has one (bridge, underpass), else the ground
  const yAt = (i: number): number => (o.ys ? o.ys[i] : o.ground(P[i].x, P[i].z)) + LIFT;
  const tan = (i: number): { tx: number; tz: number } => { const a = P[(i - 1 + n) % n], b = P[(i + 1) % n]; const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; return { tx: dx / l, tz: dz / l }; };

  // the stations the road is laid on: the path's points, and with the civil pass every ~2 m between them, the height on a cubic (Hermite) curve through
  // the profile (its grade continuous: a 6 m chord put a grade break at every point) and the cross direction turned smoothly between the points' own
  const segLen = (i: number): number => Math.hypot(P[(i + 1) % n].x - P[i].x, P[(i + 1) % n].z - P[i].z) || 1;
  const slopeAt = (i: number): number => { const a = (i - 1 + n) % n, b = (i + 1) % n; return (yAt(b) - yAt(a)) / (segLen(a) + segLen(i)); };
  const stations: { x: number; z: number; nx: number; nz: number; y: number; i: number }[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, L = segLen(i), m = o.polish ? Math.max(1, Math.ceil(L / 2)) : 1, t0 = tan(i), t1 = tan(j), y0 = yAt(i), y1 = yAt(j), m0 = slopeAt(i) * L, m1 = slopeAt(j) * L;
    for (let s = 0; s < m; s++) {
      const t = s / m, t2 = t * t, t3 = t2 * t;
      let tx = t0.tx + (t1.tx - t0.tx) * t, tz = t0.tz + (t1.tz - t0.tz) * t; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const y = (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * m1;
      // in plan too: the bend itself, not its 6 m chords (a 16 m hairpin turned 22 degrees at every point)
      const h0 = 2 * t3 - 3 * t2 + 1, h1 = (t3 - 2 * t2 + t) * L, h2 = -2 * t3 + 3 * t2, h3 = (t3 - t2) * L;
      stations.push(o.polish ? { x: h0 * P[i].x + h1 * t0.tx + h2 * P[j].x + h3 * t1.tx, z: h0 * P[i].z + h1 * t0.tz + h2 * P[j].z + h3 * t1.tz, nx: -tz, nz: tx, y, i } : { x: P[i].x + (P[j].x - P[i].x) * t, z: P[i].z + (P[j].z - P[i].z) * t, nx: -tz, nz: tx, y, i });
    }
  }
  const ns = stations.length;
  /** a ribbon across the stations between lateral offsets `cols` (each with its u), `lift` over the road */
  const ribbon = (cols: [number | ((k: number) => number), number][], lift: number, mat: THREE.Material, uvLen: number, closed = true): THREE.Mesh => {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], nc = cols.length; let dist = 0;
    const m = closed ? ns + 1 : ns;
    for (let k = 0; k < m; k++) {
      const s = stations[k % ns];
      if (k > 0) { const q = stations[(k - 1) % ns]; dist += Math.hypot(s.x - q.x, s.z - q.z); }
      for (const [c, u] of cols) { const off = typeof c === 'number' ? c : c(k % ns); pos.push(s.x + s.nx * off, s.y + lift, s.z + s.nz * off); uv.push(u, dist / uvLen); }
    }
    for (let k = 0; k < m - 1; k++) for (let c = 0; c < nc - 1; c++) { const q = k * nc + c, r = q + nc; idx.push(q, r, q + 1, q + 1, r, r + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; return mesh;
  };
  const strip = (half: number, off: number, lift: number, mat: THREE.Material, uvLen: number, closed = true): THREE.Mesh => ribbon([[off + half, 0], [off - half, 1]], lift, mat, uvLen, closed);
  // with the civil pass the pavement runs on past the white lines to a shoulder 7.7 m out (the barrier's foot stands on it, 6.6 to 7.2 m), the
  // texture's dark edge band stretched over it; it narrows to the road's own edge where another leg of the course comes that close
  const SHOULDER = 7.7;
  const otherLegNear = (x: number, z: number, i: number, r: number): boolean => { for (let j = 0; j < n; j++) { const di = Math.min(Math.abs(j - i), n - Math.abs(j - i)); if (di >= 8 && Math.abs(P[j].x - x) < r && Math.abs(P[j].z - z) < r && Math.hypot(P[j].x - x, P[j].z - z) < r) return true; } return false; };
  const shoulderOut = (side: number): Float32Array => {
    const w = new Float32Array(ns);
    stations.forEach((s, k) => { w[k] = otherLegNear(s.x + s.nx * side * SHOULDER, s.z + s.nz * side * SHOULDER, s.i, SHOULDER) ? 6.2 : SHOULDER; });
    return w;
  };
  const shL = o.polish ? shoulderOut(1) : null, shR = o.polish ? shoulderOut(-1) : null;
  const road = o.polish ? ribbon([[(k) => shL![k], -0.035], [6.2, 0], [-6.2, 1], [(k) => -shR![k], 1.035]], 0, asphalt, 8) : strip(6.2, 0, 0, asphalt, 8);
  road.name = 'industrial-circuit-road'; group.add(road);
  if (o.polish) {
    // the shoulder's concrete edge: from the pavement's edge down into the land (0.3 m under it), or a 1.3 m fascia where the road stands higher (a
    // deck, a fill): the pavement no longer ends in a lip over the verge, and nothing shows under the barrier's foot
    const pos: number[] = [], idx: number[] = [];
    for (const [side, w] of [[1, shL!], [-1, shR!]] as [number, Float32Array][]) {
      let prev = -1;
      for (let k = 0; k <= ns; k++) {
        const s = stations[k % ns], off = w[k % ns], x = s.x + s.nx * side * off, z = s.z + s.nz * side * off;
        const g = o.ground(s.x + s.nx * side * (off + 0.6), s.z + s.nz * side * (off + 0.6));
        if (off < SHOULDER || g > s.y - 0.05) { prev = -1; continue; }                   // no shoulder here (another leg), or the land is up at the road (a cut)
        const yb = Math.max(g - 0.3, s.y - 1.3), v = pos.length / 3;
        pos.push(x, s.y + 0.005, z, x + s.nx * side * 0.08, yb, z + s.nz * side * 0.08);
        if (prev >= 0) idx.push(prev, v, prev + 1, prev + 1, v, v + 1);
        prev = v;
      }
    }
    if (idx.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const uvArr = new Float32Array((pos.length / 3) * 2);
      for (let vi = 0; vi < pos.length / 3; vi++) { uvArr[vi * 2] = (pos[vi * 3] + pos[vi * 3 + 2]) * 0.22; uvArr[vi * 2 + 1] = pos[vi * 3 + 1] * 0.35; }
      g.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      const edge = new THREE.Mesh(g, concreteStructMat(true)); edge.name = 'industrial-shoulder-edge'; edge.receiveShadow = true; group.add(edge);
    }
  }
  const paint = (c: number): THREE.Material => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  group.add(asGroundPaint(strip(0.09, -5.7, 0.03, paint(0xeeeeea), 8)), asGroundPaint(strip(0.09, 5.7, 0.03, paint(0xeeeeea), 8)));

  const railMask = new Uint8Array(n);
  // start line: a chequered band across the road at the first point
  {
    const { tx, tz } = tan(0), nx = -tz, nz = tx, p = P[0], y = yAt(0) + 0.04;
    const cells = 12, rows = 2, len = 1.2;
    for (let c = 0; c < cells; c++) for (let r = 0; r < rows; r++) {
      const off = -6.0 + (c + 0.5) * (12.0 / cells), along = (r - 0.5) * len * 0.5;
      const q = new THREE.Mesh(new THREE.PlaneGeometry(12.0 / cells, len * 0.5), paint((c + r) % 2 ? 0x111111 : 0xf2f2f2));
      q.rotation.x = -Math.PI / 2; q.rotation.z = -Math.atan2(tx, tz) + Math.PI; q.position.set(p.x + nx * off + tx * along, y, p.z + nz * off + tz * along); event.add(q);
    }
  }

  // where the course passes close to itself (a hairpin, two legs side by side) one leg's barriers would stand on the other leg's road, and the car (whose barrier
  // test only looks at the nearest leg) drove straight through them: nothing stands within 7.6 m of another part of the line
  const CELL = 12, hash = new Map<number, number[]>();
  P.forEach((p, i) => { const key = Math.floor(p.x / CELL) * 100003 + Math.floor(p.z / CELL); let a = hash.get(key); if (!a) hash.set(key, a = []); a.push(i); });
  const onOtherLeg = (x: number, z: number, i: number, r = 7.6): boolean => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of hash.get((cx + a) * 100003 + cz + b) ?? []) {
      const di = Math.min(Math.abs(j - i), n - Math.abs(j - i)); if (di < 8) continue;           // this leg itself
      if (Math.hypot(P[j].x - x, P[j].z - z) < r) return true;
    }
    return false;
  };
  /** within the road and its edge strip (6.3 m) of any point of the line, this leg included */
  const inRoad = (x: number, z: number): boolean => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of hash.get((cx + a) * 100003 + cz + b) ?? []) if (Math.hypot(P[j].x - x, P[j].z - z) < 6.3) return true;
    return false;
  };
  /** in a road crossing's mouth (the barrier opens there in free roam) */
  const inCrossing = (x: number, z: number): boolean => (o.crossings ?? []).some((c) => { const dx = x - c.x, dz = z - c.z, al = dx * c.ax + dz * c.az, ac = -dx * c.az + dz * c.ax; return Math.abs(al) < c.along && Math.abs(ac) < 12; });
  let raceFill: THREE.Object3D | null = null;
  // Continuous, strictly vertical F-shape concrete Jersey barrier walls on both sides (realistic weathered concrete + tire-scuff PBR, zero staggering or tilted blocks!)
  {
    const permanent: [number,number,number][][] = [];
    const greyRuns: [number, number, number][][] = [];
    const redRuns: [number, number, number][][] = [];
    const fillRuns: [number, number, number][][] = [];
    for (const side of [-1, 1]) {
      // Precompute smooth offset edge points at 6.9 m from centreline following exact road deck elevation
      const edge: ({ p: [number, number, number]; corner: boolean } | null)[] = [];
      let fill: [number, number, number][] = [];
      for (let i = 0; i < n; i++) {
        const { tx, tz } = tan(i), nx = -tz, nz = tx;
        const x = P[i].x + nx * side * 6.9, z = P[i].z + nz * side * 6.9;
        if (o.pitOpening?.(x,z)) {
          if (fill.length >= 2) fillRuns.push(fill);
          fill = []; edge.push(null); continue;
        }
        if (inCrossing(x, z)) {
          if (!fill.length && i > 0) { const q = tan(i - 1); fill.push([P[i - 1].x - q.tz * side * 6.9, yAt(i - 1) - 0.04, P[i - 1].z + q.tx * side * 6.9]); }
          fill.push([x, yAt(i) - 0.04, z]); edge.push(null); continue;
        }
        if (fill.length) { fill.push([x, yAt(i) - 0.04, z]); fillRuns.push(fill); fill = []; }
        if (onOtherLeg(x, z, i) || inRoad(x, z)) { edge.push(null); continue; }
        const aT = tan((i - 2 + n) % n), bT = tan((i + 2) % n);
        const turn = Math.atan2(aT.tx * bT.tz - aT.tz * bT.tx, aT.tx * bT.tx + aT.tz * bT.tz);
        const outsideTight = Math.abs(turn) > 0.22 && (turn > 0 ? -1 : 1) === side;
        // Exact smooth road edge height (barrier's -0.32 m root apron anchors solidly into sloped verges!)
        const yb = yAt(i) - 0.04;
        edge.push({ p: [x, yb, z], corner: outsideTight });
      }
      if (fill.length >= 2) fillRuns.push(fill);
      // The public road retains protection along drops and bridge decks only.
      let run: [number,number,number][] = [];
      for (let i=0;i<n;i++) {
        const a=edge[i], b=edge[(i+1)%n];
        if (a && b && Math.hypot(a.p[0]-b.p[0],a.p[2]-b.p[2]) < 26 &&
            Math.max(a.p[1]-o.ground(a.p[0],a.p[2]),b.p[1]-o.ground(b.p[0],b.p[2])) > 1.4) {
          if (!run.length) { run=[a.p]; permanent.push(run); }
          run.push(b.p);
          railMask[i] |= side<0 ? 1 : 2;
          railMask[(i+1)%n] |= side<0 ? 1 : 2;
        } else run=[];
      }
      // Split into contiguous valid runs (skipping inside-hairpin folds where consecutive edge points double back)
      let curGrey: [number, number, number][] = [];
      let curRed: [number, number, number][] = [];
      const flushGrey = (): void => { if (curGrey.length >= 2) greyRuns.push(curGrey); curGrey = []; };
      const flushRed = (): void => { if (curRed.length >= 2) redRuns.push(curRed); curRed = []; };
      for (let k = 0; k <= n; k++) {
        const i = k % n, cur = edge[i];
        if (!cur) { flushGrey(); flushRed(); continue; }
        const prevPt = cur.corner ? curRed[curRed.length - 1] : curGrey[curGrey.length - 1];
        if (prevPt) {
          const dx = cur.p[0] - prevPt[0], dz = cur.p[2] - prevPt[2], d = Math.hypot(dx, dz);
          const { tx, tz } = tan(i);
          // Break run if segment jumps across a gap or folds backward on an ultra-tight inside corner
          if (d > 26 || (d > 0.2 && (dx * tx + dz * tz) / d < 0.25)) { flushGrey(); flushRed(); }
        }
        if (cur.corner) {
          if (curGrey.length) { curGrey.push(cur.p); flushGrey(); }
          curRed.push(cur.p);
        } else {
          if (curRed.length) { curRed.push(cur.p); flushRed(); }
          curGrey.push(cur.p);
        }
      }
      flushGrey(); flushRed();
    }
    const greyWall = buildJerseyBarrierRibbon(greyRuns, concreteBarrierMaterial('grey'), 'industrial-jersey-grey');
    const redWall = buildJerseyBarrierRibbon(redRuns, concreteBarrierMaterial('red'), 'industrial-jersey-red');
    const guard = buildJerseyBarrierRibbon(permanent, concreteBarrierMaterial('grey'), 'street-deck-guard');
    if (guard) publicRails.add(guard);
    if (greyWall) event.add(greyWall);
    if (redWall) event.add(redWall);
    raceFill = fillRuns.length ? buildJerseyBarrierRibbon(fillRuns, concreteBarrierMaterial('grey'), 'industrial-jersey-race-fill') : null;
    // shown only in a race: the spatial culler sets every furniture mesh's visibility from the camera each frame, which drew it in free roam too
    if (raceFill) { raceFill.visible = false; raceFill.traverse((q) => { q.userData.noCull = true; }); event.add(raceFill); }
  }

  // tyre walls on the outside of the tight corners
  {
    const geo = new THREE.CylinderGeometry(0.36, 0.36, 0.34, 10), mat = new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.95 });
    const im = new THREE.InstancedMesh(geo, mat, 3000);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), tp = new THREE.Vector3(); let k = 0;
    for (let i = 0; i < n; i += 2) {
      const a = tan((i - 2 + n) % n), b = tan((i + 2) % n);
      const turn = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz);                  // signed: which way the road bends
      if (Math.abs(turn) < 0.16) continue;
      const side = turn > 0 ? -1 : 1, { tx, tz } = tan(i), nx = -tz, nz = tx;
      for (let row = 0; row < 3; row++) for (let h = 0; h < 3; h++) {
        if (k >= 3000) break;
        const off = 8.0 + row * 0.75, x = P[i].x + nx * side * off, z = P[i].z + nz * side * off;
        if (onOtherLeg(x, z, i) || inCrossing(x, z)) continue;
        // with the civil pass they stand on the land behind the shoulder (they hung 0.3 m over it), and none off the edge of a deck or a high fill
        const gg = o.ground(x, z); if (o.polish && yAt(i) - gg > 1.2) continue;
        tp.set(x, (o.polish ? gg + 0.17 : (o.ys ? o.ys[i] : o.ground(x, z)) + 0.2) + h * 0.34, z); im.setMatrixAt(k++, m4.compose(tp, q, sc));
      }
    }
    im.count = k; im.castShadow = true; event.add(im);
  }
  // ---- the bridge and the underpass: weathered concrete & riveted steel girder overpasses ----
  if (o.ys) {
    const conc = concreteStructMat(false);
    const steelM = girderSteelMat();
    const deckPos: number[] = [], deckUv: number[] = [], deckIdx: number[] = [];
    const wallPos: number[] = [], wallUv: number[] = [], wallIdx: number[] = [];
    const pierGeo = new THREE.BoxGeometry(2.05, 1, 2.05);
    { const pp = pierGeo.getAttribute('position') as THREE.BufferAttribute; for (let vi = 0; vi < pp.count; vi++) if (pp.getY(vi) > 0) { pp.setX(vi, pp.getX(vi) * 0.84); pp.setZ(vi, pp.getZ(vi) * 0.84); } pierGeo.computeVertexNormals(); }
    const footingGeo = new THREE.BoxGeometry(3.2, 0.9, 3.2);
    const capGeo = new THREE.BoxGeometry(15.6, 1.15, 2.55);
    const girderGeo = new THREE.BoxGeometry(0.32, 1.18, 1);
    const flangeGeo = new THREE.BoxGeometry(0.56, 0.14, 1);
    const railPostGeo = new THREE.BoxGeometry(0.14, 1.05, 0.14);
    const railBarGeo = new THREE.BoxGeometry(0.10, 0.10, 1);
    const scupperGeo = new THREE.BoxGeometry(0.36, 0.18, 0.36);
    const jointGeo = new THREE.BoxGeometry(0.34, 1.38, 0.28);
    const piers: THREE.Matrix4[] = [], footings: THREE.Matrix4[] = [], caps: THREE.Matrix4[] = [];
    const girders: THREE.Matrix4[] = [], flanges: THREE.Matrix4[] = [], posts: THREE.Matrix4[] = [], bars: THREE.Matrix4[] = [];
    const scuppers: THREE.Matrix4[] = [], joints: THREE.Matrix4[] = [];
    const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    let lastPier = -1e9, lastJoint = -1e9, dist = 0;
    // the deck's top sits well under the course's own asphalt (it was 6 cm under: the two fought in the depth buffer and the far road shimmered, a second
    // surface 'moving with the car'); the asphalt ribbon is the surface, the deck is the structure under it
    const DECK_TOP = 0.3;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, { tx, tz } = tan(i), nx = -tz, nz = tx, p = P[i], q = P[j], { tx: tx2, tz: tz2 } = tan(j), nx2 = -tz2, nz2 = tx2;
      const segLen = Math.hypot(q.x - p.x, q.z - p.z);
      if (i) dist += Math.hypot(p.x - P[i - 1].x, p.z - P[i - 1].z);
      const y = yAt(i), y2 = yAt(j), g = o.ground(p.x, p.z), g2 = o.ground(q.x, q.z);
      const dPrev = dist - segLen;
      if (y - g > 1.6 || y2 - g2 > 1.6) {
        const b = deckPos.length / 3, W2 = 7.6;
        // the civil pass: a low approach (under 5.5 m, away from the bridges over the rail and the highway) is a retained fill, not a deck on stub piers 2 m
        // over the dirt: its faces run down into the ground as concrete retaining walls, and nothing hangs under it
        const drop: number[] = [];
        const walled = !!o.polish && Math.max(y - g, y2 - g2) < 5.5 && !(o.grade ?? []).some((f) => f.kind === 'bridge' && Math.hypot(p.x - f.at[0], p.z - f.at[1]) < 45);
        for (const [px, pz, yy, ax, az] of [[p.x, p.z, y, nx, nz], [q.x, q.z, y2, nx2, nz2]] as number[][]) {
          const bl = walled ? Math.min(yy - 1.3, o.ground(px + ax * W2, pz + az * W2) - 0.4) : yy - 1.3, br = walled ? Math.min(yy - 1.3, o.ground(px - ax * W2, pz - az * W2) - 0.4) : yy - 1.3;
          deckPos.push(px + ax * W2, yy - DECK_TOP, pz + az * W2, px - ax * W2, yy - DECK_TOP, pz - az * W2, px + ax * W2, bl, pz + az * W2, px - ax * W2, br, pz - az * W2);
          drop.push((yy - DECK_TOP - bl) / 1.24 * 0.35, (yy - DECK_TOP - br) / 1.24 * 0.35);                    // the face's texture keeps its scale down a wall
        }
        const u0 = dPrev * 0.18, u1 = dist * 0.18;
        deckUv.push(u0, 0, u0, 1.5, u0, drop[0], u0, 1.5 + drop[1], u1, 0, u1, 1.5, u1, drop[2], u1, 1.5 + drop[3]);
        deckIdx.push(b, b + 4, b + 1, b + 1, b + 4, b + 5, b + 2, b + 3, b + 6, b + 3, b + 7, b + 6, b, b + 2, b + 4, b + 2, b + 6, b + 4, b + 1, b + 5, b + 3, b + 3, b + 5, b + 7);
        const yawS = Math.atan2(q.x - p.x, q.z - p.z);
        const slopeS = -Math.atan2(y2 - y, segLen || 1);
        qq.setFromEuler(new THREE.Euler(slopeS, yawS, 0, 'YXZ'));
        const mx = (p.x + q.x) * 0.5, mz = (p.z + q.z) * 0.5, my = (y + y2) * 0.5;
        const mnx = (nx + nx2) * 0.5, mnz = (nz + nz2) * 0.5;
        const ml = Math.hypot(mnx, mnz) || 1;
        const ex = mnx / ml, ez = mnz / ml;
        for (const side of [-1, 1]) {
          const ox = mx + ex * side * (W2 + 0.08), oz = mz + ez * side * (W2 + 0.08);
          posts.push(m4.compose(new THREE.Vector3(p.x + nx * side * (W2 + 0.08), y + 0.55, p.z + nz * side * (W2 + 0.08)), qq, new THREE.Vector3(1, 1, 1)).clone());
          bars.push(m4.compose(new THREE.Vector3(ox, my + 1.05, oz), qq, new THREE.Vector3(1, 1, segLen + 0.2)).clone());
          bars.push(m4.compose(new THREE.Vector3(ox, my + 0.62, oz), qq, new THREE.Vector3(1, 1, segLen + 0.2)).clone());
          if (walled) continue;                                                                    // a wall: no girders or drains on its face
          girders.push(m4.compose(new THREE.Vector3(ox, my - 0.68, oz), qq, new THREE.Vector3(1, 1, segLen + 0.25)).clone());
          flanges.push(m4.compose(new THREE.Vector3(ox, my - 0.12, oz), qq, new THREE.Vector3(1, 1, segLen + 0.25)).clone());
          flanges.push(m4.compose(new THREE.Vector3(ox, my - 1.24, oz), qq, new THREE.Vector3(1, 1, segLen + 0.25)).clone());
          if (i % 2 === 0) scuppers.push(m4.compose(new THREE.Vector3(ox + ex * side * 0.14, my - 1.18, oz + ez * side * 0.14), qq, new THREE.Vector3(1, 1, 1)).clone());
        }
        if (!walled && dist - lastJoint > 26) {
          lastJoint = dist;
          for (const side of [-1, 1]) joints.push(m4.compose(new THREE.Vector3(p.x + nx * side * (W2 + 0.12), y - 0.68, p.z + nz * side * (W2 + 0.12)), qq, new THREE.Vector3(1, 1, 1)).clone());
        }
        if (!walled && y - g > 2 && dist - lastPier > 26) {
          // Keep bridge piers off any highway/railway passing underneath the overpass!
          const nearCrossing = (o.grade ?? []).some((f) => f.kind === 'bridge' && Math.hypot(p.x - f.at[0], p.z - f.at[1]) < 18);
          const blockedPier = nearCrossing || (o.pierClear && (!o.pierClear(p.x + nx * 4.2, p.z + nz * 4.2) || !o.pierClear(p.x - nx * 4.2, p.z - nz * 4.2)));
          if (!blockedPier) {
            lastPier = dist; const h = y - 1.3 - (g - 0.5);
            const pierQ = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(tx, tz));
            for (const off of [-4.2, 4.2]) {
              piers.push(m4.compose(new THREE.Vector3(p.x + nx * off, g - 0.5 + h / 2, p.z + nz * off), pierQ, new THREE.Vector3(1, h, 1)).clone());
              footings.push(m4.compose(new THREE.Vector3(p.x + nx * off, g - 0.05, p.z + nz * off), pierQ, new THREE.Vector3(1, 1, 1)).clone());
            }
            caps.push(m4.compose(new THREE.Vector3(p.x, y - 1.3 - 0.58, p.z), pierQ, new THREE.Vector3(1, 1, 1)).clone());
          }
        }
      }
      // retaining walls: in the cutting, from the road up to the ground beside it, both sides (metric UVs!)
      for (const side of [-1, 1]) {
        const off = o.polish ? SHOULDER + 0.05 : 8.4, ax = p.x + nx * side * off, az = p.z + nz * side * off, bx = q.x + nx2 * side * off, bz = q.z + nz2 * side * off;
        const ga = o.ground(ax, az), gb = o.ground(bx, bz);
        if (ga - y < 0.8 && gb - y2 < 0.8) continue;
        if (inCrossing(ax, az) || inCrossing(bx, bz)) continue;
        const b = wallPos.length / 3;
        const topA = Math.max(y, ga) + 0.9, topB = Math.max(y2, gb) + 0.9;
        wallPos.push(ax, y - 0.3, az, ax, topA, az, bx, y2 - 0.3, bz, bx, topB, bz);
        const u = dist * 0.19, wLen = (dist + segLen) * 0.19;
        wallUv.push(u, 0, u, (topA - (y - 0.3)) * 0.19, wLen, 0, wLen, (topB - (y2 - 0.3)) * 0.19);
        wallIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    const mk = (pos: number[], uvArr: number[], idx: number[], m: THREE.Material, name: string): void => {
      if (!idx.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
      g.setIndex(idx); g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, m); mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
    };
    const dm = concreteStructMat(true);
    mk(deckPos, deckUv, deckIdx, dm, 'industrial-bridge-deck');
    if (wallIdx.length) {
      const maps = industrialMaps('board-concrete');
      const wall = new THREE.MeshStandardMaterial({
        map:loadStructTex(maps.base,true), normalMap:loadStructTex(maps.normal,false),
        normalScale:new THREE.Vector2(.72,.72),roughnessMap:loadStructTex(maps.roughness,false),
        roughness:1,metalness:0,side:THREE.DoubleSide,
      });
      mk(wallPos,wallUv,wallIdx,wall,'industrial-retaining-walls');
    }
    const inst = (geo: THREE.BufferGeometry, list: THREE.Matrix4[], m: THREE.Material, name: string): void => { if (!list.length) return; const im = new THREE.InstancedMesh(geo, m, list.length); list.forEach((x, k) => im.setMatrixAt(k, x)); im.name = name; im.castShadow = im.receiveShadow = true; group.add(im); };
    inst(pierGeo, piers, conc, 'industrial-bridge-piers');
    inst(footingGeo, footings, conc, 'industrial-bridge-footings');
    inst(capGeo, caps, conc, 'industrial-bridge-pier-caps');
    inst(girderGeo, girders, steelM, 'industrial-bridge-steel-girders');
    inst(flangeGeo, flanges, steelM, 'industrial-bridge-steel-flanges');
    inst(railPostGeo, posts, steelM, 'industrial-bridge-rail-posts');
    inst(railBarGeo, bars, steelM, 'industrial-bridge-rail-bars');
    inst(scupperGeo, scuppers, steelM, 'industrial-bridge-scuppers');
    inst(jointGeo, joints, steelM, 'industrial-bridge-expansion-joints');
    // the rail bridge over the underpass: where the road is deepest below the ground, a weathered steel girder span carrying the railway across the cutting
    // (highway underpasses marked `road: true` are spanned by the highway's own concrete overpass bridge in countryScenes)
    for (const f of (o.grade ?? []).filter((g) => g.kind === 'underpass' && !g.road)) {
      let deep = 0, bd = 1e18; P.forEach((p, i) => { const d = (p.x - f.at[0]) ** 2 + (p.z - f.at[1]) ** 2; if (d < bd) { bd = d; deep = i; } });
      const jf = (o.grade ?? []).indexOf(f), lv = o.levels?.[jf];
      // the rail's own height (the ground there is cut away); with the civil pass the rail's surveyed level (the floor under it may sit deeper than the clearance asks)
      const { tx, tz } = tan(deep), p = P[deep], yr = o.polish && lv !== undefined ? lv : o.ys[deep] + f.clear + 1.4;
      const span = new THREE.Group(); span.name = 'industrial-rail-bridge'; span.position.set(p.x, yr, p.z); span.rotation.y = Math.atan2(tx, tz);
      // local z along the road; the span runs across it (local x)
      const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): void => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = me.receiveShadow = true; span.add(me); };
      const SPAN = 64;                                                                            // across the whole open cutting
      const rs = o.polish ? o.railSpans?.[jf] : undefined;
      if (rs && rs.pts.length >= 2) {
        // a through plate-girder span along the railway's own alignment, bank to bank, one straight girder piece per rail sample (the line curves); the
        // line's ballast, sleepers and rails lie on its deck plate (top 0.62 m under the rail head, where the ballast's shoulders reach) where the trains run
        const W = rs.half + 0.15, paint = steelM, R = rs.pts;
        const bridge = new THREE.Group(); bridge.name = 'industrial-rail-bridge';
        const segs = new THREE.Group(); segs.name = 'rail-bridge-girders'; bridge.add(segs);
        const stiffAt: THREE.Matrix4[] = [], crossAt: THREE.Matrix4[] = [];
        const webGeo = new THREE.BoxGeometry(1, 2.6, 0.05), flangeGeo2 = new THREE.BoxGeometry(1, 0.06, 0.7), plateGeo = new THREE.BoxGeometry(1, 0.12, 2 * W - 0.1);
        for (let k = 0; k + 1 < R.length; k++) {
          const [x0, z0, y0] = R[k], [x1, z1, y1] = R[k + 1], L = Math.hypot(x1 - x0, z1 - z0), ax = (x1 - x0) / L, az = (z1 - z0) / L;
          const g3 = new THREE.Group(); g3.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); g3.rotation.set(0, Math.atan2(-az, ax), Math.atan2(y1 - y0, L), 'YXZ');
          const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number): void => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.scale.x = sx; me.castShadow = me.receiveShadow = true; g3.add(me); };
          const SP = L + 0.35;                                                                   // the pieces overlap a little at the joints (the line bends there)
          for (const sz of [-W, W]) { put(webGeo, paint, 0, 0.1, sz, SP); for (const fy of [-1.2, 1.4]) put(flangeGeo2, paint, 0, fy, sz, SP); }
          put(plateGeo, paint, 0, -0.68, 0, SP);
          g3.updateMatrixWorld();
          for (let x = -L / 2 + 1; x <= L / 2 - 0.5; x += 2) for (const sz of [-W - 0.15, W + 0.15]) stiffAt.push(g3.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(x, 0.1, sz)));
          for (let x = -L / 2 + 1.25; x < L / 2; x += 2.5) crossAt.push(g3.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(x, -0.98, 0)));
          segs.add(g3);
        }
        const many2 = (geo: THREE.BufferGeometry, at: THREE.Matrix4[], name: string): void => { const im = new THREE.InstancedMesh(geo, paint, at.length); at.forEach((m, k) => im.setMatrixAt(k, m)); im.name = name; im.castShadow = im.receiveShadow = true; bridge.add(im); };
        many2(new THREE.BoxGeometry(0.04, 2.5, 0.24), stiffAt, 'rail-bridge-stiffeners');
        many2(new THREE.BoxGeometry(0.28, 0.44, 2 * W - 0.1), crossAt, 'rail-bridge-cross-girders');
        // supports at the joints: wall abutments at both ends, and a hammerhead pier at the joint nearest the course on each side that stands 10 m clear of it
        const dCourse = (x: number, z: number): number => { let d = 1e9; for (const q of P) d = Math.min(d, Math.hypot(q.x - x, q.z - z)); return d; };
        const dj = R.map((q) => dCourse(q[0], q[1])), kMid = dj.indexOf(Math.min(...dj));
        const sup: [number, boolean][] = [[0, true], [R.length - 1, true]];
        for (const dir of [-1, 1]) for (let k = kMid + dir; k > 0 && k < R.length - 1; k += dir) if (dj[k] >= 10) { sup.push([k, false]); break; }
        for (const [k, end] of sup) {
          const [x, z, y] = R[k], a = R[Math.max(0, k - 1)], b = R[Math.min(R.length - 1, k + 1)], yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
          const top = y - 1.23, base = o.ground(x, z) - 0.4; if (top - base < 0.3) continue;
          const sp2 = new THREE.Group(); sp2.position.set(x, 0, z); sp2.rotation.y = yaw;
          const putS = (geo: THREE.BufferGeometry, yy: number): void => { const me = new THREE.Mesh(geo, conc); me.position.y = yy; me.castShadow = me.receiveShadow = true; sp2.add(me); };
          if (end) putS(new THREE.BoxGeometry(2.4, top - base, 2 * W + 2), base + (top - base) / 2);
          else { putS(new THREE.BoxGeometry(1.6, 1.1, 2 * W + 1.2), top - 0.55); const hc = top - 1.1 - base; if (hc > 0.3) putS(new THREE.BoxGeometry(1.3, hc, 3.0), base + hc / 2); }
          bridge.add(sp2);
        }
        bridge.updateMatrixWorld(true); group.add(bridge);
        continue;
      }
      if (o.polish) {
        const paint = steelM, ballast = ballastStructMat();
        const railM = new THREE.MeshStandardMaterial({ color: 0x5c534a, roughness: 0.36, metalness: 0.85 }), sleeperM = concreteStructMat(false);
        const many = (geo: THREE.BufferGeometry, m: THREE.Material, at: number[][], name: string): void => { const im = new THREE.InstancedMesh(geo, m, at.length); const mm = new THREE.Matrix4(); at.forEach((q, k) => im.setMatrixAt(k, mm.makeTranslation(q[0], q[1], q[2]))); im.name = name; im.castShadow = im.receiveShadow = true; span.add(im); };
        for (const sz of [-2.9, 2.9]) {
          add(new THREE.BoxGeometry(SPAN, 2.6, 0.05), paint, 0, 0.3, sz);                             // web
          for (const fy of [-1.0, 1.6]) add(new THREE.BoxGeometry(SPAN, 0.06, 0.7), paint, 0, fy, sz);  // flanges
        }
        const stiff: number[][] = [], cross: number[][] = [], sleepers: number[][] = [];
        for (let x = -SPAN / 2 + 1; x <= SPAN / 2 - 1; x += 2) for (const sz of [-3.05, 3.05]) stiff.push([x, 0.3, sz]);
        for (let x = -SPAN / 2 + 1.25; x < SPAN / 2; x += 2.5) cross.push([x, -0.66, 0]);
        for (let x = -SPAN / 2 + 0.4; x < SPAN / 2; x += 0.65) sleepers.push([x, -0.02, 0]);
        many(new THREE.BoxGeometry(0.04, 2.5, 0.24), paint, stiff, 'rail-bridge-stiffeners');
        many(new THREE.BoxGeometry(0.28, 0.62, 5.75), paint, cross, 'rail-bridge-cross-girders');
        add(new THREE.BoxGeometry(SPAN, 0.12, 5.6), paint, 0, -0.3, 0);                              // deck plate
        add(new THREE.BoxGeometry(SPAN, 0.24, 4.4), ballast, 0, -0.12, 0);                           // ballast
        many(new THREE.BoxGeometry(0.24, 0.14, 2.6), sleeperM, sleepers, 'rail-bridge-sleepers');
        for (const sz of [-0.72, 0.72]) add(new THREE.BoxGeometry(SPAN, 0.15, 0.07), railM, 0, 0.12, sz);
        // piers on the cutting floor: hammerheads clear of the road and its shoulders (11 m out), walls where the cutting's sides rise (30 m out)
        const floor = yAt(deep) - 0.42 - 0.3 - yr + 0.2, capY = -1.03 - 0.55;
        for (const sx of [-11, 11]) {
          add(new THREE.BoxGeometry(1.6, 1.1, 7.4), conc, sx, capY, 0);
          const hc = capY - 0.55 - floor; if (hc > 0.3) add(new THREE.BoxGeometry(1.3, hc, 3.0), conc, sx, floor + hc / 2, 0);
        }
        for (const sx of [-30, 30]) { const hw = -1.03 - floor; if (hw > 0.3) add(new THREE.BoxGeometry(2.4, hw, 7.6), conc, sx, floor + hw / 2, 0); }
        span.position.y -= 0.2;                                                                   // yr is the rail head: the rails' tops at it
        span.updateMatrixWorld(); group.add(span);
        continue;
      }
      add(new THREE.BoxGeometry(SPAN, 1.1, 7), conc, 0, -0.75, 0);                               // deck slab
      for (const sz of [-3.3, 3.3]) add(new THREE.BoxGeometry(SPAN, 1.9, 0.5), steelM, 0, -1.6, sz); // girders
      for (const sz of [-3.5, 3.5]) add(new THREE.BoxGeometry(SPAN, 1.1, 0.25), steelM, 0, 0.55, sz); // parapets
      // piers: either side of the road (clear of the barriers) and halfway out, standing on the cutting floor
      const floor = yAt(deep) - 0.42 - 0.3 - yr;
      for (const sx of [-11, 11, -30, 30]) { const h = -2.55 - floor; if (h > 0.5) add(new THREE.BoxGeometry(1.8, h, 5), conc, sx, floor + h / 2, 0); }
      span.updateMatrixWorld(); group.add(span);
    }
  }
  return { group, road, path: P, raceFill, event, publicRails, railMask };
}
