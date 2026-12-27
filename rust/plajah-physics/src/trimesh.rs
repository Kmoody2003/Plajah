//! Flat BVH-accelerated static concave triangle mesh collider & raycaster.

use crate::math::{Aabb, Vec3};

#[derive(Clone, Copy, Debug)]
pub struct PrecompTri {
    pub v0: Vec3,
    pub v1: Vec3,
    pub v2: Vec3,
    pub e1: Vec3,
    pub e2: Vec3,
    pub normal: Vec3,
    pub aabb: Aabb,
    pub centroid: Vec3,
}

#[derive(Clone, Copy, Debug)]
pub struct BvhNode {
    pub min: [f32; 3],
    pub left_or_first: u32,
    pub max: [f32; 3],
    /// 0 => internal node with children (left_or_first, left_or_first + 1); >0 => leaf slice in `tri_order`.
    pub count: u32,
}

impl BvhNode {
    #[inline(always)]
    pub fn aabb(&self) -> Aabb {
        Aabb {
            min: Vec3::from_array(self.min),
            max: Vec3::from_array(self.max),
        }
    }
}

pub struct TriMesh {
    pub body_idx: u32,
    pub tris: Vec<PrecompTri>,
    pub tri_order: Vec<u32>,
    pub nodes: Vec<BvhNode>,
    pub bounds: Aabb,
}

impl TriMesh {
    pub fn build(body_idx: u32, positions: &[f32], indices: &[u32]) -> Self {
        let tri_count = indices.len() / 3;
        let mut tris = Vec::with_capacity(tri_count);
        let mut bounds = Aabb::new(Vec3::splat(f32::INFINITY), Vec3::splat(f32::NEG_INFINITY));

        for t in 0..tri_count {
            let i0 = indices[t * 3] as usize * 3;
            let i1 = indices[t * 3 + 1] as usize * 3;
            let i2 = indices[t * 3 + 2] as usize * 3;
            if i0 + 2 >= positions.len() || i1 + 2 >= positions.len() || i2 + 2 >= positions.len() {
                continue;
            }
            let v0 = Vec3::new(positions[i0], positions[i0 + 1], positions[i0 + 2]);
            let v1 = Vec3::new(positions[i1], positions[i1 + 1], positions[i1 + 2]);
            let v2 = Vec3::new(positions[i2], positions[i2 + 1], positions[i2 + 2]);
            let e1 = v1.sub(v0);
            let e2 = v2.sub(v0);
            let cr = e1.cross(e2);
            let clen_sq = cr.len_sq();
            if clen_sq < 1e-12 {
                continue;
            }
            let normal = cr.scale(1.0 / clen_sq.sqrt());
            let min = v0.min(v1).min(v2);
            let max = v0.max(v1).max(v2);
            let aabb = Aabb::new(min, max);
            bounds = bounds.union(&aabb);
            let centroid = Vec3::new(
                (v0.x + v1.x + v2.x) * (1.0 / 3.0),
                (v0.y + v1.y + v2.y) * (1.0 / 3.0),
                (v0.z + v1.z + v2.z) * (1.0 / 3.0),
            );
            tris.push(PrecompTri { v0, v1, v2, e1, e2, normal, aabb, centroid });
        }

        let n = tris.len();
        let mut tri_order: Vec<u32> = (0..n as u32).collect();
        let mut nodes = Vec::with_capacity(n.max(1) * 2);

        if n > 0 {
            nodes.push(BvhNode {
                min: bounds.min.to_array(),
                left_or_first: 0,
                max: bounds.max.to_array(),
                count: n as u32,
            });
            build_node(&tris, &mut tri_order, &mut nodes, 0);
        }

        Self { body_idx, tris, tri_order, nodes, bounds }
    }

    /// Append indices of triangles overlapping `query` into `out`.
    pub fn query_aabb(&self, query: &Aabb, out: &mut Vec<u32>) {
        if self.nodes.is_empty() || !self.bounds.overlaps(query) {
            return;
        }
        let mut stack = [0u32; 64];
        let mut sp = 1usize;
        stack[0] = 0;

        while sp > 0 {
            sp -= 1;
            let node = &self.nodes[stack[sp] as usize];
            if query.max.x < node.min[0]
                || query.min.x > node.max[0]
                || query.max.y < node.min[1]
                || query.min.y > node.max[1]
                || query.max.z < node.min[2]
                || query.min.z > node.max[2]
            {
                continue;
            }
            if node.count > 0 {
                let first = node.left_or_first as usize;
                let end = first + node.count as usize;
                for &ti in &self.tri_order[first..end] {
                    let ta = &self.tris[ti as usize].aabb;
                    if query.overlaps(ta) {
                        out.push(ti);
                    }
                }
            } else {
                let left = node.left_or_first;
                let right = left + 1;
                if sp + 2 <= stack.len() {
                    stack[sp] = right;
                    stack[sp + 1] = left;
                    sp += 2;
                }
            }
        }
    }

