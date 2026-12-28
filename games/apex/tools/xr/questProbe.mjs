// Read-only CDP telemetry probe for Meta Quest Browser forwarded on 127.0.0.1:9229.
// Usage: node games/apex/tools/xr/questProbe.mjs [--port=9229]
import http from 'node:http';

const portArg = process.argv.find((a) => a.startsWith('--port='));
const PORT = portArg ? Number(portArg.split('=')[1]) : 9229;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(err);
          }
        });
      })
      .on('error', reject);
  });
}

async function main() {
  const pages = await getJson(`http://127.0.0.1:${PORT}/json`);
  const target =
    pages.find((p) => p.type === 'page' && p.url?.includes('4350')) ||
    pages.find((p) => p.type === 'page' && p.url?.includes('4332'));
  if (!target) {
    console.error('No Quest Browser Apex page (4332 or 4350) found. Open tabs:', pages.map((p) => p.url));
    process.exit(1);
  }

  const expr = `(() => {
    const mem = performance.memory || {};
    const heapMB = {
      used: Math.round((mem.usedJSHeapSize || 0) / 1048576),
      total: Math.round((mem.totalJSHeapSize || 0) / 1048576),
      limit: Math.round((mem.jsHeapSizeLimit || 0) / 1048576),
    };
    const navPads = Array.from(navigator.getGamepads ? navigator.getGamepads() : [])
      .filter(Boolean)
      .map((g) => ({
        id: g.id,
        connected: g.connected,
        mapping: g.mapping,
        axes: Array.from(g.axes).map((v) => Number(v.toFixed(3))),
        pressedBtns: g.buttons.map((b, i) => (b.pressed || b.value > 0.05 ? [i, Number(b.value.toFixed(2))] : null)).filter(Boolean),
      }));
    const rx = window.__apexRegionXr;
    if (rx) {
      const bar = document.querySelector('[data-plajah-xr-launcher="true"]');
      const bootEl = document.getElementById('boot');
      const menuEl = document.getElementById('menu');
      const hudEl = document.getElementById('hud');
      return {
        kind: 'real-apex-region',
        ready: true,
        url: location.href,
        title: document.title,
        heapMB,
        navPads,
        bootVisible: bootEl ? getComputedStyle(bootEl).display : null,
        menuVisible: menuEl ? getComputedStyle(menuEl).display : null,
        hudVisible: hudEl ? getComputedStyle(hudEl).display : null,
        bootStage: document.getElementById('bootStage')?.textContent ?? null,
        bootPct: document.getElementById('bootPct')?.textContent ?? null,
        launcherVisible: Boolean(bar && getComputedStyle(bar).display !== 'none'),
        launcherButtons: bar ? Array.from(bar.querySelectorAll('button')).map((b) => b.textContent) : [],
        presenting: rx.presenting,
        mode: rx.mode,
        depthStrength: rx.depthStrength,
        fps: rx.fps,
        frameMs: rx.frameMs,
        draws: rx.draws,
        tris: rx.tris,
        virtualPad: rx.virtualPad,
        rawSources: typeof rx.getRawSources === 'function' ? rx.getRawSources() : null,
        telemetry: rx.telemetry,
        hardware: {
          chipClass: rx.hardware.chipClass,
          label: rx.hardware.label,
          isQualcommXr: rx.hardware.isQualcommXr,
          isTbdr: rx.hardware.isTbdr,
          gpuRaw: rx.hardware.gpuRaw,
        },
        errors: rx.errors,
      };
    }
    const x = window.__plajahXr;
    if (!x) {
      return {
        ready: false,
        title: document.title,
        url: location.href,
        heapMB,
        navPads,
        bootStage: document.getElementById('bootStage')?.textContent ?? null,
        bootPct: document.getElementById('bootPct')?.textContent ?? null,
        errEl: document.getElementById('xr-error')?.textContent ?? document.getElementById('msg')?.textContent ?? null,
      };
    }
    return {
      kind: 'standalone-vr',
      ready: true,
      url: location.href,
      heapMB,
      navPads,
      state: x.getState(),
      inputDebug: typeof x.getInputDebug === 'function' ? x.getInputDebug() : null,
      support: x.support,
      hardware: {
        chipClass: x.hardwareProfile.chipClass,
        label: x.hardwareProfile.label,
        isQualcommXr: x.hardwareProfile.isQualcommXr,
        isTbdr: x.hardwareProfile.isTbdr,
        isStandaloneHeadset: x.hardwareProfile.isStandaloneHeadset,
        gpuRaw: x.hardwareProfile.gpuRaw,
        preferredTextureFormat: x.hardwareProfile.tbdr.preferredTextureFormat,
        msaaSamples: x.hardwareProfile.tbdr.msaaSamples,
        maxDrawCalls: x.hardwareProfile.budget.maxDrawCalls,
      },
      metrics: x.getMetrics(),
      tuner: x.getTunerState(),
      errors: x.getErrors(),
    };
  })()`;

  await new Promise((resolve, reject) => {
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('CDP evaluate timed out'));
    }, 8000);
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression: expr, returnByValue: true },
        }),
      );
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id === 1) {
        clearTimeout(timer);
        console.log(JSON.stringify(msg.result?.result?.value ?? msg, null, 2));
        ws.close();
        resolve();
      }
    };
    ws.onerror = (err) => {
      clearTimeout(timer);
      reject(err);
    };
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
