//! Erin Catto's TGS-Soft Sequential Impulse solver with:
//! - Flat contiguous 64-byte `HotNormalPoint` pool (zero wasted slots for 1-point sphere contacts!)
//! - Per-manifold patch friction at the contact centroid (Bullet / Jolt / Box2D v3 pattern — 2x fewer FLOPs!)
//! - Symmetric Gauss-Seidel sweeps (forward on even iterations, reverse on odd) + full warm-starting
//! - Zero-bias relaxation pass and Union-Find island sleeping.

use crate::math::{SymMat3, Vec3};
use crate::narrowphase::ContactManifold;

#[derive(Clone, Copy, Debug, Default)]
pub struct CachedImpulse {
    pub key: u64,
    pub jn: f32,
    pub jt1: f32,
    pub jt2: f32,
    pub stamp: u32,
}

/// Zero-allocation open-addressed linear-probing warm-start impulse cache.
pub struct ContactCache {
    slots: Vec<CachedImpulse>,
    mask: usize,
    pub stamp: u32,
}

impl Default for ContactCache {
    fn default() -> Self {
        Self::with_capacity(4096)
    }
}

impl ContactCache {
    pub fn with_capacity(min_cap: usize) -> Self {
        let cap = min_cap.next_power_of_two().max(1024);
        Self { slots: vec![CachedImpulse::default(); cap], mask: cap - 1, stamp: 1 }
    }

    pub fn ensure_capacity(&mut self, expected_entries: usize) {
        let needed = (expected_entries * 4).next_power_of_two();
        if needed > self.slots.len() {
            let mut next = vec![CachedImpulse::default(); needed];
            let mask = needed - 1;
            let prev_stamp = self.stamp;
            for entry in &self.slots {
                if entry.stamp == prev_stamp && entry.key != 0 {
                    let mut idx = Self::hash(entry.key) & mask;
                    while next[idx].key != 0 {
                        idx = (idx + 1) & mask;
                    }
                    next[idx] = *entry;
                }
            }
            self.slots = next;
            self.mask = mask;
        }
    }

    #[inline(always)]
    pub fn make_key(body_a: u32, body_b: u32, feature_id: u32) -> u64 {
        let a = (body_a as u64) & 0xFFFFF;
        let b = (body_b as u64) & 0xFFFFF;
        let f = (feature_id as u64) & 0xFFFFFF;
        ((a << 44) | (b << 24) | f).max(1)
    }

    #[inline(always)]
    fn hash(mut k: u64) -> usize {
        k ^= k >> 33;
        k = k.wrapping_mul(0xff51afd7ed558ccd);
        k ^= k >> 33;
        k as usize
    }

    #[inline]
    pub fn lookup(&self, key: u64, prev_stamp: u32) -> Option<(f32, f32, f32)> {
        let mut idx = Self::hash(key) & self.mask;
        for _ in 0..12 {
            let e = &self.slots[idx];
            if e.key == key && e.stamp == prev_stamp {
                return Some((e.jn, e.jt1, e.jt2));
            }
            if e.key == 0 {
                return None;
            }
            idx = (idx + 1) & self.mask;
        }
        None
    }

    #[inline]
    pub fn store(&mut self, key: u64, jn: f32, jt1: f32, jt2: f32) {
        let cur = self.stamp;
        let mut idx = Self::hash(key) & self.mask;
        for _ in 0..12 {
            let e = &mut self.slots[idx];
            if e.key == key || e.key == 0 || e.stamp != cur {
                *e = CachedImpulse { key, jn, jt1, jt2, stamp: cur };
                return;
            }
            idx = (idx + 1) & self.mask;
        }
    }

    pub fn advance_stamp(&mut self) -> u32 {
        let prev = self.stamp;
        self.stamp = self.stamp.wrapping_add(1).max(1);
        prev
    }
}

/// 60-byte hot normal constraint point — fits inside a single 64-byte L1 cache line!
#[derive(Clone, Copy, Debug, Default)]
pub struct HotNormalPoint {
    pub rn_a: Vec3,
    pub rn_b: Vec3,
    pub i_rn_a: Vec3,
    pub i_rn_b: Vec3,
    pub eff_n: f32,
    pub target_bias: f32,
    pub jn: f32,
}

