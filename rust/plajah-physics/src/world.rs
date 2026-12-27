//! PhysicsWorld: deterministic SoA rigid-body world tying together materials, broadphase,
//! trimesh BVH, narrowphase, TGS-Soft solver, island sleeping, joints, bonds, destruction,
//! contact event reports, debris handoffs, and raycasting.

use crate::bonds::{BondGraph, DebrisHandoff};
use crate::broadphase::SapBroadphase;
use crate::contacts::{ContactEvent, ContactKind};
use crate::material::{MaterialId, MaterialTable};
use crate::math::{Aabb, Mat3, Quat, SymMat3, Vec3};
use crate::narrowphase::{
    collide_primitives, collide_tri_box, collide_tri_capsule, collide_tri_sphere,
    reduce_manifold_points, ColliderShape, ContactManifold, ContactPoint, ShapeKind,
};
use crate::solver::{
    prepare_solver_manifolds, solve_velocity_iterations, ContactCache, HotNormalPoint, IslandSolver,
    PointMeta, SoftParams, SolverManifold,
};
use crate::trimesh::{BodyBvh, TriMesh};

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BodyKind {
    Static = 0,
    Dynamic = 1,
    Kinematic = 2,
}

impl BodyKind {
    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::Dynamic,
            2 => Self::Kinematic,
            _ => Self::Static,
        }
    }
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JointKind {
    Distance = 0,
    Spring = 1,
    Hinge = 2,
    Fixed = 3,
}

#[derive(Clone, Copy, Debug)]
pub struct Joint {
    pub id: u32,
    pub kind: JointKind,
    pub body_a: u32,
    pub body_b: u32,
    pub rest_length: f32,
    pub stiffness: f32,
    pub damping: f32,
    pub min_angle: f32,
    pub max_angle: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct RaycastHit {
    pub hit: u8,
    pub _pad: [u8; 3],
    pub body_id: u32,
    pub material_id: MaterialId,
    pub _pad2: u16,
    pub distance: f32,
    pub point: [f32; 3],
    pub normal: [f32; 3],
}

pub struct PhysicsWorld {
    pub gravity: Vec3,
    pub materials: MaterialTable,
    pub solver_iterations: usize,

    // Dense Structure-of-Arrays (SoA) per body slot (slot index == body handle)
    pub alive: Vec<bool>,
    pub kind: Vec<BodyKind>,
    pub pos: Vec<Vec3>,
    pub rot: Vec<Quat>,
    pub rot_mat: Vec<Mat3>,
    pub vel: Vec<Vec3>,
    pub ang_vel: Vec<Vec3>,
    pub mass: Vec<f32>,
    pub inv_mass: Vec<f32>,
    pub local_inv_i: Vec<Vec3>,
    pub world_inv_i: Vec<SymMat3>,
    pub friction: Vec<f32>,
    pub restitution: Vec<f32>,
    pub lin_damping: Vec<f32>,
    pub ang_damping: Vec<f32>,
    pub ccd: Vec<bool>,
    pub shape: Vec<ColliderShape>,
    pub material_id: Vec<MaterialId>,
    pub sleeping: Vec<bool>,
    pub sleep_timer: Vec<f32>,
    pub on_ground: Vec<bool>,
    pub aabb: Vec<Aabb>,
    pub is_trimesh: Vec<bool>,
    /// True for static foundation anchors in the structural bond graph.
    pub ground_anchor: Vec<bool>,
    /// True for pre-fractured structural pieces held static until their ground support breaks.
    pub structurally_held: Vec<bool>,
    /// Stored dynamic mass/inertia for structurally_held pieces when they detach!
    held_mass: Vec<f32>,
    held_local_inv_i: Vec<Vec3>,

    // Subsystems & reusable zero-alloc buffers
    pub trimeshes: Vec<TriMesh>,
    pub joints: Vec<Joint>,
    next_joint_id: u32,
    pub bonds: BondGraph,
    pub contact_events: Vec<ContactEvent>,

    broadphase: SapBroadphase,
    cache: ContactCache,
    islands: IslandSolver,
    body_bvh: BodyBvh,
    body_bvh_dirty: bool,

    // Scratch buffers reused every step
    active_flags: Vec<u8>,
    is_dynamic_scratch: Vec<bool>,
    pairs: Vec<(u32, u32)>,
    manifolds: Vec<ContactManifold>,
    solver_manifolds: Vec<SolverManifold>,
    solver_points: Vec<HotNormalPoint>,
    point_meta: Vec<PointMeta>,
    tri_scratch: Vec<u32>,
    tri_hits_scratch: Vec<(Vec3, Vec3, f32)>,
    body_impulse_acc: Vec<f32>,
}

impl PhysicsWorld {
    pub fn new(gravity: Vec3) -> Self {
        Self {
            gravity,
            materials: MaterialTable::new(),
            solver_iterations: 4,
            alive: Vec::new(),
            kind: Vec::new(),
            pos: Vec::new(),
            rot: Vec::new(),
            rot_mat: Vec::new(),
            vel: Vec::new(),
            ang_vel: Vec::new(),
            mass: Vec::new(),
            inv_mass: Vec::new(),
            local_inv_i: Vec::new(),
            world_inv_i: Vec::new(),
            friction: Vec::new(),
            restitution: Vec::new(),
            lin_damping: Vec::new(),
            ang_damping: Vec::new(),
            ccd: Vec::new(),
            shape: Vec::new(),
            material_id: Vec::new(),
            sleeping: Vec::new(),
            sleep_timer: Vec::new(),
            on_ground: Vec::new(),
            aabb: Vec::new(),
            is_trimesh: Vec::new(),
            ground_anchor: Vec::new(),
            structurally_held: Vec::new(),
            held_mass: Vec::new(),
            held_local_inv_i: Vec::new(),
            trimeshes: Vec::new(),
            joints: Vec::new(),
            next_joint_id: 1,
            bonds: BondGraph::default(),
            contact_events: Vec::new(),
            broadphase: SapBroadphase::default(),
            cache: ContactCache::default(),
            islands: IslandSolver::default(),
            body_bvh: BodyBvh::default(),
            body_bvh_dirty: true,
            active_flags: Vec::new(),
            is_dynamic_scratch: Vec::new(),
            pairs: Vec::new(),
            manifolds: Vec::new(),
            solver_manifolds: Vec::new(),
            solver_points: Vec::new(),
            point_meta: Vec::new(),
            tri_scratch: Vec::new(),
            tri_hits_scratch: Vec::new(),
            body_impulse_acc: Vec::new(),
        }
    }

