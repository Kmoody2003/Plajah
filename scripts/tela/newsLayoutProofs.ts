// newsLayoutProofs — render every page of the four news-outlet layouts to PNG for review and the council's vision critique.
//
//   node node_modules/tsx/dist/cli.mjs scripts/tela/newsLayoutProofs.ts                 → .tela-proofs/news/<id>/NN-<page-type>.png
//   node node_modules/tsx/dist/cli.mjs scripts/tela/newsLayoutProofs.ts news-feature    → one layout
//   … --scale=2                                                                          → retina proofs (default 1)
//
// Pattern: scripts/showcase/exportPages.ts — one Chrome (system Chrome via puppeteer; CHROME_PATH overrides), the same SVG
// serializer the gallery uses, Google Fonts loaded per page (needs network).
import { mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { TELA_PUBLICATION_TEMPLATES, instantiatePublicationPage } from '../../services/telaPublicationTemplates';
import { objectsToSvg } from '../../services/tela/telaSvg';
import { FONTS, fontKeysInStacks } from '../../services/tela/telaFonts';

export const NEWS_LAYOUT_IDS = ['news-tech-daily', 'news-broadsheet', 'news-feature', 'news-buyers-guide'];
const args = process.argv.slice(2);
const only = args.filter(a => !a.startsWith('--'));
const SCALE = Number((args.find(a => a.startsWith('--scale=')) || '--scale=1').slice(8));
const OUT = path.resolve('.tela-proofs/news');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

function pageHtml(objects: Parameters<typeof objectsToSvg>[0], w: number, h: number): string {
  const links = fontKeysInStacks(objects.map(o => o.fontFamily)).map(k => (FONTS as Record<string, { google?: string }>)[k]?.google).filter(Boolean);
  const css = links.length ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${links.map(s => `family=${s}`).join('&')}&display=swap">` : '';
  return `<!doctype html><meta charset="utf-8">${css}<style>html,body{margin:0;background:#fff}svg{display:block}</style>${objectsToSvg(objects, w, h)}`;
}
const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function main() {
  const puppeteer = (await import('puppeteer')).default;
  if (!existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME} (set CHROME_PATH)`);
  const browser = await puppeteer.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    for (const id of NEWS_LAYOUT_IDS) {
      if (only.length && !only.includes(id)) continue;
      const t = TELA_PUBLICATION_TEMPLATES.find(x => x.id === id);
      if (!t) throw new Error(`template ${id} is not registered`);
      const dir = path.join(OUT, id); mkdirSync(dir, { recursive: true });
      for (let i = 0; i < t.pages.length; i++) {
        const objects = instantiatePublicationPage(t, t.pages[i], i);
        await page.setViewport({ width: t.width, height: t.height, deviceScaleFactor: SCALE });
        await page.setContent(pageHtml(objects, t.width, t.height), { waitUntil: 'load', timeout: 90_000 });
        await page.evaluate(() => (document as Document & { fonts: { ready: Promise<unknown> } }).fonts.ready);
        await new Promise(r => setTimeout(r, 300));
        const file = path.join(dir, `${String(i + 1).padStart(2, '0')}-${slugOf(t.pages[i])}.png`);
        const el = await page.$('svg');
        await el!.screenshot({ type: 'png', path: file as `${string}.png` });
        console.log(`  ${id} ${i + 1}/${t.pages.length} ${t.pages[i]} · ${objects.length} objects → ${path.relative(process.cwd(), file)}`);
      }
    }
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exit(1); });
