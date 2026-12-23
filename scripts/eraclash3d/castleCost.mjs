// What the castle costs the GPU, part by part, on the bench page (fixed 1600×900, 4 samples, one shadow map).
// node scripts/eraclash3d/castleCost.mjs   (about half a minute)
import { chromium } from 'playwright';
import { browserTurn } from './browserTurn.mjs';
await browserTurn();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(`${process.env.ERA_URL ?? 'http://127.0.0.1:4340'}/arch-lab.html?eye=-24,10,82&look=0,18,0&fov=50`, { timeout: 60000 });
  await page.waitForFunction(() => window.lab?.frames > 5, null, { timeout: 60000 });
  const out = await page.evaluate(async () => {
    const { R, scene, cam, castle, THREE } = window, ks = [castle.keep, castle.bailey], ms = []; R.setAnimationLoop(null);
    ks.forEach((k) => k.traverse((m) => m.isMesh && ms.push(m)));
    const plain = new THREE.MeshStandardNodeMaterial({ color: 0x888888 }), mat = new Map(ms.map((m) => [m, m.material])), cast = new Map(ms.map((m) => [m, m.castShadow])), reliefs = ks.map((k) => k.getObjectByName('relief'));
    const S = { all: () => {}, 'no relief': () => reliefs.forEach((r) => { r.visible = false; }), 'no shadow': () => ms.forEach((m) => { m.castShadow = false; }), 'all flat': () => ms.forEach((m) => { m.material = plain; }), hidden: () => ks.forEach((k) => { k.visible = false; }) };
    for (const s of ['stone', 'quoin', 'plaster', 'board', 'timber', 'tile', 'ridge']) S[`flat ${s}`] = () => ms.forEach((m) => { if (m.name.endsWith(s)) m.material = plain; });
    const reset = () => { ks.forEach((k) => { k.visible = true; }); reliefs.forEach((r) => { r.visible = true; }); ms.forEach((m) => { m.material = mat.get(m); m.castShadow = cast.get(m); }); };
    const q = R.backend.device.queue, res = {};
    for (let r = 0; r < 3; r++) for (const [n, f] of Object.entries(S)) { reset(); f(); R.render(scene, cam); R.render(scene, cam); await q.onSubmittedWorkDone(); const t = performance.now(); for (let i = 0; i < 12; i++) R.render(scene, cam); await q.onSubmittedWorkDone(); (res[n] ??= []).push(+((performance.now() - t) / 12).toFixed(2)); }
    return Object.fromEntries(Object.entries(res).map(([k, v]) => [k, v.sort((a, b) => a - b)[1]]));
  });
  console.log(JSON.stringify(out));
} finally { await browser.close(); }
