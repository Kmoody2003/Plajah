// formats/markdown — Markdown (CommonMark + GitHub tables/strikethrough/task lists/footnotes)
// and plain text ⇄ WriterDocument.
//
// Markdown import renders to HTML and goes through the HTML reader, so both share one mapping
// to the model. Export writes clean, portable Markdown (GFM tables, footnotes) and plain text.

import { type Paragraph, type Run, type TableBlock, type TextStory, paragraphText } from '../model';
import type { WriterDocument } from '../document/types';
import { createWriterDocument } from '../document/defaults';
import { importHtml } from './html';
import { escapeXml } from './xml';
import { type ImportResult, LSEP, OBJ, objectKind, para, story } from './common';

// ── Markdown → HTML ───────────────────────────────────────────────────────────────────────────

const escH = (s: string) => escapeXml(s);

function inline(src: string, refs: Record<string, string>): string {
  // Code spans first (their content is literal).
  const codes: string[] = [];
  let s = src.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_m, _t, c: string) => { codes.push(`<code>${escH(c.trim())}</code>`); return `\uE000${codes.length - 1}\uE000`; });
  // Escapes.
  const escs: string[] = [];
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!|~<>&"'=^])/g, (_m, c: string) => { escs.push(escH(c)); return `\uE001${escs.length - 1}\uE001`; });
  // Autolinks <https://…>.
  const links: string[] = [];
  s = s.replace(/<((?:https?|mailto):[^>\s]+)>/g, (_m, u: string) => { links.push(`<a href="${escH(u)}">${escH(u)}</a>`); return `\uE002${links.length - 1}\uE002`; });
  s = escH(s);
  // Footnote references [^id].
  s = s.replace(/\[\^([^\]]+)\]/g, (_m, id: string) => `<sup class="fnref">[${escH(id)}]</sup>`);
  // Images and links (inline and reference).
  s = s.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\s*\)/g, (_m, alt: string, url: string) => `<img alt="${alt}" src="${url}">`);
  s = s.replace(/\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\s*\)/g, (_m, txt: string, url: string) => `<a href="${url}">${txt}</a>`);
  s = s.replace(/\[([^\]]+)\]\[([^\]]*)\]/g, (m, txt: string, ref: string) => { const u = refs[(ref || txt).toLowerCase()]; return u ? `<a href="${escH(u)}">${txt}</a>` : m; });
  // Bare URLs (GFM autolink extension).
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (_m, pre: string, u: string) => `${pre}<a href="${u}">${u}</a>`);
  // Emphasis (strong before em), strikethrough, highlight.
  s = s.replace(/(\*\*\*|___)(?=\S)([\s\S]*?\S)\1/g, '<strong><em>$2</em></strong>');
  s = s.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<strong>$2</strong>');
  s = s.replace(/(^|[^*\w])\*(?=\S)([\s\S]*?\S)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_\w])_(?=\S)([\s\S]*?\S)_(?![_\w])/g, '$1<em>$2</em>');
  s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<s>$1</s>');
  s = s.replace(/==(?=\S)([\s\S]*?\S)==/g, '<mark>$1</mark>');
  // Hard line breaks: two trailing spaces or a backslash.
  s = s.replace(/( {2,}|\\)\n/g, '<br>').replace(/\n/g, ' ');
  return s.replace(/\uE002(\d+)\uE002/g, (_m, i) => links[+i]).replace(/\uE001(\d+)\uE001/g, (_m, i) => escs[+i]).replace(/\uE000(\d+)\uE000/g, (_m, i) => codes[+i]);
}

