// Era Clash 3D: per-frame CPU at sea and in the village, for the Playkit adoption work (docs/era-clash-3d-playkit-adoption.md).
// node scripts/eraclash3d/playkitBench.mjs [extra url flags, e.g. "bundles"] [--profile]
// Against the :4352 no-reload server (launch.json "eraclash-3d-playkit"); ERA_URL overrides. Prints the per-second rows of the
// F9 perf log (core/perfLog.ts) averaged over 12 s at each spot, and with --profile the top self-time functions.
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const profile = args.includes('--profile');
const flags = args.filter((a) => !a.startsWith('--'));
const base = new URL(process.env.ERA_URL ?? 'http://127.0.0.1:4352/');
const SECS = Number(process.env.SECS ?? 12);

function rows(log) {
  // "   12s  31 fps  worst   48 ms  cpu  22.1  gpu  10.0  draws   303  720p 60  sea:boat"
  return log.split('\n').map((l) => l.match(/^\s*(\d+)s\s+(\d+) fps\s+worst\s+(\d+) ms\s+cpu\s+([\d.]+)\s+gpu\s+([\d.]+)\s+draws\s+(\d+)/)).filter(Boolean)
    .map((m) => ({ t: +m[1], fps: +m[2], worst: +m[3], cpu: +m[4], gpu: +m[5], draws: +m[6] }));
}
const mean = (a, k) => a.reduce((s, r) => s + r[k], 0) / Math.max(1, a.length);

