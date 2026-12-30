// scripts/games/testRun.ts: opens a game in a real browser on the graphics card and plays its test run. Shared by recordShaders.ts and checkGame.ts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium, type Page } from 'playwright';

export interface TestRun { game: string; page: string; profiles: Record<string, string>; ready: string; steps: { name: string; do: string; until?: string; seconds: number }[]; budget?: Record<string, number>; drawn?: string }
export const argOf = (n: string, d = ''): string => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
export const readRun = (game: string): TestRun => { if (!/^[\w-]+$/.test(game)) throw new Error('--game <name>'); return JSON.parse(fs.readFileSync(`games/${game}/playkit.test-run.json`, 'utf8')) as TestRun; };
export interface Game { page: Page; errors: string[]; at(): number; ready(expr: string): Promise<void>; close(): Promise<void> }

export async function openGame(url: string, who: string, init?: string): Promise<Game> {
  const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c: string): void => { if (fs.existsSync(LOCK)) execFileSync(process.execPath, [LOCK, c, who], { stdio: 'ignore' }); };
  lock('acquire');
  const dir = fs.existsSync('D:/plajah-tmp') ? 'D:/plajah-tmp/perf/profile-tally' : `${process.env.TMPDIR ?? process.env.TEMP ?? '/tmp'}/playkit-test-run`;
  try {
    const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', viewport: { width: 1600, height: 900 }, args: ['--mute-audio', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
    const page = ctx.pages()[0] ?? await ctx.newPage(), errors: string[] = [], t0 = Date.now(); page.setDefaultTimeout(300_000);
    page.on('pageerror', (e) => { errors.push(e.message); }); page.on('console', (m) => { if (/pressure=|tier (drop|down|->)|quality.*(low|mid)/i.test(m.text())) console.log(`  ${Math.round((Date.now() - t0) / 1000)}s`, m.text().slice(0, 200)); if (/GPUValidation|WebGPU.*(error|invalid)|pipeline failed/i.test(m.text())) errors.push(m.text().slice(0, 200)); });
    if (init) await page.addInitScript(init);
    const close = async (): Promise<void> => { await ctx.close().catch(() => undefined); lock('release'); };
    try { await page.goto(url, { waitUntil: 'domcontentloaded' }); } catch (e) { await close(); throw e; }
    return { page, errors, at: () => (Date.now() - t0) / 1000, ready: async (x) => { await page.waitForFunction(x, undefined, { polling: 500 }); }, close };
  } catch (e) { lock('release'); throw e; }
}
/** the steps are the game's own file in the repository, so its expressions are run as written */
export async function playSteps(g: Game, run: TestRun, before: (name: string) => Promise<void>, after?: (name: string) => Promise<void>): Promise<void> {
  for (const s of run.steps) { await before(s.name); await g.page.evaluate(s.do + ';0'); if (s.until) await g.page.waitForFunction(s.until, undefined, { polling: 500 }); await g.page.waitForTimeout(s.seconds * 1000); await after?.(s.name); }
}

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
/** the built game, as a web server would hand it out */
export async function serveBuilt(game: string): Promise<{ base: string; close(): void }> {
  const root = path.resolve('public'), server = http.createServer((q, s) => {
  const f = path.join(root, decodeURIComponent((q.url ?? '/').split('?')[0]));
  if (!path.resolve(f).startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404).end(); return; }
  const n = fs.statSync(f).size, h = { 'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes' }, m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '');
  if (m) { const a = +m[1], b = m[2] ? Math.min(+m[2], n - 1) : n - 1; s.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(s); } else { s.writeHead(200, { ...h, 'Content-Length': n }); fs.createReadStream(f).pipe(s); }
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${(server.address() as { port: number }).port}/games/${game}/play`, close: () => server.close() };
}
