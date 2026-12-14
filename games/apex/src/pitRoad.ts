// The pit road at a circuit: a pit lane beside the start straight behind a pit wall, and a row of team garages, one bay per car on the grid, each with
// its team board (car number, driver, paint colour), a half-open roller door and a lit bay. The player's bay is where the broadcast intro's garage shot
// cranes up to the sky. Built from code with a handful of shared materials (about ten draws for the whole row); region.ts adds it for a race and takes it
// away when the race ends.
// Local frame: x along the straight (the direction of travel), z away from the track (towards the garages), y up; the origin is on the track's centre line.

import * as THREE from 'three/webgpu';

export interface PitTeam { name: string; number: number; color: number; isPlayer: boolean }

export interface PitRoadOpts {
  /** a point on the track's centre line beside the grid, and the direction of travel there */
  origin: THREE.Vector3;
  yaw: number;
  /** +1: garages on the right of the direction of travel, -1: on the left */
  side: 1 | -1;
  teams: PitTeam[];
  groundH(x: number, z: number): number;
  /** the track's half width there (m); the pit wall stands a little outside it */
  trackHalf?: number;
}

export interface PitBay { door: THREE.Vector3; yaw: number }

export interface PitRoad {
  group: THREE.Group;
  /** the player's bay: the middle of its door at ground level, and the direction the door faces (towards the pit lane) */
  playerBay: PitBay | null;
  dispose(): void;
}

const BAY_W = 12, BAY_D = 14, BAY_H = 6.2, DOOR_H = 4.4;

/** checks a side of the straight: how far the ground under the pit row strays from level, and whether it runs into another part of the track */
export function pitSideScore(origin: { x: number; z: number }, yaw: number, side: 1 | -1, bays: number, groundH: (x: number, z: number) => number, routeDist: (x: number, z: number) => number, trackHalf = 7, wet?: (x: number, z: number) => boolean): number {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw) * side, rz = -Math.sin(yaw) * side;
  const L = bays * BAY_W, hs: number[] = [];
  let clash = 0;
  for (let i = 0; i <= 8; i++) {
    const a = -L / 2 + (L * i) / 8;
    for (const d of [trackHalf + 6, trackHalf + 16 + BAY_D / 2, trackHalf + 16 + BAY_D]) {
      const x = origin.x + fx * a + rx * d, z = origin.z + fz * a + rz * d;
      hs.push(groundH(x, z));
      if (d > trackHalf + 10 && routeDist(x, z) < trackHalf + 4) clash++;
      if (wet?.(x, z)) clash++;                                            // no garages in the lake
    }
  }
  return Math.max(...hs) - Math.min(...hs) + clash * 6;
}

