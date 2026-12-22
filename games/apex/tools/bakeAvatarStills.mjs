// Bake the menu avatar stills into public/games/apex/avatar-stills/<id>-<lookhash>.webp, so a new player's menu shows its
// avatar at once instead of building it (~7 s of main-thread work). Run after an avatar's model, the default look, or the menu's
// framing/lighting (STILL_VERSION in src/menuAvatar.ts) changes; a stale file is never shown (its hash no longer matches).
//
//   node games/apex/tools/bakeAvatarStills.mjs [http://127.0.0.1:4335]
//
// Needs the Apex dev server running (launch config apex-steady-test, or apex's own) and installed Chrome (real GPU).
// Lossless WebP of the rendered PNG, pixel-identical (checked). The viewport stays wider than 900 px: narrower and taller reads as a phone in portrait, where the menu shows no avatar.
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../../public/games/apex/avatar-stills');
const ORIGIN = process.argv[2] || 'http://127.0.0.1:4335';

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--headless=new'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })).newPage();
page.on('console', (m) => { if (/\[bake\]|error/i.test(m.text())) console.log(m.text().slice(0, 200)); });
page.on('pageerror', (e) => console.log('page error:', e.message.slice(0, 200)));
console.log('baking from', ORIGIN);
await page.goto(`${ORIGIN}/avatar-stills.html?avatarStill=fresh`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__stillsDone === true, null, { timeout: 600000, polling: 500 });
const stills = await page.evaluate(() => window.__stills);
await browser.close();

fs.mkdirSync(OUT, { recursive: true });
for (const { id, name, dataUrl } of stills) {
  const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  const webp = await sharp(png).webp({ lossless: true, effort: 6, exact: true }).toBuffer();
  const [a, b] = await Promise.all([sharp(png).ensureAlpha().raw().toBuffer(), sharp(webp).ensureAlpha().raw().toBuffer()]);
  if (!a.equals(b)) {
    // only pixels that are fully transparent may differ (their hidden colour); anything visible must match exactly
    let visible = 0, hidden = 0;
    for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) { if (a[i + 3] === 0 && b[i + 3] === 0) hidden++; else visible++; }
    if (visible) throw new Error(`${id}: lossless WebP differs from the render in ${visible} visible pixels`);
    console.log(`  ${id}: ${hidden} fully transparent pixels differ only in hidden colour`);
  }
  for (const f of fs.readdirSync(OUT)) if (f.startsWith(`${id}-`) && f !== `${name}.webp`) fs.unlinkSync(path.join(OUT, f));   // the old look's picture
  fs.writeFileSync(path.join(OUT, `${name}.webp`), webp);
  const meta = await sharp(webp).metadata();
  console.log(`${name}.webp  ${meta.width}x${meta.height}  ${(webp.length / 1024).toFixed(0)} KB (png ${(png.length / 1024).toFixed(0)} KB)`);
}
console.log(`${stills.length} stills in ${OUT}`);
