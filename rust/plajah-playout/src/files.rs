//! What has to be on the playout disk, what may leave it, and in which order. Only decides; `mover.rs` does it.
//! In doubt it keeps: clearing needs a schedule that is known and fresh, a file this server put there itself, and
//! a copy in storage that was seen again just before.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const HOUR: i64 = 3_600_000; const GB: f64 = 1e9;

/// storage.json in the channel folder.
#[derive(Clone, Debug, Deserialize)]
pub struct Rules {
    /// The folder on the playout disk that belongs to this channel. Nothing outside it is ever touched.
    pub disk: String,
    /// Bring a file in this long before it airs.
    #[serde(default = "d36")] pub ahead_hours: f64,
    /// Never clear what airs within this time.
    #[serde(default = "d168")] pub keep_hours: f64,
    /// Nor what aired less than this ago.
    #[serde(default = "d24")] pub after_hours: f64,
    /// The most this channel may use. 0: whatever the disk has.
    #[serde(default)] pub limit_gb: f64,
    /// Start clearing when this much of the limit is used.
    #[serde(default = "d80")] pub fill_percent: f64,
    /// Always leave this much of the disk free.
    #[serde(default = "d20")] pub leave_gb: f64,
    /// Ids that are always here: idents, booked adverts.
    #[serde(default)] pub always: Vec<String>,
    /// The most to read from storage, megabytes a second, unless it is urgent. 0: no limit.
    #[serde(default)] pub speed_mb: f64,
    /// Only ever true when somebody has written it: deleting is off until then.
    #[serde(default)] pub clear: bool,
}
fn d36() -> f64 { 36.0 } fn d168() -> f64 { 168.0 } fn d24() -> f64 { 24.0 } fn d80() -> f64 { 80.0 } fn d20() -> f64 { 20.0 }

/// A file on the playout disk, as far as we know it.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Kept { pub path: String, pub size: u64, /// Its fingerprint, and how storage described the original.
    pub sha256: String, pub tag: String, /// UTC ms: when it came, and when it last aired.
    pub came: i64, #[serde(default)] pub aired: i64 }

pub struct Facts<'a> {
    pub now: i64, /// (id, when it airs), any order.
    pub airs: &'a [(String, i64)], /// The schedule is known up to here, and was read at this time.
    pub known_until: i64, pub read_at: i64,
    pub asked: &'a [String], /// On the disk, put there by us.
    pub ours: &'a HashMap<String, Kept>, /// Ids whose file is there, whoever put it there.
    pub here: &'a HashSet<String>, /// Sizes in storage, where known.
    pub sizes: &'a HashMap<String, u64>,
    pub on_air: &'a HashSet<String>, /// Bytes our files take, unfinished ones too, and what the disk has left.
    pub used: u64, pub free: u64 }

