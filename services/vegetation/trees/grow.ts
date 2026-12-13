// Plajah Vegetation — tree grower (docs/plajah-vegetation.md §2, phase 2).
//
// Space colonization (Runions et al. 2007) inside the species' crown hull: attractor points fill the crown shape measured
// from the art (front profile × side depth), branches grow toward them and stop when they arrive, so the silhouette IS
// the art's while the structure is botanical. Radii follow the pipe model (Leonardo: parent r^n = Σ child r^n), branch
// order comes from which child continues its parent, and every node records the root of its branch and its distance
// along the tree — the wind skinning (trees/mesh.ts) sways trunk, branches and twigs about those pivots.
//
// Pure TypeScript (no three.js): deterministic for a (species, seed), unit-tested in node.
import { profileAt, type TreeSpecies } from '../species';

export interface TreeNode {
  x: number; y: number; z: number;
  parent: number;
  children: number[];
  radius: number;
  /** 0 = trunk, 1 = limbs off the trunk, 2 = branches off limbs … */
  order: number;
  /** Index of the node this node's branch starts from (its pivot for sway). */
  branchRoot: number;
  /** Path length from the base, metres. */
  dist: number;
  /** Root (above-ground buttress roots) rather than trunk/crown. */
  root?: boolean;
}

export interface TreeLeaf {
  x: number; y: number; z: number;
  /** Facing (unit): out of the crown, up/out for conifer shelves, or down for hanging species. */
  nx: number; ny: number; nz: number;
  /** Twig node it hangs from. */
  node: number;
  size: number;
  /** Atlas cell index and a flutter phase 0…1. */
  cell: number; phase: number;
  /** Roll about the facing, radians. */
  roll: number;
  /** Baked crown self-occlusion / sky openness [0.28..1.0] (dark inside core, bright at sunlit rim/tips). */
  ao?: number;
  /** Optional unit shoot direction along which horizontal conifer fronds extend (so fronds align with boughs). */
  dirX?: number; dirY?: number; dirZ?: number;
}

export interface TreeSkeleton {
  species: string;
  seed: number;
  nodes: TreeNode[];
  leaves: TreeLeaf[];
  height: number;
  /** Crown centre (x, z) at each height is the trunk's lean line; kept for leaf facing and impostor framing. */
  crownCenter: { x: number; z: number };
}

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const norm = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l] as const; };

export interface GrowOptions {
  /** Scale on the species height (instances vary ±15% by default via the seed). */
  scale?: number;
  /** Fewer attractors / coarser step for distant or low-tier trees (1 = full). */
  detail?: number;
}

