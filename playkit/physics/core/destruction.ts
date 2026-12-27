// playkit/physics/core/destruction.ts
//
// Step 2: Reusable procedural destruction structures built on top of `CorePhysicsWorldLike`,
// unified `MaterialRecord`s, structural bonds, and ground-support graphs.
// Milestone fixtures: (1) One Wall, (2) One Multi-Story Building.

import {
  MAT_BRICK,
  MAT_CONCRETE,
  MAT_GLASS,
  MAT_OAK,
  type PhysicsMaterialId,
} from './materials';
import type { CorePhysicsWorldLike, Vec3 } from './solverTs';

export interface DestructibleWallSpec {
  origin?: Vec3;
  cols?: number;
  rows?: number;
  blockSize?: Vec3;
  gap?: number;
  materialId?: PhysicsMaterialId;
  strengthScale?: number;
}

export interface DestructibleWall {
  bodyIds: number[];
  grid: number[][]; // [row][col]
  bondIds: number[];
  anchorIds: number[];
}

/**
 * Build a pre-fractured masonry/concrete wall whose bottom course is anchored to the ground
 * and whose upper courses stay rigid through structural bonds until severed from ground support.
 */
export function buildDestructibleWall(
  world: CorePhysicsWorldLike,
  spec: DestructibleWallSpec = {},
): DestructibleWall {
  const origin = spec.origin ?? [0, 0, 0];
  const cols = spec.cols ?? 6;
  const rows = spec.rows ?? 4;
  const [bw, bh, bd] = spec.blockSize ?? [1.0, 0.75, 0.35];
  const gap = spec.gap ?? 0.01;
  const materialId = spec.materialId ?? MAT_BRICK;
  const strengthScale = spec.strengthScale ?? 1.0;

  const bodyIds: number[] = [];
  const grid: number[][] = [];
  const bondIds: number[] = [];
  const anchorIds: number[] = [];

  const totalW = cols * (bw + gap);
  const startX = origin[0] - totalW * 0.5 + bw * 0.5;

  for (let r = 0; r < rows; r++) {
    const rowIds: number[] = [];
    const stagger = (r % 2) * (bw * 0.25);
    const y = origin[1] + bh * 0.5 + r * (bh + gap);
    for (let c = 0; c < cols; c++) {
      const x = startX + c * (bw + gap) + stagger;
      const id = world.addBody({
        kind: 'dynamic',
        position: [x, y, origin[2]],
        shape: { kind: 'box', halfExtents: [bw * 0.5, bh * 0.5, bd * 0.5] },
        materialId,
        linearDamping: 0.02,
      });
      world.setStructurallyHeld(id, true);
      if (r === 0) {
        world.setGroundAnchor(id, true);
        anchorIds.push(id);
      }
      bodyIds.push(id);
      rowIds.push(id);
    }
    grid.push(rowIds);
  }

  const hArea = bh * bd;
  const vArea = bw * bd;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols) {
        bondIds.push(world.addBond(grid[r][c], grid[r][c + 1], hArea, strengthScale));
      }
      if (r + 1 < rows) {
        bondIds.push(world.addBond(grid[r][c], grid[r + 1][c], vArea, strengthScale));
      }
    }
  }

  return { bodyIds, grid, bondIds, anchorIds };
}

export interface DestructibleBuildingSpec {
  origin?: Vec3;
  stories?: number;
  footprint?: [number, number]; // width (X), depth (Z)
  storyHeight?: number;
  columnMaterialId?: PhysicsMaterialId;
  slabMaterialId?: PhysicsMaterialId;
  facadeMaterialId?: PhysicsMaterialId;
  windowMaterialId?: PhysicsMaterialId;
  strengthScale?: number;
}

export interface DestructibleBuilding {
  allBodyIds: number[];
  columnIds: number[];
  slabIds: number[];
  windowIds: number[];
  roofIds: number[];
  bondIds: number[];
  anchorIds: number[];
  /** Columns grouped per story `[story][0..3]` (FL, FR, RL, RR). */
  columnsByStory: number[][];
}

/**
 * Build a pre-fractured multi-story structural building:
 *   - 4 corner load-bearing columns per story (ground story anchored to foundation)
 *   - segmented floor/ceiling slabs bridging the columns
 *   - fragile perimeter glass panes bonded to the frame
 *   - timber/concrete roof slabs
 * Knocking out the ground-story columns cuts off the support graph and collapses upper stories.
 */
