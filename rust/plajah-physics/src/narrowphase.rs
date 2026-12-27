//! Analytic zero-allocation 3D narrowphase collision detection:
//! Sphere-Sphere, Box-Sphere, Box-Box (15-axis SAT + Sutherland-Hodgman 4-point clipping),
//! Capsule variants, and Triangle vs Sphere / Box / Capsule with 4-point terrain manifold reduction.

use crate::math::{Mat3, Vec3};
use crate::trimesh::PrecompTri;

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ShapeKind {
    Box = 0,
    Sphere = 1,
    Capsule = 2,
    TriMesh = 3,
}

#[derive(Clone, Copy, Debug)]
pub struct ColliderShape {
    pub kind: ShapeKind,
    /// Box: [hx, hy, hz]; Sphere: [r, r, r]; Capsule: [r, half_height, r]
    pub extents: Vec3,
    /// Precomputed bounding sphere radius for fast early-reject.
    pub bound_radius: f32,
}

impl ColliderShape {
    pub fn cuboid(hx: f32, hy: f32, hz: f32) -> Self {
        let e = Vec3::new(hx.max(0.01), hy.max(0.01), hz.max(0.01));
        Self { kind: ShapeKind::Box, extents: e, bound_radius: e.len() }
    }

    pub fn sphere(r: f32) -> Self {
        let r = r.max(0.01);
        Self { kind: ShapeKind::Sphere, extents: Vec3::splat(r), bound_radius: r }
    }

    pub fn capsule(r: f32, half_h: f32) -> Self {
        let r = r.max(0.01);
        let hh = half_h.max(0.0);
        Self { kind: ShapeKind::Capsule, extents: Vec3::new(r, hh, r), bound_radius: r + hh }
    }

