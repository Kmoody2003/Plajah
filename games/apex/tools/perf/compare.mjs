// games/apex/tools/perf/compare.mjs
//
// Compare two perf harness JSON reports produced by run.mjs, flagging any delta
// smaller than the measured run-to-run noise floor.
//
// Usage:
//   node games/apex/tools/perf/compare.mjs <a> <b> [--dir=D:/plajah-tmp/perf] [--noise=<n1>,<n2>]
//
// Example:
//   node games/apex/tools/perf/compare.mjs base_off base_def --noise=noise_1,noise_2

import fs from 'node:fs';
import path from 'node:path';
import { compareReports, computeNoiseFloor, formatComparisonTable } from './stats.mjs';

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      else flags[arg.slice(2)] = true;
    } else {
      pos.push(arg);
    }
  }
  if (pos.length < 2) {
    throw new Error('Usage: node games/apex/tools/perf/compare.mjs <a> <b> [--dir=D:/plajah-tmp/perf] [--noise=<n1>,<n2>]');
  }
  return {
    a: pos[0],
    b: pos[1],
    dir: String(flags.dir ?? 'D:/plajah-tmp/perf'),
    noise: flags.noise ? String(flags.noise).split(',').map((s) => s.trim()) : null,
  };
}

function loadReport(ref, dir) {
  const candidate = ref.endsWith('.json') || fs.existsSync(ref) ? ref : path.join(dir, `${ref}.json`);
  const report=JSON.parse(fs.readFileSync(candidate, 'utf8'));
  if(report.validation?.valid===false)throw Error('Invalid run '+ref+' '+report.validation.issues.join(', '));
  return report;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const reportA = loadReport(opts.a, opts.dir);
  const reportB = loadReport(opts.b, opts.dir);
  let noiseFloor = null;
  if (opts.noise && opts.noise.length === 2) {
    const n1 = loadReport(opts.noise[0], opts.dir);
    const n2 = loadReport(opts.noise[1], opts.dir);
    noiseFloor = computeNoiseFloor(n1, n2);
  }
  const cmp = compareReports(reportA, reportB, noiseFloor);
  console.log(formatComparisonTable(cmp));
  if (reportA.env?.headed === false || reportB.env?.headed === false) {
    console.log('\nNote: headless run(s) detected — verify wins headed on real Intel Arc hardware.');
  }
}

main();
