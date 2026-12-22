//! Laplacian (Taubin) smoothing of many vec3 fields at once over a packed neighbour graph.

/// Same arithmetic as the TypeScript: sums in f64 in neighbour order, `cur + (mean - cur) * lam` in f64, stored as f32.
pub fn smooth_fields(cur: &mut [f32], start: &[i32], nbs: &[i32], w: usize, iters: u32) -> Result<(), ()> {
    let m = start.len().checked_sub(1).ok_or(())?;
    if cur.len() != m * w {
        return Err(());
    }
    // validate once so the loop can index without surprises
    for a in 0..m {
        let (s0, s1) = (start[a], start[a + 1]);
        if s0 < 0 || s1 < s0 || s1 as usize > nbs.len() {
            return Err(());
        }
    }
    for &q in nbs {
        if q < 0 || q as usize + w > cur.len() {
            return Err(());
        }
    }
    let mut a_buf = cur.to_vec();
    let mut b_buf = vec![0f32; cur.len()];
    let mut acc = vec![0f64; w];
    for it in 0..iters {
        let lam: f64 = if it % 2 == 0 { 0.5 } else { -0.53 };
        let (src, dst) = (&a_buf, &mut b_buf);
        for a in 0..m {
            let (s0, s1) = (start[a] as usize, start[a + 1] as usize);
            let o = a * w;
            if s1 == s0 {
                // no neighbours: the TypeScript divides 0 by 0 here (NaN); packNeighbours never emits such a vertex
                for c in 0..w {
                    dst[o + c] = f32::NAN;
                }
                continue;
            }
            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            {
                // SAFETY: offsets were validated above (q + w <= len, o + w <= len)
                unsafe { vertex_simd(src.as_ptr(), dst.as_mut_ptr(), &nbs[s0..s1], o, w, lam) };
                continue;
            }
            #[allow(unreachable_code)]
            acc.fill(0.0);
            for &q in &nbs[s0..s1] {
                add_row(&mut acc, &src[q as usize..q as usize + w]);
            }
            let k = (s1 - s0) as f64;
            let me = &src[o..o + w];
            for c in 0..w {
                let x = me[c] as f64;
                dst[o + c] = (x + (acc[c] / k - x) * lam) as f32;
            }
        }
        core::mem::swap(&mut a_buf, &mut b_buf);
    }
    cur.copy_from_slice(&a_buf);
    Ok(())
}

/// One vertex, all fields: eight sums held in registers across every neighbour, then written once. Same per-lane
/// arithmetic as the scalar path (f64 sums in neighbour order, f64 update, round to f32), so the same bits.
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn vertex_simd(src: *const f32, dst: *mut f32, nbs: &[i32], o: usize, w: usize, lam: f64) {
    use core::arch::wasm32::*;
    let k = nbs.len() as f64;
    let (kv, lv) = (f64x2_splat(k), f64x2_splat(lam));
    let w8 = w & !7;
    let mut c = 0;
    unsafe {
        let up = |p: *const f32| -> (v128, v128) {
            let v = v128_load(p as *const v128);
            (f64x2_promote_low_f32x4(v), f64x2_promote_low_f32x4(i32x4_shuffle::<2, 3, 0, 1>(v, v)))
        };
        while c < w8 {
            let (mut r0, mut r1, mut r2, mut r3) = (f64x2_splat(0.0), f64x2_splat(0.0), f64x2_splat(0.0), f64x2_splat(0.0));
            for &q in nbs {
                let p = src.add(q as usize + c);
                let (a, b) = up(p);
                let (d, e) = up(p.add(4));
                r0 = f64x2_add(r0, a);
                r1 = f64x2_add(r1, b);
                r2 = f64x2_add(r2, d);
                r3 = f64x2_add(r3, e);
            }
            let me = src.add(o + c);
            let (x0, x1) = up(me);
            let (x2, x3) = up(me.add(4));
            let f = |r: v128, x: v128| f64x2_add(x, f64x2_mul(f64x2_sub(f64x2_div(r, kv), x), lv));
            let lo = i32x4_shuffle::<0, 1, 4, 5>(f32x4_demote_f64x2_zero(f(r0, x0)), f32x4_demote_f64x2_zero(f(r1, x1)));
            let hi = i32x4_shuffle::<0, 1, 4, 5>(f32x4_demote_f64x2_zero(f(r2, x2)), f32x4_demote_f64x2_zero(f(r3, x3)));
            v128_store(dst.add(o + c) as *mut v128, lo);
            v128_store(dst.add(o + c + 4) as *mut v128, hi);
            c += 8;
        }
        while c < w {
            let mut s = 0f64;
            for &q in nbs {
                s += *src.add(q as usize + c) as f64;
            }
            let x = *src.add(o + c) as f64;
            *dst.add(o + c) = (x + (s / k - x) * lam) as f32;
            c += 1;
        }
    }
}

/// acc[c] += row[c] as f64. Each lane is its own sum in the same order, so SIMD changes no result.
#[inline(always)]
fn add_row(acc: &mut [f64], row: &[f32]) {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        use core::arch::wasm32::*;
        let n = row.len().min(acc.len());
        let n4 = n & !3;
        let (ap, rp) = (acc.as_mut_ptr(), row.as_ptr());
        let mut c = 0;
        // SAFETY: c + 4 <= n4 <= both lengths; unaligned loads/stores are allowed by v128_load/store
        unsafe {
            while c < n4 {
                let v = v128_load(rp.add(c) as *const v128);
                let lo = f64x2_promote_low_f32x4(v);
                let hi = f64x2_promote_low_f32x4(i32x4_shuffle::<2, 3, 0, 1>(v, v));
                let a0 = ap.add(c) as *mut v128;
                let a1 = ap.add(c + 2) as *mut v128;
                v128_store(a0, f64x2_add(v128_load(a0), lo));
                v128_store(a1, f64x2_add(v128_load(a1), hi));
                c += 4;
            }
        }
        for i in n4..n {
            acc[i] += row[i] as f64;
        }
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    for (s, v) in acc.iter_mut().zip(row) {
        *s += *v as f64;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_relaxes_and_keeps_zeros() {
        // 4 vertices in a ring, one field (w = 3); vertex 0 sticks out
        let mut cur = vec![1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        let start = [0, 2, 4, 6, 8];
        let nbs = [3, 9, 0, 6, 3, 9, 6, 0];
        smooth_fields(&mut cur, &start, &nbs, 3, 10).unwrap();
        assert!(cur[0] < 1.0 && cur[0] > 0.0);
        assert_eq!(cur[1], 0.0);
    }

    #[test]
    fn rejects_bad_offsets() {
        let mut cur = vec![0.0; 6];
        assert!(smooth_fields(&mut cur, &[0, 1, 2], &[99, 0], 3, 1).is_err());
    }
}