    pub fn trimesh() -> Self {
        Self { kind: ShapeKind::TriMesh, extents: Vec3::ZERO, bound_radius: 0.0 }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct ContactPoint {
    pub point: Vec3,
    pub penetration: f32,
    pub feature_id: u32,
}

#[derive(Clone, Copy, Debug)]
pub struct ContactManifold {
    pub body_a: u32,
    pub body_b: u32,
    /// Unit normal pointing from A toward B.
    pub normal: Vec3,
    pub count: u8,
    pub points: [ContactPoint; 4],
}

impl Default for ContactManifold {
    fn default() -> Self {
        Self {
            body_a: 0,
            body_b: 0,
            normal: Vec3::Y,
            count: 0,
            points: [ContactPoint::default(); 4],
        }
    }
}

/// Dispatch narrowphase between two primitive bodies A and B. Normal points A -> B.
pub fn collide_primitives(
    body_a: u32,
    pos_a: Vec3,
    rot_a: &Mat3,
    shape_a: &ColliderShape,
    body_b: u32,
    pos_b: Vec3,
    rot_b: &Mat3,
    shape_b: &ColliderShape,
) -> Option<ContactManifold> {
    // Fast bounding sphere reject before any rotation/SAT work.
    let d = pos_b.sub(pos_a);
    let r_sum = shape_a.bound_radius + shape_b.bound_radius;
    if d.len_sq() > r_sum * r_sum {
        return None;
    }

    match (shape_a.kind, shape_b.kind) {
        (ShapeKind::Sphere, ShapeKind::Sphere) => {
            collide_sphere_sphere(body_a, pos_a, shape_a.extents.x, body_b, pos_b, shape_b.extents.x)
        }
        (ShapeKind::Box, ShapeKind::Box) => {
            collide_box_box(body_a, pos_a, rot_a, shape_a.extents, body_b, pos_b, rot_b, shape_b.extents)
        }
        (ShapeKind::Box, ShapeKind::Sphere) => {
            collide_box_sphere(body_a, pos_a, rot_a, shape_a.extents, body_b, pos_b, shape_b.extents.x)
        }
        (ShapeKind::Sphere, ShapeKind::Box) => {
            let mut m = collide_box_sphere(body_b, pos_b, rot_b, shape_b.extents, body_a, pos_a, shape_a.extents.x)?;
            m.body_a = body_a;
            m.body_b = body_b;
            m.normal = m.normal.neg();
            Some(m)
        }
        (ShapeKind::Capsule, ShapeKind::Sphere) => {
            collide_capsule_sphere(body_a, pos_a, rot_a, shape_a.extents.x, shape_a.extents.y, body_b, pos_b, shape_b.extents.x)
        }
        (ShapeKind::Sphere, ShapeKind::Capsule) => {
            let mut m = collide_capsule_sphere(body_b, pos_b, rot_b, shape_b.extents.x, shape_b.extents.y, body_a, pos_a, shape_a.extents.x)?;
            m.body_a = body_a;
            m.body_b = body_b;
            m.normal = m.normal.neg();
            Some(m)
        }
        (ShapeKind::Capsule, ShapeKind::Box) => {
            collide_capsule_box(body_a, pos_a, rot_a, shape_a.extents.x, shape_a.extents.y, body_b, pos_b, rot_b, shape_b.extents)
        }
        (ShapeKind::Box, ShapeKind::Capsule) => {
            let mut m = collide_capsule_box(body_b, pos_b, rot_b, shape_b.extents.x, shape_b.extents.y, body_a, pos_a, rot_a, shape_a.extents)?;
            m.body_a = body_a;
            m.body_b = body_b;
            m.normal = m.normal.neg();
            Some(m)
        }
        (ShapeKind::Capsule, ShapeKind::Capsule) => {
            collide_capsule_capsule(
                body_a, pos_a, rot_a, shape_a.extents.x, shape_a.extents.y,
                body_b, pos_b, rot_b, shape_b.extents.x, shape_b.extents.y,
            )
        }
        _ => None,
    }
}

#[inline]
fn collide_sphere_sphere(
    body_a: u32,
    pos_a: Vec3,
    ra: f32,
    body_b: u32,
    pos_b: Vec3,
    rb: f32,
) -> Option<ContactManifold> {
    let d = pos_b.sub(pos_a);
    let dist_sq = d.len_sq();
    let r_sum = ra + rb;
    if dist_sq >= r_sum * r_sum {
        return None;
    }
    let (normal, dist) = if dist_sq > 1e-10 {
        let dist = dist_sq.sqrt();
        (d.scale(1.0 / dist), dist)
    } else {
        (Vec3::Y, 0.0)
    };
    let pen = r_sum - dist;
    let point = pos_a.add(normal.scale(ra - 0.5 * pen));
    let mut m = ContactManifold { body_a, body_b, normal, count: 1, points: [ContactPoint::default(); 4] };
    m.points[0] = ContactPoint { point, penetration: pen, feature_id: 1 };
    Some(m)
}

#[inline]
fn collide_box_sphere(
    body_a: u32,
    pos_a: Vec3,
    rot_a: &Mat3,
    ext_a: Vec3,
    body_b: u32,
    pos_b: Vec3,
    rb: f32,
) -> Option<ContactManifold> {
    let local_c = rot_a.mul_transpose_vec(pos_b.sub(pos_a));
    let clamped = local_c.clamp(ext_a.neg(), ext_a);
    let diff = local_c.sub(clamped);
    let dist_sq = diff.len_sq();
    if dist_sq >= rb * rb {
        return None;
    }

    let (local_n, pen, local_pt) = if dist_sq > 1e-10 {
        let dist = dist_sq.sqrt();
        let n = diff.scale(1.0 / dist);
        (n, rb - dist, clamped)
    } else {
        // Sphere center inside box: push out along nearest face
        let dx = ext_a.x - local_c.x.abs();
        let dy = ext_a.y - local_c.y.abs();
        let dz = ext_a.z - local_c.z.abs();
        if dx <= dy && dx <= dz {
            let s = if local_c.x >= 0.0 { 1.0 } else { -1.0 };
            (Vec3::new(s, 0.0, 0.0), dx + rb, Vec3::new(s * ext_a.x, local_c.y, local_c.z))
        } else if dy <= dz {
            let s = if local_c.y >= 0.0 { 1.0 } else { -1.0 };
            (Vec3::new(0.0, s, 0.0), dy + rb, Vec3::new(local_c.x, s * ext_a.y, local_c.z))
        } else {
            let s = if local_c.z >= 0.0 { 1.0 } else { -1.0 };
            (Vec3::new(0.0, 0.0, s), dz + rb, Vec3::new(local_c.x, local_c.y, s * ext_a.z))
        }
    };

    let normal = rot_a.mul_vec(local_n);
    let point = pos_a.add(rot_a.mul_vec(local_pt));
    let mut m = ContactManifold { body_a, body_b, normal, count: 1, points: [ContactPoint::default(); 4] };
    m.points[0] = ContactPoint { point, penetration: pen, feature_id: 2 };
    Some(m)
}

#[inline]
fn closest_pt_segment_point(a: Vec3, b: Vec3, p: Vec3) -> Vec3 {
    let ab = b.sub(a);
    let denom = ab.len_sq();
    if denom < 1e-10 {
        return a;
    }
    let t = (p.sub(a).dot(ab) / denom).clamp(0.0, 1.0);
    a.add(ab.scale(t))
}

#[inline]
fn closest_pts_segments(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3) -> (Vec3, Vec3) {
    let d1 = q1.sub(p1);
    let d2 = q2.sub(p2);
    let r = p1.sub(p2);
    let a = d1.dot(d1);
    let e = d2.dot(d2);
    let f = d2.dot(r);

    let (s, t) = if a <= 1e-10 && e <= 1e-10 {
        (0.0, 0.0)
    } else if a <= 1e-10 {
        (0.0, (f / e).clamp(0.0, 1.0))
    } else {
        let c = d1.dot(r);
        if e <= 1e-10 {
            ((-c / a).clamp(0.0, 1.0), 0.0)
        } else {
            let b = d1.dot(d2);
            let denom = a * e - b * b;
            let mut s = if denom != 0.0 { ((b * f - c * e) / denom).clamp(0.0, 1.0) } else { 0.0 };
            let mut t = (b * s + f) / e;
            if t < 0.0 {
                t = 0.0;
                s = (-c / a).clamp(0.0, 1.0);
            } else if t > 1.0 {
                t = 1.0;
                s = ((b - c) / a).clamp(0.0, 1.0);
            }
            (s, t)
        }
    };
    (p1.add(d1.scale(s)), p2.add(d2.scale(t)))
}

fn collide_capsule_sphere(
    body_a: u32, pos_a: Vec3, rot_a: &Mat3, ra: f32, hha: f32,
    body_b: u32, pos_b: Vec3, rb: f32,
) -> Option<ContactManifold> {
    let up = rot_a.cy.scale(hha);
    let ca = closest_pt_segment_point(pos_a.sub(up), pos_a.add(up), pos_b);
    collide_sphere_sphere(body_a, ca, ra, body_b, pos_b, rb)
}

fn collide_capsule_capsule(
    body_a: u32, pos_a: Vec3, rot_a: &Mat3, ra: f32, hha: f32,
    body_b: u32, pos_b: Vec3, rot_b: &Mat3, rb: f32, hhb: f32,
) -> Option<ContactManifold> {
    let up_a = rot_a.cy.scale(hha);
    let up_b = rot_b.cy.scale(hhb);
    let (ca, cb) = closest_pts_segments(pos_a.sub(up_a), pos_a.add(up_a), pos_b.sub(up_b), pos_b.add(up_b));
    collide_sphere_sphere(body_a, ca, ra, body_b, cb, rb)
}

fn collide_capsule_box(
    body_a: u32, pos_a: Vec3, rot_a: &Mat3, ra: f32, hha: f32,
    body_b: u32, pos_b: Vec3, rot_b: &Mat3, ext_b: Vec3,
) -> Option<ContactManifold> {
    // Sample 3 key points along capsule segment (ends + closest point to box center)
    let up = rot_a.cy.scale(hha);
    let p0 = pos_a.sub(up);
    let p1 = pos_a.add(up);
    let p_mid = closest_pt_segment_point(p0, p1, pos_b);
    let samples = [p0, p1, p_mid];
    let mut best: Option<ContactManifold> = None;
    for &sp in &samples {
        if let Some(mut m) = collide_box_sphere(body_b, pos_b, rot_b, ext_b, body_a, sp, ra) {
            m.body_a = body_a;
            m.body_b = body_b;
            m.normal = m.normal.neg();
            if best.is_none() || m.points[0].penetration > best.unwrap().points[0].penetration {
                best = Some(m);
            }
        }
    }
    best
}

/// Full 15-axis Box-Box SAT + Sutherland-Hodgman clipped 4-point manifold.
fn collide_box_box(
    body_a: u32,
    pos_a: Vec3,
    rot_a: &Mat3,
    ea: Vec3,
    body_b: u32,
    pos_b: Vec3,
    rot_b: &Mat3,
    eb: Vec3,
) -> Option<ContactManifold> {
    let d_world = pos_b.sub(pos_a);
    let t = [rot_a.cx.dot(d_world), rot_a.cy.dot(d_world), rot_a.cz.dot(d_world)];
    let a_ext = [ea.x, ea.y, ea.z];
    let b_ext = [eb.x, eb.y, eb.z];

    // Compute R row-by-row and test A's 3 face axes immediately for fast early exit!
    let mut r = [[0.0f32; 3]; 3];
    let mut abs_r = [[0.0f32; 3]; 3];
    const EPS: f32 = 1e-6;
    let mut min_pen = f32::INFINITY;
    let mut best_axis: i32 = -1; // 0..2: A face, 3..5: B face, 6..14: edge-edge

    for i in 0..3 {
        let ai = rot_a.col(i);
        let r0 = ai.dot(rot_b.cx);
        let r1 = ai.dot(rot_b.cy);
        let r2 = ai.dot(rot_b.cz);
        let ar0 = r0.abs() + EPS;
        let ar1 = r1.abs() + EPS;
        let ar2 = r2.abs() + EPS;
        r[i] = [r0, r1, r2];
        abs_r[i] = [ar0, ar1, ar2];

        let pen = a_ext[i] + (b_ext[0] * ar0 + b_ext[1] * ar1 + b_ext[2] * ar2) - t[i].abs();
        if pen <= 0.0 {
            return None;
        }
        if pen < min_pen {
            min_pen = pen;
            best_axis = i as i32;
        }
    }

    // 2. Face axes of B
    let tb = [
        t[0] * r[0][0] + t[1] * r[1][0] + t[2] * r[2][0],
        t[0] * r[0][1] + t[1] * r[1][1] + t[2] * r[2][1],
        t[0] * r[0][2] + t[1] * r[1][2] + t[2] * r[2][2],
    ];
    for j in 0..3 {
        let ra = a_ext[0] * abs_r[0][j] + a_ext[1] * abs_r[1][j] + a_ext[2] * abs_r[2][j];
        let rb = b_ext[j];
        let pen = ra + rb - tb[j].abs();
        if pen <= 0.0 {
            return None;
        }
        // Small bias towards face A to prevent tie-flipping
        if pen < min_pen * 0.999 {
            min_pen = pen;
            best_axis = (3 + j) as i32;
        }
    }

    // 3. Edge-edge axes A_i x B_j (with slight bias favouring face contacts for stacking stability)
    let face_pen_bias = min_pen * 0.95 - 0.005;
    let mut best_edge_pen = face_pen_bias;
    for i in 0..3 {
        let i1 = (i + 1) % 3;
        let i2 = (i + 2) % 3;
        for j in 0..3 {
            let j1 = (j + 1) % 3;
            let j2 = (j + 2) % 3;
            let len_sq = 1.0 - r[i][j] * r[i][j];
            if len_sq < 1e-4 {
                continue;
            }
            let ra = a_ext[i1] * abs_r[i2][j] + a_ext[i2] * abs_r[i1][j];
            let rb = b_ext[j1] * abs_r[i][j2] + b_ext[j2] * abs_r[i][j1];
            let dist = (t[i2] * r[i1][j] - t[i1] * r[i2][j]).abs();
            let raw_pen = ra + rb - dist;
            if raw_pen <= 0.0 {
                return None;
            }
            // Since 0 < sqrt(len_sq) <= 1, raw_pen / sqrt(len_sq) >= raw_pen; skip sqrt+div unless it can win!
            if raw_pen < best_edge_pen {
                let pen = raw_pen / len_sq.sqrt();
                if pen < best_edge_pen {
                    best_edge_pen = pen;
                    min_pen = pen;
                    best_axis = (6 + i * 3 + j) as i32;
                }
            }
        }
    }

    if best_axis < 0 {
        return None;
    }

    if best_axis >= 6 {
        // Edge-edge contact
        let idx = (best_axis - 6) as usize;
        let ai = idx / 3;
        let bj = idx % 3;
        let axis_a = rot_a.col(ai);
        let axis_b = rot_b.col(bj);
        let mut n = axis_a.cross(axis_b).normalize_or(Vec3::Y);
        if n.dot(d_world) < 0.0 {
            n = n.neg();
        }
        // Support edge on A (+n) and B (-n)
        let mut pa = pos_a;
        for k in 0..3 {
            if k != ai {
                let s = if rot_a.col(k).dot(n) >= 0.0 { a_ext[k] } else { -a_ext[k] };
                pa = pa.add(rot_a.col(k).scale(s));
            }
        }
        let mut pb = pos_b;
        for k in 0..3 {
            if k != bj {
                let s = if rot_b.col(k).dot(n) <= 0.0 { b_ext[k] } else { -b_ext[k] };
                pb = pb.add(rot_b.col(k).scale(s));
            }
        }
        let half_a = axis_a.scale(a_ext[ai]);
        let half_b = axis_b.scale(b_ext[bj]);
        let (ca, cb) = closest_pts_segments(pa.sub(half_a), pa.add(half_a), pb.sub(half_b), pb.add(half_b));
        let mut m = ContactManifold {
            body_a,
            body_b,
            normal: n,
            count: 1,
            points: [ContactPoint::default(); 4],
        };
        m.points[0] = ContactPoint {
            point: ca.add(cb).scale(0.5),
            penetration: min_pen,
            feature_id: (best_axis as u32) << 16,
        };
        return Some(m);
    }

    // Face contact: build reference face & clip incident face via Sutherland-Hodgman.
    let a_is_ref = best_axis < 3;
    let ref_axis_idx = if a_is_ref { best_axis as usize } else { (best_axis - 3) as usize };
    let (ref_pos, ref_rot, ref_ext, inc_pos, inc_rot, inc_ext) = if a_is_ref {
        (pos_a, rot_a, a_ext, pos_b, rot_b, b_ext)
    } else {
        (pos_b, rot_b, b_ext, pos_a, rot_a, a_ext)
    };

    let mut ref_n = ref_rot.col(ref_axis_idx);
    let to_inc = inc_pos.sub(ref_pos);
    let ref_sign = if ref_n.dot(to_inc) < 0.0 {
        ref_n = ref_n.neg();
        0u32
    } else {
        1u32
    };

    // Normal always points A -> B.
    let manifold_normal = if a_is_ref { ref_n } else { ref_n.neg() };

    // Reference face tangent axes (u, v)
    let u_idx = (ref_axis_idx + 1) % 3;
    let v_idx = (ref_axis_idx + 2) % 3;
    let ref_u = ref_rot.col(u_idx);
    let ref_v = ref_rot.col(v_idx);
    let ref_eu = ref_ext[u_idx];
    let ref_ev = ref_ext[v_idx];
    let ref_center = ref_pos.add(ref_n.scale(ref_ext[ref_axis_idx]));

    // Find incident face on `inc` most anti-parallel to `ref_n`
    let mut inc_axis = 0usize;
    let mut min_dot = f32::INFINITY;
    let mut inc_neg = false;
    for k in 0..3 {
        let dk = inc_rot.col(k).dot(ref_n);
        if dk < min_dot {
            min_dot = dk;
            inc_axis = k;
            inc_neg = false;
        }
        if -dk < min_dot {
            min_dot = -dk;
            inc_axis = k;
            inc_neg = true;
        }
    }
    let inc_n = if inc_neg { inc_rot.col(inc_axis).neg() } else { inc_rot.col(inc_axis) };
    let iu_idx = (inc_axis + 1) % 3;
    let iv_idx = (inc_axis + 2) % 3;
    let inc_u = inc_rot.col(iu_idx).scale(inc_ext[iu_idx]);
    let inc_v = inc_rot.col(iv_idx).scale(inc_ext[iv_idx]);
    let inc_center = inc_pos.add(inc_n.scale(inc_ext[inc_axis]));

    #[derive(Clone, Copy)]
    struct ClipVert {
        p: Vec3,
        id: u32,
    }

    let base_fid = ((best_axis as u32) << 12) | (ref_sign << 10) | ((inc_axis as u32) << 6) | ((inc_neg as u32) << 5);
    let mut poly = [
        ClipVert { p: inc_center.add(inc_u).add(inc_v), id: base_fid | 0 },
        ClipVert { p: inc_center.sub(inc_u).add(inc_v), id: base_fid | 1 },
        ClipVert { p: inc_center.sub(inc_u).sub(inc_v), id: base_fid | 2 },
        ClipVert { p: inc_center.add(inc_u).sub(inc_v), id: base_fid | 3 },
        ClipVert { p: Vec3::ZERO, id: 0 },
        ClipVert { p: Vec3::ZERO, id: 0 },
        ClipVert { p: Vec3::ZERO, id: 0 },
        ClipVert { p: Vec3::ZERO, id: 0 },
    ];
    let mut poly_len = 4usize;
    let mut tmp = [ClipVert { p: Vec3::ZERO, id: 0 }; 8];

    // Clip against the 4 side planes of the reference face
    let side_planes = [
        (ref_u, ref_center.dot(ref_u) + ref_eu, 1u32),
        (ref_u.neg(), -(ref_center.dot(ref_u) - ref_eu), 2u32),
        (ref_v, ref_center.dot(ref_v) + ref_ev, 3u32),
        (ref_v.neg(), -(ref_center.dot(ref_v) - ref_ev), 4u32),
    ];

    for &(pn, pd, edge_tag) in &side_planes {
        if poly_len == 0 {
            return None;
        }
        let mut out_len = 0usize;
        let mut prev = poly[poly_len - 1];
        let mut prev_d = prev.p.dot(pn) - pd;
        for k in 0..poly_len {
            let cur = poly[k];
            let cur_d = cur.p.dot(pn) - pd;
            if cur_d <= 0.0 {
                if prev_d > 0.0 && out_len < 8 {
                    let alpha = prev_d / (prev_d - cur_d);
                    tmp[out_len] = ClipVert {
                        p: prev.p.add(cur.p.sub(prev.p).scale(alpha)),
                        id: base_fid | (edge_tag << 2) | (k as u32 & 3),
                    };
                    out_len += 1;
                }
                if out_len < 8 {
                    tmp[out_len] = cur;
                    out_len += 1;
                }
            } else if prev_d <= 0.0 && out_len < 8 {
                let alpha = prev_d / (prev_d - cur_d);
                tmp[out_len] = ClipVert {
                    p: prev.p.add(cur.p.sub(prev.p).scale(alpha)),
                    id: base_fid | (edge_tag << 2) | (k as u32 & 3),
                };
                out_len += 1;
            }
            prev = cur;
            prev_d = cur_d;
        }
        poly_len = out_len;
        poly[..poly_len].copy_from_slice(&tmp[..poly_len]);
    }

    // Keep points behind the reference face plane
    let ref_plane_d = ref_center.dot(ref_n);
    let mut raw_pts = [ContactPoint::default(); 8];
    let mut raw_len = 0usize;
    for k in 0..poly_len {
        let sep = poly[k].p.dot(ref_n) - ref_plane_d;
        if sep <= 0.002 {
            let pen = (-sep).max(0.0);
            // Project contact point halfway between incident point and reference face
            let pt = poly[k].p.add(ref_n.scale(0.5 * pen));
            raw_pts[raw_len] = ContactPoint { point: pt, penetration: pen, feature_id: poly[k].id };
            raw_len += 1;
        }
    }
    if raw_len == 0 {
        return None;
    }

    let mut m = ContactManifold {
        body_a,
        body_b,
        normal: manifold_normal,
        count: 0,
        points: [ContactPoint::default(); 4],
    };
    reduce_manifold_points(&raw_pts[..raw_len], manifold_normal, &mut m.points, &mut m.count);
    if m.count == 0 { None } else { Some(m) }
}

/// Reduce up to N candidate contact points to at most 4 well-spread points (deepest + max area).
pub fn reduce_manifold_points(
    raw: &[ContactPoint],
    normal: Vec3,
    out: &mut [ContactPoint; 4],
    out_count: &mut u8,
) {
    let n = raw.len();
    if n == 0 {
        *out_count = 0;
        return;
    }
    if n <= 4 {
        out[..n].copy_from_slice(raw);
        *out_count = n as u8;
        return;
    }

    // 1. Deepest point
    let mut i0 = 0usize;
    for i in 1..n {
        if raw[i].penetration > raw[i0].penetration {
            i0 = i;
        }
    }

    // 2. Farthest point from i0
    let mut i1 = i0;
    let mut max_d = -1.0f32;
    for i in 0..n {
        let d = raw[i].point.sub(raw[i0].point).len_sq();
        if d > max_d {
            max_d = d;
            i1 = i;
        }
    }

    // 3. Point maximizing triangle area with (i0, i1)
    let mut i2 = i0;
    let mut max_area = -1.0f32;
    let e01 = raw[i1].point.sub(raw[i0].point);
    for i in 0..n {
        let area = e01.cross(raw[i].point.sub(raw[i0].point)).dot(normal).abs();
        if area > max_area {
            max_area = area;
            i2 = i;
        }
    }

    // 4. Point maximizing quad area on the opposite side of (i0, i1, i2)
    let mut i3 = i0;
    let mut max_quad = -1.0f32;
    let p0 = raw[i0].point;
    let p1 = raw[i1].point;
    let p2 = raw[i2].point;
    for i in 0..n {
        if i == i0 || i == i1 || i == i2 {
            continue;
        }
        let p = raw[i].point;
        let a1 = p1.sub(p0).cross(p.sub(p0)).dot(normal).abs();
        let a2 = p2.sub(p1).cross(p.sub(p1)).dot(normal).abs();
        let a3 = p0.sub(p2).cross(p.sub(p2)).dot(normal).abs();
        let score = a1.max(a2).max(a3);
        if score > max_quad {
            max_quad = score;
            i3 = i;
        }
    }

    let idxs = [i0, i1, i2, i3];
    let mut cnt = 0usize;
    for &idx in &idxs {
        let mut dup = false;
        for prev in 0..cnt {
            if out[prev].point.sub(raw[idx].point).len_sq() < 1e-6 {
                dup = true;
                break;
            }
        }
        if !dup {
            out[cnt] = raw[idx];
            cnt += 1;
        }
    }
    *out_count = cnt as u8;
}

/// Exact closest point on triangle (v0, v1, v2) to point `p` (Ericson RTCD §5.1.5).
#[inline]
pub fn closest_point_on_triangle(p: Vec3, a: Vec3, b: Vec3, c: Vec3) -> Vec3 {
    let ab = b.sub(a);
    let ac = c.sub(a);
    let ap = p.sub(a);
    let d1 = ab.dot(ap);
    let d2 = ac.dot(ap);
    if d1 <= 0.0 && d2 <= 0.0 {
        return a;
    }

    let bp = p.sub(b);
    let d3 = ab.dot(bp);
    let d4 = ac.dot(bp);
    if d3 >= 0.0 && d4 <= d3 {
        return b;
    }

    let vc = d1 * d4 - d3 * d2;
    if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
        let v = d1 / (d1 - d3);
        return a.add(ab.scale(v));
    }

    let cp = p.sub(c);
    let d5 = ab.dot(cp);
    let d6 = ac.dot(cp);
    if d6 >= 0.0 && d5 <= d6 {
        return c;
    }

    let vb = d5 * d2 - d1 * d6;
    if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
        let w = d2 / (d2 - d6);
        return a.add(ac.scale(w));
    }

