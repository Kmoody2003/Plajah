//! plajah-physics: deterministic 3D physics core for all Plajah games.
//!
//! Plain C ABI (identical pattern to `rust/plajah-mesh`): compiled natively for Rust tests/desktop
//! and to `wasm32-unknown-unknown` (+simd128) for browsers and Node.

pub mod bonds;
pub mod broadphase;
pub mod contacts;
pub mod crush;
pub mod material;
pub mod math;
pub mod narrowphase;
pub mod soft;
pub mod solver;
pub mod trimesh;
pub mod vehicle;
pub mod world;

use core::cell::RefCell;
use crate::bonds::DebrisHandoff;
use crate::contacts::ContactEvent;
use crate::crush::{campbell_crush, campbell_energy, campbell_for_material, crush_plane, CrushZone};
use crate::material::{FailureMode, MaterialId, MaterialRecord, ModalMaterialKind, ParticleCue};
use crate::math::{Quat, Vec3};
use crate::narrowphase::ColliderShape;
use crate::soft::{
    apply_water_buoyancy_to_body, ClothSimCore, FleshSystemCore, HairSimCore, SoftLod,
};
use crate::vehicle::{FourWheelVehicle, VehicleParams, VehicleStateOut, WheelTelemetry};
use crate::world::{BodyKind, JointKind, PhysicsWorld, RaycastHit};

pub const ABI_VERSION: u32 = 3;

thread_local! {
    static WORLDS: RefCell<Vec<Option<PhysicsWorld>>> = const { RefCell::new(Vec::new()) };
    static CLOTHS: RefCell<Vec<Option<ClothSimCore>>> = const { RefCell::new(Vec::new()) };
    static FLESHES: RefCell<Vec<Option<FleshSystemCore>>> = const { RefCell::new(Vec::new()) };
    static HAIRS: RefCell<Vec<Option<HairSimCore>>> = const { RefCell::new(Vec::new()) };
    static VEHICLES: RefCell<Vec<Option<FourWheelVehicle>>> = const { RefCell::new(Vec::new()) };
}

