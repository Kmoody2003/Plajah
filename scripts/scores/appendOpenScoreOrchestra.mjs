// Pulls all 96 complete CC0 1.0 orchestral movements (Beethoven Symphonies 1–9, Brahms 1–4,
// Bach Brandenburg Concertos 3 & 4 + B Minor Mass, Bruckner 5, Amy Beach Gaelic Symphony,
// Haydn 104, Schubert 5, Lili Boulanger) from OpenScore Orchestra (`MarkGotham/Hauptstimme`)
// and merges them into Plajah's Chora Score Library (`public/scores/catalog.json`) while
// preserving all existing 3,292 entries and their Firebase Storage mirror metadata untouched!
//
// Usage: node scripts/scores/appendOpenScoreOrchestra.mjs

import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('public/scores/catalog.json');
const UA = { 'User-Agent': 'plajah-score-catalog (+https://plajah.com)' };
const GH = { ...UA, ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };

const COMPOSER_DATES = {
  'Bach,_Johann_Sebastian': { name: 'Johann Sebastian Bach', born: 1685, died: 1750, style: 'Baroque' },
  'Beach,_Amy': { name: 'Amy Beach', born: 1867, died: 1944, style: 'Romantic' },
  'Beethoven,_Ludwig_van': { name: 'Ludwig van Beethoven', born: 1770, died: 1827, style: 'Classical' },
  'Boulanger,_Lili': { name: 'Lili Boulanger', born: 1893, died: 1918, style: 'Impressionist' },
  'Brahms,_Johannes': { name: 'Johannes Brahms', born: 1833, died: 1897, style: 'Romantic' },
  'Bruckner,_Anton': { name: 'Anton Bruckner', born: 1824, died: 1896, style: 'Romantic' },
  'Haydn,_Franz': { name: 'Franz Joseph Haydn', born: 1732, died: 1809, style: 'Classical' },
  'Schubert,_Franz': { name: 'Franz Schubert', born: 1797, died: 1828, style: 'Romantic' },
};

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
const deslug = (s) => s.replace(/_/g, ' ').replace(/\s+,/g, ',').trim();

function romanMvt(m) {
  const clean = String(m || '').trim();
  const map = { '1': 'I', '2': 'II', '3': 'III', '3a': 'IIIa (Scherzo)', '3b': 'IIIb (Trio)', '4': 'IV', '5': 'V' };
  return map[clean] ? `Movement ${map[clean]}` : `No. ${clean}`;
}

async function fetchOpenScoreOrchestra() {
  const res = await fetch('https://api.github.com/repos/MarkGotham/Hauptstimme/git/trees/main?recursive=1', { headers: GH });
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
  const tree = await res.json();
  const base = 'https://raw.githubusercontent.com/MarkGotham/Hauptstimme/main/';

  const files = (tree.tree || [])
    .map((x) => x.path)
    .filter((p) => p.startsWith('data/') && p.endsWith('.mxl') && !p.endsWith('_melody.mxl'));

  return files.map((p) => {
    const parts = p.split('/');
    // data/<Composer>/<Work>/<Mvt>/<File>.mxl  OR  data/<Composer>/<Work>/<File>.mxl
    const compDir = parts[1];
    const workDir = parts[2];
    const mvtDir = parts.length >= 5 ? parts[3] : null;
    const fileStem = parts[parts.length - 1].replace(/\.mxl$/, '');

    const meta = COMPOSER_DATES[compDir] || {
      name: deslug(compDir).split(/,\s*/).reverse().join(' '),
      style: 'Classical',
    };
    const workTitle = deslug(workDir).replace(/Op\.(\d+)/g, 'Op. $1').replace(/BWV\.(\d+)/g, 'BWV $1').replace(/WAB\.(\d+)/g, 'WAB $1').replace(/D\.(\d+)/g, 'D. $1').replace(/No\.(\d+)/g, 'No. $1');
    const title = mvtDir ? `${workTitle} — ${romanMvt(mvtDir)}` : workTitle;
    const isChoral = /Mass|Requiem/i.test(workTitle) || (/Op\.125/i.test(workTitle) && mvtDir === '4');
    const forces = isChoral
      ? 'Full orchestra and choir'
      : /Brandenburg/i.test(workTitle)
        ? 'Baroque chamber orchestra'
        : 'Full symphony orchestra';

    return {
      id: `oso-${fileStem.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}`,
      source: 'OPENSCORE_ORCHESTRA',
      title,
      set: workTitle,
      composer: meta.name,
      born: meta.born,
      died: meta.died,
      forces,
      style: meta.style,
      edition: {
        label: 'CC0 1.0',
        kind: 'CC0',
        url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      },
      engraver: 'OpenScore Orchestra / Four Score and More',
      mxlUrl: base + encodePath(p),
      sourceUrl: `https://github.com/MarkGotham/Hauptstimme/tree/main/${encodePath(parts.slice(0, -1).join('/'))}`,
    };
  });
}

async function main() {
  const catalog = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const existing = catalog.entries.filter((e) => e.source !== 'OPENSCORE_ORCHESTRA');
  const orchestra = await fetchOpenScoreOrchestra();
  const entries = [...orchestra, ...existing]; // Place complete symphonies right at the front of Chora's library!

  const sources = ['OPENSCORE_ORCHESTRA', 'OPENSCORE_QUARTETS', 'OPENSCORE_LIEDER', 'MUTOPIA'];
  const stats = {
    total: entries.length,
    bySource: Object.fromEntries(sources.map((s) => [s, entries.filter((e) => e.source === s).length])),
    traditional: entries.filter((e) => e.traditional).length,
    noDeathYear: entries.filter((e) => !e.traditional && e.died === undefined).length,
  };

  const updated = {
    ...catalog,
    builtAt: new Date().toISOString(),
    stats,
    entries,
  };
  fs.writeFileSync(OUT, JSON.stringify(updated));
  console.log('Updated public/scores/catalog.json:', JSON.stringify(stats));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
