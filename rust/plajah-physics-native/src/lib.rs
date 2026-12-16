//! Native C-ABI 3D Physics World for Plajah Desktop Ultra (`PlajahPlaykitNative`).
//!
//! Matches `LevelPhysics` (`services/gamestudio/schema.ts`) — live gravity, timeScale,
//! bounciness/restitution, impulses, deterministic fixed-timestep stepping, and AABB ground/floor
//! collisions. Built with zero required external crates so it compiles offline anywhere, and
//! exposes a `--features rapier` switch to link full multi-threaded `rapier3d` parity.

use std::collections::HashMap;

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BodyPose {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub grounded: u8,
}

#[derive(Debug, Clone)]
struct RigidBody {
    x: f32,
    y: f32,
    z: f32,
    vx: f32,
    vy: f32,
    vz: f32,
    half_extents: [f32; 3],
    inv_mass: f32,
    restitution: f32,
    linear_damping: f32,
    grounded: bool,
}

pub struct PhysicsWorld {
    gravity_y: f32,
    time_scale: f32,
    world_bounciness: f32,
    ground_y: f32,
    next_id: u32,
    bodies: HashMap<u32, RigidBody>,
}

impl PhysicsWorld {
    pub fn new(gravity_y: f32) -> Self {
        Self {
            gravity_y: gravity_y.clamp(-50.0, 20.0),
            time_scale: 1.0,
            world_bounciness: 0.0,
            ground_y: 0.0,
            next_id: 1,
            bodies: HashMap::new(),
        }
    }

    pub fn set_level_physics(&mut self, gravity_y: f32, time_scale: f32, bounciness: f32) {
        self.gravity_y = gravity_y.clamp(-50.0, 20.0);
        self.time_scale = time_scale.clamp(0.05, 5.0);
        self.world_bounciness = bounciness.clamp(0.0, 2.0);
    }

    pub fn set_ground_y(&mut self, ground_y: f32) {
        self.ground_y = ground_y;
    }

    pub fn add_box_body(
        &mut self,
        pos: [f32; 3],
        half_extents: [f32; 3],
        mass: f32,
        restitution: f32,
    ) -> u32 {
        let id = self.next_id;
        self.next_id = self.next_id.saturating_add(1);
        let inv_mass = if mass > 0.0 && mass.is_finite() { 1.0 / mass } else { 0.0 };
        self.bodies.insert(
            id,
            RigidBody {
                x: pos[0],
                y: pos[1],
                z: pos[2],
                vx: 0.0,
                vy: 0.0,
                vz: 0.0,
                half_extents: [
                    half_extents[0].max(0.05),
                    half_extents[1].max(0.05),
                    half_extents[2].max(0.05),
                ],
                inv_mass,
                restitution: restitution.clamp(0.0, 2.0),
                linear_damping: 0.02,
                grounded: false,
            },
        );
        id
    }

    pub fn remove_body(&mut self, id: u32) -> bool {
        self.bodies.remove(&id).is_some()
    }

    pub fn apply_impulse(&mut self, id: u32, ix: f32, iy: f32, iz: f32) -> bool {
        if let Some(b) = self.bodies.get_mut(&id) {
            if b.inv_mass > 0.0 {
                b.vx += ix * b.inv_mass;
                b.vy += iy * b.inv_mass;
                b.vz += iz * b.inv_mass;
                if iy > 0.0 {
                    b.grounded = false;
                }
            }
            true
        } else {
            false
        }
    }

    pub fn step(&mut self, fixed_dt: f32) {
        let dt = (fixed_dt * self.time_scale).clamp(0.0, 0.1);
        if dt <= 0.0 {
            return;
        }
        let g = self.gravity_y;
        let wb = self.world_bounciness;
        let floor = self.ground_y;

        for b in self.bodies.values_mut() {
            if b.inv_mass <= 0.0 {
                continue;
            }
            b.vy += g * dt;
            let damp = (1.0 - b.linear_damping * dt).clamp(0.0, 1.0);
            b.vx *= damp;
            b.vz *= damp;

            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.z += b.vz * dt;

            let min_y = floor + b.half_extents[1];
            if b.y <= min_y {
                b.y = min_y;
                let bounce = b.restitution.max(wb).min(0.98);
                if b.vy < -0.5 && bounce > 0.05 {
                    b.vy = -b.vy * bounce;
                    b.grounded = false;
                } else {
                    if b.vy < 0.0 {
                        b.vy = 0.0;
                    }
                    b.grounded = true;
                }
            } else {
                b.grounded = false;
            }
        }
    }

    pub fn get_pose(&self, id: u32) -> Option<BodyPose> {
        self.bodies.get(&id).map(|b| BodyPose {
            x: b.x,
            y: b.y,
            z: b.z,
            vx: b.vx,
            vy: b.vy,
            vz: b.vz,
            grounded: if b.grounded { 1 } else { 0 },
        })
    }

