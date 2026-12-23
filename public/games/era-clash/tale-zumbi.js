/* Zumbi's tale, "Ashes of the Free": the opening film and Part One's four missions. Story and sources: docs/era-clash-zumbi-campaign.md.
   Loaded last. The film draws on the game's own canvas: planes of the painted hills, ink scenery, and the rigged Zumbi.
   Palmares, Ganga Zumba and the raids are history. Inês, Kieza, Bento and Captain de Brito are invented. */
(function(){
  "use strict";
  var TAU = Math.PI * 2, sin = Math.sin, cos = Math.cos, W = 960, H0 = 540, TOP = 38, BOT = 452;
  function cl(x, a, b){ return x < a ? a : x > b ? b : x; }
  function ease(u){ u = cl(u, 0, 1); return u * u * (3 - 2 * u); }
  function mix(a, b, u){ return a + (b - a) * u; }
  function span(t, a, b){ return ease((t - a) / (b - a)); }
  function rnd(n){ var x = sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); }

  /* ================================================================ the four missions */
  var SOLDIER = "Soldier of the Raid", HUNTER = "Slave-Hunter";
  CAMPAIGNS.push({ warrior: "zumbi", title: "Ashes of the Free", film: true,
    era: "Brazil · Palmares, 1677 · Part One · Fiction laid over real history",
    intro: [
      "For most of a hundred years the hills behind Pernambuco had been free. People who broke out of the sugar mills climbed until the palms closed behind them, and there they planted, forged, traded, argued and raised children who had never been owned. The Portuguese called it Palmares and sent army after army to end it.",
      "Zumbi commanded its fighters. On the night it was his turn to watch the ridge, he went hunting instead. The raid climbed by the trail he had cut himself. (Palmares, its leaders and the raids are history. Zumbi's wife Inês, his daughter Kieza and Captain de Brito are invented for this tale.)"
    ],
    finale: [
      "Zumbi told them in the open, with everyone there: the watch he had not kept, the trail, the fire at the mill, the names of the people who had not come out. Nobody forgave him, and he had not asked. An old woman handed him a spade, because there were graves to dig and seed to get in before the rain.",
      "That night he climbed to the ridge and stood the whole watch, and Bento the woodcutter stood it with him. Far below, a rider was carrying a letter up from the coast. The governor was offering peace. Here Part One ends."
    ],
    chapters: [
      { title: "The Cold Hearth", place: "His village, still burning", stage: "palmares", music: "palmares-raid", allies: [],
        goal: "Drive out the looters", grit: [.2, 1.6], captives: [560, 1650, 2780],
        story: [
          "The looters had stayed behind the column to pick through the ash. There were not many of them. They had been told the men of this village were dead or in chains, and they had put down their weapons to carry more.",
          "Three neighbours were still roped by the burning wall. Zumbi had one name for the thing he wanted, and he did not know it yet. It was the name of whoever had lost a silver spur."
        ],
        foes: [
          { c: "viking", n: HUNTER, hp: 0.45, dm: 0.6 }, { c: "knight", n: SOLDIER, hp: 0.45, dm: 0.6 },
          { c: "viking", n: HUNTER, hp: 0.5, dm: 0.65 }, { c: "knight", n: SOLDIER, hp: 0.5, dm: 0.65 },
          { c: "viking", n: HUNTER, hp: 0.55, dm: 0.7 }, { c: "knight", n: "Looter with the Seed Chest", hp: 0.7, dm: 0.75 }
        ],
        beats: [
          { at: 0, who: "ZUMBI", s: "You are standing in my house." },
          { at: 1, who: "ROPED NEIGHBOUR", s: "They took forty of us down the hill. Zumbi, they can still be caught." },
          { at: 2, who: "LOOTER", s: "The spur? That's de Brito's. Captain de Brito. Let me go!" },
          { at: "won", who: "ZUMBI", s: "De Brito." }
        ] },
      { title: "The Trail He Cut", place: "The river ford, after dark", stage: "palmares", night: true, allies: [{ c: "nzinga", n: "Dandara" }],
        goal: "Stop the rearguard at the ford", grit: [.16, 1.75],
        story: [
          "Dandara of the lower villages caught up with him at the river. She had lost people that day too. She pointed at the mud. \"They never cast about for a path. Not once. They walked straight up your trail as if somebody held a lamp for them.\"",
          "Forty prisoners were half a day ahead on the coast road. The guide, whoever he was, could not be far. \"Which are we following?\" she asked. He was already in the water."
        ],
        foes: [
          { c: "knight", n: "Rearguard", hp: 0.5, dm: 0.7 }, { c: "knight", n: "Rearguard", hp: 0.55, dm: 0.7 },
          { c: "viking", n: HUNTER, hp: 0.6, dm: 0.75 }, { c: "knight", n: "Rearguard", hp: 0.55, dm: 0.75 }, { c: "viking", n: HUNTER, hp: 0.6, dm: 0.75 },
          { c: "viking", n: "Bush Captain", hp: 1.2, dm: 0.95, boss: true }, { c: "knight", n: "Rearguard", hp: 0.55, dm: 0.75 }
        ],
        beats: [
          { at: 0, who: "DANDARA", s: "Look at the mud. They never searched for a path. Somebody showed them yours." },
          { at: 1, who: "DANDARA", s: "The prisoners are on the coast road. We can still reach them." },
          { at: 2, who: "ZUMBI", s: "First I find who held the lamp." },
          { at: "won", who: "DANDARA", s: "Forty living people, Zumbi. And you are counting two dead ones." }
        ] },
      { title: "Cane Fire", place: "A sugar mill near Porto Calvo", stage: "ndongo", music: "palmares-raid", allies: [{ c: "nzinga", n: "Dandara" }],
        goal: "Reach the locked quarters", grit: [.28, 1.4], captives: [700, 1500, 1900, 2560, 2960],
        story: [
          "A cane field burns faster than a man can run. Zumbi knew it, and lit it anyway, because a captain will come out to save a harvest when he would never come out to fight. Then the wind went round.",
          "Behind the mill stood a long house with no windows and a bar across the door. That was where they had put the forty. He heard them before he saw it. De Brito was not there. He had not been there for two days."
        ],
        foes: [
          { c: "knight", n: "Mill Guard", hp: 0.55, dm: 0.75 }, { c: "viking", n: "Overseer", hp: 0.6, dm: 0.8 },
          { c: "knight", n: "Mill Guard", hp: 0.6, dm: 0.8 }, { c: "knight", n: "Mill Guard", hp: 0.6, dm: 0.8 }, { c: "viking", n: "Overseer", hp: 0.65, dm: 0.8 },
          { c: "viking", n: "Overseer with the Keys", hp: 0.9, dm: 0.9 }, { c: "knight", n: "Mill Guard", hp: 0.65, dm: 0.8 }
        ],
        beats: [
          { at: 0, who: "ZUMBI", s: "Come out and save your sugar, de Brito." },
          { at: 1, who: "DANDARA", s: "The wind has turned. Zumbi, the quarters are locked. There are people in there!" },
          { at: 2, who: "DANDARA", s: "You lit it. Help me break the door!" },
          { at: "won", who: "DANDARA", s: "Not all of them. Look at me. Not all of them came out." }
        ] },
      { title: "The Man Who Showed the Way", place: "The woodcutters' ridge", stage: "araucania", music: "palmares-raid", allies: [],
        goal: "Take the guide", grit: [.17, 1.75],
        story: [
          "Dandara had not spoken to him since the mill. She had only told him where the guide was: a woodcutter named Bento, on the high ridge, with de Brito's sergeant guarding him or keeping him, she could not tell which.",
          "Zumbi climbed with cane ash still in his hair. He had stopped sleeping. He thought that when this one man was dead, he might be able to."
        ],
        foes: [
          { c: "knight", n: SOLDIER, hp: 0.55, dm: 0.75 }, { c: "viking", n: HUNTER, hp: 0.6, dm: 0.8 },
          { c: "knight", n: SOLDIER, hp: 0.6, dm: 0.8 }, { c: "viking", n: HUNTER, hp: 0.65, dm: 0.8 },
          { c: "knight", n: "Sergeant Rolim", hp: 1.5, dm: 1.05, boss: true }
        ],
        beats: [
          { at: 0, who: "ZUMBI", s: "Give me the woodcutter and walk home." },
          { at: 1, who: "SOLDIER", s: "The sergeant has the other spur! Ask him about your village!" },
          { at: 2, who: "ROLIM", s: "The woodcutter? We had his boy. A man will show you any road for that." },
          { at: "won", who: "BENTO", s: "They had my son. Do it, then. Only not in front of him." },
          { at: "won", who: "", s: "In the dark behind the woodpile, a child blew a wooden whistle. Zumbi put the blade down." }
        ] }
    ] });

  /* ================================================================ scenery */
  var fig = document.createElement("canvas"), fcx = fig.getContext("2d"), strips = {}, puff = null, S = 1;
  function img(id){ return stageImgs[id]; }
  function ready(im){ return im && im.complete && im.naturalWidth; }
  /* a 16:9 window onto a painting: centre (0..1) and zoom */
  function plate(im, cx, cy, z){
    if (!ready(im)) return;
    var w = im.naturalWidth / z, h = w * H0 / W;
    if (h > im.naturalHeight){ h = im.naturalHeight; w = h * W / H0; }
    ctx.drawImage(im, cl(cx * im.naturalWidth - w / 2, 0, im.naturalWidth - w), cl(cy * im.naturalHeight - h / 2, 0, im.naturalHeight - h), w, h, 0, 0, W, H0);
  }
  function wash(c, mode, a){ ctx.save(); ctx.globalCompositeOperation = mode || "source-over"; ctx.globalAlpha = a == null ? 1 : a; ctx.fillStyle = c; ctx.fillRect(0, 0, W, H0); ctx.restore(); }
  function glow(x, y, r, c, a){ var g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, c); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = a; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.restore(); }
  function blade(g, x, y, len, a, w){ var ex = x + cos(a) * len, ey = y + sin(a) * len, mx = x + cos(a - .16) * len * .55, my = y + sin(a - .16) * len * .55; g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(mx - w, my, ex, ey); g.quadraticCurveTo(mx + w, my, x + w, y); g.fill(); }
  function palm(g, x, y, h, lean, seed){
    g.lineCap = "round"; var tx = x + lean, ty = y - h;
    g.lineWidth = Math.max(4, h * .03); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + lean * .15, y - h * .55, tx, ty); g.stroke();
    for (var i = 0; i < 11; i++){
      var a = -Math.PI / 2 + (i - 5) * .42 + (rnd(seed + i) - .5) * .2, L = h * (.34 + .1 * rnd(seed + i * 3)), dr = .5 + Math.abs(i - 5) * .12;
      var ex = tx + cos(a) * L, ey = ty + sin(a) * L * .7 + L * dr * .5, mx = tx + cos(a) * L * .55, my = ty + sin(a) * L * .62 - L * .06;
      g.lineWidth = 2.4; g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
      for (var k = 2; k < 20; k++){ var u = k / 20, px = (1-u)*(1-u)*tx + 2*u*(1-u)*mx + u*u*ex, py = (1-u)*(1-u)*ty + 2*u*(1-u)*my + u*u*ey, l = L * .26 * sin(u * 2.7 + .3); g.lineWidth = 2; g.beginPath(); g.moveTo(px, py); g.lineTo(px + cos(a) * l * .5 + 2, py + l); g.moveTo(px, py); g.lineTo(px + cos(a) * l * .9, py + l * .45); g.stroke(); }
    }
  }
  /* wide strips of ink scenery, painted once and slid at their own speeds (they repeat every 1600) */
  function strip(kind, color){
    var id = kind + color, c = strips[id]; if (c) return c;
    c = strips[id] = document.createElement("canvas"); c.width = 3200; c.height = 1080;
    var g = c.getContext("2d"), i, x; g.scale(2, 2); g.fillStyle = g.strokeStyle = color;
    function twice(fn){ [-1600, 0, 1600].forEach(function(o){ g.save(); g.translate(o, 0); fn(); g.restore(); }); }
    twice(function(){
      if (kind === "forest"){ for (i = 0; i < 9; i++) palm(g, 60 + i * 178 + rnd(i) * 70, 470, 250 + rnd(i + 9) * 170, (rnd(i + 4) - .5) * 90, i * 13); for (i = 0; i < 150; i++) blade(g, i * 10.7, 470, 24 + rnd(i) * 46, -Math.PI / 2 + (rnd(i + 5) - .5) * 1.3, 3); g.fillRect(0, 462, 1600, 80); }
      if (kind === "grass"){ for (i = 0; i < 380; i++) blade(g, i * 4.21, 545, 60 + rnd(i) * 95, -Math.PI / 2 + (rnd(i + 5) - .5) * .7, 2.6); }
      if (kind === "near"){ for (i = 0; i < 5; i++){ x = 120 + i * 320 + rnd(i + 2) * 120; for (var k = 0; k < 15; k++) blade(g, x + (k - 7) * 5, 560, 110 + rnd(k + i * 7) * 130, -Math.PI / 2 + (k - 7) * .15, 9); } }
      if (kind === "wall"){ for (i = 0; i < 100; i++){ x = i * 16; var gone = i > 44 && i < 63, h = gone ? 12 + rnd(i) * 36 : 128 + rnd(i) * 26, tilt = gone || rnd(i + 3) > .93 ? (rnd(i + 8) - .5) * 26 : 0;
          g.beginPath(); g.moveTo(x, 440); g.lineTo(x + tilt, 440 - h + 9); g.lineTo(x + 6 + tilt, 440 - h - 6); g.lineTo(x + 13 + tilt, 440 - h + 9); g.lineTo(x + 13, 440); g.fill(); }
        g.lineWidth = 5; [360, 405].forEach(function(y){ g.beginPath(); g.moveTo(0, y); g.lineTo(700, y + 3); g.moveTo(1020, y); g.lineTo(1600, y); g.stroke(); }); g.fillRect(0, 436, 1600, 110); }
    });
    return c;
  }
  function slide(kind, color, off, dy, z){ var c = strip(kind, color); z = z || 1; var w = 1600 * z, x = -(((off % w) + w) % w); for (; x < W; x += w) ctx.drawImage(c, x, (dy || 0) - (z - 1) * 470, w, 540 * z); }
  function hut(x, y, s, wall, roof, burnt, t){
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = wall; ctx.fillRect(-105, -92, 210, 92);
    ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 2; for (var i = -96; i < 105; i += 14){ ctx.beginPath(); ctx.moveTo(i, -92); ctx.lineTo(i + rnd(i + 200) * 4, 0); ctx.stroke(); }
    ctx.fillStyle = roof;
    if (!burnt){ ctx.beginPath(); ctx.moveTo(-142, -78); ctx.quadraticCurveTo(-60, -150, 0, -196); ctx.quadraticCurveTo(60, -150, 142, -78); for (i = 142; i > -142; i -= 12){ ctx.lineTo(i - 6, -68 + rnd(i + 300) * 8); ctx.lineTo(i - 12, -78); } ctx.fill(); }
    else { ctx.strokeStyle = roof; ctx.lineCap = "round"; ctx.lineWidth = 8; [[-132,-74,-8,-188],[132,-74,10,-178],[-84,-90,-26,-150],[70,-88,34,-150],[-40,-92,4,-184]].forEach(function(l){ ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(l[2], l[3]); ctx.stroke(); });
      ctx.strokeStyle = "rgba(255,120,40," + (.5 + .3 * sin(t * 5)) + ")"; ctx.lineWidth = 1.6; [[-128,-76,-60,-140],[128,-76,70,-128]].forEach(function(l){ ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(l[2], l[3]); ctx.stroke(); }); }
    ctx.restore();
  }
  /* home: the painted hut from Zumbi's portrait. The same frame before dawn and after the raid */
  function home(z, cy){ var im = portraitImgs.zumbi; if (!ready(im)) return; var w = 470 / z, h = w * 9 / 16; ctx.drawImage(im, 1366 - w / 2, (cy || 950) - h / 2, w, h, 0, 0, W, H0); }
  function initPuff(){ puff = document.createElement("canvas"); puff.width = puff.height = 128; var g = puff.getContext("2d"), r = g.createRadialGradient(64, 64, 4, 64, 64, 62); r.addColorStop(0, "rgba(34,28,30,.85)"); r.addColorStop(.6, "rgba(40,33,34,.4)"); r.addColorStop(1, "rgba(40,33,34,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }
  function smoke(x, y, h, w, t, k, seed){
    if (!puff) initPuff(); ctx.save();
    for (var i = 0; i < 18; i++){ var a = (t * .07 + i / 18 + rnd(i + seed) * .02) % 1, r = w * (.25 + a * 1.5), px = x + sin(a * 5 + i + seed) * w * .22 + a * a * h * .3; ctx.globalAlpha = k * Math.min(1, a * 6) * (1 - a); ctx.drawImage(puff, px - r, y - a * h - r, 2 * r, 2 * r); }
    ctx.restore();
  }
  function flecks(t, n, color, vx, vy, size, seed){ ctx.fillStyle = color; for (var i = 0; i < n; i++){ var sp = .6 + rnd(i + seed) * .8, x = (((rnd(i * 2 + seed) * W + t * vx * sp + sin(t * 1.3 + i) * 14) % W) + W) % W, y = (((rnd(i * 3 + seed) * H0 + t * vy * sp) % H0) + H0) % H0, r = size * (.5 + rnd(i + 7)); ctx.globalAlpha = .35 + .6 * rnd(i + 21); ctx.beginPath(); ctx.ellipse(x, y, r, r * .6, t * sp + i, 0, TAU); ctx.fill(); } ctx.globalAlpha = 1; }
  function birds(t, x0, y0, n, k){ ctx.strokeStyle = "rgba(22,18,24," + k + ")"; ctx.lineWidth = 2.2; ctx.lineCap = "round"; for (var i = 0; i < n; i++){ var d = t - rnd(i) * .7; if (d < 0) continue; var x = x0 + (rnd(i + 3) - .4) * 130 + d * (70 + rnd(i + 5) * 130), y = y0 - d * (55 + rnd(i + 6) * 60) + rnd(i + 8) * 40, f = sin(d * 15 + i) * 7, s = 8 + rnd(i + 2) * 5; ctx.beginPath(); ctx.moveTo(x - s, y - f); ctx.quadraticCurveTo(x - s * .4, y - 3, x, y); ctx.quadraticCurveTo(x + s * .4, y - 3, x + s, y - f); ctx.stroke(); } }
  /* people drawn in ink and flat colour: a grown figure or a child, feet at x, y. c = {skin, cloth, wrap}; arm = angle of the near arm */
  function person(x, y, h, face, c, arm, o){
    o = o || {}; ctx.save(); ctx.translate(x, y); ctx.scale(face * h / 170, h / 170); ctx.lineJoin = ctx.lineCap = "round"; ctx.strokeStyle = c.line || "#1b120e";
    var kid = o.kid, hr = kid ? 19 : 13, hy = kid ? -146 : -157, sh = kid ? -118 : -134, sway = sin((o.t || 0) * 1.5) * 1.5;
    function limb(x0, y0, x1, y1, w, col){ ctx.strokeStyle = c.line || "#1b120e"; ctx.lineWidth = w + 3; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke(); }
    limb(-6, -40, -8, -3, 9, c.skin); limb(8, -40, 10, -3, 9, c.skin); limb(-8, -2, 0, -1, 6, c.skin); limb(10, -2, 19, -1, 6, c.skin);
    if (!o.bound) limb(-8 + sway, sh + 8, -17, sh + 52, 8, c.skin);
    ctx.fillStyle = c.cloth; ctx.strokeStyle = c.line || "#1b120e"; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-13 + sway, sh); ctx.quadraticCurveTo(0, sh - 9, 14 + sway, sh); ctx.quadraticCurveTo(12, sh + 40, 21, -30); ctx.quadraticCurveTo(2, -22, -21, -29); ctx.quadraticCurveTo(-11, sh + 40, -13 + sway, sh); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(4, sh + 46); ctx.lineTo(9, -33); ctx.moveTo(-4, sh + 50); ctx.lineTo(-9, -34); ctx.stroke();
    limb(sway, sh, sway * 1.2 + 1, hy + 8, 8, c.skin);
    if (kid && c.wrap){ ctx.fillStyle = "#17100d"; [[-13, -14], [13, -15]].forEach(function(p){ ctx.beginPath(); ctx.arc(p[0] + sway, hy + p[1], 10, 0, TAU); ctx.fill(); }); }
    ctx.fillStyle = c.skin; ctx.lineWidth = 2.4; ctx.strokeStyle = c.line || "#1b120e"; ctx.beginPath(); ctx.ellipse(2 + sway * 1.3, hy, hr * .84, hr, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = kid ? "#17100d" : c.wrap || "#17100d"; ctx.beginPath(); ctx.ellipse(-1 + sway * 1.3, hy - hr * .35, hr * .95, hr * .78, -.25, Math.PI * .93, TAU * 1.02); ctx.fill(); if (!kid && c.wrap){ ctx.beginPath(); ctx.ellipse(-10 + sway, hy - 8, 10, 8, -.5, 0, TAU); ctx.fill(); ctx.stroke(); }
    if (o.bound){ limb(6, sh + 10, 14, sh + 44, 8, c.skin); ctx.strokeStyle = "#c9a368"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(6, sh + 42); ctx.lineTo(22, sh + 46); ctx.moveTo(-15, sh + 22); ctx.lineTo(15, sh + 26); ctx.stroke(); }
    else limb(9 + sway, sh + 8, 9 + cos(arm) * 46, sh + 8 + sin(arm) * 46, 8, c.skin);
    ctx.restore();
  }
  /* a brocket deer. head 0 = grazing, 1 = up and listening; run = gallop phase or null */
  function deer(x, y, s, head, run, col){
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = ctx.strokeStyle = col; ctx.lineCap = ctx.lineJoin = "round"; if (run != null) ctx.rotate(sin(run) * .1);
    [[-38,1],[-30,-1],[34,1],[42,-1]].forEach(function(l, i){ var a = run == null ? .04 * l[1] : sin(run + (i < 2 ? 0 : 2.2) + l[1] * .35) * .8, kx = l[0] + sin(a) * 34, ky = -52 + cos(a) * 28, b = run == null ? 0 : a * .4 - .35 * (i < 2 ? -1 : 1); ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(l[0], -56); ctx.lineTo(kx, ky); ctx.stroke(); ctx.lineWidth = 4.4; ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(kx + sin(a + b) * 28, ky + cos(a + b) * 26); ctx.stroke(); });
    ctx.beginPath(); ctx.moveTo(-54, -78); ctx.bezierCurveTo(-40, -98, 10, -84, 44, -92); ctx.bezierCurveTo(62, -88, 58, -56, 44, -48); ctx.bezierCurveTo(10, -36, -26, -44, -46, -46); ctx.bezierCurveTo(-60, -52, -62, -68, -54, -78); ctx.fill();
    var a2 = mix(.95, -1.05, head), hx = 48 + cos(a2) * 42, hy = -76 + sin(a2) * 42; ctx.lineWidth = 17; ctx.beginPath(); ctx.moveTo(44, -76); ctx.lineTo(mix(44, hx, .7), mix(-76, hy, .7)); ctx.stroke(); ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(44, -76); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.translate(hx, hy); ctx.rotate(mix(1.1, .22, head)); ctx.beginPath(); ctx.ellipse(11, 1, 18, 8, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(-7, -11, 4, 11, -.5 - .3 * head, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(0, -12, 4, 11, -.1, 0, TAU); ctx.fill();
    ctx.restore(); ctx.fillStyle = col; ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.beginPath(); ctx.ellipse(-58, -72, 5, 11, .5, 0, TAU); ctx.fill(); ctx.restore();
  }
  /* Zumbi himself, posed by hand, tinted to the shot's light. shade = [colour, strength] */
  function hero(x, y, h, face, a, b, u, shade, held){
    var im = spriteImgs.zumbi; if (!ready(im) || !window.EraRig || !EraRig.stage) return;
    if (fig.width !== canvas.width || fig.height !== canvas.height){ fig.width = canvas.width; fig.height = canvas.height; }
    fcx.setTransform(1, 0, 0, 1, 0, 0); fcx.globalCompositeOperation = "source-over"; fcx.clearRect(0, 0, fig.width, fig.height);
    fcx.setTransform(S * face, 0, 0, S, x * S, y * S);
    var pose = EraRig.stage("zumbi", im, a, b, u), r = pose && EraRig.draw(fcx, { char: { id: "zumbi" }, x: 0, y: 0, slot: 77, state: "idle", stateT: 0, onGround: true, facing: face }, im, null, film ? film.clock : 0, h * im.naturalWidth / im.naturalHeight, h, { pose: pose });
    if (r && held) held(fcx, r.limbs, h);
    if (shade){ fcx.setTransform(1, 0, 0, 1, 0, 0); fcx.globalCompositeOperation = "source-atop"; fcx.globalAlpha = shade[1]; fcx.fillStyle = shade[0]; fcx.fillRect(0, 0, fig.width, fig.height); fcx.globalAlpha = 1; }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(fig, 0, 0); ctx.restore();
  }
  function stand(t){ return { y: .012 + .004 * sin(t * 1.8), t: .03 + .012 * sin(t * 1.8), h: 0, F: [1.45, .93], fw: [-.09, 0], gw: [.09, 0] }; }
  function stalk(p){ var s = sin(p), c = cos(p); return { y: .13 + .008 * Math.abs(c), t: .36, h: -.3, F: [.35, .72], fw: [s * .06, -Math.max(0, c) * .03], gw: [-s * .06, -Math.max(0, -c) * .03] }; }
  function stroll(p){ var s = sin(p), c = cos(p); return { y: .02 - .008 * Math.abs(c), t: .09, h: .06, F: [1.45 + .3 * s, .92], fw: [-.07 + s * .09, -Math.max(0, c) * .03], gw: [.07 - s * .09, -Math.max(0, -c) * .03] }; }
  function sprint(p){ var s = sin(p), c = cos(p); return { y: -.01 + .035 * cos(p * 2), t: .42, h: -.26, F: [1.35 + 1.15 * s, .74], f: [1.5 - .78 * s, .96 - .3 * Math.max(0, c)], g: [1.75 + .78 * s, .96 - .3 * Math.max(0, -c)] }; }
  var AIM = { x: -.03, y: .1, t: -.12, h: .06, F: [-2.75, .8], fw: [.05, 0], gw: [-.05, 0] }, SLACK = { y: .03, t: .05, h: -.05, F: [1.5, .9], fw: [-.02, 0], gw: [0, 0] };
  var KNEEL = { x: -.01, y: .215, t: .42, h: .34, F: [1.25, .85], fw: [-.05, 0], gw: [.06, 0] }, OATH = { y: .03, t: -.03, h: -.04, F: [1.4, .85], R: [-.75, .8], fw: [0, 0], gw: [0, 0] };
  function spear(ang){ return function(g, l, h){ var p = l.F[1], a = ang; g.save(); g.translate(p[0], p[1]); g.rotate(a); g.lineCap = "round"; g.strokeStyle = "#1d120b"; g.lineWidth = h * .022; g.beginPath(); g.moveTo(-h * .42, 0); g.lineTo(h * .5, 0); g.stroke(); g.strokeStyle = "#8a6038"; g.lineWidth = h * .013; g.stroke(); g.fillStyle = "#b9b4a6"; g.strokeStyle = "#1d120b"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(h * .49, -h * .02); g.lineTo(h * .62, 0); g.lineTo(h * .49, h * .02); g.closePath(); g.fill(); g.stroke(); g.restore(); }; }
  function bird(x, y, s, a){ ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); ctx.lineJoin = "round"; ctx.fillStyle = "#b07a42"; ctx.strokeStyle = "#24140b"; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(-46, 4); ctx.lineTo(-66, -12); ctx.lineTo(-40, -10); ctx.bezierCurveTo(-24, -26, 8, -24, 18, -32); ctx.bezierCurveTo(34, -42, 50, -30, 46, -18); ctx.lineTo(62, -13); ctx.lineTo(44, -8); ctx.bezierCurveTo(38, 16, -20, 24, -46, 4); ctx.fill(); ctx.stroke(); ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(-34, -2); ctx.quadraticCurveTo(-10, -14, 14, -4); ctx.moveTo(-26, 4); ctx.quadraticCurveTo(-6, -5, 12, 3); ctx.stroke(); ctx.fillStyle = "#24140b"; ctx.beginPath(); ctx.arc(32, -24, 2.8, 0, TAU); ctx.arc(2, 2, 4, 0, TAU); ctx.fill(); ctx.restore(); }
  function spur(x, y, s, t){ ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.rotate(-.25); ctx.lineCap = "round"; ctx.strokeStyle = "#15100f"; ctx.lineWidth = 12; function u(){ ctx.beginPath(); ctx.moveTo(-62, -34); ctx.bezierCurveTo(10, -44, 10, 44, -62, 34); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(38, 6); ctx.stroke(); } u(); ctx.strokeStyle = "#c3c5c8"; ctx.lineWidth = 9; u(); ctx.strokeStyle = "#f4f3ec"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-58, -36); ctx.bezierCurveTo(4, -44, 6, 14, -6, 24); ctx.stroke(); ctx.fillStyle = "#c3c5c8"; ctx.strokeStyle = "#15100f"; ctx.lineWidth = 3; ctx.beginPath(); for (var i = 0; i < 16; i++){ var r = i % 2 ? 9 : 24, a = i / 16 * TAU; ctx.lineTo(52 + cos(a) * r, 8 + sin(a) * r); } ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.lineWidth = 3.4; [0, 1, 2].forEach(function(n){ ctx.beginPath(); ctx.moveTo(6 + n * 9, -5 + n); ctx.lineTo(8 + n * 9, 9 + n); ctx.stroke(); }); ctx.restore(); glow(x - 30 * s + 60 * s * ((t * .35) % 1), y - 20 * s, 26 * s, "rgba(255,250,230,1)", .5 * sin(((t * .35) % 1) * Math.PI)); }

  /* ================================================================ sound: the game's samples plus three small made-up ones */
  function note(f, a, d, k, type, slide){ if (sfxOn && AC && buses()) tone(f, type || "sine", a, d, k, busNodes.sfx, slide); }
  function drum(k){ note(96, .004, .5, .5 * (k || 1), "sine", 42); note(190, .002, .09, .12 * (k || 1), "triangle", 90); }
  function whistle(k){ note(1480, .03, .22, .09 * k, "sine", 1760); setTimeout(function(){ if (film) note(1320, .03, .42, .09 * k, "sine", 1240); }, 260); }
  function thump(){ note(62, .01, .16, .4, "sine", 44); }

  /* ================================================================ the film
     Each shot: d seconds, draw(t, u), caps [from, to, speaker, words], cues [time, fn]. */
  var DAWN = ["#1c2a44", .52], RED = ["#4a1410", .42];
  var INES = { skin: "#7a4a30", cloth: "#b5522e", wrap: "#d9a441" }, KIEZA = { skin: "#855236", cloth: "#d8b06a", wrap: "#fff" };
  function hills(cx, cy, z){ plate(img("palmares"), cx, cy, z); }
  var FILM = [
    { d: 9, caps: [[.8, 4.6, "", "The hills of Palmares, Brazil. 1677."], [4.8, 8.8, "", "People had been free here for longer than anyone alive could remember."]],
      draw: function(t, u){ hills(.52, mix(.3, .36, u), mix(1.02, 1.16, u)); wash("#2b3f6b", "multiply", mix(.92, .7, u)); wash("#f0a35a", "soft-light", .35 * u); slide("forest", "#0d1420", 40 + t * 9, 40); slide("near", "#070b12", 90 + t * 26, 30); },
      cues: [[0, function(){ sfx("gust", null, { gain: .5 }); }]] },
    { d: 4.8, caps: [[.6, 4.4, "INÊS", "It is your night on the ridge."]],
      draw: function(t, u){ home(mix(1, 1.09, ease(u))); wash("#22365f", "multiply", .9); var f = 1 + .09 * ease(u); glow(480 + (444 - 480) * f, 270 + (395 - 270) * f, 170, "rgba(255,150,60,1)", .85 + .07 * sin(t * 9)); glow(480 + (444 - 480) * f, 270 + (400 - 270) * f, 56, "rgba(255,210,120,1)", .8); slide("grass", "#070b14", 200 + t * 5, 66); } },
    { d: 14.5, caps: [[.5, 3.9, "ZUMBI", "One deer. I'll be back before the drum."], [4.5, 8.4, "KIEZA", "Blow it when you reach the gate. I'll answer."], [9, 12.8, "", "She had carved the bird herself. She was seven."]],
      draw: function(t, u){
        ctx.save(); var z = mix(1.02, 1.1, ease(u)); ctx.translate(560, 280); ctx.scale(z, z); ctx.translate(-560, -280);
        home(2.6, 990); wash("#0d1020", "source-over", .5); wash("#1b2444", "multiply", .9);
        var fl = .06 * sin(t * 9) + .04 * sin(t * 23), g = ctx.createRadialGradient(660, 400, 20, 660, 330, 330); g.addColorStop(0, "#ffe2a0"); g.addColorStop(.45, "#f79a3e"); g.addColorStop(1, "#8c3214"); ctx.fillStyle = g; ctx.fillRect(520, 62, 300, 470);
        ctx.fillStyle = "#0c0809"; ctx.beginPath(); ctx.moveTo(498, 48); ctx.lineTo(842, 40); ctx.lineTo(842, 66); ctx.lineTo(498, 74); ctx.fill(); ctx.fillRect(500, 60, 24, 480); ctx.fillRect(816, 60, 24, 480);
        glow(670, 340, 460, "rgba(255,140,50,1)", .42 + fl);
        var DARK = { skin: "#190c08", cloth: "#190c08", wrap: "#190c08", line: "#190c08" }, k = span(t, 3.2, 4.8), a = mix(1.2, -.5, k) + 1.4 * span(t, 8.6, 9.4);
        person(735, 520, 392, -1, DARK, 1.25 + .06 * sin(t * 1.5), { t: t }); person(mix(620, 545, k), 524, 232, -1, DARK, a, { kid: true, t: t * 1.6 });
        var go = Math.max(0, t - 10.6), bow = k * (1 - span(t, 9.6, 10.4)); hero(330 - go * 78, 548, 430, go ? -1 : 1, go ? stroll(t * 4.6) : Object.assign(stand(t), { h: .02 + .22 * bow, t: .03 + .2 * bow, y: .02 + .03 * bow }), null, 0, ["#231418", .3], spear(-1.42));
        if (k > .4 && t < 8.9) bird(450, 350, .5, -.2);
        ctx.restore(); },
      cues: [[4.3, function(){ whistle(.5); }]] },
    { d: 11, caps: [[1, 4.6, "", "He had cut this trail himself, one season at a time."], [5.2, 9.4, "", "No one else knew it. He was proud of that."]],
      draw: function(t){ var p = t * 2.3, off = t * 46; hills(.2, .34, 1.7); wash("#3a5570", "multiply", .72); wash("#ffd9a0", "soft-light", .3); slide("forest", "#22364a", off * .5, -6); wash("#9db4c2", "source-over", .16); slide("forest", "#12202c", off + 500, 14, 1.12); ctx.fillStyle = "#0e171c"; ctx.fillRect(0, 440, W, 100); hero(400, 492, 330, 1, stalk(p), null, 0, DAWN, spear(-.12)); slide("grass", "#0a1216", off * 1.25, 18); slide("near", "#04080a", off * 2.1, 34); },
      cues: [[2.2, function(){ sfx("gust", null, { gain: .3 }); }]] },
    { d: 9.5, caps: [[4.6, 8.8, "", "The deer was not listening to him."]],
      draw: function(t){ var up = span(t, 3.4, 3.9), bolt = t > 6.4 ? t - 6.4 : 0; ctx.save(); var z = 1.04 + .02 * t / 9; ctx.translate(480, 300); ctx.scale(z, z); ctx.translate(-480, -300); hills(.36, .36, 1.6); wash("#4a5f72", "multiply", .62); wash("#ffd9a0", "soft-light", .4); slide("forest", "#22364a", 900, -6); ctx.fillStyle = "#141f22"; ctx.fillRect(0, 436, W, 110);
        deer(700 + bolt * bolt * 330 + bolt * 90, 450 - Math.abs(sin(bolt * 7)) * 22 * (bolt ? 1 : 0), 1.55, up, bolt ? bolt * 13 : null, "#2a1c18");
        var low = span(t, 6.9, 8.2), draw2 = span(t, .6, 2.2); hero(215, 492, 340, 1, low > 0 ? AIM : stalk(1.2), low > 0 ? SLACK : AIM, low > 0 ? low : draw2, DAWN, spear(mix(-.12, -.05, draw2) - low * 1.2));
        slide("grass", "#0a1216", 300, 18); ctx.restore(); },
      cues: [[1.4, thump], [2.2, thump], [3, thump], [3.5, function(){ musicDuck(.05, 4); }], [6.4, function(){ sfx("dash", null, { gain: .5 }); }]] },
    { d: 9.5, caps: [[2.6, 5.4, "", "The watch drum beat twice."], [6, 9.2, "", "It should have beaten until somebody answered."]],
      draw: function(t, u){ hills(mix(.6, .74, ease(u)), mix(.34, .36, u), mix(1.25, 2, ease(u))); wash("#7a5a5c", "multiply", .45); var z = mix(1.25, 2, ease(u)); [[.735,.44],[.80,.42],[.88,.40]].forEach(function(p, i){ var cx = mix(.6, .74, ease(u)), cy = mix(.34, .36, u), w = 1 / z, h = w * 9 / 16 * 1.5; cx = cl(cx, w / 2, 1 - w / 2); cy = cl(cy, h / 2, 1 - h / 2); var x = (p[0] - cx) / w * W + W / 2, y = (p[1] - cy) / h * H0 + H0 / 2; glow(x, y, 60 * z, "rgba(255,110,40,1)", .75 + .15 * sin(t * 8 + i * 2)); smoke(x, y, 300 + 90 * i, 46 * z / 1.4, t + 14 + i * 3, .75, i * 9); }); birds(t, 480, 420, 34, .9); slide("grass", "#141014", 60, 30); },
      cues: [[.1, function(){ sfx("gust", null, { gain: .8 }); }], [2.4, drum], [3.3, drum]] },
    { d: 3.6, caps: [], draw: function(t, u){ plate(portraitImgs.zumbi, .57, mix(.33, .32, u), mix(1.9, 2.4, ease(u))); wash("#5a2418", "multiply", mix(.25, .72, u)); glow(960, 200, 560, "rgba(255,100,30,1)", .32 + .08 * sin(t * 11)); }, cues: [[.2, thump], [1, thump], [1.7, thump], [2.3, thump], [2.8, thump]] },
    { d: 8, caps: [[3.4, 7.6, "", "He had come out on foot, an hour, slowly. He went back in minutes."]],
      draw: function(t, u){ var off = t * 560; hills(.45 + u * .1, .34, 1.35); wash("#6b3026", "multiply", mix(.45, .8, u)); smoke(820, 330, 420, 130, t + 20, .8, 3); slide("forest", "#3a1c1c", off * .35, -8); slide("forest", "#1c0f12", off * .8 + 300, 12, 1.14); ctx.fillStyle = "#130b0c"; ctx.fillRect(0, 440, W, 100); hero(430 + sin(t * 1.1) * 30, 482, 310, 1, sprint(t * 11.5), null, 0, RED); slide("grass", "#0c0708", off * 1.2, 22); slide("near", "#050304", off * 2.2, 36); flecks(t, 46, "#ff9440", -520, -60, 2.6, 4); },
      cues: [[0, function(){ sfx("dash"); }], [.9, thump], [1.5, thump], [2.1, thump], [2.7, thump], [3.3, thump], [3.9, thump], [4.5, thump], [5.1, thump], [5.7, thump], [6.3, thump]] },
    { d: 11.5, caps: [[1, 3.8, "", "At the gate, he blew the bird."], [6, 10.6, "", "He waited the way they had always waited. Then he blew it again."]],
      draw: function(t, u){ var walk = span(t, 0, 2.6), off = 500 + mix(0, 70, ease(u)); hills(.7, .36, 1.7); wash("#5e2a24", "multiply", .8); hut(690 - off * .1, 420, .95, "#241514", "#140c0c", true, t); hut(420 - off * .1, 418, .75, "#2a1816", "#160d0d", true, t + 2); smoke(620, 340, 420, 100, t + 20, .8, 5); smoke(330, 350, 380, 80, t + 9, .7, 31); glow(560, 420, 300, "rgba(255,90,30,1)", .35 + .07 * sin(t * 7)); slide("wall", "#170d0e", off * .9 - 90, 0);
        var up = span(t, 2.8, 3.4) * (1 - span(t, 4.8, 5.4)) + span(t, 8.2, 8.8) * (1 - span(t, 10.2, 10.8)); hero(mix(120, 330, walk), 488, 310, 1, walk < 1 ? stroll(t * 5) : stand(t), { y: .01, t: -.04, h: -.08, F: [-.72, .52], fw: [-.09, 0], gw: [.09, 0] }, walk < 1 ? 0 : up, RED); flecks(t, 60, "#cfc4bd", -14, 30, 2.2, 11); slide("near", "#060304", 700, 46); },
      cues: [[.1, function(){ musicDuck(.02, 24); }], [3.3, function(){ whistle(1); }], [8.7, function(){ whistle(1); }]] },
    { d: 12.5, caps: [[1, 5.4, "", "Inês had held the door shut with her own back."], [6, 10.6, "", "Kieza was behind her."]],
      draw: function(t, u){ var z = mix(1, 1.1, ease(u)), f = z; home(z); wash("#5a2a22", "multiply", .86); wash("#1c0c0c", "source-over", .22);
        ctx.save(); ctx.translate(480, 270); ctx.scale(f, f); ctx.translate(-480, -270);
        glow(560, 170, 260, "rgba(255,90,25,1)", .42 + .07 * sin(t * 7)); glow(330, 230, 150, "rgba(255,110,30,1)", .5 + .09 * sin(t * 9 + 1)); glow(690, 300, 130, "rgba(255,110,30,1)", .4 + .09 * sin(t * 8 + 2));
        smoke(520, 180, 330, 120, t + 11, .85, 8); smoke(330, 230, 300, 80, t + 4, .75, 41); ctx.fillStyle = "#070304"; ctx.fillRect(408, 334, 72, 106);
        /* what he finds is under a cloth: two shapes, side by side */
        ctx.save(); ctx.translate(16, -17); ctx.fillStyle = "#7d3b25"; ctx.strokeStyle = "#1a0d0a"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(400, 452); ctx.bezierCurveTo(406, 428, 430, 432, 446, 434); ctx.bezierCurveTo(466, 430, 474, 440, 488, 441); ctx.bezierCurveTo(504, 440, 512, 446, 518, 452); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = "#b8873a"; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(405, 448); ctx.lineTo(514, 449); ctx.stroke(); ctx.restore();
        var w = span(t, 0, 2.2), k = span(t, 3, 5.4); hero(mix(120, 250, w), 474, 300, 1, w < 1 ? stroll(t * 4) : stand(t), KNEEL, k, ["#2c100e", .52]); flecks(t, 70, "#cfc4bd", -10, 26, 2.2, 17); ctx.restore(); },
      cues: [[4.9, function(){ sfx("bodyfall", null, { gain: .35 }); }], [7.6, function(){ sfx("gust", null, { gain: .4 }); }]] },
    { d: 10.5, caps: [[.7, 4.6, "", "In the ash lay a silver spur, with a notch cut for every village."], [5.2, 10, "", "And boot prints. They had come up his trail."]],
      draw: function(t, u){ plate(img("palmares"), .47 + .05 * span(t, 4.6, 6.6), .795, 4.6); wash("#6f6664", "saturation", .8); wash("#5c4642", "multiply", .85); ctx.save(); var pan = span(t, 4.6, 6.6); ctx.translate(-pan * 560, -pan * 10);
        for (var i = 0; i < 150; i++){ ctx.fillStyle = rnd(i) > .5 ? "rgba(120,100,94,.4)" : "rgba(20,12,12,.45)"; ctx.beginPath(); ctx.ellipse(rnd(i + 1) * 1640 - 40, rnd(i + 900) * 560, 2 + rnd(i + 3) * 8, 1.4 + rnd(i + 4) * 3, rnd(i) * 3, 0, TAU); ctx.fill(); }
        for (i = 0; i < 7; i++){ ctx.save(); ctx.translate(800 + i * 118, 330 - i * 22 + (i % 2 ? 56 : 0)); ctx.rotate(1.35); ctx.scale(1.15, 1.15); ctx.fillStyle = "rgba(14,7,7,.82)"; ctx.beginPath(); ctx.ellipse(0, -26, 20, 32, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(0, 30, 15, 17, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = "rgba(170,146,136,.35)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(3, -26, 20, 32, 0, -1.2, 1.4); ctx.stroke(); ctx.restore(); }
        spur(400, 250, 2.1, t); bird(180, 372, .9, .5); ctx.restore(); glow(120, 60, 520, "rgba(255,110,40,1)", .22 + .05 * sin(t * 8)); flecks(t, 30, "#cfc4bd", -8, 20, 2.2, 23); },
      cues: [[.6, function(){ sfx("parry", null, { gain: .4 }); }]] },
    { d: 9.5, caps: [[.6, 4.2, "ZUMBI", "I should have been on the ridge."]], title: 4.6,
      draw: function(t, u){ hills(.52, mix(.36, .31, u), mix(1.3, 1.1, ease(u))); wash("#7a2c1e", "multiply", .62); smoke(200, 420, 460, 120, t + 20, .7, 3); smoke(790, 410, 480, 130, t + 7, .75, 19); ctx.fillStyle = "#0d0708"; ctx.beginPath(); ctx.moveTo(0, 540); ctx.lineTo(0, 470); ctx.quadraticCurveTo(300, 440, 480, 416); ctx.quadraticCurveTo(700, 440, 960, 474); ctx.lineTo(960, 540); ctx.fill(); var k = span(t, 2.6, 4.4); hero(480, 424, 190, 1, stand(t), OATH, k, ["#140808", .8]); flecks(t, 54, "#ff9440", 30, -46, 2.4, 2); },
      cues: [[2.4, function(){ drum(1); }], [3.3, function(){ drum(1); }], [4.2, function(){ drum(1); }], [4.6, function(){ sfx("special", null, { gain: .7 }); }]] }
  ];
  var TOTAL = FILM.reduce(function(a, s){ return a + s.d; }, 0);

  var film = null, skipBtn = null, live = null, tall = null;
  /* the caption is always in the page for screen readers; on an upright phone, where the picture is a small strip, it is also the visible one */
  var HIDDEN = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)", SHOWN = "position:fixed;left:6%;right:6%;z-index:60;text-align:center;font:600 20px/1.4 Georgia,serif;color:#fff5e2";
  function upright(on, r){ if (on) live.style.cssText = SHOWN + ";top:" + Math.round(r.bottom + 22) + "px"; else if (tall !== on) live.style.cssText = HIDDEN; skipBtn.style.position = on ? "fixed" : "absolute"; skipBtn.style.top = on ? Math.round(r.bottom + 130) + "px" : "14px"; tall = on; }
  function ui(){
    if (skipBtn) return; var wrap = document.getElementById("stageWrap");
    skipBtn = document.createElement("button"); skipBtn.className = "btn ghost"; skipBtn.id = "filmSkip"; skipBtn.type = "button"; skipBtn.textContent = "Skip ▸"; skipBtn.style.cssText = "display:none;position:absolute;right:14px;top:14px;z-index:30;min-height:44px;background:rgba(12,8,3,.6)";
    skipBtn.addEventListener("click", function(e){ e.stopPropagation(); endFilm(); }); wrap.appendChild(skipBtn);
    live = document.createElement("div"); live.setAttribute("aria-live", "polite"); live.style.cssText = HIDDEN; wrap.appendChild(live);
  }
  function playFilm(done){
    ui(); audio(); showScreen(null); hud(false); game.screen = "film"; game.mode = "campaign"; game.attract = false; brawl = null;
    film = { i: 0, t: 0, last: -1, clock: 0, ts: 0, done: done, cap: null, pad: true, env: Object.assign({}, EraRig.env) };
    Object.assign(EraRig.env, { rim: [1, .7, .45], rimK: .35, amb: [.95, .9, .9], ambK: .3, wind: .4 });
    document.body.classList.add("in-fight"); skipBtn.style.display = "block"; startMusic("palmares"); musicMuffle(true);
  }
  function endFilm(){
    if (!film) return; var f = film; film = null; Object.assign(EraRig.env, f.env); skipBtn.style.display = "none"; live.textContent = ""; upright(false); tall = null; canvas.style.objectFit = ""; musicMuffle(false); musicDuck(1, 0);
    document.body.classList.remove("in-fight"); canvas.width = W; canvas.height = H0; ctx.setTransform(1, 0, 0, 1, 0, 0); f.done();
  }
  function nextShot(){ if (!film) return; film.i++; film.t = 0; film.last = -1; if (film.i >= FILM.length) endFilm(); }
  window.addEventListener("keydown", function(e){
    if (!film || e.ctrlKey || e.metaKey || e.altKey || e.code === "Tab") return;
    var onSkip = document.activeElement === skipBtn && (e.code === "Enter" || e.code === "Space");
    e.stopImmediatePropagation(); if (onSkip) return; e.preventDefault(); if (e.repeat) return;
    if (e.code === "Escape" || e.code === "Enter") endFilm(); else if (e.code === "Space" || e.code === "ArrowRight") nextShot();
  }, true);
  function filmPad(){
    var ps = navigator.getGamepads ? navigator.getGamepads() : [], down = false, skip = false;
    for (var i = 0; i < ps.length; i++) if (ps[i] && ps[i].connected){ var b = ps[i].buttons; if (b[1] && b[1].pressed || b[9] && b[9].pressed) skip = down = true; if (b[0] && b[0].pressed) down = true; }
    var hit = down && !film.pad; film.pad = down; if (hit){ if (skip) endFilm(); else nextShot(); }
  }
  function wrapText(s, max){ var out = [], line = ""; s.split(" ").forEach(function(w){ if (ctx.measureText(line + " " + w).width > max && line){ out.push(line); line = w; } else line = line ? line + " " + w : w; }); out.push(line); return out; }
  function drawCap(c, t){
    var a = cl(Math.min((t - c[0]) / .3, (c[1] - t) / .3), 0, 1); ctx.save(); ctx.globalAlpha = a; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    var y = BOT + 30; if (c[2]){ ctx.font = "800 13px Cinzel, serif"; ctx.fillStyle = "#f0c46a"; ctx.fillText(c[2], W / 2, BOT + 22); y = BOT + 48; }
    ctx.font = "600 23px Georgia, serif"; ctx.fillStyle = "#fff5e2"; var ls = wrapText(c[3], 820); if (!c[2] && ls.length === 1) y += 14; ls.forEach(function(l, i){ ctx.fillText(l, W / 2, y + i * 28); }); ctx.restore();
  }
  function drawFilm(dt){
    filmPad(); if (!film) return; film.clock += dt; film.t += dt; var sh = FILM[film.i];
    if (film.t >= sh.d){ var over = film.t - sh.d; nextShot(); if (!film) return; film.t = over; sh = FILM[film.i]; }
    var t = film.t; (sh.cues || []).forEach(function(c){ if (c[0] <= t && c[0] > film.last) c[1](); }); film.last = t;
    var r = canvas.getBoundingClientRect(), s = cl((r.width || W) * (window.devicePixelRatio || 1) / W, 1, 2); s = Math.round(s * 4) / 4;
    document.body.classList.add("in-fight"); canvas.style.objectFit = "contain"; upright(window.innerHeight > window.innerWidth && r.width < 600, r);
    if (canvas.width !== Math.round(W * s)){ canvas.width = Math.round(W * s); canvas.height = Math.round(H0 * s); } S = s;
    ctx.setTransform(S, 0, 0, S, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H0);
    ctx.save(); ctx.beginPath(); ctx.rect(0, TOP, W, BOT - TOP); ctx.clip(); sh.draw(t, t / sh.d);
    if (sh.title && t > sh.title){ var k = ease((t - sh.title) / .9); ctx.globalAlpha = k; ctx.textAlign = "center"; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(14,6,4,.9)"; ctx.fillStyle = "#fff0d2"; ctx.font = "900 56px Cinzel, serif"; ctx.lineWidth = 10; ctx.strokeText("ASHES OF THE FREE", W / 2, 158); ctx.fillText("ASHES OF THE FREE", W / 2, 158); ctx.font = "800 17px Cinzel, serif"; ctx.lineWidth = 6; ctx.fillStyle = "#f0c46a"; ctx.strokeText("THE TALE OF ZUMBI OF PALMARES", W / 2, 192); ctx.fillText("THE TALE OF ZUMBI OF PALMARES", W / 2, 192); ctx.globalAlpha = 1; }
    var fade = Math.max(1 - t / .5, 1 - (sh.d - t) / .4); if (fade > 0){ ctx.fillStyle = "rgba(0,0,0," + cl(fade, 0, 1) + ")"; ctx.fillRect(0, 0, W, H0); } ctx.restore();
    if (film.i === FILM.length - 1 && t > 5.2){ ctx.globalAlpha = ease(t - 5.2); ctx.textAlign = "center"; ctx.font = "500 16px Georgia, serif"; ctx.fillStyle = "#cbb894"; ctx.fillText("Palmares and the raids on it are history. Zumbi's family and Captain de Brito are invented.", W / 2, BOT + 44); ctx.globalAlpha = 1; }
    var cur = null; sh.caps.forEach(function(c){ if (t >= c[0] && t <= c[1]) cur = c; }); if (cur && !tall) drawCap(cur, t);
    if (cur !== film.cap){ film.cap = cur; if (cur || tall) live.textContent = cur ? (cur[2] ? cur[2] + ": " : "") + cur[3] : ""; }
  }

  /* ================================================================ hooks into the campaign */
  var _story = showStory, _render = render, _start = startBrawl, _step = stepBrawl, _haz = drawHazards, _hud = drawBrawlHud, _fin = finishBrawl;
  showStory = function(kind, idx){
    if (kind === "intro" && campaignByWarrior(CAMP.warrior).film) return playFilm(function(){ if (CAMP.mode === "adventure") startBrawl(0); else _story("intro", -1); });
    _story(kind, idx);
  };
  var lastTs = 0;
  render = function(){ var now = performance.now(), dt = Math.min(.05, (now - lastTs) / 1000); lastTs = now; if (film) drawFilm(dt); else _render(); };
  function chap(){ return brawl && campaignByWarrior(CAMP.warrior).chapters[brawl.chapter]; }
  startBrawl = function(i){
    _start(i); var ch = chap(); if (!ch.beats) return;
    /* the other tales field three; here he is alone or with one companion, so each mission sets [damage taken, damage dealt] */
    brawl.player.takeMul = ch.grit[0]; brawl.player.dmgMul = (brawl.player.dmgMul || 1) * ch.grit[1];
    brawl.lines = []; brawl.said = {}; brawl.freed = 0;
    brawl.captives = (ch.captives || []).map(function(x, n){ return { x: x, z: 96 - (n % 2) * 14, k: 0, free: false, t: 0, kid: n % 3 === 2, tone: n }; });
  };
  /* nobody cheers from the front row of a burning village */
  var _crowd = drawCrowd; drawCrowd = function(x){ var ch = game.mode === "campaign" && chap(); if (!(ch && ch.beats)) _crowd(x); };
  function say(at){ if (brawl.said[at]) return; brawl.said[at] = true; chap().beats.forEach(function(b){ if (b.at === at) brawl.lines.push({ who: b.who, s: b.s, t: 0, d: 2.2 + b.s.length * .055 }); }); }
  stepBrawl = function(dt){
    var ch = chap(); if (!ch || !ch.beats || !brawl.lines) return _step(dt);
    /* the last words are heard before the result card */
    if (brawl.state === "won"){ say("won"); if (brawl.lines.length) brawl.endT = Math.min(brawl.endT, .5); }
    else if (brawl.state === "fight" && brawl.t > 2.6) say(brawl.wave);
    if (brawl.lines.length){ var l = brawl.lines[0]; if (!l.t){ ui(); live.textContent = (l.who ? l.who + ": " : "") + l.s; } l.t += dt / GAME_SPEED; if (l.t > l.d) brawl.lines.shift(); }
    var p = brawl.player;
    brawl.captives.forEach(function(c){
      if (c.free){ c.t += dt; return; }
      var near = !p.dead && Math.abs(p.x - c.x) < 62 && Math.abs(p.z - c.z) < 44; c.k = cl(c.k + (near ? dt / .7 : -dt), 0, 1);
      if (c.k >= 1){ c.free = true; brawl.freed++; p.hp = Math.min(p.maxHp, p.hp + p.maxHp * .12); sfx("relic"); popText({ x: c.x, y: groundY(c) - 60, z: c.z }, "FREE", "#a8e6a1"); }
    });
    _step(dt);
  };
  var TONES = [{ skin: "#7a4a30", cloth: "#c9b48a", wrap: "#a8482c" }, { skin: "#5f3826", cloth: "#8fa07a", wrap: null }, { skin: "#855236", cloth: "#cf9a52", wrap: "#fff" }];
  drawHazards = function(){
    var ch = chap(); if (ch && ch.night) wash("#1c2c58", "multiply", .72);
    _haz(); if (!ch || !brawl.captives) return;
    brawl.captives.forEach(function(c){
      if (c.free && c.t > 2.4) return; var x = c.x - game.camX - (c.free ? Math.max(0, c.t - .5) * 210 : 0), y = groundY(c); if (x < -90 || x > W + 90) return;
      ctx.save(); if (c.free) ctx.globalAlpha = cl(2.4 - c.t, 0, 1);
      ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.ellipse(x, y, 30, 7, 0, 0, TAU); ctx.fill();
      if (!c.free){ ctx.fillStyle = "#3b2716"; ctx.strokeStyle = "#150c06"; ctx.lineWidth = 2; ctx.fillRect(x - 24, y - 112, 11, 112); ctx.strokeRect(x - 24, y - 112, 11, 112); }
      person(x, y, c.kid ? 88 : 132, c.free ? -1 : 1, TONES[c.tone % 3], c.free ? -1.1 : 1.3, { kid: c.kid, bound: !c.free, t: game.time + c.tone });
      if (!c.free){ var py = y - (c.kid ? 88 : 132) - 16; ctx.textAlign = "center"; ctx.font = "800 11px Cinzel, serif"; ctx.lineWidth = 4; ctx.strokeStyle = "rgba(10,6,2,.85)"; ctx.fillStyle = "#a8e6a1"; ctx.strokeText(c.k > 0 ? "CUTTING…" : "STAND CLOSE TO FREE", x, py); ctx.fillText(c.k > 0 ? "CUTTING…" : "STAND CLOSE TO FREE", x, py); if (c.k > 0){ ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(x - 30, py + 5, 60, 6); ctx.fillStyle = "#a8e6a1"; ctx.fillRect(x - 30, py + 5, 60 * c.k, 6); } }
      ctx.restore();
    });
  };
  drawBrawlHud = function(){
    _hud(); var ch = chap(); if (!ch || !ch.beats || !brawl.lines || game.cine) return;
    ctx.save(); ctx.textAlign = "left"; ctx.font = "700 12px Cinzel, serif"; var g = "◆ " + ch.goal + (brawl.captives.length ? "  ·  Freed " + brawl.freed + "/" + brawl.captives.length : ""), w = ctx.measureText(g).width;
    ctx.fillStyle = "rgba(12,8,3,.62)"; ctx.fillRect(10, 66, w + 18, 22); ctx.fillStyle = "#f0c46a"; ctx.fillText(g, 19, 81);
    var l = brawl.lines[0];
    if (l && l.t > 0){ ctx.globalAlpha = cl(Math.min(l.t / .25, (l.d - l.t) / .3), 0, 1); ctx.font = "600 19px Georgia, serif"; var cr = canvas.getBoundingClientRect(), ls = wrapText(l.s, Math.min(600, H0 * cr.width / Math.max(1, cr.height) - 50)), bw = 0; ls.forEach(function(s){ bw = Math.max(bw, ctx.measureText(s).width); }); var h = ls.length * 24 + (l.who ? 32 : 16); ctx.fillStyle = "rgba(12,8,3,.78)"; ctx.fillRect(W / 2 - bw / 2 - 18, 96, bw + 36, h); ctx.textAlign = "center"; var y = 96 + (l.who ? 20 : 4); if (l.who){ ctx.font = "800 12px Cinzel, serif"; ctx.fillStyle = "#f0c46a"; ctx.fillText(l.who, W / 2, y); } ctx.font = "600 19px Georgia, serif"; ctx.fillStyle = "#fff5e2"; ls.forEach(function(s, i){ ctx.fillText(s, W / 2, y + 22 + i * 24); }); }
    ctx.restore();
  };
  finishBrawl = function(won){
    var cap = brawl && brawl.captives && brawl.captives.length ? [brawl.freed, brawl.captives.length] : null; _fin(won);
    if (won && cap) document.getElementById("campEndSub").textContent += " You freed " + cap[0] + " of " + cap[1] + ".";
  };

  window.EraTale = { FILM: FILM, TOTAL: TOTAL, play: playFilm, skip: endFilm, get at(){ return film ? { shot: film.i, t: film.t } : null; }, seek: function(i, t){ if (film){ film.i = i; film.t = t || 0; film.last = film.t; } } };
})();