fn with_world<R>(handle: u32, f: impl FnOnce(&mut PhysicsWorld) -> R) -> Option<R> {
    WORLDS.with(|cell| {
        let mut list = cell.borrow_mut();
        let w = list.get_mut(handle as usize)?.as_mut()?;
        Some(f(w))
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_abi_version() -> u32 {
    ABI_VERSION
}

/// 8-byte-aligned allocation in WASM linear memory; free with `pp_free(ptr, bytes)`.
#[unsafe(no_mangle)]
pub extern "C" fn pp_alloc(bytes: u32) -> *mut u8 {
    let words = (bytes as usize).div_ceil(8).max(1);
    let mut v: Vec<u64> = vec![0; words];
    let p = v.as_mut_ptr() as *mut u8;
    core::mem::forget(v);
    p
}

/// # Safety
/// `ptr` and `bytes` must match a prior `pp_alloc` call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_free(ptr: *mut u8, bytes: u32) {
    if ptr.is_null() {
        return;
    }
    let words = (bytes as usize).div_ceil(8).max(1);
    unsafe { drop(Vec::from_raw_parts(ptr as *mut u64, words, words)) };
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_world_create(gx: f32, gy: f32, gz: f32) -> u32 {
    WORLDS.with(|cell| {
        let mut list = cell.borrow_mut();
        for (i, slot) in list.iter_mut().enumerate() {
            if slot.is_none() {
                *slot = Some(PhysicsWorld::new(Vec3::new(gx, gy, gz)));
                return i as u32;
            }
        }
        let id = list.len() as u32;
        list.push(Some(PhysicsWorld::new(Vec3::new(gx, gy, gz))));
        id
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_world_destroy(handle: u32) {
    WORLDS.with(|cell| {
        let mut list = cell.borrow_mut();
        if let Some(slot) = list.get_mut(handle as usize) {
            *slot = None;
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_world_set_iterations(handle: u32, iters: u32) {
    with_world(handle, |w| w.solver_iterations = (iters as usize).clamp(1, 20));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_world_set_debris_threshold(handle: u32, max_mass: f32) {
    with_world(handle, |w| w.bonds.debris_mass_threshold = max_mass.max(0.0));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_register_material(
    handle: u32,
    id: u32,
    density: f32,
    stiffness: f32,
    friction: f32,
    restitution: f32,
    yield_strength: f32,
    fracture_strength: f32,
    failure_mode: u32,
    particle_hit: u32,
    particle_scrape: u32,
    particle_burn: u32,
    particle_intensity: f32,
    particle_tint_rgb: u32,
    modal_material: u32,
    ring_decay: f32,
    pitch_scale: f32,
    scrape_roughness: f32,
    sound_absorption: f32,
    sound_reflection: f32,
    sound_transmission: f32,
) -> u32 {
    with_world(handle, |w| {
        w.materials.register(MaterialRecord {
            id: id as MaterialId,
            density,
            stiffness,
            friction,
            restitution,
            yield_strength,
            fracture_strength,
            failure_mode: FailureMode::from_u8(failure_mode as u8),
            particle_on_hit: ParticleCue::from_u8(particle_hit as u8),
            particle_on_scrape: ParticleCue::from_u8(particle_scrape as u8),
            particle_on_burn: ParticleCue::from_u8(particle_burn as u8),
            particle_intensity,
            particle_tint_rgb,
            modal_material: ModalMaterialKind::from_u8(modal_material as u8),
            ring_decay,
            pitch_scale,
            scrape_roughness,
            sound_absorption,
            sound_reflection,
            sound_transmission,
        }) as u32
    })
    .unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_add_body(
    handle: u32,
    kind: u32,
    px: f32, py: f32, pz: f32,
    qx: f32, qy: f32, qz: f32, qw: f32,
    shape_kind: u32,
    ex: f32, ey: f32, ez: f32,
    mass: f32,
    material_id: u32,
    friction_override: f32,
    restitution_override: f32,
    lin_damping: f32,
    ccd: u32,
) -> u32 {
    let shape = match shape_kind {
        1 => ColliderShape::sphere(ex),
        2 => ColliderShape::capsule(ex, ey),
        _ => ColliderShape::cuboid(ex, ey, ez),
    };
    with_world(handle, |w| {
        w.add_body(
            BodyKind::from_u8(kind as u8),
            Vec3::new(px, py, pz),
            Quat::new(qx, qy, qz, qw),
            shape,
            mass,
            material_id as MaterialId,
            friction_override,
            restitution_override,
            lin_damping,
            ccd != 0,
        )
    })
    .unwrap_or(u32::MAX)
}

/// # Safety
/// `pos_ptr` must point to `pos_len` f32s and `idx_ptr` to `idx_len` u32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_add_trimesh(
    handle: u32,
    pos_ptr: *const f32,
    pos_len: u32,
    idx_ptr: *const u32,
    idx_len: u32,
    material_id: u32,
    friction_override: f32,
) -> u32 {
    if pos_ptr.is_null() || idx_ptr.is_null() {
        return u32::MAX;
    }
    let positions = unsafe { core::slice::from_raw_parts(pos_ptr, pos_len as usize) };
    let indices = unsafe { core::slice::from_raw_parts(idx_ptr, idx_len as usize) };
    with_world(handle, |w| w.add_trimesh(positions, indices, material_id as MaterialId, friction_override))
        .unwrap_or(u32::MAX)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_remove_body(handle: u32, body_id: u32) -> u32 {
    with_world(handle, |w| u32::from(w.remove_body(body_id))).unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_apply_impulse(handle: u32, body_id: u32, ix: f32, iy: f32, iz: f32) {
    with_world(handle, |w| w.apply_impulse(body_id, Vec3::new(ix, iy, iz)));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_set_velocity(handle: u32, body_id: u32, vx: f32, vy: f32, vz: f32, wx: f32, wy: f32, wz: f32) {
    with_world(handle, |w| w.set_velocity(body_id, Vec3::new(vx, vy, vz), Vec3::new(wx, wy, wz)));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_set_ground_anchor(handle: u32, body_id: u32, anchored: u32) {
    with_world(handle, |w| w.set_ground_anchor(body_id, anchored != 0));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_set_structurally_held(handle: u32, body_id: u32, held: u32) {
    with_world(handle, |w| w.set_structurally_held(body_id, held != 0));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_add_bond(handle: u32, body_a: u32, body_b: u32, area: f32, strength_scale: f32) -> u32 {
    with_world(handle, |w| w.add_bond(body_a, body_b, area, strength_scale)).unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_apply_damage_impulse(handle: u32, cx: f32, cy: f32, cz: f32, radius: f32, impulse: f32) -> u32 {
    with_world(handle, |w| w.apply_damage_impulse(Vec3::new(cx, cy, cz), radius, impulse)).unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_intact_bond_count(handle: u32) -> u32 {
    with_world(handle, |w| w.bonds.intact_count() as u32).unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_add_joint(
    handle: u32,
    kind: u32,
    body_a: u32,
    body_b: u32,
    rest_len: f32,
    stiffness: f32,
    damping: f32,
    min_angle: f32,
    max_angle: f32,
) -> u32 {
    let jk = match kind {
        1 => JointKind::Spring,
        2 => JointKind::Hinge,
        3 => JointKind::Fixed,
        _ => JointKind::Distance,
    };
    with_world(handle, |w| w.add_joint(jk, body_a, body_b, rest_len, stiffness, damping, min_angle, max_angle))
        .unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_step(handle: u32, dt: f32) {
    with_world(handle, |w| w.step(dt));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_step_n(handle: u32, dt: f32, steps: u32) {
    with_world(handle, |w| {
        for _ in 0..steps {
            w.step(dt);
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_body_count(handle: u32) -> u32 {
    with_world(handle, |w| w.body_count() as u32).unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_awake_count(handle: u32) -> u32 {
    with_world(handle, |w| w.awake_count()).unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_state_hash(handle: u32) -> i32 {
    with_world(handle, |w| w.state_hash()).unwrap_or(0)
}

/// Write packed `[x, y, z, qx, qy, qz, qw, sleeping]` (8 f32 per body) into `out_ptr` for all bodies `0..body_count`.
/// # Safety
/// `out_ptr` must hold at least `max_bodies * 8` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_read_transforms(handle: u32, out_ptr: *mut f32, max_bodies: u32) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    with_world(handle, |w| {
        let count = w.body_count().min(max_bodies as usize);
        let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, count * 8) };
        for i in 0..count {
            let o = i * 8;
            let p = w.pos[i];
            let q = w.rot[i];
            out[o] = p.x;
            out[o + 1] = p.y;
            out[o + 2] = p.z;
            out[o + 3] = q.x;
            out[o + 4] = q.y;
            out[o + 5] = q.z;
            out[o + 6] = q.w;
            out[o + 7] = if !w.alive[i] { -1.0 } else if w.sleeping[i] { 1.0 } else { 0.0 };
        }
        count as u32
    })
    .unwrap_or(0)
}

/// Write `[x, y, z, qx, qy, qz, qw, vx, vy, vz, wx, wy, wz, sleeping, on_ground, alive]` (16 f32s) for one body.
/// # Safety
/// `out_ptr` must hold at least 16 f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_read_body_state(handle: u32, body_id: u32, out_ptr: *mut f32) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    with_world(handle, |w| {
        let i = body_id as usize;
        if i >= w.body_count() || !w.alive[i] {
            return 0;
        }
        let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, 16) };
        out[0] = w.pos[i].x;
        out[1] = w.pos[i].y;
        out[2] = w.pos[i].z;
        out[3] = w.rot[i].x;
        out[4] = w.rot[i].y;
        out[5] = w.rot[i].z;
        out[6] = w.rot[i].w;
        out[7] = w.vel[i].x;
        out[8] = w.vel[i].y;
        out[9] = w.vel[i].z;
        out[10] = w.ang_vel[i].x;
        out[11] = w.ang_vel[i].y;
        out[12] = w.ang_vel[i].z;
        out[13] = if w.sleeping[i] { 1.0 } else { 0.0 };
        out[14] = if w.on_ground[i] { 1.0 } else { 0.0 };
        out[15] = if w.structurally_held[i] { 2.0 } else { 1.0 };
        1
    })
    .unwrap_or(0)
}

/// Perform raycast and write `RaycastHit` (40 bytes) into `out_ptr`. Returns 1 if hit, 0 otherwise.
/// # Safety
/// `out_ptr` must be valid for `RaycastHit`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_raycast(
    handle: u32,
    ox: f32, oy: f32, oz: f32,
    dx: f32, dy: f32, dz: f32,
    max_dist: f32,
    out_ptr: *mut RaycastHit,
) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    with_world(handle, |w| {
        let hit = w.raycast(Vec3::new(ox, oy, oz), Vec3::new(dx, dy, dz), max_dist);
        unsafe { *out_ptr = hit };
        hit.hit as u32
    })
    .unwrap_or(0)
}

/// Batch raycast: `rays_ptr` holds `count * 7` f32s `[ox, oy, oz, dx, dy, dz, maxDist]`;
/// returns number of hits (writes last hit into `last_hit_out` if non-null).
/// # Safety
/// `rays_ptr` must hold `count * 7` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_raycast_batch(
    handle: u32,
    rays_ptr: *const f32,
    count: u32,
    last_hit_out: *mut RaycastHit,
) -> u32 {
    if rays_ptr.is_null() {
        return 0;
    }
    let rays = unsafe { core::slice::from_raw_parts(rays_ptr, count as usize * 7) };
    with_world(handle, |w| {
        let mut hits = 0u32;
        let mut last = RaycastHit::default();
        for i in 0..count as usize {
            let o = i * 7;
            let h = w.raycast(
                Vec3::new(rays[o], rays[o + 1], rays[o + 2]),
                Vec3::new(rays[o + 3], rays[o + 4], rays[o + 5]),
                rays[o + 6],
            );
            if h.hit != 0 {
                hits += 1;
                last = h;
            }
        }
        if !last_hit_out.is_null() {
            unsafe { *last_hit_out = last };
        }
        hits
    })
    .unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_contact_event_count(handle: u32) -> u32 {
    with_world(handle, |w| w.contact_events.len() as u32).unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_contact_events_ptr(handle: u32) -> *const ContactEvent {
    with_world(handle, |w| w.contact_events.as_ptr()).unwrap_or(core::ptr::null())
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_debris_handoff_count(handle: u32) -> u32 {
    with_world(handle, |w| w.bonds.debris_handoffs.len() as u32).unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_debris_handoffs_ptr(handle: u32) -> *const DebrisHandoff {
    with_world(handle, |w| w.bonds.debris_handoffs.as_ptr()).unwrap_or(core::ptr::null())
}

// ── Water Buoyancy C-ABI ─────────────────────────────────────────────────────────────────────

#[unsafe(no_mangle)]
pub extern "C" fn pp_apply_water_buoyancy(
    handle: u32,
    body_id: u32,
    water_y: f32,
    flow_x: f32, flow_y: f32, flow_z: f32,
    nx: f32, ny: f32, nz: f32,
    dt: f32,
) -> f32 {
    with_world(handle, |w| {
        apply_water_buoyancy_to_body(
            w,
            body_id,
            water_y,
            Vec3::new(flow_x, flow_y, flow_z),
            Vec3::new(nx, ny, nz),
            dt,
        )
    })
    .unwrap_or(0.0)
}

// ── Step 5: Cloth C-ABI ──────────────────────────────────────────────────────────────────────

fn with_cloth<R>(handle: u32, f: impl FnOnce(&mut ClothSimCore) -> R) -> Option<R> {
    CLOTHS.with(|cell| {
        let mut list = cell.borrow_mut();
        let c = list.get_mut(handle as usize)?.as_mut()?;
        Some(f(c))
    })
}

/// # Safety
/// Pointer lengths must match `cols * rows * 3`, `cols * rows`, and `cols * rows`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_cloth_create(
    cols: u32,
    rows: u32,
    wrap_u: u32,
    points_ptr: *const f32,
    pins_ptr: *const f32,
    max_dist_ptr: *const f32,
    drive: f32,
    stretch: f32,
    bend: f32,
    damping: f32,
    radius: f32,
) -> u32 {
    let n = (cols as usize) * (rows as usize);
    if n == 0 || points_ptr.is_null() || pins_ptr.is_null() || max_dist_ptr.is_null() {
        return u32::MAX;
    }
    let points = unsafe { core::slice::from_raw_parts(points_ptr, n * 3) };
    let pins = unsafe { core::slice::from_raw_parts(pins_ptr, n) };
    let md = unsafe { core::slice::from_raw_parts(max_dist_ptr, n) };
    let cloth = ClothSimCore::new_grid(
        cols as usize, rows as usize, wrap_u != 0, points, pins, md, drive, stretch, bend, damping, radius,
    );
    CLOTHS.with(|cell| {
        let mut list = cell.borrow_mut();
        for (i, slot) in list.iter_mut().enumerate() {
            if slot.is_none() {
                *slot = Some(cloth);
                return i as u32;
            }
        }
        let id = list.len() as u32;
        list.push(Some(cloth));
        id
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_cloth_destroy(handle: u32) {
    CLOTHS.with(|cell| {
        if let Some(slot) = cell.borrow_mut().get_mut(handle as usize) {
            *slot = None;
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_cloth_set_wind(handle: u32, wx: f32, wy: f32, wz: f32) {
    with_cloth(handle, |c| c.wind = Vec3::new(wx, wy, wz));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_cloth_set_lod_distances(handle: u32, full_dist: f32, reduced_dist: f32) {
    with_cloth(handle, |c| {
        c.full_dist = full_dist.max(1.0);
        c.reduced_dist = reduced_dist.max(c.full_dist);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_cloth_update_lod(handle: u32, cx: f32, cy: f32, cz: f32) -> u32 {
    with_cloth(handle, |c| c.update_lod_from_camera(Vec3::new(cx, cy, cz)) as u32).unwrap_or(2)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_cloth_set_lod(handle: u32, lod: u32) {
    with_cloth(handle, |c| c.lod = SoftLod::from_u8(lod as u8));
}

/// # Safety
/// `anchors_ptr` must hold `len` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_cloth_set_anchors(handle: u32, anchors_ptr: *const f32, len: u32) {
    if anchors_ptr.is_null() {
        return;
    }
    let slice = unsafe { core::slice::from_raw_parts(anchors_ptr, len as usize) };
    with_cloth(handle, |c| c.set_anchors(slice));
}

/// # Safety
/// `caps_ptr` must hold `count * 7` f32s `[ax,ay,az, bx,by,bz, r]`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_cloth_set_capsules(handle: u32, caps_ptr: *const f32, count: u32) {
    if caps_ptr.is_null() && count > 0 {
        return;
    }
    let slice = if count == 0 { &[][..] } else { unsafe { core::slice::from_raw_parts(caps_ptr, count as usize * 7) } };
    with_cloth(handle, |c| c.set_capsules(slice));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_cloth_step(handle: u32, dt: f32) {
    with_cloth(handle, |c| c.step(dt));
}

/// # Safety
/// `out_ptr` must hold at least `max_floats` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_cloth_read_positions(handle: u32, out_ptr: *mut f32, max_floats: u32) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    with_cloth(handle, |c| {
        let count = c.pos.len().min(max_floats as usize / 3);
        let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, count * 3) };
        for i in 0..count {
            out[i * 3] = c.pos[i].x;
            out[i * 3 + 1] = c.pos[i].y;
            out[i * 3 + 2] = c.pos[i].z;
        }
        count as u32
    })
    .unwrap_or(0)
}

// ── Step 5: Viscoelastic Flesh C-ABI ─────────────────────────────────────────────────────────

fn with_flesh<R>(handle: u32, f: impl FnOnce(&mut FleshSystemCore) -> R) -> Option<R> {
    FLESHES.with(|cell| {
        let mut list = cell.borrow_mut();
        let s = list.get_mut(handle as usize)?.as_mut()?;
        Some(f(s))
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_flesh_create() -> u32 {
    FLESHES.with(|cell| {
        let mut list = cell.borrow_mut();
        for (i, slot) in list.iter_mut().enumerate() {
            if slot.is_none() {
                *slot = Some(FleshSystemCore::default());
                return i as u32;
            }
        }
        let id = list.len() as u32;
        list.push(Some(FleshSystemCore::default()));
        id
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_flesh_destroy(handle: u32) {
    FLESHES.with(|cell| {
        if let Some(slot) = cell.borrow_mut().get_mut(handle as usize) {
            *slot = None;
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_flesh_add_region(handle: u32, hz: f32, zeta: f32, max_swing: f32, amount: f32) -> u32 {
    with_flesh(handle, |s| s.add_region(hz, zeta, max_swing, amount)).unwrap_or(u32::MAX)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_flesh_inject_shockwave(handle: u32, region_idx: u32, ix: f32, iy: f32, iz: f32) {
    with_flesh(handle, |s| s.inject_shockwave(region_idx as usize, Vec3::new(ix, iy, iz)));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_flesh_update_lod(handle: u32, bx: f32, by: f32, bz: f32, cx: f32, cy: f32, cz: f32) -> u32 {
    with_flesh(handle, |s| s.update_lod_from_camera(Vec3::new(bx, by, bz), Vec3::new(cx, cy, cz)) as u32).unwrap_or(2)
}

/// # Safety
/// `bones_ptr` must hold `count * 3` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_flesh_step(handle: u32, dt: f32, bones_ptr: *const f32, count: u32) {
    if bones_ptr.is_null() {
        return;
    }
    let slice = unsafe { core::slice::from_raw_parts(bones_ptr, count as usize * 3) };
    with_flesh(handle, |s| s.step(dt, slice));
}

/// # Safety
/// `out_ptr` must hold `max_regions * 3` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_flesh_read_displacements(handle: u32, out_ptr: *mut f32, max_regions: u32) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    with_flesh(handle, |s| {
        let count = s.regions.len().min(max_regions as usize);
        let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, count * 3) };
        for i in 0..count {
            out[i * 3] = s.regions[i].disp.x;
            out[i * 3 + 1] = s.regions[i].disp.y;
            out[i * 3 + 2] = s.regions[i].disp.z;
        }
        count as u32
    })
    .unwrap_or(0)
}

// ── Step 5: Hair Strands C-ABI ───────────────────────────────────────────────────────────────

fn with_hair<R>(handle: u32, f: impl FnOnce(&mut HairSimCore) -> R) -> Option<R> {
    HAIRS.with(|cell| {
        let mut list = cell.borrow_mut();
        let h = list.get_mut(handle as usize)?.as_mut()?;
        Some(f(h))
    })
}

/// # Safety
/// `rest_ptr` must hold `strands * segs * 3` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_hair_create(
    strands: u32,
    segs: u32,
    rest_ptr: *const f32,
    stiffness: f32,
    damping: f32,
    radius: f32,
) -> u32 {
    let total = (strands as usize) * (segs as usize);
    if total == 0 || rest_ptr.is_null() {
        return u32::MAX;
    }
    let rest = unsafe { core::slice::from_raw_parts(rest_ptr, total * 3) };
    let hair = HairSimCore::new(strands as usize, segs as usize, rest, stiffness, damping, radius);
    HAIRS.with(|cell| {
        let mut list = cell.borrow_mut();
        for (i, slot) in list.iter_mut().enumerate() {
            if slot.is_none() {
                *slot = Some(hair);
                return i as u32;
            }
        }
        let id = list.len() as u32;
        list.push(Some(hair));
        id
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_hair_destroy(handle: u32) {
    HAIRS.with(|cell| {
        if let Some(slot) = cell.borrow_mut().get_mut(handle as usize) {
            *slot = None;
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_hair_set_wind(handle: u32, wx: f32, wy: f32, wz: f32) {
    with_hair(handle, |h| h.wind = Vec3::new(wx, wy, wz));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_hair_update_lod(handle: u32, hx: f32, hy: f32, hz: f32, cx: f32, cy: f32, cz: f32) -> u32 {
    with_hair(handle, |h| h.update_lod_from_camera(Vec3::new(hx, hy, hz), Vec3::new(cx, cy, cz)) as u32).unwrap_or(2)
}

/// # Safety
/// `caps_ptr` must hold `count * 7` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_hair_set_capsules(handle: u32, caps_ptr: *const f32, count: u32) {
    if caps_ptr.is_null() && count > 0 {
        return;
    }
    let slice = if count == 0 { &[][..] } else { unsafe { core::slice::from_raw_parts(caps_ptr, count as usize * 7) } };
    with_hair(handle, |h| h.set_capsules(slice));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_hair_step(
    handle: u32,
    dt: f32,
    hx: f32, hy: f32, hz: f32,
    qx: f32, qy: f32, qz: f32, qw: f32,
) {
    with_hair(handle, |h| h.step(dt, Vec3::new(hx, hy, hz), Quat::new(qx, qy, qz, qw)));
}

/// # Safety
/// `out_ptr` must hold `max_floats` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_hair_read_positions(handle: u32, out_ptr: *mut f32, max_floats: u32) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    with_hair(handle, |h| {
        let count = h.pos.len().min(max_floats as usize / 3);
        let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, count * 3) };
        for i in 0..count {
            out[i * 3] = h.pos[i].x;
            out[i * 3 + 1] = h.pos[i].y;
            out[i * 3 + 2] = h.pos[i].z;
        }
        count as u32
    })
    .unwrap_or(0)
}

// ── Step 4: Sheet-Metal Crush C-ABI ──────────────────────────────────────────────────────────

#[unsafe(no_mangle)]
pub extern "C" fn pp_campbell_crush(energy_j: f32, width_m: f32, zone: u32, material_id: u32) -> f32 {
    let c = campbell_for_material(CrushZone::from_u8(zone as u8), material_id as MaterialId);
    campbell_crush(energy_j, width_m, c)
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_campbell_energy(depth_m: f32, width_m: f32, zone: u32, material_id: u32) -> f32 {
    let c = campbell_for_material(CrushZone::from_u8(zone as u8), material_id as MaterialId);
    campbell_energy(depth_m, width_m, c)
}

/// Fold `pos_ptr` (`float_len` interleaved xyz f32s) in place against a moving crush plane.
/// # Safety
/// `pos_ptr` must be valid for `float_len` f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_crush_plane(
    pos_ptr: *mut f32,
    float_len: u32,
    px: f32, py: f32, pz: f32,
    dx: f32, dy: f32, dz: f32,
    depth: f32,
    radius: f32,
    buckle: f32,
    outer: f32,
) -> u32 {
    if pos_ptr.is_null() || float_len < 3 {
        return 0;
    }
    let slice = unsafe { core::slice::from_raw_parts_mut(pos_ptr, float_len as usize) };
    crush_plane(slice, px, py, pz, dx, dy, dz, depth, radius, buckle, outer)
}

// ── Step 4: 4-Wheel Pacejka Vehicle C-ABI ────────────────────────────────────────────────────

fn with_vehicle<R>(handle: u32, f: impl FnOnce(&mut FourWheelVehicle) -> R) -> Option<R> {
    VEHICLES.with(|cell| {
        let mut list = cell.borrow_mut();
        let v = list.get_mut(handle as usize)?.as_mut()?;
        Some(f(v))
    })
}

/// # Safety
/// `params_ptr`, `ratios_ptr`, and `curve_ptr` must be valid for their stated lengths.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_vehicle_create(
    params_ptr: *const VehicleParams,
    ratios_ptr: *const f32,
    ratios_len: u32,
    curve_ptr: *const f32,
    curve_len: u32,
) -> u32 {
    if params_ptr.is_null() {
        return u32::MAX;
    }
    let params = unsafe { *params_ptr };
    let ratios = if ratios_ptr.is_null() || ratios_len == 0 {
        &[][..]
    } else {
        unsafe { core::slice::from_raw_parts(ratios_ptr, ratios_len as usize) }
    };
    let curve = if curve_ptr.is_null() || curve_len == 0 {
        &[][..]
    } else {
        unsafe { core::slice::from_raw_parts(curve_ptr, curve_len as usize) }
    };
    let veh = FourWheelVehicle::new(params, ratios, curve);
    VEHICLES.with(|cell| {
        let mut list = cell.borrow_mut();
        for (i, slot) in list.iter_mut().enumerate() {
            if slot.is_none() {
                *slot = Some(veh);
                return i as u32;
            }
        }
        let id = list.len() as u32;
        list.push(Some(veh));
        id
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_vehicle_destroy(handle: u32) {
    VEHICLES.with(|cell| {
        if let Some(slot) = cell.borrow_mut().get_mut(handle as usize) {
            *slot = None;
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_vehicle_set_pose(
    handle: u32,
    x: f32, y: f32, z: f32, yaw: f32,
    vx: f32, vz: f32, yaw_rate: f32,
) {
    with_vehicle(handle, |v| v.set_pose(x, y, z, yaw, vx, vz, yaw_rate));
}

#[unsafe(no_mangle)]
pub extern "C" fn pp_vehicle_step(
    handle: u32,
    dt: f32,
    throttle: f32,
    brake: f32,
    steer: f32,
    handbrake: u32,
    abs_on: u32,
    tcs_on: u32,
    surf_grip: f32,
    g0: f32, g1: f32, g2: f32, g3: f32,
) {
    with_vehicle(handle, |v| {
        v.step(
            dt, throttle, brake, steer,
            handbrake != 0, abs_on != 0, tcs_on != 0,
            surf_grip, [g0, g1, g2, g3],
        );
    });
}

/// # Safety
/// `out_ptr` must be valid for `VehicleStateOut` (64 bytes).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_vehicle_read_state(handle: u32, out_ptr: *mut VehicleStateOut) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    with_vehicle(handle, |v| {
        unsafe { *out_ptr = v.state_out() };
        1
    })
    .unwrap_or(0)
}

/// # Safety
/// `out_ptr` must hold 4 `WheelTelemetry` structs (4 * 36 = 144 bytes).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pp_vehicle_read_wheels(handle: u32, out_ptr: *mut WheelTelemetry) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    with_vehicle(handle, |v| {
        let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, 4) };
        out.copy_from_slice(&v.wheels);
        4
    })
    .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contacts::{rank_collapse_contacts, ContactKind};
    use crate::material::{MAT_BRICK, MAT_CONCRETE, MAT_GLASS, MAT_STEEL};

    #[test]
    fn stack_of_boxes_settles_and_sleeps() {
        let mut w = PhysicsWorld::new(Vec3::new(0.0, -9.81, 0.0));
        w.add_body(BodyKind::Static, Vec3::new(0.0, -0.5, 0.0), Quat::IDENTITY, ColliderShape::cuboid(20.0, 0.5, 20.0), 0.0, MAT_CONCRETE, -1.0, -1.0, 0.0, false);
        let mut ids = Vec::new();
        for i in 0..8 {
            let id = w.add_body(
                BodyKind::Dynamic,
                Vec3::new(0.0, 0.51 + i as f32 * 1.01, 0.0),
                Quat::IDENTITY,
                ColliderShape::cuboid(0.5, 0.5, 0.5),
                10.0,
                MAT_BRICK,
                0.7,
                0.05,
                0.02,
                false,
            );
            ids.push(id);
        }
        for _ in 0..240 {
            w.step(1.0 / 60.0);
        }
        let top = w.pos[*ids.last().unwrap() as usize];
        assert!(top.y > 7.2 && top.y < 7.8, "top box collapsed or exploded: y={}", top.y);
        assert_eq!(w.awake_count(), 0, "settled stack should sleep");
    }

    #[test]
    fn wavy_trimesh_720_zero_fallthrough_and_deterministic() {
        let build = || {
            let mut w = PhysicsWorld::new(Vec3::new(0.0, -9.81, 0.0));
            let n = 60usize;
            let mut v = Vec::with_capacity((n + 1) * (n + 1) * 3);
            let mut idx = Vec::with_capacity(n * n * 6);
            for i in 0..=n {
                for j in 0..=n {
                    v.push((i as f32 - 30.0) * 2.0);
                    v.push((i as f32 * 0.4).sin() * (j as f32 * 0.3).cos());
                    v.push((j as f32 - 30.0) * 2.0);
                }
            }
            for i in 0..n {
                for j in 0..n {
                    let a = (i * (n + 1) + j) as u32;
                    idx.extend_from_slice(&[a, a + 1, a + n as u32 + 1, a + 1, a + n as u32 + 2, a + n as u32 + 1]);
                }
            }
            w.add_trimesh(&v, &idx, MAT_CONCRETE, 0.5);
            for l in 0..5 {
                for i in 0..12 {
                    for j in 0..12 {
                        let sh = if (l + i) % 3 != 0 { ColliderShape::cuboid(0.5, 0.5, 0.5) } else { ColliderShape::sphere(0.5) };
                        w.add_body(
                            BodyKind::Dynamic,
                            Vec3::new((i as f32 - 6.0) * 1.05, 4.0 + l as f32 * 1.05, (j as f32 - 6.0) * 1.05),
                            Quat::IDENTITY,
                            sh,
                            1.0,
                            MAT_BRICK,
                            0.5,
                            0.1,
                            0.01,
                            false,
                        );
                    }
                }
            }
            for _ in 0..120 {
                w.step(1.0 / 60.0);
            }
            let fell = (1..w.body_count()).filter(|&bi| w.pos[bi].y < -3.0).count();
            (fell, w.state_hash())
        };
        let (fell1, h1) = build();
        let (_fell2, h2) = build();
        assert_eq!(fell1, 0, "no body may fall through wavy trimesh");
        assert_eq!(h1, h2, "simulation must be bit-deterministic across runs");
    }

    #[test]
    fn wall_bonds_crack_then_break_and_collapse_upper_row() {
        let mut w = PhysicsWorld::new(Vec3::new(0.0, -9.81, 0.0));
        w.add_body(BodyKind::Static, Vec3::new(0.0, -0.5, 0.0), Quat::IDENTITY, ColliderShape::cuboid(20.0, 0.5, 20.0), 0.0, MAT_CONCRETE, -1.0, -1.0, 0.0, false);

        // 3x3 brick wall: row 0 anchored to ground, rows 1..2 structurally held by bonds
        let mut grid = [[0u32; 3]; 3];
        for r in 0..3 {
            for c in 0..3 {
                let id = w.add_body(
                    BodyKind::Dynamic,
                    Vec3::new((c as f32 - 1.0) * 1.02, 0.5 + r as f32 * 1.02, 0.0),
                    Quat::IDENTITY,
                    ColliderShape::cuboid(0.5, 0.5, 0.25),
                    250.0,
                    MAT_BRICK,
                    -1.0,
                    -1.0,
                    0.02,
                    false,
                );
                w.set_structurally_held(id, true);
                if r == 0 {
                    w.set_ground_anchor(id, true);
                }
                grid[r][c] = id;
            }
        }
        for r in 0..3 {
            for c in 0..3 {
                if c + 1 < 3 {
                    w.add_bond(grid[r][c], grid[r][c + 1], 0.5, 1.0);
                }
                if r + 1 < 3 {
                    w.add_bond(grid[r][c], grid[r + 1][c], 0.5, 1.0);
                }
            }
        }
        let initial_bonds = w.bonds.intact_count();
        assert_eq!(initial_bonds, 12);

        // Weak hit: cracks without breaking
        let broken_weak = w.apply_damage_impulse(Vec3::new(0.0, 1.0, 0.0), 1.2, 800.0);
        assert_eq!(broken_weak, 0);
        assert!(w.contact_events.iter().any(|e| e.kind == ContactKind::Crack as u8));

        // Heavy hit cutting the middle row completely off from the anchored base
        let broken_heavy = w.apply_damage_impulse(Vec3::new(0.0, 1.0, 0.0), 2.5, 12000.0);
        assert!(broken_heavy >= 3, "expected middle bonds to break, broke {}", broken_heavy);
        assert!(w.contact_events.iter().any(|e| e.kind == ContactKind::Break as u8));

        // Top row should now be detached and falling dynamically!
        let top_mid = grid[2][1] as usize;
        assert!(!w.structurally_held[top_mid], "unsupported upper brick must detach");
        let y_before = w.pos[top_mid].y;
        for _ in 0..30 {
            w.step(1.0 / 60.0);
        }
        assert!(w.pos[top_mid].y < y_before - 0.5, "detached brick should fall under gravity");
    }

    #[test]
    fn collapse_contact_ranking_splits_top_k_and_rumble() {
        let mut events = Vec::new();
        for i in 0..50u32 {
            events.push(ContactEvent {
                body_a: i,
                body_b: i + 1,
                mat_a: if i % 2 == 0 { MAT_GLASS } else { MAT_STEEL },
                mat_b: MAT_CONCRETE,
                kind: if i % 5 == 0 { ContactKind::Break as u8 } else { ContactKind::Hit as u8 },
                _pad: [0; 3],
                point: [i as f32 * 0.5, 1.0, 0.0],
                normal: [0.0, 1.0, 0.0],
                normal_impulse: 10.0 + i as f32,
                tangent_impulse: 1.0,
                relative_speed: 5.0,
                tangent_speed: 0.5,
                energy: 50.0 + i as f32 * 2.0,
                penetration: 0.01,
            });
        }
        let ranked = rank_collapse_contacts(&events, Vec3::ZERO, 8);
        assert_eq!(ranked.individual.len(), 8);
        assert_eq!(ranked.rumble.count, 42);
        assert!(ranked.rumble.total_energy > 0.0);
    }
}
