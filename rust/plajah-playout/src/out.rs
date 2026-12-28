//! One encoder of the live feed. It follows the same rundown as the players on the screen, but on the feed's own exact
//! clock: picture number n is always the same picture, whenever and by whichever encoder it is made. So a second
//! encoder can carry on for the first at any group of pictures, and a hiccup is made up for instead of being sent.
use crate::{air::{Air, Screen}, cc::{self, Titles}, cue::Watch, encode::*, engine::now, feed::*, folder::*, packets::*, rundown::{Rundown, Wall}, shared::*, loud::{gain, Guard, Meter}, plan::{Plan, Show}, sound::Mixer};
use serde_json::json;
use std::{collections::HashMap, path::Path, sync::Arc, sync::atomic::Ordering::{Relaxed, SeqCst}, time::Duration};
use windows::{core::Interface, Win32::{Foundation::HWND, System::Threading::*}};

pub struct Where { pub at: (i32, i32), /// There is no screen: this is where the control room looks.
    pub alone: bool, pub lab: bool, pub skip: fn(&str) -> bool }


pub fn run(dir: &Path, sh: &'static Shared, k: usize, w: Where) -> ! {
    let who = format!("feed{k}"); let s = OUT + k; let name = dir.to_string_lossy().to_lowercase(); let quit = |why: &str, code| -> ! { log(dir, &who, json!({"ev": "fault", "why": why, "front": false})); std::process::exit(code) };
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| work(dir, sh, k, s, &who, &name, w))); match r { Ok(Err(e)) => quit(&e, 6), _ => quit("encoder panicked", 7) }
}
fn work(dir: &Path, sh: &'static Shared, k: usize, slot: usize, who: &str, name: &str, w: Where) -> Result<(), String> {
    unsafe { let _ = SetPriorityClass(GetCurrentProcess(), ABOVE_NORMAL_PRIORITY_CLASS); }
    let e = |x: windows::core::Error| x.message().to_string(); let feed: Feed = read(&dir.join("outputs.json")).or_else(|_| read(&dir.join("outputs.last-good.json"))).unwrap_or_default(); let (ow, oh) = feed.size();
    let ring = Packets::open(name, k).map_err(e)?; let file = dir.join("rundown.json"); let stamp = || std::fs::metadata(&file).and_then(|m| m.modified()).ok(); let mut seen = stamp();
    let mut rd = rundown(&file).or_else(|_| rundown(&dir.join("rundown.last-good.json"))).unwrap_or(Rundown { rate: (60, 1), begins: 0, repeat: false, filler: None, items: vec![], breaks: vec![] });
    let mut ed = edits(dir).unwrap_or_default(); let mut turn = sh.get(EDITS); let beat = Beat::new(&rd, feed.fps); let (period, group) = (beat.secs(), beat.group);
    let mut air = Air::new(Screen { hwnd: HWND::default(), w: ow, h: oh, at: w.at, hz: 0.0, sound: Some(String::new()), front: None, told: true }, plan(rd.clone(), &ed).0); air.skip = w.skip; let mut cur: Plan = plan(rd.clone(), &ed).0; let step = beat.den / rd.rate.1; let (mut watch, mut titles, mut on, small) = (Watch::default(), Titles::default(), None::<Show>, feed.small()); let mut less: Vec<Option<Video>> = vec![];
    let levels = dir.join("loudness.json"); let heard_at = || std::fs::metadata(&levels).and_then(|m| m.modified()).ok(); let mut known = None; let (mut guard, mut meter, mut hour) = (Guard::new(-2.0), Meter::default(), Meter::default()); let mut hour_from = ticks();
    let learn = |air: &mut Air| if let Some(t) = feed.loud { air.levels = crate::measure::levels(&levels).into_iter().map(|(p, l)| (p, gain(l, t))).collect(); }; learn(&mut air);
    let mut wall = Wall::new(now(), utc()); let mut n = beat.picture_at(utc()); let began = n; let mut video: Option<(Video, usize)> = None; let mut sound = unsafe { Sound::new(192) }.map_err(e)?;
    let mut mixer = Mixer::default(); let mut pcm: Vec<[f32; 2]> = vec![]; let mut block = 0i64; let (mut going, mut drawn) = (false, false); let mut good: Notes = HashMap::new(); let (mut pics, mut snds): (Vec<Au>, Vec<Au>) = (vec![], vec![]);
    let picture = if w.alone { Shared::picture(name).ok() } else { None }; let (mut slow, mut peak, mut behind) = (0u64, 0f32, false);
    ring.word(CONFIG).store(feed.config(), SeqCst);
    loop {
        if sh.get(STOP) == 1 { std::process::exit(0); }
        // Not before it is due. Late is no trouble as long as we catch up: the sender is three seconds behind us.
        let due = beat.at(n); let late = loop { let d = wall.at(now(), utc()).0 - due; if d >= 0.0 { break d; } if let Some((v, _)) = &mut video { unsafe { v.drain(&mut pics) }.map_err(e)?; publish(&ring, PICTURE, &mut pics, &good, group); for (i, v) in less.iter_mut().enumerate() { if v.as_mut().is_some_and(|v| unsafe { v.drain(&mut pics) }.is_err()) { *v = None; } publish(&ring, SMALL + i as u8, &mut pics, &good, group); } } std::thread::sleep(Duration::from_secs_f64((-d).min(0.002))); };
        if late > 6.0 { let to = beat.picture_at(due + late); log(dir, who, json!({"ev": "fault", "why": "this computer could not keep up, going on from now", "ms": (late * 1e3) as i64, "front": false})); n = (to + group - 1) / group * group; pcm.clear(); going = false; continue; }
        if (late > 1.0) != behind { behind = late > 1.0; if behind { log(dir, who, json!({"ev": "slow", "ms": (late * 1e3) as i64, "front": false})); } }
        if sh.get(EDITS) != turn { turn = sh.get(EDITS); if let Ok(x) = edits(dir) { ed = x; cur = plan(rd.clone(), &ed).0; watch.again(); on = None; air.set(cur.clone()); } }
        air.tick(due, due)?; let ms = ticks();
        for mut v in air.events.drain(..) { v["front"] = json!(w.alone && sh.get(SOURCE) as usize == k && sh.get(HOLD) == 0); log(dir, who, v); }
        if air.jams >= 2 { return Err("decoders stopped answering, starting afresh".into()); }
        let Some(eng) = air.engine() else { if n - began > 5 * group { return Err("no graphics card to draw with".into()); } n += 1; continue };
        eng.tap.on.store(w.alone && sh.get(SOURCE) as usize == k && ms.saturating_sub(sh.get(WATCHED)) < 2000, Relaxed);
        let rgb = eng.picture(due, period, if late < 0.5 { 0.25 } else { 0.0 }).map_err(e)?;
        if eng.tap.fresh.swap(false, SeqCst) { if let (Some(p), Ok(b)) = (&picture, eng.tap.pic.try_lock()) { p.put_picture(&b); } }
        // Begin with a whole group, once what goes out is what should.
        let fine = air.good && !air.key().is_empty();
        if !going && n % group == 0 && (fine || n - began > 2 * group) { going = true; block = beat.block(n); pcm.clear(); }
        let (a, b) = (if !going || pcm.is_empty() && block * BLOCK as i64 >= beat.sample(n) { beat.sample(n) } else { block * BLOCK as i64 + pcm.len() as i64 }, beat.sample(n + 1));
        if b > a { let mut buf = vec![[0.0f32; 2]; (b - a) as usize]; let ahead = if feed.loud.is_some() { 240 } else { 0 }; /* what the guard keeps back */ mixer.mix(eng.heard(beat.begins as f64 / 1e3 + (a + ahead) as f64 / 48_000.0), 1.0, &mut buf); if ahead > 0 { guard.run(&mut buf); } meter.put(&buf); hour.put(&buf); peak = (peak * 0.9).max(buf.iter().flatten().fold(0.0f32, |m, v| m.max(v.abs())));
            if going { let skip = (block * BLOCK as i64 - a).max(0) as usize; pcm.extend(buf.iter().skip(if pcm.is_empty() { skip } else { 0 })); } }
        if going {
            let card = eng.gpu.device.as_raw() as usize; if video.as_ref().is_some_and(|v| v.1 != card) { return Err("the graphics card was reset, starting afresh".into()); }
            if video.is_none() { let v = unsafe { Video::new(&eng.gpu, (ow, oh), (ow, oh), (beat.num, beat.den), feed.kbps(), group) }.map_err(|x| format!("no encoder: {}", x.message()))?; log(dir, who, json!({"ev": "encoder", "name": v.name, "card": eng.card, "front": false})); ring.word(RUN).store(ms.max(1), SeqCst); video = Some((v, card));
                // A smaller size that cannot be made is left out. It must never cost the feed itself.
                less = small.iter().map(|(size, kbps)| match unsafe { Video::new(&eng.gpu, (ow, oh), *size, (beat.num, beat.den), *kbps, group) } { Ok(v) => { log(dir, who, json!({"ev": "encoder", "name": v.name, "height": size.1, "front": false})); Some(v) } Err(x) => { log(dir, who, json!({"ev": "fault", "why": format!("no encoder for {} lines: {}", size.1, x.message()), "front": false})); None } }).collect(); }
            if !drawn && n - began > 4 * group { drawn = true; let (d, at, f) = (dir.to_path_buf(), w.at, feed.clone()); let _ = std::thread::Builder::new().spawn(move || unsafe { let _ = standby(&d, at, &f, beat); }); }
            let f = n * step; let edge = watch.go(&cur, f).is_some(); let key = n % group == 0 || edge;
            let words = if feed.captions { if on.as_ref().is_none_or(|s| f >= s.to || f < s.since) { on = Some(cur.at(f)); } let s = on.as_ref().unwrap(); let k = s.key(); match &s.item { Some(i) if air.key() == k => titles.unit(n, 1.0 / period, &k, &i.path, i.captions.as_deref(), cur.rd.secs(i.start + f - s.from)), _ => titles.unit(n, 1.0 / period, "", "", None, 0.0) } } else { vec![] };
            if good.len() > 600 { good.retain(|k, _| *k > n - 300); } good.insert(n, (fine, Arc::new(words))); let v = &mut video.as_mut().unwrap().0; unsafe { v.put(&rgb, n, key, &mut pics) }.map_err(e)?;
            publish(&ring, PICTURE, &mut pics, &good, group); for (i, v) in less.iter_mut().enumerate() { if let Some(x) = v { if let Err(x) = unsafe { x.put(&rgb, n, key, &mut pics) } { log(dir, who, json!({"ev": "fault", "why": format!("the {} line picture stopped: {}", small[i].0 .1, x.message()), "front": false})); *v = None; } } publish(&ring, SMALL + i as u8, &mut pics, &good, group); }
            while pcm.len() >= BLOCK { let rest = pcm.split_off(BLOCK); unsafe { sound.put(&pcm, block, &mut snds) }.map_err(e)?; pcm = rest; block += 1; }
            for x in snds.drain(..) { ring.write(SOUND, 0, x.n, &x.data, None); }
        }
        let st = |f: usize, v: u64| sh.slot(slot, f).store(v, SeqCst);
        st(ITEM, if air.key().is_empty() { 0 } else { hash(air.key()) }); st(PULSE, n as u64); st(HEALS, air.heals); st(PEAK, peak.to_bits() as u64); st(LOUD, (meter.lately() as f32).to_bits() as u64); if ms - hour_from > 3_600_000 { hour_from = ms; hour = Meter::default(); } if n % 30 == 0 { if let (Some(l), true) = (hour.whole(), ms - hour_from > 60_000 || sh.slot(slot, LOUD_HOUR).load(SeqCst) == 0) { st(LOUD_HOUR, (l as f32).to_bits() as u64); } } st(GOOD, fine as u64); st(READY, (going && n - began > group) as u64); st(BEAT, ms);
        if w.lab { match sh.slot(slot, FAULT).swap(0, SeqCst) { 1 => crate::clip::HANG.store(true, SeqCst), 2 => eng.break_it(), 3 => std::process::abort(), 4 => std::thread::sleep(Duration::from_secs(60)), 5 => crate::clip::HANG.store(false, SeqCst), 7 => std::thread::sleep(Duration::from_millis(2500)), _ => {} } }
        if ms - slow > 1000 { slow = ms; let k = heard_at(); if k != known { known = k; learn(&mut air); } if let Some(e) = air.engine() { e.lean(&air.levels, 1.06); } if stamp() != seen { std::thread::sleep(Duration::from_millis(10)); seen = stamp(); match rundown(&file) { Ok(r) => { if Beat::new(&r, feed.fps) != beat { return Err("the channel's frame rate changed".into()); } rd = r; cur = plan(rd.clone(), &ed).0; watch.again(); on = None; air.set(cur.clone()); } Err(x) => log(dir, who, json!({"ev": "fault", "why": format!("new rundown refused, keeping the old one: {x}"), "front": false})) } } }
        n += 1;
    }
}
/// One group of a plain dark blue picture without sound, kept in a file: what is sent when no encoder has anything.
unsafe fn standby(dir: &Path, at: (i32, i32), feed: &Feed, beat: Beat) -> windows::core::Result<()> {
    use windows::Win32::{Graphics::{Direct3D11::*, Dxgi::Common::*}, System::Com::*}; let f = dir.join(format!("standby-{:016x}.json", feed.config())); if f.exists() { return Ok(()); }
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED); let (w, h) = feed.size(); let g = crate::clip::Gpu::on(crate::engine::card_at(at).as_ref())?;
    let d = D3D11_TEXTURE2D_DESC { Width: w, Height: h, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_B8G8R8A8_UNORM, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT, BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32, ..Default::default() };
    let (mut t, mut r) = (None, None); g.device.CreateTexture2D(&d, None, Some(&mut t))?; let t = t.unwrap(); g.device.CreateRenderTargetView(&t, None, Some(&mut r))?; g.ctx.ClearRenderTargetView(r.as_ref().unwrap(), &[0.02, 0.05, 0.16, 1.0]);
    let mut v = Video::new(&g, (w, h), (w, h), (beat.num, beat.den), feed.kbps(), beat.group)?; let mut s = Sound::new(192)?; let (mut p, mut a) = (vec![], vec![]);
    for n in 0..beat.group * 2 { v.put(&t, n, n % beat.group == 0, &mut p)?; } for _ in 0..200 { if p.len() as i64 >= beat.group { break; } std::thread::sleep(Duration::from_millis(5)); v.drain(&mut p)?; }
    for k in 0..8 { s.put(&[[0.0; 2]; BLOCK], k, &mut a)?; }
    if p.len() as i64 >= beat.group && p[0].key && a.len() > 4 { p.truncate(beat.group as usize); let mut small = vec![]; for (size, kbps) in feed.small() { let mut q = vec![]; if let Ok(mut v) = Video::new(&g, (w, h), size, (beat.num, beat.den), kbps, beat.group) { for n in 0..beat.group * 2 { v.put(&t, n, n % beat.group == 0, &mut q)?; } for _ in 0..200 { if q.len() as i64 >= beat.group { break; } std::thread::sleep(Duration::from_millis(5)); v.drain(&mut q)?; } q.truncate(beat.group as usize); } small.push(q); }
        // A receiver that shows captions expects the empty ones too.
        if feed.captions { let u = cc::unit(cc::NOTHING, (600.0 * beat.secs()).round() as usize, true); for x in p.iter_mut().chain(small.iter_mut().flatten()) { x.data = cc::into(&x.data, &u); } }
        let hex = |b: &[u8]| b.iter().map(|x| format!("{x:02x}")).collect::<String>(); let _ = put(&f, json!({"pictures": p.iter().map(|x| hex(&x.data)).collect::<Vec<_>>(), "small": small.iter().map(|q| q.iter().map(|x| hex(&x.data)).collect::<Vec<_>>()).collect::<Vec<_>>(), "sound": hex(&a[4].data)}).to_string().as_bytes()); } Ok(())
}
/// What is known about each picture before it is encoded: is it what it should be, and the captions that go with it.
type Notes = HashMap<i64, (bool, Arc<Vec<u8>>)>;
fn publish(r: &Packets, kind: u8, v: &mut Vec<Au>, good: &Notes, group: i64) { for x in v.drain(..) { let g = good.get(&x.n); let data = match g { Some((_, u)) if !u.is_empty() => cc::into(&x.data, u), _ => x.data }; r.write(kind, if x.key { KEY } else { 0 } | if g.is_some_and(|g| g.0) { FINE } else { 0 }, x.n, &data, (kind == PICTURE && x.key && x.n % group == 0).then_some(x.n / group)); } }
