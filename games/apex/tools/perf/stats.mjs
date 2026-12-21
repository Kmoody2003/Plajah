// games/apex/tools/perf/stats.mjs
//
// Pure math & comparison helpers for the Apex performance harness (Job A).
// Used by run.mjs, compare.mjs, and games/apex/tests/perfHarness.test.ts.

export function percentile(sorted, q) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1));
  return sorted[idx];
}

/**
 * Summarize raw requestAnimationFrame interval deltas (ms).
 * Mirrors playkit/world/renderBudget.ts FrameBudget by ignoring non-positive deltas
 * and stalls >= 500 ms (tab switch / initial pause), while still counting them in `droppedStalls`.
 */
export function computeFrameStats(rawDeltasMs) {
  const allPositive = [];
  const valid = [];
  let droppedStalls = 0;
  for (let i = 0; i < rawDeltasMs.length; i++) {
    const dt = rawDeltasMs[i];
    if (!(dt > 0 && Number.isFinite(dt))) continue;
    allPositive.push(dt);
    if (dt >= 500) { droppedStalls++; continue; }
    valid.push(dt);
  }
  const usedUnfilteredFallback = valid.length === 0 && allPositive.length > 0;
  const source = usedUnfilteredFallback ? allPositive : valid;
  let slowOver16_67 = 0;
  let slowOver33 = 0;
  let sum = 0;
  for (let i = 0; i < source.length; i++) {
    const dt = source[i];
    sum += dt;
    if (dt > 16.67) slowOver16_67++;
    if (dt > 33.0) slowOver33++;
  }
  const sorted = source.slice().sort((a, b) => a - b);
  const count = sorted.length;
  const mean = count ? sum / count : 0;
  const fps = sum > 0 ? (1000 * count) / sum : 0;
  const r2 = (v) => Number(v.toFixed(2));
  return {
    count,
    droppedStalls,
    ...(usedUnfilteredFallback ? { usedUnfilteredFallback: true } : {}),
    mean: r2(mean),
    p50: r2(percentile(sorted, 0.5)),
    p95: r2(percentile(sorted, 0.95)),
    p99: r2(percentile(sorted, 0.99)),
    min: count ? r2(sorted[0]) : 0,
    max: count ? r2(sorted[count - 1]) : 0,
    fps: r2(fps),
    slowOver16_67,
    slowOver33,
    slowOver16_67Pct: count ? r2((slowOver16_67 / count) * 100) : 0,
    slowOver33Pct: count ? r2((slowOver33 / count) * 100) : 0,
  };
}

/** Normalize a circuit path point (`{x, y?, z}` or `[x, z]` or `[x, y, z]`) to `{x, y, z}`. */
export function normalizePathPoint(pt) {
  if (Array.isArray(pt)) {
    if (pt.length >= 3) return { x: pt[0], y: pt[1], z: pt[2] };
    return { x: pt[0], y: 0, z: pt[1] };
  }
  return { x: pt.x, y: Number.isFinite(pt.y) ? pt.y : 0, z: pt.z };
}

export function buildClosedPathMetrics(rawPoints) {
  const pts = rawPoints.map(normalizePathPoint);
  const n = pts.length;
  if (n < 2) throw new Error('Circuit path needs at least 2 points');
  const cum = new Float64Array(n + 1);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    total += Math.hypot(b.x - a.x, b.z - a.z);
    cum[i + 1] = total;
  }
  return { pts, cum, length: total };
}

export function sampleClosedPath(metrics, distM) {
  const { pts, cum, length } = metrics;
  const n = pts.length;
  let d = distM % length;
  if (d < 0) d += length;
  // Binary search segment containing `d`.
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid - 1;
  }
  const a = pts[lo];
  const b = pts[(lo + 1) % n];
  const segLen = Math.max(1e-6, cum[lo + 1] - cum[lo]);
  const t = (d - cum[lo]) / segLen;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/**
 * Sample camera + look-ahead pose at distance `distM` along the closed circuit path.
 * Uses fixed `heightOffsetM` above path elevation and `leadM` forward look target.
 */
export function samplePathPose(metrics, distM, heightOffsetM = 6, leadM = 28) {
  const p = sampleClosedPath(metrics, distM);
  const ahead = sampleClosedPath(metrics, distM + leadM);
  return {
    x: p.x,
    y: p.y + heightOffsetM,
    z: p.z,
    tx: ahead.x,
    ty: ahead.y + Math.max(1.5, heightOffsetM * 0.45),
    tz: ahead.z,
  };
}

