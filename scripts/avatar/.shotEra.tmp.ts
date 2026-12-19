/** DEVELOPMENT: an Era Clash character on the avatar rig (its catalog look + the Forge kit from rig.json) in the
 *  Character Designer, headless: four views, the scorer's baked GLB (ERA_GLB) and the game's skinned GLB (ERA_PAINTED → ERA_GAME).
 *  ERA_RIG=scripts/eraclash3d/characters/<id>-flow/rig.json npx tsx scripts/avatar/.shotEra.tmp.ts <shots dir> */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import fs from 'node:fs';
const rig = JSON.parse(fs.readFileSync(process.env.ERA_RIG!, 'utf8')) as { look: string; kit?: string[]; fit?: Record<string, number>; colors?: Record<string, string>; arms?: [number, number]; kitArms?: [number, number]; head?: number; neck?: number; exclude?: string; sculpt?: Record<string, number>; body?: Record<string, number> };
const PORT = Number(process.env.ERA_PORT ?? 4402), out = process.argv[2] ?? 'D:/plajah-tmp/ec-cast/shots';
fs.mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: 'avatar-lab.vite.config.mjs', logLevel: 'warn', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  page.on('pageerror', (e) => console.log(`[page error] ${String(e).slice(0, 400)}`));
  page.on('console', (m) => { if (m.type() === 'error' || /eraKit|wardrobe/i.test(m.text())) console.log(`[page] ${m.text().slice(0, 400)}`); });
  await page.goto(`http://127.0.0.1:${PORT}/avatar-designer.html?plajahStudio=1`);   // the Era Clash cast is Plajah studio IP (ipAccessPolicy.ts)
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 180_000 });
  await page.waitForTimeout(1500);
  await page.click('[data-tab="looks"]').catch(() => {});
  await page.click(`[data-look="${rig.look}"]`);
  await page.waitForTimeout(6000);
  const [drop, elbow] = rig.arms ?? [1.13, 0.12];
  await page.evaluate(([drop, elbow]) => { const d = (window as any).designer; d.setMotion?.('still'); d.setView('full', true); const P = d.poser; if (P) { P.idle = function () { this.begin(); this.relaxArms(drop, elbow); this.relaxHands(0.55); }; P.applyTransition = () => {}; P.blendUpperBody = () => {}; } }, [drop, elbow]);
  await page.waitForTimeout(1200);
  if (rig.kit?.length) {
    const msg = await page.evaluate(async (r: any) => {
      const d = (window as any).designer, P = d.poser;
      // fitted with the arms out (the trunk's sections must not run into them), then worn in the sheet's pose
      const fitArms = r.kitArms ?? [0.62, 0.05];
      const idle = P?.idle;
      if (P) { P.begin(); P.relaxArms(fitArms[0], fitArms[1]); P.relaxHands(0.55); }
      d.scene.updateMatrixWorld(true);
      const m = await import('/scripts/avatar/.eraKit.tmp.ts');
      const msg = await m.attachKit(d.scene, { pieces: r.kit, fit: r.fit, colors: r.colors, exclude: r.exclude ? new RegExp(r.exclude) : undefined });
      idle?.call(P); d.scene.updateMatrixWorld(true);
      return msg;
    }, rig as any);
    console.log(msg);
  }
  if ((rig as any).props?.length) {
    console.log(await page.evaluate(async (props: any) => { const d = (window as any).designer; d.scene.updateMatrixWorld(true); const m = await import('/scripts/avatar/.eraKit.tmp.ts'); return m.attachProps(d.scene, props); }, (rig as any).props));
  }
  for (const [name, x, z] of [['front', 0, 4.4], ['q', 3.1, 3.1], ['side', 4.4, 0], ['back', 0, -4.4]] as const) {
    await page.evaluate(([x, z]) => { const d = (window as any).designer; d.controls.target.set(0, 0.92, 0); d.camera.position.set(x, 0.98, z); d.controls.update(); }, [x, z]);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${rig.look}-${name}.png` });
  }
  if (process.env.ERA_MORPHS) {
    // what the live dressed figure carries: per mesh, its blend shapes (face ARKit, anatomical, soft/muscle) and userData keys
    console.log(await page.evaluate(() => { const out: string[] = []; (window as any).designer.scene.traverse((o: any) => { const d = o.morphTargetDictionary; if (o.isMesh && d && Object.keys(d).length) out.push(`${o.name}[${o.geometry.attributes.position.count}v] ${Object.keys(d).length}: ${Object.keys(d).filter((k) => !/^(body|sculpt)_/.test(k)).join(',')}`); }); return out.join('\n'); }));
  }
  if (process.env.ERA_PAINTED && process.env.ERA_GAME) {
    await page.route('**/__era_painted.glb', (r) => r.fulfill({ body: fs.readFileSync(process.env.ERA_PAINTED!), contentType: 'model/gltf-binary' }));
    const b64: string = await page.evaluate(async (H: number) => { (globalThis as any).SAYO_HEAD = H; const m = await import('/scripts/avatar/.sayoExport.tmp.ts'); const b = await m.rebuildSkinned((window as any).designer.scene, '/__era_painted.glb');
      // the live rig's face, soft-tissue, muscle and wind shapes carried over (ERA_FLAT=1 skips: the old flat game GLB)
      if ((globalThis as any).ERA_FLAT) return b;
      const r = await import('/scripts/avatar/.eraGame.tmp.ts'); const out = await r.withRigFeatures((window as any).designer.scene, b, H); console.log('[eraKit] ' + out.log); return out.b64; }, rig.head ?? 1);
    fs.writeFileSync(process.env.ERA_GAME, Buffer.from(b64, 'base64'));
    console.log('game glb', process.env.ERA_GAME, (b64.length * 0.75 / 1e6).toFixed(1), 'MB');
  }
  if (process.env.ERA_GLB) {
    const b64: string = await page.evaluate(async (HEAD: number[]) => { (globalThis as any).SAYO_HEAD = HEAD[0]; (globalThis as any).SAYO_NECK = HEAD[1]; const m = await import('/scripts/avatar/.sayoExport.tmp.ts'); return m.exportAvatar((window as any).designer.scene); }, [rig.head ?? 1, rig.neck ?? 0]);
    fs.writeFileSync(process.env.ERA_GLB, Buffer.from(b64, 'base64'));
    console.log('glb', process.env.ERA_GLB, (b64.length * 0.75 / 1e6).toFixed(1), 'MB');
  }
  // ERA_ARMS_SWEEP="0.9,1.15,1.4": the same dressed figure re-posed at each arm drop, one scorer GLB each (<glb>-a<v>.glb);
  // the kit and props ride their bones, so one fit serves every pose
  if (process.env.ERA_GLB && process.env.ERA_ARMS_SWEEP) {
    for (const v of process.env.ERA_ARMS_SWEEP.split(',').map(Number)) {
      await page.evaluate(([drop, elbow]) => { const P = (window as any).designer.poser; if (P) { P.idle = function () { this.begin(); this.relaxArms(drop, elbow); this.relaxHands(0.55); }; P.idle(); } }, [v, elbow]);
      await page.waitForTimeout(1500);
      const b64: string = await page.evaluate(async (HEAD: number[]) => { (globalThis as any).SAYO_HEAD = HEAD[0]; (globalThis as any).SAYO_NECK = HEAD[1]; const m = await import('/scripts/avatar/.sayoExport.tmp.ts'); return m.exportAvatar((window as any).designer.scene); }, [rig.head ?? 1, rig.neck ?? 0]);
      const f = process.env.ERA_GLB.replace(/\.glb$/, `-a${v}.glb`);
      fs.writeFileSync(f, Buffer.from(b64, 'base64'));
      console.log('sweep glb', f);
    }
  }
} finally { await browser.close(); await server.close(); }
