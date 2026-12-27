//! Zero-allocation flat counting-sort 3D spatial hash grid broadphase with large-body overflow list.
//!
//! For 3D piles of 720–2048+ rigid bodies, each body checks only its immediate cell neighborhood
//! (~10–20 bodies) instead of an entire 1D SAP slice (~130 bodies), cutting broadphase checks by ~8x
//! while staying 100% deterministic and handling arbitrary body sizes cleanly via the large-body list.

use crate::math::Aabb;

const GRID_BUCKETS: usize = 4096; // Power of 2
const GRID_MASK: usize = GRID_BUCKETS - 1;

pub struct SapBroadphase {
    counts: [u32; GRID_BUCKETS],
    offsets: [u32; GRID_BUCKETS + 1],
    cursors: [u32; GRID_BUCKETS],
    /// Flat packed cell entries (body index per occupied cell).
    entries: Vec<u32>,
    /// Per-body packed cell range `[x0, x1, y0, y1, z0, z1]` for bodies placed in the grid.
    body_cells: Vec<[i32; 6]>,
    grid_bodies: Vec<u32>,
    large_bodies: Vec<u32>,
    /// O(1) pair deduplication stamp per body.
    seen_stamp: Vec<u32>,
    cur_stamp: u32,
}

impl Default for SapBroadphase {
    fn default() -> Self {
        Self {
            counts: [0; GRID_BUCKETS],
            offsets: [0; GRID_BUCKETS + 1],
            cursors: [0; GRID_BUCKETS],
            entries: Vec::new(),
            body_cells: Vec::new(),
            grid_bodies: Vec::new(),
            large_bodies: Vec::new(),
            seen_stamp: Vec::new(),
            cur_stamp: 1,
        }
    }
}

#[inline(always)]
fn hash_cell(x: i32, y: i32, z: i32) -> usize {
    let h = (x.wrapping_mul(73856093)) ^ (y.wrapping_mul(19349663)) ^ (z.wrapping_mul(83492791));
    (h as usize) & GRID_MASK
}

