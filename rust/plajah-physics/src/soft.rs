//! Step 5 & Water: Camera-LOD Cloth (XPBD), Viscoelastic Flesh Oscillators, Articulated Hair Strands,
//! and Hydrodynamic Water Buoyancy / Wave Pushing.
//!
//! Full detail runs only near the camera:
//!   - LodTier::Full    (near camera): full substeps, bend constraints, capsule & world collisions
//!   - LodTier::Reduced (mid distance): 1 substep, stretch/tether + capsules only (hair simulates half strands)
//!   - LodTier::Frozen  (far camera): zero solver cost; cloth/hair lock to skinned anchors, flesh damps to rest.

use crate::material::{MAT_WATER, MaterialId};
use crate::math::Vec3;

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SoftLod {
    Full = 0,
    Reduced = 1,
    Frozen = 2,
}

impl SoftLod {
    #[inline(always)]
    pub fn from_distance(dist: f32, full_dist: f32, reduced_dist: f32) -> Self {
        if dist < full_dist {
            Self::Full
        } else if dist < reduced_dist {
            Self::Reduced
        } else {
            Self::Frozen
        }
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Full,
            1 => Self::Reduced,
            _ => Self::Frozen,
        }
    }
}

/// Capsule collider in world space (used by cloth & hair for body/limb/head collision).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct CapsuleCollider {
    pub a: Vec3,
    pub b: Vec3,
    pub radius: f32,
}