    /// Closest ray hit against the trimesh using ordered near-first BVH traversal + Möller–Trumbore.
    pub fn raycast(&self, origin: Vec3, dir: Vec3, inv_dir: Vec3, max_t: f32) -> Option<(f32, Vec3)> {
        if self.nodes.is_empty() {
            return None;
        }
        if self.bounds.ray_hit(origin, inv_dir, max_t).is_none() {
            return None;
        }

        let mut best_t = max_t;
        let mut best_n = Vec3::Y;
        let mut hit_any = false;

        let mut stack_node = [0u32; 64];
        let mut stack_t = [0.0f32; 64];
        let mut sp = 1usize;
        stack_node[0] = 0;
        stack_t[0] = 0.0;

        while sp > 0 {
            sp -= 1;
            if stack_t[sp] > best_t {
                continue;
            }
            let node = &self.nodes[stack_node[sp] as usize];
            if node.count > 0 {
                let first = node.left_or_first as usize;
                let end = first + node.count as usize;
                for &ti in &self.tri_order[first..end] {
                    let tri = &self.tris[ti as usize];
                    if let Some(t) = ray_triangle(origin, dir, tri, best_t) {
                        best_t = t;
                        best_n = if tri.normal.dot(dir) <= 0.0 { tri.normal } else { tri.normal.neg() };
                        hit_any = true;
                    }
                }
            } else {
                let l_idx = node.left_or_first;
                let r_idx = l_idx + 1;
                let tl = self.nodes[l_idx as usize].aabb().ray_hit(origin, inv_dir, best_t);
                let tr = self.nodes[r_idx as usize].aabb().ray_hit(origin, inv_dir, best_t);
                match (tl, tr) {
                    (Some(dl), Some(dr)) => {
                        if sp + 2 <= stack_node.len() {
                            if dl <= dr {
                                stack_node[sp] = r_idx;
                                stack_t[sp] = dr;
                                stack_node[sp + 1] = l_idx;
                                stack_t[sp + 1] = dl;
                            } else {
                                stack_node[sp] = l_idx;
                                stack_t[sp] = dl;
                                stack_node[sp + 1] = r_idx;
                                stack_t[sp + 1] = dr;
                            }
                            sp += 2;
                        }
                    }
                    (Some(dl), None) => {
                        if sp < stack_node.len() {
                            stack_node[sp] = l_idx;
                            stack_t[sp] = dl;
                            sp += 1;
                        }
                    }
                    (None, Some(dr)) => {
                        if sp < stack_node.len() {
                            stack_node[sp] = r_idx;
                            stack_t[sp] = dr;
                            sp += 1;
                        }
                    }
                    (None, None) => {}
                }
            }
        }

        if hit_any { Some((best_t, best_n)) } else { None }
    }
}

#[inline(always)]
fn ray_triangle(origin: Vec3, dir: Vec3, tri: &PrecompTri, max_t: f32) -> Option<f32> {
    let pvec = dir.cross(tri.e2);
    let det = tri.e1.dot(pvec);
    if det.abs() < 1e-8 {
        return None;
    }
    let inv_det = 1.0 / det;
    let tvec = origin.sub(tri.v0);
    let u = tvec.dot(pvec) * inv_det;
    if !(0.0..=1.0).contains(&u) {
        return None;
    }
    let qvec = tvec.cross(tri.e1);
    let v = dir.dot(qvec) * inv_det;
    if v < 0.0 || u + v > 1.0 {
        return None;
    }
    let t = tri.e2.dot(qvec) * inv_det;
    if t >= 0.0 && t <= max_t {
        Some(t)
    } else {
        None
    }
}

