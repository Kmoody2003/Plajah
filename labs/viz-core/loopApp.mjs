// Beat loops in the real Pixels studio, with a song playing: node labs/viz-core/loopApp.mjs song.wav out.png
import { open, page } from './open.mjs';
const [song, out] = process.argv.slice(2), b = await open('dgpu', '1500,950'), p = await page(b, 'pixels.html');
await p.waitForTimeout(2500);
for (const i of await p.$$('input[type=file]')) {
  const a = (await i.getAttribute('accept')) || '';
  if (/audio/.test(a)) { await i.setInputFiles(song); console.log('loaded into', a); break; }
}
await p.waitForTimeout(2500);
await p.locator('button[title="The clip launcher, for playing live."]').click();
await p.waitForTimeout(1500);
const playing = () => p.evaluate(() => [...document.querySelectorAll('audio')].some(a => !a.paused));
if (!(await playing())) await p.locator('button:has(svg.lucide-play)').last().click().catch(() => {});
await p.waitForTimeout(4000);
const look = () => p.evaluate(() => ({
  hiddenCanvases: [...document.querySelectorAll('div[aria-hidden]')].map(d => d.querySelectorAll('canvas').length).join(','),
  tempo: [...document.querySelectorAll('button')].find(x => /^TAP/.test(x.innerText))?.innerText,
}));
console.log('live', JSON.stringify(await look()), 'playing', await playing());
const loops = p.locator('button', { hasText: '↻' }), n = await loops.count();
for (let i = 0; i < n; i++) await loops.nth(i).click();
await p.waitForTimeout(9000);
console.log('looped', JSON.stringify(await look()));
await p.screenshot({ path: out });
await b.close();
