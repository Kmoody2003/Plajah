// Renders the Parlor's still art into public/games/parlor/art.
//   node scripts/parlor-art/render.mjs <out dir> <job> [json options] ...   e.g.  chess '{"key":"wk"}'
//   node scripts/parlor-art/render.mjs all            → everything, into public/games/parlor/art
import { build } from 'esbuild';
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..');
const js = (await build({ entryPoints: [path.join(here, 'page.js')], bundle: true, write: false, format: 'iife', nodePaths: [path.join(root, 'node_modules')], logLevel: 'error' })).outputFiles[0].text;
const browser = await chromium.launch({ args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage(); page.on('console', m => /error|warn/.test(m.type()) && console.log(m.text().slice(0, 900))); page.on('pageerror', e => console.log(e.message));
await page.setContent('<body></body>'); await page.addScriptTag({ content: js }); await page.waitForFunction(() => window.ready);
export async function job(name, o) { const t = Date.now(), r = await page.evaluate(([n, x]) => window.runJob(n, x), [name, o]); console.log(name, JSON.stringify(o), Date.now() - t + 'ms', r.meta ? JSON.stringify(r.meta) : ''); return { buf: Buffer.from(r.png.split(',')[1], 'base64'), meta: r.meta }; }

const args = process.argv.slice(2);
if (args[0] === 'all') { const { all } = await import('./all.mjs'); await all(job, path.join(root, 'public/games/parlor/art'), sharp, args[1]); }
else { const out = args.shift(); fs.mkdirSync(out, { recursive: true }); while (args.length) { const n = args.shift(), o = JSON.parse(args.shift() ?? '{}'); const { buf } = await job(n, o); fs.writeFileSync(path.join(out, `${n}-${Object.values(o).filter(v => typeof v === 'string').join('-') || Object.values(o).join('-')}.png`), buf); } }
await browser.close();
