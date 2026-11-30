// formats/xml — a small, strict-enough XML reader and writer for the document formats
// (WordprocessingML, OpenDocument). It runs the same in the browser, the desktop app, workers
// and node tests (no DOMParser), keeps qualified names as written ("w:p"), and never throws on
// the oddities real files carry (BOMs, unknown entities, stray whitespace): a reader that gives up
// on one bad byte is the reason "import" fails, so it degrades instead.

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}
export type XmlNode = XmlElement | string;

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  // The HTML entities real documents use (Word, Google Docs, CMS exports).
  mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sbquo: '‚', bdquo: '„',
  bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', deg: '°', plusmn: '±', times: '×', divide: '÷',
  frac12: '½', frac14: '¼', frac34: '¾', sect: '§', para: '¶', dagger: '†', Dagger: '‡', euro: '€', pound: '£',
  yen: '¥', cent: '¢', laquo: '«', raquo: '»', iexcl: '¡', iquest: '¿', shy: '\u00ad', ensp: ' ', emsp: ' ', thinsp: ' ',
  zwj: '‍', zwnj: '‌', larr: '←', rarr: '→', uarr: '↑', darr: '↓', hearts: '♥', check: '✓', prime: '′', Prime: '″',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', ntilde: 'ñ', Ntilde: 'Ñ',
  agrave: 'à', egrave: 'è', igrave: 'ì', ograve: 'ò', ugrave: 'ù', acirc: 'â', ecirc: 'ê', icirc: 'î', ocirc: 'ô', ucirc: 'û', auml: 'ä', euml: 'ë', iuml: 'ï',
  ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', ccedil: 'ç', Ccedil: 'Ç', aring: 'å', Aring: 'Å', oslash: 'ø', Oslash: 'Ø', aelig: 'æ',
};

export function decodeXmlEntities(s: string): string {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    }
    return NAMED[e] ?? m;
  });
}

export function escapeXml(s: string): string {
  return s.replace(/[&<>"]/g, c => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'))
    // XML 1.0 forbids most C0 controls; Word refuses files that carry them.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
}

/** Parse an XML document; returns the root element (a synthetic #document when there are several). */
export function parseXml(input: string): XmlElement {
  const src = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const root: XmlElement = { name: '#document', attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  let i = 0;
  const n = src.length;
  const top = () => stack[stack.length - 1];
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { pushText(top(), src.slice(i)); break; }
    if (lt > i) pushText(top(), src.slice(i, lt));
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt + 4); i = e < 0 ? n : e + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) {
      const e = src.indexOf(']]>', lt + 9);
      top().children.push(src.slice(lt + 9, e < 0 ? n : e));
      i = e < 0 ? n : e + 3; continue;
    }
    if (src.startsWith('<?', lt)) { const e = src.indexOf('?>', lt + 2); i = e < 0 ? n : e + 2; continue; }
    if (src.startsWith('<!', lt)) { i = skipDecl(src, lt); continue; }
    if (src[lt + 1] === '/') {
      const e = src.indexOf('>', lt);
      const name = src.slice(lt + 2, e < 0 ? n : e).trim();
      // Pop to the matching open element; tolerate a mismatched close by ignoring it.
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === name) { stack.length = k; break; }
      i = e < 0 ? n : e + 1; continue;
    }
    // Start tag: name, then attributes up to '>' or '/>' (quotes may contain '>').
    let j = lt + 1;
    while (j < n && !/[\s/>]/.test(src[j])) j++;
    const el: XmlElement = { name: src.slice(lt + 1, j), attrs: {}, children: [] };
    let selfClose = false;
    while (j < n) {
      const c = src[j];
      if (c === '>') { j++; break; }
      if (c === '/' && src[j + 1] === '>') { selfClose = true; j += 2; break; }
      if (/\s/.test(c)) { j++; continue; }
      let k = j;
      while (k < n && !/[\s=/>]/.test(src[k])) k++;
      const an = src.slice(j, k);
      while (k < n && /\s/.test(src[k])) k++;
      if (src[k] === '=') {
        k++;
        while (k < n && /\s/.test(src[k])) k++;
        const q = src[k];
        if (q === '"' || q === "'") {
          const e = src.indexOf(q, k + 1);
          el.attrs[an] = decodeXmlEntities(src.slice(k + 1, e < 0 ? n : e));
          j = e < 0 ? n : e + 1;
        } else {
          let e = k; while (e < n && !/[\s>]/.test(src[e])) e++;
          el.attrs[an] = decodeXmlEntities(src.slice(k, e)); j = e;
        }
      } else { if (an) el.attrs[an] = ''; j = k; }
    }
    top().children.push(el);
    if (!selfClose) stack.push(el);
    i = j;
  }
  const els = root.children.filter(isEl);
  return els.length === 1 ? els[0] : root;
}

