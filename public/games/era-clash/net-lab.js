/* Dev only: two whole copies of the game duel each other over a made-up bad line, on a made-up clock.
   await import('./net-lab.js'); await NET.open(); NET.duel('zumbi','shaka',{ rtt: 120, jitter: 30, loss: .05, frames: 3000 })
   Every confirmed 30th frame both sides hash their state; `bad` counts the frames where they differ. It must be 0. */
window.NET = {
  async open(){
    NET.w = [];
    for (let i = 0; i < 2; i++){ const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;left:-3000px;width:960px;height:540px'; f.src = 'index.html?lab=' + i; document.body.appendChild(f); await new Promise(r => f.onload = r); NET.w.push(f.contentWindow); }
    NET.w.forEach(w => { w.requestAnimationFrame = () => 0; w.performance.now = () => NET.t; w.eval('window.__g=()=>game;window.__net=net;'); });
  },
  duel(a, b, o){
    o = Object.assign({ rtt: 80, jitter: 10, loss: 0, frames: 2400, stage: 'japan', seed: 7, hz: 60 }, o); let rs = o.seed; const rnd = () => (rs = Math.imul(rs ^ (rs >>> 15), 2246822519) + 0x9e3779b9 | 0, ((rs ^ rs >>> 13) >>> 0) / 4294967296);
    NET.t = 1000; const wire = [[], []], W = NET.w, K = Object.keys(W[0].blankInput()).filter(k => k !== 'pause'), warn = [0, 0], moves = {};
    W.forEach((w, i) => {
      Object.assign(w.__net, { active: true, localWeapon: true, localSuper: true, role: i ? 'guest' : 'host', localChar: i ? b : a, remoteChar: i ? a : b, dc: { readyState: 'open', close(){}, send(s){ if (rnd() < o.loss && s.includes('"ri"')) return; wire[1 - i].push([NET.t + o.rtt / 2 + rnd() * o.jitter, s]); } } });
      w.console.warn = (...x) => { warn[i]++; NET.last = x.join(' '); };
      let held = [], until = 0; w.RB._sampler(() => { const m = w.blankInput(), g = w.__g(); if (NET.t > until){ held = []; const foe = i ? g.p1 : g.p2, me = i ? g.p2 : g.p1; if (rnd() < .6) held.push((foe.x > me.x) === (rnd() < .8) ? 'right' : 'left'); if (rnd() < .75) held.push(K[Math.floor(rnd() * K.length)]); if (rnd() < .3) held.push(K[Math.floor(rnd() * K.length)]); until = NET.t + 30 + rnd() * 200; } held.forEach(k => m[k] = true); return m; });
      w.RB.pings = [o.rtt]; w.RB.rtt = o.rtt;
    });
    const delay = W[0].RB._delayFor(), cfg = { p1: a, p2: b, stage: o.stage, seed: o.seed, delay, rw: true, rs: true, tag: '' };
    W.forEach(w => w.RB._begin(cfg));
    const sums = [{}, {}]; let maxRoll = 0, rolls = 0, stalls = 0, cpu = 0, worst = 0, glide = 0;
    for (let n = 0; n < o.frames; n++){
      NET.t += 1000 / o.hz * (1 + (rnd() - .5) * .3);
      W.forEach((w, i) => {
        const due = wire[i].filter(p => p[0] <= NET.t); wire[i] = wire[i].filter(p => p[0] > NET.t); due.forEach(p => w.RB.onMsg(JSON.parse(p[1])));
        const c0 = NET.real(); w.RB.rolledMax = 0; w.RB.frameStep(1 / o.hz * (i ? 1 : 1.004)); const c = NET.real() - c0; cpu += c; worst = Math.max(worst, c); if (w.RB.rolledMax){ rolls++; maxRoll = Math.max(maxRoll, w.RB.rolledMax); }
        Object.assign(sums[i], w.RB.sums); const g = w.__g(); [g.p1, g.p2].forEach(f => { if (f.move && f.state === 'attack') moves[f.move] = 1; if (f.state === 'held' || f.state === 'grapple') moves['~' + f.state] = 1; }); if (g.zone) moves['~zone' + g.zone] = 1; if (g.cine) moves['~cine-' + g.cine.kind] = 1;
        glide = Math.max(glide, Math.hypot(w.RB.vis[0].x, w.RB.vis[0].y), Math.hypot(w.RB.vis[1].x, w.RB.vis[1].y));
      });
      if (o.diff){ /* the first confirmed frame at which any field of the two fights differs */
        W.forEach(w => { w.RB.resyncing = true; }); const k = Math.min(...W.map(w => w.RB.rollTo < Infinity ? w.RB.rollTo : Math.min(w.RB.lastRemote, w.RB.frame - 1))); const A = W[0].RB.snaps[k], B = W[1].RB.snaps[k];
        if (A && B && k !== NET.k){ const pk = NET.k; NET.k = k; const out = [], seen = new Set(); (function d(x, y, p){ if (out.length > 14 || x === y) return; if (x && y && typeof x === 'object' && typeof y === 'object'){ if (seen.has(x)) return; seen.add(x); if (p.split('.').length > 7) return; for (const q of new Set([...Object.keys(x), ...Object.keys(y)])) if (!(o.skip || ['levelTag']).includes(q)) d(x[q], y[q], p + '.' + q); } else if (!(x !== x && y !== y) && typeof x !== 'function') out.push(p + ': ' + x + ' / ' + y); })(A.g, B.g, ''); if (A.rng !== B.rng) out.push('rng'); if (out.length) return { prev: pk, inp: [0,1].map(i => { const r = []; for (let q = pk - 3; q <= k + 1; q++) r.push(W[i].RB[i ? 'remote' : 'local'][q] + ':' + W[i].RB[i ? 'local' : 'remote'][q]); return r.join(' '); }), frame: k, out, p: [A.g.p1.state, A.g.p1.move, A.g.p2.state, A.g.p2.move] }; }
      }
      if (W[0].__g().phase === 'done' && W[1].__g().phase === 'done') break;
    }
    let same = 0, bad = 0; for (const k in sums[0]) if (k in sums[1]) sums[0][k] === sums[1][k] ? same++ : bad++;
    const r = { delay, frames: W[0].RB.frame + '/' + W[1].RB.frame, same, bad, warn: warn.join('/'), rolls, maxRoll, stalls: W.map(w => w.RB.stalled).join('/'), msPerFrame: +(cpu / o.frames / 2).toFixed(2), worstMs: +worst.toFixed(1), glide: Math.round(glide), moves: Object.keys(moves) };
    W.forEach(w => { w.RB.on = false; w.__net.rb = false; }); return r;
  }
};
NET.real = performance.now.bind(performance);
