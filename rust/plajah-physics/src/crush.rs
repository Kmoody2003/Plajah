//! Step 4: Sheet-Metal Campbell Crush & Moving-Plane Mesh Deformation.
//!
//! Pure deterministic math shared by any vehicle or sheet-metal object:
//! - Campbell crash-reconstruction curve: F/w = A + B*C => E/w = A*C + 0.5*B*C^2.
//! - Moving crush plane with quartic falloff D(r) = depth * (1 - (r/R)^2)^2 and buckle ripples.
//! - Detachable hinged panels that bend with zone crush and tear off past crush/energy limits.

use crate::material::{MAT_ALUMINIUM, MAT_STEEL, MaterialId};

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CrushZone {
    Front = 0,
    Rear = 1,
    Left = 2,
    Right = 3,
}

impl CrushZone {
    pub const fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Front,
            1 => Self::Rear,
            2 => Self::Left,
            _ => Self::Right,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct CampbellCoeff {
    /// N/m of contact width
    pub a: f32,
    /// N/m^2 of contact width
    pub b: f32,
    /// Maximum fold depth in metres
    pub max_depth: f32,
}

/// Baseline steel sheet-metal Campbell coefficients (front/rear rails stiff, side doors soft).
pub const DEFAULT_CAMPBELL: [CampbellCoeff; 4] = [
    CampbellCoeff { a: 35_000.0, b: 1_100_000.0, max_depth: 0.85 }, // Front
    CampbellCoeff { a: 30_000.0, b: 900_000.0, max_depth: 0.75 },   // Rear
    CampbellCoeff { a: 15_000.0, b: 450_000.0, max_depth: 0.32 },   // Left
    CampbellCoeff { a: 15_000.0, b: 450_000.0, max_depth: 0.32 },   // Right
];

/// Scale Campbell stiffness for non-steel sheet materials (e.g., aluminium folds ~0.68x stiffness).
#[inline]
pub fn campbell_for_material(zone: CrushZone, material_id: MaterialId) -> CampbellCoeff {
    let base = DEFAULT_CAMPBELL[zone as usize];
    let scale = match material_id {
        MAT_STEEL => 1.0,
        MAT_ALUMINIUM => 0.68,
        _ => 1.0,
    };
    CampbellCoeff { a: base.a * scale, b: base.b * scale, max_depth: base.max_depth }
}

/// Crush depth (m) for absorbed energy `energy_j` (J) over contact width `width_m` (m).
#[inline]
pub fn campbell_crush(energy_j: f32, width_m: f32, c: CampbellCoeff) -> f32 {
    if !(energy_j > 0.0) {
        return 0.0;
    }
    let e = energy_j / width_m.max(0.3);
    let depth = (-c.a + (c.a * c.a + 2.0 * c.b * e).sqrt()) / c.b;
    depth.min(c.max_depth).max(0.0)
}

/// Inverse of `campbell_crush` below `max_depth`: energy (J) required to fold `depth_m` over `width_m`.
#[inline]
pub fn campbell_energy(depth_m: f32, width_m: f32, c: CampbellCoeff) -> f32 {
    if !(depth_m > 0.0) {
        return 0.0;
    }
    (c.a * depth_m + 0.5 * c.b * depth_m * depth_m) * width_m.max(0.3)
}

#[inline]
pub fn zone_of(lx: f32, lz: f32) -> CrushZone {
    if lz.abs() >= lx.abs() * 0.8 {
        if lz >= 0.0 { CrushZone::Front } else { CrushZone::Rear }
    } else if lx >= 0.0 {
        CrushZone::Left
    } else {
        CrushZone::Right
    }
}

#[inline]
fn hash3(x: f64, y: f64, z: f64) -> f64 {
    let s = (x * 127.1 + y * 311.7 + z * 74.7).sin() * 43758.5453;
    s - s.floor()
}

/// Fold `pos` (interleaved xyz f32 triplets) in place against a moving crush plane with quartic
/// lateral falloff and buckle ripples. Uses f64 trig/hash internally so results match TypeScript
/// (`Math.sin`, `Math.floor`, `Math.sqrt`) closely across platforms. Returns number of vertices moved.
#[allow(clippy::too_many_arguments)]
pub fn crush_plane(
    pos: &mut [f32],
    px: f32, py: f32, pz: f32,
    dx: f32, dy: f32, dz: f32,
    depth: f32,
    radius: f32,
    buckle: f32,
    outer: f32,
) -> u32 {
    let r = radius as f64;
    let r2_max = r * r;
    if r2_max <= 1e-12 || depth <= 0.0 {
        return 0;
    }
    let px = px as f64;
    let py = py as f64;
    let pz = pz as f64;
    let dx = dx as f64;
    let dy = dy as f64;
    let dz = dz as f64;
    let depth = depth as f64;
    let buckle = buckle as f64;
    let outer = outer as f64;

    let mut ux = -dz;
    let mut uy = 0.0f64;
    let mut uz = dx;
    if ux.abs() + uz.abs() < 1e-6 {
        ux = 1.0;
        uy = 0.0;
        uz = 0.0;
    }
    let u_len = (ux * ux + uy * uy + uz * uz).sqrt();
    ux /= u_len;
    uz /= u_len;

    let mut moved = 0u32;
    let mut o = 0usize;
    while o + 2 < pos.len() {
        let vx = pos[o] as f64;
        let vy = pos[o + 1] as f64;
        let vz = pos[o + 2] as f64;

        let rx = vx - px;
        let ry = vy - py;
        let rz = vz - pz;
        let s = rx * dx + ry * dy + rz * dz;
        if s < -outer || s > depth {
            o += 3;
            continue;
        }
        let lx = rx - s * dx;
        let ly = (ry - s * dy) * 1.3;
        let lz = rz - s * dz;
        let r2 = lx * lx + ly * ly + lz * lz;
        if r2 >= r2_max {
            o += 3;
            continue;
        }
        let q = 1.0 - r2 / r2_max;
        let d_plane = depth * q * q;
        if s >= d_plane - 1e-4 {
            o += 3;
            continue;
        }
        let push = d_plane - s;
        let n = hash3(vx * 13.1, vy * 13.1, vz * 13.1) - 0.5;
        let ripple = (r2.sqrt() * 26.0 + n * 2.0).sin() * push * buckle;
        pos[o] = (vx + dx * push + ux * ripple * 0.4) as f32;
        pos[o + 1] = (vy + dy * push + ripple * 0.6 + n * push * buckle * 0.7) as f32;
        pos[o + 2] = (vz + dz * push + uz * ripple * 0.4) as f32;
        moved += 1;
        o += 3;
    }
    moved
}