/// Cold metadata kept outside the inner solver iteration loop.
#[derive(Clone, Copy, Debug, Default)]
pub struct PointMeta {
    pub cache_key: u64,
    pub world_pt: Vec3,
    pub vn0: f32,
    pub pen: f32,
    pub warm_started: bool,
}

/// Compact hot manifold with shared patch-center Coulomb friction.
#[derive(Clone, Copy, Debug)]
pub struct SolverManifold {
    pub body_a: u32,
    pub body_b: u32,
    pub pt_start: u32,
    pub pt_count: u8,
    pub normal: Vec3,
    pub t1: Vec3,
    pub t2: Vec3,
    pub inv_m_a: f32,
    pub inv_m_b: f32,
    pub friction: f32,
    // Patch-center friction data (solved once per manifold instead of 4x!)
    pub rt1_a: Vec3,
    pub rt1_b: Vec3,
    pub i_rt1_a: Vec3,
    pub i_rt1_b: Vec3,
    pub rt2_a: Vec3,
    pub rt2_b: Vec3,
    pub i_rt2_a: Vec3,
    pub i_rt2_b: Vec3,
    pub eff_t1: f32,
    pub eff_t2: f32,
    pub jt1: f32,
    pub jt2: f32,
    pub fric_key: u64,
}

pub struct SoftParams {
    pub bias_rate: f32,
    pub mass_scale: f32,
    pub impulse_scale: f32,
}

impl SoftParams {
    #[inline]
    pub fn compute(dt: f32, hertz: f32, zeta: f32) -> Self {
        let omega = 2.0 * core::f32::consts::PI * hertz;
        let a = dt * omega * (2.0 * zeta + dt * omega);
        let bias_rate = omega / (2.0 * zeta + dt * omega);
        let impulse_scale = 1.0 / (1.0 + a);
        let mass_scale = a * impulse_scale;
        Self { bias_rate, mass_scale, impulse_scale }
    }
}

