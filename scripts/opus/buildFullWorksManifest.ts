// Builds services/opus/fullWorksManifest.json: every complete work Opus can put on air, with
// the performed length of each movement measured by the real score reader.
//
//   npx tsx scripts/opus/buildFullWorksManifest.ts
//
// Scores are downloaded once into OPUS_SCORE_CACHE (default D:/plajah-tmp/opus-scores) from
// Plajah's Storage mirror, falling back to the upstream source. All are CC0 or public domain.
import fs from 'node:fs';
import path from 'node:path';
import { scoreFileUrl, scoreSourceFileUrl, type ScoreCatalog, type ScoreEntry } from '../../services/scoreCatalog';
import {
  inferEraForEntry,
  inferVenueForEntry,
  isClassicalPerformableEntry,
  opusScoreFromScoreBytes,
} from '../../services/opus/platformScores';
import { MOVEMENT_PAUSE_SEC, type FullWork, type FullWorkKind, type FullWorksManifest } from '../../services/opus/fullWorks';

const CACHE = process.env.OPUS_SCORE_CACHE || 'D:/plajah-tmp/opus-scores';
const OUT = path.resolve('services/opus/fullWorksManifest.json');
const catalog: ScoreCatalog = JSON.parse(fs.readFileSync('public/scores/catalog.json', 'utf8'));

// Mutopia: complete keyboard, organ and string pieces (no études/teaching pieces, no guitar/voice yet)
const MUTOPIA_KINDS: Array<[RegExp, FullWorkKind]> = [
  [/^(piano|harpsichord,\s*piano|harpsichord|clavier|harpsichord,\s*clavichord|harpsichord,\s*piano,\s*clavichord|piano duet)$/i, 'keyboard'],
  [/^organ$/i, 'organ'],
  [/^(string ensemble|violins, viola and cello|string quartet|cello|violin|violine)$/i, 'strings'],
];
const MUTOPIA_SKIP_COMPOSERS = /czerny|burgm|diabelli|traditional|anonymous|horetzky|hanon|duvernoy|gurlitt/i;
const MIN_SEC = 45;
const MAX_MOVEMENT_SEC = 80 * 60; // Beethoven Op. 131 or Haydn's Seven Last Words arrive as one file
const MAX_SET_SEC = 75 * 60;

function kindOf(e: ScoreEntry): FullWorkKind | null {
  if (e.source === 'OPENSCORE_ORCHESTRA') return 'symphonic';
  if (e.source === 'OPENSCORE_QUARTETS') return 'quartet';
  if (e.source !== 'MUTOPIA' || !e.midiUrl) return null;
  if (MUTOPIA_SKIP_COMPOSERS.test(e.composer) || /etude|étude|etüde|exercise|study|studie|method/i.test(e.title)) return null;
  const f = (e.forces || '').trim();
  for (const [re, k] of MUTOPIA_KINDS) if (re.test(f)) return k;
  return null;
}

async function bytesFor(e: ScoreEntry, kind: 'mxl' | 'midi'): Promise<Uint8Array> {
  const file = path.join(CACHE, e.source, `${e.id}.${kind === 'mxl' ? 'mxl' : 'mid'}`);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return new Uint8Array(fs.readFileSync(file));
  const urls = [scoreFileUrl(catalog, e, kind), scoreSourceFileUrl(e, kind)].filter((u, i, a): u is string => Boolean(u) && a.indexOf(u) === i);
  let last: unknown;
  for (const u of urls) {
    for (let t = 0; t < 3; t++) {
      try {
        const r = await fetch(u, { headers: { 'User-Agent': 'plajah-opus-manifest' } });
        if (!r.ok) throw new Error(`${r.status} ${u}`);
        const b = Buffer.from(await r.arrayBuffer());
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, b);
        return new Uint8Array(b);
      } catch (err) { last = err; await new Promise((res) => setTimeout(res, 600 * (t + 1))); }
    }
  }
  throw last ?? new Error(`no url for ${e.id}`);
}

/** Mutopia ids are mu-<Composer>-<Opus>-<piece>: pieces sharing a catalogue number form one set (Op. 28 Preludes, Goldberg). */
function mutopiaOpus(e: ScoreEntry): string | null {
  const seg = e.id.split('-');
  return seg.length >= 4 && /\d/.test(seg[2]) ? `${seg[1]}-${seg[2]}` : null;
}

function workKey(e: ScoreEntry, kind: FullWorkKind): string {
  const op = e.source === 'MUTOPIA' ? mutopiaOpus(e) : null;
  const base = kind === 'symphonic' || kind === 'quartet' ? `${e.composer}|${e.set ?? e.title}` : op ? `mu-set-${op}` : e.id;
  return base.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
}

const groups = new Map<string, { kind: FullWorkKind; entries: ScoreEntry[] }>();
for (const e of catalog.entries) {
  const kind = kindOf(e);
  if (!kind || !isClassicalPerformableEntry(e)) continue;
  const key = workKey(e, kind);
  let g = groups.get(key);
  if (!g) { g = { kind, entries: [] }; groups.set(key, g); }
  g.entries.push(e);
}