function boardTexture(teams: PitTeam[]): THREE.CanvasTexture {
  const w = 512, h = 96, c = document.createElement('canvas'); c.width = w; c.height = h * teams.length;
  const g = c.getContext('2d')!;
  teams.forEach((t, i) => {
    const y = i * h, col = '#' + t.color.toString(16).padStart(6, '0');
    g.fillStyle = '#0d0f15'; g.fillRect(0, y, w, h);
    g.fillStyle = col; g.fillRect(0, y, 104, h); g.fillRect(0, y + h - 8, w, 8);
    g.fillStyle = '#fff'; g.font = '800 62px Outfit, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(t.number), 52, y + h / 2 + 2);
    g.textAlign = 'left'; g.font = `800 ${t.isPlayer ? 52 : 46}px Outfit, sans-serif`;
    g.fillStyle = t.isPlayer ? '#ffd166' : '#ffffff';
    g.fillText(t.name.toUpperCase(), 124, y + h / 2 + 2, w - 140);
  });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

/** a box's 6 faces as plain triangles, transformed, appended to arrays (one merged geometry per material) */
class Merge {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; idx: number[] = [];
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('uv');
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    const base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); this.nor.push(v.x, v.y, v.z);
      this.uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      this.idx.push(base + i);
    }
    if (g !== geo) g.dispose();
    geo.dispose();
  }
  /** a box with its UVs remapped into [u0,u1]x[v0,v1] (for the board atlas) */
  addUvRect(geo: THREE.BufferGeometry, m: THREE.Matrix4, u0: number, v0: number, u1: number, v1: number): void {
    const u = geo.getAttribute('uv');
    for (let i = 0; i < u.count; i++) u.setXY(i, u0 + u.getX(i) * (u1 - u0), v0 + u.getY(i) * (v1 - v0));
    this.add(geo, m);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

export function buildPitRoad(o: PitRoadOpts): PitRoad {
  const n = Math.max(1, o.teams.length), half = o.trackHalf ?? 7;
  const L = n * BAY_W, LANE = 12, WALL = half + 2.2, LANE_C = WALL + 1 + LANE / 2, FRONT = WALL + 1 + LANE + 2;
  const s = o.side, yawG = o.yaw;
  const fx = Math.sin(yawG), fz = Math.cos(yawG), rx = Math.cos(yawG) * s, rz = -Math.sin(yawG) * s;
  const world = (a: number, d: number): { x: number; z: number } => ({ x: o.origin.x + fx * a + rx * d, z: o.origin.z + fz * a + rz * d });
  // one floor height for the row: the highest ground under it, so no slope buries a garage; a plinth skirts down to the ground where it falls away
  const hs: number[] = [];
  for (let i = 0; i <= 12; i++) for (const d of [WALL, LANE_C, FRONT, FRONT + BAY_D / 2, FRONT + BAY_D]) { const p = world(-L / 2 + (L * i) / 12, d); hs.push(o.groundH(p.x, p.z)); }
  hs.sort((a, b) => a - b);
  const y0 = hs[hs.length - 1] + 0.04, yMin = hs[0];

  const group = new THREE.Group(); group.name = 'pit-road';
  group.position.set(o.origin.x, y0, o.origin.z);
  // local +x = direction of travel, local +z = towards the garages
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(fx, 0, fz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(rx, 0, rz));
  group.quaternion.setFromRotationMatrix(basis);

  const concrete = new THREE.MeshStandardMaterial({ color: 0xc9c6bf, roughness: 0.86 });
  const cladding = new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.55, metalness: 0.35 });
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x34363a, roughness: 0.92 });
  const door = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.45, metalness: 0.6 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
  const paint = new THREE.MeshBasicMaterial({ color: 0xf2f2ee });
  const boardTex = boardTexture(o.teams);
  const board = new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false });

  const mConcrete = new Merge(), mClad = new Merge(), mAsphalt = new Merge(), mDoor = new Merge(), mGlow = new Merge(), mPaint = new Merge(), mBoard = new Merge();
  const at = (x: number, y: number, z: number, ry = 0): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));
  const drop = y0 - yMin + 0.6;                                          // plinth depth below the floor
  // pit lane (with entry and exit tapers), its painted edges and the speed-limit line, and the pit wall
  mAsphalt.add(new THREE.BoxGeometry(L + 60, 0.1 + drop, LANE + 2), at(0, -drop / 2, LANE_C));
  for (const z of [WALL + 1.2, WALL + 1 + LANE - 0.2]) mPaint.add(new THREE.BoxGeometry(L + 56, 0.02, 0.2), at(0, 0.06, z));
  for (const x of [-L / 2 - 26, L / 2 + 26]) mPaint.add(new THREE.BoxGeometry(0.5, 0.02, LANE), at(x, 0.06, LANE_C));
  for (let i = 0; i < n; i++) mPaint.add(new THREE.BoxGeometry(BAY_W - 2.4, 0.02, 0.18), at(-L / 2 + BAY_W * (i + 0.5), 0.06, FRONT - 4.5));   // each team's box in front of its bay
  mConcrete.add(new THREE.BoxGeometry(L + 60, 1.15 + drop, 0.6), at(0, (1.15 - drop) / 2, WALL));
  mClad.add(new THREE.BoxGeometry(L + 60, 0.25, 0.64), at(0, 1.2, WALL));
  // the garage block: back and roof, a canopy over the lane, the fascia with the team boards, and the bays
  mConcrete.add(new THREE.BoxGeometry(L + 2, BAY_H + drop, 0.5), at(0, (BAY_H - drop) / 2, FRONT + BAY_D));
  mConcrete.add(new THREE.BoxGeometry(L + 2, 0.6, BAY_D + 0.5), at(0, BAY_H + 0.3, FRONT + BAY_D / 2));
  mConcrete.add(new THREE.BoxGeometry(L + 2, 0.1 + drop, BAY_D), at(0, -drop / 2, FRONT + BAY_D / 2));
  mClad.add(new THREE.BoxGeometry(L + 2, 0.35, 5), at(0, BAY_H + 0.2, FRONT - 2.3));
  mClad.add(new THREE.BoxGeometry(L + 2, 1.5, 0.3), at(0, BAY_H - 0.55, FRONT - 0.2));
  for (let i = 0; i <= n; i++) {
    const x = -L / 2 + BAY_W * i;
    mConcrete.add(new THREE.BoxGeometry(0.6, BAY_H + drop, BAY_D), at(x, (BAY_H - drop) / 2, FRONT + BAY_D / 2));   // the walls between bays
  }
  o.teams.forEach((t, i) => {
    const x = -L / 2 + BAY_W * (i + 0.5);
    // the team board on the fascia: one row of the atlas each
    const v1 = 1 - i / n, v0 = 1 - (i + 1) / n;
    const bg = new THREE.PlaneGeometry(BAY_W - 1.6, 1.2);
    mBoard.addUvRect(bg, at(x, BAY_H - 0.55, FRONT - 0.37, Math.PI), 1, v0, 0, v1);    // turned to face the lane; u flipped to read left to right
    // lit bay behind a half-open roller door
    mGlow.add(new THREE.PlaneGeometry(BAY_W - 1.2, BAY_H - 0.9), at(x, (BAY_H - 0.9) / 2, FRONT + BAY_D - 0.3, Math.PI));
    mGlow.add(new THREE.BoxGeometry(BAY_W - 3, 0.08, 0.5), at(x, BAY_H - 1.0, FRONT + BAY_D / 2));
    const open = t.isPlayer ? 0.75 : 0.35 + ((i * 37) % 5) * 0.08;
    const doorH = DOOR_H * (1 - open);
    mDoor.add(new THREE.BoxGeometry(BAY_W - 1.4, doorH, 0.12), at(x, DOOR_H - doorH / 2, FRONT + 0.3));
    mClad.add(new THREE.BoxGeometry(BAY_W - 1.0, BAY_H - DOOR_H - 1.4, 0.2), at(x, DOOR_H + (BAY_H - DOOR_H - 1.4) / 2, FRONT + 0.25));
  });
  const mesh = (m: Merge, mat: THREE.Material, shadow: boolean): void => {
    if (!m.pos.length) return;
    const me = new THREE.Mesh(m.build(), mat); me.castShadow = shadow; me.receiveShadow = true; group.add(me);
  };
  mesh(mConcrete, concrete, true); mesh(mClad, cladding, true); mesh(mAsphalt, asphalt, false); mesh(mDoor, door, true);
  mesh(mGlow, glow, false); mesh(mPaint, paint, false); mesh(mBoard, board, false);

  const pi = o.teams.findIndex((t) => t.isPlayer);
  let playerBay: PitBay | null = null;
  if (pi >= 0) {
    const p = world(-L / 2 + BAY_W * (pi + 0.5), FRONT);
    playerBay = { door: new THREE.Vector3(p.x, y0, p.z), yaw: Math.atan2(-rx, -rz) };   // the door faces back across the lane, towards the track
  }
  return {
    group, playerBay,
    dispose(): void {
      group.removeFromParent();
      group.traverse((c) => { const me = c as THREE.Mesh; if (me.isMesh) me.geometry.dispose(); });
      for (const m of [concrete, cladding, asphalt, door, glow, paint, board]) m.dispose();
      boardTex.dispose();
    },
  };
}
