/* Era Clash fighting arts: throws, the one-button Special, air specials, and combos that flow.
 *
 * Every warrior gets two throws (one forward, one back over) and an air special of their own, on top of the signature specials.
 * The input is made for thumbs and pads:
 *   SPECIAL            the warrior's first signature art · toward, away, down and in the air give the others
 *   THROW              grabs, straight through a guard · hold away to throw them behind you · press it as you're grabbed to break free
 *   hold PUNCH or KICK once a blow lands and the string flows by itself, ending on a signature art
 *   JUMP               after a launcher chases the foe into the air · SUPER cuts any blow that landed short
 *
 * All of this is part of the fight's own state: same inputs, same result, so rollback replays it exactly. Loaded after the game's
 * script and before netplay.js, which registers the move tables below as shared data. The campaign keeps its own simpler throw.
 */
(function(){
  "use strict";
  var EM = window.EraMotion, THROWS = EM.THROWS;
  function duel(){ return game.mode !== "campaign"; }

  /* ---------------------------------------------------------------- tables */
  MOVES.grab = { dmg: 0, range: 80, startup: 0.07, active: 0.08, recovery: 0.24, kb: 0, stun: 0.2, meter: 0, name: "Grab" };
  STEP_IN.grab = 230;
  Object.keys(THROWS).forEach(function(cid){
    ["f", "b"].forEach(function(k){
      var T = THROWS[cid][k], id = "th" + k.toUpperCase() + "_" + cid, mul = (STYLES[cid] || {}).throwMul || 1;
      MOVES[id] = { dmg: Math.round(T.dmg * (mul > 1 ? 1 + (mul - 1) * 0.6 : 1)), range: 0, startup: 0.07, active: 0.08, recovery: 0.24, kb: Math.abs(T.v[0]), stun: 0.34, meter: 12, name: T.name };
      KNOCKDOWN[id] = 1; REACT[id] = "thrown";
    });
  });

  /* air specials: vy = vertical speed at the start (minus is up), lunge = forward speed, up = how it launches the foe */
  var AIR = {
    samurai:    { id: "skyHaru",       name: "Falling Moon",       dmg: 13, startup: .08, active: .20, recovery: .14, range: 104, kb: 260, up: -300, stun: .3,  lunge: 330, vy: 180, knockdown: true },
    viking:     { id: "skyBjorn",      name: "Thunder Drop",       dmg: 17, startup: .13, active: .22, recovery: .22, range: 100, kb: 320, up: -340, stun: .34, lunge: 220, vy: 260, knockdown: true, slam: true, armor: true },
    knight:     { id: "skyRoland",     name: "Falcon's Descent",   dmg: 14, startup: .10, active: .26, recovery: .20, range: 84,  kb: 200, up: -320, stun: .32, lunge: 130, vy: 620, knockdown: true, slam: true, guardBreak: true },
    jaguar:     { id: "skyItzel",      name: "Jaguar Star",        dmg: 12, startup: .05, active: .24, recovery: .12, range: 98,  kb: 220, up: -330, stun: .3,  lunge: 420, vy: -160, knockdown: true },
    monk:       { id: "skyChen",       name: "Whirlwind Legs",     dmg: 12, startup: .05, active: .30, recovery: .12, range: 104, kb: 240, up: -260, stun: .3,  lunge: 260, vy: -260, isKick: true, knockdown: true },
    gladiator:  { id: "skyMaximus",    name: "Lion Fall",          dmg: 15, startup: .10, active: .26, recovery: .22, range: 88,  kb: 300, up: -280, stun: .34, lunge: 300, vy: 380, knockdown: true, slam: true },
    shaka:      { id: "skyShaka",      name: "Sky Iklwa",          dmg: 14, startup: .07, active: .24, recovery: .15, range: 116, kb: 280, up: -240, stun: .3,  lunge: 440, vy: 320, knockdown: true, guardBreak: true },
    nzinga:     { id: "skyNzinga",     name: "Heron Kick",         dmg: 12, startup: .06, active: .24, recovery: .12, range: 106, kb: 230, up: -320, stun: .3,  lunge: 280, vy: -120, isKick: true, knockdown: true },
    amanirenas: { id: "skyAmanirenas", name: "Falling Arrows",     dmg: 9,  startup: .09, active: .10, recovery: .18, range: 60,  kb: 160, up: -160, stun: .26, lunge: -160, vy: -260, proj: { kind: "arrow", vx: 620, vy: 420, grav: 120, count: 2, life: 1.1 } },
    lapulapu:   { id: "skyLapu",       name: "Breaking Wave",      dmg: 13, startup: .07, active: .24, recovery: .14, range: 104, kb: 260, up: -300, stun: .3,  lunge: 360, vy: 220, knockdown: true },
    hangtuah:   { id: "skyHangTuah",   name: "Leaping Tiger",      dmg: 13, startup: .07, active: .24, recovery: .14, range: 100, kb: 240, up: -280, stun: .3,  lunge: 460, vy: 60,  knockdown: true },
    naresuan:   { id: "skyNaresuan",   name: "Flying Knee",        dmg: 14, startup: .06, active: .22, recovery: .14, range: 92,  kb: 280, up: -360, stun: .32, lunge: 480, vy: -60, isKick: true, knockdown: true },
    tecumseh:   { id: "skyTecumseh",   name: "Panther Drop",       dmg: 14, startup: .09, active: .22, recovery: .17, range: 100, kb: 260, up: -300, stun: .32, lunge: 300, vy: 280, knockdown: true, slam: true },
    lautaro:    { id: "skyLautaro",    name: "Condor Stoop",       dmg: 14, startup: .08, active: .24, recovery: .16, range: 100, kb: 320, up: -260, stun: .32, lunge: 540, vy: 340, knockdown: true },
    zumbi:      { id: "skyZumbi",      name: "Mortal Kick",        dmg: 13, startup: .06, active: .26, recovery: .12, range: 102, kb: 230, up: -340, stun: .3,  lunge: 300, vy: -180, isKick: true, knockdown: true }
  };
  Object.keys(AIR).forEach(function(cid){
    var st = SIG_STYLES[cid], sp = AIR[cid]; if (!st) return;
    sp.base = sp.isKick ? "flyKick" : "airPunch"; sp.extra = true; sp.air = true;
    st.slots.air = sp;
    MOVES[sp.id] = Object.assign({}, MOVES[sp.base], { name: sp.name, startup: sp.startup, active: sp.active, recovery: sp.recovery, dmg: sp.dmg, range: sp.range, kb: sp.kb, up: sp.up, stun: sp.stun, meter: 11, _sig: sp, _sigStyle: st });
    if (sp.knockdown) KNOCKDOWN[sp.id] = 1;
    if (sp.isKick) KICK_MOVES[sp.id] = 1;
  });
  /* Heavy blows, one button each on the pad's Fighter layout. They are plain strikes every warrior shares, so they sit beside the
     signature arts and never stand in for one. */
  function heavy(id, from, o, tables){ MOVES[id] = Object.assign({}, MOVES[from], { pose: from }, o); if (REACT[from]) REACT[id] = REACT[from]; if (KICK_MOVES[from]) KICK_MOVES[id] = 1; if (HIGH_MOVES[from]) HIGH_MOVES[id] = 1; if (tables.down) KNOCKDOWN[id] = 1; if (tables.step) STEP_IN[id] = tables.step; }
  heavy("heavyPunch", "spPunch2", { name: "Heavy Punch", dmg: 11 }, { step: 230 });
  heavy("heavyKick", "spKick2", { name: "Heavy Kick", dmg: 11 }, { step: 170 });
  heavy("heavyRound", "spKick1", { name: "Roundhouse", dmg: 12, startup: 0.1, recovery: 0.2 }, { step: 190, down: true });
  heavy("heavySweep", "sweep", { name: "Sweep" }, { step: 120, down: true });
  if (STYLES.shaka && STYLES.shaka.guardBreak) STYLES.shaka.guardBreak.heavyPunch = 1;   /* his haymaker crushes guards, whichever button threw it */
  function local(f){ return !f.ai && (game.mode === "2p" || f === controlledFighter()); }
  function heavyFor(f, kick){
    if (!f.onGround) return kick ? "heavyRound" : "heavyPunch";
    if (f.input.block) return kick ? "heavySweep" : "uppercut";
    return kick ? (fwd(f) ? "heavyRound" : "heavyKick") : "heavyPunch";
  }
  ["throw", "special", "heavyP", "heavyK", "rise", "rush", "spin"].forEach(function(k){ if (ATTACK_KEYS.indexOf(k) < 0) ATTACK_KEYS.push(k); });

  /* ---------------------------------------------------------------- starting a move */
  function fwd(f){ return f.facing > 0 ? f.input.right && !f.input.left : f.input.left && !f.input.right; }
  function away(f){ return f.facing > 0 ? f.input.left && !f.input.right : f.input.right && !f.input.left; }
  var _try = tryAttack;
  tryAttack = function(f, key, foe, fromChain){
    if (!f || f.dead) return;
    if (key === "heavyP" || key === "heavyK") key = heavyFor(f, key === "heavyK");
    else if (key === "weapon" && duel() && !f.canWeapon){ if (local(f)) toast("Weapons unlock at Level 2. Until then this is a heavy punch"); key = "heavyPunch"; }
    else if (key === "rise") key = f.onGround ? "risingKick" : "heavyRound";
    else if (key === "rush" || key === "spin"){
      /* the mash specials on one press; without the meter for one, a heavy blow comes out instead of nothing */
      var cost = STYLES[f.char.id] && STYLES[f.char.id].mashCost || 33;
      if (!f.onGround || f.meter < cost){
        if (f.onGround && local(f)) toast((key === "rush" ? "Fury Rush" : "Cyclone") + " needs a third of the meter");
        key = heavyFor(f, key === "spin");
      } else {
        _try(f, key === "rush" ? "fury" : "cyclone", foe, true);
        if (f.state === "attack" && (f.move === "fury" || f.move === "cyclone")){ f.meter -= cost; f.mashT = []; popText(f, MOVES[f.move].name.toUpperCase() + "!", f.char.accent); sfx("special", f.x); camKick(0.06, 0); }
        return;
      }
    }
    if (key === "super" && duel() && f.meter < 50){ if (local(f)) toast("EX Art needs half a bar: land hits to fill it"); return; }
    if (key === "special"){
      if (duel() && !f.onGround) key = "air";
      else key = f.input.block ? "spKick2" : fwd(f) ? "spKick1" : away(f) ? "spPunch2" : "spPunch1";
    }
    if (key === "air"){
      if (f.skyUsed || !sigOf(f).slots.air) return;
      _try(f, "air", foe, fromChain);
      if (f.state === "attack" && f.move === sigOf(f).slots.air.id){ f.skyUsed = true; f.vy = sigOf(f).slots.air.vy; }
      return;
    }
    if (key === "throw" && duel()) key = "grab";
    _try(f, key, foe, fromChain);
  };

  /* ---------------------------------------------------------------- blows */
  function letGo(def, vx){
    def.state = def.y >= groundY(def) - 1 ? "idle" : "jump"; def.stateT = 0; def.onGround = def.state === "idle"; def.grot = 0; def.gz = 0; def.techT = 0; def.vx = vx || 0;
  }
  function breakGrab(a, b){
    [a, b].forEach(function(f){ letGo(f, 0); f.gr = null; f.move = null; f.vx = -f.facing * 420; f.meter = Math.min(100, f.meter + 5); });
    game.hitstop = Math.max(game.hitstop, 0.07); camKick(0.05, 0); game.shake = Math.min(16, game.shake + 4);
    var mx = (a.x + b.x) / 2, my = Math.min(a.y, b.y) - 92;
    game.hitFlashes.push({ x: mx, y: my, t: 0, life: 0.3, size: 56, color: "#bfe6ff", ring: true });
    spawnStreaks(mx, my, 1, ["#ffffff", "#bfe6ff"], 8);
    popText({ x: mx, y: my + 20 }, "GRAB BROKEN!", "#bfe6ff"); sfx("parry", mx);
  }
  function grapple(att, def){
    if (def.state === "attack" && def.move === "grab" && def.stateT <= MOVES.grab.startup + MOVES.grab.active){ breakGrab(att, def); return; }
    var T = THROWS[att.char.id] || THROWS.samurai;
    att.state = "grapple"; att.stateT = 0; att.move = null; att.gr = { k: away(att) && T.b ? "b" : "f", t: 0, h: 0, air: !att.onGround, y: att.y, done: false };
    def.state = "held"; def.stateT = 0; def.move = null; def.grot = 0; def.gz = 0; def.techT = 0; def.vx = def.vy = 0; def.knock = false;
    def.facing = -att.facing; att.vx = att.vy = 0;
    [att, def].forEach(function(f){ f.bufferMove = null; f.bufferT = 0; f._pendingProj = null; f.echo = null; });
    game.hitstop = Math.max(game.hitstop, 0.05); camKick(0.04, 0);
    game.hitFlashes.push({ x: (att.x + def.x) / 2, y: att.y - 96, t: 0, life: 0.18, size: 34, color: "#fff2cf", ring: true });
    sfx("block", att.x, { rate: 0.8 });
  }
  var _hit = applyHit;
  applyHit = function(att, def, moveKey){
    if (!att || !def || !duel()) return _hit(att, def, moveKey);
    if (moveKey === "grab"){
      /* a grab wants a foe who is up, free and on the same footing; otherwise it keeps reaching while it's open */
      var ok = def.state !== "hit" && def.state !== "held" && def.state !== "grapple" && def.state !== "ko" && !def.dead && def.onGround === att.onGround && (def.exT || 0) <= 0;
      if (ok) grapple(att, def); else att.hasHit = false;
      return;
    }
    var isThrow = moveKey.charAt(0) === "t" && moveKey.charAt(1) === "h" && moveKey.charAt(3) === "_";
    if (def.state === "held" && !isThrow) return;                    /* the held fighter can't be hit by anything else */
    if (def.state === "grapple" && !def.gr.done){                     /* struck while throwing: the grip is lost */
      var h = def === game.p1 ? game.p2 : game.p1;
      if (h && h.state === "held") letGo(h, 0);
    }
    var cut = def.state === "attack" && def.move === "grab";
    /* a string that flowed by itself is gentler than one played by hand */
    var take = def.takeMul; if (att.flowing) def.takeMul = (take || 1) * 0.72;
    _hit(att, def, moveKey);
    if (att.flowing){ if (take === undefined) delete def.takeMul; else def.takeMul = take; }
    var M = MOVES[moveKey];
    if (def.state === "hit" && def.knock && M && M._sig && M.up){
      /* a signature knockdown lifts them; the longer the juggle, the less lift, so it always ends */
      var lift = Math.max(0.4, 1 - 0.09 * Math.max(0, (def.comboN || 1) - 1));
      def.vy = M.up * lift; def.onGround = false;
      if (M.up <= -300) def.crashable = true;
    }
    if (cut && def.state === "hit") def.stunDur += 0.05;
  };

  /* ---------------------------------------------------------------- the throw itself */
  function stepGrapple(f, foe, dt){
    var T = THROWS[f.char.id][f.gr.k], gr = f.gr, air = gr.air;
    f.stateT += dt; gr.t += dt;
    var u = gr.t / T.d;
    if (gr.t < 0.2 && foe.techT > 0){ breakGrab(f, foe); return; }
    if (T.run && !air && u > 0.2 && u < T.rel) f.x = clamp(f.x + f.facing * T.run * dt, 46, WORLD_W - 46);
    if (!gr.done){
      if (foe.state !== "held"){ gr.done = true; gr.t = Math.max(gr.t, T.d * T.rel); }
      else {
        var p = EM.samplePath(T.path, Math.min(u, T.rel));
        foe.x = clamp(f.x + f.facing * p[0], 46, WORLD_W - 46);
        foe.y = (air ? gr.y : groundY(f)) - p[1]; foe.grot = p[2]; foe.gz = p[3]; foe.onGround = false; foe.vx = foe.vy = 0;
        while (gr.h < T.hits.length && u >= T.hits[gr.h]){
          gr.h++; game.shake = Math.min(16, game.shake + 3); camKick(0.02, 0); sfx("hit", f.x, { rate: 0.85, gain: 0.8 });
          game.hitstop = Math.max(game.hitstop, 0.03);
          game.hitFlashes.push({ x: (f.x + foe.x) / 2, y: foe.y - 80, t: 0, life: 0.14, size: 30, color: "#fff2cf" });
        }
        if (u >= T.rel){
          gr.done = true;
          var id = "th" + gr.k.toUpperCase() + "_" + f.char.id;
          foe.gz = 0; foe.techT = 0;
          applyHit(f, foe, id);
          if (foe.state === "hit" || foe.state === "ko"){
            foe.vx = f.facing * T.v[0] * (foe.state === "ko" ? 0.8 : 1); foe.vy = air ? 420 : T.v[1]; foe.onGround = false; foe.knock = true; foe.crashable = true; foe.react = "thrown";
          } else letGo(foe, 0);
          popText(f, T.name.toUpperCase() + "!", sigOf(f).color); game.koSlow = Math.max(game.koSlow, 0.2); sfx("special", f.x, { gain: 0.7 });
          game.hype = Math.min(1, (game.hype || 0) + 0.15);
        }
      }
    }
    if (air){ if (gr.done){ f.vy += 1950 * dt; f.y = Math.min(groundY(f), f.y + f.vy * dt); if (f.y >= groundY(f)){ f.vy = 0; f.onGround = true; } } }
    else { f.y = groundY(f); f.onGround = true; }
    if (gr.done && gr.t >= T.d){ f.state = f.onGround ? "idle" : "jump"; f.stateT = 0; f.gr = null; }
  }

  var AI_TECH = { easy: 0.08, normal: 0.22, hard: 0.42 };
  var _upd = fighterUpdate;
  fighterUpdate = function(f, foe, dt){
    var inp = f.input, prev = f.prev;
    if (!duel()) return _upd(f, foe, dt);
    if (f.state === "grapple" && f.gr){
      if (f.exT > 0) f.exT = Math.max(0, f.exT - dt);
      stepGrapple(f, foe, dt); f.prev = Object.assign({}, inp); return;
    }
    if (f.state === "held"){
      f.stateT += dt;
      if (foe.state !== "grapple" || !foe.gr || foe.gr.done) letGo(f, 0);
      else if (inp.throw && !prev.throw) f.techT = 1;
      else if (f.ai && !f.techRolled){ f.techRolled = true; if (Math.random() < (AI_TECH[game.difficulty] || 0.2)) f.techT = 1; }
      f.prev = Object.assign({}, inp); return;
    }
    f.techRolled = false;
    if (f.state !== "attack") f.flowing = false;
    if (f.onGround) f.skyUsed = false;
    if (f.state === "attack" && f.connected && !f.dead && game.phase === "fight"){
      var M = MOVES[f.move];
      if (M && f.stateT >= M.startup){
        /* a launcher lands: jump to go up after them */
        if (inp.jump && !prev.jump && f.onGround && foe.state === "hit" && !foe.onGround){
          f.state = "jump"; f.stateT = 0.2; f.move = null; f.onGround = false; f.vy = -820; f.vx = clamp((foe.x - f.x) * 2.2, -420, 420); f.bufferMove = null; f.bufferT = 0;
          foe.vy = Math.min(foe.vy, -470); popText(f, "PURSUIT!", sigOf(f).color); sfx("jump", f.x);
          f.prev = Object.assign({}, inp); return;
        }
        /* any blow that landed can be cut short into the EX art or the super */
        if (inp.super && !prev.super && f.move !== "super" && !(f.exT > 0) && f.meter >= 50){
          var was = f.move, wt = f.stateT; f.state = "idle"; f.bufferMove = null; f.bufferT = 0;
          tryAttack(f, "super", foe, true);
          if (f.state !== "attack"){ f.state = "attack"; f.move = was; f.stateT = wt; }
          else { f.prev = Object.assign({}, inp); return; }
        }
      }
      /* hold the button and the string flows on by itself */
      if (f.flowT >= 0.17 && !f.ai && !(f.bufferT > 0) && M && !M.hits){
        var n = f.chainN || 0, k = inp.punch ? (n < 2 ? "punch" : n < 3 ? "spPunch1" : n < 4 ? "spKick2" : null) : inp.kick ? (n < 1 ? "kick" : n < 2 ? "spKick1" : n < 3 ? "spPunch2" : null) : null;
        if (k && !KNOCKDOWN[f.move]){ f.bufferMove = k; f.bufferT = 0.05; f.flowing = true; }
      }
    }
    f.flowT = (inp.punch && prev.punch) || (inp.kick && prev.kick) ? (f.flowT || 0) + dt : 0;
    var sky = f.state === "attack" && !f.onGround && MOVES[f.move] && MOVES[f.move]._sig && MOVES[f.move]._sig.air;
    _upd(f, foe, dt);
    if (sky && f.onGround && f.state === "attack"){
      /* landing ends an air special; the heavy ones shake the ground */
      var S = MOVES[f.move]; f.stateT = Math.max(f.stateT, S.startup + S.active + 0.001); f.vx *= 0.3;
      if (S._sig.slam){
        game.shake = Math.min(16, game.shake + 7); camKick(0.05, 0); sfx("hitHard", f.x, { rate: 0.8, gain: 0.7 });
        spawnParticles(f.x + f.facing * 20, groundY(f) - 2, ["#c9b48a", "#8d7a58", "#e8d8b0"], 14, 230);
        if (!f.hasHit && foe.onGround && canBeHit(foe) && foe.state !== "held" && Math.abs(foe.x - f.x) < 120){ f.hasHit = true; applyHit(f, foe, f.move); }
      }
    }
    if (f.state === "grapple" && f.gr) return;
  };

  var _start = startRound;
  startRound = function(){
    _start();
    [game.p1, game.p2].forEach(function(f, i){ if (!f) return; f.slot = i + 1; f.gr = null; f.grot = 0; f.gz = 0; f.techT = 0; f.skyUsed = false; f.flowT = 0; f.flowing = false; f.techRolled = false; });
  };

  /* the crowd's roar fades inside the fight itself (Maximus hits harder while it's loud), so both players online always agree on it */
  var _step = stepFight;
  stepFight = function(dt){ if (game.hype > 0) game.hype *= Math.pow(0.45, dt / GAME_SPEED); return _step(dt); };

  /* ---------------------------------------------------------------- the CPU uses them too */
  var _ai = aiUpdate;
  aiUpdate = function(f, foe, dt){
    var before = f.aiPlan;
    _ai(f, foe, dt);
    if (!duel() || !f.ai) return;
    var inp = f.input, pl = f.aiPlan, dist = Math.abs(foe.x - f.x);
    inp.throw = false; inp.special = false;
    if (pl && pl !== before && f.onGround && foe.onGround && dist < 96 && foe.state !== "down" && foe.state !== "getup" && foe.state !== "hit"){
      if (Math.random() < (foe.state === "block" ? 0.45 : 0.09) * (0.5 + f.ai.aggro)){
        for (var k in pl) pl[k] = false;
        pl.throw = true; if (Math.random() < 0.4) pl[foe.x > f.x ? "left" : "right"] = true;
        for (var j in inp) inp[j] = !!pl[j];
      }
    }
    if (pl && pl.throw){ inp.throw = !f.prev.throw; pl.throw = false; }
    if (!f.onGround && inp.kick && Math.random() < 0.4){ inp.kick = false; inp.special = true; }
  };

  window.EraArts = { AIR: AIR, breakGrab: breakGrab };
})();
