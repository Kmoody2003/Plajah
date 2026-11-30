// Probe: import every document in a folder with Tela's readers, print what came in, and export
// each one to every format into <dir>/out for Word (verifyWithWord.ps1) to open.
// node node_modules/tsx/dist/cli.mjs scripts/tela/formats/probe.ts D:/plajah-tmp/tela-formats
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { importDocumentFile, exportDocument, EXPORT_FORMATS, isDocumentFile } from '../../../services/text/formats';
import { paragraphText, type TextStory } from '../../../services/text/model';

const dir = process.argv[2] || 'D:/plajah-tmp/tela-formats';
const out = join(dir, 'out');
mkdirSync(out, { recursive: true });
const only = process.argv[3];

function summarize(s: TextStory) {
  let paras = 0, tables = 0, images = 0, lists = 0, links = 0, fields = 0;
  const styles = new Set<string>();
  const visit = (st: TextStory) => {
    for (const p of st.paragraphs) {
      if (p.table) { tables++; for (const r of p.table.rows) for (const c of r.cells) visit(c.story); continue; }
      paras++;
      if (p.styleId) styles.add(p.styleId);
      if (p.attrs?.list) lists++;
      for (const r of p.runs) { if (r.attrs?.object && !r.attrs.field) images++; if (r.attrs?.href) links++; if (r.attrs?.field) fields++; }
    }
  };
  visit(s);
  return { paras, tables, images, lists, links, fields, styles: [...styles].join(',') };
}

for (const f of readdirSync(dir)) {
  const p = join(dir, f);
  if (statSync(p).isDirectory() || !isDocumentFile(f)) continue;
  if (only && !f.includes(only)) continue;
  try {
    const r = importDocumentFile(f, new Uint8Array(readFileSync(p)));
    const d = r.doc;
    console.log(`\n== ${f} → ${r.format}`, JSON.stringify({ ...summarize(d.story), media: Object.keys(d.media).length, notes: Object.keys(d.notes).length, comments: Object.keys(d.comments).length, sections: d.sections.length, hf: Object.keys(d.headerFooters).length, setup: d.sections.map(s => `${Math.round(s.setup.width)}x${Math.round(s.setup.height)} ${s.setup.orientation}`).join(' | ') }));
    if (r.warnings.length) console.log('   warnings:', r.warnings.join(' / '));
    console.log('   text:', d.story.paragraphs.slice(0, 14).map(pp => (pp.table ? '[TABLE]' : `${pp.styleId || '·'}${pp.attrs?.list ? `(${pp.attrs.list.kind}${pp.attrs.list.level})` : ''}:${paragraphText(pp).replace(/\uFFFC/g, '▣').slice(0, 50)}`)).join(' ¦ '));
    for (const fmt of EXPORT_FORMATS) {
      const e = await exportDocument(d, fmt.format);
      writeFileSync(join(out, `${f.replace(/\./g, '_')}.${fmt.ext}`), e.bytes);
      // Round trip through our own reader.
      if (fmt.format !== 'txt') {
        const back = importDocumentFile(`x.${fmt.ext}`, e.bytes);
        const a = summarize(d.story), b = summarize(back.doc.story);
        const flag = a.tables !== b.tables || a.images !== b.images || Math.abs(a.paras - b.paras) > 2 ? '  <-- DIFF' : '';
        console.log(`   ${fmt.ext.padEnd(4)} ${e.bytes.length}B roundtrip paras ${a.paras}->${b.paras} tables ${a.tables}->${b.tables} images ${a.images}->${b.images} lists ${a.lists}->${b.lists}${flag}`);
      }
    }
  } catch (e) {
    console.log(`\n== ${f} FAILED: ${(e as Error).stack}`);
  }
}
