//! Deterministic 3D vector, quaternion, symmetric 3x3 inertia, and AABB math.
//! Strict IEEE-754 f32 operations (no fused multiply-add contraction) so native Rust,
//! wasm32 (+simd128), and the TypeScript Math.fround fallback produce matching results.

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Vec3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

impl Vec3 {
    pub const ZERO: Self = Self { x: 0.0, y: 0.0, z: 0.0 };
    pub const X: Self = Self { x: 1.0, y: 0.0, z: 0.0 };
    pub const Y: Self = Self { x: 0.0, y: 1.0, z: 0.0 };
    pub const Z: Self = Self { x: 0.0, y: 0.0, z: 1.0 };

    #[inline(always)]
    pub const fn new(x: f32, y: f32, z: f32) -> Self {
        Self { x, y, z }
    }

    #[inline(always)]
    pub const fn splat(v: f32) -> Self {
        Self { x: v, y: v, z: v }
    }

    #[inline(always)]
    pub const fn from_array(a: [f32; 3]) -> Self {
        Self { x: a[0], y: a[1], z: a[2] }
    }

    #[inline(always)]
    pub const fn to_array(self) -> [f32; 3] {
        [self.x, self.y, self.z]
    }

    #[inline(always)]
    pub fn add(self, o: Self) -> Self {
        Self { x: self.x + o.x, y: self.y + o.y, z: self.z + o.z }
    }

    #[inline(always)]
    pub fn sub(self, o: Self) -> Self {
        Self { x: self.x - o.x, y: self.y - o.y, z: self.z - o.z }
    }

    #[inline(always)]
    pub fn scale(self, s: f32) -> Self {
        Self { x: self.x * s, y: self.y * s, z: self.z * s }
    }

    #[inline(always)]
    pub fn neg(self) -> Self {
        Self { x: -self.x, y: -self.y, z: -self.z }
    }

    #[inline(always)]
    pub fn dot(self, o: Self) -> f32 {
        self.x * o.x + self.y * o.y + self.z * o.z
    }

    #[inline(always)]
    pub fn cross(self, o: Self) -> Self {
        Self {
            x: self.y * o.z - self.z * o.y,
            y: self.z * o.x - self.x * o.z,
            z: self.x * o.y - self.y * o.x,
        }
    }

    #[inline(always)]
    pub fn len_sq(self) -> f32 {
        self.dot(self)
    }

    #[inline(always)]
    pub fn len(self) -> f32 {
        self.len_sq().sqrt()
    }

    #[inline(always)]
    pub fn normalize_or(self, fallback: Self) -> Self {
        let lsq = self.len_sq();
        if lsq > 1e-12 {
            let inv = 1.0 / lsq.sqrt();
            self.scale(inv)
        } else {
            fallback
        }
    }

    #[inline(always)]
    pub fn abs(self) -> Self {
        Self { x: self.x.abs(), y: self.y.abs(), z: self.z.abs() }
    }

    #[inline(always)]
    pub fn min(self, o: Self) -> Self {
        Self { x: self.x.min(o.x), y: self.y.min(o.y), z: self.z.min(o.z) }
    }

    #[inline(always)]
    pub fn max(self, o: Self) -> Self {
        Self { x: self.x.max(o.x), y: self.y.max(o.y), z: self.z.max(o.z) }
    }

    #[inline(always)]
    pub fn clamp(self, lo: Self, hi: Self) -> Self {
        Self {
            x: self.x.max(lo.x).min(hi.x),
            y: self.y.max(lo.y).min(hi.y),
            z: self.z.max(lo.z).min(hi.z),
        }
    }

    #[inline(always)]
    pub fn axis(self, idx: usize) -> f32 {
        match idx {
            0 => self.x,
            1 => self.y,
            _ => self.z,
        }
    }

