// games/apex/tools/perf/run.mjs
//
// Performance harness for Apex (Job A, games/apex/HANDOFF-NEXT-ANTIGRAVITY.md).
// Usage:
//   node games/apex/tools/perf/run.mjs <tag> [query] [--headed] [--warmupSec=20] [--laps=3]
//     [--lapSec=12] [--url=http://127.0.0.1:4333] [--outDir=D:/plajah-tmp/perf]
//     [--width=1280] [--height=720] [--camHeight=6] [--lead=28] [--no-lock]
//
// Examples:
//   node games/apex/tools/perf/run.mjs base_off "tier=mid&strata=0&heroTrees=0&treeAtlas=0"
//   node games/apex/tools/perf/run.mjs base_def "tier=mid"
//   node games/apex/tools/perf/run.mjs arc_rad_on "tier=mid&radiance=local" --headed
//
// Headless Chrome runs are intended for harness verification only. Real Intel Arc numbers
// must be captured headed on Arc hardware (--headed). GPU time is recorded ONLY when
// timestamp-query is exposed — never estimated.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { buildClosedPathMetrics, computeFrameStats, samplePathPose } from './stats.mjs';

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      else flags[arg.slice(2)] = true;
    } else {
      positional.push(arg);
    }
  }
  const tag = positional[0];
  if (!tag) {
    throw new Error('Usage: node games/apex/tools/perf/run.mjs <tag> [query] [--headed] [--warmupSec=20] [--laps=3] [--lapSec=12]');
  }
  return {
    tag,
    query: positional[1] ?? '',
    headed: Boolean(flags.headed),
    nativeGpu: Boolean(flags.nativeGpu),
    warmupSec: Number(flags.warmupSec ?? 20),
    laps: Number(flags.laps ?? 3),
    lapSec: Number(flags.lapSec ?? 12),
    baseUrl: String(flags.url ?? 'http://127.0.0.1:4333').replace(/\/$/, ''),
    outDir: String(flags.outDir ?? 'D:/plajah-tmp/perf'),
    width: Number(flags.width ?? 1280),
    height: Number(flags.height ?? 720),
    camHeight: Number(flags.camHeight ?? 6),
    lead: Number(flags.lead ?? 28),
    noLock: Boolean(flags['no-lock']),
    loadTimeoutMs: Number(flags.loadTimeoutMs ?? 210000),
  };
}

