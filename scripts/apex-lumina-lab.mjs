// Lumina's buildings alone on a blank page (no game round them): draws, errors and a picture, old way and new, on either renderer. About a minute, little memory.
//   node scripts/apex-lumina-lab.mjs <outdir> webgpu|webgl|fallback     (fallback: three's WebGPURenderer on its WebGL 2 backend)
import fs from 'node:fs';
import { chromium } from 'playwright';
const [out, kind = 'webgpu'] = process.argv.slice(2), O = 'http://127.0.0.1:4339'; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--enable-unsafe-webgpu'] });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } }), errs = new Map(), t0 = Date.now(), say = (...a) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const err = (s) => errs.set(s.slice(0, 700), (errs.get(s.slice(0, 700)) ?? 0) + 1); page.on('pageerror', (e) => err('PAGE ' + e.message)); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) err(m.type() + ' ' + m.text()); else if (/lumina/.test(m.text())) say(m.text()); });
await page.route('**/lumlab.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><style>body{margin:0}</style><body></body>' }));
await page.goto(O + '/lumlab.html');
say(await page.evaluate(async (kind) => {
  const [T, G, C, A] = await Promise.all([import('/@id/three'), import('/@id/three/webgpu'), import('/src/lumina/city.ts'), import('/@fs/C:/Users/Kenne/plajah/playkit/parts/photorealArchMaterials.ts')]);
  const gl = kind === 'webgl', r = gl ? new T.WebGLRenderer() : new G.WebGPURenderer({ forceWebGL: kind === 'fallback' }); if (!gl) await r.init();
  r.setSize(1280, 720); r.shadowMap.enabled = true; r.toneMapping = T.ACESFilmicToneMapping; document.body.append(r.domElement);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(60, 1280 / 720, 0.5, 9000); scene.background = new T.Color(0x0b1020); scene.add(new T.HemisphereLight(0x8fa4d8, 0x2a2622, 0.5));
  const sun = new T.DirectionalLight(0xbfd0ff, 0.9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 260, bottom: -260, near: 1, far: 1600 }); scene.add(sun, sun.target);
  const plan = await (await fetch('/games/apex/region/lumina_city.json')).json(), P = plan.towers[0];
  const floor = new T.Mesh(new T.PlaneGeometry(9000, 9000), gl ? new T.MeshStandardMaterial({ color: 0x55585c }) : new G.MeshStandardNodeMaterial({ color: 0x55585c })); floor.rotation.x = -Math.PI / 2; floor.position.set(P.x, P.y - 0.1, P.z); floor.receiveShadow = true; scene.add(floor);
  const city = C.buildLuminaCity({ plan, tier: 'high', maxTexSize: 1024, anisotropy: 2, simple: kind !== 'webgpu', webgl: gl }); scene.add(city.group); await city.ready;
  const L = window.L = { r, scene, cam, sun, city, A, night: 1, err: null, views: [[P.x + 150, P.y + 3, P.z + 190, P.x, P.y + 30, P.z], [P.x + 900, P.y + 260, P.z + 700, P.x, P.y + 20, P.z]],
    look(i) { const v = this.views[i]; cam.position.set(v[0], v[1], v[2]); cam.lookAt(v[3], v[4], v[5]); sun.position.set(P.x + 300, P.y + 700, P.z + 380); sun.target.position.set(P.x, P.y, P.z); },
    frame(t) { city.update(t, this.night, cam.position); A.updatePhotorealWebGPUAtmosphere(this.night); return gl ? r.render(scene, cam) : r.renderAsync(scene, cam); } };
  L.look(0); let t = 1; /* whole hours: the moving facades stand still, so two pictures can be compared */ const loop = async () => { try { await L.frame(t += 3600); } catch (e) { L.err = String(e.stack ?? e).slice(0, 500); return; } requestAnimationFrame(loop); }; loop();
  return { kind: r.constructor.name, gpu: !!r.backend?.isWebGPUBackend, ...city.stats() };
}, kind));
const settle = () => page.waitForFunction(() => { const s = window.L.city.stats(), k = s.near * 10 + s.pending; if (window.L.k !== k) { window.L.k = k; window.L.at = performance.now(); } return window.L.err || (s.near > 0 && !s.pending && performance.now() - window.L.at > 6000); }, null, { timeout: 60000, polling: 300 });
await settle(); await page.waitForTimeout(2500);
for (const [v, night] of [[0, 1], [0, 0], [1, 1]]) for (const lean of [true, false]) {
  await page.evaluate(([v, n, l]) => { window.L.look(v); window.L.night = n; window.L.sun.intensity = n ? 0.9 : 3; window.L.scene.background.set(n ? 0x0b1020 : 0x9fb8d4); window.L.city.lean(l); }, [v, night, lean]); await settle(); await page.waitForTimeout(1500);
  const s = await page.evaluate(() => new Promise((ok) => { const r = window.L.r, i = r.info.render; requestAnimationFrame(() => requestAnimationFrame(() => ok({ draws: i.calls > 1e4 || i.drawCalls !== undefined ? i.drawCalls : i.calls, tris: i.triangles, err: window.L.err, near: window.L.city.stats().near }))); }));
  await page.screenshot({ path: `${out}/${kind}-${v}-${night ? 'night' : 'day'}-${lean ? 'new' : 'old'}.png` }); say(`view ${v} ${night ? 'night' : 'day'} ${lean ? 'new' : 'old'}`, JSON.stringify(s));
}
console.log('errors', errs.size); for (const [k, n] of [...errs].slice(0, 8)) console.log(' ', n, 'x', k); await b.close();
