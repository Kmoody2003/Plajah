// A small XML reader for the two open BIM formats we take in (BCF and IDS). Runs in workers and tests, where there
// is no DOMParser. Namespaces are dropped; declarations, comments and doctypes are skipped, and entities are never
// fetched or expanded beyond XML's own five.
export interface Xml { name: string; attrs: Record<string, string>; kids: Xml[]; text: string }
const plain = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, e: string) => { const n = e[0] === '#' ? (e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : -1; return n >= 0 ? (n <= 0x10ffff ? String.fromCodePoint(n) : '') : { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e.toLowerCase()]!; }), bare = (n: string) => n.slice(n.indexOf(':') + 1);
export function readXml(src: string): Xml {
  const root: Xml = { name: '', attrs: {}, kids: [], text: '' }, open = [root], re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!(?:[^<>\[]|\[[^\]]*\])*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g; let m: RegExpExecArray | null, end = 0;
  while ((m = re.exec(src))) {
    if (m.index !== end) throw new Error('This file is not well-formed XML.'); end = re.lastIndex; const top = open[open.length - 1];
    if (m[1] !== undefined) top.text += m[1]; else if (m[6] !== undefined) top.text += plain(m[6]);
    else if (m[2]) { if (open.length < 2 || top.name !== bare(m[2])) throw new Error('This file is not well-formed XML.'); open.pop(); }
    else if (m[3]) { const e: Xml = { name: bare(m[3]), attrs: {}, kids: [], text: '' }; for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) e.attrs[bare(a[1])] = plain(a[2] ?? a[3]); top.kids.push(e); if (!m[5]) { open.push(e); if (open.length > 200) throw new Error('This file is nested too deeply.'); } }
  }
  if (end !== src.length || open.length !== 1 || !root.kids.length) throw new Error('This file is not well-formed XML.'); return root.kids[0];
}
export const kid = (x: Xml | undefined, name: string) => x?.kids.find(k => k.name === name), kids = (x: Xml | undefined, name: string) => x?.kids.filter(k => k.name === name) ?? [], textOf = (x: Xml | undefined, name: string) => kid(x, name)?.text.trim() ?? '';
export const escapeXml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