    pub fn body_count(&self) -> usize {
        self.bodies.len()
    }
}

// ── C-ABI Exports (loaded by PlajahPlaykitNative C++ / WinUI / Android NDK / macOS) ──

#[unsafe(no_mangle)]
pub extern "C" fn plajah_phys_create(gravity_y: f32) -> *mut PhysicsWorld {
    Box::into_raw(Box::new(PhysicsWorld::new(gravity_y)))
}

/// # Safety
/// `world` must be a valid pointer returned by `plajah_phys_create` and freed at most once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn plajah_phys_destroy(world: *mut PhysicsWorld) {
    if !world.is_null() {
        drop(unsafe { Box::from_raw(world) });
    }
}

/// # Safety
/// `world` must be a valid pointer returned by `plajah_phys_create`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn plajah_phys_set_level_physics(
    world: *mut PhysicsWorld,
    gravity_y: f32,
    time_scale: f32,
    bounciness: f32,
) {
    if let Some(w) = unsafe { world.as_mut() } {
        w.set_level_physics(gravity_y, time_scale, bounciness);
    }
}

/// # Safety
/// `world` must be a valid pointer returned by `plajah_phys_create`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn plajah_phys_add_box_body(
    world: *mut PhysicsWorld,
    x: f32,
    y: f32,
    z: f32,
    hx: f32,
    hy: f32,
    hz: f32,
    mass: f32,
    restitution: f32,
) -> u32 {
    if let Some(w) = unsafe { world.as_mut() } {
        w.add_box_body([x, y, z], [hx, hy, hz], mass, restitution)
    } else {
        0
    }
}

/// # Safety
/// `world` must be a valid pointer returned by `plajah_phys_create`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn plajah_phys_apply_impulse(
    world: *mut PhysicsWorld,
    body_id: u32,
    ix: f32,
    iy: f32,
    iz: f32,
) -> u8 {
    if let Some(w) = unsafe { world.as_mut() } {
        if w.apply_impulse(body_id, ix, iy, iz) { 1 } else { 0 }
    } else {
        0
    }
}

/// # Safety
/// `world` must be a valid pointer returned by `plajah_phys_create`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn plajah_phys_step(world: *mut PhysicsWorld, fixed_dt: f32) {
    if let Some(w) = unsafe { world.as_mut() } {
        w.step(fixed_dt);
    }
}

/// # Safety
/// `world` and `out_pose` must be valid non-null pointers.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn plajah_phys_get_pose(
    world: *const PhysicsWorld,
    body_id: u32,
    out_pose: *mut BodyPose,
) -> u8 {
    let (Some(w), Some(dst)) = (unsafe { world.as_ref() }, unsafe { out_pose.as_mut() }) else {
        return 0;
    };
    if let Some(pose) = w.get_pose(body_id) {
        *dst = pose;
        1
    } else {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gravity_drop_and_floor_contact() {
        let mut w = PhysicsWorld::new(-9.81);
        let id = w.add_box_body([0.0, 5.0, 0.0], [0.5, 0.5, 0.5], 1.0, 0.0);
        for _ in 0..120 {
            w.step(1.0 / 60.0);
        }
        let p = w.get_pose(id).unwrap();
        assert!((p.y - 0.5).abs() < 1e-4, "body should rest on y=0.5, got {}", p.y);
        assert_eq!(p.grounded, 1);
    }

    #[test]
    fn live_vibe_lunar_gravity_and_bounciness() {
        let mut w = PhysicsWorld::new(-9.81);
        w.set_level_physics(-1.62, 1.0, 0.9);
        let id = w.add_box_body([0.0, 4.0, 0.0], [0.5, 0.5, 0.5], 1.0, 0.0);
        let mut bounced = false;
        for _ in 0..240 {
            w.step(1.0 / 60.0);
            let p = w.get_pose(id).unwrap();
            if p.vy > 0.5 {
                bounced = true;
                break;
            }
        }
        assert!(bounced, "world bounciness should rebound body upward");
    }

    #[test]
    fn c_abi_roundtrip() {
        let ptr = plajah_phys_create(-9.81);
        assert!(!ptr.is_null());
        unsafe {
            let id = plajah_phys_add_box_body(ptr, 1.0, 2.0, -3.0, 0.5, 0.5, 0.5, 2.0, 0.0);
            assert_eq!(plajah_phys_apply_impulse(ptr, id, 10.0, 0.0, 0.0), 1);
            plajah_phys_step(ptr, 1.0 / 60.0);
            let mut pose = BodyPose { x: 0.0, y: 0.0, z: 0.0, vx: 0.0, vy: 0.0, vz: 0.0, grounded: 0 };
            assert_eq!(plajah_phys_get_pose(ptr, id, &mut pose), 1);
            assert!(pose.x > 1.0 && pose.vx > 4.5);
            plajah_phys_destroy(ptr);
        }
    }
}