const COMPARED_METRICS = [
  { key: 'p50', label: 'p50 frame ms', lowerIsBetter: true, get: (r) => r.frames?.p50 },
  { key: 'p95', label: 'p95 frame ms', lowerIsBetter: true, get: (r) => r.frames?.p95 },
  { key: 'p99', label: 'p99 frame ms', lowerIsBetter: true, get: (r) => r.frames?.p99 },
  { key: 'fps', label: 'sustained FPS', lowerIsBetter: false, get: (r) => r.frames?.fps },
  { key: 'slowOver16_67Pct', label: 'slow >16.67ms %', lowerIsBetter: true, get: (r) => r.frames?.slowOver16_67Pct },
  { key: 'slowOver33Pct', label: 'slow >33ms %', lowerIsBetter: true, get: (r) => r.frames?.slowOver33Pct },
  { key: 'calls', label: 'draw calls (avg)', lowerIsBetter: true, get: (r) => r.render?.callsMean },
  { key: 'triangles', label: 'triangles (avg)', lowerIsBetter: true, get: (r) => r.render?.trianglesMean },
  { key: 'coldLoadMs', label: 'cold load ms', lowerIsBetter: true, get: (r) => r.coldLoadMs },
  { key: 'jsHeapMB', label: 'JS heap MB', lowerIsBetter: true, get: (r) => r.memory?.usedJSHeapMB },
];

/** Measure run-to-run noise floor from two identical-query runs. */
export function computeNoiseFloor(runA, runB) {
  const floor = {};
  for (const m of COMPARED_METRICS) {
    const va = m.get(runA);
    const vb = m.get(runB);
    if (typeof va !== 'number' || typeof vb !== 'number' || !Number.isFinite(va) || !Number.isFinite(vb)) continue;
    const abs = Math.abs(vb - va);
    const denom = Math.max(1e-6, (Math.abs(va) + Math.abs(vb)) * 0.5);
    floor[m.key] = {
      abs: Number(abs.toFixed(3)),
      pct: Number(((abs / denom) * 100).toFixed(2)),
    };
  }
  return floor;
}

/** Compare report `b` against baseline report `a`, flagging deltas within the noise floor. */
export function compareReports(reportA, reportB, noiseFloor = null) {
  const rows = [];
  for (const m of COMPARED_METRICS) {
    const a = m.get(reportA);
    const b = m.get(reportB);
    if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) {
      rows.push({ key: m.key, label: m.label, a: a ?? null, b: b ?? null, delta: null, pct: null, status: 'missing' });
      continue;
    }
    const delta = Number((b - a).toFixed(3));
    const pct = a !== 0 ? Number((((b - a) / Math.abs(a)) * 100).toFixed(2)) : (b === 0 ? 0 : null);
    const n = noiseFloor?.[m.key];
    let status = 'changed';
    if (n && Math.abs(delta) <= n.abs) {
      status = 'within-noise';
    } else if (Math.abs(delta) < 1e-6) {
      status = 'unchanged';
    } else {
      const improved = m.lowerIsBetter ? delta < 0 : delta > 0;
      status = improved ? 'improved' : 'regressed';
    }
    rows.push({
      key: m.key,
      label: m.label,
      a,
      b,
      delta,
      pct,
      noiseAbs: n?.abs ?? null,
      status,
    });
  }
  return {
    baseline: reportA.tag ?? 'A',
    candidate: reportB.tag ?? 'B',
    hasNoiseFloor: Boolean(noiseFloor),
    backendMatch: reportA.env?.backend === reportB.env?.backend,
    tierMatch: reportA.env?.tier === reportB.env?.tier,
    weatherMatch: reportA.weather === reportB.weather,
    resolutionMatch:
      reportA.env?.viewport?.width === reportB.env?.viewport?.width &&
      reportA.env?.viewport?.height === reportB.env?.viewport?.height,
    rows,
  };
}

export function formatComparisonTable(cmp) {
  const lines = [];
  lines.push(`Compare: ${cmp.baseline} -> ${cmp.candidate}`);
  const warnings = [];
  if (!cmp.backendMatch) warnings.push('backend mismatch');
  if (!cmp.tierMatch) warnings.push('tier mismatch');
  if (!cmp.weatherMatch) warnings.push('weather mismatch');
  if (!cmp.resolutionMatch) warnings.push('viewport mismatch');
  if (!cmp.hasNoiseFloor) warnings.push('no noise floor provided (run same query twice + --noise)');
  if (warnings.length) lines.push(`Warnings: ${warnings.join('; ')}`);
  lines.push('');
  lines.push(`${'Metric'.padEnd(20)} ${'Base'.padStart(10)} ${'Cand'.padStart(10)} ${'Delta'.padStart(10)} ${'%'.padStart(8)} ${'Noise'.padStart(8)}  Status`);
  lines.push('-'.repeat(84));
  for (const r of cmp.rows) {
    const fmt = (v) => (v === null || v === undefined ? 'n/a' : String(v));
    const pct = r.pct === null ? 'n/a' : `${r.pct > 0 ? '+' : ''}${r.pct.toFixed(1)}%`;
    const dlt = r.delta === null ? 'n/a' : `${r.delta > 0 ? '+' : ''}${r.delta}`;
    const ns = r.noiseAbs === null ? '-' : `±${r.noiseAbs}`;
    lines.push(
      `${r.label.padEnd(20)} ${fmt(r.a).padStart(10)} ${fmt(r.b).padStart(10)} ${dlt.padStart(10)} ${pct.padStart(8)} ${ns.padStart(8)}  ${r.status}`,
    );
  }
  return lines.join('\n');
}
