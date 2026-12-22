/* Era Clash painted effects. Everything here is a brush mark: ribbons that follow the limb that is really moving, ink that bursts out of a
 * blow, dust kicked by feet and falling bodies, and each people's own ornament turning behind its great moves.
 * It reads the fight and never writes to it (state is kept here, by corner), so online play does not have to carry any of it. */
(function(){
  "use strict";
  var TAU = Math.PI * 2, hist = {}, puffs = [], seen = {}, heavy = 0, LIMBS = ["F", "R", "f", "g"];
  function hash(n){ var s = Math.sin(n * 91.7 + 3.1) * 43758.5453; return s - Math.floor(s); }
  function P(x, y, z){ if (window.ARENA && ARENA.live) return ARENA.project(x, GROUND - y, z || 0); return { x: x - game.camX, y: y, s: 1 }; }
  function key(f){ return f.slot || (f === game.p2 ? 2 : f === game.p1 ? 1 : f.char.id + (f.eid || "")); }
  function rgb(hex){ var n = parseInt(String(hex).replace("#", "").slice(0, 6), 16); return isNaN(n) ? [255, 226, 170] : [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function css(c, a){ return "rgba(" + (c[0] | 0) + "," + (c[1] | 0) + "," + (c[2] | 0) + "," + a + ")"; }
  function sigColor(f){ var M = MOVES[f.move]; return rgb(M && M._sigStyle ? M._sigStyle.color : f.char.accent); }

  /* ---------------------------------------------------------------- the brush ribbon */
  function trace(f, posed){
    if (EraFX.quiet || !posed || !posed.limbs) return;
    var k = key(f), H = hist[k] || (hist[k] = { F: [], R: [], f: [], g: [], T: [] }), t = game.time, mv = f.state === "attack" ? MOVES[f.move] : null;
    var live = mv && f.stateT > mv.startup * .55 && f.stateT < mv.startup + mv.active + .06, w = posed.tip && (f.move === "weapon" || f.move === "super");
    var set = LIMBS.map(function(n){ return [n, posed.limbs[n][0], posed.limbs[n][1]]; }); if (w) set.push(["T", posed.hand, posed.tip]);
    set.forEach(function(L){
      var A = H[L[0]], a = L[1], b = L[2], last = A[A.length - 1]; if (last && last.t === t) return;
      var p = { x: f.x + f.facing * b[0], y: f.y + b[1], ix: f.x + f.facing * (a[0] * .55 + b[0] * .45), iy: f.y + a[1] * .55 + b[1] * .45, t: t, z: f.gz || 0, v: 0, on: live };
      if (last && t > last.t && t - last.t < .08){ var rx = p.x - last.x - (f.x - (H.fx || f.x)), ry = p.y - last.y - (f.y - (H.fy || f.y)); p.v = Math.hypot(rx, ry) / (t - last.t); }   /* speed against the body, so only a swinging limb paints */
      A.push(p); while (A.length > 14 || (A.length && t - A[0].t > .15)) A.shift();
    });
    H.fx = f.x; H.fy = f.y;
    if (!(window.ARENA && ARENA.live)) ribbons(f, 0);
  }
  function ribbons(f){
    var H = hist[key(f)]; if (!H) return; var mv = f.state === "attack" ? MOVES[f.move] : null, col = sigColor(f), big = mv && (mv.dmg >= 10 || mv.hits || mv._sig), t = game.time;
    ["F", "R", "f", "g", "T"].forEach(function(n){
      var A = H[n].filter(function(p){ return p.on && t - p.t < .15; }); if (A.length < 3) return;
      var peak = 0; A.forEach(function(p){ peak = Math.max(peak, p.v); }); var a0 = clamp((peak - 420) / 900, 0, 1); if (a0 <= .02) return;
      var out = [], inn = [];
      for (var i = 0; i < A.length - 1; i++) for (var u = 0; u < 3; u++){                     /* a smooth curve through the frames */
        var p0 = A[Math.max(0, i - 1)], p1 = A[i], p2 = A[i + 1], p3 = A[Math.min(A.length - 1, i + 2)], q = u / 3;
        var cr = function(k){ return .5 * (2 * p1[k] + (p2[k] - p0[k]) * q + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * q * q + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * q * q * q); };
        var ox = cr("x"), oy = cr("y"), ix = cr("ix"), iy = cr("iy"), g = (i + q) / (A.length - 1), reach = big ? 1.16 : 1.06;
        var o = P(ix + (ox - ix) * reach, iy + (oy - iy) * reach, p1.z), m = P(ox + (ix - ox) * g, oy + (iy - oy) * g, p1.z); if (!o || !m) return; o.g = g; out.push(o); inn.push(m);
      }
      var N = out.length; if (N < 4) return;
      function band(r0, r1, style, alpha){ ctx.globalAlpha = alpha * a0; ctx.fillStyle = style; ctx.beginPath(); for (var i = 0; i < N; i++){ var x = inn[i].x + (out[i].x - inn[i].x) * r1, y = inn[i].y + (out[i].y - inn[i].y) * r1; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        for (i = N - 1; i >= 0; i--) ctx.lineTo(inn[i].x + (out[i].x - inn[i].x) * r0, inn[i].y + (out[i].y - inn[i].y) * r0); ctx.fill(); }
      ctx.save();
      band(.1, 1.09, "rgb(24,14,10)", .34);                                                       /* ink under the colour */
      band(.22, 1, css(col, 1), big ? .74 : .5); band(.70, 1, css([(col[0] + 510) / 3, (col[1] + 500) / 3, (col[2] + 470) / 3], 1), .85);
      ctx.lineCap = "round";                                                                       /* bristles: broken streaks, the dry end of the stroke */
      for (var b = 0; b < 7; b++){ var r = .12 + b * .13 + hash(b + (f.moveN || 0)) * .05, from = Math.floor(N * (.05 + .5 * hash(b * 7 + n.charCodeAt(0)))); ctx.globalAlpha = a0 * .55; ctx.strokeStyle = b % 2 ? "rgba(26,14,8,.8)" : "rgba(255,248,228,.95)"; ctx.lineWidth = (1 + 2 * hash(b * 3)) * out[0].s; ctx.beginPath();
        for (var i2 = from; i2 < N; i2++){ var xx = inn[i2].x + (out[i2].x - inn[i2].x) * r, yy = inn[i2].y + (out[i2].y - inn[i2].y) * r; if (i2 === from) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy); } ctx.stroke(); }
      ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = .9 * a0; ctx.strokeStyle = "#fff6e0"; for (i2 = 1; i2 < N; i2++){ ctx.lineWidth = (big ? 4.5 : 3) * out[i2].g * out[i2].s; ctx.beginPath(); ctx.moveTo(out[i2 - 1].x, out[i2 - 1].y); ctx.lineTo(out[i2].x, out[i2].y); ctx.stroke(); }
      ctx.restore();
    });
  }

  /* ---------------------------------------------------------------- a blow lands: a burst of ink, then the colour, then a torn ring */
  function star(r0, r1, n, seed, q){ ctx.beginPath(); for (var i = 0; i < n * 2; i++){ var a = (i + hash(seed + i) * .7) / (n * 2) * TAU, r = i % 2 ? r0 * (.8 + .4 * hash(seed + i * 3)) : r1 * (.55 + .75 * hash(seed + i * 5)) * q; if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
  function flashes(){
    game.hitFlashes.forEach(function(h){
      var p = P(h.x, h.y, 0); if (!p) return; var u = clamp(h.t / h.life, 0, 1), q = 1 - u, seed = (Math.abs(h.x * 7.3 + h.y * 3.1 + h.size) | 0) % 997, c = rgb(h.color);
      ctx.save(); ctx.translate(p.x, p.y); ctx.scale(p.s, p.s);
      if (h.ring){                                                                                /* one sweep of a loaded brush round the blow */
        var R = h.size * (.55 + 1.5 * Math.pow(u, .55)); ctx.scale(1, .82); ctx.lineCap = "round";
        for (var i = 0; i < 26; i++){ var a = seed + i / 26 * 5.7, thick = Math.sin(i / 26 * Math.PI) * h.size * .2 * q, a2 = a + .25; ctx.globalAlpha = q * .95; ctx.strokeStyle = "rgba(20,12,8,.55)"; ctx.lineWidth = thick + 4; ctx.beginPath(); ctx.arc(0, 0, R, a, a2); ctx.stroke(); }
        for (i = 0; i < 26; i++){ a = seed + i / 26 * 5.7; thick = Math.sin(i / 26 * Math.PI) * h.size * .2 * q; ctx.strokeStyle = h.color; ctx.lineWidth = thick + 1; ctx.beginPath(); ctx.arc(0, 0, R, a, a + .25); ctx.stroke(); }
        for (i = 0; i < 9; i++){ a = seed + i * 2.4; var rr = R * (1.08 + .4 * hash(seed + i) * u); ctx.fillStyle = i % 2 ? h.color : "#1a100a"; ctx.beginPath(); ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, (1.5 + 4 * hash(seed + i * 2)) * q, 0, TAU); ctx.fill(); }
      } else {
        var s = h.size * 1.12, grow = .6 + .7 * Math.pow(u, .4); ctx.rotate(seed); ctx.globalAlpha = Math.min(1, q * 1.8);
        ctx.fillStyle = "rgba(20,12,8,.9)"; star(s * .5, s * 1.42, 11, seed, grow); ctx.fillStyle = css(c, 1); star(s * .4, s * 1.16, 11, seed, grow); ctx.fillStyle = "#fffdf4"; star(s * .24, s * .72, 9, seed + 5, grow * q);
        for (i = 0; i < 12; i++){ a = hash(seed + i) * TAU; rr = s * (1 + 1.5 * hash(seed + i * 3)) * Math.pow(u, .5); ctx.fillStyle = i % 3 ? "#1a100a" : css(c, 1); ctx.beginPath(); ctx.ellipse(Math.cos(a) * rr, Math.sin(a) * rr, (2 + 5 * hash(i + seed)) * q, 2.4 * q, a, 0, TAU); ctx.fill(); }
      }
      ctx.restore();
    });
  }

  /* ---------------------------------------------------------------- dust, in soft brush blobs */
  function dust(x, z, n, power, dir){ if (puffs.length > 90) return; for (var i = 0; i < n; i++){ var a = Math.random() * Math.PI, sp = power * (.3 + Math.random() * .7); puffs.push({ x: x + (Math.random() - .5) * 26, y: 4, z: (z || 0) + (Math.random() - .5) * 46, vx: Math.cos(a) * sp + (dir || 0) * power * .6, vy: Math.sin(a) * sp * .42, r: 7 + Math.random() * 13, t: 0, life: .45 + Math.random() * .5, k: Math.random() * 99 }); } }
  function draw(dt){
    var st = stageById(game.stageId), wet = game.wx && game.wx.kind !== "dust" ? game.wx.wet : 0, c = rgb(st.fg2).map(function(v){ return Math.min(255, v * 1.1 + 74); }), wd = game.wx ? game.wx.wind : 0;
    for (var i = puffs.length - 1; i >= 0; i--){ var p = puffs[i]; p.t += dt; if (p.t > p.life){ puffs.splice(i, 1); continue; } var k = Math.exp(-3.4 * dt); p.vx = p.vx * k + wd * 60 * dt; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt;
      var u = p.t / p.life, q = P(p.x, GROUND - p.y, p.z); if (!q) continue; var r = p.r * (.6 + 1.7 * u) * q.s; ctx.globalAlpha = .42 * (1 - u); ctx.fillStyle = wet > .4 ? "rgba(214,228,240,1)" : css(c, 1); ctx.beginPath();
      for (var j = 0; j < 9; j++){ var a = j / 9 * TAU, rr = r * (.8 + .34 * hash(p.k + j)); if (j) ctx.lineTo(q.x + Math.cos(a) * rr, q.y + Math.sin(a) * rr * .68); else ctx.moveTo(q.x + Math.cos(a) * rr, q.y + Math.sin(a) * rr * .68); } ctx.closePath(); ctx.fill(); }
    ctx.globalAlpha = 1; heavy = Math.max(0, heavy - dt * 4.5);
  }

  /* ---------------------------------------------------------------- the seal: each people's ornament, turning behind its great moves */
  var SEAL = {
    samurai: ["petal", 16], viking: ["knot", 8], knight: ["fleur", 8], jaguar: ["step", 12], monk: ["wave", 8], gladiator: ["laurel", 18], shaka: ["shield", 12], nzinga: ["lozenge", 12], amanirenas: ["pyramid", 14],
    lapulapu: ["wave", 10], hangtuah: ["petal", 8], naresuan: ["flame", 14], tecumseh: ["feather", 16], lautaro: ["step", 8], zumbi: ["lozenge", 9]
  };
  var MARK = {
    petal: function(){ ctx.moveTo(0, 0); ctx.quadraticCurveTo(-15, -22, 0, -44); ctx.quadraticCurveTo(15, -22, 0, 0); },
    knot: function(){ ctx.moveTo(-18, 0); ctx.bezierCurveTo(-18, -46, 18, -8, 18, -46); ctx.lineTo(12, -46); ctx.bezierCurveTo(12, -14, -24, -48, -24, 0); },
    fleur: function(){ ctx.moveTo(-5, 0); ctx.quadraticCurveTo(-4, -16, -17, -24); ctx.quadraticCurveTo(-7, -28, -5, -20); ctx.quadraticCurveTo(-9, -36, 0, -48); ctx.quadraticCurveTo(9, -36, 5, -20); ctx.quadraticCurveTo(7, -28, 17, -24); ctx.quadraticCurveTo(4, -16, 5, 0); },
    step: function(){ [[-18, 0], [-18, -12], [-12, -12], [-12, -24], [-6, -24], [-6, -38], [6, -38], [6, -24], [12, -24], [12, -12], [18, -12], [18, 0]].forEach(function(p, i){ if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); },
    wave: function(){ ctx.moveTo(-24, 0); ctx.quadraticCurveTo(-18, -34, 10, -34); ctx.quadraticCurveTo(24, -32, 20, -20); ctx.quadraticCurveTo(8, -28, 2, -16); ctx.quadraticCurveTo(-2, -4, 24, 0); },
    laurel: function(){ ctx.moveTo(-8, 0); ctx.quadraticCurveTo(-14, -26, 10, -40); ctx.quadraticCurveTo(14, -14, -8, 0); },
    shield: function(){ ctx.moveTo(0, 0); ctx.quadraticCurveTo(-16, -23, 0, -46); ctx.quadraticCurveTo(16, -23, 0, 0); ctx.moveTo(-2, -8); ctx.lineTo(2, -8); ctx.lineTo(2, -38); ctx.lineTo(-2, -38); },
    lozenge: function(){ ctx.moveTo(0, 0); ctx.lineTo(-14, -21); ctx.lineTo(0, -42); ctx.lineTo(14, -21); ctx.closePath(); ctx.moveTo(0, -11); ctx.lineTo(7, -21); ctx.lineTo(0, -31); ctx.lineTo(-7, -21); },
    pyramid: function(){ ctx.moveTo(-15, 0); ctx.lineTo(0, -44); ctx.lineTo(15, 0); ctx.closePath(); ctx.moveTo(-5, -4); ctx.lineTo(5, -4); ctx.lineTo(0, -22); },
    flame: function(){ ctx.moveTo(-10, 0); ctx.bezierCurveTo(-18, -20, 4, -24, -3, -46); ctx.bezierCurveTo(20, -30, 12, -10, 10, 0); },
    feather: function(){ ctx.moveTo(-2, 0); ctx.quadraticCurveTo(-13, -26, 2, -52); ctx.quadraticCurveTo(12, -26, 2, 0); }
  };
  function seal(f, z){
    var M = f.state === "attack" && MOVES[f.move], ex = M && M._sig && M._sig.isEx, sup = f.move === "super" && f.state === "attack", c = game.cine, cin = c && c.att === f && c.kind === "super" && c.shot <= 1; if (!ex && !sup && !cin && !(f.state === "win")) return;
    var S = SEAL[f.char.id] || ["petal", 12], a = cin ? Math.min(1, c.u * 3) : f.state === "win" ? Math.min(.6, f.stateT * 1.2) : clamp(f.stateT / .1, 0, 1) * clamp((M.startup + M.active + M.recovery * .5 - f.stateT) / .15, 0, 1); if (a <= 0) return;
    var p = P(f.x, f.y - 88, z - 26); if (!p) return; var col = sigColor(f), T = game.time, sq = window.ARENA && ARENA.live ? ARENA.basis.sq : 1;
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(p.s * sq * (.82 + .18 * a), p.s * (.82 + .18 * a)); ctx.globalAlpha = a;
    var g = ctx.createRadialGradient(0, 0, 20, 0, 0, 190); g.addColorStop(0, css(col, .5)); g.addColorStop(1, css(col, 0)); ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 190, 0, TAU); ctx.fill(); ctx.globalCompositeOperation = "source-over";
    [[104, 1, .5], [150, .72, -.32]].forEach(function(r, ri){ var n = S[1] + ri * 4; ctx.save(); ctx.rotate(T * r[2]); for (var i = 0; i < n; i++){ ctx.save(); ctx.rotate(i / n * TAU); ctx.translate(0, -r[0]); ctx.scale(r[1], r[1]); ctx.beginPath(); MARK[S[0]](); ctx.lineWidth = 5; ctx.strokeStyle = "rgba(22,12,6,.6)"; ctx.stroke(); ctx.fillStyle = ri ? "rgba(255,240,206,.8)" : css(col, .92); ctx.fill("evenodd"); ctx.restore(); }
      ctx.lineWidth = 3; ctx.strokeStyle = css(col, .9); ctx.beginPath(); ctx.arc(0, 0, r[0] - 5, 0, TAU); ctx.stroke(); ctx.restore(); });
    ctx.restore();
  }

  function under(f, z){ seal(f, z); }
  function over(f, z){
    var k = key(f), s = seen[k] || (seen[k] = {}), t = game.time;
    if (s.air && f.onGround){ var hard = f.state === "hit" || f.state === "ko" || f.state === "down" || s.vy > 620; dust(f.x, z, hard ? 16 : 6, hard ? 250 : 120); if (hard) heavy = Math.max(heavy, .4); }
    if (f.state === "dash" && s.st !== "dash") dust(f.x, z, 8, 190, -Math.sign(f.vx || f.facing));
    if (f.onGround && f.state === "walk" && t - (s.step || 0) > .24){ s.step = t; dust(f.x, z, 1, 40, -f.facing); }
    if (f.state === "attack" && s.mv !== f.move && f.onGround && MOVES[f.move] && MOVES[f.move]._sig) dust(f.x, z, 7, 170, -f.facing);
    if ((f.hurtFlash || 0) > .3 && !(s.hf > .3) && s.hp - f.hp >= 9) heavy = 1;
    s.air = !f.onGround; s.vy = f.vy; s.st = f.state; s.mv = f.state === "attack" ? f.move : null; s.hf = f.hurtFlash || 0; s.hp = f.hp;
    ribbons(f);
  }
  /* a heavy blow drags ink in from the edges of the page */
  function screen(){
    if (heavy <= .02 || game.cine) return; var a = heavy * heavy; ctx.save(); ctx.globalAlpha = .5 * a; ctx.fillStyle = "#140c08";
    for (var i = 0; i < 34; i++){ var an = (i + hash(i) * .8) / 34 * TAU, w = .018 + .03 * hash(i * 3), r = 470 - 150 * a * hash(i * 5 + 1); ctx.beginPath(); ctx.moveTo(VIEW_W / 2 + Math.cos(an) * r, VIEW_H / 2 + Math.sin(an) * r * .62); ctx.lineTo(VIEW_W / 2 + Math.cos(an - w) * 760, VIEW_H / 2 + Math.sin(an - w) * 560); ctx.lineTo(VIEW_W / 2 + Math.cos(an + w) * 760, VIEW_H / 2 + Math.sin(an + w) * 560); ctx.fill(); }
    ctx.restore();
  }
  window.EraFX = { trace: trace, under: under, over: over, draw: draw, flashes: flashes, screen: screen, dust: dust, quiet: false };
})();
