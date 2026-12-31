// formats — every document format Tela reads and writes, behind one door.
//
//   importDocumentFile(name, bytes) → { format, doc: WriterDocument, warnings }
//   exportDocument(doc, format)     → bytes + file name + MIME type
//
// Detection trusts the file's bytes before its extension (a .doc that is really RTF or HTML,
// a .docx renamed, Google Docs downloads with no extension all open). Everything here is pure
// TypeScript with no network: it works offline, in the desktop app, in workers and in tests.

import type { WriterDocument } from '../document/types';
import { type DocFormat, type ExportOptions, type ImportResult, baseName } from './common';
import { importDocx } from './docxRead';
import { exportDocx } from './docxWrite';
import { exportHtml, importHtml } from './html';
import { exportMarkdown, exportText, importMarkdown, importText } from './markdown';
import { exportOdt, importOdt } from './odt';
import { exportRtf, importRtf } from './rtf';
import { decodeText, isZip, readZip } from './zip';
import { CANVAS_BRAND } from '../../tela/telaBrand';

export type { DocFormat, ImportResult, ExportOptions } from './common';

/** Extensions the document reader accepts (for <input accept>). */
export const DOCUMENT_EXTENSIONS = ['docx', 'docm', 'dotx', 'dotm', 'doc', 'odt', 'ott', 'rtf', 'html', 'htm', 'xhtml', 'mht', 'mhtml', 'md', 'markdown', 'mdown', 'txt', 'text', 'fountain', 'pages', 'wpd', 'wps'] as const;
export const DOCUMENT_ACCEPT = DOCUMENT_EXTENSIONS.map(e => `.${e}`).join(',');

export function documentExt(name: string): string { return (name.toLowerCase().split('.').pop() || '').trim(); }
export function isDocumentFile(name: string): boolean { return (DOCUMENT_EXTENSIONS as readonly string[]).includes(documentExt(name)); }

/** What the bytes really are. */
export function sniffDocument(name: string, bytes: Uint8Array): DocFormat | 'doc-binary' | 'pages' | 'mhtml' | 'pdf' | 'unknown' {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return 'doc-binary';
  if (isZip(bytes)) {
    try {
      const z = readZip(bytes);
      if (z.has('word/document.xml') || z.names.some(n => /^word\/.*document.*\.xml$/i.test(n))) return 'docx';
      const mt = z.text('mimetype');
      if (mt?.startsWith('application/vnd.oasis.opendocument.text')) return 'odt';
      if (z.has('index.xml') || z.names.some(n => n.endsWith('.iwa'))) return 'pages';
      if (z.has('content.xml')) return 'odt';
    } catch { /* fall through */ }
    return 'unknown';
  }
  const head = decodeText(bytes.subarray(0, 2048)).replace(/^\s+/, '');
  if (head.startsWith('{\\rtf')) return 'rtf';
  if (/^MIME-Version:/i.test(head) || /Content-Type:\s*multipart\/related/i.test(head)) return 'mhtml';
  if (/^(<!doctype html|<html|<head|<body|<meta|<div|<p[\s>])/i.test(head) || /<html[\s>]/i.test(head.slice(0, 600))) return 'html';
  const ext = documentExt(name);
  if (ext === 'md' || ext === 'markdown' || ext === 'mdown') return 'md';
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return 'html';
  return 'txt';
}

/** Read any supported document into the Writer model. Throws a sentence a person can act on. */
export function importDocumentFile(name: string, bytes: Uint8Array): ImportResult {
  const title = baseName(name);
  const kind = sniffDocument(name, bytes);
  const withTitle = (r: ImportResult): ImportResult => {
    if (!r.doc.properties?.title) r.doc.properties = { ...(r.doc.properties || {}), title };
    return r;
  };
  switch (kind) {
    case 'docx': return withTitle(importDocx(bytes));
    case 'odt': return withTitle(importOdt(bytes, { title }));
    case 'rtf': return withTitle(importRtf(bytes, { title }));
    case 'html': return withTitle(importHtml(decodeHtml(bytes), { title }));
    case 'mhtml': return withTitle(importHtml(mhtmlToHtml(latin1(bytes)), { title }));
    case 'md': return withTitle(importMarkdown(decodeText(bytes), { title }));
    case 'txt': {
      const ext = documentExt(name);
      if (ext === 'wpd' || ext === 'wps') throw new Error(`.${ext} (WordPerfect / Works) files can’t be read directly. Open it in Word or LibreOffice and save as .docx.`);
      return withTitle(importText(decodeText(bytes), { title }));
    }
    case 'doc-binary': throw new Error('This is an old Word 97–2003 (.doc) file. Open it in Word, Google Docs or LibreOffice and save it as .docx, then import that — every word and picture will come across.');
    case 'pages': throw new Error('This is an Apple Pages file. In Pages choose File → Export To → Word (.docx), then import that file.');
    case 'pdf': throw new Error('This is a PDF. Open it with the PDF importer, which keeps every page exactly as it looks.');
    default: throw new Error(`${CANVAS_BRAND} could not recognise this file. Supported documents: Word (.docx), OpenDocument (.odt), RTF, HTML, Markdown and text.`);
  }
}

