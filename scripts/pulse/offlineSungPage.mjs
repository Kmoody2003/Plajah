// In-process studio bounce for machines without a running Pulse lab.
export async function offlineSungPage(page) {
  const { build } = await import('vite');
  const { resolve, sep } = await import('node:path');
  const { existsSync } = await import('node:fs');
  const [{output}] = await build({
    configFile: false, logLevel: 'error',
    build: { target: 'esnext', write: false, minify: false, lib: {
      entry: { arrange: 'services/singer/vesperSession.ts', render: 'services/pulse/phraseRenderer.ts' },
      formats: ['es'], fileName: (_, name) => name + '.js',
    } },
  });
  // Vite library builds inline the WASM. A cache-busting query corrupts a data URL.
  await page.addInitScript(() => {
    window.Worker = undefined;
    const fetchAsset = window.fetch;
    window.fetch = (s, o) => fetchAsset(typeof s === 'string' && s.startsWith('data:') ? s.split('?')[0] : s, o);
  });
  await page.route('**/*', route => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
    if (path === 'services/pulse/index.ts') return route.fulfill({ contentType: 'text/html', body: '<html></html>' });
    const item = output.find(x => x.fileName === path);
    if (item) return route.fulfill({contentType: 'text/javascript', body: item.code});
    const f = resolve('public',path);
    if (f.startsWith(resolve('public') + sep) && existsSync(f)) return route.fulfill({path:f});
    return route.fulfill({status:404, body:''});
  });
  page.on('console', m => { if (['warning','error'].includes(m.type())) console.warn(m.text().slice(0,180)); });
}
