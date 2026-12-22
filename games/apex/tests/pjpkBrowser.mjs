import { chromium } from 'playwright';
import { readFileSync, openSync, readSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { buildSync } from 'esbuild';
import assert from 'node:assert/strict';

const dir = process.env.PJPK_APEX_DIR || 'D:/plajah-tmp/pjpk/apex';
const index = JSON.parse(readFileSync(join(dir, 'stream.json'), 'utf8'));
const pack = openSync(join(dir, index.pack), 'r');
const inline = readFileSync('games/apex/region.html','utf8').split(/\r?\n/).find(l => l.includes('window.__plajahStream='));
assert.ok(inline);
const js = buildSync({ entryPoints:['playkit/stream/streamPack.ts'], bundle:true, write:false, globalName:'PJPK', format:'iife' }).outputFiles[0].text;
const browser = await chromium.launch({ headless:true, executablePath:chromium.executablePath() });
try {
  const page = await browser.newPage();
  let bytes = 0, ranges = 0;
  await page.route('**/*', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path === '/') return route.fulfill({contentType:'text/html',body:'<script>'+inline+'</script>'});
    if (path.endsWith('/stream.json')) return route.fulfill({json:index});
    if (!path.endsWith('/'+index.pack)) return route.abort();
    const [,a,b] = /^bytes=(\d+)-(\d+)$/.exec(req.headers().range);
    const body = Buffer.alloc(+b - +a + 1);
    assert.equal(readSync(pack,body,0,body.length,+a),body.length);
    bytes += body.length;
    ranges++;
    return route.fulfill({status:206,headers:{'Content-Range':'bytes '+a+'-'+b+'/'+index.bytes},body});
  });
  for (const visit of ['cold','warm']) {
    bytes = ranges = 0;
    await page.goto('http://localhost/');
    await page.addScriptTag({content:js});
    const result = await page.evaluate(async () => {
      const s = window.__plajahStream;
      const p = await PJPK.openStream(s.url,{eagerBytes:8388608,background:false},s.pointer);
      await p.boot(await s.boot);
      const paths = p.bootPaths();
      if (!paths.length || !paths.every(u=>p.isReady(u))) throw Error('incomplete preload');
      const readyMs = performance.now();
      const cache = await caches.open('plajah-pjpk-v1');
      for (let i=0;i<100 && (await cache.keys()).length<paths.length;i++) await new Promise(r=>setTimeout(r,20));
      return {readyMs,files:paths.length,hits:p.progress.cacheHits,errors:p.progress.hashErrors};
    });
    console.log({visit,bytes,ranges,...result});
    assert.equal(result.errors,0);
    assert.ok(bytes<=8388608);
    assert.equal(ranges,visit==='cold'?1:0);
    if (visit==='warm') assert.equal(result.hits,result.files);
  }
  const workerJs = buildSync({ entryPoints:['games/apex/src/terrainGrid.worker.ts'], bundle:true, write:false, format:'iife' }).outputFiles[0].text;
  const smoke = await page.evaluate(async source => {
    const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
    const worker = new Worker(url, {type:'module'});
    const grid = await new Promise((resolve,reject) => {
      worker.onmessage = e => resolve(e.data);
      worker.onerror = e => reject(Error(e.message));
      worker.postMessage({width:7,height:5,ox:0,oz:0,mpp:2,exag:1,heights:new Float32Array(35)});
    });
    worker.terminate();
    URL.revokeObjectURL(url);
    const p = await PJPK.openStream(window.__plajahStream.url, {background:false,eagerBytes:8388608});
    const uninstall = PJPK.installStream(p);
    const widths = [];
    for (const name of ['albedo.jpg', 'albedo_hi.jpg']) {
      const path = '/games/apex/region/' + name;
      const image = new Image();
      await new Promise((resolve,reject) => {
        image.onload = resolve;
        image.onerror = () => reject(Error(path));
        image.src = path;
      });
      await image.decode();
      widths.push(image.naturalWidth);
      p.release(path);
    }
    uninstall();
    return {widths, normals:grid.nor.length, up:grid.nor[1]};
  },workerJs);
  console.log(smoke);
  assert.equal(smoke.normals,36);
  assert.equal(smoke.up,1);
  assert.ok(smoke.widths[1] > smoke.widths[0]);
} finally { await browser.close(); closeSync(pack); }
