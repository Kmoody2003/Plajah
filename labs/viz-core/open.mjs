// Shared: Chrome on the built-in (igpu) or strong (dgpu) GPU of this machine.
import { execSync } from 'node:child_process';
import { chromium } from 'playwright';
export async function open(gpu = 'igpu', size = '1000,640') {
  const luid = gpu === 'igpu' && (process.env.LUID || execSync('powershell -NoProfile -Command "Get-ChildItem HKLM:\\\\SOFTWARE\\\\Microsoft\\\\DirectX | % { $p = Get-ItemProperty $_.PSPath; if ($p.Description -match \'Intel|Radeon.*Graphics\') { $p.AdapterLuid } }"').toString().trim().split(/\s+/).map(v => `0,${v}`)[+(process.env.PICK ?? 1)]);
  return chromium.launch({ channel: 'chrome', headless: false, args: ['--use-angle=d3d11', gpu === 'dgpu' ? '--force_high_performance_gpu' : `--use-adapter-luid=${luid}`, `--window-size=${size}`, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion'] });
}
export async function page(b, path) {
  const p = await b.newPage({ viewport: null }); p.on('pageerror', e => console.log('ERR', e.message.slice(0, 300))); p.on('console', m => { if (/error|warn/.test(m.type()) && !/ReadPixels|favicon|404/.test(m.text())) console.log(m.text().slice(0, 300)); });
  await p.goto('http://127.0.0.1:3246/labs/viz-core/' + path, { waitUntil: 'commit' }); await p.waitForFunction(() => window.ready, null, { timeout: 80000 }); return p;
}
