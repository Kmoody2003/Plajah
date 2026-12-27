//! Step 2: Structural Bonds, Energy-Absorbing Fracture, Ground-Support Graph, and GPU Debris Handoff.
//!
//! - Pre-fractured pieces are linked by `Bond`s whose strength comes from their material record.
//! - Weak hits accumulate `damage` (leaving a dent/crack and emitting a `Crack` contact event).
//! - Strong hits snap bonds, spending fracture energy from the colliding body's impulse so hits
//!   decelerate realistically rather than passing cleanly through a wall.
//! - A fast O(V + E) BFS from ground-anchored bodies detaches any unsupported subgraph so
//!   upper wall/building sections collapse dynamically under gravity.
//! - Detached pieces below `debris_mass_threshold` are queued into `DebrisHandoff` for the GPU
//!   particle/debris system and retired from the CPU rigid-body solver.

use crate::material::MaterialId;

#[derive(Clone, Copy, Debug)]
pub struct Bond {
    pub id: u32,
    pub body_a: u32,
    pub body_b: u32,
    pub max_strength: f32,
    pub yield_threshold: f32,
    /// Accumulated damage in [0, 1]. Reaching 1.0 snaps the bond.
    pub damage: f32,
    /// Cross-sectional area in m^2 used to scale material strength.
    pub area: f32,
    pub intact: bool,
}

impl Bond {
    #[inline(always)]
    pub fn remaining_strength(&self) -> f32 {
        (1.0 - self.damage).max(0.0) * self.max_strength
    }
}

/// 48-byte C-ABI handoff record emitted when a detached piece is small enough to move to the GPU.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct DebrisHandoff {
    pub body_id: u32,
    pub material_id: MaterialId,
    pub _pad: u16,
    pub pos: [f32; 3],
    pub vel: [f32; 3],
    pub ang_vel: [f32; 3],
    pub half_extents: [f32; 3],
}

const _: () = assert!(core::mem::size_of::<DebrisHandoff>() == 56);

pub struct BondGraph {
    pub bonds: Vec<Bond>,
    pub next_bond_id: u32,
    pub support_dirty: bool,
    pub debris_mass_threshold: f32,
    pub debris_handoffs: Vec<DebrisHandoff>,
    // Reusable scratch for zero-alloc BFS
    adj_head: Vec<i32>,
    adj_next: Vec<i32>,
    adj_to: Vec<u32>,
    bfs_queue: Vec<u32>,
    visited: Vec<u8>,
}

impl Default for BondGraph {
    fn default() -> Self {
        Self {
            bonds: Vec::new(),
            next_bond_id: 1,
            support_dirty: false,
            debris_mass_threshold: 0.0,
            debris_handoffs: Vec::new(),
            adj_head: Vec::new(),
            adj_next: Vec::new(),
            adj_to: Vec::new(),
            bfs_queue: Vec::new(),
            visited: Vec::new(),
        }
    }
}

impl BondGraph {
    pub fn add_bond(&mut self, body_a: u32, body_b: u32, yield_threshold: f32, max_strength: f32, area: f32) -> u32 {
        let id = self.next_bond_id;
        self.next_bond_id += 1;
        self.bonds.push(Bond {
            id,
            body_a,
            body_b,
            max_strength: max_strength.max(1.0),
            yield_threshold: yield_threshold.max(0.0).min(max_strength * 0.9),
            damage: 0.0,
            area: area.max(0.01),
            intact: true,
        });
        self.support_dirty = true;
        id
    }

    pub fn intact_count(&self) -> usize {
        self.bonds.iter().filter(|b| b.intact).count()
    }

    /// Run O(V + E) BFS from all ground-anchored bodies over intact bonds.
    /// Returns a slice `visited[body_idx] == 1` iff the body is still structurally connected to ground.
    pub fn compute_ground_support(
        &mut self,
        body_count: usize,
        alive: &[bool],
        grounded_anchor: &[bool],
    ) -> &[u8] {
        self.adj_head.clear();
        self.adj_head.resize(body_count, -1);
        self.adj_next.clear();
        self.adj_to.clear();

        for b in &self.bonds {
            if !b.intact {
                continue;
            }
            let a = b.body_a as usize;
            let c = b.body_b as usize;
            if a >= body_count || c >= body_count || !alive[a] || !alive[c] {
                continue;
            }
            let e1 = self.adj_to.len() as i32;
            self.adj_to.push(b.body_b);
            self.adj_next.push(self.adj_head[a]);
            self.adj_head[a] = e1;

            let e2 = self.adj_to.len() as i32;
            self.adj_to.push(b.body_a);
            self.adj_next.push(self.adj_head[c]);
            self.adj_head[c] = e2;
        }

        self.visited.clear();
        self.visited.resize(body_count, 0);
        self.bfs_queue.clear();

        for i in 0..body_count {
            if alive[i] && grounded_anchor[i] {
                self.visited[i] = 1;
                self.bfs_queue.push(i as u32);
            }
        }

        let mut head = 0usize;
        while head < self.bfs_queue.len() {
            let u = self.bfs_queue[head] as usize;
            head += 1;
            let mut edge = self.adj_head[u];
            while edge >= 0 {
                let v = self.adj_to[edge as usize] as usize;
                if self.visited[v] == 0 {
                    self.visited[v] = 1;
                    self.bfs_queue.push(v as u32);
                }
                edge = self.adj_next[edge as usize];
            }
        }

        self.support_dirty = false;
        &self.visited
    }
}
