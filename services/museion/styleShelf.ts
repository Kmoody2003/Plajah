// The server's shelf of journal citation styles. The list comes from Zotero's public index and the files from the CSL project
// (CC BY-SA 3.0). Only a style's name ever leaves here: nothing about who asked or what they are writing.
const RAW = 'https://raw.githubusercontent.com/citation-style-language', DAY = 86_400_000;
export interface StyleCard { id: string; title: string; /** how it cites: numbers, author and year, or footnotes */ how: 'numbers' | 'names' | 'notes'; field?: string }
export interface StyleFile { id: string; title: string; xml: string; locales: string[]; lang?: string }
interface Row { title: string; titleShort?: string; name: string; dependent: number; categories?: { format?: string; fields?: string[] } }
type Get = (url: string) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;
const LANG: Record<string, string> = { ar: 'ar', cs: 'cs-CZ', da: 'da-DK', de: 'de-DE', en: 'en-US', es: 'es-ES', fa: 'fa-IR', fi: 'fi-FI', fr: 'fr-FR', he: 'he-IL', hu: 'hu-HU', it: 'it-IT', ja: 'ja-JP', ko: 'ko-KR', nb: 'nb-NO', nl: 'nl-NL', pl: 'pl-PL', pt: 'pt-PT', ro: 'ro-RO', ru: 'ru-RU', sv: 'sv-SE', tr: 'tr-TR', uk: 'uk-UA', zh: 'zh-CN' };
const flat = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\d]+/gu, ' ').trim();

export function createShelf(get: Get = u => fetch(u, { signal: AbortSignal.timeout(20_000) }), now = Date.now) {
  let index: Promise<{ row: Row; t: string; s: string }[]> | null = null, at = 0; const files = new Map<string, Promise<string | null>>();
  const text = async (u: string) => { const r = await get(u); if (r.status === 404) return null; if (!r.ok) throw new Error('The style library did not answer. Try again in a moment.'); return r.text(); };
  const keep = (u: string) => { let p = files.get(u); if (!p) { p = text(u); p.catch(() => files.delete(u)); files.set(u, p); if (files.size > 400) files.delete(files.keys().next().value!); } return p; };
  const rows = () => { if (!index || now() - at > DAY) { at = now(); const was = index; index = text('https://www.zotero.org/styles-files/styles.json').then(t => (JSON.parse(t ?? '[]') as Row[]).filter(r => /^[a-z0-9-]+$/.test(r.name)).map(row => ({ row, t: flat(row.title), s: flat(row.titleShort ?? '') }))).catch(e => { index = was; at = was ? now() - DAY + 600_000 : 0; if (was) return was; throw e; }); } return index; };
  return {
    async find(q: string, most = 12): Promise<StyleCard[]> {
      const w = flat(q.slice(0, 120)), ws = w.split(' ').filter(Boolean); if (!ws.length) return []; const score = (x: { row: Row; t: string; s: string }) => (x.t === w || x.s === w ? 0 : x.t.startsWith(`${w} `) ? 1 : x.t.startsWith(w) ? 2 : x.t.includes(` ${w}`) ? 3 : 4) + (x.row.dependent ? 0.2 : 0) + x.t.length / 1000;
      return (await rows()).filter(x => ws.every(v => ` ${x.t} ${x.s}`.includes(` ${v}`))).sort((a, b) => score(a) - score(b)).slice(0, most).map(({ row: r }) => ({ id: r.name, title: r.title, how: r.categories?.format === 'note' ? 'notes' : /^(numeric|label)$/.test(r.categories?.format ?? '') ? 'numbers' : 'names', ...(r.categories?.fields?.[0] ? { field: r.categories.fields[0].replace(/_/g, ' ') } : {}) }));
    },
    async file(id: string): Promise<StyleFile | null> {
      if (!/^[a-z0-9-]{1,160}$/.test(id)) return null; let xml = await keep(`${RAW}/styles/master/${id}.csl`), lang: string | undefined; const own = xml ?? await keep(`${RAW}/styles/master/dependent/${id}.csl`); if (!own) return null;
      const title = /<title>([^<]+)<\/title>/.exec(own)?.[1].replace(/&amp;/g, '&') ?? id, langOf = (x: string) => /<style\b[^>]*\bdefault-locale="([A-Za-z-]{2,10})"/.exec(x)?.[1]; lang = langOf(own);
      if (!xml) { const link = [...own.matchAll(/<link\b[^>]*>/g)].map(m => m[0]).find(l => /rel="independent-parent"/.test(l)), up = link && /href="[^"]*\/([a-z0-9-]+)"/.exec(link)?.[1]; xml = up ? await keep(`${RAW}/styles/master/${up}.csl`) : null; if (!xml) return null; lang ??= langOf(xml); }
      const full = lang && (lang.includes('-') ? lang : LANG[lang]), locale = (l: string) => keep(`${RAW}/locales/master/locales-${l}.xml`), en = await locale('en-US'), its = full && full !== 'en-US' ? await locale(full) : null;
      return { id, title, xml, locales: [en, its].filter((x): x is string => !!x), ...(lang ? { lang } : {}) };
    },
  };
}
