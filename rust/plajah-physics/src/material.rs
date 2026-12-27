//! Step 0: Unified Material Record.
//!
//! One record for mechanics, particles, sound, and look linkage so every surface
//! looks, behaves, breaks, emits debris, and rings like the same material.
//! Constants here are mirrored identically in `playkit/physics/core/materials.ts`.

pub type MaterialId = u16;

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FailureMode {
    Bend = 0,
    Shatter = 1,
    Splinter = 2,
    Crumble = 3,
    Tear = 4,
}

impl FailureMode {
    pub const fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Bend,
            1 => Self::Shatter,
            2 => Self::Splinter,
            3 => Self::Crumble,
            _ => Self::Tear,
        }
    }
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ParticleCue {
    None = 0,
    Spark = 1,
    Dust = 2,
    Chip = 3,
    Splinter = 4,
    Spray = 5,
    Smoke = 6,
}

impl ParticleCue {
    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::Spark,
            2 => Self::Dust,
            3 => Self::Chip,
            4 => Self::Splinter,
            5 => Self::Spray,
            6 => Self::Smoke,
            _ => Self::None,
        }
    }
}

/// Maps directly to `rust/plajah-audio/src/modal.rs` Material enum.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModalMaterialKind {
    Bronze = 0,
    Glass = 1,
    Iron = 2,
    Wood = 3,
    Skin = 4,
    Air = 5,
}