impl SapBroadphase {
    pub fn find_pairs(
        &mut self,
        aabbs: &[Aabb],
        alive: &[bool],
        active_flags: &[u8],
        skip_trimesh: &[bool],
        out_pairs: &mut Vec<(u32, u32)>,
    ) {
        out_pairs.clear();
        let n = aabbs.len();
        if n < 2 {
            return;
        }

        // Compute characteristic dynamic body size to choose optimal grid cell size.
        let mut size_sum = 0.0f32;
        let mut dyn_count = 0u32;
        for i in 0..n {
            if alive[i] && !skip_trimesh[i] && (active_flags[i] & 2) != 0 {
                let a = &aabbs[i];
                let sx = a.max.x - a.min.x;
                let sy = a.max.y - a.min.y;
                let sz = a.max.z - a.min.z;
                size_sum += sx.max(sy).max(sz);
                dyn_count += 1;
            }
        }
        if dyn_count == 0 {
            return;
        }
        let avg_size = (size_sum / dyn_count as f32).clamp(0.25, 16.0);
        let cell_size = avg_size * 2.0;
        let inv_cell = 1.0 / cell_size;
        let max_grid_span = cell_size * 3.0;

        self.counts.fill(0);
        self.grid_bodies.clear();
        self.large_bodies.clear();
        if self.body_cells.len() < n {
            self.body_cells.resize(n, [0; 6]);
        }
        if self.seen_stamp.len() < n {
            self.seen_stamp.resize(n, 0);
        }

        let mut total_entries = 0usize;
        for i in 0..n {
            if !alive[i] || skip_trimesh[i] {
                continue;
            }
            let a = &aabbs[i];
            let sx = a.max.x - a.min.x;
            let sy = a.max.y - a.min.y;
            let sz = a.max.z - a.min.z;
            if sx > max_grid_span || sy > max_grid_span || sz > max_grid_span {
                self.large_bodies.push(i as u32);
                continue;
            }
            let x0 = (a.min.x * inv_cell).floor() as i32;
            let x1 = (a.max.x * inv_cell).floor() as i32;
            let y0 = (a.min.y * inv_cell).floor() as i32;
            let y1 = (a.max.y * inv_cell).floor() as i32;
            let z0 = (a.min.z * inv_cell).floor() as i32;
            let z1 = (a.max.z * inv_cell).floor() as i32;
            self.body_cells[i] = [x0, x1, y0, y1, z0, z1];
            self.grid_bodies.push(i as u32);

            for cx in x0..=x1 {
                for cy in y0..=y1 {
                    for cz in z0..=z1 {
                        let b = hash_cell(cx, cy, cz);
                        self.counts[b] += 1;
                        total_entries += 1;
                    }
                }
            }
        }

        // Prefix sum into offsets
        let mut sum = 0u32;
        for b in 0..GRID_BUCKETS {
            self.offsets[b] = sum;
            self.cursors[b] = sum;
            sum += self.counts[b];
        }
        self.offsets[GRID_BUCKETS] = sum;

        self.entries.resize(total_entries, 0);
        for &bi in &self.grid_bodies {
            let [x0, x1, y0, y1, z0, z1] = self.body_cells[bi as usize];
            for cx in x0..=x1 {
                for cy in y0..=y1 {
                    for cz in z0..=z1 {
                        let b = hash_cell(cx, cy, cz);
                        let pos = self.cursors[b] as usize;
                        self.cursors[b] = (pos + 1) as u32;
                        self.entries[pos] = bi;
                    }
                }
            }
        }

        // Query each grid body against higher-index bodies sharing a cell (canonical lo < hi, O(1) dedup)
        for &bi in &self.grid_bodies {
            let ia = bi as usize;
            let fa = active_flags[ia];
            let aa = aabbs[ia];
            let [x0, x1, y0, y1, z0, z1] = self.body_cells[ia];
            let pair_start = out_pairs.len();

            self.cur_stamp = self.cur_stamp.wrapping_add(1);
            if self.cur_stamp == 0 {
                self.seen_stamp.fill(0);
                self.cur_stamp = 1;
            }
            let stamp = self.cur_stamp;

            for cx in x0..=x1 {
                for cy in y0..=y1 {
                    for cz in z0..=z1 {
                        let b = hash_cell(cx, cy, cz);
                        let start = self.offsets[b] as usize;
                        let end = self.offsets[b + 1] as usize;
                        for k in start..end {
                            let bj = self.entries[k];
                            if bj <= bi {
                                continue;
                            }
                            let ib = bj as usize;
                            if self.seen_stamp[ib] == stamp {
                                continue;
                            }
                            let comb = fa | active_flags[ib];
                            if (comb & 1) == 0 || (comb & 2) == 0 {
                                continue;
                            }
                            self.seen_stamp[ib] = stamp;
                            if aa.overlaps(&aabbs[ib]) {
                                out_pairs.push((bi, bj));
                            }
                        }
                    }
                }
            }
            // Local sort of the tiny per-body slice keeps canonical order without global O(P log P) sort!
            let slice = &mut out_pairs[pair_start..];
            if slice.len() > 1 {
                slice.sort_unstable();
            }
        }

        // Test large bodies (floors, walls, big slabs) against all grid bodies & each other
        if !self.large_bodies.is_empty() {
            for (li, &la) in self.large_bodies.iter().enumerate() {
                let ia = la as usize;
                let fa = active_flags[ia];
                let aa = aabbs[ia];
                for &gb in &self.grid_bodies {
                    let ib = gb as usize;
                    let comb = fa | active_flags[ib];
                    if (comb & 1) != 0 && (comb & 2) != 0 && aa.overlaps(&aabbs[ib]) {
                        let pair = if la < gb { (la, gb) } else { (gb, la) };
                        out_pairs.push(pair);
                    }
                }
                for &lb in &self.large_bodies[li + 1..] {
                    let ib = lb as usize;
                    let comb = fa | active_flags[ib];
                    if (comb & 1) != 0 && (comb & 2) != 0 && aa.overlaps(&aabbs[ib]) {
                        let pair = if la < lb { (la, lb) } else { (lb, la) };
                        out_pairs.push(pair);
                    }
                }
            }
            out_pairs.sort_unstable();
        }
    }
}