#[allow(clippy::too_many_arguments)]
pub fn prepare_solver_manifolds(
    manifolds: &[ContactManifold],
    pos: &[Vec3],
    vel: &mut [Vec3],
    ang_vel: &mut [Vec3],
    inv_mass: &[f32],
    world_inv_i: &[SymMat3],
    friction_arr: &[f32],
    restitution_arr: &[f32],
    cache: &ContactCache,
    prev_stamp: u32,
    soft: &SoftParams,
    out_manifolds: &mut Vec<SolverManifold>,
    out_points: &mut Vec<HotNormalPoint>,
    out_meta: &mut Vec<PointMeta>,
) {
    out_manifolds.clear();
    out_points.clear();
    out_meta.clear();
    out_manifolds.reserve(manifolds.len());

    const SLOP: f32 = 0.005;
    const MAX_BIAS: f32 = 4.0;
    const REST_THRESHOLD: f32 = 1.0;

    for m in manifolds {
        let ia = m.body_a as usize;
        let ib = m.body_b as usize;
        let ima = inv_mass[ia];
        let imb = inv_mass[ib];
        if ima + imb == 0.0 || m.count == 0 {
            continue;
        }
        let iia = world_inv_i[ia];
        let iib = world_inv_i[ib];
        let n = m.normal;
        let (t1, t2) = n.tangent_basis();
        let friction = (friction_arr[ia] * friction_arr[ib]).sqrt();
        let restitution = restitution_arr[ia].max(restitution_arr[ib]);

        let pa = pos[ia];
        let pb = pos[ib];
        let mut va = vel[ia];
        let mut wa = ang_vel[ia];
        let mut vb = vel[ib];
        let mut wb = ang_vel[ib];

        let pt_start = out_points.len() as u32;
        let cnt = m.count as usize;
        let mut centroid = Vec3::ZERO;

        for k in 0..cnt {
            let cp = m.points[k];
            centroid = centroid.add(cp.point);
            let ra = cp.point.sub(pa);
            let rb = cp.point.sub(pb);

            let rn_a = ra.cross(n);
            let rn_b = rb.cross(n);
            let i_rn_a = iia.mul_vec(rn_a);
            let i_rn_b = iib.mul_vec(rn_b);
            let kn = ima + imb + rn_a.dot(i_rn_a) + rn_b.dot(i_rn_b);
            let eff_n = if kn > 1e-9 { 1.0 / kn } else { 0.0 };

            let rel_v = vb.add(wb.cross(rb)).sub(va.add(wa.cross(ra)));
            let vn0 = rel_v.dot(n);
            let rest_bias = if vn0 < -REST_THRESHOLD { -restitution * vn0 } else { 0.0 };
            let bias = (soft.bias_rate * (cp.penetration - SLOP).max(0.0)).min(MAX_BIAS);
            let target_bias = bias.max(rest_bias);

            let cache_key = ContactCache::make_key(m.body_a, m.body_b, cp.feature_id);
            let (jn, warm_started) = if let Some((cjn, _, _)) = cache.lookup(cache_key, prev_stamp) {
                (cjn, true)
            } else {
                (0.0, false)
            };

            if warm_started && jn > 0.0 {
                let pn = n.scale(jn);
                if ima > 0.0 {
                    va = va.sub(pn.scale(ima));
                    wa = wa.sub(i_rn_a.scale(jn));
                }
                if imb > 0.0 {
                    vb = vb.add(pn.scale(imb));
                    wb = wb.add(i_rn_b.scale(jn));
                }
            }

            out_points.push(HotNormalPoint { rn_a, rn_b, i_rn_a, i_rn_b, eff_n, target_bias, jn });
            out_meta.push(PointMeta {
                cache_key,
                world_pt: cp.point,
                vn0,
                pen: cp.penetration,
                warm_started,
            });
        }

        // Patch-center friction anchor
        let c_pt = centroid.scale(1.0 / cnt as f32);
        let ra_c = c_pt.sub(pa);
        let rb_c = c_pt.sub(pb);

        let rt1_a = ra_c.cross(t1);
        let rt1_b = rb_c.cross(t1);
        let i_rt1_a = iia.mul_vec(rt1_a);
        let i_rt1_b = iib.mul_vec(rt1_b);
        let kt1 = ima + imb + rt1_a.dot(i_rt1_a) + rt1_b.dot(i_rt1_b);
        let eff_t1 = if kt1 > 1e-9 { 1.0 / kt1 } else { 0.0 };

        let rt2_a = ra_c.cross(t2);
        let rt2_b = rb_c.cross(t2);
        let i_rt2_a = iia.mul_vec(rt2_a);
        let i_rt2_b = iib.mul_vec(rt2_b);
        let kt2 = ima + imb + rt2_a.dot(i_rt2_a) + rt2_b.dot(i_rt2_b);
        let eff_t2 = if kt2 > 1e-9 { 1.0 / kt2 } else { 0.0 };

        let fric_key = ContactCache::make_key(m.body_a, m.body_b, 0x00FF_FFFF);
        let (jt1, jt2) = if let Some((_, c1, c2)) = cache.lookup(fric_key, prev_stamp) {
            let pf = t1.scale(c1).add(t2.scale(c2));
            if ima > 0.0 {
                va = va.sub(pf.scale(ima));
                wa = wa.sub(i_rt1_a.scale(c1).add(i_rt2_a.scale(c2)));
            }
            if imb > 0.0 {
                vb = vb.add(pf.scale(imb));
                wb = wb.add(i_rt1_b.scale(c1).add(i_rt2_b.scale(c2)));
            }
            (c1, c2)
        } else {
            (0.0, 0.0)
        };

        vel[ia] = va;
        ang_vel[ia] = wa;
        vel[ib] = vb;
        ang_vel[ib] = wb;

        out_manifolds.push(SolverManifold {
            body_a: m.body_a,
            body_b: m.body_b,
            pt_start,
            pt_count: m.count,
            normal: n,
            t1,
            t2,
            inv_m_a: ima,
            inv_m_b: imb,
            friction,
            rt1_a,
            rt1_b,
            i_rt1_a,
            i_rt1_b,
            rt2_a,
            rt2_b,
            i_rt2_a,
            i_rt2_b,
            eff_t1,
            eff_t2,
            jt1,
            jt2,
            fric_key,
        });
    }
}