/** HTML in the charset it declares (Word saves web pages as windows-1252); UTF-8 otherwise. */
function decodeHtml(bytes: Uint8Array): string {
  if ((bytes[0] === 0xef && bytes[1] === 0xbb) || (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return decodeText(bytes);
  const head = latin1(bytes.subarray(0, 4096));
  const cs = (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1]?.toLowerCase();
  if (cs && cs !== 'utf-8' && cs !== 'utf8') {
    try { return new TextDecoder(cs).decode(bytes); } catch { /* unknown label: fall through */ }
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 0x8000)));
  return s;
}

/** MHTML ("Single File Web Page" from Word and browsers): inline its parts as data URLs. */
function mhtmlToHtml(src: string): string {
  const bm = src.match(/boundary="?([^";\r\n]+)"?/i);
  if (!bm) return src;
  const parts = src.split(`--${bm[1]}`).slice(1);
  let html = '';
  let charset = 'utf-8';
  const res = new Map<string, string>();
  for (const part of parts) {
    const split = part.search(/\r?\n\r?\n/);
    if (split < 0) continue;
    const head = part.slice(0, split);
    let body = part.slice(split).replace(/^\r?\n\r?\n/, '');
    const type = (head.match(/Content-Type:\s*([^;\r\n]+)/i) || [])[1]?.trim() || '';
    const enc = (head.match(/Content-Transfer-Encoding:\s*([^\r\n]+)/i) || [])[1]?.trim().toLowerCase() || '';
    const loc = (head.match(/Content-Location:\s*([^\r\n]+)/i) || [])[1]?.trim();
    const cs = (head.match(/charset="?([\w-]+)/i) || [])[1];
    if (enc === 'quoted-printable') body = body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
    if (/text\/html/i.test(type) && !html) {
      if (cs) charset = cs;
      const raw = enc === 'base64' ? atob(body.replace(/\s+/g, '')) : body;
      try { html = new TextDecoder(charset).decode(Uint8Array.from(raw, c => c.charCodeAt(0) & 0xff)); } catch { html = raw; }
    } else if (loc && enc === 'base64') res.set(loc, `data:${type};base64,${body.replace(/\s+/g, '')}`);
  }
  for (const [loc, url] of res) {
    html = html.split(loc).join(url);
    const file = loc.split('/').pop()!;
    html = html.replace(new RegExp(`(src|href)=(["'])[^"']*${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\2`, 'g'), `$1="${url}"`);
  }
  return html;
}

// ── Export ────────────────────────────────────────────────────────────────────────────────────

export const EXPORT_FORMATS: { format: DocFormat; label: string; ext: string; mime: string }[] = [
  { format: 'docx', label: 'Word document', ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  { format: 'odt', label: 'OpenDocument text', ext: 'odt', mime: 'application/vnd.oasis.opendocument.text' },
  { format: 'rtf', label: 'Rich Text', ext: 'rtf', mime: 'application/rtf' },
  { format: 'html', label: 'Web page', ext: 'html', mime: 'text/html' },
  { format: 'md', label: 'Markdown', ext: 'md', mime: 'text/markdown' },
  { format: 'txt', label: 'Plain text', ext: 'txt', mime: 'text/plain' },
];

export async function exportDocument(doc: WriterDocument, format: DocFormat, opts: ExportOptions & { title?: string } = {}): Promise<{ bytes: Uint8Array; fileName: string; mime: string }> {
  const meta = EXPORT_FORMATS.find(f => f.format === format);
  if (!meta) throw new Error(`${CANVAS_BRAND} can’t export .${format} documents.`);
  const name = (opts.title || doc.properties?.title || 'Document').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Document';
  const enc = (s: string) => new TextEncoder().encode(s);
  let bytes: Uint8Array;
  switch (format) {
    case 'docx': bytes = await exportDocx(doc, opts); break;
    case 'odt': bytes = await exportOdt(doc, opts); break;
    case 'rtf': bytes = enc(await exportRtf(doc, opts)); break;
    case 'html': bytes = enc(await exportHtml(doc, opts)); break;
    case 'md': bytes = enc(exportMarkdown(doc)); break;
    default: bytes = enc('\ufeff' + exportText(doc)); break;
  }
  return { bytes, fileName: `${name}.${meta.ext}`, mime: meta.mime };
}

export { importDocx, exportDocx, importOdt, exportOdt, importRtf, exportRtf, importHtml, exportHtml, importMarkdown, exportMarkdown, importText, exportText };