function skipDecl(src: string, at: number): number {
  // <!DOCTYPE …[ … ]> may nest brackets.
  let depth = 0;
  for (let k = at + 2; k < src.length; k++) {
    const c = src[k];
    if (c === '[') depth++;
    else if (c === ']') depth--;
    else if (c === '>' && depth <= 0) return k + 1;
  }
  return src.length;
}

function pushText(el: XmlElement, raw: string) {
  if (!raw) return;
  el.children.push(decodeXmlEntities(raw));
}

export const isEl = (n: XmlNode | undefined): n is XmlElement => !!n && typeof n !== 'string';

/** Local name without the namespace prefix ("w:p" → "p"). */
export const local = (name: string) => { const c = name.indexOf(':'); return c < 0 ? name : name.slice(c + 1); };

export function kids(el: XmlElement | undefined, name?: string): XmlElement[] {
  if (!el) return [];
  const out: XmlElement[] = [];
  for (const c of el.children) if (isEl(c) && (!name || c.name === name)) out.push(c);
  return out;
}
export function kid(el: XmlElement | undefined, name: string): XmlElement | undefined {
  if (!el) return undefined;
  for (const c of el.children) if (isEl(c) && c.name === name) return c;
  return undefined;
}
/** Depth-first descendants with this name. */
export function find(el: XmlElement | undefined, name: string, out: XmlElement[] = []): XmlElement[] {
  if (!el) return out;
  for (const c of el.children) if (isEl(c)) { if (c.name === name) out.push(c); find(c, name, out); }
  return out;
}
export function textOf(el: XmlElement | undefined): string {
  if (!el) return '';
  let s = '';
  for (const c of el.children) s += typeof c === 'string' ? c : textOf(c);
  return s;
}

// ── Writing ───────────────────────────────────────────────────────────────────────────────────

/** Tiny element builder: x('w:p', {…}, children). Undefined attrs are dropped; false children too. */
export type XChild = string | false | null | undefined | XChild[];
export function x(name: string, attrs: Record<string, string | number | boolean | undefined> | null = null, ...children: XChild[]): string {
  let a = '';
  if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false) a += ` ${k}="${escapeXml(String(v))}"`;
  const body = flat(children);
  return body ? `<${name}${a}>${body}</${name}>` : `<${name}${a}/>`;
}
function flat(c: XChild[]): string {
  let s = '';
  for (const k of c) if (Array.isArray(k)) s += flat(k); else if (k) s += k;
  return s;
}
export const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// ── HTML (forgiving) ──────────────────────────────────────────────────────────────────────────
// Real-world HTML (Google Docs downloads, Word "Save as Web Page", clipboard, e-mail) is not
// XML: void elements, unclosed <p>/<li>/<td>, upper-case tags, raw <script>/<style> text. This
// reader builds the same element tree as parseXml with HTML's implied structure.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'basefont', 'frame', 'keygen']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'xmp']);
/** Opening one of these closes an open element of the listed kinds (HTML's implied end tags). */
const CLOSES: Record<string, string[]> = {
  p: ['p'], div: ['p'], h1: ['p'], h2: ['p'], h3: ['p'], h4: ['p'], h5: ['p'], h6: ['p'], ul: ['p'], ol: ['p'], table: ['p'], blockquote: ['p'], pre: ['p'], hr: ['p'],
  li: ['li', 'p'], dt: ['dt', 'dd', 'p'], dd: ['dt', 'dd', 'p'], tr: ['tr', 'td', 'th', 'p'], td: ['td', 'th', 'p'], th: ['td', 'th', 'p'],
  thead: ['tbody', 'thead', 'tr', 'td', 'th'], tbody: ['tbody', 'thead', 'tr', 'td', 'th'], tfoot: ['tbody', 'thead', 'tr', 'td', 'th'], option: ['option'],
};
/** Implied-end searches stop at these (a <li> inside a nested <ul> must not close the outer <li>). */
const SCOPE = new Set(['ul', 'ol', 'table', 'td', 'th', 'blockquote', 'div', 'body', 'html', 'section', 'article']);