export function markdownToHtml(md: string): string {
  let src = md.replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  // YAML front matter: keep the title, drop the rest.
  let title = '';
  const fm = src.match(/^---\n([\s\S]*?)\n---\n/);
  if (fm) { title = (fm[1].match(/^title:\s*["']?(.+?)["']?\s*$/m) || [])[1] || ''; src = src.slice(fm[0].length); }
  const refs: Record<string, string> = {};
  src = src.replace(/^ {0,3}\[([^\]^]+)\]:\s*(\S+).*$/gm, (_m, k: string, u: string) => { refs[k.toLowerCase()] = u.replace(/^<|>$/g, ''); return ''; });
  const notes: { id: string; text: string }[] = [];
  src = src.replace(/^\[\^([^\]]+)\]:\s*(.*(?:\n {4}.*)*)/gm, (_m, id: string, t: string) => { notes.push({ id, text: t.replace(/\n {4}/g, ' ') }); return ''; });

  const lines = src.split('\n');
  const out: string[] = [];
  let i = 0;
  const isBlank = (l: string | undefined) => l === undefined || !l.trim();
  const listRe = /^( *)([-*+]|\d{1,9}[.)])\s+(.*)$/;

  const paragraph = (buf: string[]) => { if (buf.length) out.push(`<p>${inline(buf.join('\n'), refs)}</p>`); };

  while (i < lines.length) {
    const l = lines[i];
    if (isBlank(l)) { i++; continue; }
    // Fenced code.
    const fence = l.match(/^ {0,3}(`{3,}|~{3,})\s*([\w+-]*)/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push(`<pre><code>${escH(body.join('\n'))}</code></pre>`);
      continue;
    }
    // ATX heading.
    const h = l.match(/^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2], refs)}</h${h[1].length}>`); i++; continue; }
    // Thematic break.
    if (/^ {0,3}([-*_])( *\1){2,} *$/.test(l)) { out.push('<hr>'); i++; continue; }
    // Setext heading.
    if (i + 1 < lines.length && /^ {0,3}(=+|-+) *$/.test(lines[i + 1]) && !listRe.test(l)) {
      const lvl = lines[i + 1].trim()[0] === '=' ? 1 : 2;
      out.push(`<h${lvl}>${inline(l.trim(), refs)}</h${lvl}>`); i += 2; continue;
    }
    // Blockquote.
    if (/^ {0,3}>/.test(l)) {
      const body: string[] = [];
      while (i < lines.length && !isBlank(lines[i]) && (/^ {0,3}>/.test(lines[i]) || body.length)) { body.push(lines[i].replace(/^ {0,3}> ?/, '')); i++; }
      out.push(`<blockquote>${markdownToHtml(body.join('\n')).replace(/^<!--t:.*?-->/, '')}</blockquote>`);
      continue;
    }
    // GFM table.
    if (l.includes('|') && i + 1 < lines.length && /^ *\|? *:?-{1,}:? *(\| *:?-{1,}:? *)*\|? *$/.test(lines[i + 1])) {
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim());
      const head = cells(l);
      const aligns = cells(lines[i + 1]).map(c => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''));
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && !isBlank(lines[i])) rows.push(cells(lines[i++]));
      const td = (tag: string, c: string, k: number) => `<${tag}${aligns[k] ? ` style="text-align:${aligns[k]}"` : ''}>${inline(c, refs)}</${tag}>`;
      out.push(`<table border="1"><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((_c, k) => td('td', r[k] ?? '', k)).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    // Lists (nesting by indentation).
    if (listRe.test(l)) {
      const block: string[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        if (isBlank(cur)) { if (i + 1 < lines.length && (listRe.test(lines[i + 1]) || /^ {2,}\S/.test(lines[i + 1]))) { block.push(''); i++; continue; } break; }
        if (!listRe.test(cur) && !/^ {2,}/.test(cur) && block.length && isBlank(block[block.length - 1])) break;
        block.push(cur); i++;
      }
      out.push(listHtml(block, refs));
      continue;
    }
    // Indented code.
    if (/^ {4,}\S/.test(l)) {
      const body: string[] = [];
      while (i < lines.length && (/^ {4,}/.test(lines[i]) || isBlank(lines[i]))) body.push(lines[i++].slice(4));
      out.push(`<pre><code>${escH(body.join('\n').replace(/\n+$/, ''))}</code></pre>`);
      continue;
    }
    // Paragraph.
    const buf: string[] = [];
    while (i < lines.length && !isBlank(lines[i]) && !/^ {0,3}(#{1,6}\s|>|`{3,}|~{3,})/.test(lines[i]) && !(buf.length && listRe.test(lines[i]))) buf.push(lines[i++]);
    paragraph(buf);
  }
  if (notes.length) out.push(`<hr><ol>${notes.map(n => `<li>[${escH(n.id)}] ${inline(n.text, refs)}</li>`).join('')}</ol>`);
  return (title ? `<title>${escH(title)}</title>` : '') + out.join('\n');
}

