/* Era Clash netplay: rollback online duels.
 *
 * Both players run the same fight. Every 1/60 s frame each side samples its own pad and sends it (with the last unacknowledged frames,
 * so a lost packet costs nothing) over an unordered, unreliable WebRTC channel. Inputs are applied `delay` frames late; when the
 * opponent's input for a frame hasn't arrived, the game predicts it (they keep doing what they did) and runs on. When the real input
 * arrives and differs, the game restores its snapshot of that frame and re-simulates to now, silently, inside one display frame.
 *
 * What makes that possible: a fixed 60 Hz tick (the offline game runs on variable frame time), a seeded random number generator during
 * every tick (both sides roll the same weather, relics and crits), snapshots of the whole fight state, and sound, HUD and effects
 * that stay quiet while re-simulating. Every 30 confirmed frames both sides compare a checksum; if they ever differ (two browsers doing
 * float maths differently), the host sends its state and the guest adopts it.
 *
 * Connecting: from Plajah, Quick Match or a 6-letter room code through Plajah Realtime (the frame does the signed-in calls; see
 * components/games/eraClashNet.ts), with TURN relays so strict networks still connect, and the room's relay as a last-resort path.
 * Outside Plajah the manual invite/reply codes still work.
 *
 * Loaded after the game's own script: it reads and wraps the game's globals (game, net, sfx, startMatch…).
 */