export function parseHtml(input: string): XmlElement {
  const src = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const root: XmlElement = { name: '#document', attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  const top = () => stack[stack.length - 1];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { pushText(top(), src.slice(i)); break; }
    if (lt > i) pushText(top(), src.slice(i, lt));
    if (src.startsWith('<!--', lt)) {
      // Word's <!--[if !supportLists]--> … <![endif]--> wrap list markers we want to drop anyway.
      const e = src.indexOf('-->', lt + 4); i = e < 0 ? n : e + 3; continue;
    }
    if (src.startsWith('<![', lt)) { const e = src.indexOf(']>', lt); i = e < 0 ? n : e + 2; continue; }
    if (src[lt + 1] === '!' || src[lt + 1] === '?') { const e = src.indexOf('>', lt); i = e < 0 ? n : e + 1; continue; }
    if (src[lt + 1] === '/') {
      const e = src.indexOf('>', lt);
      const name = src.slice(lt + 2, e < 0 ? n : e).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) { stack.length = k; break; }
        if (SCOPE.has(stack[k].name) && name !== stack[k].name && (name === 'li' || name === 'p' || name === 'td' || name === 'tr')) break;
      }
      i = e < 0 ? n : e + 1; continue;
    }
    if (!/[a-zA-Z]/.test(src[lt + 1] || '')) { pushText(top(), '<'); i = lt + 1; continue; }
    let j = lt + 1;
    while (j < n && !/[\s/>]/.test(src[j])) j++;
    const name = src.slice(lt + 1, j).toLowerCase();
    const el: XmlElement = { name, attrs: {}, children: [] };
    let selfClose = false;
    while (j < n) {
      const c = src[j];
      if (c === '>') { j++; break; }
      if (c === '/' && src[j + 1] === '>') { selfClose = true; j += 2; break; }
      if (/[\s/]/.test(c)) { j++; continue; }
      let k = j;
      while (k < n && !/[\s=/>]/.test(src[k])) k++;
      const an = src.slice(j, k).toLowerCase();
      while (k < n && /\s/.test(src[k])) k++;
      if (src[k] === '=') {
        k++;
        while (k < n && /\s/.test(src[k])) k++;
        const q = src[k];
        if (q === '"' || q === "'") { const e = src.indexOf(q, k + 1); el.attrs[an] = decodeXmlEntities(src.slice(k + 1, e < 0 ? n : e)); j = e < 0 ? n : e + 1; }
        else { let e = k; while (e < n && !/[\s>]/.test(src[e])) e++; el.attrs[an] = decodeXmlEntities(src.slice(k, e)); j = e; }
      } else { if (an) el.attrs[an] = ''; j = k; }
    }
    const closes = CLOSES[name];
    if (closes) {
      // Close the deepest implied element within scope: a new <tr> closes the open <th> AND its <tr>.
      let cut = -1;
      for (let k = stack.length - 1; k > 0; k--) {
        if (closes.includes(stack[k].name)) cut = k;
        else if (SCOPE.has(stack[k].name)) break;
      }
      if (cut > 0) stack.length = cut;
    }
    top().children.push(el);
    if (RAW.has(name) && !selfClose) {
      const end = src.toLowerCase().indexOf(`</${name}`, j);
      const body = src.slice(j, end < 0 ? n : end);
      el.children.push(name === 'style' || name === 'script' ? body : decodeXmlEntities(body));
      const gt = end < 0 ? n : src.indexOf('>', end);
      i = gt < 0 ? n : gt + 1;
      continue;
    }
    if (!selfClose && !VOID.has(name)) stack.push(el);
    i = j;
  }
  return root;
}
