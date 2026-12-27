// node labs/viz-core/land.mjs out.jpg [ids|all] [t] [cols] [width]
import sharp from 'sharp'; import { open, page } from './open.mjs';
const [out, which = 'all', t = 20, cols = 3, width = 640] = process.argv.slice(2), b = await open(process.env.GPU || 'dgpu', '700,460'), p = await page(b, 'land.html'), ids = (await p.evaluate(() => window.ids)).filter(i => which === 'all' || which.split(',').some(w => i.includes(w)));
const W = 1920, H = 1080, tw = +width, th = Math.round(tw * 9 / 16), cells = [];
for (const [i, id] of ids.entries()) { const r = await p.evaluate(([a, b, c, d]) => window.shot(a, b, c, d), [id, +t, W, H]); if (!r) { console.log('no picture', id); continue; } console.log(id, r.load + ' ms to first frame'); cells.push({ input: await sharp(Buffer.from(r.url.split(',')[1], 'base64')).resize(tw, th).toBuffer(), left: (i % cols) * tw, top: Math.floor(i / cols) * th }); }
await sharp({ create: { width: tw * Math.min(cols, ids.length), height: Math.ceil(ids.length / cols) * th, channels: 3, background: '#000' } }).composite(cells).jpeg({ quality: 90 }).toFile(out); await b.close();
