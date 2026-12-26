// Stage output smoothness lab -> node labs/stage-output-smooth/run.mjs  (CLIPS=<folder of mp4s>)
// /clip/<name> answers ranges in 8 MB chunks, as the Windows app's localmedia route does.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import base from './stage-bus-lab.vite.config.mjs';
const dir = process.env.CLIPS || 'public/backdrops', CHUNK = 8 * 1024 * 1024;
const clips = { name: 'clips', configureServer(s) { s.middlewares.use('/clip', (req, res) => {
  const f = path.join(dir, path.basename(new URL(req.url, 'http://x').pathname));
  if (!fs.existsSync(f)) { res.statusCode = 404; res.end(); return; }
  const size = fs.statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const a = m ? +m[1] : 0, b = m ? Math.min(m[2] ? +m[2] : size - 1, size - 1, a + CHUNK - 1) : size - 1;
  res.statusCode = m ? 206 : 200;
  res.setHeader('Content-Type', 'video/mp4'); res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Length', b - a + 1);
  if (m) res.setHeader('Content-Range', `bytes ${a}-${b}/${size}`);
  fs.createReadStream(f, { start: a, end: b }).pipe(res);
}); } };
// BASE=<commit> PORT=3213: the same lab on the Stage code of that commit, for a side by side run.
const old = process.env.BASE && { name: 'base-code', enforce: 'pre', load(id) {
  const rel = path.relative(process.cwd(), id.split('?')[0]).replace(/\\/g, '/');
  if (/^(services\/ambo|components\/scripture)\/\w+\.tsx?$/.test(rel)) try { return execFileSync('git', ['show', `${process.env.BASE}:${rel}`], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
} };
const port = Number(process.env.PORT || 3212);
export default { ...base, cacheDir: `node_modules/.vite-stage-smooth-lab-${port}`, plugins: [old, clips, ...base.plugins], optimizeDeps: { entries: ['labs/stage-output-smooth/index.html'] }, server: { ...base.server, port } };