const natural = new Intl.Collator('en', { numeric: true });
const pfRank = (t: string) => (/prae?lud|prélud|fantas|toccata/i.test(t) ? 0 : /fug/i.test(t) ? 1 : 0);
for (const g of groups.values()) if (g.entries[0].source === 'MUTOPIA') g.entries.sort((a, b) => pfRank(a.title) - pfRank(b.title) || natural.compare(a.id, b.id));

function setTitle(entries: ScoreEntry[]): string {
  if (entries.length === 1) return entries[0].title;
  // Word-level common prefix of the titles ("Cello Suite VI - BWV 1012 - Prélude" → "Cello Suite VI - BWV 1012")
  const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/Musikalisches/g, 'Musicalisches');
  const words = entries.map((e) => norm(e.title).split(/\s+/));
  const out: string[] = [];
  for (let k = 0; k < words[0].length; k++) {
    const w = words[0][k];
    if (words.every((ws) => ws[k] === w)) out.push(w); else break;
  }
  let prefix = out.join(' ').replace(/[\s,:;–-]+$/, '').trim();
  prefix = prefix.replace(/[\s,:;–-]*(no\.?|nr\.?|n°|op\.?)$/i, '').replace(/\s+in$/i, '').trim();
  const all = entries.map((e) => e.title).join(' ');
  const cat = /\b(bwv\s*\d+[a-z]?|op\.?\s*\d+(\s*no\.?\s*\d+)?|k\.?\s*\d+|hob\.?\s*[\w.:]+|woo\s*\d+)/i.exec(all)?.[0];
  const seg = entries[0].id.split('-')[2] ?? '';
  const idCat = /^BWV/i.test(seg) ? seg.replace(/^BWV/i, 'BWV ') : /^O\d/.test(seg) ? seg.replace(/^O/, 'Op. ') : /^K\d/.test(seg) ? seg.replace(/^K/, 'K. ') : '';
  const pf = /prae?lud|prélud/i.test(all) && /fug/i.test(all) && entries.length === 2 ? 'Prelude and Fugue' : '';
  const parts = [prefix.length >= 4 ? prefix : '', pf, (cat ?? idCat) && !prefix.toLowerCase().includes((cat ?? idCat).toLowerCase()) ? (cat ?? idCat) : ''].filter(Boolean);
  if (parts.length) return `${parts.join(', ')} (${entries.length} pieces)`;
  return `${entries[0].title} and ${entries.length - 1} more`;
}

const works: FullWork[] = [];
const failures: string[] = [];
let done = 0;
const all = [...groups.entries()];
const POOL = 6;
let cursor = 0;

async function worker(): Promise<void> {
  while (cursor < all.length) {
    const [key, g] = all[cursor++];
    try {
      const movements: FullWork['movements'] = [];
      const rigs = new Set<string>();
      let runSec = 0;
      for (const e of g.entries) {
        if (runSec > MAX_SET_SEC) break; // a very long set is cut at a piece boundary
        const kind = e.mxlUrl ? 'mxl' : 'midi';
        const score = opusScoreFromScoreBytes(e, kind, await bytesFor(e, kind));
        if (score.events.length < 8) throw new Error(`${e.id}: only ${score.events.length} notes`);
        if (score.durationSec > MAX_MOVEMENT_SEC) throw new Error(`${e.id}: ${Math.round(score.durationSec)} s is implausible`);
        for (const ev of score.events) rigs.add(ev.rig);
        movements.push({ entryId: e.id, title: e.set ? e.title.replace(`${e.set} — `, '') : e.title, sec: Math.round(score.durationSec * 10) / 10 });
        runSec += score.durationSec;
      }
      const totalSec = movements.reduce((s, m) => s + m.sec, 0) + MOVEMENT_PAUSE_SEC * (movements.length - 1);
      if (totalSec < MIN_SEC) throw new Error(`${key}: ${Math.round(totalSec)} s is too short for a programme item`);
      const e0 = g.entries[0];
      const era = inferEraForEntry(e0);
      works.push({
        key,
        kind: g.kind,
        composer: e0.composer,
        title: g.kind === 'symphonic' || g.kind === 'quartet' ? (e0.set ?? e0.title) : setTitle(g.entries.slice(0, movements.length)),
        era,
        venue: inferVenueForEntry(e0, era),
        forces: e0.forces || '',
        movements,
        totalSec: Math.round(totalSec),
        rigs: [...rigs] as FullWork['rigs'],
      });
    } catch (err) {
      failures.push(`${key}: ${(err as Error).message}`);
    }
    done++;
    if (done % 50 === 0) console.log(`${done}/${all.length}`);
  }
}

await Promise.all(Array.from({ length: POOL }, worker));
works.sort((a, b) => a.key.localeCompare(b.key));
const manifest: FullWorksManifest = { builtAt: new Date().toISOString(), works };
fs.writeFileSync(OUT, JSON.stringify(manifest, null, 1) + '\n');

const byKind = new Map<string, { n: number; sec: number }>();
for (const w of works) { const k = byKind.get(w.kind) ?? { n: 0, sec: 0 }; k.n++; k.sec += w.totalSec; byKind.set(w.kind, k); }
for (const [k, v] of byKind) console.log(`${k.padEnd(10)} ${String(v.n).padStart(4)} works  ${(v.sec / 3600).toFixed(1)} h`);
console.log(`failed ${failures.length}`);
for (const f of failures.slice(0, 40)) console.log('  ' + f);