    let va = d3 * d6 - d5 * d4;
    if va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0 {
        let w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
        return b.add(c.sub(b).scale(w));
    }

    let denom = 1.0 / (va + vb + vc);
    let v = vb * denom;
    let w = vc * denom;
    a.add(ab.scale(v)).add(ac.scale(w))
}

/// Triangle vs Sphere narrowphase. Returns `(normal_from_tri_to_sphere, contact_point, penetration)`.
#[inline]
pub fn collide_tri_sphere(tri: &PrecompTri, center: Vec3, radius: f32) -> Option<(Vec3, Vec3, f32)> {
    let signed_d = center.sub(tri.v0).dot(tri.normal);
    if signed_d > radius || signed_d < -(radius + 0.35) {
        return None;
    }
    let closest = closest_point_on_triangle(center, tri.v0, tri.v1, tri.v2);
    let diff = center.sub(closest);
    let dist_sq = diff.len_sq();
    if signed_d >= 0.0 {
        if dist_sq >= radius * radius {
            return None;
        }
        let dist = dist_sq.sqrt();
        // Smooth internal-edge protection: if close to triangle plane on front side, bias normal toward tri.normal
        let n = if dist > 1e-6 {
            let raw_n = diff.scale(1.0 / dist);
            if raw_n.dot(tri.normal) > 0.7 { tri.normal } else { raw_n }
        } else {
            tri.normal
        };
        let pen = (radius - dist).max(0.0);
        Some((n, closest, pen))
    } else {
        // Sphere center slightly behind thin front-facing terrain triangle: push back out along +tri.normal!
        if dist_sq > (radius + 0.35) * (radius + 0.35) {
            return None;
        }
        // Check horizontal projection is within triangle radius
        let proj = center.sub(tri.normal.scale(signed_d));
        let cp = closest_point_on_triangle(proj, tri.v0, tri.v1, tri.v2);
        if proj.sub(cp).len_sq() > radius * radius {
            return None;
        }
        let pen = radius - signed_d;
        Some((tri.normal, cp, pen))
    }
}

