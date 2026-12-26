// Era Clash 3D: what the fixed scenery is made of, for the Plajah world renderer (docs/PLAYKIT_LIVING_SURFACES.md, step 1).
// node scripts/eraclash3d/pjCensus.mjs [out.json]   against the :4352 server (launch.json "eraclash-3d-playkit"); ERA_URL overrides.
import { chromium } from 'playwright';
import fs from 'node:fs';
const base = new URL(process.env.ERA_URL ?? 'http://127.0.0.1:4352/');
base.search = '?opening=0&fps&fps60&hour=10&sky=clear&nosea&nofoewarm&quickwarm';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } }), t0 = Date.now();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!window.eraclash3d?.world && !!window.eraclash3d?.scene, null, { timeout: 240000, polling: 500 });
  console.log('world ready', Date.now() - t0, 'ms');
  const r = await page.evaluate(() => {
    const E = window.eraclash3d, rows = new Map(), lights = [];
    E.scene.updateMatrixWorld(true);
    E.scene.traverse((o) => { if (o.isLight) lights.push(`${o.type} ${o.name} i=${o.intensity?.toFixed?.(2)} vis=${o.visible}`); });
    const NODES = ['colorNode', 'normalNode', 'roughnessNode', 'metalnessNode', 'aoNode', 'emissiveNode', 'opacityNode', 'positionNode', 'outputNode', 'mrtNode', 'receivedShadowPositionNode'];
    E.world.group.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material)) return;
      const m = o.material, g = o.geometry, path = []; for (let p = o.parent; p && p !== E.world.group; p = p.parent) if (p.name) path.unshift(p.name);
      const kind = o.isInstancedMesh ? 'instanced' : o.isSkinnedMesh ? 'skinned' : 'mesh';
      const key = [path[0] ?? '-', m.type, m.name || '-', m.uuid.slice(0, 6), kind].join('|');
      const tris = (g.index?.count ?? g.attributes.position?.count ?? 0) / 3 * (o.isInstancedMesh ? o.count : 1);
      const x = rows.get(key) ?? { key, n: 0, tris: 0, cast: 0, hidden: 0, nodes: NODES.filter((k) => m[k]).join(','), maps: ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'bumpMap'].filter((k) => m[k]).join(','),
        flags: [m.transparent && 'transparent', m.alphaTest && 'alphaTest', m.vertexColors && 'vcol', m.side && `side${m.side}`, m.flatShading && 'flat', m.polygonOffset && 'offset', !m.depthWrite && 'nodepth', !m.colorWrite && 'nocolor'].filter(Boolean).join(','), attrs: Object.keys(g.attributes).join(',') };
      x.n++; x.tris += tris; x.cast += o.castShadow ? 1 : 0; x.hidden += o.visible ? 0 : 1; rows.set(key, x);
    });
    return { lights, rows: [...rows.values()].sort((a, b) => b.n - a.n), fogNode: !!E.scene.fogNode, env: E.scene.environment?.mapping, envRot: E.scene.environmentRotation.toArray(), bgRot: E.scene.backgroundRotation.toArray() };
  });
  fs.writeFileSync(process.argv[2] ?? 'pjCensus.json', JSON.stringify(r, null, 1));
  console.log(r.lights.join('\n'), '\nfogNode', r.fogNode, 'env', r.env, r.envRot);
  console.log('materials', r.rows.length, 'meshes', r.rows.reduce((s, x) => s + x.n, 0));
  for (const x of r.rows.slice(0, 70)) console.log(`${String(x.n).padStart(5)} ${String(Math.round(x.tris)).padStart(8)} cast${x.cast} hid${x.hidden} ${x.key} [${x.nodes}] {${x.maps}} <${x.flags}> (${x.attrs})`);
} finally { await browser.close(); }
