// games/apex/tools/perf/texPack.mjs
//
// The on-card picture packer (playkit/render/gpuTexCompress.ts) on its own: packs real pictures, says how close each comes to its original and how
// long it takes. Exit 1 if the shader does not build or a picture that should pack well does not.
//   node games/apex/tools/perf/texPack.mjs [--url=http://127.0.0.1:4333] [--save=<dir>: original | packed side by side, 2x crop]
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { build } from 'esbuild'; import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), url = flags.url ?? 'http://127.0.0.1:4333';
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-texpack'], { stdio: 'ignore' });
const T = '/games/apex/', V4 = T + 'ironport/textures-v4/shared/tex-shared-', FILES = [[T + 'tex/wall/brick_brown_a.webp', 1], [T + 'tex/wall/brick_n.webp', 0], [V4 + '18-timber-siding_base.jpg', 1], [V4 + '18-timber-siding_nrm.jpg', 0], [V4 + '18-timber-siding_orm.jpg', 0], [V4 + '04-limestone_hgt.jpg', 0],
  [T + 'tex/web/ground_asphalt_dry_2048.webp', 1], [T + 'tex/web/ground_asphalt_dry_normal_2048.webp', 0], [T + 'tex/street/walk_a.webp', 1], [T + 'tex/web/ground_gravel_rally_2048.webp', 1], ['/games/ravencrest/assets/trees/oak_color.png', 1]];
const js = (await build({ stdin: { contents: "export * from './playkit/render/gpuTexCompress.ts'", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'TC', logLevel: 'error' })).outputFiles[0].text;
lock('acquire'); let b; let bad = 0;
try {
  b = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  const page = await b.newPage(); page.on('console', (m) => { if (m.type() !== 'log') console.log('  ' + m.text().slice(0, 600)); });
  await page.route('**/tex-pack-bench', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body>' })); await page.goto(url + '/tex-pack-bench'); page.setDefaultTimeout(60000); await page.addScriptTag({ content: js });
  const rows = await page.evaluate(async ({ FILES, save }) => {
    const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }), d = await ad.requestDevice({ requiredFeatures: ['texture-compression-bc'] }), out = [{ name: ad.info.description || ad.info.vendor }];
    d.addEventListener('uncapturederror', (e) => out.push({ error: e.error.message.slice(0, 900) }));
    const p = TC.texturePacker(d);
    for (const [f, srgb] of FILES) {
      const r = await fetch(f); if (!r.ok || !/image/.test(r.headers.get('content-type'))) { out.push({ name: f, error: 'no picture ' + r.status }); continue; }
      const img = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), format = srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', size = [img.width, img.height];
      const src = d.createTexture({ size, format, usage: 0x17 }), dst = d.createTexture({ size, format: TC.PACKS_TO[format], usage: 0x7 }); d.queue.copyExternalImageToTexture({ source: img }, { texture: src }, size);
      await d.queue.onSubmittedWorkDone(); const t = performance.now(); p.pack(src, dst); await d.queue.onSubmittedWorkDone(); const ms = performance.now() - t, row = { name: f.split('/').pop(), size: size.join('x'), db: +(await p.psnr(src, dst)).toFixed(1), ms: +ms.toFixed(1) };
      if (save) {                                                          // centre crop, original beside packed
        const n = 256, cv = document.createElement('canvas'); cv.width = n * 2; cv.height = n; const g = cv.getContext('2d');
        const m = d.createShaderModule({ code: `@group(0) @binding(0) var t: texture_2d<f32>; @vertex fn v(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0); }
          @fragment fn f(@builtin(position) q: vec4f) -> @location(0) vec4f { return textureLoad(t, vec2u(q.xy) + textureDimensions(t) / 2u - 128u, 0); }` });
        const pipe = d.createRenderPipeline({ layout: 'auto', vertex: { module: m }, fragment: { module: m, targets: [{ format }] } });
        for (const [i, tex] of [src, dst].entries()) { const rt = d.createTexture({ size: [n, n], format, usage: 0x11 }), rb = d.createBuffer({ size: n * n * 4, usage: 9 }), e = d.createCommandEncoder(), q = e.beginRenderPass({ colorAttachments: [{ view: rt.createView(), loadOp: 'clear', storeOp: 'store' }] });
          q.setPipeline(pipe); q.setBindGroup(0, d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: tex.createView() }] })); q.draw(3); q.end(); e.copyTextureToBuffer({ texture: rt }, { buffer: rb, bytesPerRow: n * 4 }, [n, n]); d.queue.submit([e.finish()]); await rb.mapAsync(1);
          g.putImageData(new ImageData(new Uint8ClampedArray(rb.getMappedRange().slice(0)), n, n), i * n, 0); }
        row.png = cv.toDataURL('image/png').split(',')[1];
      }
      out.push(row); src.destroy(); dst.destroy();
    }
    await d.queue.onSubmittedWorkDone(); return out;
  }, { FILES, save: !!flags.save });
  for (const r of rows) { if (r.png) { fs.mkdirSync(flags.save, { recursive: true }); fs.writeFileSync(path.join(flags.save, r.name.replace(/\.\w+$/, '') + '.png'), Buffer.from(r.png, 'base64')); } delete r.png; console.log(JSON.stringify(r)); if (r.error || r.db < 30) bad = 1; }
} finally { await b?.close().catch(() => {}); lock('release'); }
process.exit(bad);