#[derive(Debug, Default, PartialEq)]
pub struct Decision {
    /// To bring in, first one first, and when it airs (i64::MAX: no fixed time).
    pub fetch: Vec<(String, i64)>,
    /// Wanted, but there is no room, even after clearing what may go.
    pub no_room: Vec<(String, i64)>,
    /// May go, first one first, and why.
    pub clear: Vec<(String, &'static str)>,
    /// How many of those have to go now.
    pub due: usize,
    /// Why nothing may be cleared at all.
    pub hold: Option<&'static str>,
}

pub fn decide(r: &Rules, f: &Facts) -> Decision {
    let mut d = Decision::default(); let h = |x: f64| (x * HOUR as f64) as i64;
    let mut next: HashMap<&str, i64> = HashMap::new();
    for (id, at) in f.airs { if *at < f.now - 12 * HOUR { continue; } let e = next.entry(id).or_insert(*at); *e = (*e).min(*at); }
    // 1. What has to come: soonest first; what somebody asked for right behind what airs within the hour.
    let mut want: Vec<(String, i64, i64)> = vec![];
    for (id, at) in &next { if *at - f.now <= h(r.ahead_hours) { want.push((id.to_string(), *at, *at)); } }
    for id in f.asked { match want.iter_mut().find(|w| w.0 == *id) { Some(w) => w.2 = w.2.min(f.now + HOUR), None => want.push((id.clone(), next.get(id.as_str()).copied().unwrap_or(i64::MAX), f.now + HOUR)) } }
    for id in &r.always { if !want.iter().any(|w| w.0 == *id) { want.push((id.clone(), i64::MAX, f.now + 2 * HOUR)); } }
    want.retain(|w| !f.here.contains(&w.0)); want.sort_by(|a, b| a.2.cmp(&b.2).then_with(|| a.0.cmp(&b.0)));

    // 2. What may go. Longest until it airs again first (never, best of all), then the longest since it aired.
    let wanted: HashSet<&str> = want.iter().map(|w| w.0.as_str()).collect();
    if f.read_at < f.now - 6 * HOUR { d.hold = Some("the schedule has not been read for six hours"); }
    else if f.known_until < f.now + 12 * HOUR { d.hold = Some("the schedule is known for less than twelve hours"); }
    else {
        let mut may: Vec<(&String, &Kept, i64)> = f.ours.iter().filter(|(id, k)| {
            let soon = f.airs.iter().any(|(i, at)| i == *id && *at > f.now - h(r.after_hours.max(3.0)) && *at < f.now + h(r.keep_hours.max(1.0)));
            !soon && f.here.contains(*id) && !f.on_air.contains(*id) && !r.always.contains(*id) && !f.asked.contains(*id) && !wanted.contains(id.as_str())
                && k.aired.max(k.came) < f.now - h(r.after_hours)
        }).map(|(id, k)| (id, k, next.get(id.as_str()).copied().unwrap_or(i64::MAX))).collect();
        may.sort_by(|a, b| b.2.cmp(&a.2).then(a.1.aired.max(a.1.came).cmp(&b.1.aired.max(b.1.came))).then(a.0.cmp(b.0)));
        d.clear = may.iter().map(|(id, _, at)| ((*id).clone(), if *at == i64::MAX { "not in the schedule" } else { "airs again, but not soon" })).collect();
    }
    // 3. Room. `room` is what may still be written; clearing adds to it, in order, only as far as it is needed.
    let limit = if r.limit_gb > 0.0 { (r.limit_gb * GB) as i64 } else { f.used as i64 + f.free as i64 - (r.leave_gb * GB) as i64 }.max(0);
    let mut room = (limit - f.used as i64).min(f.free as i64 - (r.leave_gb * GB) as i64);
    let size = |id: &str| f.ours.get(id).map_or(0, |k| k.size as i64);
    let over = f.used as i64 - (limit as f64 * r.fill_percent.clamp(5.0, 100.0) / 100.0) as i64; let mut freed = 0;
    while freed < over && d.due < d.clear.len() { freed += size(&d.clear[d.due].0); d.due += 1; }
    if r.clear { room += freed; }
    for (id, at, _) in want {
        let need = f.sizes.get(&id).copied().unwrap_or(0) as i64;
        while r.clear && need > room && d.due < d.clear.len() { let s = size(&d.clear[d.due].0); room += s; d.due += 1; }
        if need > room { d.no_room.push((id, at)); } else { room -= need; d.fetch.push((id, at)); }
    }
    d
}

#[cfg(test)]
mod tests {
    use super::*;
    const T: i64 = 1_800_000_000_000;
    fn rules() -> Rules { serde_json::from_str(r#"{"disk":"X","limit_gb":100,"leave_gb":0}"#).unwrap() }
    struct S { airs: Vec<(String, i64)>, ours: HashMap<String, Kept>, here: HashSet<String>, sizes: HashMap<String, u64>, air: HashSet<String>, asked: Vec<String>, until: i64, read: i64 }
    fn s() -> S { S { airs: vec![], ours: HashMap::new(), here: HashSet::new(), sizes: HashMap::new(), air: HashSet::new(), asked: vec![], until: T + 200 * HOUR, read: T } }
    impl S {
        fn airs(mut self, id: &str, h: f64) -> Self { self.airs.push((id.into(), T + (h * HOUR as f64) as i64)); self.sizes.entry(id.into()).or_insert(10_000_000_000); self }
        fn has(mut self, id: &str, gb: u64, came_h: i64) -> Self { self.ours.insert(id.into(), Kept { size: gb * 1_000_000_000, came: T - came_h * HOUR, ..Default::default() }); self.here.insert(id.into()); self }
        fn go(&self, r: &Rules) -> Decision { decide(r, &Facts { now: T, airs: &self.airs, known_until: self.until, read_at: self.read, asked: &self.asked, ours: &self.ours, here: &self.here, sizes: &self.sizes, on_air: &self.air, used: self.ours.values().map(|k| k.size).sum(), free: 1_000_000_000_000 }) }
    }
    fn ids<X>(v: &[(String, X)]) -> Vec<&str> { v.iter().map(|x| x.0.as_str()).collect() }

    #[test] fn soonest_first_and_only_as_far_ahead_as_the_rule() {
        let mut x = s().airs("c", 30.0).airs("a", 2.0).airs("far", 60.0).airs("b", 10.0).airs("a", 40.0).has("here", 5, 1).airs("here", 1.0);
        assert_eq!(ids(&x.go(&rules()).fetch), ["a", "b", "c"]);
        x.asked = vec!["library".into()]; assert_eq!(ids(&x.go(&rules()).fetch), ["library", "a", "b", "c"]);
        // Asked for never goes before what airs within the hour. Already running counts as wanted.
        let mut x = s().airs("now", -0.2).airs("soon", 0.5); x.asked = vec!["library".into()]; assert_eq!(ids(&x.go(&rules()).fetch), ["now", "soon", "library"]);
    }
    #[test] fn clearing_is_off_until_it_is_written_down() { assert!(!rules().clear); assert_eq!(rules().keep_hours, 168.0); }
    #[test] fn what_may_go_and_in_which_order() {
        let mut r = rules(); r.always = vec!["ident".into()];
        let mut x = s().has("week", 10, 100).airs("week", 100.0).has("later", 10, 100).airs("later", 180.0).has("never-old", 10, 200).has("never-new", 10, 50).has("today", 10, 3).has("ident", 10, 500).has("air", 10, 500).has("aired", 10, 400).airs("aired", -5.0);
        x.air.insert("air".into());
        assert_eq!(ids(&x.go(&r).clear), ["never-old", "never-new", "later"]);
        // Somebody else's file is never ours to clear.
        x.here.insert("stranger".into()); assert!(!ids(&x.go(&r).clear).contains(&"stranger"));
        // Nor is anything cleared on a schedule that is old, or short.
        x.read = T - 7 * HOUR; let d = x.go(&r); assert!(d.clear.is_empty() && d.hold.is_some());
        x.read = T; x.until = T + 5 * HOUR; let d = x.go(&r); assert!(d.clear.is_empty() && d.hold.is_some());
    }
    #[test] fn only_as_much_goes_as_is_needed() {
        let mut r = rules(); let mut x = s(); for i in 0..9 { x = x.has(&format!("f{i}"), 10, 100 + i); }
        // 90 of 100 used, clearing starts at 80: one of them, the one longest here.
        let d = x.go(&r); assert_eq!((d.due, d.clear[0].0.as_str()), (1, "f8"));
        // A 40 GB film with 10 free. Off: it does not fit, and says so. On: just enough goes.
        x = x.airs("big", 5.0); x.sizes.insert("big".into(), 40_000_000_000);
        let d = x.go(&r); assert_eq!((ids(&d.no_room), d.fetch.len()), (vec!["big"], 0));
        r.clear = true; let d = x.go(&r); assert_eq!((ids(&d.fetch), d.no_room.len(), d.due), (vec!["big"], 0, 3));
        // The disk itself counts too, not just the limit.
        r.leave_gb = 995.0; let d = x.go(&r); assert_eq!(d.due, 4);
    }
    #[test] fn nothing_that_airs_soon_is_ever_cleared() {
        // Ten thousand random disks and schedules, with every pressure to clear.
        let mut n = 12345u64; let mut rnd = |m: u64| { n = n.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (n >> 33) % m };
        for _ in 0..10_000 {
            let mut r = rules(); r.clear = true; r.limit_gb = 1.0 + rnd(60) as f64; r.keep_hours = rnd(200) as f64; r.fill_percent = rnd(120) as f64; let mut x = s();
            for i in 0..12 { let id = format!("f{i}"); if rnd(2) == 0 { x = x.has(&id, 1 + rnd(20), rnd(400) as i64); } for _ in 0..rnd(3) { x = x.airs(&id, rnd(3000) as f64 / 10.0 - 30.0); } if rnd(9) == 0 { x.air.insert(id.clone()); } if rnd(9) == 0 { x.asked.push(id); } }
            let d = x.go(&r); assert!(d.due <= d.clear.len());
            for (id, _) in &d.clear {
                assert!(x.ours.contains_key(id) && !x.air.contains(id) && !x.asked.contains(id));
                assert!(!x.airs.iter().any(|(i, at)| i == id && *at > T - 24 * HOUR && (*at - T) < (r.keep_hours * HOUR as f64) as i64), "{id}");
            }
            for (id, _) in d.fetch.iter().chain(&d.no_room) { assert!(!x.here.contains(id)); }
        }
    }
}
