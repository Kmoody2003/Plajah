//! plajah-mesh: geometry builders shared by Plajah games, compiled to wasm32 for the browser and natively for
//! build-time tools. Plain C ABI (no bindings generator), like plajah-text: the host allocates in this module's
//! memory with `pm_alloc`, fills the buffers, calls a kernel, reads the result back and frees.
//!
//! Kernels give bit-identical results to the TypeScript they replace (same operation order, same rounding), so a
//! game looks exactly the same whichever path ran; tests/plajahMesh.test.ts checks that on real captured data.

pub mod smooth;

/// Bumped whenever an export's meaning changes; the host refuses a mismatch rather than mis-reading buffers.
pub const ABI_VERSION: u32 = 1;

#[unsafe(no_mangle)]
pub extern "C" fn pm_abi_version() -> u32 {
    ABI_VERSION
}

/// `bytes` of 8-aligned memory for the host to fill; free with `pm_free(ptr, bytes)`.
#[unsafe(no_mangle)]
pub extern "C" fn pm_alloc(bytes: u32) -> *mut u8 {
    let words = (bytes as usize).div_ceil(8).max(1);
    let mut v: Vec<u64> = vec![0; words];
    let p = v.as_mut_ptr() as *mut u8;
    core::mem::forget(v);
    p
}

/// # Safety
/// `ptr` and `bytes` must come from one `pm_alloc` call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pm_free(ptr: *mut u8, bytes: u32) {
    if ptr.is_null() {
        return;
    }
    let words = (bytes as usize).div_ceil(8).max(1);
    unsafe { drop(Vec::from_raw_parts(ptr as *mut u64, words, words)) };
}

/// Taubin smoothing of interleaved per-vertex fields (playkit/avatar/wardrobe/garments.ts smoothFields).
/// `cur`: m * w f32 (vertex a's w values at a * w), smoothed in place. `start`: m + 1 i32 offsets into `nbs`.
/// `nbs`: neighbour offsets into `cur` (neighbour slot * w). Returns 0, or 1 on bad arguments.
///
/// # Safety
/// The pointers must address buffers of the stated sizes in this module's memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pm_smooth_fields(cur: *mut f32, start: *const i32, nbs: *const i32, nb_len: u32, m: u32, w: u32, iters: u32) -> u32 {
    if cur.is_null() || start.is_null() || (nb_len > 0 && nbs.is_null()) || w == 0 {
        return 1;
    }
    let (m, w) = (m as usize, w as usize);
    let cur = unsafe { core::slice::from_raw_parts_mut(cur, m * w) };
    let start = unsafe { core::slice::from_raw_parts(start, m + 1) };
    let nbs = if nb_len == 0 { &[][..] } else { unsafe { core::slice::from_raw_parts(nbs, nb_len as usize) } };
    match smooth::smooth_fields(cur, start, nbs, w, iters) {
        Ok(()) => 0,
        Err(()) => 1,
    }
}
