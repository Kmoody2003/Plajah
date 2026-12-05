// Read-only report: ppv_events docs that still carry a publicly readable streamUrl. Writes nothing and never
// prints a link. To move one: put { url, ownerId } in ppv_events/{id}/private/stream, then remove streamUrl.
//   node scripts/reportPpvStreamUrls.mjs
// Expired token: run `npx firebase-tools projects:list` once.
import fs from 'node:fs';
import os from 'node:os';

const PROJECT = 'gen-lang-client-0665118474';
const DATABASE = JSON.parse(fs.readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8')).firestoreDatabaseId;
const tok = JSON.parse(fs.readFileSync(os.homedir() + '/.config/configstore/firebase-tools.json', 'utf8')).tokens;
if (!tok?.access_token || tok.expires_at < Date.now() + 60000) { console.error('Token expired: run `npx firebase-tools projects:list` once, then retry.'); process.exit(2); }

const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${DATABASE}/documents/ppv_events`;
let total = 0, pageToken = '';
const exposed = [];
do {
  const r = await fetch(`${base}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`, { headers: { Authorization: 'Bearer ' + tok.access_token } });
  const j = await r.json();
  if (!r.ok) { console.error('read failed:', r.status, JSON.stringify(j).slice(0, 400)); process.exit(1); }
  for (const d of j.documents || []) {
    total++;
    const f = d.fields || {};
    if (!f.streamUrl?.stringValue) continue;
    exposed.push({ id: d.name.split('/').pop(), status: f.status?.stringValue, price: Number(f.price?.doubleValue ?? f.price?.integerValue ?? 0), tickets: f.purchasedBy?.arrayValue?.values?.length || 0 });
  }
  pageToken = j.nextPageToken || '';
} while (pageToken);

if (exposed.length) console.table(exposed);
console.log(`${DATABASE}: ${exposed.length} of ${total} ppv_events docs carry a public streamUrl`);