async function spot(page, cdp, name, setup, arg) {
  await page.evaluate(setup, arg);
  // settle: at least SETTLE s, then until no shader has been built for 10 s (first-sight builds), at most SETTLE_MAX s
  await page.waitForTimeout(Number(process.env.SETTLE ?? 20) * 1000);
  const settle0 = Date.now();
  for (let last = -1, quietSince = Date.now(); Date.now() - settle0 < Number(process.env.SETTLE_MAX ?? 240) * 1000; ) {
    const n = await page.evaluate(() => window.eraclash3d.renderer._nodes?.nodeBuilderCache?.size ?? 0);
    if (n !== last) { last = n; quietSince = Date.now(); } else if (Date.now() - quietSince > 10000) break;
    await page.waitForTimeout(1000);
  }
  console.log(JSON.stringify({ name, settledExtraS: Math.round((Date.now() - settle0) / 1000) }));
  const probe = () => page.evaluate(() => { const r = window.eraclash3d.renderer; return { builds: r._nodes?.nodeBuilderCache?.size ?? 0, deferred: globalThis.__buildDeferred?.() ?? 0, misses: globalThis.__shaderMisses?.length ?? 0 }; });
  const b0 = await probe();
  if (profile) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
  await page.waitForTimeout(SECS * 1000);
  let top = null;
  if (profile) {
    const { profile: p } = await cdp.send('Profiler.stop');
    const self = new Map(), byId = new Map(p.nodes.map((n) => [n.id, n]));
    const dt = p.timeDeltas; let total = 0;
    p.samples.forEach((id, i) => {
      const n = byId.get(id), f = n.callFrame, k = `${f.functionName || '(anon)'} ${f.url.replace(/.*\//, '').replace(/\?.*/, '')}:${f.lineNumber}`;
      self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0)); total += dt[i] ?? 0;
    });
    top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, us]) => `${(us / total * 100).toFixed(1).padStart(5)}%  ${k}`);
    // inclusive time per function (each stack counted once per function) and the heaviest path into chosen hot spots
    const key = (n) => { const f = n.callFrame; return `${f.functionName || '(anon)'} ${f.url.replace(/.*\//, '').replace(/\?.*/, '')}:${f.lineNumber}`; };
    const selfById = new Map(); p.samples.forEach((id, i) => selfById.set(id, (selfById.get(id) ?? 0) + (dt[i] ?? 0)));
    const parent = new Map(); for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const incl = new Map(), pathW = new Map();
    for (const [id, us] of selfById) {
      const seen = new Set(); const chain = [];
      for (let x = id; x !== undefined; x = parent.get(x)) { const k = key(byId.get(x)); chain.push(k); if (seen.has(k)) continue; seen.add(k); incl.set(k, (incl.get(k) ?? 0) + us); }
      for (let i = 0; i < chain.length; i++) if (/applyBoneTransform|getMaterialCacheKey|_projectObject|updateMatrixWorld|^build /.test(chain[i])) {
        const pk = chain.slice(i, i + 9).filter((k) => !/^\(anon\)|^(build|getNodeType|analyze|setup) chunk/.test(k) || k === chain[i]).slice(0, 7).join(' <- ');
        pathW.set(pk, (pathW.get(pk) ?? 0) + us); break;
      }
    }
    top.push('-- inclusive --', ...[...incl].filter(([k]) => !/^\((program|root|idle)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, us]) => `${(us / total * 100).toFixed(1).padStart(5)}%  ${k}`));
    top.push('-- hot paths --', ...[...pathW].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, us]) => `${(us / total * 100).toFixed(1).padStart(5)}%  ${k}`));
  }
  const b1 = await probe();
  const log = await page.evaluate(() => globalThis.eraPerfLog?.() ?? '');
  const missTop = await page.evaluate((n0) => { const m = (globalThis.__shaderMisses ?? []).slice(n0); const by = {}; for (const x of m) { const k = `${x.obj} | ${x.mat}${x.shadow ? ' (shadow)' : ''}`; by[k] = (by[k] ?? 0) + x.ms; } return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 12); }, b0.misses);
  const secs = rows(log).slice(-(SECS - 1));   // the last whole seconds: the measured window
  const r = { name, n: secs.length, fps: +mean(secs, 'fps').toFixed(1), cpu: +mean(secs, 'cpu').toFixed(1), gpu: +mean(secs, 'gpu').toFixed(1), draws: Math.round(mean(secs, 'draws')), worst: Math.max(0, ...secs.map((s) => s.worst)) };
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${flags.join('+') || 'base'}.jpg`, quality: 80 });
  r.bundles = await page.evaluate(() => { const b = window.eraclash3d.bundles; return b ? { ...b } : null; });
  r.newBuilds = b1.builds - b0.builds; r.deferredPerSec = +((b1.deferred - b0.deferred) / SECS).toFixed(1);
  console.log(JSON.stringify(r));
  if (missTop.length) console.log('shader builds in the window (ms by object):\n' + missTop.map(([k, ms]) => `  ${String(ms).padStart(6)}  ${k}`).join('\n'));
  if (top) console.log(top.join('\n'));
  return r;
}

const SPOTS = (process.env.SPOTS ?? 'sea,village').split(',');
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const out = [];
try {
  for (const where of SPOTS) {
    // the sea is the opening raid (Haru on the boat); the village is a fresh load on land (?nosea) warped into the merchant street
    const url = new URL(base.href);
    url.search = '?' + ['opening=0', 'fps', 'fps60', 'hour=10', 'sky=clear', ...(where === 'village' ? ['nosea'] : []), ...flags].join('&');
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    page.on('pageerror', (e) => console.error('pageerror', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text().slice(0, 300)); });
    const cdp = await page.context().newCDPSession(page);
    // NET=1: a home connection (40 ms, 50 Mbps down) for the load-time comparison (?stream=1 vs loose files); both pay it alike
    if (process.env.NET) { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 50e6 / 8, uploadThroughput: 10e6 / 8 }); }
    const tStart = Date.now();
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(() => document.querySelector('#loading')?.classList.contains('done') && !!window.eraclash3d?.actions, null, { timeout: 900000, polling: 1000 });
    const loaded = Date.now() - tStart;
    await page.evaluate(() => window.eraclash3d.begin());
    await page.waitForFunction(() => window.eraclash3d.state.mode === 'play', null, { timeout: 300000, polling: 500 });
    console.log(JSON.stringify({ where, url: url.search, loadedMs: loaded, playMs: Date.now() - tStart }));
    // the simulation is paused the moment the player is placed (PAUSE=0 keeps it running): every run then renders the same frozen
    // scene, so an A/B compares render cost, not how many raiders happened to be in the fight at that second
    const hold = process.env.PAUSE !== '0';
    out.push({ ...(await spot(page, cdp, where, where === 'village'
      ? (h) => { window.eraclash3d.warp(10); if (h) window.eraclash3d.pause(true); }
      : (h) => { if (h) window.eraclash3d.pause(true); }, hold)), loadedMs: loaded, playMs: Date.now() - tStart });
    await page.close();
  }
} finally {
  await browser.close();
}
console.log('RESULT ' + JSON.stringify({ flags, out }));
