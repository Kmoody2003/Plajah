// playkit/stream/loadBudget.ts
//
// The load budget every playkit game is built against, first-party and user games alike. The pack builder
// and Game Studio's publish step both call checkBootBudget(); a game over budget does not publish until its
// boot lane is cut (lower-res first textures, defer music, coarse terrain first, etc.).
//
// Target: interactive in ~2 s on a 50 Mbps connection and ~5 s on 20 Mbps mobile, with a cold cache.
// Wire time ≈ bootBytes * 8 / Mbps; decode / shader time is budgeted separately by the engine profiler.

export type LoadClass = 'web-mobile' | 'web-desktop' | 'app';

export interface BootBudget {
  /** bytes on the wire before the player can act */
  bootBytes: number;
  /** HTTP requests before the player can act (pointer + boot lane + engine code) */
  bootRequests: number;
  /** largest single entry in the boot lane: one huge file serialises decode */
  maxBootEntry: number;
}

const MB = 1024 * 1024;
export const BOOT_BUDGETS: Record<LoadClass, BootBudget> = {
  'web-mobile':  { bootBytes: 8 * MB,  bootRequests: 6,  maxBootEntry: 2 * MB },
  'web-desktop': { bootBytes: 16 * MB, bootRequests: 8,  maxBootEntry: 4 * MB },
  'app':         { bootBytes: 64 * MB, bootRequests: 12, maxBootEntry: 16 * MB },
};

export interface BudgetReport {
  ok: boolean;
  cls: LoadClass;
  bootBytes: number;
  estSeconds: { mbps20: number; mbps50: number; mbps200: number };
  problems: string[];
  /** biggest boot entries first: where to cut */
  heaviest: Array<{ path: string; bytes: number }>;
}

export function checkBootBudget(
  bootEntries: Array<{ path: string; bytes: number }>,
  cls: LoadClass = 'web-mobile',
  requests = 2,
): BudgetReport {
  const b = BOOT_BUDGETS[cls];
  const bootBytes = bootEntries.reduce((s, e) => s + e.bytes, 0);
  const problems: string[] = [];
  if (bootBytes > b.bootBytes) problems.push(`boot lane ${(bootBytes / MB).toFixed(1)} MB > ${(b.bootBytes / MB).toFixed(0)} MB`);
  if (requests > b.bootRequests) problems.push(`${requests} boot requests > ${b.bootRequests}`);
  const heaviest = [...bootEntries].sort((x, y) => y.bytes - x.bytes).slice(0, 8);
  for (const e of heaviest) if (e.bytes > b.maxBootEntry) problems.push(`${e.path} is ${(e.bytes / MB).toFixed(1)} MB in boot (max ${(b.maxBootEntry / MB).toFixed(0)} MB): ship a low tier first`);
  const sec = (mbps: number) => Math.round((bootBytes * 8 / (mbps * 1e6)) * 10) / 10;
  return { ok: !problems.length, cls, bootBytes, estSeconds: { mbps20: sec(20), mbps50: sec(50), mbps200: sec(200) }, problems, heaviest };
}
