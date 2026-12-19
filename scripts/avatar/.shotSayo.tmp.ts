/** Lady Sayo on the avatar rig: front / three-quarter / side / back in the Character Designer (headless). */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const PORT = 4401, out = process.argv[2] ?? 'D:/plajah-tmp/sayo-rig/shots', look = process.argv[3] ?? 'sayo';
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: 'avatar-lab.vite.config.mjs', logLevel: 'warn', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  page.on('pageerror', (e) => console.log(`[page error] ${String(e).slice(0, 400)}`));
  page.on('console', (m) => { if (m.type() === 'error' || /wardrobe|garment|obi|kosode/i.test(m.text())) console.log(`[page] ${m.text().slice(0, 300)}`); });
  await page.goto(`http://127.0.0.1:${PORT}/avatar-designer.html`);
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 180_000 });
  await page.waitForTimeout(1500);
  await page.click('[data-tab="looks"]').catch(() => {});
  await page.click(`[data-look="${look}"]`);
  await page.waitForTimeout(6000);
  await page.evaluate(() => { const d = (window as any).designer; d.setMotion?.('still'); d.setView('full', true); const P = d.poser; if (P) { P.idle = function () { this.begin(); this.relaxArms(1.13, 0.12); this.relaxHands(0.55); }; P.applyTransition = () => {}; P.blendUpperBody = () => {}; } });
  for (const [name, x, z] of [['front', 0, 4.4], ['q', 3.1, 3.1], ['side', 4.4, 0], ['back', 0, -4.4]] as const) {
    await page.evaluate(([x, z]) => { const d = (window as any).designer; d.controls.target.set(0, 0.88, 0); d.camera.position.set(x, 0.95, z); d.controls.update(); }, [x, z]);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${look}-${name}.png` });
  }
  // the game's GLB: the painted figure skinned again on the rig's skeleton (SAYO_PAINTED in, SAYO_GAME out)
  if (process.env.SAYO_PAINTED && process.env.SAYO_GAME) {
    const fs = await import('node:fs');
    await page.route('**/__sayo_painted.glb', (r) => r.fulfill({ body: fs.readFileSync(process.env.SAYO_PAINTED!), contentType: 'model/gltf-binary' }));
    const b64: string = await page.evaluate(async (H: number) => { (globalThis as any).SAYO_HEAD = H; const m = await import('/scripts/avatar/.sayoExport.tmp.ts'); return m.rebuildSkinned((window as any).designer.scene, '/__sayo_painted.glb'); }, Number(process.env.SAYO_HEAD ?? 1));
    fs.writeFileSync(process.env.SAYO_GAME, Buffer.from(b64, 'base64'));
    console.log('game glb', process.env.SAYO_GAME, (b64.length * 0.75 / 1e6).toFixed(1), 'MB');
  }
  // the scorer's GLB: as she stands (the sheet's A-pose), baked
  if (process.env.SAYO_BONES) console.log('bones', await page.evaluate(() => { const P = (window as any).designer.poser; return [...P.bones.keys()].filter((k: string) => /Hand|Index|Thumb/.test(k)).join(' '); }));
  if (process.env.SAYO_GLB) {
        const b64: string = await page.evaluate(async (HEAD: number[]) => { (globalThis as any).SAYO_HEAD = HEAD[0]; (globalThis as any).SAYO_NECK = HEAD[1]; const m = await import('/scripts/avatar/.sayoExport.tmp.ts'); return m.exportAvatar((window as any).designer.scene); }, [Number(process.env.SAYO_HEAD ?? 1), Number(process.env.SAYO_NECK ?? 0)]);
    (await import('node:fs')).writeFileSync(process.env.SAYO_GLB, Buffer.from(b64, 'base64'));
    console.log('glb', process.env.SAYO_GLB, (b64.length * 0.75 / 1e6).toFixed(1), 'MB');
  }
} finally { await browser.close(); await server.close(); }