(function(){
  "use strict";
  var TICK = 1 / 60;
  var MAX_ROLLBACK = 10;          /* frames we may run ahead of the opponent's last known input */
  var SUM_EVERY = 30;
  var REAL_RANDOM = Math.random;
  var KEYS = Object.keys(blankInput());
  var SKIP_GAME = { particles: 1, lastTs: 1, paused: 1, screen: 1, mode: 1, attract: 1, attractT: 1, attractP1: 1, attractP2: 1, difficulty: 1, hitFlashes: 1 };
  var LIVE_KEYS = { drops: 1, splashes: 1 };    /* weather display arrays: kept live, never rolled back */

  /* ---------- static data: shared by reference in snapshots, sent by name in a resync ---------- */
  var STATIC = new WeakSet(), STATIC_ID = new WeakMap(), ID_STATIC = {};
  function markStatic(o, path){
    if (!o || typeof o !== "object" || STATIC.has(o)) return;
    var proto = Object.getPrototypeOf(o);
    if (proto !== Object.prototype && proto !== Array.prototype && proto !== null) return;
    STATIC.add(o); STATIC_ID.set(o, path); ID_STATIC[path] = o;
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) markStatic(o[k], path + "." + k);
  }
  [["FIGHTERS", typeof FIGHTERS !== "undefined" && FIGHTERS], ["MOVES", typeof MOVES !== "undefined" && MOVES], ["STYLES", typeof STYLES !== "undefined" && STYLES],
   ["SIG_STYLES", typeof SIG_STYLES !== "undefined" && SIG_STYLES], ["DIFFS", typeof DIFFS !== "undefined" && DIFFS], ["RELIC_TYPES", typeof RELIC_TYPES !== "undefined" && RELIC_TYPES],
   ["WEATHER", typeof WEATHER !== "undefined" && WEATHER], ["STAGES", typeof STAGES !== "undefined" && STAGES], ["CINE_SHOTS", typeof CINE_SHOTS !== "undefined" && CINE_SHOTS]]
    .forEach(function(p){ if (p[1]) markStatic(p[1], p[0]); });

  function isPlain(o){ var p = Object.getPrototypeOf(o); return p === Object.prototype || p === Array.prototype || p === null; }
  function clone(v, memo){
    if (v === null || typeof v !== "object") return v;
    if (STATIC.has(v) || !isPlain(v)) return v;
    var m = memo.get(v); if (m) return m;
    var out = Array.isArray(v) ? new Array(v.length) : {};
    memo.set(v, out);
    if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) out[i] = clone(v[i], memo); }
    else for (var k in v) { if (!Object.prototype.hasOwnProperty.call(v, k)) continue; out[k] = LIVE_KEYS[k] ? v[k] : clone(v[k], memo); }
    return out;
  }

  /* ---------- seeded random (mulberry32); its state is part of every snapshot ---------- */
  var rngState = 1;
  function seeded(){ rngState = (rngState + 0x6D2B79F5) | 0; var t = rngState; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  function withSeeded(fn){ var prev = Math.random; Math.random = seeded; try { return fn(); } finally { Math.random = prev; } }

  /* ---------- snapshots ---------- */
  function snapshot(){
    var memo = new Map(), g = {};
    for (var k in game) if (!SKIP_GAME[k]) g[k] = clone(game[k], memo);
    return { g: g, rng: rngState, W: WORLD_W };
  }
  function restore(s){
    var memo = new Map(), liveWx = game.wx;
    for (var k in game) if (!SKIP_GAME[k] && !(k in s.g)) delete game[k];
    for (var k2 in s.g) game[k2] = clone(s.g[k2], memo);
    if (game.wx && liveWx){ game.wx.drops = liveWx.drops; game.wx.splashes = liveWx.splashes; }
    rngState = s.rng; WORLD_W = s.W;
  }
  /* a snapshot as JSON (for a resync): shared objects (fighters point at each other) by id, static data by name, display arrays dropped */
  function serialize(snap){
    var ids = new Map(), n = 0;
    function enc(v, k){
      if (LIVE_KEYS[k]) return undefined;
      if (typeof v === "number") return isFinite(v) ? v : { $n: String(v) };
      if (v === null || typeof v !== "object") return v;
      if (STATIC.has(v)) return { $s: STATIC_ID.get(v) };
      if (!isPlain(v)) return undefined;
      if (ids.has(v)) return { $r: ids.get(v) };
      var id = n++; ids.set(v, id);
      if (Array.isArray(v)) return { $a: id, v: v.map(function(x){ var e = enc(x, ""); return e === undefined ? null : e; }) };
      var o = { $o: id };
      for (var key in v) if (Object.prototype.hasOwnProperty.call(v, key)){ var e2 = enc(v[key], key); if (e2 !== undefined) o[key] = e2; }
      return o;
    }
    return JSON.stringify(enc(snap, ""));
  }
  function deserialize(str){
    var byId = {};
    function dec(v){
      if (v === null || typeof v !== "object") return v;
      if ("$s" in v) return ID_STATIC[v.$s];
      if ("$n" in v) return Number(v.$n);
      if ("$r" in v) return byId[v.$r];
      if ("$a" in v){ var a = []; byId[v.$a] = a; for (var i = 0; i < v.v.length; i++) a.push(dec(v.v[i])); return a; }
      var o = {}; byId[v.$o] = o;
      for (var k in v) if (k !== "$o") o[k] = dec(v[k]);
      return o;
    }
    var s = dec(JSON.parse(str));
    if (s.g.wx){ s.g.wx.drops = []; s.g.wx.splashes = []; }
    return s;
  }
  function checksum(g){
    var h = 2166136261;
    function mix(n){ h = Math.imul(h ^ (n | 0), 16777619); }
    function str(t){ t = String(t || ""); for (var i = 0; i < t.length; i++) mix(t.charCodeAt(i)); }
    [g.p1, g.p2].forEach(function(f){ if (!f) return; mix(Math.round(f.x * 4)); mix(Math.round(f.y * 4)); mix(Math.round(f.hp * 10)); mix(Math.round(f.meter * 10)); str(f.state); str(f.move); mix(f.roundsWon); });
    mix(Math.round((g.timer || 0) * 60)); mix(g.round); str(g.phase);
    return h >>> 0;
  }

  /* ---------- effects while re-simulating ----------
     Every sound, spark and call-out is logged by the frame it belongs to. A re-simulated frame stays quiet about what was already
     heard, but a blow that only came to light in the correction (the opponent's punch, usually) still gets its sound and its sparks. */
  var RESIM = false, DUST = null, FRAME = 0, LOG = {}, LATE = { sfx: 1, legacySfx: 1, announce: 1, toast: 1, rumbleSlot: 1, crowdRoar: 1, spawnParticles: 1, spawnHitFx: 1, spawnSparks: 1 };
  function heard(id){
    for (var g = FRAME - 5; g <= FRAME + 5; g++) if (LOG[g] && LOG[g][id]) return true;
    return false;
  }
  function note(id){ (LOG[FRAME] || (LOG[FRAME] = {}))[id] = 1; delete LOG[FRAME - 40]; }
  function cosmetic(name){
    var fn = window[name]; if (typeof fn !== "function") return;
    window[name] = function(a){
      if (RB.on || RESIM){
        var id = name + (typeof a === "string" ? ":" + a : "");
        if (RESIM && (!LATE[name] || heard(id))) return;
        note(id);
      }
      var prev = Math.random, held = game.particles; Math.random = REAL_RANDOM;           /* effects never draw from the fight's random stream */
      if (DUST) game.particles = DUST;
      try { return fn.apply(this, arguments); } finally { Math.random = prev; if (DUST) game.particles = held; }
    };
  }
  /* impact flashes are pushed straight on to a list: the same rule, frame by frame */
  function flashId(h){ return "flash:" + (h.ring ? "r" : "s") + Math.round(h.size / 12); }
  function flashesOf(from){
    var L = game.hitFlashes;
    for (var i = L.length - 1; i >= from; i--){ var id = flashId(L[i]); if (RESIM && heard(id)) L.splice(i, 1); else note(id); }
  }
  ["sfx", "legacySfx", "musicDuck", "musicMuffle", "startMusic", "crowdRoar", "announce", "toast", "rumbleSlot", "ptEmit", "spawnParticles", "spawnHitFx",
   "spawnSparks", "updateHud", "updatePips", "weatherSilence"].forEach(cosmetic);

  /* ---------- input bits ---------- */
  function encode(inp){ var b = 0; for (var i = 0; i < KEYS.length; i++) if (inp[KEYS[i]]) b |= (1 << i); return b; }
  function decode(b){ var o = blankInput(); for (var i = 0; i < KEYS.length; i++) o[KEYS[i]] = !!(b & (1 << i)); return o; }
  function sampleLocal(){
    var m = blankInput(), src = [kbP1, padIn1];
    if (isTouch()) src.push(touchIn);
    src.forEach(function(s){ for (var k in s) if (s[k]) m[k] = true; });
    if (RB.training) return m;
    return m;
  }

  /* ---------- the rollback session ---------- */
  var RB = {
    vis: [{ x: 0, y: 0 }, { x: 0, y: 0 }], lead: 0, wantDelay: 1, pings: [],
    on: false, seat: 0, delay: 2, frame: 0, acc: 0,
    local: [], remote: [], pred: [], lastRemote: -1, acked: -1, snaps: {}, rollTo: Infinity,
    remoteFrame: 0, remoteFrameAt: 0, rtt: 80, sums: {}, rsums: {}, sentSums: [], doneShown: false, stalled: 0, rolledMax: 0, pump: null,
    hostSeat: 0, guestSeat: 1, room: false,
    active: function(){ return RB.on && game.mode === "online"; }
  };
  window.RB = RB;

  function simTick(){
    var dt = TICK;
    game.time += dt;
    if (game.impactFlash > 0) game.impactFlash -= dt;
    events.length = 0;
    if (game.cine){ stepCine(dt); }
    else if (game.hitstop > 0){ game.hitstop = Math.max(0, game.hitstop - dt); }
    else {
      var simDt = dt * GAME_SPEED;
      if (game.koSlow > 0){ game.koSlow = Math.max(0, game.koSlow - dt); game.slowmo = 0.28 + (1 - game.koSlow / 0.48) * 0.72; simDt *= game.slowmo; }
      else game.slowmo = 1;
      stepFight(simDt);
    }
  }
  function remoteFor(f){
    if (RB.remote[f] !== undefined) return RB.remote[f];
    var p = RB.lastRemote >= 0 ? RB.remote[RB.lastRemote] : 0;
    RB.pred[f] = p;
    return p;
  }
  function simFrame(f, resim){
    var mine = RB.local[f] || 0, theirs = remoteFor(f);
    var p1 = RB.seat === 0 ? mine : theirs, p2 = RB.seat === 0 ? theirs : mine;
    game.p1.input = decode(p1); game.p2.input = decode(p2);
    guarded(f, resim);
  }
  function guarded(f, resim){
    RESIM = resim; FRAME = f;
    var prev = Math.random, dust = game.particles, flashes = game.hitFlashes, n = flashes.length; Math.random = seeded;
    if (resim){ DUST = dust; game.particles = []; }          /* sparks the fight pushes itself were already thrown */
    try { simTick(); if (game.hitFlashes === flashes) flashesOf(Math.min(n, flashes.length)); }
    finally { Math.random = prev; RESIM = false; if (resim) game.particles = dust; DUST = null; }
  }
  function tickOnce(){
    var f = RB.frame, now = encode(sampleLocal());
    /* the delay follows the line, but only moves while nobody can act */
    if (RB.wantDelay !== RB.delay && game.phase !== "fight") RB.delay = RB.wantDelay;
    for (var k = f + RB.delay; k >= f && RB.local[k] === undefined; k--) RB.local[k] = now;
    RB.snaps[f] = snapshot();
    simFrame(f, false);
    RB.frame++;
    delete RB.snaps[f - MAX_ROLLBACK - 6];
  }
  function rollback(){
    var t = RB.rollTo; RB.rollTo = Infinity;
    if (t >= RB.frame) return;
    var s = RB.snaps[t];
    if (!s){ console.warn("[netplay] rollback past the snapshot window", t, RB.frame); return; }
    var was = [game.p1.x, game.p1.y, game.p2.x, game.p2.y];
    restore(s);
    RB.rolledMax = Math.max(RB.rolledMax, RB.frame - t);
    for (var g = t; g < RB.frame; g++){ RB.snaps[g] = snapshot(); simFrame(g, true); }
    /* the corrected fighter glides to the true position over a few frames instead of jumping; a big correction is a real cut */
    [game.p1, game.p2].forEach(function(p, i){
      var v = RB.vis[i], dx = was[i * 2] + v.x - p.x, dy = was[i * 2 + 1] + v.y - p.y;
      if (Math.abs(dx) + Math.abs(dy) > 130) dx = dy = 0;
      v.x = dx; v.y = dy;
    });
    updateHud();
  }
  function estRemoteFrame(){ return RB.remoteFrame + ((performance.now() - RB.remoteFrameAt) + RB.rtt / 2) / 1000 / TICK; }

  /* called by the game loop every display frame while an online duel is on screen */
  RB.frameStep = function(dt){
    if (RB.rollTo !== Infinity) rollback();
    var fade = Math.exp(-dt * 16); RB.vis.forEach(function(v){ v.x *= fade; v.y *= fade; });
    /* whoever runs ahead slows by up to 4% until both are level: nobody sees it, where a dropped frame shows */
    if (RB.remoteFrameAt) RB.lead += (RB.frame - estRemoteFrame() - RB.lead) * Math.min(1, dt * 2.5);
    RB.acc = Math.min(RB.acc + dt * (1 - Math.max(0, Math.min(0.04, (RB.lead - 0.4) * 0.02))), 0.25);
    var n = 0, stalled = false;
    while (RB.acc >= TICK && n < 5){
      if (RB.frame - RB.lastRemote > MAX_ROLLBACK + RB.delay){ stalled = true; break; }
      if (game.phase === "done") break;          /* the match is over here: wait for the last inputs to confirm it */
      tickOnce(); RB.acc -= TICK; n++;
    }
    if (stalled){ RB.stalled++; RB.acc = Math.min(RB.acc, TICK); }
    checkSums();
    sendInputs();
    updateNetHud();
    if (game.phase === "done" && !RB.doneShown && RB.lastRemote >= RB.frame - 1 && RB.rollTo === Infinity) matchOver();
  };
  /* stepFight reached the end of the match (perhaps on a predicted frame; the result shows once every input up to it is confirmed) */
  RB.matchDone = function(){};

  function matchOver(){
    RB.doneShown = true;
    awardXpAndShow();
    var w = game.winner === game.p1 ? RB.hostSeat : RB.guestSeat;
    if (RB.room) rpc("state", { w: w }).catch(function(){});
  }

  /* ---------- wire ---------- */
  var inpCh = null;
  function chOpen(c){ return c && c.readyState === "open"; }
  function sendFast(obj){
    var s = JSON.stringify(obj);
    if (chOpen(inpCh)){ try { inpCh.send(s); return; } catch(e){} }
    if (net.dc && net.dc.readyState === "open"){ try { net.dc.send(s); } catch(e){} }
  }
  var relayTick = 0;
  function sendInputs(){
    if (!RB.on) return;
    if (!chOpen(inpCh) && net.dc && net.dc.isRelay && (++relayTick & 1)) return;      /* the room relay: 30 packets a second is plenty */
    var hi = RB.frame - 1 + RB.delay;
    var from = Math.max(RB.acked + 1, hi - 40, 0);
    var b = []; for (var f = from; f <= hi; f++) b.push(RB.local[f] || 0);
    var msg = { t: "ri", f: from, b: b, a: RB.lastRemote, n: RB.frame };
    if (RB.sentSums.length) msg.c = RB.sentSums.slice(-3);
    sendFast(msg);
  }
  function onInputs(m){
    if (!RB.on) return;
    for (var i = 0; i < m.b.length; i++){
      var f = m.f + i;
      if (RB.remote[f] !== undefined) continue;
      RB.remote[f] = m.b[i] | 0;
      if (RB.pred[f] !== undefined){ if (RB.pred[f] !== RB.remote[f]) RB.rollTo = Math.min(RB.rollTo, f); delete RB.pred[f]; }
    }
    while (RB.remote[RB.lastRemote + 1] !== undefined) RB.lastRemote++;
    if (m.a > RB.acked) RB.acked = m.a;
    if (m.n > RB.remoteFrame){ RB.remoteFrame = m.n; RB.remoteFrameAt = performance.now(); }
    (m.c || []).forEach(function(c){ RB.rsums[c[0]] = c[1]; });
  }
  function checkSums(){
    /* checksum the state after every SUM_EVERY-th frame whose inputs are all confirmed and correct */
    var upTo = Math.min(RB.lastRemote, RB.frame - 2);
    var g = Math.floor(upTo / SUM_EVERY) * SUM_EVERY;
    if (g > 0 && RB.sums[g] === undefined && RB.snaps[g + 1] && RB.rollTo === Infinity){
      RB.sums[g] = checksum(RB.snaps[g + 1].g);
      RB.sentSums.push([g, RB.sums[g]]); if (RB.sentSums.length > 6) RB.sentSums.shift();
    }
    for (var k in RB.rsums){
      if (RB.sums[k] === undefined) continue;
      if (RB.sums[k] !== RB.rsums[k] && RB.seat === 0 && !RB.resyncing){
        /* we disagree: the host's state is the truth; send it from the frame after g */
        var g2 = Number(k), s = RB.snaps[g2 + 1];
        console.warn("[netplay] desync at frame", g2);
        if (s && net.dc && !net.dc.isRelay){ RB.resyncing = true; netSend({ t: "rs", g: g2 + 1, s: serialize(s) }); setTimeout(function(){ RB.resyncing = false; }, 2000); }
      }
      delete RB.rsums[k];
    }
  }
  function onResync(m){
    if (!RB.on || RB.seat === 0) return;
    var s = deserialize(m.s), at = m.g;
    if (at >= RB.frame) return;
    if (!RB.snaps[at] && at < RB.frame - MAX_ROLLBACK - 4) return;
    RB.snaps[at] = s; RB.rollTo = Math.min(RB.rollTo, at);
    delete RB.sums[at - 1];
  }

  /* ---------- starting a duel ---------- */
  var CLEAN = snapshot().g;
  function begin(cfg){
    RB.on = true; RB.seat = net.role === "host" ? 0 : 1; RB.delay = cfg.delay;
    RB.frame = 0; RB.acc = 0; RB.local = []; RB.remote = []; RB.pred = []; RB.snaps = {}; RB.rollTo = Infinity;
    RB.acked = -1; RB.sums = {}; RB.rsums = {}; RB.sentSums = []; RB.doneShown = false; RB.remoteFrameAt = 0; RB.remoteFrame = 0; RB.stalled = 0; RB.rolledMax = 0; RB.lead = 0; RB.wantDelay = cfg.delay; LOG = {}; RB.vis.forEach(function(v){ v.x = v.y = 0; });
    for (var i = 0; i < RB.delay; i++){ RB.local[i] = 0; RB.remote[i] = 0; }
    RB.lastRemote = RB.delay - 1;
    rngState = cfg.seed | 0;
    net.rb = true;
    net.remoteChar = RB.seat === 0 ? cfg.p2 : cfg.p1;
    net.remoteWeapon = !!cfg.rw; net.remoteSuper = !!cfg.rs; net.remoteTag = cfg.tag || "";
    /* a clean slate: nothing left over from what either player did before (crowd hype, camera, timers) may differ between the two */
    restore({ g: CLEAN, rng: rngState, W: 1500 });
    game.mode = "online";
    game.time = 0;
    withSeeded(function(){ startMatch(cfg.p1, cfg.p2, cfg.stage); });
    $("modeTag").textContent = "ONLINE DUEL · ROLLBACK";
    if (!RB.pump) RB.pump = setInterval(function(){ if (RB.on && game.screen !== "fight") sendInputs(); }, 50);
  }
  /* Frames our own buttons wait for. Rollback hides the rest of the trip, so this stays as low as looks clean:
     none on a local line, one up to about 110 ms there and back, two to 170, three beyond. The middle of the last pings, plus their jitter. */
  function delayFor(){
    var p = RB.pings.slice().sort(function(a, b){ return a - b; }); if (!p.length) return 1;
    var mid = p[p.length >> 1], jit = p[Math.floor((p.length - 1) * 0.85)] - mid, ms = mid + jit;
    return ms <= 24 ? 0 : ms <= 110 ? 1 : ms <= 170 ? 2 : 3;
  }
  function hostStart(){
    var delay = delayFor();
    var me = net.remoteMe || {};
    var cfg = { p1: net.localChar, p2: net.remoteChar, stage: net.localStage, seed: (REAL_RANDOM() * 2147483647) | 0, delay: delay,
      /* flags as the guest will read them (its "remote" is the host) */
      rw: net.localWeapon, rs: net.localSuper, tag: "Lv " + profile.level };
    netSend({ t: "rstart", c: cfg });
    begin({ p1: cfg.p1, p2: cfg.p2, stage: cfg.stage, seed: cfg.seed, delay: delay, rw: me.w, rs: me.s, tag: me.tag });
  }
  RB.rematch = function(){
    if (net.role === "host") hostStart();
    else { netSend({ t: "rematch" }); toast("Rematch requested — waiting for the host"); }
  };

  /* control messages on the reliable channel; returns true when netplay handled it */
  RB.onMsg = function(m){
    switch (m.t){
      case "ri": onInputs(m); return true;
      case "rp": netSend({ t: "rq", c: m.c }); return true;
      case "rq": { var r = performance.now() - m.c; RB.pings.push(r); if (RB.pings.length > 9) RB.pings.shift(); RB.rtt = RB.pings.length < 2 ? r : RB.rtt * 0.7 + r * 0.3; RB.wantDelay = delayFor(); return true; }
      case "rs": onResync(m); return true;
      case "hello":
        if (net.role !== "host") return false;
        net.remoteChar = m.char; net.remoteMe = { w: !!m.w, s: !!m.s, tag: "Lv " + (m.level || 1) };
        onlStatus(fighterById(m.char).name + " has entered the arena. Measuring the line…");
        RB.pings = []; for (var i = 0; i < 6; i++) setTimeout(function(){ netSend({ t: "rp", c: performance.now() }); }, i * 80);
        setTimeout(hostStart, 650);
        return true;
      case "rstart": begin(m.c); return true;
      case "rematch": if (net.role === "host" && (game.screen === "result" || game.matchOver)) hostStart(); return true;
      case "start": return true;     /* the old snapshot protocol: not used with rollback */
      case "snap": case "cine": case "in": return true;
    }
    return false;
  };
  RB.stop = function(){ RB.on = false; net.rb = false; inpCh = null; if (RB.pump){ clearInterval(RB.pump); RB.pump = null; } if (RB.room) leaveRoom(); };
  setInterval(function(){ if (net.active && net.dc && net.dc.readyState === "open") netSend({ t: "rp", c: performance.now() }); }, 1000);

  /* the unreliable input channel, made next to the reliable control channel */
  RB.addInputChannel = function(pc){
    inpCh = pc.createDataChannel("inp", { ordered: false, maxRetransmits: 0 });
    inpCh.onmessage = function(ev){ try { var m = JSON.parse(ev.data); if (m.t === "ri") onInputs(m); } catch(e){} };
  };
  RB.takeChannel = function(ch){
    if (ch.label !== "inp") return false;
    inpCh = ch; inpCh.onmessage = function(ev){ try { var m = JSON.parse(ev.data); if (m.t === "ri") onInputs(m); } catch(e){} };
    return true;
  };

  /* ---------- the net readout ---------- */
  var hudEl = null, hudAt = 0;
  function updateNetHud(){
    var now = performance.now(); if (now - hudAt < 250) return; hudAt = now;
    if (!hudEl){ hudEl = document.createElement("div"); hudEl.id = "rbNet"; hudEl.style.cssText = "position:absolute;left:50%;bottom:8px;transform:translateX(-50%);font:600 11px ui-monospace,Menlo,monospace;color:rgba(255,240,200,.75);text-shadow:0 1px 3px #000;pointer-events:none;z-index:30"; (document.getElementById("hud") || document.body).appendChild(hudEl); }
    var path = chOpen(inpCh) ? "direct" : net.dc && net.dc.isRelay ? "relay" : "direct";
    hudEl.textContent = "PING " + Math.round(RB.rtt) + " ms · DELAY " + RB.delay + " · ROLLBACK " + RB.rolledMax + "f · " + path;
    RB.rolledMax = 0;
  }

  /* ---------- Plajah bridge (room codes, quick match, TURN) ---------- */
  var inPlajah = window.parent && window.parent !== window;
  var rpcId = 0, rpcWait = {};
  function rpc(op, a){
    return new Promise(function(res, rej){
      if (!inPlajah) return rej(new Error("Open Era Clash inside Plajah to find a match"));
      var id = ++rpcId; rpcWait[id] = { res: res, rej: rej };
      window.parent.postMessage({ type: "plajah.eraNet", id: id, op: op, a: a }, location.origin);
      setTimeout(function(){ if (rpcWait[id]){ delete rpcWait[id]; rej(new Error("Plajah did not answer")); } }, op === "quick" ? 600000 : 20000);
    });
  }
  window.addEventListener("message", function(e){
    if (e.origin !== location.origin || e.source !== window.parent) return;
    var d = e.data || {};
    if (d.type === "plajah.eraNetReply" && rpcWait[d.id]){ var w = rpcWait[d.id]; delete rpcWait[d.id]; d.ok ? w.res(d.v) : w.rej(new Error(d.error || "failed")); }
    else if (d.type === "plajah.eraNetEvent") onRoomEvent(d.e, d.seat);
  });
  /* TURN servers for the manual-code path too, when signed in */
  RB.fetchIce = function(){ if (!inPlajah) return; rpc("ice").then(function(v){ if (v && v.iceServers && v.iceServers.length) net.ice = v.iceServers.concat([{ urls: "stun:stun.l.google.com:19302" }]); }).catch(function(){}); };

  var room = { seat: -1, players: [], signalled: false, linkTimer: null };
  function leaveRoom(){ RB.room = false; room.signalled = false; clearTimeout(room.linkTimer); rpc("leave").catch(function(){}); }
  function relayS(obj){ rpc("relay", { d: "S" + JSON.stringify(obj) }).catch(function(){}); }
  function onRoomEvent(e, seat){
    if (!e) return;
    if (seat >= 0) room.seat = seat;
    if (e.type === "lobby"){
      room.players = e.players || [];
      var here = room.players.filter(function(p){ return p.connected; });
      if (here.length === 2){
        var seats = here.map(function(p){ return p.seat; }).sort(function(a, b){ return a - b; });
        RB.hostSeat = seats[0]; RB.guestSeat = seats[1];
        var foe = here.filter(function(p){ return p.seat !== room.seat; })[0];
        if (!room.signalled){ room.signalled = true; onlStatus((foe ? foe.name : "Your opponent") + " is here. Linking the arenas…"); rpc("ready", { ready: true }).catch(function(){}); startLink(room.seat === RB.hostSeat); }
      } else onlStatus("Room open. Waiting for your opponent…");
    } else if (e.type === "relay"){
      var tag = e.d.charAt(0), body = e.d.slice(1);
      if (tag === "S") onSignal(JSON.parse(body));
      else if (tag === "M" && net.dc && net.dc.isRelay && net.dc.onmessage) net.dc.onmessage({ data: body });
    } else if (e.type === "left"){
      if (net.active && (game.screen === "fight" || game.screen === "result")){ toast("Your opponent has left the arena"); leaveMatchToMenu(); }
    } else if (e.type === "error") onlStatus(e.message);
  }
  async function startLink(isHost){
    var ice = [];
    try { var v = await rpc("ice"); ice = (v && v.iceServers) || []; } catch(e){}
    net.ice = ice.concat([{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }]);
    netTeardownKeepRoom();
    net.role = isHost ? "host" : "guest"; net.active = true;
    net.pc = newPc();
    net.pc.onicecandidate = function(ev){ if (ev.candidate) relayS({ c: ev.candidate }); };
    if (isHost){
      net.dc = net.pc.createDataChannel("duel"); wireDc(); RB.addInputChannel(net.pc);
      var offer = await net.pc.createOffer(); await net.pc.setLocalDescription(offer);
      relayS({ sdp: net.pc.localDescription });
    } else {
      net.pc.ondatachannel = function(ev){ if (RB.takeChannel(ev.channel)) return; net.dc = ev.channel; wireDc(); };
    }
    /* no direct link in 7 s (very strict networks with no TURN): play over the room relay instead */
    room.linkTimer = setTimeout(function(){ if (!net.dc || net.dc.readyState !== "open") useRelay(); }, 7000);
  }
  var pendingCands = [];
  async function onSignal(m){
    if (!net.pc) return;
    try {
      if (m.sdp){
        await net.pc.setRemoteDescription(m.sdp);
        pendingCands.splice(0).forEach(function(c){ net.pc.addIceCandidate(c).catch(function(){}); });
        if (m.sdp.type === "offer"){ var ans = await net.pc.createAnswer(); await net.pc.setLocalDescription(ans); relayS({ sdp: net.pc.localDescription }); }
      } else if (m.c){
        if (net.pc.remoteDescription) await net.pc.addIceCandidate(m.c); else pendingCands.push(m.c);
      }
    } catch(e){ console.warn("[netplay] signal", e); }
  }
  function useRelay(){
    onlStatus("No direct link on this network. Playing through the Plajah relay.");
    try { if (net.pc) net.pc.close(); } catch(e){}
    net.pc = null; inpCh = null;
    net.dc = { isRelay: true, readyState: "open", send: function(s){ rpc("relay", { d: "M" + s }).catch(function(){}); }, close: function(){} };
    wireDc();
    if (net.dc.onopen) net.dc.onopen();
  }
  function netTeardownKeepRoom(){
    try { if (net.dc && !net.dc.isRelay) net.dc.close(); } catch(e){}
    try { if (net.pc) net.pc.close(); } catch(e){}
    net.pc = null; net.dc = null; inpCh = null;
  }
  async function roomAction(op, a){
    audio(); netTeardown();
    net.localChar = sel.p1;
    RB.room = true; room.signalled = false; room.seat = -1;
    try {
      onlStatus(op === "quick" ? "Looking for an opponent…" : op === "private" ? "Opening a room…" : "Joining the room…");
      var v = await rpc(op, a);
      if (op === "private"){ $("roomCodeOut").textContent = v.code; onlStatus("Room " + v.code + " is open. Send the code to your opponent."); }
    } catch(e){ RB.room = false; onlStatus(e.message || "Could not connect"); }
  }
  RB.ui = function(){
    var q = $("btnQuickMatch"), c = $("btnCreateRoom"), j = $("btnJoinRoom");
    if (!q) return;
    if (!inPlajah){ $("roomCard").style.display = "none"; return; }
    q.addEventListener("click", function(){ sfx("click"); roomAction("quick"); });
    c.addEventListener("click", function(){ sfx("click"); roomAction("private"); });
    j.addEventListener("click", function(){ sfx("click"); var code = ($("roomCodeIn").value || "").trim().toUpperCase(); if (code.length !== 6){ onlStatus("Room codes are 6 letters and numbers."); return; } roomAction("join", { code: code }); });
  };
  RB.ui();

  /* ---------- test hooks (dev: window.RB.selfTest) ---------- */
  RB._snapshot = snapshot; RB._restore = restore; RB._checksum = checksum; RB._serialize = serialize; RB._deserialize = deserialize;
  RB._encode = encode; RB._simFrame = function(bitsP1, bitsP2, resim){
    game.p1.input = decode(bitsP1); game.p2.input = decode(bitsP2);
    guarded(RB._f = (RB._f || 0) + 1, !!resim);
  };
  RB._seed = function(n){ rngState = n | 0; };
  RB._withSeeded = withSeeded; RB._delayFor = delayFor; RB._onInputs = onInputs; RB._begin = begin; RB._sampler = function(fn){ sampleLocal = fn; };
})();
