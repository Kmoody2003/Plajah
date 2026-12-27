//! Step 0: Contact Report & Collapse Ranking.
//!
//! The physics core never synthesizes audio or draws particles itself: it emits
//! deterministic, flat `ContactEvent` records (`Hit`, `Scrape`, `Roll`, `Break`, `Crack`)
//! for the audio engine and particle system to consume.
//! During a heavy collapse with thousands of contacts, `rank_collapse_contacts` picks
//! the nearest and loudest `top_k` individual events and merges the rest into one rumble.

use crate::material::MaterialId;
use crate::math::Vec3;

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ContactKind {
    Hit = 0,
    Scrape = 1,
    Roll = 2,
    Break = 3,
    Crack = 4,
}

impl ContactKind {
    pub const fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Hit,
            1 => Self::Scrape,
            2 => Self::Roll,
            3 => Self::Break,
            _ => Self::Crack,
        }
    }
}

/// 64-byte C-ABI contact report record (16 f32 / u32 words) for zero-copy WASM reads.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ContactEvent {
    pub body_a: u32,
    pub body_b: u32,
    pub mat_a: MaterialId,
    pub mat_b: MaterialId,
    pub kind: u8,
    pub _pad: [u8; 3],
    pub point: [f32; 3],
    pub normal: [f32; 3],
    pub normal_impulse: f32,
    pub tangent_impulse: f32,
    pub relative_speed: f32,
    pub tangent_speed: f32,
    pub energy: f32,
    pub penetration: f32,
}

const _: () = assert!(core::mem::size_of::<ContactEvent>() == 64);

/// Aggregated rumble summary for contacts beyond the per-voice budget during a collapse.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RumbleSummary {
    pub count: u32,
    pub dominant_material: MaterialId,
    pub _pad: u16,
    pub total_energy: f32,
    pub peak_impulse: f32,
    pub centroid: [f32; 3],
}

pub struct RankedContacts {
    pub individual: Vec<ContactEvent>,
    pub rumble: RumbleSummary,
}

/// Rank contact events by acoustic/visual salience relative to `listener`:
/// top `max_individual` are kept one-by-one, and the rest merge into `RumbleSummary`.
pub fn rank_collapse_contacts(
    events: &[ContactEvent],
    listener: Vec3,
    max_individual: usize,
) -> RankedContacts {
    if events.is_empty() {
        return RankedContacts { individual: Vec::new(), rumble: RumbleSummary::default() };
    }

    let mut scored: Vec<(f32, usize)> = Vec::with_capacity(events.len());
    for (idx, ev) in events.iter().enumerate() {
        let dx = ev.point[0] - listener.x;
        let dy = ev.point[1] - listener.y;
        let dz = ev.point[2] - listener.z;
        let dist_sq = dx * dx + dy * dy + dz * dz;
        let prominence = match ContactKind::from_u8(ev.kind) {
            ContactKind::Break => 1.6,
            ContactKind::Hit => 1.2,
            ContactKind::Crack => 1.0,
            ContactKind::Scrape => 0.85,
            ContactKind::Roll => 0.65,
        };
        let score = (ev.energy * prominence) / (1.0 + 0.12 * dist_sq);
        scored.push((score, idx));
    }

    // Deterministic descending order by score, tie-broken by canonical (body_a, body_b, idx).
    scored.sort_by(|a, b| {
        b.0.total_cmp(&a.0)
            .then_with(|| events[a.1].body_a.cmp(&events[b.1].body_a))
            .then_with(|| events[a.1].body_b.cmp(&events[b.1].body_b))
            .then_with(|| a.1.cmp(&b.1))
    });

    let take = max_individual.min(scored.len());
    let mut individual = Vec::with_capacity(take);
    for &(_, idx) in &scored[..take] {
        individual.push(events[idx]);
    }

    let mut rumble = RumbleSummary::default();
    if scored.len() > take {
        let mut wx = 0.0f32;
        let mut wy = 0.0f32;
        let mut wz = 0.0f32;
        let mut w_sum = 0.0f32;
        let mut mat_energy = [0.0f32; 32];
        for &(_, idx) in &scored[take..] {
            let ev = &events[idx];
            rumble.count += 1;
            rumble.total_energy += ev.energy;
            if ev.normal_impulse > rumble.peak_impulse {
                rumble.peak_impulse = ev.normal_impulse;
            }
            let w = ev.energy.max(1e-4);
            wx += ev.point[0] * w;
            wy += ev.point[1] * w;
            wz += ev.point[2] * w;
            w_sum += w;
            let ma = (ev.mat_a as usize).min(31);
            mat_energy[ma] += ev.energy;
        }
        if w_sum > 0.0 {
            rumble.centroid = [wx / w_sum, wy / w_sum, wz / w_sum];
        }
        let mut best_m = 0usize;
        let mut best_e = -1.0f32;
        for (m, &e) in mat_energy.iter().enumerate() {
            if e > best_e {
                best_e = e;
                best_m = m;
            }
        }
        rumble.dominant_material = best_m as MaterialId;
    }

    RankedContacts { individual, rumble }
}