function listHtml(lines: string[], refs: Record<string, string>): string {
  const re = /^( *)([-*+]|\d{1,9}[.)])\s+(.*)$/;
  type Item = { indent: number; ordered: boolean; start: number; text: string[] };
  const items: Item[] = [];
  for (const l of lines) {
    const m = l.match(re);
    if (m) items.push({ indent: m[1].length, ordered: /\d/.test(m[2]), start: parseInt(m[2], 10) || 1, text: [m[3]] });
    else if (items.length && l.trim()) items[items.length - 1].text.push(l.trim());
  }
  let html = '';
  const stack: { indent: number; tag: string }[] = [];
  for (const it of items) {
    while (stack.length && it.indent < stack[stack.length - 1].indent) html += `</li></${stack.pop()!.tag}>`;
    const tag = it.ordered ? 'ol' : 'ul';
    if (!stack.length || it.indent > stack[stack.length - 1].indent) {
      html += `<${tag}${it.ordered && it.start !== 1 ? ` start="${it.start}"` : ''}>`;
      stack.push({ indent: it.indent, tag });
    } else {
      html += '</li>';
      if (stack[stack.length - 1].tag !== tag) { html += `</${stack.pop()!.tag}><${tag}>`; stack.push({ indent: it.indent, tag }); }
    }
    let text = it.text.join('\n');
    const task = text.match(/^\[([ xX])\]\s+/);
    if (task) text = `${task[1].trim() ? '☑' : '☐'} ${text.slice(task[0].length)}`;
    html += `<li>${inline(text, refs)}`;
  }
  while (stack.length) html += `</li></${stack.pop()!.tag}>`;
  return html;
}

export function importMarkdown(md: string, opts: { title?: string } = {}): ImportResult {
  const r = importHtml(markdownToHtml(md), opts);
  return { ...r, format: 'md' };
}

// ── Plain text ────────────────────────────────────────────────────────────────────────────────

/** Plain text: blank lines separate paragraphs; single newlines inside a paragraph are kept as line breaks. */
export function importText(text: string, opts: { title?: string } = {}): ImportResult {
  const src = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const lines = src.split('\n');
  // Hard-wrapped prose (e-mail, Project Gutenberg, terminals): most lines end near one width and
  // paragraphs are separated by blank lines. Join the wrapped lines back into paragraphs.
  // Everything else (Word/Notepad text, notes, lists) is one paragraph per line, like Word reads it.
  const filled = lines.filter(l => l.trim());
  const wide = filled.filter(l => l.length >= 55 && l.length <= 90).length;
  const hardWrapped = filled.length >= 6 && wide / filled.length > 0.6 && lines.some(l => !l.trim());
  const paragraphs: Paragraph[] = hardWrapped
    ? src.split(/\n[ \t]*\n/).map(b => b.trim()).filter(Boolean).map(b => para([{ text: b.replace(/\s*\n\s*/g, ' ') }]))
    : lines.map(l => para([{ text: l.replace(/\f/g, '') }], l.includes('\f') ? { attrs: { startOn: 'next-frame' } } : {}));
  const doc = createWriterDocument(story(paragraphs), opts.title ? { properties: { title: opts.title } } : {});
  return { format: 'txt', doc, warnings: [] };
}

// ── Export ────────────────────────────────────────────────────────────────────────────────────

const mdEsc = (s: string) => s.replace(/([\\`*_[\]<>|#])/g, '\\$1').replace(/^(\s*)(\d+)\./, '$1$2\\.').replace(/^(\s*)([-+])\s/, '$1\\$2 ');

function runsMd(doc: WriterDocument, runs: Run[], notes: string[]): string {
  let out = '';
  for (const r of runs) {
    const a = r.attrs || {};
    if (a.del) continue;
    const kind = objectKind(r);
    if (kind === 'image') {
      const m = doc.media[a.object!.id];
      if (m) out += `![${(m.alt || '').replace(/[[\]]/g, '')}](${m.src})`;
      continue;
    }
    if (kind === 'field') {
      const f = a.field!;
      if (f.kind === 'noteRef') { notes.push(f.id); out += `[^${notes.length}]`; }
      else if (f.result) out += mdEsc(f.result);
      continue;
    }
    const text = r.text.replace(/\uFFFC/g, '');
    if (!text) continue;
    const parts = text.split(LSEP);
    let s = parts.map(mdEsc).join('  \n');
    const ch = { ...(r.styleId ? doc.styles.character[r.styleId]?.char : {}), ...a };
    const lead = s.match(/^\s*/)![0], trail = s.match(/\s*$/)![0];
    let core = s.trim();
    if (core) {
      if (ch.fontFamily && /mono|courier|consol/i.test(ch.fontFamily)) core = `\`${core.replace(/\\(.)/g, '$1')}\``;
      if (ch.strike) core = `~~${core}~~`;
      if (ch.fontStyle === 'italic') core = `*${core}*`;
      if ((ch.fontWeight ?? 400) >= 600) core = `**${core}**`;
      if (a.href) core = `[${core}](${a.href})`;
    }
    s = lead + core + trail;
    out += s;
  }
  return out;
}

