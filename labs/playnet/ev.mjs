// Run JavaScript in the page browser.mjs keeps open.   node labs/playnet/ev.mjs '<js>' [shot.jpg] [port] [page#]
import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
let [js, shot, port = '9333', n = '0'] = process.argv.slice(2);
if (existsSync(js)) js = readFileSync(js, 'utf8');
const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); const p = b.contexts().flatMap(c => c.pages())[+n];
try { console.log(JSON.stringify(await p.evaluate(js), null, 0)); } catch (e) { console.log('ERR', String(e).slice(0, 500)); }
if (shot && shot !== '-') await p.screenshot({ path: shot, type: 'jpeg', quality: 70, timeout: 60000 });
process.exit(0);