fn build_node(tris: &[PrecompTri], order: &mut [u32], nodes: &mut Vec<BvhNode>, node_idx: usize) {
    let (first, count) = {
        let n = &nodes[node_idx];
        (n.left_or_first as usize, n.count as usize)
    };
    if count <= 4 {
        return;
    }

    let mut cmin = Vec3::splat(f32::INFINITY);
    let mut cmax = Vec3::splat(f32::NEG_INFINITY);
    for &ti in &order[first..first + count] {
        let c = tris[ti as usize].centroid;
        cmin = cmin.min(c);
        cmax = cmax.max(c);
    }
    let ext = cmax.sub(cmin);
    let axis = if ext.x >= ext.y && ext.x >= ext.z {
        0
    } else if ext.y >= ext.z {
        1
    } else {
        2
    };
    if ext.axis(axis) < 1e-5 {
        return;
    }

    let mid_val = 0.5 * (cmin.axis(axis) + cmax.axis(axis));
    let mut i = first;
    let mut j = first + count;
    while i < j {
        let c = tris[order[i] as usize].centroid.axis(axis);
        if c < mid_val {
            i += 1;
        } else {
            j -= 1;
            order.swap(i, j);
        }
    }

    let left_count = i - first;
    if left_count == 0 || left_count == count {
        // Fallback median split
        let mid = first + count / 2;
        order[first..first + count].select_nth_unstable_by(count / 2, |&a, &b| {
            tris[a as usize]
                .centroid
                .axis(axis)
                .total_cmp(&tris[b as usize].centroid.axis(axis))
                .then_with(|| a.cmp(&b))
        });
        let lc = mid - first;
        let rc = count - lc;
        emit_children(tris, order, nodes, node_idx, first, lc, rc);
        return;
    }
    emit_children(tris, order, nodes, node_idx, first, left_count, count - left_count);
}

fn emit_children(
    tris: &[PrecompTri],
    order: &mut [u32],
    nodes: &mut Vec<BvhNode>,
    node_idx: usize,
    first: usize,
    left_count: usize,
    right_count: usize,
) {
    let mut lb = Aabb::new(Vec3::splat(f32::INFINITY), Vec3::splat(f32::NEG_INFINITY));
    for &ti in &order[first..first + left_count] {
        lb = lb.union(&tris[ti as usize].aabb);
    }
    let mut rb = Aabb::new(Vec3::splat(f32::INFINITY), Vec3::splat(f32::NEG_INFINITY));
    for &ti in &order[first + left_count..first + left_count + right_count] {
        rb = rb.union(&tris[ti as usize].aabb);
    }

    let left_idx = nodes.len() as u32;
    nodes.push(BvhNode {
        min: lb.min.to_array(),
        left_or_first: first as u32,
        max: lb.max.to_array(),
        count: left_count as u32,
    });
    nodes.push(BvhNode {
        min: rb.min.to_array(),
        left_or_first: (first + left_count) as u32,
        max: rb.max.to_array(),
        count: right_count as u32,
    });

    nodes[node_idx].left_or_first = left_idx;
    nodes[node_idx].count = 0;

    build_node(tris, order, nodes, left_idx as usize);
    build_node(tris, order, nodes, (left_idx + 1) as usize);
}

/// Lightweight flat BVH over dynamic/static primitive bodies for ultra-fast raycasting.
pub struct BodyBvh {
    pub order: Vec<u32>,
    pub nodes: Vec<BvhNode>,
    pub bounds: Aabb,
}

impl Default for BodyBvh {
    fn default() -> Self {
        Self { order: Vec::new(), nodes: Vec::new(), bounds: Aabb::default() }
    }
}

impl BodyBvh {
    pub fn rebuild(&mut self, aabbs: &[Aabb], alive: &[bool], skip_trimesh: &[bool]) {
        self.order.clear();
        self.nodes.clear();
        let mut bounds = Aabb::new(Vec3::splat(f32::INFINITY), Vec3::splat(f32::NEG_INFINITY));
        for i in 0..aabbs.len() {
            if alive[i] && !skip_trimesh[i] {
                self.order.push(i as u32);
                bounds = bounds.union(&aabbs[i]);
            }
        }
        self.bounds = bounds;
        let n = self.order.len();
        if n == 0 {
            return;
        }
        self.nodes.reserve(n * 2);
        self.nodes.push(BvhNode {
            min: bounds.min.to_array(),
            left_or_first: 0,
            max: bounds.max.to_array(),
            count: n as u32,
        });
        build_body_node(aabbs, &mut self.order, &mut self.nodes, 0);
    }