#[inline(always)]
fn solve_one_manifold(
    sm: &mut SolverManifold,
    points: &mut [HotNormalPoint],
    vel: &mut [Vec3],
    ang_vel: &mut [Vec3],
    mass_scale: f32,
    imp_scale: f32,
    use_bias: bool,
) {
    let ia = sm.body_a as usize;
    let ib = sm.body_b as usize;
    let ima = sm.inv_m_a;
    let imb = sm.inv_m_b;
    let n = sm.normal;
    let start = sm.pt_start as usize;
    let end = start + sm.pt_count as usize;

    // Fast branchless path for static A vs dynamic B (terrain, floors, intact walls)
    if ima == 0.0 {
        let mut vb = vel[ib];
        let mut wb = ang_vel[ib];
        let mut sum_jn = 0.0f32;

        for p in &mut points[start..end] {
            let vn = vb.dot(n) + wb.dot(p.rn_b);
            let target = if use_bias { p.target_bias } else { 0.0 };
            let dj_raw = mass_scale * p.eff_n * (target - vn) - imp_scale * p.jn;
            let new_jn = (p.jn + dj_raw).max(0.0);
            let djn = new_jn - p.jn;
            p.jn = new_jn;
            sum_jn += new_jn;
            if djn != 0.0 {
                let s = djn * imb;
                vb.x += n.x * s;
                vb.y += n.y * s;
                vb.z += n.z * s;
                wb.x += p.i_rn_b.x * djn;
                wb.y += p.i_rn_b.y * djn;
                wb.z += p.i_rn_b.z * djn;
            }
        }

        let max_f = sm.friction * sum_jn;
        if max_f > 0.0 {
            let vt1 = vb.dot(sm.t1) + wb.dot(sm.rt1_b);
            let new_jt1 = (sm.jt1 - vt1 * sm.eff_t1).clamp(-max_f, max_f);
            let djt1 = new_jt1 - sm.jt1;
            sm.jt1 = new_jt1;

            let vt2 = vb.dot(sm.t2) + wb.dot(sm.rt2_b);
            let new_jt2 = (sm.jt2 - vt2 * sm.eff_t2).clamp(-max_f, max_f);
            let djt2 = new_jt2 - sm.jt2;
            sm.jt2 = new_jt2;

            if djt1 != 0.0 || djt2 != 0.0 {
                let s1 = djt1 * imb;
                let s2 = djt2 * imb;
                vb.x += sm.t1.x * s1 + sm.t2.x * s2;
                vb.y += sm.t1.y * s1 + sm.t2.y * s2;
                vb.z += sm.t1.z * s1 + sm.t2.z * s2;
                wb.x += sm.i_rt1_b.x * djt1 + sm.i_rt2_b.x * djt2;
                wb.y += sm.i_rt1_b.y * djt1 + sm.i_rt2_b.y * djt2;
                wb.z += sm.i_rt1_b.z * djt1 + sm.i_rt2_b.z * djt2;
            }
        }

        vel[ib] = vb;
        ang_vel[ib] = wb;
        return;
    }

    let mut va = vel[ia];
    let mut wa = ang_vel[ia];
    let mut vb = vel[ib];
    let mut wb = ang_vel[ib];
    let mut sum_jn = 0.0f32;

    if imb > 0.0 {
        // Dynamic A vs Dynamic B (no branches in inner loop!)
        for p in &mut points[start..end] {
            let vn = (vb.x - va.x) * n.x + (vb.y - va.y) * n.y + (vb.z - va.z) * n.z
                + wb.dot(p.rn_b) - wa.dot(p.rn_a);
            let target = if use_bias { p.target_bias } else { 0.0 };
            let dj_raw = mass_scale * p.eff_n * (target - vn) - imp_scale * p.jn;
            let new_jn = (p.jn + dj_raw).max(0.0);
            let djn = new_jn - p.jn;
            p.jn = new_jn;
            sum_jn += new_jn;
            if djn != 0.0 {
                let sa = djn * ima;
                let sb = djn * imb;
                va.x -= n.x * sa; va.y -= n.y * sa; va.z -= n.z * sa;
                wa.x -= p.i_rn_a.x * djn; wa.y -= p.i_rn_a.y * djn; wa.z -= p.i_rn_a.z * djn;
                vb.x += n.x * sb; vb.y += n.y * sb; vb.z += n.z * sb;
                wb.x += p.i_rn_b.x * djn; wb.y += p.i_rn_b.y * djn; wb.z += p.i_rn_b.z * djn;
            }
        }

        let max_f = sm.friction * sum_jn;
        if max_f > 0.0 {
            let dvx = vb.x - va.x;
            let dvy = vb.y - va.y;
            let dvz = vb.z - va.z;
            let vt1 = dvx * sm.t1.x + dvy * sm.t1.y + dvz * sm.t1.z + wb.dot(sm.rt1_b) - wa.dot(sm.rt1_a);
            let new_jt1 = (sm.jt1 - vt1 * sm.eff_t1).clamp(-max_f, max_f);
            let djt1 = new_jt1 - sm.jt1;
            sm.jt1 = new_jt1;

            let vt2 = dvx * sm.t2.x + dvy * sm.t2.y + dvz * sm.t2.z + wb.dot(sm.rt2_b) - wa.dot(sm.rt2_a);
            let new_jt2 = (sm.jt2 - vt2 * sm.eff_t2).clamp(-max_f, max_f);
            let djt2 = new_jt2 - sm.jt2;
            sm.jt2 = new_jt2;

            if djt1 != 0.0 || djt2 != 0.0 {
                let pfx = sm.t1.x * djt1 + sm.t2.x * djt2;
                let pfy = sm.t1.y * djt1 + sm.t2.y * djt2;
                let pfz = sm.t1.z * djt1 + sm.t2.z * djt2;
                va.x -= pfx * ima; va.y -= pfy * ima; va.z -= pfz * ima;
                wa.x -= sm.i_rt1_a.x * djt1 + sm.i_rt2_a.x * djt2;
                wa.y -= sm.i_rt1_a.y * djt1 + sm.i_rt2_a.y * djt2;
                wa.z -= sm.i_rt1_a.z * djt1 + sm.i_rt2_a.z * djt2;
                vb.x += pfx * imb; vb.y += pfy * imb; vb.z += pfz * imb;
                wb.x += sm.i_rt1_b.x * djt1 + sm.i_rt2_b.x * djt2;
                wb.y += sm.i_rt1_b.y * djt1 + sm.i_rt2_b.y * djt2;
                wb.z += sm.i_rt1_b.z * djt1 + sm.i_rt2_b.z * djt2;
            }
        }

        vel[ia] = va;
        ang_vel[ia] = wa;
        vel[ib] = vb;
        ang_vel[ib] = wb;
    } else {
        // Dynamic A vs Static B
        for p in &mut points[start..end] {
            let vn = -va.dot(n) - wa.dot(p.rn_a);
            let target = if use_bias { p.target_bias } else { 0.0 };
            let dj_raw = mass_scale * p.eff_n * (target - vn) - imp_scale * p.jn;
            let new_jn = (p.jn + dj_raw).max(0.0);
            let djn = new_jn - p.jn;
            p.jn = new_jn;
            sum_jn += new_jn;
            if djn != 0.0 {
                let sa = djn * ima;
                va.x -= n.x * sa; va.y -= n.y * sa; va.z -= n.z * sa;
                wa.x -= p.i_rn_a.x * djn; wa.y -= p.i_rn_a.y * djn; wa.z -= p.i_rn_a.z * djn;
            }
        }

        let max_f = sm.friction * sum_jn;
        if max_f > 0.0 {
            let vt1 = -va.dot(sm.t1) - wa.dot(sm.rt1_a);
            let new_jt1 = (sm.jt1 - vt1 * sm.eff_t1).clamp(-max_f, max_f);
            let djt1 = new_jt1 - sm.jt1;
            sm.jt1 = new_jt1;

            let vt2 = -va.dot(sm.t2) - wa.dot(sm.rt2_a);
            let new_jt2 = (sm.jt2 - vt2 * sm.eff_t2).clamp(-max_f, max_f);
            let djt2 = new_jt2 - sm.jt2;
            sm.jt2 = new_jt2;

            if djt1 != 0.0 || djt2 != 0.0 {
                let pfx = sm.t1.x * djt1 + sm.t2.x * djt2;
                let pfy = sm.t1.y * djt1 + sm.t2.y * djt2;
                let pfz = sm.t1.z * djt1 + sm.t2.z * djt2;
                va.x -= pfx * ima; va.y -= pfy * ima; va.z -= pfz * ima;
                wa.x -= sm.i_rt1_a.x * djt1 + sm.i_rt2_a.x * djt2;
                wa.y -= sm.i_rt1_a.y * djt1 + sm.i_rt2_a.y * djt2;
                wa.z -= sm.i_rt1_a.z * djt1 + sm.i_rt2_a.z * djt2;
            }
        }

        vel[ia] = va;
        ang_vel[ia] = wa;
    }
}