export function growTree(sp: TreeSpecies, seed: number, opt: GrowOptions = {}): TreeSkeleton {
  if (sp.growth === 'conifer') return growConifer(sp, seed, opt);
  const R = rng(seed * 7919 + 17);
  const H = sp.height * (opt.scale ?? (0.85 + R() * 0.3));
  const detail = Math.max(0.2, Math.min(1, opt.detail ?? 1));
  const step = sp.crown.step * (H / sp.height) / Math.sqrt(detail);
  const kill = sp.crown.kill * (H / sp.height), infl = sp.crown.influence * (H / sp.height);
  const nodes: TreeNode[] = [];
  const add = (x: number, y: number, z: number, parent: number, extra: Partial<TreeNode> = {}) => {
    const p = parent >= 0 ? nodes[parent] : null;
    const n: TreeNode = { x, y, z, parent, children: [], radius: 0, order: 0, branchRoot: 0, dist: p ? p.dist + Math.hypot(x - p.x, y - p.y, z - p.z) : 0, ...extra };
    nodes.push(n);
    if (p) p.children.push(nodes.length - 1);
    return nodes.length - 1;
  };

  // ── trunk: base to crown base, leaning and wandering ──
  const leanA = R() * Math.PI * 2, leanM = sp.trunk.lean * H;
  const trunkAt = (t: number) => {
    const w = sp.trunk.wobble * H * 0.04;
    return {
      x: Math.cos(leanA) * leanM * Math.pow(t, 1.4) + Math.sin(t * 7.1 + seed) * w * t,
      z: Math.sin(leanA) * leanM * Math.pow(t, 1.4) + Math.cos(t * 6.3 + seed * 1.7) * w * t,
    };
  };
  const crownY0 = sp.trunk.crownBase * H;
  let tip = add(0, 0, 0, -1);
  const trunkSteps = Math.max(2, Math.round(crownY0 / step));
  for (let i = 1; i <= trunkSteps; i++) {
    const t = i / trunkSteps, p = trunkAt(t * sp.trunk.crownBase);
    tip = add(p.x, t * crownY0, p.z, tip);
  }
  const top = trunkAt(1);
  void top;
  // ── scaffold limbs (old growth): the trunk runs on up through the crown and throws a few giant limbs out and up;
  //    the crown then colonizes from them, so the pipe model makes them as thick as the twigs they carry demand ──
  const limbN = Math.round((sp.crown.limbs ?? 0) * (detail < 0.5 ? 0.7 : 1));
  if (limbN > 0) {
    const yTop = sp.crown.profile[sp.crown.profile.length - 1].y * H * 0.82, trunkIdx: number[] = [tip];
    while (nodes[tip].y < yTop) { const ny = nodes[tip].y + step, p = trunkAt(Math.min(1, ny / H)); tip = add(p.x, ny, p.z, tip); trunkIdx.push(tip); }
    const rW = Math.max(...sp.crown.profile.map((p) => p.r)) * H;
    for (let i = 0; i < limbN; i++) {
      const f = (i + 0.3 + R() * 0.4) / limbN, yAt = crownY0 + (yTop - crownY0) * f * 0.85;
      let from = trunkIdx[0]; for (const t of trunkIdx) if (Math.abs(nodes[t].y - yAt) < Math.abs(nodes[from].y - yAt)) from = t;
      const az = i * 2.39996 + R() * 0.5, el = 0.12 + R() * 0.35 + f * 0.25;
      const L = rW * (0.75 + R() * 0.35) * (1 - f * 0.45), n = Math.max(3, Math.round(L / step));
      let x = nodes[from].x, y = nodes[from].y, z = nodes[from].z, prev = from, dx = Math.cos(az) * Math.cos(el), dy = Math.sin(el), dz = Math.sin(az) * Math.cos(el) * sp.crown.depthScale;
      for (let s = 1; s <= n; s++) {
        // the limb kinks and wanders, and turns up toward the light along its length
        [dx, dy, dz] = norm(dx + (R() - 0.5) * 0.25, dy + 0.05 + sp.crown.gravitropism * 0.06, dz + (R() - 0.5) * 0.25);
        x += dx * step; y += dy * step; z += dz * step; prev = add(x, y, z, prev);
      }
    }
  }

  // ── attractors filling the crown hull (front profile × side depth), denser where the crown is wider ──
  const prof = sp.crown.profile;
  const y0 = Math.max(prof[0].y, sp.trunk.crownBase * 0.9), y1 = prof[prof.length - 1].y;
  const rMax = Math.max(...prof.map((p) => p.r)) || 0.1;
  const att: [number, number, number][] = [];
  const want = Math.round(sp.crown.attractors * detail);
  for (let guard = 0; att.length < want && guard < want * 40; guard++) {
    const yf = y0 + (y1 - y0) * R(), rf = profileAt(prof, yf);
    if (R() > (rf / rMax) ** 2) continue;                 // area-weighted
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * rf * H;
    const c = trunkAt(yf);
    att.push([c.x + Math.cos(a) * d, yf * H, c.z + Math.sin(a) * d * sp.crown.depthScale]);
  }

  // ── colonize ──
  const cell = infl, key = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const grid = new Map<string, number[]>();
  const index = (i: number) => { const n = nodes[i], k = key(n.x, n.y, n.z); let b = grid.get(k); if (!b) grid.set(k, (b = [])); b.push(i); };
  nodes.forEach((_, i) => index(i));
  const alive = new Uint8Array(att.length).fill(1);
  let remaining = att.length;
  for (let iter = 0; iter < 400 && remaining > 0; iter++) {
    const pull = new Map<number, [number, number, number, number]>();
    for (let a = 0; a < att.length; a++) {
      if (!alive[a]) continue;
      const [ax, ay, az] = att[a];
      let best = -1, bd = infl * infl;
      const cx = Math.floor(ax / cell), cy = Math.floor(ay / cell), cz = Math.floor(az / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const b = grid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!b) continue;
        for (const i of b) {
          const n = nodes[i], d2 = (n.x - ax) ** 2 + (n.y - ay) ** 2 + (n.z - az) ** 2;
          if (d2 < kill * kill) { alive[a] = 0; remaining--; best = -2; break; }
          if (d2 < bd) { bd = d2; best = i; }
        }
        if (best === -2) break;
      }
      if (best < 0) continue;
      const n = nodes[best], [ux, uy, uz] = norm(ax - n.x, ay - n.y, az - n.z);
      const p = pull.get(best) ?? [0, 0, 0, 0];
      pull.set(best, [p[0] + ux, p[1] + uy, p[2] + uz, p[3] + 1]);
    }
    if (!pull.size) {
      // nothing within reach yet: the trunk keeps climbing toward the crown
      const n = nodes[tip];
      if (n.y > y1 * H) break;
      const p = trunkAt(Math.min(1, (n.y + step) / H));
      tip = add(p.x, n.y + step, p.z, tip); index(tip);
      continue;
    }
    let grew = 0;
    for (const [i, [sx, sy, sz]] of pull) {
      const n = nodes[i];
      let [dx, dy, dz] = norm(sx, sy, sz);
      [dx, dy, dz] = norm(dx + (R() - 0.5) * 0.12, dy + sp.crown.gravitropism * 0.35, dz + (R() - 0.5) * 0.12);
      const x = n.x + dx * step, y = n.y + dy * step, z = n.z + dz * step;
      if (n.children.some((c) => (nodes[c].x - x) ** 2 + (nodes[c].y - y) ** 2 + (nodes[c].z - z) ** 2 < (step * 0.3) ** 2)) continue;
      const j = add(x, Math.max(0.3, y), z, i); index(j); grew++;
    }
    if (!grew) break;
  }

  // ── radii by the pipe model, then scaled so the trunk base has the species' radius ──
  const nPipe = sp.branches.pipe;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    n.radius = n.children.length ? Math.pow(n.children.reduce((s, c) => s + Math.pow(nodes[c].radius, nPipe), 0), 1 / nPipe) : 1;
  }
  const k = sp.trunk.radius / nodes[0].radius;
  for (const n of nodes) n.radius = Math.max(sp.branches.tipRadius, n.radius * k);

  // ── order and branch roots: the thickest child continues its parent ──
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (i === 0) { n.order = 0; n.branchRoot = 0; }
    if (!n.children.length) continue;
    const main = n.children.reduce((a, b) => (nodes[b].radius > nodes[a].radius ? b : a), n.children[0]);
    for (const c of n.children) {
      const ch = nodes[c];
      if (c === main) { ch.order = n.order; ch.branchRoot = n.branchRoot; }
      else { ch.order = n.order + 1; ch.branchRoot = i; }
    }
  }

  // ── buttress roots: short arching chains from the base out to the ground ──
  // they leave the trunk well above the ground (the art's root mass rises a trunk-width or more) and arch out
  const tr = sp.trunk.radius * (H / sp.height);
  const bt = sp.trunk.buttress ?? 0;
  if (bt > 0) {
    // old-growth buttresses (the Cyber Forest sheets): roots leave the trunk high, run out as twisting walls, fork, and
    // dive into the ground at their ends
    for (let r = 0; r < sp.trunk.roots; r++) {
      let a = (r / sp.trunk.roots) * Math.PI * 2 + (R() - 0.5) * 0.5;
      const reach = tr * sp.trunk.rootReach * (0.75 + R() * 0.6), rise = tr * (1.0 + R() * 0.9) * (0.6 + bt * 0.4);
      const steps = 9, drift = (R() - 0.5) * 0.5;
      let prev = 0;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps, d = tr * 0.6 + (reach - tr * 0.6) * Math.pow(t, 0.75);
        a += drift / steps + (R() - 0.5) * 0.06;
        const y = rise * (1 - t) * (1 - t) - (t > 0.8 ? (t - 0.8) * tr * 2.2 : 0);
        prev = add(Math.cos(a) * d, y, Math.sin(a) * d, prev, { root: true, order: 1, branchRoot: 0 });
        nodes[prev].radius = tr * 0.5 * Math.pow(1 - t * 0.88, 1.1);
        // a fork part-way out: a thinner root peeling off to one side
        if ((s === 4 || s === 6) && R() < 0.65) {
          let fa = a + (R() < 0.5 ? -1 : 1) * (0.35 + R() * 0.35), fp = prev; const fy = y, fd = d, fr = nodes[prev].radius * 0.62;
          for (let k = 1; k <= 4; k++) {
            const u = k / 4, dd = fd + reach * 0.32 * u; fa += (R() - 0.5) * 0.1;
            fp = add(Math.cos(fa) * dd, fy * (1 - u) * (1 - u) - (u > 0.7 ? (u - 0.7) * tr : 0), Math.sin(fa) * dd, fp, { root: true, order: 2, branchRoot: 0 });
            nodes[fp].radius = fr * (1 - u * 0.8);
          }
        }
      }
    }
  }
  for (let r = 0; r < (bt > 0 ? 0 : sp.trunk.roots); r++) {
    const a = (r / sp.trunk.roots) * Math.PI * 2 + (R() - 0.5) * 0.6, reach = tr * sp.trunk.rootReach * (0.7 + R() * 0.6);
    const rise = tr * (1.6 + R() * 1.6);
    let prev = 0;
    for (let s = 1; s <= 6; s++) {
      const t = s / 6, d = tr * 0.7 + (reach - tr * 0.7) * Math.pow(t, 0.8), y = rise * (1 - t) * (1 - t) * (1 + 0.3 * Math.sin(t * Math.PI));
      prev = add(Math.cos(a) * d, y, Math.sin(a) * d, prev, { root: true, order: 1, branchRoot: 0 });
      nodes[prev].radius = tr * 0.55 * (1 - t * 0.85);
    }
  }

  // ── leaf cards at the twigs ──
  const leaves: TreeLeaf[] = [];
  const [cellsX, cellsY] = sp.leaves.cells;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.root || n.order === 0) continue;
    const isTip = n.children.length === 0, fine = n.radius < sp.branches.tipRadius * 2.2;
    if (!isTip && !(fine && R() < 0.35)) continue;
    const c = trunkAt(Math.min(1, n.y / H));
    for (let k2 = 0; k2 < (isTip ? sp.leaves.perTip : 1); k2++) {
      const size = sp.leaves.size * (1 + (R() - 0.5) * 2 * sp.leaves.sizeJitter) * (H / sp.height);
      const jx = (R() - 0.5) * size * 0.6, jy = (R() - 0.5) * size * 0.4, jz = (R() - 0.5) * size * 0.6;
      const lx = n.x + jx, ly = n.y + jy, lz = n.z + jz;
      const [nx, ny, nz] = sp.leaves.hang ? norm((R() - 0.5) * 0.3, -1, (R() - 0.5) * 0.3) : norm(n.x - c.x + jx, (n.y - H * 0.55) * 0.4 + size * 0.3, n.z - c.z + jz);
      // Baked crown depth AO: outer sunlit shell & upper crown stay bright (1.0); dense inner core & underside darken (~0.36)
      const yf = Math.max(0, Math.min(1, ly / H));
      const hullR = Math.max(0.35, profileAt(prof, yf) * H);
      const radFrac = Math.min(1, Math.hypot(lx - c.x, (lz - c.z) / Math.max(0.25, sp.crown.depthScale)) / hullR);
      const hFrac = Math.max(0, Math.min(1, (yf - sp.trunk.crownBase) / Math.max(0.15, 1 - sp.trunk.crownBase)));
      const ao = Math.max(0.34, Math.min(1, 0.34 + 0.66 * (radFrac * 0.58 + hFrac * 0.42)));
      leaves.push({ x: lx, y: ly, z: lz, nx, ny, nz, node: i, size, cell: Math.floor(R() * cellsX * cellsY), phase: R(), roll: R() * Math.PI * 2, ao });
    }
  }
  // inner fill: clusters along the crown's inner branches too, so a dense crown is not a hollow shell of tip cards with
  // bare limbs showing through. Its own random stream, so species without it grow exactly as before.
  if (sp.leaves.inner) {
    const R2 = rng(seed * 104729 + 31), cb = sp.trunk.crownBase * H;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.root || n.order === 0 || n.children.length === 0 || n.y < cb) continue;
      if (n.radius > sp.branches.tipRadius * 7 || R2() > sp.leaves.inner) continue;
      const c = trunkAt(Math.min(1, n.y / H));
      const size = sp.leaves.size * 1.15 * (1 + (R2() - 0.5) * 2 * sp.leaves.sizeJitter) * (H / sp.height);
      const jx = (R2() - 0.5) * size, jy = (R2() - 0.5) * size * 0.5, jz = (R2() - 0.5) * size;
      const [nx, ny, nz] = norm(n.x - c.x + jx, (n.y - H * 0.55) * 0.4 + size * 0.5, n.z - c.z + jz);
      leaves.push({ x: n.x + jx, y: n.y + jy, z: n.z + jz, nx, ny, nz, node: i, size, cell: Math.floor(R2() * cellsX * cellsY), phase: R2(), roll: R2() * Math.PI * 2 });
    }
  }

  let maxY = 0; for (const n of nodes) maxY = Math.max(maxY, n.y);
  return { species: sp.id, seed, nodes, leaves, height: maxY, crownCenter: { x: top.x, z: top.z } };
}