/// Triangle vs Oriented Box narrowphase (single-sided thick shell for terrain + accurate box-corner clipping).
/// Appends up to 4 contact points `(normal_from_tri_to_box, point, penetration)` into `out`.
pub fn collide_tri_box(
    tri: &PrecompTri,
    pos: Vec3,
    rot: &Mat3,
    ext: Vec3,
    out: &mut Vec<(Vec3, Vec3, f32)>,
) {
    // 1. Test box against triangle plane first (instant reject for 70%+ of candidates)
    let n = tri.normal;
    let r_box = rot.cx.dot(n).abs() * ext.x + rot.cy.dot(n).abs() * ext.y + rot.cz.dot(n).abs() * ext.z;
    let dist = pos.sub(tri.v0).dot(n);
    if dist > r_box || dist < -(r_box + 0.35) {
        return;
    }

    // 2. Transform triangle vertices into box local frame and test against box AABB (3 box face axes)
    let lv0 = rot.mul_transpose_vec(tri.v0.sub(pos));
    let lv1 = rot.mul_transpose_vec(tri.v1.sub(pos));
    let lv2 = rot.mul_transpose_vec(tri.v2.sub(pos));

    let tmin = lv0.min(lv1).min(lv2);
    let tmax = lv0.max(lv1).max(lv2);
    if tmin.x > ext.x || tmax.x < -ext.x || tmin.y > ext.y || tmax.y < -ext.y || tmin.z > ext.z || tmax.z < -ext.z {
        return;
    }

    // 3. Test the 9 cross-product axes (local box axes X, Y, Z x local triangle edges f0, f1, f2)
    let f0 = lv1.sub(lv0);
    let f1 = lv2.sub(lv1);
    let f2 = lv0.sub(lv2);
    let edges = [f0, f1, f2];
    for e in &edges {
        // Axis X x e = (0, -e.z, e.y)
        {
            let p0 = -lv0.y * e.z + lv0.z * e.y;
            let p1 = -lv1.y * e.z + lv1.z * e.y;
            let p2 = -lv2.y * e.z + lv2.z * e.y;
            let r = ext.y * e.z.abs() + ext.z * e.y.abs();
            if p0.min(p1).min(p2) > r || p0.max(p1).max(p2) < -r {
                return;
            }
        }
        // Axis Y x e = (e.z, 0, -e.x)
        {
            let p0 = lv0.x * e.z - lv0.z * e.x;
            let p1 = lv1.x * e.z - lv1.z * e.x;
            let p2 = lv2.x * e.z - lv2.z * e.x;
            let r = ext.x * e.z.abs() + ext.z * e.x.abs();
            if p0.min(p1).min(p2) > r || p0.max(p1).max(p2) < -r {
                return;
            }
        }
        // Axis Z x e = (-e.y, e.x, 0)
        {
            let p0 = -lv0.x * e.y + lv0.y * e.x;
            let p1 = -lv1.x * e.y + lv1.y * e.x;
            let p2 = -lv2.x * e.y + lv2.y * e.x;
            let r = ext.x * e.y.abs() + ext.y * e.x.abs();
            if p0.min(p1).min(p2) > r || p0.max(p1).max(p2) < -r {
                return;
            }
        }
    }

    // Colliding! Generate contact points on the box's face most opposing `tri.normal`
    // clipped against the triangle's 3 edge planes, PLUS any triangle vertex inside the box.
    let mut added = 0usize;

    // Pick box face whose outward normal is most opposite to `tri.normal`
    let ln = rot.mul_transpose_vec(n);
    let ax = ln.x.abs();
    let ay = ln.y.abs();
    let az = ln.z.abs();
    let face_axis = if ax >= ay && ax >= az {
        0
    } else if ay >= az {
        1
    } else {
        2
    };
    let face_sign = if ln.axis(face_axis) >= 0.0 { -1.0f32 } else { 1.0f32 };
    let u_idx = (face_axis + 1) % 3;
    let v_idx = (face_axis + 2) % 3;
    let ex = [ext.x, ext.y, ext.z];
    let fc = pos.add(rot.col(face_axis).scale(face_sign * ex[face_axis]));
    let fu = rot.col(u_idx).scale(ex[u_idx]);
    let fv = rot.col(v_idx).scale(ex[v_idx]);

    let mut poly = [
        fc.add(fu).add(fv),
        fc.sub(fu).add(fv),
        fc.sub(fu).sub(fv),
        fc.add(fu).sub(fv),
        Vec3::ZERO,
        Vec3::ZERO,
        Vec3::ZERO,
        Vec3::ZERO,
    ];
    let mut poly_len = 4usize;
    let mut tmp = [Vec3::ZERO; 8];

    // Clip box face quad against the 3 outward edge planes of the triangle
    let tri_verts = [tri.v0, tri.v1, tri.v2];
    for e_idx in 0..3 {
        if poly_len == 0 {
            break;
        }
        let a = tri_verts[e_idx];
        let b = tri_verts[(e_idx + 1) % 3];
        let edge_n = b.sub(a).cross(n); // points outward from CCW triangle
        let pd = a.dot(edge_n);
        let mut out_len = 0usize;
        let mut prev = poly[poly_len - 1];
        let mut prev_d = prev.dot(edge_n) - pd;
        for k in 0..poly_len {
            let cur = poly[k];
            let cur_d = cur.dot(edge_n) - pd;
            if cur_d <= 0.0 {
                if prev_d > 0.0 && out_len < 8 {
                    let alpha = prev_d / (prev_d - cur_d);
                    tmp[out_len] = prev.add(cur.sub(prev).scale(alpha));
                    out_len += 1;
                }
                if out_len < 8 {
                    tmp[out_len] = cur;
                    out_len += 1;
                }
            } else if prev_d <= 0.0 && out_len < 8 {
                let alpha = prev_d / (prev_d - cur_d);
                tmp[out_len] = prev.add(cur.sub(prev).scale(alpha));
                out_len += 1;
            }
            prev = cur;
            prev_d = cur_d;
        }
        poly_len = out_len;
        poly[..poly_len].copy_from_slice(&tmp[..poly_len]);
    }

    let plane_d = tri.v0.dot(n);
    for k in 0..poly_len {
        let sep = poly[k].dot(n) - plane_d;
        if sep <= 0.002 {
            let pen = (-sep).max(0.0);
            out.push((n, poly[k].add(n.scale(0.5 * pen)), pen));
            added += 1;
        }
    }

    // Also include any triangle vertex penetrating inside the box (captures ridges/peaks on wavy terrain!)
    let local_verts = [(lv0, tri.v0), (lv1, tri.v1), (lv2, tri.v2)];
    for &(lv, wv) in &local_verts {
        if lv.x.abs() <= ext.x && lv.y.abs() <= ext.y && lv.z.abs() <= ext.z {
            let pen = (r_box - dist).max(0.0).min(0.5);
            out.push((n, wv, pen));
            added += 1;
        }
    }

    if added == 0 {
        let pen = (r_box - dist).max(0.0);
        if pen > 0.0 {
            let pt = pos.sub(n.scale(r_box - 0.5 * pen));
            out.push((n, pt, pen));
        }
    }
}

/// Triangle vs Capsule narrowphase.
pub fn collide_tri_capsule(
    tri: &PrecompTri,
    pos: Vec3,
    rot: &Mat3,
    radius: f32,
    half_h: f32,
    out: &mut Vec<(Vec3, Vec3, f32)>,
) {
    let up = rot.cy.scale(half_h);
    let p0 = pos.sub(up);
    let p1 = pos.add(up);
    for &p in &[p0, p1] {
        if let Some(hit) = collide_tri_sphere(tri, p, radius) {
            out.push(hit);
        }
    }
}
