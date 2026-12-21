// games/apex/tools/perf/runMatrix.mjs
//
// Runs a reproducible baseline + noise-floor matrix using run.mjs and prints compare.mjs tables.
//
// Usage:
//   node games/apex/tools/perf/runMatrix.mjs [--preset=arc|adaptive|lighting] [--tier=mid]
//     [--headed] [--warmupSec=20] [--laps=3] [--lapSec=12] [--outDir=D:/plajah-tmp/perf]
//     [--url=http://127.0.0.1:4333] [--prefix=arc] [--dry-run]
//
// Presets:
//   arc (default): noise_1, noise_2 (defaults), all_off (strata=0&heroTrees=0&treeAtlas=0&treeLod=0&groveLight=0),
//                  base_def (defaults), rad_on (radiance=local)
//   lighting: Strata and local Radiance in isolation and together, holding vegetation constant.
//   adaptive:      noise_1, noise_2 (adaptiveDetail=0), ad_off (adaptiveDetail=0), ad_on (adaptiveDetail=1)

import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runScript = path.join(here, 'run.mjs');
const cmpScript = path.join(here, 'compare.mjs');

function parseArgs(argv) {
  const flags = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq > 0) flags[arg.slice(2, eq)] = arg.slice(eq + 1);
    else flags[arg.slice(2)] = true;
  }
  const preset = String(flags.preset ?? 'arc');
  const tier = String(flags.tier ?? 'mid');
  const prefix = String(flags.prefix ?? (flags.headed ? preset : `${preset}_headless`));
  return {
    preset,
    tier,
    prefix,
    headed: Boolean(flags.headed),
    nativeGpu: Boolean(flags.nativeGpu),
    dryRun: Boolean(flags['dry-run']),
    warmupSec: String(flags.warmupSec ?? 20),
    laps: String(flags.laps ?? 3),
    lapSec: String(flags.lapSec ?? 12),
    outDir: String(flags.outDir ?? 'D:/plajah-tmp/perf'),
    url: String(flags.url ?? 'http://127.0.0.1:4333'),
    extraQuery: flags.extraQuery ? String(flags.extraQuery).replace(/^[?&]/, '') : '',
  };
}

function buildPlan(opts) {
  const q = (parts) => [opts.extraQuery, `tier=${opts.tier}`, ...parts].filter(Boolean).join('&');
  if (opts.preset === 'lighting') {
    const flags=new URLSearchParams(opts.extraQuery);
    if(flags.has('strata')||flags.has('radiance'))throw Error('The lighting preset controls strata and radiance');
    const tag=name=>opts.prefix+'_'+name;
    const noise=[tag('noise_1'),tag('noise_2')];
    return {
      runs:[['noise_1',0,false],['noise_2',0,false],['strata',1,false],['local',0,true],['both',1,true]]
        .map(([name,stream,local])=>({tag:tag(name),query:q(['strata='+stream,local?'radiance=local':''])})),
      compares:[['noise_1','strata'],['noise_1','local'],['strata','both'],['local','both']]
        .map(([a,b])=>({a:tag(a),b:tag(b),noise})),
    };
  }
  if (opts.preset === 'adaptive') {
    return {
      runs: [
        { tag: `${opts.prefix}_noise_1`, query: q(['adaptiveDetail=0']) },
        { tag: `${opts.prefix}_noise_2`, query: q(['adaptiveDetail=0']) },
        { tag: `${opts.prefix}_ad_off`, query: q(['adaptiveDetail=0']) },
        { tag: `${opts.prefix}_ad_on`, query: q(['adaptiveDetail=1']) },
      ],
      compares: [
        { a: `${opts.prefix}_ad_off`, b: `${opts.prefix}_ad_on`, noise: [`${opts.prefix}_noise_1`, `${opts.prefix}_noise_2`] },
      ],
    };
  }
  if (opts.preset !== 'arc') {
    throw new Error(`Unknown preset "${opts.preset}". Expected "arc", "adaptive", or "lighting".`);
  }
  return {
    runs: [
      { tag: `${opts.prefix}_noise_1`, query: q([]) },
      { tag: `${opts.prefix}_noise_2`, query: q([]) },
      { tag: `${opts.prefix}_all_off`, query: q(['strata=0', 'heroTrees=0', 'treeAtlas=0', 'treeLod=0', 'groveLight=0']) },
      { tag: `${opts.prefix}_base_def`, query: q([]) },
      { tag: `${opts.prefix}_rad_on`, query: q(['radiance=local']) },
    ],
    compares: [
      { a: `${opts.prefix}_all_off`, b: `${opts.prefix}_base_def`, noise: [`${opts.prefix}_noise_1`, `${opts.prefix}_noise_2`] },
      { a: `${opts.prefix}_base_def`, b: `${opts.prefix}_rad_on`, noise: [`${opts.prefix}_noise_1`, `${opts.prefix}_noise_2`] },
    ],
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const plan = buildPlan(opts);
  const common = [
    ...(opts.nativeGpu ? ['--nativeGpu'] : []),
    ...(opts.headed ? ['--headed'] : []),
    `--warmupSec=${opts.warmupSec}`,
    `--laps=${opts.laps}`,
    `--lapSec=${opts.lapSec}`,
    `--outDir=${opts.outDir}`,
    `--url=${opts.url}`,
  ];

  console.log(`[matrix] preset=${opts.preset} tier=${opts.tier} headed=${opts.headed} dryRun=${opts.dryRun}`);
  for (const r of plan.runs) {
    const args = [runScript, r.tag, r.query, ...common];
    console.log(`> node ${args.join(' ')}`);
    if (!opts.dryRun) execFileSync(process.execPath, args, { stdio: 'inherit' });
  }
  for (const c of plan.compares) {
    const args = [cmpScript, c.a, c.b, `--dir=${opts.outDir}`, `--noise=${c.noise.join(',')}`];
    console.log(`> node ${args.join(' ')}`);
    if (!opts.dryRun) execFileSync(process.execPath, args, { stdio: 'inherit' });
  }
}

main();
