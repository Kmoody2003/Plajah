// Sends a job to the page scripts/apex-hold.mjs keeps open and waits for it.
// usage: node scripts/apex-view.mjs <jobDir> --out dir --shots shots.json [--only a,b] [--tod noon] [--settle 2.5]  |  --eval "js expression"
// shots.json: [[name, [x, up, z], [ax, up, az]]], heights over the ground at each point
import fs from 'node:fs';
const a = process.argv.slice(2), flag = (n, d) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; }, id = 'j' + Date.now(), only = flag('--only', '').split(',').filter(Boolean);
const J = {eval: flag('--eval', ''), tod: flag('--tod', 'noon'), settle: +flag('--settle', '2.5'), out: flag('--out', '.')};
if (!J.eval) { fs.mkdirSync(J.out, {recursive: true}); J.shots = JSON.parse(fs.readFileSync(flag('--shots'), 'utf8')).filter(([n]) => !only.length || only.includes(n)); }
fs.writeFileSync(`${a[0]}/${id}.tmp`, JSON.stringify(J)); fs.renameSync(`${a[0]}/${id}.tmp`, `${a[0]}/${id}.job.json`);
const done = `${a[0]}/${id}.done.json`, until = Date.now() + +flag('--wait', '100') * 1000;
while (!fs.existsSync(done)) { if (Date.now() > until) { console.log('no answer yet:', done); process.exit(2); } await new Promise((r) => setTimeout(r, 200)); }
console.log(fs.readFileSync(done, 'utf8')); fs.unlinkSync(done);
