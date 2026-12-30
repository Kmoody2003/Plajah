// Things people take away with them: a contributor's own credit record, and a whole project. Both open without Plajah.
// The project follows RO-Crate 1.1, the packaging research archives such as Zenodo and Dataverse understand.
import { strToU8, zipSync } from 'fflate';
import type { PublicProof } from '../ledger/publicProof';
import { fromPieces } from './osf';
import { DONE, PARTS, didText, type CreditRecord } from './credit';
import { LINKS, LOGS, ROLES, type Batch, type ProjectView, type SourceView } from './project';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const day = (t: number) => new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
/** A cell a spreadsheet will show as text, never run as a formula. */
const cell = (v: unknown) => { const s = String(v ?? ''), safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export const csv = (rows: unknown[][]) => rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
export const fileName = (s: string) => s.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'project';

/** The checker inside the page. Plain code on purpose, so anyone can read it. It repeats the maths and asks no server. */
export const CHECKER = `
const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const bytes = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16));
const sha = async b => hex(await crypto.subtle.digest('SHA-256', typeof b === 'string' ? enc.encode(b) : b));
const flat = v => Array.isArray(v) ? '[' + v.map(x => flat(x === undefined ? null : x)).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.entries(v).filter(e => e[1] !== undefined).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map(e => JSON.stringify(e[0]) + ':' + flat(e[1])).join(',') + '}' : JSON.stringify(v === undefined ? null : v);
const without = (o, k) => Object.fromEntries(Object.entries(o).filter(e => e[0] !== k));
const pair = async (l, r) => sha(Uint8Array.from([1, ...bytes(l), ...bytes(r)]));
async function proofOk(p) {
  let h = await sha(Uint8Array.from([0, ...bytes(p.hash)]));
  for (const s of p.path) h = s.side === 'L' ? await pair(s.hash, h) : await pair(h, s.hash);
  return h === p.epoch.root && JSON.parse(p.epoch.file).root === h && await sha(p.epoch.file) === p.epoch.digest;
}
async function workOk(w) {
  if (!w.entry) return await sha(flat(without(w.content, 'hash'))) === w.hash;
  return w.entry.hash === w.hash && await sha(flat(without(w.entry, 'hash'))) === w.hash && await sha(flat(w.content)) === w.entry.digest;
}
async function chainOk(list) {
  let prev = '';
  for (let i = 0; i < list.length; i++) { const e = list[i]; if (e.seq !== i || e.prev !== prev || await sha(flat(without(e, 'hash'))) !== e.hash) return false; prev = e.hash; }
  return true;
}`;
const page = (title: string, body: string, data: unknown, run: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:16px/1.55 system-ui,sans-serif;max-width:860px;margin:0 auto;padding:32px 20px 80px}h1{font-size:28px;line-height:1.2;margin:0 0 6px}h2{font-size:20px;margin:36px 0 10px}table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;padding:10px 12px 10px 0;border-bottom:1px solid #8884}pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0 0;font-size:13px;opacity:.85}.dim{opacity:.75}#say{font-weight:700;margin:18px 0}.ok{color:#127a3a}.no{color:#c0261c}@media(prefers-color-scheme:dark){.ok{color:#5fd68a}.no{color:#ff8a80}}@media(max-width:600px){td,th{display:block;border:0;padding:4px 0}tr{display:block;border-bottom:1px solid #8884;padding:10px 0}thead{display:none}}</style>
<h1>${esc(title)}</h1>${body}
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script>${CHECKER}
const D = JSON.parse(document.getElementById('data').textContent), say = document.getElementById('say'), tell = (id, ok, text) => { const el = document.getElementById(id); if (el) { el.textContent = text; el.className = ok ? 'ok' : 'no'; } };
(async () => { try { ${run} } catch (e) { say.textContent = 'This browser could not run the check. Try opening the page in Chrome, Edge or Firefox.'; } })();</script></html>`;
const howTo = `<h2>Checking it without Plajah</h2><p>This page repeats the maths on your own device each time it opens. It asks no server.</p><p>To check the date against Bitcoin, take a file from the <b>proofs</b> folder and its matching <b>.ots</b> file to opentimestamps.org, or use any OpenTimestamps program.</p><p class="dim">This shows who recorded what, when, and that it has not changed since. It does not decide who owns the work. Contracts and the law do that.</p>`;

export type EpochFiles = (n: number) => Promise<{ file: Uint8Array; ots: Uint8Array } | null>;
async function proofFiles(proofs: Array<PublicProof | null | undefined>, get: EpochFiles) {
  const out: Record<string, Uint8Array> = {}; for (const n of new Set(proofs.flatMap(p => (p?.epoch ? [p.epoch.n] : [])))) { const f = await get(n).catch(() => null); if (f) { out[`proofs/plajah-proof-${n}.json`] = f.file; out[`proofs/plajah-proof-${n}.json.ots`] = f.ots; } } return out;
}
const words = (kind: string) => { const w = DONE[kind]?.[0] ?? kind.toLowerCase().replaceAll('_', ' '); return w[0].toUpperCase() + w.slice(1); };

export function creditPage(r: CreditRecord): string {
  const rows = r.work.map((w, i) => `<tr><td>${esc(day(w.at))}</td><td><b>${esc(words(w.kind))}</b><details><summary>Show it</summary><pre>${esc(JSON.stringify(w.content, null, 1))}</pre></details></td><td id="w${i}">Checking…</td></tr>`).join('');
  return page(`What ${r.person.name} did`, `<p>${esc(r.project.title)}</p><p class="dim">Person ${esc(r.person.who)}.${r.person.orcid ? ` ORCID <a href="https://orcid.org/${esc(r.person.orcid)}">${esc(r.person.orcid)}</a>.` : ''}${r.person.campuses?.length ? ` ${r.person.campuses.map(c => esc(c.name)).join(', ')}.` : ''} Project ${esc(r.project.id)}. Copy made ${esc(day(r.at))}.</p><p>${r.times.map(t => `${esc(ROLES[t.role])}, ${esc(day(t.from))} to ${t.to ? esc(day(t.to)) : 'now'}`).join('<br>')}</p><p id="say">Checking…</p>
${r.claims.length ? `<h2>Their part</h2><table>${r.claims.map(c => `<tr><td><b>${esc(PARTS[c.part][0])}</b></td><td>${esc(c.note)}${c.says.map(s => `<br><span class="dim">${esc(s.name)} ${s.agree ? 'agrees' : `disagrees: ${esc(s.why)}`} (${esc(day(s.at))})</span>`).join('')}</td></tr>`).join('')}</table>` : ''}
<h2>Their work</h2><table><thead><tr><th>When</th><th>What</th><th>Check</th></tr></thead>${rows}</table>${howTo}`, r,
  `let bad = 0, dated = 0; for (let i = 0; i < D.work.length; i++) { const w = D.work[i], ok = await workOk(w), p = w.proof, d = p && p.epoch && p.path ? await proofOk(p) : null; if (!ok || d === false) bad++; if (d && p.state === 'CONFIRMED') dated++; tell('w' + i, ok && d !== false, !ok || d === false ? 'Changed since it was sealed' : d && p.state === 'CONFIRMED' ? 'Unchanged. In Bitcoin block ' + p.epoch.block.height : d ? 'Unchanged. Waiting for Bitcoin' : 'Unchanged. Not timestamped yet'); }
  tell('say', !bad, bad ? bad + ' of ' + D.work.length + ' do not match what was sealed.' : 'All ' + D.work.length + ' pieces of work match what was sealed. ' + dated + ' are dated in Bitcoin.');`);
}
export async function creditPack(r: CreditRecord, epochs: EpochFiles): Promise<{ name: string; bytes: Uint8Array }> {
  const files = { 'credit-record.html': strToU8(creditPage(r)), 'credit-record.json': strToU8(JSON.stringify(r, null, 1)), ...(await proofFiles(r.work.map(w => w.proof), epochs)) };
  return { name: `${fileName(r.person.name)}-${fileName(r.project.title)}-credit.zip`, bytes: zipSync(files) };
}

export interface ProjectParts { project: ProjectView; sources: Array<{ source: SourceView; batches: Batch[] }>; proofs: PublicProof[]; at: number; documents?: Array<{ name: string; bytes: Uint8Array; type: string }>; /** the full copy from OSF, as JSON */ osf?: string; /** how others may reuse it, in words */ licence?: string }
export async function projectPack({ project: p, sources, proofs, at, documents = [], osf, licence }: ProjectParts, epochs: EpochFiles): Promise<{ name: string; bytes: Uint8Array }> {
  const F: Record<string, Uint8Array> = {}, about: Array<{ path: string; name: string; type: string; extra?: object }> = [], put = (path: string, body: string | Uint8Array, name: string, type: string, extra?: object) => { F[path] = typeof body === 'string' ? strToU8(body) : body; about.push({ path, name, type, extra }); }, person = (who: string) => { const o = p.people.find(c => c.who === who)?.orcid; return { '@id': o ? `https://orcid.org/${o}` : `#person-${who}` }; };
  const { role: _r, inviteCode: _i, reviewer: _v, room: _o, docs: _d, ...bare } = p, clean = { ...bare, members: p.members.map(({ uid: _u, me: _m, ...m }) => m) };
  put('project.json', JSON.stringify({ what: 'plajah-museion-project', v: 1, at, project: clean }, null, 1), 'Everything in the project, for software', 'application/json');
  if (p.plans.length) put('plan.md', p.plans.map(x => `# Plan, version ${x.v}\n\nFixed by ${x.by}, ${day(x.at)}. ${x.beforeData ? 'No data had arrived yet.' : 'Some data had already arrived.'}\n${x.why ? `\n**Why it changed:** ${x.why}\n` : ''}\n## We expect\n\n${x.expected}\n\n## We are wrong if\n\n${x.wrongIf}\n\n## Method\n\n${x.method}\n`).join('\n---\n\n'), 'The research plan, every version', 'text/markdown');
  if (p.logs.length) put('log.csv', csv([['when', 'who', 'kind', 'text'], ...p.logs.map(l => [new Date(l.at).toISOString(), l.by, LOGS[l.kind], l.text])]), 'The lab log', 'text/csv');
  if (p.links.length) put('links.csv', csv([['when', 'who', 'kind', 'name', 'address'], ...p.links.map(l => [new Date(l.at).toISOString(), l.by, LINKS[l.kind], l.label, l.url])]), 'Drafts, code, data and papers', 'text/csv');
  if (p.protocols?.length) put('protocols.md', p.protocols.map(x => `# ${x.title}\n\n${x.versions.map(v => `## Version ${v.v}\n\n${v.by}, ${day(v.at)}${v.why ? `. ${v.why}` : ''}\n\n${v.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`).join('\n\n')}\n`).join('\n---\n\n'), 'Protocols, every version', 'text/markdown');
  if (p.samples?.length) put('samples.csv', csv([['code', 'name', 'kind', 'taken from', 'place', 'added', 'by', 'ended', 'how it ended'], ...p.samples.map(s => [s.code, s.name, s.kind ?? '', s.from ?? '', s.place ?? '', new Date(s.at).toISOString(), s.by, s.ended ? new Date(s.ended.at).toISOString() : '', s.ended?.end ?? ''])]), 'Samples', 'text/csv');
  if (p.signs?.length) put('signatures.csv', csv([['page', 'as', 'name', 'when', 'SHA-256 of the words'], ...p.signs.map(s => [p.docs?.find(d => d.id === s.doc)?.title ?? s.doc, s.as === 'WITNESS' ? 'witness' : 'author', s.by, new Date(s.at).toISOString(), s.sha256])]), 'Signed notebook pages', 'text/csv');
  if (p.tasks?.length) put('tasks.csv', csv([['task', 'who', 'due', 'done'], ...p.tasks.map(t => [t.text, t.who, t.due, t.done ? 'yes' : 'no'])]), 'Tasks', 'text/csv');
  put('credits.csv', csv([['person', 'name', 'ORCID', 'worked at', 'role', 'from', 'to', 'did', 'says they did', 'agreed by', 'questioned by'], ...p.people.flatMap(c => (c.claims.length ? c.claims : [null]).map(k => { const now = new Map((k?.says ?? []).map(s => [s.who, s])); return [c.who, c.name, c.orcid ?? '', (c.at ?? []).join('; '), ROLES[c.role], new Date(c.from).toISOString(), c.to ? new Date(c.to).toISOString() : '', didText(c.did), k ? `${PARTS[k.part][0]}: ${k.note}` : '', [...now.values()].filter(s => s.agree).map(s => s.name).join('; '), [...now.values()].filter(s => !s.agree).map(s => `${s.name}: ${s.why}`).join('; ')]; }))]), 'Everyone who worked on it, those who left included', 'text/csv');
  const used = new Set<string>(); for (const { source: s, batches } of sources) { let n = fileName(s.name), k = 2; while (used.has(n)) n = `${fileName(s.name)}-${k++}`; used.add(n);
    put(`data/${n}.csv`, csv([['time', `value${s.unit ? ` (${s.unit})` : ''}`, 'arrived', 'batch', 'entered by'], ...batches.flatMap(b => b.readings.map(x => [new Date(x.t).toISOString(), x.v, new Date(b.receivedAt).toISOString(), b.seq, b.by]))]), s.name, 'text/csv', { variableMeasured: s.unit ? { '@type': 'PropertyValue', name: s.name, unitText: s.unit } : s.name });
    put(`data/${n}.sealed.json`, JSON.stringify(batches), `${s.name}, as sealed`, 'application/json'); }
  for (const f of p.figures) put(`figures/${fileName(f.title)}-${f.id.slice(0, 6)}.csv`, csv([['time', 'value'], ...f.result.points.map(x => [new Date(x.t).toISOString(), x.v])]), f.title, 'text/csv', { description: `Mean ${f.result.mean}, standard deviation ${f.result.sd}, ${f.result.used} readings used, ${f.result.dropped} left out.${f.note ? ` ${f.note}` : ''}` });
  for (const d of documents) put(`documents/${fileName(d.name)}`, d.bytes, d.name, d.type);
  const o = p.origin; if (o) {
    put('osf/credits.csv', csv([['name', 'ORCID', 'in the citation', 'could edit on OSF', 'OSF profile'], ...o.people.map(x => [x.name, x.orcid ?? '', x.cited ? 'yes' : 'no', x.role === 'read' ? 'no' : 'yes', x.id ? `https://osf.io/${x.id}/` : ''])]), 'People credited on OSF', 'text/csv');
    if (osf) { put('osf/project.json', osf, 'Everything read from OSF: components, wiki, file list and history', 'application/json'); const c = fromPieces([osf]), names = new Map(c.parts.map(x => [x.id, x.title]));
      put('osf/files.csv', csv([['component', 'file', 'bytes', 'changed', 'SHA-256', 'address'], ...c.files.map(x => [names.get(x.part), x.path, x.size, new Date(x.at).toISOString(), x.sha256 ?? '', x.page ?? ''])]), 'Files on OSF, with their fingerprints', 'text/csv');
      if (c.wikis.length) put('osf/wiki.md', c.wikis.map(w => `# ${names.get(w.part)}: ${w.name}\n\n${w.text}\n`).join('\n'), 'Wiki pages', 'text/markdown'); }
  }
  const { copied, ...arrived } = o ?? {}, moved = o && p.role ? [arrived, ...(copied ? [copied] : [])] : [];
  const record = { ledger: p.ledger, proofs, sealed: [...p.plans, ...p.logs, ...p.links, ...moved].map(x => JSON.parse(JSON.stringify(x))), batches: sources.map(s => s.batches) };
  put('record.html', page(p.title, `<p>${esc(p.question)}</p><p class="dim">Project ${esc(p.id)}. Copy made ${esc(day(at))}.</p><p id="say">Checking…</p><p id="say2"></p><p id="say3"></p><h2>Everyone who worked on it</h2><table>${p.people.map(c => `<tr><td><b>${esc(c.name)}</b><br><span class="dim">${esc(ROLES[c.role])}, ${esc(day(c.from))}${c.to ? ` to ${esc(day(c.to))}` : ''}</span></td><td>${esc(didText(c.did))}${c.claims.map(k => `<br>${esc(PARTS[k.part][0])}: ${esc(k.note)}`).join('')}</td></tr>`).join('')}</table><h2>The record</h2><table>${p.ledger.map(e => `<tr><td>${esc(day(e.at))}</td><td>${esc(e.by)}</td><td>${esc(words(e.kind))}</td></tr>`).join('')}</table>${howTo}`, record,
    `const ok = await chainOk(D.ledger); tell('say', ok, ok ? 'The record is unbroken, from the first entry to entry ' + D.ledger.length + '.' : 'The record has been changed.');
    const known = new Set(D.ledger.map(e => e.digest)); let miss = 0; for (const x of D.sealed) if (!known.has(await sha(flat(x)))) miss++; let bad = 0, sets = 0; for (const list of D.batches) for (let i = 0; i < list.length; i++) { sets++; const b = list[i]; if (await sha(flat(without(b, 'hash'))) !== b.hash || (i && b.prev !== list[i - 1].hash)) bad++; }
    tell('say2', !miss && !bad, miss || bad ? miss + ' entries and ' + bad + ' sets of readings do not match what was sealed.' : 'Every plan, log entry, link and set of readings (' + sets + ') matches what was sealed.');
    let good = 0, wrong = 0; const inLedger = new Set(D.ledger.map(e => e.hash)); for (const x of D.proofs) if (x.epoch && x.path && inLedger.has(x.hash)) (await proofOk(x)) ? x.state === 'CONFIRMED' && good++ : wrong++; tell('say3', !wrong, wrong ? wrong + ' timestamps do not match.' : good + ' of ' + D.ledger.length + ' entries are dated in Bitcoin.');`), 'The record, with a checker that works offline', 'text/html');
  for (const [k, v] of Object.entries(await proofFiles(proofs, epochs))) put(k, v, k.endsWith('.ots') ? 'OpenTimestamps proof' : 'Fingerprints that were timestamped', k.endsWith('.ots') ? 'application/octet-stream' : 'application/json');
  F['README.txt'] = strToU8([p.title, '', p.question, '', 'record.html     Open this first. It lists everyone who worked on it and checks the record offline.', 'project.json    Everything, for software.', 'credits.csv     Who did what, including people who have left.', 'data/           Readings as spreadsheets (.csv) and exactly as sealed (.sealed.json).', 'proofs/         Files to check at opentimestamps.org.', ...(o ? ['osf/            What came from OSF, including everyone credited there.'] : []), 'ro-crate-metadata.json   Describes these files to research archives.', '', `Made ${day(at)}. Licence: none has been chosen, so ask the people named before you reuse it.`].join('\r\n'));
  F['ro-crate-metadata.json'] = strToU8(JSON.stringify({ '@context': 'https://w3id.org/ro/crate/1.1/context', '@graph': [
    { '@id': 'ro-crate-metadata.json', '@type': 'CreativeWork', conformsTo: { '@id': 'https://w3id.org/ro/crate/1.1' }, about: { '@id': './' } },
    { '@id': './', '@type': 'Dataset', name: p.title, description: p.question, identifier: p.id, dateCreated: new Date(p.createdAt).toISOString(), datePublished: new Date(at).toISOString(), keywords: p.discipline, license: licence ?? 'No licence has been chosen. Ask the people named before you reuse this.', author: p.people.map(c => person(c.who)), ...(o ? { isBasedOn: { '@id': o.doi ? `https://doi.org/${o.doi}` : o.url } } : {}), hasPart: about.map(f => ({ '@id': f.path })) },
    ...p.people.map(c => ({ ...person(c.who), '@type': 'Person', name: c.name, ...(c.at ? { affiliation: c.at } : {}), description: [ROLES[c.role], didText(c.did), ...c.claims.map(k => PARTS[k.part][0])].filter(Boolean).join('. ') })),
    ...about.map(f => ({ '@id': f.path, '@type': 'File', name: f.name, encodingFormat: f.type, contentSize: String(F[f.path].length), ...f.extra })),
  ] }, null, 1));
  return { name: `${fileName(p.title)}.zip`, bytes: zipSync(F, { level: 6 }) };
}