function checkFreeBytes(targetDir) {
  try {
    const drive = path.parse(path.resolve(targetDir)).root;
    const stats = fs.statfsSync(drive);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

function runLock(action, name) {
  const lockScript = 'D:/plajah-tmp/browserlock/lock.mjs';
  if (!fs.existsSync(lockScript)) {
    throw new Error(`Browser lock script missing or inaccessible: ${lockScript}`);
  }
  execFileSync(process.execPath, [lockScript, action, name], { stdio: 'inherit' });
}

function avg(arr) {
  const nums = arr.filter((v) => typeof v === 'number' && Number.isFinite(v));
  return nums.length ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2)) : null;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const freeBytes = checkFreeBytes(opts.outDir);
  if (freeBytes !== null && freeBytes < 256 * 1024 * 1024) {
    throw new Error(`Insufficient free space on target volume (${(freeBytes / (1024 * 1024)).toFixed(0)} MiB < 256 MiB)`);
  }
  fs.mkdirSync(opts.outDir, { recursive: true });

  const lockName = `apex-perf-${opts.tag}`;
  let lockHeld = false;
  if (!opts.noLock) {
    runLock('acquire', lockName);
    lockHeld = true;
  }

  let browser;
  const consoleErrors = [];
  try {
    const browserExe = [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ].find((p) => fs.existsSync(p));
    const args = [
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      ...(opts.headed || opts.nativeGpu ? [] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
      '--enable-unsafe-webgpu',
    ];
    browser = await chromium.launch({
      headless: !opts.headed,
      ...(browserExe ? { executablePath: browserExe } : {}),
      args,
    });

    const page = await browser.newPage({ viewport: { width: opts.width, height: opts.height } });
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`console: ${m.text()}`); });
    page.on('requestfailed', (req) => {
      consoleErrors.push(`requestfailed: ${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'unknown'})`);
    });

    const qs = opts.query ? `intro=off&${opts.query.replace(/^\?/, '')}` : 'intro=off';
    const targetUrl = `${opts.baseUrl}/region.html?${qs}`;

    const tLoad0 = Date.now();
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: opts.loadTimeoutMs });
    // Poll bootStage every 15s (non-overlapping) without altering frame timing once booted.
    let beatInFlight = false;
    const bootBeat = setInterval(() => {
      if (beatInFlight) return;
      beatInFlight = true;
      page.evaluate(() => ({
        hasViewer: Boolean(window.regionViewer),
        bootText: document.getElementById('bootStage')?.textContent ?? null,
      })).then((d) => console.log(`[perf] boot +${Math.round((Date.now() - tLoad0) / 1000)}s viewer=${d.hasViewer} stage=${d.bootText}`))
        .catch(() => {})
        .finally(() => { beatInFlight = false; });
    }, 15000);
    // Wait until bootStage is hidden AND regionViewer.frameStats exists (options MUST be 3rd arg!).
    try {
      await page.waitForFunction(() => {
        const rv = window.regionViewer;
        if (!rv || typeof rv.frameStats !== 'function') return false;
        const el = document.getElementById('bootStage');
        if (!el) return true;
        const cs = getComputedStyle(el);
        return el.hidden || cs.display === 'none' || cs.visibility === 'hidden' || el.offsetParent === null || cs.opacity === '0';
      }, undefined, { timeout: opts.loadTimeoutMs });
    } catch (err) {
      const diag = await page.evaluate(() => ({
        hasViewer: Boolean(window.regionViewer),
        hasFrameStats: typeof window.regionViewer?.frameStats,
        bootText: document.getElementById('bootStage')?.textContent ?? null,
        bootDisplay: document.getElementById('bootStage') ? getComputedStyle(document.getElementById('bootStage')).display : null,
      })).catch(() => null);
      console.error('[perf] boot wait diagnostics:', diag, 'errors:', consoleErrors.slice(0, 8));
      throw err;
    } finally {
      clearInterval(bootBeat);
    }
    const adapter = await page.evaluate(() => {
      const r=window.regionViewer?.renderer;
      const info=r?.backend?.adapter?.info ?? r?.backend?.device?.adapterInfo;
      if(info)return {vendor:info.vendor,architecture:info.architecture,description:info.description};
      const gl=r?.getContext?.();
      const ext=gl?.getExtension?.('WEBGL_debug_renderer_info');
      return ext ? {description:gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)} : null;
    });
    const coldLoadMs = Date.now() - tLoad0;

    // Lock clear daytime weather identically across every run.
    const weatherSet = await page.evaluate(() => {
      try { if (typeof window.setTod === 'function') window.setTod('clear'); } catch {}
      try { window.regionViewer?.wx?.setWeather?.('clear', false, true); } catch {}
      return true;
    });
    void weatherSet;

    // Read the ironport_grand_circuit camera line.
    const rawPath = await page.evaluate(() => {
      const paths = window.coursePaths?.();
      return paths?.ironport_grand_circuit ?? null;
    });
    if (!Array.isArray(rawPath) || rawPath.length < 2) {
      throw new Error('window.coursePaths().ironport_grand_circuit unavailable or empty');
    }
    const pathMetrics = buildClosedPathMetrics(rawPath);
    // A debug camera alone leaves the map active, disabling vegetation,
    // streaming and street lighting. Enter the world before sampling.
    await page.evaluate(([a,b])=>{
      const xz=p=>Array.isArray(p)?[p[0],p.length>=3?p[2]:p[1]]:[p.x,p.z];
      window.regionViewer.freeAt(xz(a),xz(b));
    },rawPath.slice(0,2));
    await page.waitForFunction(()=>Boolean(window.regionViewer.drive()),undefined,{timeout:30000});

    // Probe real GPU timestamp-query support (never estimate GPU time).
    const gpuProbe = await page.evaluate(() => {
      const r = window.regionViewer?.renderer;
      const hasWebGpuTs = Boolean(r?.backend?.device?.features?.has?.('timestamp-query'));
      let hasWebGlTimer = false;
      try {
        const gl = r?.getContext?.();
        if (gl && typeof gl.getExtension === 'function') {
          hasWebGlTimer = Boolean(gl.getExtension('EXT_disjoint_timer_query_webgl2'));
        }
      } catch {}
      return {
        supported: hasWebGpuTs || hasWebGlTimer,
        webgpuTimestampQuery: hasWebGpuTs,
        webglDisjointTimerQuery: hasWebGlTimer,
        reason: hasWebGpuTs || hasWebGlTimer ? 'hardware query available' : 'timestamp-query not exposed on this renderer/backend',
      };
    });

    // Inject helper inside page to fly the exact fixed circuit camera path and sample rAF deltas.
    const flyResults = await page.evaluate(async ({ pts, warmupSec, laps, lapSec, camHeight, lead }) => {
      const rv = window.regionViewer;
      const n = pts.length;
      const cum = [0];
      let totalLen = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        const ax = Array.isArray(a) ? a[0] : a.x;
        const az = Array.isArray(a) ? a[a.length >= 3 ? 2 : 1] : a.z;
        const bx = Array.isArray(b) ? b[0] : b.x;
        const bz = Array.isArray(b) ? b[b.length >= 3 ? 2 : 1] : b.z;
        totalLen += Math.hypot(bx - ax, bz - az);
        cum.push(totalLen);
      }
      const sampleAt = (dist) => {
        let d = dist % totalLen;
        if (d < 0) d += totalLen;
        let lo = 0, hi = n - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (cum[mid] <= d) lo = mid; else hi = mid - 1;
        }
        const a = pts[lo], b = pts[(lo + 1) % n];
        const ax = Array.isArray(a) ? a[0] : a.x, ay = Array.isArray(a) ? (a.length >= 3 ? a[1] : 0) : (a.y ?? 0), az = Array.isArray(a) ? a[a.length >= 3 ? 2 : 1] : a.z;
        const bx = Array.isArray(b) ? b[0] : b.x, by = Array.isArray(b) ? (b.length >= 3 ? b[1] : 0) : (b.y ?? 0), bz = Array.isArray(b) ? b[b.length >= 3 ? 2 : 1] : b.z;
        const seg = Math.max(1e-6, cum[lo + 1] - cum[lo]);
        const t = (d - cum[lo]) / seg;
        return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, z: az + (bz - az) * t };
      };
      const setPose = (dist) => {
        const p = sampleAt(dist);
        const h = sampleAt(dist + lead);
        rv.cam(p.x, p.y + camHeight, p.z, h.x, h.y + Math.max(1.5, camHeight * 0.45), h.z);
      };

      const runPhase = (durationSec, record) => new Promise((resolve) => {
        const deltas = [];
        const samples = [];
        let last = performance.now();
        const t0 = last;
        let lastSnap = t0;
        const step = (now) => {
          const elapsedSec = (now - t0) / 1000;
          const dist = ((elapsedSec / Math.max(0.1, lapSec)) % 1) * totalLen;
          setPose(dist);
          if (record) {
            deltas.push(now - last);
            if (now - lastSnap >= 1000) {
              lastSnap = now;
              try {
                const fs = rv.frameStats();
                samples.push({
                  t: Number(elapsedSec.toFixed(2)),
                  calls: fs.calls ?? null,
                  triangles: fs.triangles ?? null,
                  heroTrees: fs.heroTrees ?? null,
                  atlasTrees: fs.atlasTrees ?? null,
                  strata: fs.strata ?? null,
                  radianceVersion: window.apexLocalRad?.version ?? null,
                  radiancePending: window.apexLocalRad?.pending ?? null,
                  radianceReady: window.apexLocalRad ? window.apexLocalRad.pending<window.apexLocalRad.n**2 : false,
                  scale: fs.scale ?? null,
                  adaptiveDetail: fs.adaptiveDetail ?? null,
                  tier: fs.tier ?? null,
                  backend: fs.backend ?? null,
                });
              } catch {}
            }
          }
          last = now;
          if (elapsedSec >= durationSec) {
            resolve({ deltas, samples, lastFrameStats: rv.frameStats() });
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      try {
        await runPhase(warmupSec, false);
        const lapData = [];
        for (let l = 0; l < laps; l++) {
          lapData.push(await runPhase(lapSec, true));
        }
        const mem = performance.memory
          ? {
              usedJSHeapMB: Number((performance.memory.usedJSHeapMB ?? performance.memory.usedJSHeapSize / 1048576).toFixed(2)),
              totalJSHeapMB: Number((performance.memory.totalJSHeapMB ?? performance.memory.totalJSHeapSize / 1048576).toFixed(2)),
              jsHeapLimitMB: Number((performance.memory.jsHeapSizeLimit / 1048576).toFixed(2)),
            }
          : null;
        return { totalLen: Number(totalLen.toFixed(1)), lapData, mem };
      } finally {
        rv.cam(); // always release fixed camera
      }
    }, {
      pts: rawPath,
      warmupSec: opts.warmupSec,
      laps: opts.laps,
      lapSec: opts.lapSec,
      camHeight: opts.camHeight,
      lead: opts.lead,
    });

    const allDeltas = flyResults.lapData.flatMap((l) => l.deltas);
    const allSamples = flyResults.lapData.flatMap((l) => l.samples);
    const lastFs = flyResults.lapData[flyResults.lapData.length - 1]?.lastFrameStats ?? {};
    const frames = computeFrameStats(allDeltas);

    const report = {
      tag: opts.tag,
      query: opts.query,
      url: targetUrl,
      capturedAt: new Date().toISOString(),
      weather: 'clear',
      path: {
        circuit: 'ironport_grand_circuit',
        points: rawPath.length,
        lengthM: Number(pathMetrics.length.toFixed(1)),
        camHeightM: opts.camHeight,
        leadM: opts.lead,
        warmupSec: opts.warmupSec,
        laps: opts.laps,
        lapSec: opts.lapSec,
      },
      env: {
        headed: opts.headed,
        adapter,
        hardwareNote: opts.nativeGpu && !opts.headed ? 'headless native GPU requested, verify recorded adapter' : opts.headed
          ? 'headed run (verify actual GPU adapter before treating as Arc benchmark)'
          : 'headless software check only — not an Intel Arc FPS measurement',
        viewport: { width: opts.width, height: opts.height },
        backend: lastFs.backend ?? 'unknown',
        tier: lastFs.tier ?? 'unknown',
        scale: lastFs.scale ?? null,
        adaptiveDetail: lastFs.adaptiveDetail ?? null,
      },
      coldLoadMs,
      frames,
      perLapFrames: flyResults.lapData.map((l, idx) => ({ lap: idx + 1, ...computeFrameStats(l.deltas) })),
      render: {
        callsMean: avg(allSamples.map((s) => s.calls)),
        trianglesMean: avg(allSamples.map((s) => s.triangles)),
        lastCalls: lastFs.calls ?? null,
        lastTriangles: lastFs.triangles ?? null,
      },
      counters: {
        heroTrees: lastFs.heroTrees ?? null,
        atlasTrees: lastFs.atlasTrees ?? null,
        strata: lastFs.strata ?? null,
        // A final snapshot can miss every detail swap during a moving lap.
        activeTowerIds: [...new Set(allSamples.flatMap(s=>(s.strata??[]).filter(t=>t.active).map(t=>t.id)))],
        peakStreamBytes: Math.max(0,...allSamples.flatMap(s=>(s.strata??[]).map(t=>t.packBytes??0))),
        radianceSamples: allSamples.filter(s=>s.radianceVersion!=null).length,
        radianceVersions: new Set(allSamples.map(s=>s.radianceVersion).filter(v=>v!=null)).size,
        meanPendingCells: avg(allSamples.map(s=>s.radiancePending)),
        frameBudgetReport: {
          p50: lastFs.p50 ?? null,
          p95: lastFs.p95 ?? null,
          p99: lastFs.p99 ?? null,
          fps: lastFs.fps ?? null,
          pressure: lastFs.pressure ?? null,
        },
      },
      gpuTime: gpuProbe.supported
        ? { supported: true, measuredMs: null, note: `${gpuProbe.reason}; wire pass-level GPU timestamps in region.ts to populate.` }
        : { supported: false, measuredMs: null, reason: gpuProbe.reason },
      memory: flyResults.mem ?? { supported: false, reason: 'performance.memory not exposed' },
      missingCounters: [
        ...(!gpuProbe.supported
          ? ['gpuTime (timestamp-query unavailable)']
          : ['gpuTime.measuredMs (pass-level timestamp query not yet wired in region.ts)']),
        ...(!flyResults.mem ? ['performance.memory'] : []),
        ...(lastFs.calls == null ? ['render.calls'] : []),
        ...(lastFs.triangles == null ? ['render.triangles'] : []),
      ],
      consoleErrors,
    };

    const requested=new URL(targetUrl).searchParams;
    const issues=[];
    if(requested.get('strata')==='1' && !report.counters.activeTowerIds.length)issues.push('No active Strata towers sampled');
    if(requested.get('radiance')==='local' && !allSamples.some(s=>s.radianceReady))issues.push('Local Radiance cells never populated');
    if(!frames.count)issues.push('No usable frame intervals');
    report.validation={issues,valid:issues.length===0};
    const outPath = path.join(opts.outDir, `${opts.tag}.json`);
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    if(issues.length)throw Error(issues.join(', ')+' (diagnostics saved to '+outPath+')');
    console.log(`[perf] saved ${outPath}`);
    console.log(
      `  backend=${report.env.backend} tier=${report.env.tier} coldLoad=${coldLoadMs}ms | ` +
      `p50=${frames.p50} p95=${frames.p95} p99=${frames.p99}ms fps=${frames.fps}` +
      `${frames.usedUnfilteredFallback ? ' (unfiltered >=500ms)' : ''} | ` +
      `>16.67=${frames.slowOver16_67} (${frames.slowOver16_67Pct}%) >33=${frames.slowOver33} | ` +
      `calls=${report.render.callsMean} tris=${report.render.trianglesMean} errors=${consoleErrors.length}`,
    );
    if (frames.usedUnfilteredFallback) {
      console.log(`  frameBudgetReport: p50=${report.counters.frameBudgetReport.p50}ms p95=${report.counters.frameBudgetReport.p95}ms fps=${report.counters.frameBudgetReport.fps}`);
    }
    if (report.missingCounters.length) console.log(`  missing counters: ${report.missingCounters.join(', ')}`);
  } finally {
    await browser?.close();
    if (lockHeld) {
      try { runLock('release', lockName); } catch (e) { console.warn('[perf] lock release warning:', e); }
    }
  }
}

// Keep unused export reference lint-clean in case callers inspect pose helper.
void samplePathPose;

main().catch((err) => { console.error(err); process.exit(1); });