function tableMd(doc: WriterDocument, t: TableBlock, notes: string[]): string {
  const cellText = (s: TextStory) => s.paragraphs.map(p => runsMd(doc, p.runs, notes)).join('<br>').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const cols = t.columns.length;
  const grid = t.rows.map(r => {
    const out: string[] = [];
    for (const c of r.cells) { out.push(c.vMerged ? '' : cellText(c.story)); for (let k = 1; k < (c.colSpan || 1); k++) out.push(''); }
    while (out.length < cols) out.push('');
    return out;
  });
  const head = grid[0] ?? Array(cols).fill('');
  const body = grid.slice(1);
  return [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...body.map(r => `| ${r.join(' | ')} |`)].join('\n');
}

export function exportMarkdown(doc: WriterDocument): string {
  const notes: string[] = [];
  const out: string[] = [];
  const counters: number[] = []; const kinds: string[] = [];
  let prevList = false;
  for (const p of doc.story.paragraphs) {
    if (p.rev?.del) continue;
    if (p.table) { out.push(tableMd(doc, p.table, notes), ''); prevList = false; continue; }
    const st = p.styleId ? doc.styles.paragraph[p.styleId] : undefined;
    const list = p.attrs?.list ?? st?.para?.list;
    const text = runsMd(doc, p.runs, notes);
    if (list) {
      const lvl = Math.max(1, list.level ?? 1);
      counters.length = lvl;
      // A top-level switch between bullets and numbers starts a new Markdown list.
      if (lvl === 1 && kinds[0] && kinds[0] !== list.kind) out.push('');
      counters[lvl - 1] = (kinds[lvl - 1] === list.kind && counters[lvl - 1] !== undefined ? counters[lvl - 1] : (list.start ?? 1) - 1) + 1; kinds[lvl - 1] = list.kind; kinds.length = lvl;
      out.push(`${'   '.repeat(lvl - 1)}${list.kind === 'number' ? `${counters[lvl - 1]}.` : '-'} ${text}`);
      prevList = true;
      continue;
    }
    counters.length = 0; kinds.length = 0;
    if (prevList) out.push('');
    prevList = false;
    const id = p.styleId || '';
    const h = /^h([1-6])$/.exec(id);
    if (h) out.push(`${'#'.repeat(+h[1])} ${text.replace(/\*\*/g, '')}`, '');
    else if (id === 'title') out.push(`# ${text.replace(/\*\*/g, '')}`, '');
    else if (id === 'subtitle') out.push(`*${text}*`, '');
    else if (id === 'quote' || id === 'intense-quote') out.push(`> ${text}`, '');
    else if (id === 'code') out.push('```', paragraphText(p).replace(/\u2028/g, '\n'), '```', '');
    else if (p.attrs?.border && !paragraphText(p).trim()) out.push('---', '');
    else out.push(text || '', '');
  }
  if (notes.length) {
    out.push('');
    notes.forEach((id, i) => {
      const n = doc.notes[id];
      if (n) out.push(`[^${i + 1}]: ${n.story.paragraphs.map(p => runsMd(doc, p.runs.filter(r => r.attrs?.field?.kind !== 'noteNumber'), []).trim()).join(' ')}`);
    });
  }
  const title = doc.properties?.title;
  const body = out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  return title && !body.startsWith('# ') ? `---\ntitle: "${title.replace(/"/g, '\\"')}"\n---\n\n${body}` : body;
}

export function exportText(doc: WriterDocument): string {
  const out: string[] = [];
  const counters: number[] = []; const kinds: string[] = [];
  const storyText = (s: TextStory, indent = ''): void => {
    for (const p of s.paragraphs) {
      if (p.rev?.del) continue;
      if (p.table) {
        for (const r of p.table.rows) out.push(indent + r.cells.filter(c => !c.vMerged).map(c => c.story.paragraphs.map(textOf).join(' / ')).join('\t'));
        out.push('');
        continue;
      }
      const st = p.styleId ? doc.styles.paragraph[p.styleId] : undefined;
      const list = p.attrs?.list ?? st?.para?.list;
      let t = textOf(p);
      if (list) {
        const lvl = Math.max(1, list.level ?? 1);
        counters.length = lvl;
        counters[lvl - 1] = (kinds[lvl - 1] === list.kind && counters[lvl - 1] !== undefined ? counters[lvl - 1] : (list.start ?? 1) - 1) + 1; kinds[lvl - 1] = list.kind; kinds.length = lvl;
        t = `${'  '.repeat(lvl - 1)}${list.kind === 'number' ? `${counters[lvl - 1]}.` : '•'} ${t}`;
      } else counters.length = 0; kinds.length = 0;
      out.push(indent + t);
    }
  };
  const textOf = (p: Paragraph) => p.runs.filter(r => !r.attrs?.del).map(r => (r.attrs?.field ? r.attrs.field.result || '' : r.text.replace(new RegExp(OBJ, 'g'), ''))).join('').replace(/\u2028/g, '\n');
  storyText(doc.story);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
