(async () => {
  const s = __fhOnline, seen = {}, step = { car: 0, person: 0 }, last = {}, t0 = performance.now(); let frames = 0, long = 0, lt = t0;
  const people = () => { let g; regionViewer.scene.traverse(o => { if (o.name === 'remote-people') g = o; }); return g; }, G = people();
  while (performance.now() - t0 < 22000) {
    await new Promise(r => requestAnimationFrame(r)); frames++; const n = performance.now(); long = Math.max(long, n - lt); const dt = (n - lt) / 1000; lt = n;
    for (const [id, r] of s.remotes) {
      const k = r.driverName, o = seen[k] ??= { drive: 0, out: {}, dressed: false, carMoveOut: 0, room: '' };
      const L = last[id];
      if (!r.out) { o.drive++; if (L && !L.out) step.car = Math.max(step.car, Math.hypot(r.pos.x - L.x, r.pos.z - L.z) / Math.max(dt, .016)); }
      else { const a = r.out.by + ':' + r.out.act; o.out[a] = (o.out[a] ?? 0) + 1; o.room = r.out.room; if (L?.out) { step.person = Math.max(step.person, Math.hypot(r.out.pos.x - L.px, r.out.pos.z - L.pz) / Math.max(dt, .016)); if (L.outN > 60) o.carMoveOut = Math.max(o.carMoveOut, Math.hypot(r.pos.x - L.x, r.pos.z - L.z)); } }
      last[id] = { x: r.pos.x, z: r.pos.z, out: !!r.out, px: r.out?.pos.x, pz: r.out?.pos.z, outN: r.out ? (L?.outN ?? 0) + 1 : 0 };
    }
  }
  return { fps: +(frames / 22).toFixed(1), longestMs: Math.round(long), fastestMps: step, seen, bodies: G?.children.map(c => ({ vis: c.visible, parts: c.children.length })), cards: [...(s.rt?.cards ?? [])] };
})()