export function buildDestructibleBuilding(
  world: CorePhysicsWorldLike,
  spec: DestructibleBuildingSpec = {},
): DestructibleBuilding {
  const origin = spec.origin ?? [0, 0, 0];
  const stories = Math.max(1, spec.stories ?? 3);
  const [width, depth] = spec.footprint ?? [6.0, 6.0];
  const storyH = spec.storyHeight ?? 3.0;
  const colMat = spec.columnMaterialId ?? MAT_CONCRETE;
  const slabMat = spec.slabMaterialId ?? MAT_CONCRETE;
  const facadeMat = spec.facadeMaterialId ?? MAT_OAK;
  const winMat = spec.windowMaterialId ?? MAT_GLASS;
  const strengthScale = spec.strengthScale ?? 1.0;

  const allBodyIds: number[] = [];
  const columnIds: number[] = [];
  const slabIds: number[] = [];
  const windowIds: number[] = [];
  const roofIds: number[] = [];
  const bondIds: number[] = [];
  const anchorIds: number[] = [];
  const columnsByStory: number[][] = [];

  const colW = 0.6;
  const footingH = 0.16;
  const slabT = 0.32;
  const hx = width * 0.5 - colW * 0.5;
  const hz = depth * 0.5 - colW * 0.5;
  const corners: Array<[number, number]> = [
    [-hx, -hz],
    [hx, -hz],
    [-hx, hz],
    [hx, hz],
  ];

  // Ground-anchored foundation footings; story 0 columns bond to these so cutting columns collapses the building!
  const footings: number[] = [];
  for (const [cx, cz] of corners) {
    const fid = world.addBody({
      kind: 'static',
      position: [origin[0] + cx, origin[1] + footingH * 0.5, origin[2] + cz],
      shape: { kind: 'box', halfExtents: [colW * 0.55, footingH * 0.5, colW * 0.55] },
      materialId: colMat,
    });
    world.setGroundAnchor(fid, true);
    anchorIds.push(fid);
    footings.push(fid);
  }

  let prevSlabIds: number[] | null = null;

  for (let s = 0; s < stories; s++) {
    const baseY = origin[1] + footingH + s * (storyH + slabT);
    const colY = baseY + storyH * 0.5;
    const storyCols: number[] = [];

    for (let i = 0; i < corners.length; i++) {
      const [cx, cz] = corners[i];
      const id = world.addBody({
        kind: 'dynamic',
        position: [origin[0] + cx, colY, origin[2] + cz],
        shape: { kind: 'box', halfExtents: [colW * 0.5, storyH * 0.5, colW * 0.5] },
        materialId: colMat,
      });
      world.setStructurallyHeld(id, true);
      if (s === 0) {
        bondIds.push(world.addBond(footings[i], id, colW * colW, strengthScale));
      }
      allBodyIds.push(id);
      columnIds.push(id);
      storyCols.push(id);
    }
    columnsByStory.push(storyCols);

    // Connect story columns to the floor slab beneath them
    if (prevSlabIds) {
      for (let i = 0; i < 4; i++) {
        bondIds.push(world.addBond(prevSlabIds[i], storyCols[i], colW * colW, strengthScale));
      }
    }

    // Add 4 realistic 16 mm tempered glass facade panels between columns on each story (~480 kg each)
    const wallPairs: Array<[number, number, [number, number], [number, number, number]]> = [
      [0, 1, [0, -hz], [width * 0.5 - colW, storyH * 0.42, 0.008]],
      [2, 3, [0, hz], [width * 0.5 - colW, storyH * 0.42, 0.008]],
      [0, 2, [-hx, 0], [0.008, storyH * 0.42, depth * 0.5 - colW]],
      [1, 3, [hx, 0], [0.008, storyH * 0.42, depth * 0.5 - colW]],
    ];
    for (const [ca, cb, [wx, wz], he] of wallPairs) {
      const wid = world.addBody({
        kind: 'dynamic',
        position: [origin[0] + wx, colY, origin[2] + wz],
        shape: { kind: 'box', halfExtents: he },
        materialId: winMat,
      });
      world.setStructurallyHeld(wid, true);
      allBodyIds.push(wid);
      windowIds.push(wid);
      bondIds.push(world.addBond(storyCols[ca], wid, 0.25, strengthScale));
      bondIds.push(world.addBond(storyCols[cb], wid, 0.25, strengthScale));
    }

    // 4 quadrant slab panels resting across the top of the 4 columns (2x2 grid)
    const slabY = baseY + storyH + slabT * 0.5;
    const qw = width * 0.25 - 0.02;
    const qd = depth * 0.25 - 0.02;
    const isRoof = s === stories - 1;
    const sMat = isRoof ? facadeMat : slabMat;
    const quadOffsets: Array<[number, number]> = [
      [-width * 0.25, -depth * 0.25],
      [width * 0.25, -depth * 0.25],
      [-width * 0.25, depth * 0.25],
      [width * 0.25, depth * 0.25],
    ];
    const storySlabs: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [qx, qz] = quadOffsets[i];
      const sid = world.addBody({
        kind: 'dynamic',
        position: [origin[0] + qx, slabY, origin[2] + qz],
        shape: { kind: 'box', halfExtents: [qw, slabT * 0.5, qd] },
        materialId: sMat,
      });
      world.setStructurallyHeld(sid, true);
      allBodyIds.push(sid);
      if (isRoof) roofIds.push(sid);
      else slabIds.push(sid);
      storySlabs.push(sid);
      // Bond slab quadrant to its supporting corner column
      bondIds.push(world.addBond(storyCols[i], sid, colW * colW, strengthScale));
    }
    // Bond the 4 slab quadrants together into a continuous diaphragm
    bondIds.push(world.addBond(storySlabs[0], storySlabs[1], slabT * depth * 0.5, strengthScale));
    bondIds.push(world.addBond(storySlabs[2], storySlabs[3], slabT * depth * 0.5, strengthScale));
    bondIds.push(world.addBond(storySlabs[0], storySlabs[2], slabT * width * 0.5, strengthScale));
    bondIds.push(world.addBond(storySlabs[1], storySlabs[3], slabT * width * 0.5, strengthScale));

    prevSlabIds = storySlabs;
  }

  return {
    allBodyIds,
    columnIds,
    slabIds,
    windowIds,
    roofIds,
    bondIds,
    anchorIds,
    columnsByStory,
  };
}