impl ModalMaterialKind {
    pub const fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Bronze,
            1 => Self::Glass,
            2 => Self::Iron,
            3 => Self::Wood,
            4 => Self::Skin,
            _ => Self::Air,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MaterialRecord {
    pub id: MaterialId,
    // Mechanics
    /// Density in kg/m^3.
    pub density: f32,
    /// Relative stiffness (GPa; steel ~200, concrete ~30, oak ~12, rubber ~0.05).
    pub stiffness: f32,
    /// Coulomb friction coefficient (0..2).
    pub friction: f32,
    /// Restitution / bounce coefficient (0..1).
    pub restitution: f32,
    /// Impulse threshold (N*s per m^2) where permanent denting / cracking begins.
    pub yield_strength: f32,
    /// Bond fracture impulse capacity (N*s per m^2) before snapping cleanly.
    pub fracture_strength: f32,
    pub failure_mode: FailureMode,
    // Particles
    pub particle_on_hit: ParticleCue,
    pub particle_on_scrape: ParticleCue,
    pub particle_on_burn: ParticleCue,
    /// Particle emission multiplier (0..2).
    pub particle_intensity: f32,
    /// Packed 0xRRGGBB tint for chips/dust/sparks.
    pub particle_tint_rgb: u32,
    // Sound
    pub modal_material: ModalMaterialKind,
    /// Modal ring decay time in seconds.
    pub ring_decay: f32,
    /// Pitch multiplier relative to size-derived fundamental.
    pub pitch_scale: f32,
    /// Surface scrape graininess (0 = glassy smooth, 1 = coarse masonry).
    pub scrape_roughness: f32,
    /// Acoustic absorption fraction (0..1).
    pub sound_absorption: f32,
    /// Acoustic reflection fraction (0..1).
    pub sound_reflection: f32,
    /// Acoustic transmission through a unit slab (0 = solid barrier, 1 = transparent).
    pub sound_transmission: f32,
}

// Built-in stable MaterialId constants (must match playkit/physics/core/materials.ts).
pub const MAT_STONE: MaterialId = 0;
pub const MAT_STEEL: MaterialId = 1;
pub const MAT_ALUMINIUM: MaterialId = 2;
pub const MAT_GLASS: MaterialId = 3;
pub const MAT_BRICK: MaterialId = 4;
pub const MAT_CONCRETE: MaterialId = 5;
pub const MAT_ASPHALT: MaterialId = 6;
pub const MAT_OAK: MaterialId = 7;
pub const MAT_WOOD: MaterialId = 8;
pub const MAT_LIMESTONE: MaterialId = 9;
pub const MAT_STUCCO: MaterialId = 10;
pub const MAT_SLATE: MaterialId = 11;
pub const MAT_RUBBER: MaterialId = 12;
pub const MAT_SKIN: MaterialId = 13;
pub const MAT_CLOTH: MaterialId = 14;
pub const MAT_WATER: MaterialId = 15;
pub const MAT_ICE: MaterialId = 16;
pub const MAT_GRASS: MaterialId = 17;
pub const MAT_MUD: MaterialId = 18;
pub const MAT_BRONZE: MaterialId = 19;

pub const BUILTIN_MATERIAL_COUNT: usize = 20;

pub const BUILTIN_MATERIALS: [MaterialRecord; BUILTIN_MATERIAL_COUNT] = [
    // 0: stone
    MaterialRecord {
        id: MAT_STONE, density: 2450.0, stiffness: 45.0, friction: 0.72, restitution: 0.14,
        yield_strength: 1800.0, fracture_strength: 5200.0, failure_mode: FailureMode::Crumble,
        particle_on_hit: ParticleCue::Chip, particle_on_scrape: ParticleCue::Dust, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 0.9, particle_tint_rgb: 0x9B978E,
        modal_material: ModalMaterialKind::Iron, ring_decay: 0.18, pitch_scale: 0.82, scrape_roughness: 0.82,
        sound_absorption: 0.08, sound_reflection: 0.86, sound_transmission: 0.06,
    },
    // 1: steel
    MaterialRecord {
        id: MAT_STEEL, density: 7850.0, stiffness: 205.0, friction: 0.48, restitution: 0.28,
        yield_strength: 6500.0, fracture_strength: 24000.0, failure_mode: FailureMode::Bend,
        particle_on_hit: ParticleCue::Spark, particle_on_scrape: ParticleCue::Spark, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.25, particle_tint_rgb: 0xFFBB55,
        modal_material: ModalMaterialKind::Iron, ring_decay: 0.85, pitch_scale: 1.18, scrape_roughness: 0.45,
        sound_absorption: 0.04, sound_reflection: 0.92, sound_transmission: 0.04,
    },
    // 2: aluminium
    MaterialRecord {
        id: MAT_ALUMINIUM, density: 2700.0, stiffness: 70.0, friction: 0.45, restitution: 0.30,
        yield_strength: 3600.0, fracture_strength: 14000.0, failure_mode: FailureMode::Bend,
        particle_on_hit: ParticleCue::Spark, particle_on_scrape: ParticleCue::Chip, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.0, particle_tint_rgb: 0xD8E2EC,
        modal_material: ModalMaterialKind::Iron, ring_decay: 0.72, pitch_scale: 1.38, scrape_roughness: 0.35,
        sound_absorption: 0.05, sound_reflection: 0.89, sound_transmission: 0.06,
    },
    // 3: glass
    MaterialRecord {
        id: MAT_GLASS, density: 2500.0, stiffness: 72.0, friction: 0.32, restitution: 0.22,
        yield_strength: 220.0, fracture_strength: 520.0, failure_mode: FailureMode::Shatter,
        particle_on_hit: ParticleCue::Chip, particle_on_scrape: ParticleCue::Chip, particle_on_burn: ParticleCue::None,
        particle_intensity: 1.5, particle_tint_rgb: 0xCCE8F4,
        modal_material: ModalMaterialKind::Glass, ring_decay: 0.95, pitch_scale: 1.65, scrape_roughness: 0.12,
        sound_absorption: 0.06, sound_reflection: 0.72, sound_transmission: 0.22,
    },
    // 4: brick
    MaterialRecord {
        id: MAT_BRICK, density: 1920.0, stiffness: 18.0, friction: 0.78, restitution: 0.12,
        yield_strength: 950.0, fracture_strength: 2800.0, failure_mode: FailureMode::Crumble,
        particle_on_hit: ParticleCue::Dust, particle_on_scrape: ParticleCue::Dust, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.2, particle_tint_rgb: 0xA85840,
        modal_material: ModalMaterialKind::Iron, ring_decay: 0.14, pitch_scale: 0.92, scrape_roughness: 0.90,
        sound_absorption: 0.12, sound_reflection: 0.78, sound_transmission: 0.10,
    },
    // 5: concrete
    MaterialRecord {
        id: MAT_CONCRETE, density: 2400.0, stiffness: 32.0, friction: 0.76, restitution: 0.12,
        yield_strength: 1600.0, fracture_strength: 4800.0, failure_mode: FailureMode::Crumble,
        particle_on_hit: ParticleCue::Dust, particle_on_scrape: ParticleCue::Dust, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.15, particle_tint_rgb: 0xB2B0A8,
        modal_material: ModalMaterialKind::Iron, ring_decay: 0.16, pitch_scale: 0.76, scrape_roughness: 0.85,
        sound_absorption: 0.09, sound_reflection: 0.85, sound_transmission: 0.06,
    },
    // 6: asphalt
    MaterialRecord {
        id: MAT_ASPHALT, density: 2320.0, stiffness: 14.0, friction: 0.88, restitution: 0.10,
        yield_strength: 1200.0, fracture_strength: 3400.0, failure_mode: FailureMode::Crumble,
        particle_on_hit: ParticleCue::Chip, particle_on_scrape: ParticleCue::Spark, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 0.95, particle_tint_rgb: 0x3D3E42,
        modal_material: ModalMaterialKind::Iron, ring_decay: 0.11, pitch_scale: 0.70, scrape_roughness: 0.92,
        sound_absorption: 0.16, sound_reflection: 0.78, sound_transmission: 0.06,
    },
    // 7: oak
    MaterialRecord {
        id: MAT_OAK, density: 740.0, stiffness: 12.5, friction: 0.62, restitution: 0.24,
        yield_strength: 1100.0, fracture_strength: 3200.0, failure_mode: FailureMode::Splinter,
        particle_on_hit: ParticleCue::Splinter, particle_on_scrape: ParticleCue::Dust, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.1, particle_tint_rgb: 0x8F6741,
        modal_material: ModalMaterialKind::Wood, ring_decay: 0.28, pitch_scale: 1.0, scrape_roughness: 0.60,
        sound_absorption: 0.18, sound_reflection: 0.64, sound_transmission: 0.18,
    },
    // 8: wood
    MaterialRecord {
        id: MAT_WOOD, density: 580.0, stiffness: 9.5, friction: 0.65, restitution: 0.22,
        yield_strength: 750.0, fracture_strength: 2100.0, failure_mode: FailureMode::Splinter,
        particle_on_hit: ParticleCue::Splinter, particle_on_scrape: ParticleCue::Dust, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.15, particle_tint_rgb: 0xA67B52,
        modal_material: ModalMaterialKind::Wood, ring_decay: 0.24, pitch_scale: 1.06, scrape_roughness: 0.68,
        sound_absorption: 0.22, sound_reflection: 0.56, sound_transmission: 0.22,
    },
    // 9: limestone
    MaterialRecord {
        id: MAT_LIMESTONE, density: 2300.0, stiffness: 36.0, friction: 0.74, restitution: 0.14,
        yield_strength: 1450.0, fracture_strength: 4200.0, failure_mode: FailureMode::Crumble,
        particle_on_hit: ParticleCue::Dust, particle_on_scrape: ParticleCue::Dust, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.05, particle_tint_rgb: 0xD2C8B4,
        modal_material: ModalMaterialKind::Iron, ring_decay: 0.19, pitch_scale: 0.85, scrape_roughness: 0.78,
        sound_absorption: 0.10, sound_reflection: 0.83, sound_transmission: 0.07,
    },
    // 10: stucco
    MaterialRecord {
        id: MAT_STUCCO, density: 1750.0, stiffness: 12.0, friction: 0.75, restitution: 0.10,
        yield_strength: 520.0, fracture_strength: 1450.0, failure_mode: FailureMode::Crumble,
        particle_on_hit: ParticleCue::Dust, particle_on_scrape: ParticleCue::Dust, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.35, particle_tint_rgb: 0xDDD4C4,
        modal_material: ModalMaterialKind::Wood, ring_decay: 0.12, pitch_scale: 0.88, scrape_roughness: 0.88,
        sound_absorption: 0.18, sound_reflection: 0.66, sound_transmission: 0.16,
    },
    // 11: slate
    MaterialRecord {
        id: MAT_SLATE, density: 2720.0, stiffness: 55.0, friction: 0.64, restitution: 0.18,
        yield_strength: 900.0, fracture_strength: 2400.0, failure_mode: FailureMode::Shatter,
        particle_on_hit: ParticleCue::Chip, particle_on_scrape: ParticleCue::Dust, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.15, particle_tint_rgb: 0x4E5660,
        modal_material: ModalMaterialKind::Glass, ring_decay: 0.34, pitch_scale: 1.24, scrape_roughness: 0.62,
        sound_absorption: 0.07, sound_reflection: 0.85, sound_transmission: 0.08,
    },
    // 12: rubber
    MaterialRecord {
        id: MAT_RUBBER, density: 1150.0, stiffness: 0.08, friction: 1.05, restitution: 0.52,
        yield_strength: 1400.0, fracture_strength: 4500.0, failure_mode: FailureMode::Tear,
        particle_on_hit: ParticleCue::Dust, particle_on_scrape: ParticleCue::Smoke, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 0.85, particle_tint_rgb: 0x24262A,
        modal_material: ModalMaterialKind::Skin, ring_decay: 0.09, pitch_scale: 0.58, scrape_roughness: 0.72,
        sound_absorption: 0.45, sound_reflection: 0.35, sound_transmission: 0.20,
    },
    // 13: skin
    MaterialRecord {
        id: MAT_SKIN, density: 1050.0, stiffness: 0.02, friction: 0.58, restitution: 0.15,
        yield_strength: 600.0, fracture_strength: 1800.0, failure_mode: FailureMode::Tear,
        particle_on_hit: ParticleCue::None, particle_on_scrape: ParticleCue::None, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 0.0, particle_tint_rgb: 0xD2A084,
        modal_material: ModalMaterialKind::Skin, ring_decay: 0.08, pitch_scale: 0.62, scrape_roughness: 0.30,
        sound_absorption: 0.55, sound_reflection: 0.20, sound_transmission: 0.25,
    },
    // 14: cloth
    MaterialRecord {
        id: MAT_CLOTH, density: 350.0, stiffness: 0.05, friction: 0.68, restitution: 0.05,
        yield_strength: 260.0, fracture_strength: 700.0, failure_mode: FailureMode::Tear,
        particle_on_hit: ParticleCue::Dust, particle_on_scrape: ParticleCue::None, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 0.4, particle_tint_rgb: 0xC8C0B2,
        modal_material: ModalMaterialKind::Air, ring_decay: 0.05, pitch_scale: 0.50, scrape_roughness: 0.40,
        sound_absorption: 0.68, sound_reflection: 0.08, sound_transmission: 0.24,
    },
    // 15: water
    MaterialRecord {
        id: MAT_WATER, density: 1000.0, stiffness: 2.2, friction: 0.05, restitution: 0.0,
        yield_strength: 10.0, fracture_strength: 20.0, failure_mode: FailureMode::Tear,
        particle_on_hit: ParticleCue::Spray, particle_on_scrape: ParticleCue::Spray, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.6, particle_tint_rgb: 0x9CD0E8,
        modal_material: ModalMaterialKind::Air, ring_decay: 0.22, pitch_scale: 0.75, scrape_roughness: 0.10,
        sound_absorption: 0.05, sound_reflection: 0.80, sound_transmission: 0.15,
    },
    // 16: ice
    MaterialRecord {
        id: MAT_ICE, density: 917.0, stiffness: 9.0, friction: 0.06, restitution: 0.18,
        yield_strength: 380.0, fracture_strength: 950.0, failure_mode: FailureMode::Shatter,
        particle_on_hit: ParticleCue::Chip, particle_on_scrape: ParticleCue::Spray, particle_on_burn: ParticleCue::Spray,
        particle_intensity: 1.35, particle_tint_rgb: 0xDCEFFA,
        modal_material: ModalMaterialKind::Glass, ring_decay: 0.55, pitch_scale: 1.45, scrape_roughness: 0.15,
        sound_absorption: 0.08, sound_reflection: 0.78, sound_transmission: 0.14,
    },
    // 17: grass
    MaterialRecord {
        id: MAT_GRASS, density: 1350.0, stiffness: 0.4, friction: 0.78, restitution: 0.08,
        yield_strength: 320.0, fracture_strength: 800.0, failure_mode: FailureMode::Crumble,
        particle_on_hit: ParticleCue::Dust, particle_on_scrape: ParticleCue::Dust, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 0.8, particle_tint_rgb: 0x5A7A3C,
        modal_material: ModalMaterialKind::Skin, ring_decay: 0.06, pitch_scale: 0.52, scrape_roughness: 0.75,
        sound_absorption: 0.62, sound_reflection: 0.22, sound_transmission: 0.16,
    },
    // 18: mud
    MaterialRecord {
        id: MAT_MUD, density: 1650.0, stiffness: 0.15, friction: 0.52, restitution: 0.02,
        yield_strength: 120.0, fracture_strength: 300.0, failure_mode: FailureMode::Crumble,
        particle_on_hit: ParticleCue::Spray, particle_on_scrape: ParticleCue::Spray, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.1, particle_tint_rgb: 0x5C4430,
        modal_material: ModalMaterialKind::Skin, ring_decay: 0.05, pitch_scale: 0.42, scrape_roughness: 0.55,
        sound_absorption: 0.65, sound_reflection: 0.20, sound_transmission: 0.15,
    },
    // 19: bronze
    MaterialRecord {
        id: MAT_BRONZE, density: 8800.0, stiffness: 115.0, friction: 0.44, restitution: 0.30,
        yield_strength: 5200.0, fracture_strength: 19000.0, failure_mode: FailureMode::Bend,
        particle_on_hit: ParticleCue::Spark, particle_on_scrape: ParticleCue::Spark, particle_on_burn: ParticleCue::Smoke,
        particle_intensity: 1.1, particle_tint_rgb: 0xD8A24A,
        modal_material: ModalMaterialKind::Bronze, ring_decay: 1.45, pitch_scale: 1.05, scrape_roughness: 0.38,
        sound_absorption: 0.03, sound_reflection: 0.93, sound_transmission: 0.04,
    },
];

pub struct MaterialTable {
    records: Vec<MaterialRecord>,
}

impl Default for MaterialTable {
    fn default() -> Self {
        Self::new()
    }
}

impl MaterialTable {
    pub fn new() -> Self {
        Self { records: BUILTIN_MATERIALS.to_vec() }
    }

    #[inline(always)]
    pub fn get(&self, id: MaterialId) -> &MaterialRecord {
        let idx = id as usize;
        if idx < self.records.len() {
            &self.records[idx]
        } else {
            &self.records[MAT_STONE as usize]
        }
    }

    /// Register or update a material record; returns its stable MaterialId.
    pub fn register(&mut self, mut rec: MaterialRecord) -> MaterialId {
        let idx = rec.id as usize;
        if idx < self.records.len() {
            self.records[idx] = rec;
            rec.id
        } else {
            let new_id = self.records.len() as MaterialId;
            rec.id = new_id;
            self.records.push(rec);
            new_id
        }
    }

    pub fn len(&self) -> usize {
        self.records.len()
    }

    /// Combine Coulomb friction for a contact pair (geometric mean).
    #[inline(always)]
    pub fn combine_friction(mu_a: f32, mu_b: f32) -> f32 {
        (mu_a.max(0.0) * mu_b.max(0.0)).sqrt()
    }

    /// Combine restitution for a contact pair (max, matching Playkit runtime).
    #[inline(always)]
    pub fn combine_restitution(e_a: f32, e_b: f32) -> f32 {
        e_a.max(e_b).clamp(0.0, 1.0)
    }
}
