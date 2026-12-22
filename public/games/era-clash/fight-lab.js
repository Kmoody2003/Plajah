/* Dev only, not loaded by the game. In the browser console (or a test): await import('./fight-lab.js'), then T.start('zumbi','shaka','palmares').
   Drives the fight by hand, one tick at a time, and T.sheet lays frames out side by side. */
window.requestAnimationFrame = function(){ return 0; };
navOpts.camera = 'dynamic';
window.T = {
  start(a, b, st, mode, o){ o = o || {}; game.mode = mode || '2p'; game.difficulty = o.diff || 'normal'; startMatch(a, b, st || 'japan'); game.phase = 'fight'; game.phaseT = 0; T.near(o.d || 150); if (game.wx && !o.wx){ game.wx.rain = game.wx.rainTarget = 0; game.wx.wet = 0; game.wx.stormAt = -1; } ARENA.dt = 1 / 60; ARENA.DIR.beat = null; },
  near(d){ game.p1.x = 750 - d / 2; game.p2.x = 750 + d / 2; },
  step(n, in1, in2, quiet){
    for (let i = 0; i < n; i++){
      if (game.mode === 'cpu'){ gatherInputs(); }
      if (game.mode !== 'cpu' || in1) for (const k in game.p1.input) game.p1.input[k] = !!(in1 && in1.includes(k));
      if (game.mode !== 'cpu') for (const k in game.p2.input) game.p2.input[k] = !!(in2 && in2.includes(k));
      game.time += 1 / 60; if (game.impactFlash > 0) game.impactFlash -= 1 / 60;
      if (game.cine) stepCine(1 / 60); else if (game.hitstop > 0) game.hitstop = Math.max(0, game.hitstop - 1 / 60);
      else { let sd = 1 / 60 * GAME_SPEED; if (game.koSlow > 0){ game.koSlow = Math.max(0, game.koSlow - 1 / 60); game.slowmo = 0.28 + (1 - game.koSlow / 0.48) * 0.72; sd *= game.slowmo; } stepFight(sd); }
      if (!quiet) render();
    }
  },
  s(){ return ['p1', 'p2'].map(k => { const f = game[k]; return [f.state, f.move, Math.round(f.x), Math.round(f.y), Math.round(f.hp)].join('/'); }).join(' | '); },
  /* sheet(cols, w) clears; add(label) copies the frame on screen now */
  sheet(cols, w){ let c = document.getElementById('labSheet'); if (!c){ c = document.createElement('canvas'); c.id = 'labSheet'; c.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#000'; document.body.appendChild(c); } c.style.display = ''; T.c = c; T.cols = cols; T.w = w; T.h = Math.round(w * 9 / 16); T.n = 0; c.width = cols * w; c.height = innerHeight; },
  add(label){ const x = T.c.getContext('2d'), i = T.n++, X = (i % T.cols) * T.w, Y = Math.floor(i / T.cols) * T.h; x.drawImage(document.getElementById('game'), X, Y, T.w, T.h); x.fillStyle = '#fff'; x.font = '12px sans-serif'; x.strokeStyle = '#000'; x.lineWidth = 3; x.strokeText(label || '', X + 6, Y + 14); x.fillText(label || '', X + 6, Y + 14); },
  hide(){ const c = document.getElementById('labSheet'); if (c) c.style.display = 'none'; }
};