    /// Deterministic orthonormal tangent basis (t1, t2) perpendicular to unit normal `self`.
    #[inline(always)]
    pub fn tangent_basis(self) -> (Self, Self) {
        // Erin Catto / Duff-style branchless-safe basis: choose axis least aligned with normal
        let t1 = if self.x.abs() >= 0.57735 {
            Self::new(self.y, -self.x, 0.0).normalize_or(Self::X)
        } else {
            Self::new(0.0, self.z, -self.y).normalize_or(Self::Z)
        };
        let t2 = self.cross(t1);
        (t1, t2)
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Quat {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub w: f32,
}

impl Default for Quat {
    fn default() -> Self {
        Self::IDENTITY
    }
}

impl Quat {
    pub const IDENTITY: Self = Self { x: 0.0, y: 0.0, z: 0.0, w: 1.0 };

    #[inline(always)]
    pub const fn new(x: f32, y: f32, z: f32, w: f32) -> Self {
        Self { x, y, z, w }
    }

    #[inline(always)]
    pub fn from_yaw(yaw: f32) -> Self {
        let half = yaw * 0.5;
        Self { x: 0.0, y: half.sin(), z: 0.0, w: half.cos() }
    }

    #[inline(always)]
    pub fn normalize(self) -> Self {
        let lsq = self.x * self.x + self.y * self.y + self.z * self.z + self.w * self.w;
        if lsq > 1e-12 {
            let inv = 1.0 / lsq.sqrt();
            Self { x: self.x * inv, y: self.y * inv, z: self.z * inv, w: self.w * inv }
        } else {
            Self::IDENTITY
        }
    }

    #[inline(always)]
    pub fn conjugate(self) -> Self {
        Self { x: -self.x, y: -self.y, z: -self.z, w: self.w }
    }

    #[inline(always)]
    pub fn mul(self, b: Self) -> Self {
        Self {
            x: self.w * b.x + self.x * b.w + self.y * b.z - self.z * b.y,
            y: self.w * b.y - self.x * b.z + self.y * b.w + self.z * b.x,
            z: self.w * b.z + self.x * b.y - self.y * b.x + self.z * b.w,
            w: self.w * b.w - self.x * b.x - self.y * b.y - self.z * b.z,
        }
    }

    #[inline(always)]
    pub fn rotate(self, v: Vec3) -> Vec3 {
        let qv = Vec3::new(self.x, self.y, self.z);
        let t = qv.cross(v).scale(2.0);
        v.add(t.scale(self.w)).add(qv.cross(t))
    }

    #[inline(always)]
    pub fn inv_rotate(self, v: Vec3) -> Vec3 {
        self.conjugate().rotate(v)
    }

    /// Integrate orientation by angular velocity `w` over `dt`: q' = normalize(q + 0.5*dt * [w,0] * q).
    #[inline(always)]
    pub fn integrate(self, w: Vec3, dt: f32) -> Self {
        let h = 0.5 * dt;
        let dx = h * (w.x * self.w + w.y * self.z - w.z * self.y);
        let dy = h * (w.y * self.w + w.z * self.x - w.x * self.z);
        let dz = h * (w.z * self.w + w.x * self.y - w.y * self.x);
        let dw = h * (-w.x * self.x - w.y * self.y - w.z * self.z);
        Self { x: self.x + dx, y: self.y + dy, z: self.z + dz, w: self.w + dw }.normalize()
    }

    #[inline(always)]
    pub fn to_mat3(self) -> Mat3 {
        let x2 = self.x + self.x;
        let y2 = self.y + self.y;
        let z2 = self.z + self.z;
        let xx = self.x * x2;
        let xy = self.x * y2;
        let xz = self.x * z2;
        let yy = self.y * y2;
        let yz = self.y * z2;
        let zz = self.z * z2;
        let wx = self.w * x2;
        let wy = self.w * y2;
        let wz = self.w * z2;
        Mat3 {
            cx: Vec3::new(1.0 - (yy + zz), xy + wz, xz - wy),
            cy: Vec3::new(xy - wz, 1.0 - (xx + zz), yz + wx),
            cz: Vec3::new(xz + wy, yz - wx, 1.0 - (xx + yy)),
        }
    }

    #[inline(always)]
    pub fn yaw(self) -> f32 {
        let siny = 2.0 * (self.w * self.y + self.x * self.z);
        let cosy = 1.0 - 2.0 * (self.y * self.y + self.x * self.x);
        siny.atan2(cosy)
    }
}

/// 3x3 column-major rotation matrix (cx, cy, cz are the local X, Y, Z axes in world space).
#[derive(Clone, Copy, Debug)]
pub struct Mat3 {
    pub cx: Vec3,
    pub cy: Vec3,
    pub cz: Vec3,
}

impl Mat3 {
    pub const IDENTITY: Self = Self { cx: Vec3::X, cy: Vec3::Y, cz: Vec3::Z };

    #[inline(always)]
    pub fn col(&self, i: usize) -> Vec3 {
        match i {
            0 => self.cx,
            1 => self.cy,
            _ => self.cz,
        }
    }

    #[inline(always)]
    pub fn mul_vec(&self, v: Vec3) -> Vec3 {
        Vec3::new(
            self.cx.x * v.x + self.cy.x * v.y + self.cz.x * v.z,
            self.cx.y * v.x + self.cy.y * v.y + self.cz.y * v.z,
            self.cx.z * v.x + self.cy.z * v.y + self.cz.z * v.z,
        )
    }

    #[inline(always)]
    pub fn mul_transpose_vec(&self, v: Vec3) -> Vec3 {
        Vec3::new(self.cx.dot(v), self.cy.dot(v), self.cz.dot(v))
    }

    /// Compute symmetric world-space inverse inertia tensor `R * diag(inv_i) * R^T`.
    #[inline(always)]
    pub fn world_inv_inertia(&self, inv_i: Vec3) -> SymMat3 {
        let ax = self.cx.scale(inv_i.x);
        let ay = self.cy.scale(inv_i.y);
        let az = self.cz.scale(inv_i.z);
        SymMat3 {
            xx: ax.x * self.cx.x + ay.x * self.cy.x + az.x * self.cz.x,
            xy: ax.x * self.cx.y + ay.x * self.cy.y + az.x * self.cz.y,
            xz: ax.x * self.cx.z + ay.x * self.cy.z + az.x * self.cz.z,
            yy: ax.y * self.cx.y + ay.y * self.cy.y + az.y * self.cz.y,
            yz: ax.y * self.cx.z + ay.y * self.cy.z + az.y * self.cz.z,
            zz: ax.z * self.cx.z + ay.z * self.cy.z + az.z * self.cz.z,
        }
    }
}

/// Compact symmetric 3x3 matrix (only 6 f32s) for world-space inverse inertia tensor.
#[derive(Clone, Copy, Debug, Default)]
pub struct SymMat3 {
    pub xx: f32,
    pub xy: f32,
    pub xz: f32,
    pub yy: f32,
    pub yz: f32,
    pub zz: f32,
}

impl SymMat3 {
    pub const ZERO: Self = Self { xx: 0.0, xy: 0.0, xz: 0.0, yy: 0.0, yz: 0.0, zz: 0.0 };

    #[inline(always)]
    pub fn mul_vec(&self, v: Vec3) -> Vec3 {
        Vec3::new(
            self.xx * v.x + self.xy * v.y + self.xz * v.z,
            self.xy * v.x + self.yy * v.y + self.yz * v.z,
            self.xz * v.x + self.yz * v.y + self.zz * v.z,
        )
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct Aabb {
    pub min: Vec3,
    pub max: Vec3,
}

impl Aabb {
    #[inline(always)]
    pub const fn new(min: Vec3, max: Vec3) -> Self {
        Self { min, max }
    }

    #[inline(always)]
    pub fn overlaps(&self, o: &Self) -> bool {
        self.min.x <= o.max.x
            && self.max.x >= o.min.x
            && self.min.y <= o.max.y
            && self.max.y >= o.min.y
            && self.min.z <= o.max.z
            && self.max.z >= o.min.z
    }

    #[inline(always)]
    pub fn expand(&self, margin: f32) -> Self {
        let m = Vec3::splat(margin);
        Self { min: self.min.sub(m), max: self.max.add(m) }
    }

    #[inline(always)]
    pub fn union(&self, o: &Self) -> Self {
        Self { min: self.min.min(o.min), max: self.max.max(o.max) }
    }

    /// Slab ray-AABB intersection returning `Some(t_near)` if the ray hits in `[0, max_t]`.
    #[inline(always)]
    pub fn ray_hit(&self, origin: Vec3, inv_dir: Vec3, max_t: f32) -> Option<f32> {
        let tx1 = (self.min.x - origin.x) * inv_dir.x;
        let tx2 = (self.max.x - origin.x) * inv_dir.x;
        let mut tmin = tx1.min(tx2);
        let mut tmax = tx1.max(tx2);

        let ty1 = (self.min.y - origin.y) * inv_dir.y;
        let ty2 = (self.max.y - origin.y) * inv_dir.y;
        tmin = tmin.max(ty1.min(ty2));
        tmax = tmax.min(ty1.max(ty2));

        let tz1 = (self.min.z - origin.z) * inv_dir.z;
        let tz2 = (self.max.z - origin.z) * inv_dir.z;
        tmin = tmin.max(tz1.min(tz2));
        tmax = tmax.min(tz1.max(tz2));

        if tmax >= 0.0 && tmin <= tmax && tmin <= max_t {
            Some(tmin.max(0.0))
        } else {
            None
        }
    }
}