#[inline(always)]
fn push_out_of_capsule(p: Vec3, p_rad: f32, cap: &CapsuleCollider) -> Vec3 {
    let ab = cap.b.sub(cap.a);
    let len_sq = ab.len_sq();
    let t = if len_sq > 1e-10 {
        (p.sub(cap.a).dot(ab) / len_sq).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let closest = cap.a.add(ab.scale(t));
    let diff = p.sub(closest);
    let min_r = cap.radius + p_rad;
    let d_sq = diff.len_sq();
    if d_sq < min_r * min_r {
        if d_sq > 1e-10 {
            let d = d_sq.sqrt();
            closest.add(diff.scale(min_r / d))
        } else {
            closest.add(Vec3::new(0.0, min_r, 0.0))
        }
    } else {
        p
    }
}

// ── 1. XPBD Cloth Grid ──────────────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug)]
pub struct DistanceConstraint {
    pub a: u32,
    pub b: u32,
    pub rest: f32,
    /// XPBD compliance (m / N). Lower = stiffer stretch; higher = softer bend.
    pub compliance: f32,
    pub is_bend: bool,
}

pub struct ClothSimCore {
    pub cols: usize,
    pub rows: usize,
    pub pos: Vec<Vec3>,
    pub prev: Vec<Vec3>,
    pub anchor: Vec<Vec3>,
    pub inv_mass: Vec<f32>,
    pub max_dist: Vec<f32>,
    pub drive: f32,
    pub damping: f32,
    pub particle_radius: f32,
    pub gravity: Vec3,
    pub wind: Vec3,
    pub constraints: Vec<DistanceConstraint>,
    pub capsules: Vec<CapsuleCollider>,
    pub lod: SoftLod,
    pub full_dist: f32,
    pub reduced_dist: f32,
}

impl ClothSimCore {
    /// Create a cols x rows XPBD cloth grid (matching `playkit/character/clothSim.ts` stretch, shear & bend).
    #[allow(clippy::too_many_arguments)]
    pub fn new_grid(
        cols: usize,
        rows: usize,
        wrap_u: bool,
        points: &[f32],
        pins: &[f32],
        max_dist: &[f32],
        drive: f32,
        stretch_compliance: f32,
        bend_compliance: f32,
        damping: f32,
        particle_radius: f32,
    ) -> Self {
        let n = cols * rows;
        let mut pos = Vec::with_capacity(n);
        let mut inv_mass = Vec::with_capacity(n);
        let mut md = Vec::with_capacity(n);
        for k in 0..n {
            let p = if k * 3 + 2 < points.len() {
                Vec3::new(points[k * 3], points[k * 3 + 1], points[k * 3 + 2])
            } else {
                Vec3::ZERO
            };
            pos.push(p);
            let pin = if k < pins.len() { pins[k] } else { 0.0 };
            inv_mass.push(if pin >= 0.999 { 0.0 } else { 1.0 });
            md.push(if k < max_dist.len() { max_dist[k].max(0.0) } else { 0.35 });
        }

        let id = |i: usize, j: usize| -> usize {
            let u = if wrap_u { i % cols } else { i };
            j * cols + u
        };
        let in_u = |i: usize| -> bool { wrap_u || i < cols };

        let mut constraints = Vec::with_capacity(n * 6);
        let mut add_link = |a: usize, b: usize, compliance: f32, is_bend: bool| {
            if inv_mass[a] == 0.0 && inv_mass[b] == 0.0 {
                return;
            }
            let rest = pos[b].sub(pos[a]).len();
            if rest > 1e-6 {
                constraints.push(DistanceConstraint {
                    a: a as u32,
                    b: b as u32,
                    rest,
                    compliance: compliance.max(0.0),
                    is_bend,
                });
            }
        };

        for j in 0..rows {
            for i in 0..cols {
                if in_u(i + 1) {
                    add_link(id(i, j), id(i + 1, j), stretch_compliance, false);
                }
                if j + 1 < rows {
                    add_link(id(i, j), id(i, j + 1), stretch_compliance, false);
                }
                if in_u(i + 1) && j + 1 < rows {
                    add_link(id(i, j), id(i + 1, j + 1), stretch_compliance * 4.0, false);
                    add_link(id(i + 1, j), id(i, j + 1), stretch_compliance * 4.0, false);
                }
                if in_u(i + 2) {
                    add_link(id(i, j), id(i + 2, j), bend_compliance, true);
                }
                if j + 2 < rows {
                    add_link(id(i, j), id(i, j + 2), bend_compliance, true);
                }
            }
        }

        let prev = pos.clone();
        let anchor = pos.clone();
        Self {
            cols,
            rows,
            pos,
            prev,
            anchor,
            inv_mass,
            max_dist: md,
            drive: drive.clamp(0.0, 40.0),
            damping: damping.clamp(0.0, 20.0),
            particle_radius: particle_radius.max(0.002),
            gravity: Vec3::new(0.0, -9.81, 0.0),
            wind: Vec3::ZERO,
            constraints,
            capsules: Vec::new(),
            lod: SoftLod::Full,
            full_dist: 12.0,
            reduced_dist: 30.0,
        }
    }

    pub fn set_anchors(&mut self, anchors: &[f32]) {
        let n = self.pos.len().min(anchors.len() / 3);
        for i in 0..n {
            self.anchor[i] = Vec3::new(anchors[i * 3], anchors[i * 3 + 1], anchors[i * 3 + 2]);
        }
    }

    pub fn set_capsules(&mut self, caps: &[f32]) {
        let count = caps.len() / 7;
        self.capsules.clear();
        self.capsules.reserve(count);
        for i in 0..count {
            let o = i * 7;
            self.capsules.push(CapsuleCollider {
                a: Vec3::new(caps[o], caps[o + 1], caps[o + 2]),
                b: Vec3::new(caps[o + 3], caps[o + 4], caps[o + 5]),
                radius: caps[o + 6].max(0.005),
            });
        }
    }

    pub fn update_lod_from_camera(&mut self, cam_pos: Vec3) -> SoftLod {
        if self.anchor.is_empty() {
            return SoftLod::Frozen;
        }
        let d = self.anchor[0].sub(cam_pos).len();
        self.lod = SoftLod::from_distance(d, self.full_dist, self.reduced_dist);
        self.lod
    }

    /// Step cloth using XPBD substeps scaled by `self.lod`.
    pub fn step(&mut self, dt_raw: f32) {
        let n = self.pos.len();
        if n == 0 {
            return;
        }
        if self.lod == SoftLod::Frozen {
            for i in 0..n {
                self.pos[i] = self.anchor[i];
                self.prev[i] = self.anchor[i];
            }
            return;
        }

        let dt = dt_raw.clamp(1.0 / 240.0, 1.0 / 20.0);
        let substeps = if self.lod == SoftLod::Full { 4usize } else { 1usize };
        let solve_bend = self.lod == SoftLod::Full;
        let h = dt / substeps as f32;
        let h2 = h * h;
        let damp_k = (-self.damping * h).exp();
        let pull_k = (self.drive * 25.0 * h2).min(0.45);
        let rad = self.particle_radius;

        for _ in 0..substeps {
            // 1. Predict positions with Verlet inertia, gravity, aerodynamic wind & soft anchor pull
            for i in 0..n {
                if self.inv_mass[i] == 0.0 {
                    self.pos[i] = self.anchor[i];
                    self.prev[i] = self.anchor[i];
                    continue;
                }
                let p = self.pos[i];
                let v = p.sub(self.prev[i]).scale(damp_k);
                let rel_wind = self.wind.sub(v.scale(1.0 / h));
                let wind_accel = rel_wind.scale(0.35);
                let acc = self.gravity.add(wind_accel);
                let mut next = p.add(v).add(acc.scale(h2));
                if pull_k > 0.0 {
                    next = next.add(self.anchor[i].sub(next).scale(pull_k));
                }
                self.prev[i] = p;
                self.pos[i] = next;
            }

            // 2. XPBD distance constraints (stretch, shear, and optional bend at Full LOD)
            for c in &self.constraints {
                if c.is_bend && !solve_bend {
                    continue;
                }
                let ia = c.a as usize;
                let ib = c.b as usize;
                let wa = self.inv_mass[ia];
                let wb = self.inv_mass[ib];
                let w_sum = wa + wb;
                if w_sum == 0.0 {
                    continue;
                }
                let diff = self.pos[ib].sub(self.pos[ia]);
                let len = diff.len();
                if len < 1e-7 {
                    continue;
                }
                let err = len - c.rest;
                let alpha = c.compliance / h2;
                let lambda = -err / (w_sum + alpha);
                let corr = diff.scale(lambda / len);
                if wa > 0.0 {
                    self.pos[ia] = self.pos[ia].sub(corr.scale(wa));
                }
                if wb > 0.0 {
                    self.pos[ib] = self.pos[ib].add(corr.scale(wb));
                }
            }

            // 3. Body capsule collisions + max-distance tether clamp to skinned anchor
            for i in 0..n {
                if self.inv_mass[i] == 0.0 {
                    continue;
                }
                let mut p = self.pos[i];
                for cap in &self.capsules {
                    p = push_out_of_capsule(p, rad, cap);
                }
                let md = self.max_dist[i];
                if md > 0.0 {
                    let d = p.sub(self.anchor[i]);
                    let d_sq = d.len_sq();
                    if d_sq > md * md {
                        p = self.anchor[i].add(d.scale(md / d_sq.sqrt()));
                    }
                }
                self.pos[i] = p;
            }
        }
    }
}

// ── 2. Viscoelastic Soft-Tissue / Flesh Oscillators ─────────────────────────────────────────

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct FleshRegionState {
    /// Natural frequency (Hz), damping ratio zeta, max swing (m), anatomical softness scale (0..2).
    pub hz: f32,
    pub zeta: f32,
    pub max_swing: f32,
    pub amount: f32,
    /// Current local displacement (m) & velocity (m/s).
    pub disp: Vec3,
    pub vel: Vec3,
    /// Previous bone world position & velocity to derive inertial bone acceleration.
    pub last_bone_pos: Vec3,
    pub last_bone_vel: Vec3,
    pub initialized: bool,
}

impl FleshRegionState {
    pub fn new(hz: f32, zeta: f32, max_swing: f32, amount: f32) -> Self {
        Self {
            hz: hz.clamp(1.0, 20.0),
            zeta: zeta.clamp(0.08, 1.5),
            max_swing: max_swing.max(0.001),
            amount: amount.max(0.0),
            disp: Vec3::ZERO,
            vel: Vec3::ZERO,
            last_bone_pos: Vec3::ZERO,
            last_bone_vel: Vec3::ZERO,
            initialized: false,
        }
    }
}

pub struct FleshSystemCore {
    pub regions: Vec<FleshRegionState>,
    pub gravity: Vec3,
    pub lod: SoftLod,
    pub full_dist: f32,
    pub reduced_dist: f32,
}

impl Default for FleshSystemCore {
    fn default() -> Self {
        Self {
            regions: Vec::new(),
            gravity: Vec3::new(0.0, -9.81, 0.0),
            lod: SoftLod::Full,
            full_dist: 10.0,
            reduced_dist: 24.0,
        }
    }
}

impl FleshSystemCore {
    pub fn add_region(&mut self, hz: f32, zeta: f32, max_swing: f32, amount: f32) -> u32 {
        let id = self.regions.len() as u32;
        self.regions.push(FleshRegionState::new(hz, zeta, max_swing, amount));
        id
    }

    pub fn inject_shockwave(&mut self, region_idx: usize, impulse: Vec3) {
        if self.lod == SoftLod::Frozen {
            return;
        }
        if let Some(r) = self.regions.get_mut(region_idx) {
            r.vel = r.vel.add(impulse.scale(r.amount));
        }
    }

    pub fn update_lod_from_camera(&mut self, body_pos: Vec3, cam_pos: Vec3) -> SoftLod {
        let d = body_pos.sub(cam_pos).len();
        self.lod = SoftLod::from_distance(d, self.full_dist, self.reduced_dist);
        self.lod
    }

    /// Step all flesh regions from their current bone world positions `[x0,y0,z0, x1,y1,z1, ...]`.
    pub fn step(&mut self, dt_raw: f32, bone_positions: &[f32]) {
        let dt = dt_raw.clamp(1.0 / 240.0, 1.0 / 20.0);
        let substeps = match self.lod {
            SoftLod::Full => 2usize,
            SoftLod::Reduced => 1usize,
            SoftLod::Frozen => {
                // Smoothly zero out at far LOD so no stale offset freezes mid-bounce
                for r in &mut self.regions {
                    r.disp = Vec3::ZERO;
                    r.vel = Vec3::ZERO;
                }
                return;
            }
        };
        let h = dt / substeps as f32;
        let n = self.regions.len().min(bone_positions.len() / 3);

        for i in 0..n {
            let r = &mut self.regions[i];
            let bp = Vec3::new(bone_positions[i * 3], bone_positions[i * 3 + 1], bone_positions[i * 3 + 2]);
            if !r.initialized {
                r.last_bone_pos = bp;
                r.last_bone_vel = Vec3::ZERO;
                r.initialized = true;
                continue;
            }
            let bvel = bp.sub(r.last_bone_pos).scale(1.0 / dt);
            let mut bacc = bvel.sub(r.last_bone_vel).scale(1.0 / dt);
            // Clamp huge teleport accelerations so cuts never spike soft tissue
            let acc_len = bacc.len();
            if acc_len > 60.0 {
                bacc = bacc.scale(60.0 / acc_len);
            }
            r.last_bone_pos = bp;
            r.last_bone_vel = bvel;

            let omega = 2.0 * core::f32::consts::PI * r.hz;
            let k = omega * omega;
            let c = 2.0 * r.zeta * omega;
            // Inertial reaction opposes bone acceleration + slight gravity sag scaled by amount
            let drive_acc = bacc.neg().scale(0.08 * r.amount).add(self.gravity.scale(0.004 * r.amount));
            let max_s = (r.max_swing * r.amount.max(0.1)).max(0.001);

            for _ in 0..substeps {
                let spring_acc = r.disp.scale(-k).sub(r.vel.scale(c)).add(drive_acc);
                r.vel = r.vel.add(spring_acc.scale(h));
                r.disp = r.disp.add(r.vel.scale(h));

                // Smooth soft saturation at max_swing (hyperbolic clamp prevents hard popping)
                let dlen = r.disp.len();
                if dlen > max_s * 0.7 {
                    let excess = (dlen - max_s * 0.7) / (max_s * 0.3);
                    let clamped = max_s * (0.7 + 0.3 * excess.tanh());
                    r.disp = r.disp.scale(clamped / dlen);
                    // Damp outward radial velocity near limit
                    let rad_dir = r.disp.scale(1.0 / clamped.max(1e-6));
                    let v_out = r.vel.dot(rad_dir);
                    if v_out > 0.0 {
                        r.vel = r.vel.sub(rad_dir.scale(v_out * 0.6));
                    }
                }
            }
        }
    }
}

// ── 3. Articulated Hair Clump / Strand XPBD Solver ──────────────────────────────────────────

pub struct HairSimCore {
    pub strands: usize,
    pub segs_per_strand: usize,
    /// `strands * segs_per_strand` particle positions in world space (segment 0 is pinned to head).
    pub pos: Vec<Vec3>,
    pub prev: Vec<Vec3>,
    /// Rest offsets per segment in head-local space.
    pub rest_local: Vec<Vec3>,
    pub seg_lengths: Vec<f32>,
    pub stiffness: f32,
    pub damping: f32,
    pub strand_radius: f32,
    pub gravity: Vec3,
    pub wind: Vec3,
    pub capsules: Vec<CapsuleCollider>,
    pub lod: SoftLod,
    pub full_dist: f32,
    pub reduced_dist: f32,
    pub initialized: bool,
}

impl HairSimCore {
    pub fn new(
        strands: usize,
        segs_per_strand: usize,
        rest_points: &[f32],
        stiffness: f32,
        damping: f32,
        strand_radius: f32,
    ) -> Self {
        let total = strands * segs_per_strand;
        let mut pos = Vec::with_capacity(total);
        let mut rest_local = Vec::with_capacity(total);
        for i in 0..total {
            let p = if i * 3 + 2 < rest_points.len() {
                Vec3::new(rest_points[i * 3], rest_points[i * 3 + 1], rest_points[i * 3 + 2])
            } else {
                Vec3::ZERO
            };
            pos.push(p);
            rest_local.push(p);
        }
        let mut seg_lengths = vec![0.05f32; total];
        for s in 0..strands {
            let base = s * segs_per_strand;
            for j in 1..segs_per_strand {
                seg_lengths[base + j] = rest_local[base + j].sub(rest_local[base + j - 1]).len().max(0.005);
            }
        }
        let prev = pos.clone();
        Self {
            strands,
            segs_per_strand,
            pos,
            prev,
            rest_local,
            seg_lengths,
            stiffness: stiffness.clamp(0.0, 1.0),
            damping: damping.clamp(0.0, 20.0),
            strand_radius: strand_radius.max(0.003),
            gravity: Vec3::new(0.0, -9.81, 0.0),
            wind: Vec3::ZERO,
            capsules: Vec::new(),
            lod: SoftLod::Full,
            full_dist: 12.0,
            reduced_dist: 28.0,
            initialized: false,
        }
    }

    pub fn set_capsules(&mut self, caps: &[f32]) {
        let count = caps.len() / 7;
        self.capsules.clear();
        self.capsules.reserve(count);
        for i in 0..count {
            let o = i * 7;
            self.capsules.push(CapsuleCollider {
                a: Vec3::new(caps[o], caps[o + 1], caps[o + 2]),
                b: Vec3::new(caps[o + 3], caps[o + 4], caps[o + 5]),
                radius: caps[o + 6].max(0.005),
            });
        }
    }

    pub fn update_lod_from_camera(&mut self, head_pos: Vec3, cam_pos: Vec3) -> SoftLod {
        let d = head_pos.sub(cam_pos).len();
        self.lod = SoftLod::from_distance(d, self.full_dist, self.reduced_dist);
        self.lod
    }

    /// Step all hair strands given the current head world position and quaternion `(qx, qy, qz, qw)`.
    pub fn step(&mut self, dt_raw: f32, head_pos: Vec3, head_rot: crate::math::Quat) {
        if self.strands == 0 || self.segs_per_strand < 2 {
            return;
        }
        let rot = head_rot.normalize();

        if !self.initialized || self.lod == SoftLod::Frozen {
            for i in 0..self.pos.len() {
                let target = head_pos.add(rot.rotate(self.rest_local[i]));
                self.pos[i] = target;
                self.prev[i] = target;
            }
            self.initialized = true;
            if self.lod == SoftLod::Frozen {
                return;
            }
        }

        let dt = dt_raw.clamp(1.0 / 240.0, 1.0 / 20.0);
        let substeps = if self.lod == SoftLod::Full { 3usize } else { 1usize };
        let stride = if self.lod == SoftLod::Full { 1usize } else { 2usize };
        let h = dt / substeps as f32;
        let h2 = h * h;
        let damp_k = (-self.damping * h).exp();
        let stiff_pull = (self.stiffness * 85.0 * h2).min(0.5);
        let rad = self.strand_radius;

        for _ in 0..substeps {
            let mut s = 0usize;
            while s < self.strands {
                let base = s * self.segs_per_strand;
                // Root segment pinned directly to head
                let root_w = head_pos.add(rot.rotate(self.rest_local[base]));
                self.pos[base] = root_w;
                self.prev[base] = root_w;

                for j in 1..self.segs_per_strand {
                    let idx = base + j;
                    let p = self.pos[idx];
                    let v = p.sub(self.prev[idx]).scale(damp_k);
                    let rest_w = head_pos.add(rot.rotate(self.rest_local[idx]));
                    // Tip gets more free swing than upper crown segments
                    let tip_t = j as f32 / (self.segs_per_strand - 1) as f32;
                    let acc = self.gravity.add(self.wind.scale(0.5 + 0.5 * tip_t));
                    let mut next = p.add(v).add(acc.scale(h2));
                    let local_pull = stiff_pull * (1.0 - 0.55 * tip_t);
                    next = next.add(rest_w.sub(next).scale(local_pull));

                    // Collide against head/neck/shoulder capsules
                    for cap in &self.capsules {
                        next = push_out_of_capsule(next, rad, cap);
                    }

                    // Exact Follow-The-Leader length preservation from parent segment (j - 1)
                    let parent = self.pos[idx - 1];
                    let d = next.sub(parent);
                    let dlen = d.len();
                    let target_len = self.seg_lengths[idx];
                    if dlen > 1e-7 {
                        next = parent.add(d.scale(target_len / dlen));
                    } else {
                        next = parent.add(Vec3::new(0.0, -target_len, 0.0));
                    }

                    self.prev[idx] = p;
                    self.pos[idx] = next;
                }
                s += stride;
            }
        }

        // At Reduced LOD (stride == 2), smoothly interpolate odd strands between adjacent simulated clumps
        if stride == 2 && self.strands >= 2 {
            let mut s = 1usize;
            while s < self.strands {
                let s_prev = s - 1;
                let s_next = if s + 1 < self.strands { s + 1 } else { 0 };
                let b = s * self.segs_per_strand;
                let bp = s_prev * self.segs_per_strand;
                let bn = s_next * self.segs_per_strand;
                self.pos[b] = head_pos.add(rot.rotate(self.rest_local[b]));
                self.prev[b] = self.pos[b];
                for j in 1..self.segs_per_strand {
                    // Blend simulated neighbor delta onto this strand's rest pose
                    let rest_p = head_pos.add(rot.rotate(self.rest_local[bp + j]));
                    let rest_n = head_pos.add(rot.rotate(self.rest_local[bn + j]));
                    let rest_me = head_pos.add(rot.rotate(self.rest_local[b + j]));
                    let dp = self.pos[bp + j].sub(rest_p);
                    let dn = self.pos[bn + j].sub(rest_n);
                    let p = rest_me.add(dp.add(dn).scale(0.5));
                    self.pos[b + j] = p;
                    self.prev[b + j] = p;
                }
                s += 2;
            }
        }
    }
}

// ── 4. Hydrodynamic Water Buoyancy & Wave Pushing (coupled to Rigid-Body PhysicsWorld) ───────

/// Apply Archimedes buoyancy, water-wave orbital pushing, and quadratic/linear water drag to a rigid body.
/// Uses the body's real material density vs `MAT_WATER` density (`1000 kg/m^3`), so wood floats and steel sinks.
#[allow(clippy::too_many_arguments)]
pub fn apply_water_buoyancy_to_body(
    world: &mut crate::world::PhysicsWorld,
    body_id: u32,
    water_y: f32,
    wave_flow: Vec3,
    wave_normal: Vec3,
    dt: f32,
) -> f32 {
    let idx = body_id as usize;
    if idx >= world.alive.len() || !world.alive[idx] || world.inv_mass[idx] == 0.0 {
        return 0.0;
    }
    let aabb = world.aabb[idx];
    let height = (aabb.max.y - aabb.min.y).max(0.05);
    let submerged_depth = (water_y - aabb.min.y).clamp(0.0, height);
    if submerged_depth <= 0.0 {
        return 0.0;
    }
    let sub_frac = (submerged_depth / height).clamp(0.0, 1.0);
    let water_density = world.materials.get(MAT_WATER).density;
    let body_mat: MaterialId = world.material_id[idx];
    let body_density = world.materials.get(body_mat).density.max(50.0);

    // Volume inferred from mass / density so custom masses behave consistently
    let body_mass = world.mass[idx].max(0.05);
    let displaced_mass = (body_mass / body_density) * water_density * sub_frac;
    let g_mag = world.gravity.len().max(0.1);

    // Upward buoyancy force along blended world-up / wave slope normal
    let up_dir = Vec3::Y.scale(0.75).add(wave_normal.scale(0.25)).normalize_or(Vec3::Y);
    let buoy_impulse = up_dir.scale(displaced_mass * g_mag * dt);

    // Relative velocity vs water orbital flow -> hydrodynamic drag & wave pushing
    let rel_v = world.vel[idx].sub(wave_flow);
    let drag_lin = rel_v.scale(-(2.4 * sub_frac * dt).min(0.85));
    let ang_drag = 1.0 / (1.0 + 3.2 * sub_frac * dt);

    world.sleeping[idx] = false;
    world.sleep_timer[idx] = 0.0;
    world.vel[idx] = world.vel[idx].add(buoy_impulse.scale(world.inv_mass[idx])).add(drag_lin);
    world.ang_vel[idx] = world.ang_vel[idx].scale(ang_drag);

    // Align pitching/rolling gently toward wave normal
    let cur_up = world.rot_mat[idx].cy;
    let tilt_torque = cur_up.cross(wave_normal).scale(1.8 * sub_frac * dt);
    world.ang_vel[idx] = world.ang_vel[idx].add(tilt_torque);

    sub_frac
}
