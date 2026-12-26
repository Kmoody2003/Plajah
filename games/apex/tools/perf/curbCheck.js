// Runs in the game's page (fpsLab.mjs --still=<n> --curbs): one held frame drawn with the curbs' distance limit on and off, by whichever renderer has the
// curbs. The eye is also lifted straight up, looking the same way: what was hidden from the street can show from there.
window.__curbCheck = async ({ r, R, q, camera, rt, draw }) => {
  let before, drawn; const C = window.curbRange, host = window.pjCity?.streets.host, W = rt.width, H = rt.height, pictures = {}, y0 = camera.position.y;
  if (!C?.stats.chunks) throw new Error('curbCheck: no curbs yet');
  const set = (on) => { C.on = on; const reach = C.update(camera.position, camera.projectionMatrix.elements[5]); if (host) host.range.view = reach; };
  const half = (h) => { const e = h >> 10 & 31, f = h & 1023, v = e ? (e === 31 ? 65504 : 2 ** (e - 15) * (1 + f / 1024)) : f * 2 ** -24; return h >> 15 ? -v : v; };
  const px = async (on) => { set(on); for (let i = 0; i < 2; i++) { before = { ...r.info.render }; draw(); drawn = [r.info.render.triangles - before.triangles, r.info.render.drawCalls - before.drawCalls]; await q.onSubmittedWorkDone(); } const a = await r.readRenderTargetPixelsAsync(rt, 0, 0, W, H, 0); 
    // the card pads every row to 256 bytes (the last one may be short): take the padding out
    const bytes = W * 4 * a.BYTES_PER_ELEMENT, step = Math.ceil(bytes / 256) * 256 / a.BYTES_PER_ELEMENT, f = new Float32Array(W * H * 4), n = a instanceof Uint16Array ? half : (v) => v; if (a.length < step * (H - 1) + W * 4) throw new Error('curbCheck: unexpected picture size ' + a.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W * 4; x++) f[y * W * 4 + x] = n(a[y * step + x]); return f; };
  // what the eye would see of a value: exposed so the picture's middle brightness is grey, then rolled off
  const show = (a, k) => (v) => 255 * Math.sqrt(Math.max(0, a[v] * k) / (1 + Math.max(0, a[v] * k)));
  const diff = (a, b, k) => { const A = show(a, k), B = show(b, k); let any = 0, seen = 0, big = 0; for (let i = 0; i < W * H; i++) { let d = 0, raw = 0; for (let c = 0; c < 3; c++) { const o = i * 4 + c; if (a[o] !== b[o]) raw = 1; d = Math.max(d, Math.abs(A(o) - B(o))); } any += raw; if (d > 6) seen++; big = Math.max(big, d); } return { changed: any, visibly: seen, percent: +(100 * seen / (W * H)).toFixed(3), most: Math.round(big) }; };
  const picture = (a, k) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), im = x.createImageData(W, H), S = show(a, k); for (let i = 0; i < W * H; i++) { for (let j = 0; j < 3; j++) im.data[i * 4 + j] = S(i * 4 + j); im.data[i * 4 + 3] = 255; } x.putImageData(im, 0, 0); return c.toDataURL('image/png'); };
  const out = { renderer: host ? 'plajah' : 'three', eye: [camera.position.x, y0, camera.position.z].map(Math.round), views: {} };
  for (const up of [0, 10, 30, 80, 250]) { camera.position.y = y0 + up; camera.updateMatrixWorld(true);
    const all = await px(false), again = await px(false), was = drawn, lim = await px(true), now = drawn;
    const lum = []; for (let i = 0; i < all.length; i += 4 * 97) lum.push(all[i + 1]); lum.sort((p, s) => p - s); const k = 0.6 / Math.max(1e-4, lum[lum.length >> 1]);
    out.views['+' + up + ' m'] = { reach: Math.round(C.stats.reach), chunks: C.stats.near + ' of ' + C.stats.chunks, limited: diff(all, lim, k), noise: diff(all, again, k), threeTriangles: [was[0], now[0]], threeCalls: [was[1], now[1]] };
    if (up === 30 || up === 80) { pictures[up + 'all'] = picture(all, k); pictures[up + 'limit'] = picture(lim, k); } }
  camera.position.y = y0; camera.updateMatrixWorld(true);
  // the card's own clock over every pass of the frame, the two ways taking turns
  const dev = r.backend.device, N = 256, qs = dev.createQuerySet({ type: 'timestamp', count: N }), buf = dev.createBuffer({ size: N * 8, usage: 0x200 | 4 }), back = dev.createBuffer({ size: N * 8, usage: 1 | 8 }), make = dev.createCommandEncoder.bind(dev), saved = [], cost = [];
  let skipped = 0; const time = async (on) => { let n = 0, over = false; set(on); dev.createCommandEncoder = (d) => { const e = make(d); for (const f of ['beginRenderPass', 'beginComputePass']) { const was = e[f].bind(e); e[f] = (x) => { if (n * 2 >= N) { over = true; return was(x); } const i = n++; return was({ ...x, timestampWrites: { querySet: qs, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } }); }; } return e; };
    const t0 = performance.now(); try { draw(); } finally { delete dev.createCommandEncoder; } const cpu = performance.now() - t0;
    const e = make(); e.resolveQuerySet(qs, 0, n * 2, buf, 0); e.copyBufferToBuffer(buf, 0, back, 0, N * 8); q.submit([e.finish()]); await back.mapAsync(1); const t = new BigUint64Array(back.getMappedRange().slice(0)); back.unmap(); let ms = 0; for (let i = 0; i < n; i++) ms += Number(t[i * 2 + 1] - t[i * 2]) / 1e6; return [over ? NaN : ms, cpu]; };
  for (let i = 0; i < 63; i++) { const first = i % 2 === 0, a = await time(first), b = await time(!first), [on, off] = first ? [a, b] : [b, a]; if (Number.isNaN(on[0] + off[0])) skipped++; else if (i > 2) { saved.push([off[0] - on[0], off[1] - on[1]]); cost.push(off[0]); } }
  const at = (x, f) => +[...x].sort((p, s) => p - s)[Math.floor(x.length * f)].toFixed(2), three = (x) => [0.25, 0.5, 0.75].map((f) => at(x, f));
  out.rounds = [cost.length, skipped]; out.cardMs = at(cost, 0.5); out.savedOnCard = three(saved.map((x) => x[0])); out.savedOnProcessor = three(saved.map((x) => x[1])); qs.destroy(); buf.destroy(); back.destroy(); set(true);
  return { ...out, pictures };
};