    pub fn query_ray_candidates<F>(&self, origin: Vec3, inv_dir: Vec3, max_t: f32, mut test_body: F)
    where
        F: FnMut(u32, f32) -> f32,
    {
        if self.nodes.is_empty() || self.bounds.ray_hit(origin, inv_dir, max_t).is_none() {
            return;
        }
        let mut best_t = max_t;
        let mut stack_node = [0u32; 64];
        let mut stack_t = [0.0f32; 64];
        let mut sp = 1usize;
        stack_node[0] = 0;
        stack_t[0] = 0.0;

        while sp > 0 {
            sp -= 1;
            if stack_t[sp] > best_t {
                continue;
            }
            let node = &self.nodes[stack_node[sp] as usize];
            if node.count > 0 {
                let first = node.left_or_first as usize;
                let end = first + node.count as usize;
                for &bi in &self.order[first..end] {
                    best_t = test_body(bi, best_t);
                }
            } else {
                let l_idx = node.left_or_first;
                let r_idx = l_idx + 1;
                let tl = self.nodes[l_idx as usize].aabb().ray_hit(origin, inv_dir, best_t);
                let tr = self.nodes[r_idx as usize].aabb().ray_hit(origin, inv_dir, best_t);
                match (tl, tr) {
                    (Some(dl), Some(dr)) => {
                        if sp + 2 <= stack_node.len() {
                            if dl <= dr {
                                stack_node[sp] = r_idx;
                                stack_t[sp] = dr;
                                stack_node[sp + 1] = l_idx;
                                stack_t[sp + 1] = dl;
                            } else {
                                stack_node[sp] = l_idx;
                                stack_t[sp] = dl;
                                stack_node[sp + 1] = r_idx;
                                stack_t[sp + 1] = dr;
                            }
                            sp += 2;
                        }
                    }
                    (Some(dl), None) => {
                        if sp < stack_node.len() {
                            stack_node[sp] = l_idx;
                            stack_t[sp] = dl;
                            sp += 1;
                        }
                    }
                    (None, Some(dr)) => {
                        if sp < stack_node.len() {
                            stack_node[sp] = r_idx;
                            stack_t[sp] = dr;
                            sp += 1;
                        }
                    }
                    (None, None) => {}
                }
            }
        }
    }
}

fn build_body_node(aabbs: &[Aabb], order: &mut [u32], nodes: &mut Vec<BvhNode>, node_idx: usize) {
    let (first, count) = {
        let n = &nodes[node_idx];
        (n.left_or_first as usize, n.count as usize)
    };
    if count <= 4 {
        return;
    }
    let mut cmin = Vec3::splat(f32::INFINITY);
    let mut cmax = Vec3::splat(f32::NEG_INFINITY);
    for &bi in &order[first..first + count] {
        let a = &aabbs[bi as usize];
        let c = a.min.add(a.max).scale(0.5);
        cmin = cmin.min(c);
        cmax = cmax.max(c);
    }
    let ext = cmax.sub(cmin);
    let axis = if ext.x >= ext.y && ext.x >= ext.z {
        0
    } else if ext.y >= ext.z {
        1
    } else {
        2
    };
    if ext.axis(axis) < 1e-5 {
        return;
    }
    let mid_val = 0.5 * (cmin.axis(axis) + cmax.axis(axis));
    let mut i = first;
    let mut j = first + count;
    while i < j {
        let a = &aabbs[order[i] as usize];
        let c = 0.5 * (a.min.axis(axis) + a.max.axis(axis));
        if c < mid_val {
            i += 1;
        } else {
            j -= 1;
            order.swap(i, j);
        }
    }
    let left_count = i - first;
    let (lc, rc) = if left_count == 0 || left_count == count {
        let half = count / 2;
        (half, count - half)
    } else {
        (left_count, count - left_count)
    };
    let mut lb = Aabb::new(Vec3::splat(f32::INFINITY), Vec3::splat(f32::NEG_INFINITY));
    for &bi in &order[first..first + lc] {
        lb = lb.union(&aabbs[bi as usize]);
    }
    let mut rb = Aabb::new(Vec3::splat(f32::INFINITY), Vec3::splat(f32::NEG_INFINITY));
    for &bi in &order[first + lc..first + lc + rc] {
        rb = rb.union(&aabbs[bi as usize]);
    }
    let left_idx = nodes.len() as u32;
    nodes.push(BvhNode {
        min: lb.min.to_array(),
        left_or_first: first as u32,
        max: lb.max.to_array(),
        count: lc as u32,
    });
    nodes.push(BvhNode {
        min: rb.min.to_array(),
        left_or_first: (first + lc) as u32,
        max: rb.max.to_array(),
        count: rc as u32,
    });
    nodes[node_idx].left_or_first = left_idx;
    nodes[node_idx].count = 0;
    build_body_node(aabbs, order, nodes, left_idx as usize);
    build_body_node(aabbs, order, nodes, (left_idx + 1) as usize);
}
