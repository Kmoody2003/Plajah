/* Era Clash training mode and per-fighter move lists.
 *
 * Training: pick your warrior and a dummy, then fight one endless round. Nobody can be knocked out, the clock stands still, and the
 * dummy's health comes back once a combo ends. A panel shows the frame data of the last blow that connected (startup, active and
 * recovery frames, damage, how far ahead you are after it lands or is blocked), the combo count and its damage, and your last inputs.
 * The dummy can stand, guard, guard after the first hit, jump, or fight back as the CPU. Positions reset to mid-arena or a corner.
 *
 * Move list: each warrior's own page, opened from Controls > Move List (on the select screen it shows the warrior you're on, in a
 * fight your own): fighting art and style, the four signature specials with their buttons and frame data, the EX art, the cinematic
 * super, the mash specials, and the shared command moves.
 *
 * Frame counts are 60 per second of real time. The fight runs at GAME_SPEED, so a move's own seconds are divided by it.
 * Loaded after the game's script, like netplay.js.
 */
(function(){
  "use strict";
  var FPS = 60;
  function fr(sec){ return Math.max(0, Math.round((sec || 0) / GAME_SPEED * FPS)); }
  function esc(t){ return String(t == null ? "" : t).replace(/[&<>"]/g, function(c){ return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function sgn(n){ return n > 0 ? "+" + n : n < 0 ? "\u2212" + (-n) : "0"; }

  var TR = window.TR = {
    dummy: "stand",            /* stand | block | blockAfter | jump | cpu */
    meter: "full",             /* full | normal */
    refill: true,
    last: null, combo: { n: 0, dmg: 0 }, inputs: [], hitAt: -9, idleAt: 0
  };
  function on(){ return game.mode === "training" && game.screen === "fight" && game.p1 && game.p2; }

  /* ---------------- frame data ---------------- */
  function moveFrames(key){
    var M = MOVES[key]; if (!M) return null;
    return { s: fr(M.startup), a: fr(M.active), r: fr(M.recovery), dmg: M.dmg, hits: M.hits || 1, name: M.name };
  }

  /* ---------------- the hit hook: nobody dies, and every connected blow is measured ---------------- */
  var BUF = 100000;
  var _applyHit = applyHit;
  applyHit = function(att, def, moveKey){
    if (!on() || !att || !def) return _applyHit(att, def, moveKey);
    var before = def.hp, wasBlock = def.state === "block";
    var attMove = att.state === "attack" ? att.move : null, attT = att.stateT;
    def.hp += BUF;
    try { _applyHit(att, def, moveKey); }
    finally {
      var dealt = Math.max(0, before + BUF - def.hp);
      def.hp = Math.max(1, before - dealt); def.dead = false;
      if (att.hp > att.maxHp) att.hp = att.maxHp;
    }
    var M = MOVES[moveKey] || {};
    var remaining = attMove === moveKey ? Math.max(0, (M.startup || 0) + (M.active || 0) + (M.recovery || 0) - attT) : 0;
    var blocked = wasBlock && def.state === "block";
    var hit = def.state === "hit";
    var knock = hit && def.knock;
    if (att === game.p1){
      TR.last = {
        key: moveKey, name: M.name || moveKey, f: moveFrames(moveKey), dmg: dealt, blocked: blocked, armored: !hit && !blocked,
        adv: blocked ? -fr(remaining) : hit && !knock ? fr((def.stunDur || 0) - remaining) : null, knock: knock
      };
      if (hit){
        if ((def.comboN || 0) <= 1) TR.combo = { n: 0, dmg: 0 };
        TR.combo.n = def.comboN || 1; TR.combo.dmg += dealt;
      }
      TR.hitAt = game.time;
    }
    if (def === game.p2 && hit) TR.dummyHitAt = game.time;
  };

  /* ---------------- dummy and rules, each fight frame ---------------- */
  var _gather = gatherInputs;
  gatherInputs = function(){
    if (!on()) return _gather();
    var p1 = game.p1.input, p2 = game.p2.input, k;
    for (k in p1) p1[k] = false;
    [kbP1, padIn1, isTouch() ? touchIn : null].forEach(function(src){ if (src) for (var k2 in src) if (src[k2]) p1[k2] = true; });
    var d = game.p2;
    d.ai = TR.dummy === "cpu" ? DIFFS.normal : null;
    if (TR.dummy === "cpu"){ aiUpdate(d, game.p1, 1 / 60); return; }
    for (k in p2) p2[k] = false;
    if (TR.dummy === "block") p2.block = true;
    else if (TR.dummy === "blockAfter") p2.block = game.time - (TR.dummyHitAt || -9) < 1.1 && d.state !== "hit";
    else if (TR.dummy === "jump") p2.jump = d.onGround && d.state !== "hit" && d.state !== "down" && d.state !== "getup";
  };

  var _relics = relicsUpdate;
  relicsUpdate = function(){ if (on()) return; return _relics.apply(this, arguments); };

  var _step = stepFight;
  stepFight = function(dt){
    if (!on()) return _step(dt);
    game.timer = 99;
    if (TR.meter === "full"){ game.p1.meter = 100; }
    _step(dt);
    [game.p1, game.p2].forEach(function(f){
      if (f.dead || f.hp <= 0){ f.dead = false; f.hp = Math.max(1, f.hp); }
    });
    if (game.phase === "koWait" || game.phase === "roundEnd"){ game.phase = "fight"; game.phaseT = 0; }
    /* health comes back once the combo is over and the dummy is on its feet again */
    var d = game.p2, free = d.state !== "hit" && d.state !== "down" && d.state !== "getup";
    if (!free) TR.idleAt = game.time;
    if (TR.refill && free && game.time - TR.idleAt > 0.9){
      if (d.hp < d.maxHp) d.hp = d.maxHp;
      if (game.p1.hp < game.p1.maxHp && game.p1.state !== "hit") game.p1.hp = game.p1.maxHp;
    }
    recordInput(game.p1.input);
    drawPanel();
  };

  /* ---------------- inputs ---------------- */
  var BTN = [["punch", "P"], ["kick", "K"], ["spPunch1", "S1"], ["spPunch2", "S2"], ["spKick1", "S3"], ["spKick2", "S4"], ["uppercut", "UP"], ["sweep", "SW"], ["special", "SP"], ["throw", "TH"], ["weapon", "W"], ["super", "SU"], ["dash", "D"], ["heavyP", "HP"], ["heavyK", "HK"], ["rise", "RK"], ["rush", "FR"], ["spin", "CY"]];
  function inputLabel(inp){
    var f = game.p1 ? game.p1.facing : 1;
    var fwd = f > 0 ? inp.right : inp.left, back = f > 0 ? inp.left : inp.right;
    var dir = inp.jump ? (fwd ? "\u2197" : back ? "\u2196" : "\u2191") : inp.block ? (fwd ? "\u2198" : back ? "\u2199" : "\u2193") : fwd ? "\u2192" : back ? "\u2190" : "\u00b7";
    var b = BTN.filter(function(x){ return inp[x[0]]; }).map(function(x){ return x[1]; }).join("+");
    return dir + (b ? " " + b : "");
  }
  function recordInput(inp){
    var lab = inputLabel(inp), top = TR.inputs[0];
    if (top && top.lab === lab){ top.t1 = game.time; return; }
    TR.inputs.unshift({ lab: lab, t0: game.time, t1: game.time });
    if (TR.inputs.length > 14) TR.inputs.pop();
  }

  /* ---------------- panel ---------------- */
  var css = document.createElement("style");
  css.textContent = [
    "#trPanel{position:absolute;left:10px;top:92px;width:214px;font:600 11.5px/1.45 ui-monospace,Menlo,Consolas,monospace;color:#f1e4c4;background:rgba(14,9,3,.72);border:1px solid rgba(201,151,63,.55);border-radius:6px;padding:8px 10px;pointer-events:none;z-index:25;display:none}",
    "#trPanel h4{margin:0 0 4px;font:700 11px Cinzel,serif;letter-spacing:.08em;color:#e7b95a}",
    "#trPanel .big{font-size:13px;color:#fff3d0}#trPanel .pos{color:#8fe39a}#trPanel .neg{color:#ff9a7a}#trPanel .dim{color:#a8977a}",
    "#trInputs{position:absolute;left:232px;top:92px;width:92px;font:600 11px/1.5 ui-monospace,Menlo,Consolas,monospace;color:#f1e4c4;background:rgba(14,9,3,.6);border-radius:6px;padding:6px 8px;pointer-events:none;z-index:25;display:none}",
    "#trInputs div{display:flex;justify-content:space-between}#trInputs b{color:#a8977a;font-weight:600}",
    "#trBar{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);display:none;gap:6px;align-items:center;flex-wrap:wrap;justify-content:center;z-index:26;max-width:96%}",
    "#trBar .tb{font:700 11.5px Cinzel,serif;letter-spacing:.04em;padding:5px 9px;border-radius:4px;cursor:pointer;border:1.5px solid rgba(201,151,63,.6);background:rgba(20,13,4,.78);color:#d8c193}",
    "#trBar .tb.sel{background:#c9973f;color:#241806;border-color:#c9973f}#trBar .lbl{font:700 10.5px Cinzel,serif;color:#e7b95a;letter-spacing:.08em;margin-left:6px}",
    ".fm-head{display:flex;align-items:center;gap:10px;justify-content:space-between;margin-bottom:6px}",
    ".fm-head h3{margin:0;font-size:17px}.fm-head .fm-nav{font:700 15px Cinzel,serif;padding:2px 10px}",
    ".fm-style{font-size:12.5px;color:#d8c9a6;margin:2px 0 8px;text-align:left}.fm-style b{color:#f0c96e}",
    ".fm-t{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:10px}.fm-t th{font:700 10.5px Cinzel,serif;color:#e7b95a;text-align:left;padding:3px 4px;border-bottom:1px solid rgba(201,151,63,.4)}",
    ".fm-t td{padding:3px 4px;border-bottom:1px solid rgba(201,151,63,.14);text-align:left;vertical-align:top}.fm-t td.n{font-family:ui-monospace,Menlo,monospace;text-align:right;white-space:nowrap}",
    ".fm-tag{display:inline-block;font-size:10px;padding:0 5px;margin:1px 2px 0 0;border-radius:3px;background:rgba(201,151,63,.22);color:#f3d79a}",
    ".fm-sec{font:700 12px Cinzel,serif;color:#e7b95a;text-align:left;margin:8px 0 2px;letter-spacing:.06em}"
  ].join("\n");
  document.head.appendChild(css);
  var wrap = document.getElementById("stageWrap") || document.body;
  var panel = document.createElement("div"); panel.id = "trPanel"; wrap.appendChild(panel);
  var inputsEl = document.createElement("div"); inputsEl.id = "trInputs"; wrap.appendChild(inputsEl);
  var bar = document.createElement("div"); bar.id = "trBar"; wrap.appendChild(bar);

  var drawAt = 0;
  function drawPanel(){
    var now = performance.now(); if (now - drawAt < 90) return; drawAt = now;
    var L = TR.last, h = "<h4>LAST BLOW</h4>";
    if (!L) h += '<div class="dim">Land a blow on the dummy to see its frame data.</div>';
    else {
      h += '<div class="big">' + esc(L.name) + "</div>";
      if (L.f) h += '<div>Startup <b>' + L.f.s + "f</b> · Active <b>" + L.f.a + "f</b></div><div>Recovery <b>" + L.f.r + "f</b>" + (L.f.hits > 1 ? " · " + L.f.hits + " hits" : "") + "</div>";
      h += "<div>Damage <b>" + L.dmg + "</b>" + (L.blocked ? " (guarded)" : L.armored ? " (armor)" : "") + "</div>";
      if (L.knock) h += '<div>On hit <span class="pos">knockdown</span></div>';
      else if (L.adv != null) h += "<div>" + (L.blocked ? "On block " : "On hit ") + '<span class="' + (L.adv >= 0 ? "pos" : "neg") + '">' + sgn(L.adv) + "f</span></div>";
    }
    h += '<h4 style="margin-top:7px">COMBO</h4><div class="big">' + (TR.combo.n || 0) + " hit" + (TR.combo.n === 1 ? "" : "s") + " · " + Math.round(TR.combo.dmg) + " dmg</div>";
    h += '<div class="dim">Dummy ' + Math.round(game.p2.hp) + " / " + game.p2.maxHp + "</div>";
    panel.innerHTML = h;
    inputsEl.innerHTML = TR.inputs.map(function(e){ return "<div><span>" + esc(e.lab) + "</span><b>" + Math.max(1, Math.round((e.t1 - e.t0) * FPS)) + "</b></div>"; }).join("");
  }

  function buildBar(){
    var opts = [["stand", "Stand"], ["block", "Guard"], ["blockAfter", "Guard after hit"], ["jump", "Jump"], ["cpu", "Fight back"]];
    bar.innerHTML = '<span class="lbl">DUMMY</span>' + opts.map(function(o){ return '<button class="tb' + (TR.dummy === o[0] ? " sel" : "") + '" data-d="' + o[0] + '">' + o[1] + "</button>"; }).join("") +
      '<span class="lbl">METER</span><button class="tb' + (TR.meter === "full" ? " sel" : "") + '" data-m="full">Full</button><button class="tb' + (TR.meter === "normal" ? " sel" : "") + '" data-m="normal">Earned</button>' +
      '<span class="lbl">RESET</span><button class="tb" data-r="mid">Middle</button><button class="tb" data-r="corner">Corner</button>' +
      '<button class="tb" data-ml="1">Move List</button>';
  }
  bar.addEventListener("click", function(e){
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    sfx("click");
    if (b.dataset.d){ TR.dummy = b.dataset.d; buildBar(); }
    else if (b.dataset.m){ TR.meter = b.dataset.m; buildBar(); }
    else if (b.dataset.r) resetPositions(b.dataset.r);
    else if (b.dataset.ml){ if (!game.paused) togglePause(); openControls("moves"); }
    b.blur();
  });
  function resetPositions(where){
    if (!on()) return;
    var a = game.p1, d = game.p2;
    var px = where === "corner" ? WORLD_W - 330 : WORLD_W / 2 - 110, dx = where === "corner" ? WORLD_W - 80 : WORLD_W / 2 + 110;
    [[a, px, 1], [d, dx, -1]].forEach(function(r){
      var f = r[0]; f.x = r[1]; f.y = groundY(f); f.vx = 0; f.vy = 0; f.onGround = true; f.state = "idle"; f.stateT = 0; f.move = null; f.facing = r[2];
      f.hp = f.maxHp; f.dead = false; f.knock = false; f.comboN = 0;
    });
    game.projectiles = []; game.sigProjectiles = [];
    game.camX = clamp((a.x + d.x) / 2 - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    TR.combo = { n: 0, dmg: 0 };
  }
  TR.reset = resetPositions;

  var _startMatch = startMatch;
  startMatch = function(p1, p2, stage){
    _startMatch(p1, p2, stage);
    var show = game.mode === "training";
    panel.style.display = inputsEl.style.display = show ? "block" : "none";
    bar.style.display = show ? "flex" : "none";
    if (!show) return;
    $("modeTag").textContent = "TRAINING";
    TR.last = null; TR.combo = { n: 0, dmg: 0 }; TR.inputs = [];
    game.phase = "fight"; game.phaseT = 0;
    buildBar(); resetPositions("mid");
  };
  var _leave = leaveMatchToMenu;
  leaveMatchToMenu = function(){ panel.style.display = inputsEl.style.display = bar.style.display = "none"; return _leave.apply(this, arguments); };
  /* the bar sits where the touch buttons go: on a touch screen it steps out of the way while the fight is live */
  setInterval(function(){ if (game.mode === "training" && game.screen === "fight") bar.style.display = isTouch() && !game.paused ? "none" : "flex"; }, 400);

  /* ---------------- menu and select ---------------- */
  var _selShow = selShowStep;
  selShowStep = function(){
    _selShow();
    if (game.mode !== "training" || sel.step === 3) return;
    $("selTitle").textContent = sel.step === 2 ? "Choose the Training Dummy" : "Training \u2014 Choose Your Warrior";
    $("selHint").textContent = sel.step === 2 ? "You fight as " + fighterById(sel.p1).name + ". Now pick who stands across from you." : "Pick the warrior you want to practise.";
  };
  var modeBtn = $("modeTraining");
  if (modeBtn) modeBtn.addEventListener("click", function(){ audio(); game.mode = "training"; sfx("click"); openSelect(); });

  /* ---------------- per-fighter move list ---------------- */
  var SLOT_KEYS = { spPunch1: ["Special (Num + / B)", "RB"], spPunch2: ["away + Special", "\u2190 RB"], spKick1: ["toward + Special", "\u2192 RB"], spKick2: ["down + Special", "\u2193 RB"], air: ["Special in the air", "RB air"] };
  var SLOT_ORDER = ["spPunch1", "spKick1", "spPunch2", "spKick2", "air"];
  var COMMANDS = [
    ["punch", "Punch", "X"], ["kick", "Kick", "A"], ["hook", "toward + Punch", "\u2192 X"], ["highKick", "toward + Kick", "\u2192 A"],
    ["backfist", "away + Punch", "\u2190 X"], ["pushKick", "away + Kick", "\u2190 A"], ["bodyBlow", "guard + Punch", "B + X"], ["lowKick", "guard + Kick", "B + A"],
    ["uppercut", "guard + toward + Punch, or jump + Punch", "B \u2192 X / L3"], ["sweep", "guard + toward + Kick", "B \u2192 A / R3"],
    ["airPunch", "Punch in the air", "X air"], ["flyKick", "Kick in the air", "A air"],
    ["risingKick", "jump + Kick together", "Y + A"], ["weapon", "Weapon (Level 2; always in Training)", "LB + RB"]
  ];
  /* the pad column when the Fighter layout is on */
  var PAD_FIGHTER = { bodyBlow: "\u2193 X", lowKick: "\u2193 A", uppercut: "\u2193 Y", sweep: "\u2193 B", risingKick: "R-stick \u2191", weapon: "R3" };
  var HEAVIES = [["heavyPunch", "Pad only", "Y"], ["heavyKick", "Pad only", "B"], ["heavyRound", "Pad only", "\u2192 B"]];
  function tags(sp, M, key){
    var t = [];
    if (sp){
      if (sp.proj) t.push("Projectile" + (sp.cd ? " \u00b7 " + sp.cd + " s cooldown" : ""));
      if (sp.armor) t.push("Armor");
      if (sp.guardBreak) t.push("Guard break");
      if (sp.knockdown) t.push("Knockdown");
      if (sp.evade) t.push("Evasive");
      if (sp.air) t.push("In the air");
      if ((sp.lunge || 0) >= 380) t.push("Long lunge");
      if (sp.up && sp.up <= -300) t.push("Launcher");
    } else if (M){
      if (KNOCKDOWN[key]) t.push("Knockdown");
      if (M.hits) t.push(M.hits + " hits");
    }
    return t.map(function(x){ return '<span class="fm-tag">' + x + "</span>"; }).join("");
  }
  function row(name, input, key, sp){
    var M = MOVES[key] || {};
    var f = moveFrames(key) || {};
    return "<tr><td><b>" + esc(name) + "</b><br>" + tags(sp, M, key) + "</td><td>" + input + '</td><td class="n">' + (M.dmg != null ? M.dmg : "") + '</td><td class="n">' + (f.s != null ? f.s + " / " + f.a + " / " + f.r : "") + "</td></tr>";
  }
  function moveListHtml(cid){
    var F = fighterById(cid), ST = STYLES[cid] || {}, SG = SIG_STYLES[cid];
    if (!F) return "";
    var h = '<div class="fm-head"><button class="btn ghost fm-nav" data-fm="-1" aria-label="Previous warrior">\u25c0</button><h3>' + esc(F.name) + " \u00b7 " + esc(F.title || "") + '</h3><button class="btn ghost fm-nav" data-fm="1" aria-label="Next warrior">\u25b6</button></div>';
    h += '<p class="fm-style"><b>' + esc(ST.art || "") + "</b> \u00b7 " + esc(ST.role || "") + (SG ? " \u00b7 " + esc(SG.styleName) : "") + "<br>" + esc(ST.play || "") + (SG ? " " + esc(SG.passiveDesc) + "." : "") + "</p>";
    var head = '<table class="fm-t"><tr><th>Move</th><th>Input (key / pad)</th><th>Dmg</th><th>Frames S / A / R</th></tr>';
    h += '<div class="fm-sec">SIGNATURE SPECIALS</div>' + head;
    SLOT_ORDER.forEach(function(slot){
      var sp = SG && SG.slots[slot], k = SLOT_KEYS[slot];
      if (sp) h += row(sp.name, k[0] + " \u00b7 " + k[1], sp.id, sp);
      else if (ST.moveMap && ST.moveMap[slot]) h += row(MOVES[ST.moveMap[slot]].name, k[0] + " \u00b7 " + k[1], ST.moveMap[slot], { proj: true, cd: 0.7 });
      else h += row(MOVES[slot].name, k[0] + " \u00b7 " + k[1], slot, null);
    });
    h += "</table>";
    var TH = window.EraMotion && EraMotion.THROWS[cid];
    if (TH){
      h += '<div class="fm-sec">THROWS</div>' + head;
      [["F", "Throw (Num . / Z) \u00b7 LB"], ["B", "away + Throw \u00b7 \u2190 LB"]].forEach(function(t){
        var key = "th" + t[0] + "_" + cid, g = moveFrames("grab");
        h += "<tr><td><b>" + esc(MOVES[key].name) + '</b><br><span class="fm-tag">Beats a guard</span></td><td>' + t[1] + '</td><td class="n">' + MOVES[key].dmg + '</td><td class="n">' + g.s + " / " + g.a + " / " + g.r + "</td></tr>";
      });
      h += "</table>";
    }
    h += '<div class="fm-sec">METER</div>' + head;
    if (SG && SG.exId) h += row(MOVES[SG.exId].name, "Punch + Kick at half meter \u00b7 RT", SG.exId, MOVES[SG.exId]._sig);
    h += "<tr><td><b>" + esc(F.superName || "Super") + '</b><br><span class="fm-tag">Cinematic</span></td><td>Punch + Kick at full meter (Level 4) \u00b7 RT</td><td class="n">' + MOVES["super"].dmg + '</td><td class="n">' + fr(MOVES["super"].startup) + " / " + fr(MOVES["super"].active) + " / " + fr(MOVES["super"].recovery) + "</td></tr>";
    h += row(MOVES.fury.name, "Mash Punch 5\u00d7" + (padFighter() ? " \u00b7 L3" : "") + " (" + (ST.mashCost || 33) + "% meter)", "fury", null);
    h += row(MOVES.cyclone.name, "Mash Kick 5\u00d7" + (padFighter() ? " \u00b7 R-stick \u2193" : "") + " (" + (ST.mashCost || 33) + "% meter)", "cyclone", null);
    h += "</table>";
    h += '<div class="fm-sec">COMMAND MOVES</div>' + head;
    (padFighter() ? COMMANDS.concat(HEAVIES) : COMMANDS).forEach(function(c){ h += row(MOVES[c[0]].name, esc(c[1]) + " \u00b7 " + (padFighter() && PAD_FIGHTER[c[0]] || c[2]), c[0], null); });
    h += "</table>";
    h += '<p class="mp-note">Frames are 60 per second: startup / active / recovery. Your exact advantage on hit and on block shows live in Training.</p>';
    return h;
  }
  TR.moveListHtml = moveListHtml;

  var fmBox = document.createElement("div"); fmBox.id = "fmList";
  var pm = $("pauseMoves");
  if (pm){ pm.insertBefore(fmBox, pm.firstChild); var oldH = pm.querySelector("h3"); if (oldH && oldH !== fmBox) oldH.textContent = "SHARED MOVES AND KEYS"; }
  var fmCid = null;
  function focusedCard(){
    var a = document.activeElement;
    var c = a && a.closest && a.closest(".char-card");
    return c ? c.getAttribute("data-id") : null;
  }
  function currentFighter(){
    if (game.screen === "fight" && game.p1){ var me = controlledFighter(); return me && me.char && me.char.id; }
    return focusedCard() || sel.p1 || fmCid || FIGHTERS[0].id;
  }
  function renderFm(cid){ fmCid = cid; fmBox.innerHTML = moveListHtml(cid); }
  fmBox.addEventListener("click", function(e){
    var b = e.target.closest && e.target.closest("[data-fm]"); if (!b) return;
    sfx("click");
    var ids = FIGHTERS.map(function(f){ return f.id; }), i = ids.indexOf(fmCid);
    renderFm(ids[(i + Number(b.getAttribute("data-fm")) + ids.length) % ids.length]);
  });
  var _ctlShow = ctlShowTab;
  ctlShowTab = function(tab){ if (tab === "moves") renderFm(currentFighter()); return _ctlShow(tab); };
})();
