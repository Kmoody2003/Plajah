// What the browser itself does during play, thread by thread (a script profile calls all of it "(program)").
//   node games/apex/tools/perf/traceTop.mjs <tag> [query] [--url=…] [--secs=4] [--drive] [--settled]
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), [tag = 'trace', query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', out = flags.outDir ?? 'D:/plajah-tmp/perf', LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-trace-' + tag], { stdio: 'ignore' });
fs.mkdirSync(out, { recursive: true }); lock('acquire'); let ctx;
try {
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-tally', { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000); const page = ctx.pages()[0] ?? await ctx.newPage(), t0 = Date.now(), say = (...a) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s`, ...a);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer, el = document.getElementById('bootStage'); if (!v?.frameStats || !window.coursePaths?.().ironport_grand_circuit?.length) return false; return !el || getComputedStyle(el).opacity === '0' || getComputedStyle(el).display === 'none'; });
  await page.evaluate(() => regionViewer.startDrive('ironport_grand_circuit')); await page.waitForFunction(() => Boolean(regionViewer.drive())); say('on the road');
  if ('settled' in flags) await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { polling: 2000 }); await page.waitForTimeout(8000);
  if (flags.eval) say('eval', JSON.stringify(await page.evaluate(flags.eval)));
  if ('drive' in flags) { await page.keyboard.down('KeyW'); await page.waitForTimeout(9000); }
  const s = await ctx.browser()?.newBrowserCDPSession?.() ?? await ctx.newCDPSession(page), ev = []; s.on('Tracing.dataCollected', (d) => ev.push(...d.value));
  await s.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: ['toplevel', 'v8', 'devtools.timeline', 'disabled-by-default-v8.gc', 'blink', 'gpu', 'cc', 'viz', '__metadata', 'disabled-by-default-devtools.timeline', 'gpu.dawn', 'base', 'ipc'] } });
  await page.evaluate(() => { window.__f = 0; const f = () => { window.__f++; requestAnimationFrame(f); }; f(); }); const secs = +(flags.secs ?? 4); await page.waitForTimeout(secs * 1000); const frames = await page.evaluate(() => window.__f);
  const done = new Promise((r) => s.once('Tracing.tracingComplete', r)); await s.send('Tracing.end'); await done; say(frames, 'frames in', secs, 's;', ev.length, 'events');
  const names = new Map(), th = new Map(); for (const e of ev) if (e.ph === 'M' && (e.name === 'thread_name' || e.name === 'process_name')) names.set(e.name[0] + e.pid + '/' + (e.name[0] === 't' ? e.tid : ''), e.args.name);
  for (const e of ev) if (e.ph === 'X' && e.dur) { const k = e.pid + '/' + e.tid; (th.get(k) ?? th.set(k, []).get(k)).push(e); }
  const rows = [...th].map(([k, l]) => { l.sort((a, b) => a.ts - b.ts || b.dur - a.dur); const own = new Map(), st = []; let busy = 0; for (const e of l) { while (st.length && st.at(-1).ts + st.at(-1).dur <= e.ts) st.pop(); if (st.length) { const p = st.at(-1); own.set(p.key, own.get(p.key) - e.dur); } else busy += e.dur; const x = e.args?.data ?? {}, w = e.args?.src_func ?? (x.functionName ? x.functionName : ''); e.key = e.name + (w ? ' ' + w : ''); own.set(e.key, (own.get(e.key) ?? 0) + e.dur); st.push(e); } return { k, busy, own }; }).sort((a, b) => b.busy - a.busy);
  for (const r of rows.slice(0, 7)) { const [pid] = r.k.split('/'); say(`== ${names.get('p' + pid + '/')} · ${names.get('t' + r.k)}: ${(r.busy / 1000 / frames).toFixed(1)} ms a frame`); for (const [n, d] of [...r.own].sort((a, b) => b[1] - a[1]).slice(0, 14)) if (d / 1000 / frames > 0.2) console.log('     ', (d / 1000 / frames).toFixed(1).padStart(6), n); }
} finally { await ctx?.close().catch(() => {}); lock('release'); }