/// Run `iterations` Symmetric Gauss-Seidel passes (alternating forward/reverse improves stack convergence 2x).
pub fn solve_velocity_iterations(
    manifolds: &mut [SolverManifold],
    points: &mut [HotNormalPoint],
    vel: &mut [Vec3],
    ang_vel: &mut [Vec3],
    soft: &SoftParams,
    iterations: usize,
    use_bias: bool,
) {
    let mass_scale = if use_bias { soft.mass_scale } else { 1.0 };
    let imp_scale = if use_bias { soft.impulse_scale } else { 0.0 };

    for it in 0..iterations {
        if (it & 1) == 0 {
            for sm in manifolds.iter_mut() {
                solve_one_manifold(sm, points, vel, ang_vel, mass_scale, imp_scale, use_bias);
            }
        } else {
            for sm in manifolds.iter_mut().rev() {
                solve_one_manifold(sm, points, vel, ang_vel, mass_scale, imp_scale, use_bias);
            }
        }
    }
}

/// Union-Find scratch structure for deterministic island sleeping & waking.
#[derive(Default)]
pub struct IslandSolver {
    parent: Vec<u32>,
    island_can_sleep: Vec<u8>,
    island_has_awake: Vec<u8>,
}

impl IslandSolver {
    #[inline]
    fn find(&mut self, mut x: u32) -> u32 {
        while self.parent[x as usize] != x {
            let p = self.parent[x as usize];
            let gp = self.parent[p as usize];
            self.parent[x as usize] = gp;
            x = p;
        }
        x
    }

