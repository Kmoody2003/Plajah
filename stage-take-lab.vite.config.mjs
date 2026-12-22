// Stage take latency lab -> http://127.0.0.1:3211/labs/stage-take-latency/index.html
// /slow/* serves media that takes a set time to arrive, like a cloud image or clip on venue Wi-Fi.
import fs from 'node:fs';
import base from './stage-bus-lab.vite.config.mjs';

const slow = {
  name: 'slow-media',
  configureServer(s) {
    s.middlewares.use('/slow', (req, res) => {
      const u = new URL(req.url, 'http://x');
      const ms = Number(u.searchParams.get('ms') || 0);
      if (u.pathname === '/missing') { res.statusCode = 404; res.end(); return; }
      const first = !/bytes=[1-9]/.test(req.headers.range || '');
      setTimeout(() => {
        res.setHeader('Cache-Control', 'max-age=600');
        if (u.pathname === '/img') {
          res.setHeader('Content-Type', 'image/svg+xml');
          res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="#${u.searchParams.get('c')}"/></svg>`);
          return;
        }
        const f = 'public/backdrops/forest-loop-01.mp4', size = fs.statSync(f).size;
        const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        const a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : size - 1;
        res.statusCode = m ? 206 : 200;
        res.setHeader('Content-Type', 'video/mp4'); res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Length', b - a + 1);
        if (m) res.setHeader('Content-Range', `bytes ${a}-${b}/${size}`);
        fs.createReadStream(f, { start: a, end: b }).pipe(res);
      }, first ? ms : 0);
    });
  },
};
export default { ...base, cacheDir: 'node_modules/.vite-stage-take-lab', plugins: [slow, ...base.plugins], optimizeDeps: { entries: ['labs/stage-take-latency/index.html', 'stage-bus-lab.html'] }, server: { ...base.server, port: 3211 } };