    pub fn body_count(&self) -> usize {
        self.alive.len()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_body(
        &mut self,
        kind: BodyKind,
        pos: Vec3,
        rot: Quat,
        shape: ColliderShape,
        mass_opt: f32,
        material_id: MaterialId,
        friction_override: f32,
        restitution_override: f32,
        lin_damping: f32,
        ccd: bool,
    ) -> u32 {
        let mat = *self.materials.get(material_id);
        let vol = shape_volume(&shape);
        let auto_mass = (mat.density * vol).max(0.05);
        let raw_mass = if mass_opt > 0.0 { mass_opt } else { auto_mass };
        let (mass, inv_mass, local_inv_i) = if kind == BodyKind::Dynamic {
            (raw_mass, 1.0 / raw_mass, compute_local_inv_inertia(&shape, raw_mass))
        } else {
            (0.0, 0.0, Vec3::ZERO)
        };
        let rot = rot.normalize();
        let rot_mat = rot.to_mat3();
        let world_inv_i = if inv_mass > 0.0 { rot_mat.world_inv_inertia(local_inv_i) } else { SymMat3::ZERO };
        let friction = if friction_override >= 0.0 { friction_override } else { mat.friction };
        let restitution = if restitution_override >= 0.0 { restitution_override } else { mat.restitution };
        let aabb = compute_shape_aabb(pos, &rot_mat, &shape);

        let id = self.alive.len() as u32;
        self.alive.push(true);
        self.kind.push(kind);
        self.pos.push(pos);
        self.rot.push(rot);
        self.rot_mat.push(rot_mat);
        self.vel.push(Vec3::ZERO);
        self.ang_vel.push(Vec3::ZERO);
        self.mass.push(mass);
        self.inv_mass.push(inv_mass);
        self.local_inv_i.push(local_inv_i);
        self.world_inv_i.push(world_inv_i);
        self.friction.push(friction);
        self.restitution.push(restitution);
        self.lin_damping.push(lin_damping.max(0.0));
        self.ang_damping.push(0.05);
        self.ccd.push(ccd);
        self.shape.push(shape);
        self.material_id.push(material_id);
        self.sleeping.push(false);
        self.sleep_timer.push(0.0);
        self.on_ground.push(false);
        self.aabb.push(aabb);
        self.is_trimesh.push(false);
        self.ground_anchor.push(kind == BodyKind::Static);
        self.structurally_held.push(false);
        self.held_mass.push(raw_mass);
        self.held_local_inv_i.push(compute_local_inv_inertia(&shape, raw_mass));
        self.body_bvh_dirty = true;
        id
    }

    /// Add a static concave trimesh body.
    pub fn add_trimesh(&mut self, positions: &[f32], indices: &[u32], material_id: MaterialId, friction_override: f32) -> u32 {
        let id = self.add_body(
            BodyKind::Static,
            Vec3::ZERO,
            Quat::IDENTITY,
            ColliderShape::trimesh(),
            0.0,
            material_id,
            friction_override,
            0.0,
            0.0,
            false,
        );
        let mesh = TriMesh::build(id, positions, indices);
        self.aabb[id as usize] = mesh.bounds;
        self.is_trimesh[id as usize] = true;
        self.trimeshes.push(mesh);
        self.body_bvh_dirty = true;
        id
    }

    pub fn remove_body(&mut self, id: u32) -> bool {
        let idx = id as usize;
        if idx >= self.alive.len() || !self.alive[idx] {
            return false;
        }
        self.alive[idx] = false;
        self.inv_mass[idx] = 0.0;
        self.world_inv_i[idx] = SymMat3::ZERO;
        if self.is_trimesh[idx] {
            self.trimeshes.retain(|tm| tm.body_idx != id);
        }
        self.body_bvh_dirty = true;
        true
    }

    pub fn set_ground_anchor(&mut self, id: u32, anchored: bool) {
        let idx = id as usize;
        if idx < self.alive.len() && self.alive[idx] {
            self.ground_anchor[idx] = anchored;
            self.bonds.support_dirty = true;
        }
    }

    /// Mark a dynamic structural piece as held in place by the bond graph until detached from ground.
    pub fn set_structurally_held(&mut self, id: u32, held: bool) {
        let idx = id as usize;
        if idx >= self.alive.len() || !self.alive[idx] {
            return;
        }
        if held {
            if self.mass[idx] > 0.0 {
                self.held_mass[idx] = self.mass[idx];
                self.held_local_inv_i[idx] = self.local_inv_i[idx];
            }
            self.structurally_held[idx] = true;
            self.kind[idx] = BodyKind::Static;
            self.inv_mass[idx] = 0.0;
            self.world_inv_i[idx] = SymMat3::ZERO;
            self.vel[idx] = Vec3::ZERO;
            self.ang_vel[idx] = Vec3::ZERO;
        } else if self.structurally_held[idx] {
            self.release_held_body(idx);
        }
    }

    fn release_held_body(&mut self, idx: usize) {
        self.structurally_held[idx] = false;
        self.kind[idx] = BodyKind::Dynamic;
        let m = self.held_mass[idx].max(0.05);
        self.mass[idx] = m;
        self.inv_mass[idx] = 1.0 / m;
        self.local_inv_i[idx] = self.held_local_inv_i[idx];
        self.world_inv_i[idx] = self.rot_mat[idx].world_inv_inertia(self.local_inv_i[idx]);
        self.sleeping[idx] = false;
        self.sleep_timer[idx] = 0.0;
    }

    /// Add a breakable structural bond between two bodies; strength defaults from the weaker material.
    pub fn add_bond(&mut self, body_a: u32, body_b: u32, area: f32, strength_scale: f32) -> u32 {
        let ia = body_a as usize;
        let ib = body_b as usize;
        if ia >= self.alive.len() || ib >= self.alive.len() {
            return 0;
        }
        let ma = self.materials.get(self.material_id[ia]);
        let mb = self.materials.get(self.material_id[ib]);
        let area = area.max(0.01);
        let scale = if strength_scale > 0.0 { strength_scale } else { 1.0 };
        let yield_t = ma.yield_strength.min(mb.yield_strength) * area * scale;
        let max_s = ma.fracture_strength.min(mb.fracture_strength) * area * scale;
        self.bonds.add_bond(body_a, body_b, yield_t, max_s, area)
    }

    pub fn add_joint(&mut self, kind: JointKind, body_a: u32, body_b: u32, rest_len: f32, stiffness: f32, damping: f32, min_a: f32, max_a: f32) -> u32 {
        let id = self.next_joint_id;
        self.next_joint_id += 1;
        self.joints.push(Joint { id, kind, body_a, body_b, rest_length: rest_len, stiffness, damping, min_angle: min_a, max_angle: max_a });
        id
    }

    pub fn apply_impulse(&mut self, id: u32, impulse: Vec3) {
        let idx = id as usize;
        if idx >= self.alive.len() || !self.alive[idx] || self.inv_mass[idx] == 0.0 {
            return;
        }
        self.sleeping[idx] = false;
        self.sleep_timer[idx] = 0.0;
        self.vel[idx] = self.vel[idx].add(impulse.scale(self.inv_mass[idx]));
    }

    pub fn set_velocity(&mut self, id: u32, v: Vec3, w: Vec3) {
        let idx = id as usize;
        if idx >= self.alive.len() || !self.alive[idx] {
            return;
        }
        self.sleeping[idx] = false;
        self.sleep_timer[idx] = 0.0;
        self.vel[idx] = v;
        self.ang_vel[idx] = w;
    }

    pub fn awake_count(&self) -> u32 {
        let mut c = 0u32;
        for i in 0..self.alive.len() {
            if self.alive[i] && self.kind[i] == BodyKind::Dynamic && !self.sleeping[i] {
                c += 1;
            }
        }
        c
    }

    /// Deterministic state hash for cross-machine & Rust-vs-TS parity checks.
    pub fn state_hash(&self) -> i32 {
        let mut h: i32 = 0;
        for i in 0..self.alive.len() {
            if !self.alive[i] || self.kind[i] != BodyKind::Dynamic {
                continue;
            }
            let p = self.pos[i];
            let v = ((p.x + p.y * 7.0 + p.z * 13.0) * 1e4) as i32;
            h = h.wrapping_mul(31).wrapping_add(v);
        }
        h
    }

    /// Advance the entire world by `dt` seconds.
    pub fn step(&mut self, dt_raw: f32) {
        let dt = dt_raw.clamp(1.0 / 240.0, 1.0 / 20.0);
        let n = self.alive.len();
        self.contact_events.clear();
        self.bonds.debris_handoffs.clear();

        if n == 0 {
            return;
        }

        // 1. Integrate gravity & damping onto awake dynamic bodies; update AABBs & active flags.
        self.active_flags.clear();
        self.active_flags.resize(n, 0);
        self.is_dynamic_scratch.clear();
        self.is_dynamic_scratch.resize(n, false);

        for i in 0..n {
            if !self.alive[i] {
                continue;
            }
            let is_dyn = self.kind[i] == BodyKind::Dynamic;
            self.is_dynamic_scratch[i] = is_dyn;
            self.on_ground[i] = false;

            if is_dyn && !self.sleeping[i] {
                self.vel[i] = self.vel[i].add(self.gravity.scale(dt));
                let ld = 1.0 / (1.0 + self.lin_damping[i] * dt);
                let ad = 1.0 / (1.0 + self.ang_damping[i] * dt);
                self.vel[i] = self.vel[i].scale(ld);
                self.ang_vel[i] = self.ang_vel[i].scale(ad);

                // Swept CCD guard for very fast projectiles/impactors
                if self.ccd[i] {
                    let step_v = self.vel[i].scale(dt);
                    let step_len = step_v.len();
                    if step_len > self.shape[i].bound_radius * 0.6 && step_len > 0.05 {
                        let dir = step_v.scale(1.0 / step_len);
                        let hit = self.raycast_internal(self.pos[i], dir, step_len + self.shape[i].bound_radius, Some(i as u32));
                        if hit.hit != 0 && hit.distance <= step_len + self.shape[i].bound_radius * 0.5 {
                            let hn = Vec3::from_array(hit.normal);
                            let move_d = (hit.distance - self.shape[i].bound_radius * 0.5).max(0.0);
                            self.pos[i] = self.pos[i].add(dir.scale(move_d));
                            // Slightly nudge inside to guarantee contact generation on this tick
                            self.pos[i] = self.pos[i].sub(hn.scale(0.01));
                        }
                    }
                }

                // Expand AABB slightly by swept motion so fast impactors never miss broadphase
                let base_aabb = compute_shape_aabb(self.pos[i], &self.rot_mat[i], &self.shape[i]);
                let disp = self.vel[i].scale(dt);
                let swept = Aabb::new(
                    base_aabb.min.min(base_aabb.min.add(disp)),
                    base_aabb.max.max(base_aabb.max.add(disp)),
                );
                self.aabb[i] = swept.expand(0.01);
                self.active_flags[i] = 3; // awake (1) | dynamic (2)
            } else if is_dyn {
                self.active_flags[i] = 2; // sleeping dynamic
            } else if self.kind[i] == BodyKind::Kinematic {
                self.aabb[i] = compute_shape_aabb(self.pos[i], &self.rot_mat[i], &self.shape[i]);
                self.active_flags[i] = 1; // awake kinematic
            }
        }

        // 2. Broadphase (Primitive vs Primitive)
        self.broadphase.find_pairs(
            &self.aabb,
            &self.alive,
            &self.active_flags,
            &self.is_trimesh,
            &mut self.pairs,
        );

        // 3. Narrowphase (Primitive-Primitive + Dynamic-Trimesh)
        self.manifolds.clear();

        for &(a, b) in &self.pairs {
            let ia = a as usize;
            let ib = b as usize;
            if let Some(m) = collide_primitives(
                a, self.pos[ia], &self.rot_mat[ia], &self.shape[ia],
                b, self.pos[ib], &self.rot_mat[ib], &self.shape[ib],
            ) {
                self.manifolds.push(m);
            }
        }

        // Dynamic bodies vs static Trimeshes (with per-body 4-point manifold merging!)
        if !self.trimeshes.is_empty() {
            for tm_idx in 0..self.trimeshes.len() {
                let tm_body = self.trimeshes[tm_idx].body_idx;
                let tm_bounds = self.trimeshes[tm_idx].bounds;
                for i in 0..n {
                    if !self.alive[i] || self.kind[i] != BodyKind::Dynamic || self.sleeping[i] {
                        continue;
                    }
                    if !self.aabb[i].overlaps(&tm_bounds) {
                        continue;
                    }
                    self.tri_scratch.clear();
                    self.trimeshes[tm_idx].query_aabb(&self.aabb[i], &mut self.tri_scratch);
                    if self.tri_scratch.is_empty() {
                        continue;
                    }
                    self.tri_hits_scratch.clear();
                    let p = self.pos[i];
                    let rm = &self.rot_mat[i];
                    let sh = &self.shape[i];
                    for &ti in &self.tri_scratch {
                        let tri = &self.trimeshes[tm_idx].tris[ti as usize];
                        match sh.kind {
                            ShapeKind::Sphere => {
                                if let Some(hit) = collide_tri_sphere(tri, p, sh.extents.x) {
                                    self.tri_hits_scratch.push(hit);
                                }
                            }
                            ShapeKind::Box => {
                                collide_tri_box(tri, p, rm, sh.extents, &mut self.tri_hits_scratch);
                            }
                            ShapeKind::Capsule => {
                                collide_tri_capsule(tri, p, rm, sh.extents.x, sh.extents.y, &mut self.tri_hits_scratch);
                            }
                            ShapeKind::TriMesh => {}
                        }
                    }

                    if self.tri_hits_scratch.is_empty() {
                        continue;
                    }

                    // Merge terrain/trimesh hits into at most 1-2 clean 4-point manifolds per body
                    // (bucket 0 = dominant normal, bucket 1 = oblique wall normal if angle > 45 deg).
                    let mut n0 = Vec3::ZERO;
                    let mut w0 = 0.0f32;
                    let first_n = self.tri_hits_scratch[0].0;
                    let mut pts0: [ContactPoint; 16] = [ContactPoint::default(); 16];
                    let mut cnt0 = 0usize;
                    let mut n1 = Vec3::ZERO;
                    let mut w1 = 0.0f32;
                    let mut pts1: [ContactPoint; 16] = [ContactPoint::default(); 16];
                    let mut cnt1 = 0usize;

                    for (h_idx, &(hn, hp, hpen)) in self.tri_hits_scratch.iter().enumerate() {
                        let w = hpen.max(0.001);
                        let cp = ContactPoint {
                            point: hp,
                            penetration: hpen,
                            feature_id: 0x8000_0000 | (h_idx as u32 & 0xFFFF),
                        };
                        if hn.dot(first_n) >= 0.707 {
                            n0 = n0.add(hn.scale(w));
                            w0 += w;
                            if cnt0 < 16 {
                                pts0[cnt0] = cp;
                                cnt0 += 1;
                            }
                        } else {
                            n1 = n1.add(hn.scale(w));
                            w1 += w;
                            if cnt1 < 16 {
                                pts1[cnt1] = cp;
                                cnt1 += 1;
                            }
                        }
                    }

                    if cnt0 > 0 && w0 > 0.0 {
                        let avg_n = n0.normalize_or(first_n);
                        let mut m = ContactManifold {
                            body_a: tm_body,
                            body_b: i as u32,
                            normal: avg_n,
                            count: 0,
                            points: [ContactPoint::default(); 4],
                        };
                        reduce_manifold_points(&pts0[..cnt0], avg_n, &mut m.points, &mut m.count);
                        if m.count > 0 {
                            self.manifolds.push(m);
                        }
                    }
                    if cnt1 > 0 && w1 > 0.0 {
                        let avg_n = n1.normalize_or(Vec3::Y);
                        let mut m = ContactManifold {
                            body_a: tm_body,
                            body_b: i as u32,
                            normal: avg_n,
                            count: 0,
                            points: [ContactPoint::default(); 4],
                        };
                        reduce_manifold_points(&pts1[..cnt1], avg_n, &mut m.points, &mut m.count);
                        if m.count > 0 {
                            self.manifolds.push(m);
                        }
                    }
                }
            }
        }

        // Mark grounded bodies from upward-pointing normals
        for m in &self.manifolds {
            if m.normal.y > 0.5 {
                self.on_ground[m.body_b as usize] = true;
            } else if m.normal.y < -0.5 {
                self.on_ground[m.body_a as usize] = true;
            }
        }

        // 4. Prepare TGS-Soft solver manifolds & warm-start
        let prev_stamp = self.cache.advance_stamp();
        self.cache.ensure_capacity(self.manifolds.len() * 4);
        let soft = SoftParams::compute(dt, 30.0, 1.0);

        prepare_solver_manifolds(
            &self.manifolds,
            &self.pos,
            &mut self.vel,
            &mut self.ang_vel,
            &self.inv_mass,
            &self.world_inv_i,
            &self.friction,
            &self.restitution,
            &self.cache,
            prev_stamp,
            &soft,
            &mut self.solver_manifolds,
            &mut self.solver_points,
            &mut self.point_meta,
        );

        // 5. Velocity constraint iterations (with soft penetration bias)
        solve_velocity_iterations(
            &mut self.solver_manifolds,
            &mut self.solver_points,
            &mut self.vel,
            &mut self.ang_vel,
            &soft,
            self.solver_iterations,
            true,
        );

        // 6. Solve joints (distance, spring, fixed, hinge)
        self.solve_joints(dt);

        // 7. Integrate positions & orientations for awake dynamic bodies
        for i in 0..n {
            if !self.alive[i] || self.kind[i] != BodyKind::Dynamic || self.sleeping[i] {
                continue;
            }
            self.pos[i] = self.pos[i].add(self.vel[i].scale(dt));
            self.rot[i] = self.rot[i].integrate(self.ang_vel[i], dt);
            self.rot_mat[i] = self.rot[i].to_mat3();
            self.world_inv_i[i] = self.rot_mat[i].world_inv_inertia(self.local_inv_i[i]);
            self.aabb[i] = compute_shape_aabb(self.pos[i], &self.rot_mat[i], &self.shape[i]);
        }

        // 8. Relaxation pass (zero bias — eliminates excess velocity injected by penetration correction)
        solve_velocity_iterations(
            &mut self.solver_manifolds,
            &mut self.solver_points,
            &mut self.vel,
            &mut self.ang_vel,
            &soft,
            1,
            false,
        );

        // 9. Save warm-start cache & emit Step 0 ContactEvents + accumulate impulses for Step 2 Bonds
        let has_bonds = !self.bonds.bonds.is_empty();
        if has_bonds {
            self.body_impulse_acc.clear();
            self.body_impulse_acc.resize(n, 0.0);
        }

        for sm in &self.solver_manifolds {
            let mut sum_jn = 0.0f32;
            let mut max_vn = 0.0f32;
            let mut max_pen = 0.0f32;
            let mut cx = 0.0f32;
            let mut cy = 0.0f32;
            let mut cz = 0.0f32;
            let mut any_fresh = false;

            let start = sm.pt_start as usize;
            let end = start + sm.pt_count as usize;
            for idx in start..end {
                let p = &self.solver_points[idx];
                let meta = &self.point_meta[idx];
                self.cache.store(meta.cache_key, p.jn, 0.0, 0.0);
                sum_jn += p.jn;
                let vn_abs = (-meta.vn0).max(0.0);
                if vn_abs > max_vn {
                    max_vn = vn_abs;
                }
                if meta.pen > max_pen {
                    max_pen = meta.pen;
                }
                let w = p.jn.max(1e-4);
                cx += meta.world_pt.x * w;
                cy += meta.world_pt.y * w;
                cz += meta.world_pt.z * w;
                if !meta.warm_started {
                    any_fresh = true;
                }
            }
            self.cache.store(sm.fric_key, 0.0, sm.jt1, sm.jt2);
            let sum_jt_sq = sm.jt1 * sm.jt1 + sm.jt2 * sm.jt2;

            if has_bonds && sum_jn > 0.0 {
                self.body_impulse_acc[sm.body_a as usize] += sum_jn;
                self.body_impulse_acc[sm.body_b as usize] += sum_jn;
            }

            // Skip event math (sqrt / centroid div) for silent resting contacts
            let is_hit = (any_fresh && max_vn > 0.35 && sum_jn > 0.05) || (max_vn > 0.85 && sum_jn > 0.1);
            if !is_hit && sum_jn <= 0.05 && sum_jt_sq <= 0.0004 {
                continue;
            }

            let ia = sm.body_a as usize;
            let ib = sm.body_b as usize;
            let rel_v = self.vel[ib].sub(self.vel[ia]);
            let vn_now = rel_v.dot(sm.normal);
            let vt_vec = rel_v.sub(sm.normal.scale(vn_now));
            let vt_sq = vt_vec.len_sq();
            let ang_sq = self.ang_vel[ia].len_sq().max(self.ang_vel[ib].len_sq());

            let is_scrape = !is_hit && vt_sq > 0.0625 && sum_jt_sq > 0.0004;
            let is_roll = !is_hit && !is_scrape && ang_sq > 0.2025 && sum_jn > 0.05;
            if !is_hit && !is_scrape && !is_roll {
                continue;
            }

            let sum_jt = sum_jt_sq.sqrt();
            let w_tot = sum_jn.max(sm.pt_count as f32 * 1e-4);
            let centroid = Vec3::new(cx / w_tot, cy / w_tot, cz / w_tot);
            let tangent_speed = vt_sq.sqrt();
            let energy = 0.5 * (sum_jn * max_vn + sum_jt * tangent_speed);

            if is_hit {
                self.contact_events.push(ContactEvent {
                    body_a: sm.body_a,
                    body_b: sm.body_b,
                    mat_a: self.material_id[ia],
                    mat_b: self.material_id[ib],
                    kind: ContactKind::Hit as u8,
                    _pad: [0; 3],
                    point: centroid.to_array(),
                    normal: sm.normal.to_array(),
                    normal_impulse: sum_jn,
                    tangent_impulse: sum_jt,
                    relative_speed: max_vn,
                    tangent_speed,
                    energy,
                    penetration: max_pen,
                });
            } else if is_scrape {
                self.contact_events.push(ContactEvent {
                    body_a: sm.body_a,
                    body_b: sm.body_b,
                    mat_a: self.material_id[ia],
                    mat_b: self.material_id[ib],
                    kind: ContactKind::Scrape as u8,
                    _pad: [0; 3],
                    point: centroid.to_array(),
                    normal: sm.normal.to_array(),
                    normal_impulse: sum_jn,
                    tangent_impulse: sum_jt,
                    relative_speed: max_vn,
                    tangent_speed,
                    energy: energy.max(0.5 * sum_jt * tangent_speed),
                    penetration: max_pen,
                });
            } else {
                let ang_speed = ang_sq.sqrt();
                self.contact_events.push(ContactEvent {
                    body_a: sm.body_a,
                    body_b: sm.body_b,
                    mat_a: self.material_id[ia],
                    mat_b: self.material_id[ib],
                    kind: ContactKind::Roll as u8,
                    _pad: [0; 3],
                    point: centroid.to_array(),
                    normal: sm.normal.to_array(),
                    normal_impulse: sum_jn,
                    tangent_impulse: sum_jt,
                    relative_speed: max_vn,
                    tangent_speed: ang_speed,
                    energy: 0.25 * sum_jn * ang_speed,
                    penetration: max_pen,
                });
            }
        }

        // 10. Step 2: Evaluate bond stress, damage, fracture, ground support graph & debris handoff
        if has_bonds {
            self.evaluate_bonds();
        }

        // 11. Island-based sleeping
        self.islands.update_sleeping(
            n,
            &self.alive,
            &self.is_dynamic_scratch,
            &mut self.sleeping,
            &mut self.sleep_timer,
            &mut self.vel,
            &mut self.ang_vel,
            &self.manifolds,
            dt,
        );

        self.body_bvh_dirty = true;
    }

    fn solve_joints(&mut self, dt: f32) {
        for j in &self.joints {
            let ia = j.body_a as usize;
            let ib = j.body_b as usize;
            if ia >= self.alive.len() || ib >= self.alive.len() || !self.alive[ia] || !self.alive[ib] {
                continue;
            }
            let ima = self.inv_mass[ia];
            let imb = self.inv_mass[ib];
            let total_inv = ima + imb;
            if total_inv == 0.0 {
                continue;
            }
            match j.kind {
                JointKind::Spring => {
                    let delta = self.pos[ib].sub(self.pos[ia]);
                    let dist = delta.len().max(1e-6);
                    let dir = delta.scale(1.0 / dist);
                    let diff = dist - j.rest_length;
                    let rel_v = self.vel[ib].sub(self.vel[ia]).dot(dir);
                    let force = diff * j.stiffness + rel_v * j.damping;
                    if ima > 0.0 {
                        self.sleeping[ia] = false;
                        self.vel[ia] = self.vel[ia].add(dir.scale(force * ima * dt));
                    }
                    if imb > 0.0 {
                        self.sleeping[ib] = false;
                        self.vel[ib] = self.vel[ib].sub(dir.scale(force * imb * dt));
                    }
                }
                JointKind::Distance | JointKind::Fixed => {
                    let delta = self.pos[ib].sub(self.pos[ia]);
                    let dist = delta.len().max(1e-6);
                    let dir = delta.scale(1.0 / dist);
                    let err = dist - j.rest_length;
                    let rel_v = self.vel[ib].sub(self.vel[ia]).dot(dir);
                    let imp = (rel_v + err * 0.2 / dt) / total_inv;
                    if ima > 0.0 {
                        self.vel[ia] = self.vel[ia].add(dir.scale(imp * ima));
                    }
                    if imb > 0.0 {
                        self.vel[ib] = self.vel[ib].sub(dir.scale(imp * imb));
                    }
                }
                JointKind::Hinge => {
                    let yaw = self.rot[ib].yaw();
                    if yaw < j.min_angle && self.ang_vel[ib].y < 0.0 {
                        self.ang_vel[ib].y = 0.0;
                    } else if yaw > j.max_angle && self.ang_vel[ib].y > 0.0 {
                        self.ang_vel[ib].y = 0.0;
                    }
                }
            }
        }
    }

    /// Evaluate bond damage/fracture from impact impulses, then run BFS ground support check.
    fn evaluate_bonds(&mut self) {
        let mut any_broken = false;
        let mut newly_freed_impulse: Vec<(usize, Vec3)> = Vec::new();

        for b_idx in 0..self.bonds.bonds.len() {
            let b = self.bonds.bonds[b_idx];
            if !b.intact {
                continue;
            }
            let ia = b.body_a as usize;
            let ib = b.body_b as usize;
            let imp_a = self.body_impulse_acc[ia];
            let imp_b = self.body_impulse_acc[ib];
            let stress = imp_a.max(imp_b);
            if stress <= b.yield_threshold {
                continue;
            }
            let excess = stress - b.yield_threshold;
            let rem = b.remaining_strength();
            let mid = self.pos[ia].add(self.pos[ib]).scale(0.5);
            let n = self.pos[ib].sub(self.pos[ia]).normalize_or(Vec3::Y);

            if excess >= rem {
                // Snap bond! Spend fracture energy from incoming kinetic impulse.
                self.bonds.bonds[b_idx].damage = 1.0;
                self.bonds.bonds[b_idx].intact = false;
                self.bonds.support_dirty = true;
                any_broken = true;

                self.contact_events.push(ContactEvent {
                    body_a: b.body_a,
                    body_b: b.body_b,
                    mat_a: self.material_id[ia],
                    mat_b: self.material_id[ib],
                    kind: ContactKind::Break as u8,
                    _pad: [0; 3],
                    point: mid.to_array(),
                    normal: n.to_array(),
                    normal_impulse: stress,
                    tangent_impulse: 0.0,
                    relative_speed: 0.0,
                    tangent_speed: 0.0,
                    energy: rem.max(1.0),
                    penetration: 0.0,
                });

                // Carry residual excess impulse onto the struck bonded piece once released
                let residual = (excess - rem).max(0.0);
                if residual > 0.0 {
                    let target = if imp_a >= imp_b { ia } else { ib };
                    newly_freed_impulse.push((target, n.scale(residual * 0.15)));
                }
            } else {
                // Weak hit leaves a dent / crack without breaking
                let delta_dmg = (excess / b.max_strength).clamp(0.0, 0.99);
                self.bonds.bonds[b_idx].damage = (b.damage + delta_dmg).min(0.99);
                self.contact_events.push(ContactEvent {
                    body_a: b.body_a,
                    body_b: b.body_b,
                    mat_a: self.material_id[ia],
                    mat_b: self.material_id[ib],
                    kind: ContactKind::Crack as u8,
                    _pad: [0; 3],
                    point: mid.to_array(),
                    normal: n.to_array(),
                    normal_impulse: stress,
                    tangent_impulse: 0.0,
                    relative_speed: 0.0,
                    tangent_speed: 0.0,
                    energy: excess,
                    penetration: 0.0,
                });
            }
        }

        // Also dampen colliding non-bonded impactors proportionally to fracture energy spent
        if any_broken {
            for sm in &self.solver_manifolds {
                let ia = sm.body_a as usize;
                let ib = sm.body_b as usize;
                if self.structurally_held[ia] && self.kind[ib] == BodyKind::Dynamic {
                    self.vel[ib] = self.vel[ib].scale(0.75);
                } else if self.structurally_held[ib] && self.kind[ia] == BodyKind::Dynamic {
                    self.vel[ia] = self.vel[ia].scale(0.75);
                }
            }
        }

        if self.bonds.support_dirty {
            let n = self.alive.len();
            let supported = self.bonds.compute_ground_support(n, &self.alive, &self.ground_anchor);
            let mut to_release = Vec::new();
            for i in 0..n {
                if self.alive[i] && self.structurally_held[i] && supported[i] == 0 {
                    to_release.push(i);
                }
            }
            let debris_thresh = self.bonds.debris_mass_threshold;
            for idx in to_release {
                self.release_held_body(idx);
                for &(t_idx, imp) in &newly_freed_impulse {
                    if t_idx == idx {
                        self.vel[idx] = self.vel[idx].add(imp.scale(self.inv_mass[idx]));
                    }
                }
                if debris_thresh > 0.0 && self.mass[idx] < debris_thresh {
                    self.bonds.debris_handoffs.push(DebrisHandoff {
                        body_id: idx as u32,
                        material_id: self.material_id[idx],
                        _pad: 0,
                        pos: self.pos[idx].to_array(),
                        vel: self.vel[idx].to_array(),
                        ang_vel: self.ang_vel[idx].to_array(),
                        half_extents: self.shape[idx].extents.to_array(),
                    });
                    self.remove_body(idx as u32);
                }
            }
        }
    }

    /// Directly apply a localized structural blast / damage impulse at `center` with `radius` and `impulse`.
    /// Useful for explosions, impacts, or scripted destruction tests.
    pub fn apply_damage_impulse(&mut self, center: Vec3, radius: f32, impulse: f32) -> u32 {
        let r_sq = radius * radius;
        let mut broken = 0u32;
        for b_idx in 0..self.bonds.bonds.len() {
            let b = self.bonds.bonds[b_idx];
            if !b.intact {
                continue;
            }
            let ia = b.body_a as usize;
            let ib = b.body_b as usize;
            let mid = self.pos[ia].add(self.pos[ib]).scale(0.5);
            let d_sq = mid.sub(center).len_sq();
            if d_sq > r_sq {
                continue;
            }
            let falloff = 1.0 - (d_sq.sqrt() / radius).clamp(0.0, 1.0);
            let stress = impulse * falloff;
            if stress <= b.yield_threshold {
                continue;
            }
            let excess = stress - b.yield_threshold;
            let rem = b.remaining_strength();
            let n = mid.sub(center).normalize_or(Vec3::Y);
            if excess >= rem {
                self.bonds.bonds[b_idx].damage = 1.0;
                self.bonds.bonds[b_idx].intact = false;
                self.bonds.support_dirty = true;
                broken += 1;
                self.contact_events.push(ContactEvent {
                    body_a: b.body_a,
                    body_b: b.body_b,
                    mat_a: self.material_id[ia],
                    mat_b: self.material_id[ib],
                    kind: ContactKind::Break as u8,
                    _pad: [0; 3],
                    point: mid.to_array(),
                    normal: n.to_array(),
                    normal_impulse: stress,
                    tangent_impulse: 0.0,
                    relative_speed: 0.0,
                    tangent_speed: 0.0,
                    energy: rem.max(1.0),
                    penetration: 0.0,
                });
            } else {
                self.bonds.bonds[b_idx].damage = (b.damage + excess / b.max_strength).min(0.99);
                self.contact_events.push(ContactEvent {
                    body_a: b.body_a,
                    body_b: b.body_b,
                    mat_a: self.material_id[ia],
                    mat_b: self.material_id[ib],
                    kind: ContactKind::Crack as u8,
                    _pad: [0; 3],
                    point: mid.to_array(),
                    normal: n.to_array(),
                    normal_impulse: stress,
                    tangent_impulse: 0.0,
                    relative_speed: 0.0,
                    tangent_speed: 0.0,
                    energy: excess,
                    penetration: 0.0,
                });
            }
        }

        if self.bonds.support_dirty {
            let n = self.alive.len();
            let supported = self.bonds.compute_ground_support(n, &self.alive, &self.ground_anchor);
            let mut to_release = Vec::new();
            for i in 0..n {
                if self.alive[i] && self.structurally_held[i] && supported[i] == 0 {
                    to_release.push(i);
                }
            }
            let debris_thresh = self.bonds.debris_mass_threshold;
            for idx in to_release {
                self.release_held_body(idx);
                let delta = self.pos[idx].sub(center);
                let dist = delta.len().max(0.1);
                if dist < radius * 1.5 {
                    let push = delta.scale((1.0 / dist) * (impulse * 0.08 * (1.0 - dist / (radius * 1.5))));
                    self.vel[idx] = self.vel[idx].add(push.scale(self.inv_mass[idx]));
                }
                if debris_thresh > 0.0 && self.mass[idx] < debris_thresh {
                    self.bonds.debris_handoffs.push(DebrisHandoff {
                        body_id: idx as u32,
                        material_id: self.material_id[idx],
                        _pad: 0,
                        pos: self.pos[idx].to_array(),
                        vel: self.vel[idx].to_array(),
                        ang_vel: self.ang_vel[idx].to_array(),
                        half_extents: self.shape[idx].extents.to_array(),
                    });
                    self.remove_body(idx as u32);
                }
            }
        }
        broken
    }

    /// BVH-accelerated raycast against ALL dynamic/static primitive bodies and Trimeshes.
    pub fn raycast(&mut self, origin: Vec3, dir_raw: Vec3, max_dist: f32) -> RaycastHit {
        self.raycast_internal(origin, dir_raw, max_dist, None)
    }

    fn raycast_internal(&mut self, origin: Vec3, dir_raw: Vec3, max_dist: f32, ignore_id: Option<u32>) -> RaycastHit {
        if self.body_bvh_dirty {
            self.body_bvh.rebuild(&self.aabb, &self.alive, &self.is_trimesh);
            self.body_bvh_dirty = false;
        }
        let dir = dir_raw.normalize_or(Vec3::new(0.0, -1.0, 0.0));
        let inv_dir = Vec3::new(
            if dir.x.abs() > 1e-12 { 1.0 / dir.x } else { 1e12 },
            if dir.y.abs() > 1e-12 { 1.0 / dir.y } else { 1e12 },
            if dir.z.abs() > 1e-12 { 1.0 / dir.z } else { 1e12 },
        );

        let mut best_t = max_dist;
        let mut best_body = 0u32;
        let mut best_n = Vec3::Y;
        let mut hit_any = false;

        // 1. Primitive bodies via BodyBvh
        let pos = &self.pos;
        let rot_mat = &self.rot_mat;
        let shape = &self.shape;
        self.body_bvh.query_ray_candidates(origin, inv_dir, best_t, |bi, cur_best| {
            if ignore_id == Some(bi) {
                return cur_best;
            }
            let idx = bi as usize;
            if let Some((t, n)) = ray_primitive(origin, dir, pos[idx], &rot_mat[idx], &shape[idx], cur_best) {
                best_t = t;
                best_body = bi;
                best_n = n;
                hit_any = true;
                t
            } else {
                cur_best
            }
        });

        // 2. Static Trimeshes via TriMesh BVH
        for tm in &self.trimeshes {
            if ignore_id == Some(tm.body_idx) {
                continue;
            }
            if let Some((t, n)) = tm.raycast(origin, dir, inv_dir, best_t) {
                best_t = t;
                best_body = tm.body_idx;
                best_n = n;
                hit_any = true;
            }
        }

        if hit_any {
            let pt = origin.add(dir.scale(best_t));
            RaycastHit {
                hit: 1,
                _pad: [0; 3],
                body_id: best_body,
                material_id: self.material_id[best_body as usize],
                _pad2: 0,
                distance: best_t,
                point: pt.to_array(),
                normal: best_n.to_array(),
            }
        } else {
            RaycastHit::default()
        }
    }
}

#[inline]
fn ray_primitive(origin: Vec3, dir: Vec3, pos: Vec3, rot: &Mat3, shape: &ColliderShape, max_t: f32) -> Option<(f32, Vec3)> {
    match shape.kind {
        ShapeKind::Sphere => {
            let oc = origin.sub(pos);
            let b = oc.dot(dir);
            let r = shape.extents.x;
            let c = oc.len_sq() - r * r;
            let disc = b * b - c;
            if disc < 0.0 {
                return None;
            }
            let t = -b - disc.sqrt();
            if t >= 0.0 && t <= max_t {
                let hit = origin.add(dir.scale(t));
                Some((t, hit.sub(pos).normalize_or(Vec3::Y)))
            } else {
                None
            }
        }
        ShapeKind::Box | ShapeKind::Capsule => {
            let lo = rot.mul_transpose_vec(origin.sub(pos));
            let ld = rot.mul_transpose_vec(dir);
            let ext = if shape.kind == ShapeKind::Box {
                shape.extents
            } else {
                Vec3::new(shape.extents.x, shape.extents.y + shape.extents.x, shape.extents.x)
            };
            let mut tmin = 0.0f32;
            let mut tmax = max_t;
            let mut hit_axis = 1usize;
            let mut hit_sign = 1.0f32;

            let lo_a = [lo.x, lo.y, lo.z];
            let ld_a = [ld.x, ld.y, ld.z];
            let ex_a = [ext.x, ext.y, ext.z];

            for i in 0..3 {
                if ld_a[i].abs() < 1e-8 {
                    if lo_a[i] < -ex_a[i] || lo_a[i] > ex_a[i] {
                        return None;
                    }
                } else {
                    let inv = 1.0 / ld_a[i];
                    let mut t1 = (-ex_a[i] - lo_a[i]) * inv;
                    let mut t2 = (ex_a[i] - lo_a[i]) * inv;
                    let mut sign = -1.0f32;
                    if t1 > t2 {
                        core::mem::swap(&mut t1, &mut t2);
                        sign = 1.0;
                    }
                    if t1 > tmin {
                        tmin = t1;
                        hit_axis = i;
                        hit_sign = sign;
                    }
                    if t2 < tmax {
                        tmax = t2;
                    }
                    if tmin > tmax {
                        return None;
                    }
                }
            }
            if tmin <= max_t {
                let ln = match hit_axis {
                    0 => Vec3::new(hit_sign, 0.0, 0.0),
                    1 => Vec3::new(0.0, hit_sign, 0.0),
                    _ => Vec3::new(0.0, 0.0, hit_sign),
                };
                Some((tmin, rot.mul_vec(ln)))
            } else {
                None
            }
        }
        ShapeKind::TriMesh => None,
    }
}

#[inline]
pub fn compute_shape_aabb(pos: Vec3, rot: &Mat3, shape: &ColliderShape) -> Aabb {
    match shape.kind {
        ShapeKind::Sphere => {
            let r = Vec3::splat(shape.extents.x);
            Aabb::new(pos.sub(r), pos.add(r))
        }
        ShapeKind::Box => {
            let e = shape.extents;
            let hx = rot.cx.x.abs() * e.x + rot.cy.x.abs() * e.y + rot.cz.x.abs() * e.z;
            let hy = rot.cx.y.abs() * e.x + rot.cy.y.abs() * e.y + rot.cz.y.abs() * e.z;
            let hz = rot.cx.z.abs() * e.x + rot.cy.z.abs() * e.y + rot.cz.z.abs() * e.z;
            let h = Vec3::new(hx, hy, hz);
            Aabb::new(pos.sub(h), pos.add(h))
        }
        ShapeKind::Capsule => {
            let up = rot.cy.abs().scale(shape.extents.y);
            let r = Vec3::splat(shape.extents.x);
            let h = up.add(r);
            Aabb::new(pos.sub(h), pos.add(h))
        }
        ShapeKind::TriMesh => Aabb::default(),
    }
}

#[inline]
fn shape_volume(shape: &ColliderShape) -> f32 {
    match shape.kind {
        ShapeKind::Box => 8.0 * shape.extents.x * shape.extents.y * shape.extents.z,
        ShapeKind::Sphere => (4.0 / 3.0) * core::f32::consts::PI * shape.extents.x.powi(3),
        ShapeKind::Capsule => {
            let r = shape.extents.x;
            let h = shape.extents.y * 2.0;
            core::f32::consts::PI * r * r * (h + (4.0 / 3.0) * r)
        }
        ShapeKind::TriMesh => 1.0,
    }
}

#[inline]
fn compute_local_inv_inertia(shape: &ColliderShape, mass: f32) -> Vec3 {
    match shape.kind {
        ShapeKind::Box => {
            let wx = shape.extents.x * 2.0;
            let wy = shape.extents.y * 2.0;
            let wz = shape.extents.z * 2.0;
            let ix = mass * (wy * wy + wz * wz) / 12.0;
            let iy = mass * (wx * wx + wz * wz) / 12.0;
            let iz = mass * (wx * wx + wy * wy) / 12.0;
            Vec3::new(1.0 / ix.max(1e-5), 1.0 / iy.max(1e-5), 1.0 / iz.max(1e-5))
        }
        ShapeKind::Sphere => {
            let r = shape.extents.x;
            let i = 0.4 * mass * r * r;
            Vec3::splat(1.0 / i.max(1e-5))
        }
        ShapeKind::Capsule => {
            let r = shape.extents.x;
            let h = shape.extents.y * 2.0;
            let iy = 0.5 * mass * r * r;
            let ix = mass * (0.25 * r * r + (h + r) * (h + r) / 12.0);
            Vec3::new(1.0 / ix.max(1e-5), 1.0 / iy.max(1e-5), 1.0 / ix.max(1e-5))
        }
        ShapeKind::TriMesh => Vec3::ZERO,
    }
}