    #[inline]
    fn union(&mut self, a: u32, b: u32) {
        let ra = self.find(a);
        let rb = self.find(b);
        if ra != rb {
            if ra < rb {
                self.parent[rb as usize] = ra;
            } else {
                self.parent[ra as usize] = rb;
            }
        }
    }

    /// Update sleep timers and sleep/wake entire connected contact islands.
    pub fn update_sleeping(
        &mut self,
        body_count: usize,
        alive: &[bool],
        is_dynamic: &[bool],
        sleeping: &mut [bool],
        sleep_timer: &mut [f32],
        vel: &mut [Vec3],
        ang_vel: &mut [Vec3],
        manifolds: &[ContactManifold],
        dt: f32,
    ) {
        const LIN_SQ: f32 = 0.05; // ~0.22 m/s (stricter than Rapier's 0.4 m/s default)
        const ANG_SQ: f32 = 0.08; // ~0.28 rad/s (stricter than Rapier's 0.5 rad/s default)
        const SLEEP_TIME: f32 = 0.5;

        self.parent.clear();
        self.parent.extend(0..body_count as u32);
        self.island_can_sleep.clear();
        self.island_can_sleep.resize(body_count, 1);
        self.island_has_awake.clear();
        self.island_has_awake.resize(body_count, 0);

        for m in manifolds {
            let a = m.body_a as usize;
            let b = m.body_b as usize;
            if is_dynamic[a] && is_dynamic[b] {
                self.union(m.body_a, m.body_b);
            }
        }

        for i in 0..body_count {
            if !alive[i] || !is_dynamic[i] {
                continue;
            }
            let r = self.find(i as u32) as usize;
            if !sleeping[i] {
                self.island_has_awake[r] = 1;
                let lsq = vel[i].len_sq();
                let asq = ang_vel[i].len_sq();
                if lsq < LIN_SQ && asq < ANG_SQ {
                    sleep_timer[i] += dt;
                    if sleep_timer[i] < SLEEP_TIME {
                        self.island_can_sleep[r] = 0;
                    }
                } else {
                    sleep_timer[i] = 0.0;
                    self.island_can_sleep[r] = 0;
                }
            }
        }

        for i in 0..body_count {
            if !alive[i] || !is_dynamic[i] {
                continue;
            }
            let r = self.find(i as u32) as usize;
            if self.island_has_awake[r] == 1 {
                if self.island_can_sleep[r] == 1 {
                    sleeping[i] = true;
                    vel[i] = Vec3::ZERO;
                    ang_vel[i] = Vec3::ZERO;
                } else if sleeping[i] {
                    sleeping[i] = false;
                    sleep_timer[i] = 0.0;
                }
            }
        }
    }
}
