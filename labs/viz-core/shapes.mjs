// node labs/viz-core/shapes.mjs out.jpg [ids|all] — each landscape on the screen shapes people really build
import sharp from 'sharp'; import { open, page } from './open.mjs';
const [out, which = 'all', t = 20] = process.argv.slice(2), b = await open(process.env.GPU || 'dgpu', '700,460'), p = await page(b, 'land.html'), ids = (await p.evaluate(() => window.ids)).filter(i => which === 'all' || which.split(',').some(w => i.includes(w)));
const SHAPES = [[1920, 1080], [2560, 720], [3072, 512], [1080, 1080], [810, 1080], [607, 1080], [360, 1080]], H = 170, cells = []; let y = 0, W = 0;
for (const id of ids) { let x = 0; for (const [w, h] of SHAPES) { const r = await p.evaluate(([a, b, c, d]) => window.shot(a, b, c, d), [id, +t, w, h]); if (!r) { console.log('no picture', id, w, h); continue; } const tw = Math.round(H * w / h); cells.push({ input: await sharp(Buffer.from(r.url.split(',')[1], 'base64')).resize(tw, H).toBuffer(), left: x, top: y }); x += tw + 6; } W = Math.max(W, x); y += H + 6; console.log(id); }
await sharp({ create: { width: W, height: y, channels: 3, background: '#f0f' } }).composite(cells).jpeg({ quality: 88 }).toFile(out); await b.close();