/**
 * Photoreal Conifer Whorl Grower (Douglas Fir, Sitka/Nordic Spruce, Western Red Cedar, Pine).
 *
 * Unlike space colonization (which produces rounded broadleaf domes), real conifers grow a straight
 * central monopodial leader trunk with ascending tiered horizontal/drooping bough whorls separated
 * by sky gaps, lateral 2nd-order branch fans, bare lower trunks with weathered deadwood stubs,
 * and bough-aligned needle frond shelves carrying baked per-frond crown self-occlusion.
 */
function growConifer(sp: TreeSpecies, seed: number, opt: GrowOptions = {}): TreeSkeleton {
  const R = rng(seed * 7919 + 31);
  const H = sp.height * (opt.scale ?? (0.85 + R() * 0.3));
  const detail = Math.max(0.25, Math.min(1, opt.detail ?? 1));
  const cfg = sp.conifer ?? {
    whorls: 17,
    branchesPerWhorl: 5,
    droop: 0.28,
    tipTilt: 0.24,
    subBranches: 2,
    boughGap: 0.32,
    deadLowerStubs: 4,
  };
  const nodes: TreeNode[] = [];
  const add = (x: number, y: number, z: number, parent: number, extra: Partial<TreeNode> = {}) => {
    const p = parent >= 0 ? nodes[parent] : null;
    const n: TreeNode = {
      x, y, z, parent, children: [], radius: 0, order: 0, branchRoot: 0,
      dist: p ? p.dist + Math.hypot(x - p.x, y - p.y, z - p.z) : 0,
      ...extra,
    };
    nodes.push(n);
    if (p) p.children.push(nodes.length - 1);
    return nodes.length - 1;
  };

  // ── 1. Straight monopodial central leader trunk (base → 0.99 H) ──
  const leanA = R() * Math.PI * 2;
  const leanM = sp.trunk.lean * H;
  const trunkAt = (t: number) => {
    const w = sp.trunk.wobble * H * 0.018;
    return {
      x: Math.cos(leanA) * leanM * Math.pow(t, 1.35) + Math.sin(t * 5.2 + seed) * w * t,
      z: Math.sin(leanA) * leanM * Math.pow(t, 1.35) + Math.cos(t * 4.7 + seed * 1.4) * w * t,
    };
  };
  const trunkSegs = Math.max(10, Math.round(22 * Math.sqrt(detail)));
  let prev = add(0, 0, 0, -1, { order: 0, branchRoot: 0 });
  const trunkNodes: number[] = [prev];
  for (let i = 1; i <= trunkSegs; i++) {
    const t = i / trunkSegs;
    const p = trunkAt(t);
    prev = add(p.x, t * H * 0.985, p.z, prev, { order: 0, branchRoot: 0 });
    trunkNodes.push(prev);
  }
  const nearestTrunk = (y: number): number => {
    let best = trunkNodes[0];
    let bd = Infinity;
    for (const ti of trunkNodes) {
      const d = Math.abs(nodes[ti].y - y);
      if (d < bd) { bd = d; best = ti; }
    }
    return best;
  };

  const prof = sp.crown.profile;
  const yStart = sp.trunk.crownBase;
  const yEnd = Math.min(0.97, prof[prof.length - 1]?.y ?? 0.97);
  const leaves: TreeLeaf[] = [];
  const [cellsX, cellsY] = sp.leaves.cells;
  const scaleH = H / sp.height;

  // ── 2. Optional bare lower deadwood stubs below the live canopy (classic tall PNW Douglas Fir look) ──
  const deadStubs = Math.round((cfg.deadLowerStubs ?? 0) * detail);
  for (let d = 0; d < deadStubs; d++) {
    const yf = yStart * (0.45 + 0.5 * (d / Math.max(1, deadStubs)) + (R() - 0.5) * 0.06);
    const parent = nearestTrunk(yf * H);
    const pn = nodes[parent];
    const az = d * 2.39996 + R() * 0.8;
    const stubLen = Math.max(0.45, profileAt(prof, yStart) * H * (0.28 + R() * 0.25));
    const dx = Math.cos(az), dz = Math.sin(az);
    const mid = add(pn.x + dx * stubLen * 0.55, pn.y - stubLen * 0.14, pn.z + dz * stubLen * 0.55, parent, { order: 1, branchRoot: parent });
    add(pn.x + dx * stubLen, pn.y - stubLen * 0.34, pn.z + dz * stubLen, mid, { order: 1, branchRoot: parent });
  }

  // ── 3. Ascending tiered horizontal/drooping bough whorls with natural vertical sky gaps ──
  const whorlCount = Math.max(4, Math.round(cfg.whorls * Math.sqrt(detail)));
  const boughsPerWhorl = Math.max(3, Math.round(cfg.branchesPerWhorl * (0.7 + 0.3 * detail)));
  const subPairs = Math.max(1, Math.round(cfg.subBranches * detail));

  for (let wi = 0; wi < whorlCount; wi++) {
    const u = wi / Math.max(1, whorlCount - 1); // 0 at crown base → 1 at crown spire
    const jitterY = (R() - 0.5) * (cfg.boughGap / whorlCount) * (yEnd - yStart);
    const yf = Math.max(yStart, Math.min(yEnd, yStart + (yEnd - yStart) * u + jitterY));
    const hullR = Math.max(0.35, profileAt(prof, yf) * H);
    const parent = nearestTrunk(yf * H);
    const pn = nodes[parent];
    const baseAz = wi * 2.39996 + R() * 0.45;
    // Lower whorls have slightly fewer / longer boughs; upper whorls tighter spire shoots
    const countHere = Math.max(3, Math.round(boughsPerWhorl * (1.05 - u * 0.32)));
    const boughSegs = u > 0.78 ? 2 : 4;

    for (let bi = 0; bi < countHere; bi++) {
      const az = baseAz + (bi / countHere) * Math.PI * 2 + (R() - 0.5) * 0.38;
      const boughLen = hullR * (0.76 + R() * 0.30);
      const rx = Math.cos(az), rz = Math.sin(az) * sp.crown.depthScale;
      const sideX = -Math.sin(az), sideZ = Math.cos(az) * sp.crown.depthScale;
      // Lower boughs droop more under needle weight; upper spire boughs sweep slightly upward
      const droopHere = cfg.droop * (1.15 - u * 0.85) * (0.8 + R() * 0.4);
      const tipUp = cfg.tipTilt * (0.55 + u * 0.75);

      let cur = parent;
      let bx = pn.x, by = pn.y, bz = pn.z;
      const limbNodes: { idx: number; frac: number; dx: number; dy: number; dz: number }[] = [];

      for (let s = 1; s <= boughSegs; s++) {
        const f = s / boughSegs;
        // Parabolic arch: drops in the middle (`-droop * sin(pi*f)`), lifts at the tip (`+tipUp * f^2`)
        const dyStep = (-droopHere * Math.cos(f * Math.PI * 0.75) + tipUp * (f * 1.45 - 0.35)) * (boughLen / boughSegs);
        const stepHoriz = boughLen / boughSegs;
        const nbx = bx + rx * stepHoriz + (R() - 0.5) * stepHoriz * 0.14;
        const nby = Math.max(0.5, by + dyStep);
        const nbz = bz + rz * stepHoriz + (R() - 0.5) * stepHoriz * 0.14;
        const [ddx, ddy, ddz] = norm(nbx - bx, nby - by, nbz - bz);
        cur = add(nbx, nby, nbz, cur, { order: 1, branchRoot: parent });
        limbNodes.push({ idx: cur, frac: f, dx: ddx, dy: ddy, dz: ddz });
        bx = nbx; by = nby; bz = nbz;
      }

      // ── Lateral 2nd-order side shoots fanning left/right off each bough ──
      const pairsHere = u > 0.82 ? 1 : subPairs;
      for (let si = 0; si < pairsHere; si++) {
        const anchorEntry = limbNodes[Math.min(limbNodes.length - 1, Math.max(0, Math.floor((si + 0.45) / pairsHere * (limbNodes.length - 1))))];
        if (!anchorEntry) continue;
        const an = nodes[anchorEntry.idx];
        const sideLen = boughLen * (0.44 - si * 0.10) * (0.78 + R() * 0.35);
        for (const sign of [-1, 1] as const) {
          const splay = 0.62 + R() * 0.28;
          const [sdx, sdy, sdz] = norm(
            rx * Math.cos(splay) + sideX * sign * Math.sin(splay),
            -droopHere * 0.25 + tipUp * 0.22,
            rz * Math.cos(splay) + sideZ * sign * Math.sin(splay),
          );
          const subIdx = add(an.x + sdx * sideLen, Math.max(0.4, an.y + sdy * sideLen), an.z + sdz * sideLen, anchorEntry.idx, {
            order: 2,
            branchRoot: anchorEntry.idx,
          });
          const sn = nodes[subIdx];
          // Needle frond cards sitting cleanly along the lateral shoot fan
          const cardsOnSub = Math.max(1, Math.round(sp.leaves.perTip * (0.65 + 0.35 * (1 - u * 0.4))));
          for (let ci = 0; ci < cardsOnSub; ci++) {
            const cf = 0.42 + (ci / Math.max(1, cardsOnSub)) * 0.58;
            const lx = an.x + (sn.x - an.x) * cf;
            const ly = an.y + (sn.y - an.y) * cf + (R() - 0.5) * 0.14 * scaleH;
            const lz = an.z + (sn.z - an.z) * cf;
            const size = sp.leaves.size * (0.72 + 0.34 * (1 - u * 0.45)) * (1 + (R() - 0.5) * 2 * sp.leaves.sizeJitter) * scaleH;
            const radFrac = Math.min(1, Math.hypot(lx - pn.x, lz - pn.z) / Math.max(0.35, hullR));
            const ao = Math.max(0.32, Math.min(1, 0.30 + 0.70 * (radFrac * 0.55 + u * 0.45)));
            // Shelf normal leans outward + skyward so top catches crisp sun & underside shades deep olive
            const [nx, ny, nz] = norm(sdx * 0.55 + rx * 0.25, 0.78 + u * 0.18, sdz * 0.55 + rz * 0.25);
            leaves.push({
              x: lx, y: ly, z: lz,
              nx, ny, nz,
              node: subIdx,
              size,
              cell: Math.floor(R() * cellsX * cellsY),
              phase: R(),
              roll: (R() - 0.5) * 0.45,
              ao,
              dirX: sdx, dirY: sdy, dirZ: sdz,
            });
          }
        }
      }

      // ── Needle frond cards along the outer primary bough spine & upturned tip ──
      for (const entry of limbNodes) {
        if (entry.frac < 0.32 && u < 0.75) continue; // keep inner bough collar open so straight trunk peeks through!
        const en = nodes[entry.idx];
        const isTip = entry.frac > 0.9;
        const nCards = isTip ? Math.max(1, Math.round(sp.leaves.perTip * 0.85)) : 1;
        for (let ci = 0; ci < nCards; ci++) {
          const j = isTip ? (ci * 0.28) : 0;
          const size = sp.leaves.size * (0.82 + 0.26 * (1 - u * 0.48)) * (1 + (R() - 0.5) * 2 * sp.leaves.sizeJitter) * scaleH;
          const lx = en.x + entry.dx * size * j * 0.35 + (R() - 0.5) * size * 0.16;
          const ly = en.y + entry.dy * size * j * 0.35 + (R() - 0.5) * size * 0.10;
          const lz = en.z + entry.dz * size * j * 0.35 + (R() - 0.5) * size * 0.16;
          const radFrac = Math.min(1, Math.hypot(lx - pn.x, lz - pn.z) / Math.max(0.35, hullR));
          const ao = Math.max(0.32, Math.min(1, 0.32 + 0.68 * (radFrac * 0.58 + u * 0.42)));
          const [nx, ny, nz] = norm(rx * 0.5, 0.82, rz * 0.5);
          leaves.push({
            x: lx, y: ly, z: lz,
            nx, ny, nz,
            node: entry.idx,
            size,
            cell: Math.floor(R() * cellsX * cellsY),
            phase: R(),
            roll: (R() - 0.5) * 0.35,
            ao,
            dirX: entry.dx, dirY: entry.dy, dirZ: entry.dz,
          });
        }
      }
    }
  }

  // ── 4. Crisp conical leader spire at the very apex of the conifer ──
  const apexIdx = trunkNodes[trunkNodes.length - 1];
  const apex = nodes[apexIdx];
  for (let k = 0; k < 4; k++) {
    const az = k * (Math.PI * 0.5) + R() * 0.4;
    const [dx, dy, dz] = norm(Math.cos(az) * 0.32, 0.92, Math.sin(az) * 0.32);
    const size = sp.leaves.size * 0.62 * scaleH;
    leaves.push({
      x: apex.x + dx * size * 0.25,
      y: apex.y + size * 0.15,
      z: apex.z + dz * size * 0.25,
      nx: dx, ny: dy, nz: dz,
      node: apexIdx,
      size,
      cell: Math.floor(R() * cellsX * cellsY),
      phase: R(),
      roll: (R() - 0.5) * 0.25,
      ao: 1.0,
      dirX: dx, dirY: dy, dirZ: dz,
    });
  }

  // ── 5. Pipe-model radii & exact trunk base calibration (matches broadleaf invariants) ──
  const nPipe = sp.branches.pipe;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.children.length) {
      n.radius = Math.pow(n.children.reduce((s, c) => s + Math.pow(nodes[c].radius, nPipe), 0), 1 / nPipe);
    } else {
      n.radius = n.order === 0 ? 1.4 : 1.0;
    }
  }
  const kRad = sp.trunk.radius / Math.max(1e-6, nodes[0].radius);
  for (const n of nodes) {
    // Keep straight conifer trunk taper smooth and stately, branches slender relative to trunk
    const orderScale = n.order === 0 ? 1.0 : n.order === 1 ? 0.52 : 0.38;
    n.radius = Math.max(sp.branches.tipRadius, n.radius * kRad * orderScale);
  }
  // Enforce monotonic non-increasing radii along parent → child
  nodes[0].radius = sp.trunk.radius;
  for (let i = 1; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.parent >= 0 && !n.root) {
      n.radius = Math.min(n.radius, nodes[n.parent].radius);
    }
  }

  // ── 6. Root flare / buttresses at trunk base ──
  const tr = sp.trunk.radius * scaleH;
  for (let r = 0; r < sp.trunk.roots; r++) {
    const a = (r / sp.trunk.roots) * Math.PI * 2 + (R() - 0.5) * 0.5;
    const reach = tr * sp.trunk.rootReach * (0.7 + R() * 0.5);
    const rise = tr * (1.1 + R() * 0.9);
    let rPrev = 0;
    for (let s = 1; s <= 5; s++) {
      const t = s / 5;
      const d = tr * 0.65 + (reach - tr * 0.65) * Math.pow(t, 0.8);
      const y = rise * (1 - t) * (1 - t) - (t > 0.8 ? (t - 0.8) * tr * 1.4 : 0);
      rPrev = add(Math.cos(a) * d, y, Math.sin(a) * d, rPrev, { root: true, order: 1, branchRoot: 0 });
      nodes[rPrev].radius = tr * 0.48 * (1 - t * 0.85);
    }
  }

  let maxY = 0; for (const n of nodes) maxY = Math.max(maxY, n.y);
  const top = trunkAt(1);
  return { species: sp.id, seed, nodes, leaves, height: maxY, crownCenter: { x: top.x, z: top.z } };
}
