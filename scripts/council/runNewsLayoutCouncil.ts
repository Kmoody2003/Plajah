// runNewsLayoutCouncil — the Design/Art Council directs, then critiques, the four news-outlet publication layouts
// (services/tela/designs/publications/newsDesk.ts): news-tech-daily, news-broadsheet, news-feature, news-buyers-guide.
//
// Two modes:
//   direct   (default) one QUICK deliberation per layout → docs/tela/publications/council/news-<id>.json
//   critique           a vision pass: every PNG in .tela-proofs/news/<id>/ is shown to the council's critic, which scores
//                      the page against its brief and the hard rules → docs/tela/publications/council/news-<id>.critique-r<N>.json
//
// Cloud lane only (Gemini by default, COUNCIL_LANE=claude for Claude) — never the local GPU lane. Free-tier pacing:
// one queue spaced COUNCIL_PACE_MS apart; a daily-quota error switches to COUNCIL_GEMINI_FALLBACK (gemini-3.5-flash-lite).
// Resumable: a layout whose direction JSON exists with status DONE is skipped.
//
// Run:
//   node node_modules/tsx/dist/cli.mjs scripts/council/runNewsLayoutCouncil.ts [layoutId…]
//   node node_modules/tsx/dist/cli.mjs scripts/council/runNewsLayoutCouncil.ts critique --round=1 [layoutId…]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createCouncil, type CouncilStore } from '../../services/council/councilRoutes';
import type { CouncilBrief } from '../../services/council/councilTypes';

// .env.local lives in the main checkout; a worktree reads it from there.
for (const f of ['.env.local', '.env', path.join('..', '..', '..', '.env.local')]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(line); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, ''); }
}

const OUT = path.join('docs', 'tela', 'publications', 'council');
const PROOFS = path.join('.tela-proofs', 'news');
const PROFILES = path.join('docs', 'ambo', 'council', 'profiles');
mkdirSync(OUT, { recursive: true });

const mem = new Map<string, Record<string, any>>();
const store: CouncilStore = {
  get: async (p) => {
    if (mem.has(p)) return mem.get(p)!;
    const d = /^council_directors\/([A-Z_]+)$/.exec(p);
    const f = d && path.join(PROFILES, `${d[1]}.json`);
    return f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  },
  set: async (p, obj) => { mem.set(p, obj); return true; },
  list: async () => [],
};

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
// A free-tier key allows ~5 requests a minute: every call waits its turn, COUNCIL_PACE_MS apart (0 on a paid key).
const PACE = Number(process.env.COUNCIL_PACE_MS ?? 13500);
let gate: Promise<void> = Promise.resolve();
function paced(): Promise<void> { const turn = gate; gate = gate.then(() => sleep(PACE)).then(() => undefined); return turn; }

let model = process.env.COUNCIL_GEMINI_MODEL || 'gemini-3.5-flash';
const FALLBACK = process.env.COUNCIL_GEMINI_FALLBACK || 'gemini-3.5-flash-lite';
type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
async function gemini(system: string, parts: Part[], maxTokens: number, temperature = 0.9): Promise<string> {
  await paced();
  const { GoogleGenAI } = await import('@google/genai');
  const genai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '' });
  for (let attempt = 0; ; attempt++) {
    try {
      const r: any = await genai.models.generateContent({ model, contents: [{ role: 'user', parts }], config: { systemInstruction: system, temperature, maxOutputTokens: Math.max(4096, maxTokens * 4), httpOptions: { timeout: 120000 } } });
      return r?.text || '';
    } catch (e: any) {
      const msg = String(e?.message || e);
      if (/PerDay|daily/i.test(msg) && model !== FALLBACK) { console.log(`[council] daily quota on ${model}; falling back to ${FALLBACK}`); model = FALLBACK; continue; }
      if (!/429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|fetch failed|ECONNRESET|timeout/i.test(msg) || attempt >= 4) throw e;
      await sleep(20000 * (attempt + 1));
    }
  }
}
async function claude(system: string, parts: Part[], maxTokens: number, temperature = 0.9): Promise<string> {
  const content = parts.map(p => 'text' in p ? { type: 'text', text: p.text } : { type: 'image', source: { type: 'base64', media_type: p.inlineData.mimeType, data: p.inlineData.data } });
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY || '', 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.COUNCIL_CLAUDE_MODEL || 'claude-sonnet-4-6', max_tokens: Math.max(4096, maxTokens), temperature, system, messages: [{ role: 'user', content }] }),
  });
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error?.message || `Claude ${r.status}`);
  return (data?.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n');
}
const lane = (system: string, parts: Part[], maxTokens = 1200, temperature = 0.9) => (process.env.COUNCIL_LANE === 'claude' ? claude : gemini)(system, parts, maxTokens, temperature);

// ── The brief ────────────────────────────────────────────────────────────────
const FONTS = 'Sans: inter, dmSans, workSans, manrope, karla, archivo, epilogue, lexend, spaceGrotesk, outfit, sora, bricolage, chakra. Serif text: ebGaramond, libreBaskerville, lora, crimson, spectral, merriweather, alegreya, cardo. Display serif: playfair, fraunces, dmSerif, bodoni, instrumentSerif, gloock, yeseva, abril, tenor, italiana, cormorant. Slab: robotoSlab, zilla, bitter. Condensed: archivoBlack, bebas, anton, oswald, leagueGothic, bigShoulders, sixCaps, staatliches, unbounded, syne. Mono: jetbrains, ibmPlexMono, spaceMono, dmMono. Blackletter (nameplates only): unifraktur.';
const PAGE_TYPES = 'Page types the system knows: ARTICLE HEADER, REVIEW VERDICT, BODY PAGE, END PAGE, FRONT PAGE, INSIDE PAGE, OPINION PAGE, BACK PAGE, FEATURE OPENER, SIDEBAR, PHOTO ESSAY, GUIDE COVER, RANKED PICKS, COMPARISON TABLE, DEAL ROUNDUP.';
const COMMON: string[] = [
  'Surface: a Plajah Tutto Edition — an outlet’s article rendered as a designed page. Pages are vector object stacks (rects, rules, paths, text boxes, image wells); every object is editable and labelled. No photographs are baked in: image wells are tonal fields with a small typographic hint.',
  'Fonts available (FontKeys — use only these): ' + FONTS + ' Two or three families per layout.',
  PAGE_TYPES,
  'Live binding: the opener page carries EXACTLY ONE of each slot — HEADLINE (article title), DECK (subtitle), KICKER (section), BYLINE (author), DATELINE (published date), LABEL (read time) — plus one HERO image well. Review and guide pages mark PRICE, SKU and SPEC consistently so a product feed can bind to them.',
  'Screen law (1080 px wide pages): body 17–19 px is too big for this system; keep body 12.5–13 px at 1080 for parity with print proofs, headlines ≥ 56 px, touch targets ≥ 44 px tall. Print law (816 × 1056, US Letter at 96 px/in): body 10.5–12 px, captions 8.5–10 px, headline ≥ 40 px, nothing vital within 24 px of the trim, contrast ≥ 4.5:1.',
  'Decided Plajah rules: (1) any synthetic voice or avatar (an AI-read audio version, an AI news presenter) carries a visible “AI voice” / “AI presenter” label; (2) a breaking-news strip is shown only as editor-confirmed (“Confirmed by the desk · time”); (3) outlets sell memberships directly — a membership panel names the tier and monthly price and says the money goes to the outlet; (4) outlets own media: “Watch on [Outlet] TV”, podcast “Listen” slots and playlists are first-class blocks, not ads; (5) affiliate links are disclosed in plain words next to the price.',
  'Give production-ready specifics: palette as hex (paper, ink, accent, secondary, any muted tone), the exact FontKeys, sizes in px, the grid (columns, gutter, margins), the masthead/nameplate treatment, and the ONE detail that makes this layout recognisable at thumbnail size.',
  'No placeholder language (no lorem, “your story”, “add image”, “placeholder”). Sample copy must be plausible tech/news copy about invented products and places.',
];

interface Layout { id: string; name: string; pages: string[]; size: string; brief: Omit<CouncilBrief, 'constraints'> }
export const LAYOUTS: Layout[] = [
  { id: 'news-tech-daily', name: 'Tech Daily', size: 'ARTICLE, screen 1080 px wide (1080 × 1500)', pages: ['ARTICLE HEADER', 'REVIEW VERDICT', 'BODY PAGE', 'END PAGE'],
    brief: { ask: 'Direct a fast, confident tech-news article system in the tradition of the big independent tech sites: an ARTICLE HEADER (hero, kicker, headline, deck, byline/dateline), a REVIEW VERDICT (big score, pros/cons, spec table, price and where to buy, affiliate disclosure), a BODY PAGE (columns, pull quote, a “Watch on [Outlet] TV” media slot) and an END PAGE (related stories, newsletter sign-up and a membership panel).', domain: 'independent technology journalism run on Plajah', audience: 'readers on phones and laptops who skim the verdict first', feeling: 'electric, opinionated, crisp — a site with a point of view, never a spec dump' } },
  { id: 'news-broadsheet', name: 'The Broadsheet', size: 'ARTICLE, print US Letter 816 × 1056', pages: ['FRONT PAGE', 'INSIDE PAGE', 'OPINION PAGE', 'BACK PAGE'],
    brief: { ask: 'Direct a printed daily newspaper system: a FRONT PAGE (nameplate, a lead story with hero photo, two secondary stories, an index rail and a headline ticker strip), an INSIDE PAGE with a “continued from A1” jump, an OPINION PAGE (editorial, columns, letters) and a BACK PAGE (weather, briefs, corrections, membership).', domain: 'a city daily printed and read as a PDF edition', audience: 'subscribers who read the whole front page and the jump', feeling: 'authoritative, dense but ordered, civic — the paper of record' } },
  { id: 'news-feature', name: 'Longform Feature', size: 'MAGAZINE, print 816 × 1056', pages: ['FEATURE OPENER', 'BODY PAGE', 'SIDEBAR', 'PHOTO ESSAY', 'END PAGE'],
    brief: { ask: 'Direct a magazine-grade longform feature: a FEATURE OPENER that is a poster, a BODY PAGE with pull quote and captioned figure, a SIDEBAR page for data and explainer, a PHOTO ESSAY of numbered plates, and an END PAGE with the writer’s bio and a podcast/listen slot (with the AI-voice label rule).', domain: 'narrative reporting published by a Plajah outlet', audience: 'readers who settle in for twenty minutes', feeling: 'hushed, cinematic, deliberate — the page slows you down' } },
  { id: 'news-buyers-guide', name: 'Buyer’s Guide', size: 'CATALOG, print 816 × 1056', pages: ['GUIDE COVER', 'RANKED PICKS', 'COMPARISON TABLE', 'DEAL ROUNDUP'],
    brief: { ask: 'Direct a tested-products buyer’s guide: a GUIDE COVER, RANKED PICKS (product cards with rank, PRICE, SKU, SPEC lines and a “Best for” tag), a COMPARISON TABLE and a DEAL ROUNDUP (price drops with was/now and dates checked). Affiliate disclosure is visible and honest.', domain: 'service journalism — reviews editors recommending what to buy', audience: 'shoppers deciding in one sitting', feeling: 'trustworthy, tidy, useful — a lab notebook with taste' } },
];

// ── Direct ───────────────────────────────────────────────────────────────────
async function direct(only: string[]) {
  const council = createCouncil({ authMiddleware: null, apiLimiter: null, firestoreAuthHeaders: async () => ({}), store, model: (s: string, u: string, m?: number) => lane(s, [{ text: u }], m) } as any);
  const depth = process.env.DEPTH === 'FULL' ? 'FULL' : 'QUICK';
  for (const l of LAYOUTS) {
    if (only.length && !only.includes(l.id)) continue;
    const file = path.join(OUT, `${l.id}.json`);
    if (existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).status === 'DONE') { console.log(`[council] ${l.id}: already directed, skipping`); continue; }
    const brief: CouncilBrief = { ...l.brief, surface: `Tutto Edition layout "${l.name}" — ${l.size}; pages ${l.pages.join(', ')}`, constraints: COMMON, references: ['Plajah Tutto publication system (pubKit typeset/table/pill/meter, magazineKit flow/pullQuote/sidebar/adSlot)', 'docs/NEWSROOM_OUTLET_STACK_SPEC.md — outlets, memberships, Outlet TV/podcast slots'] };
    const t0 = Date.now();
    try {
      const d = await council.deliberate('news-layouts', brief, { depth });
      writeFileSync(file, JSON.stringify({ layout: l.id, name: l.name, model, ...d }, null, 2));
      console.log(`[council] ${l.id}: ${d.status} in ${Math.round((Date.now() - t0) / 1000)}s · ${d.proposals.length} proposals · lead ${d.synthesis?.lead} / counterpoint ${d.synthesis?.counterpoint}${d.error ? ` · ${d.error}` : ''}`);
    } catch (e: any) { console.log(`[council] ${l.id}: FAILED ${e?.message || e}`); }
  }
}

// ── Critique (vision lane) ───────────────────────────────────────────────────
const CRITIC = `You are the critic seat of Plajah's Design/Art Council: a senior art director who has run newspaper, magazine and web design desks. You are shown ONE rendered page of a template and its brief. Image wells are intentionally empty tonal fields with a small hint (that is correct, not a flaw). Judge the page as a finished template: hierarchy, grid discipline, type pairing, legibility at size, whitespace, overlaps or collisions, text clipping, contrast, whether the page type's required parts are present, and whether it fulfils the decided Plajah rules. Reply with ONLY a JSON object: {"score": 0-100, "blocking": ["…"], "notes": ["…"], "strength": "…"}. "blocking" lists only defects a creative director would refuse to ship (collisions, clipped or overlapping text, unreadable contrast, a required part missing, a broken rule); keep it empty when there are none. "notes" are non-blocking refinements (max 4). Be specific: name the element and where it is.`;
function parseJson(s: string): any { const m = s.match(/\{[\s\S]*\}/); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } }
async function critique(only: string[], round: number) {
  const all: Record<string, any> = {};
  for (const l of LAYOUTS) {
    if (only.length && !only.includes(l.id)) continue;
    const dir = path.join(PROOFS, l.id);
    if (!existsSync(dir)) { console.log(`[critique] ${l.id}: no proofs in ${dir} — run scripts/tela/newsLayoutProofs.ts first`); continue; }
    const files = readdirSync(dir).filter(f => f.endsWith('.png')).sort();
    const pages: any[] = [];
    for (const f of files) {
      const pageType = f.replace(/^\d+-/, '').replace(/\.png$/, '').replace(/-/g, ' ').toUpperCase();
      const img = readFileSync(path.join(dir, f)).toString('base64');
      const prompt = `Layout: ${l.name} (${l.id}) — ${l.size}. Page: ${pageType}.\nBrief: ${l.brief.ask}\nFeeling: ${l.brief.feeling}. Audience: ${l.brief.audience}.\nHard rules:\n- ${COMMON.slice(3).join('\n- ')}`;
      let r: any = null;
      for (let t = 0; t < 2 && !r; t++) r = parseJson(await lane(CRITIC, [{ text: prompt }, { inlineData: { mimeType: 'image/png', data: img } }], 900, 0.3));
      const rec = { page: f, pageType, score: Number(r?.score ?? 0), blocking: r?.blocking || [], notes: r?.notes || [], strength: r?.strength || '' };
      pages.push(rec);
      console.log(`[critique r${round}] ${l.id} ${f}: ${rec.score}${rec.blocking.length ? ` · BLOCKING ${rec.blocking.length}: ${rec.blocking.join(' | ')}` : ''}`);
    }
    const avg = pages.length ? Math.round(pages.reduce((a, p) => a + p.score, 0) / pages.length) : 0;
    all[l.id] = { round, model, average: avg, blocking: pages.reduce((a, p) => a + p.blocking.length, 0), pages };
    writeFileSync(path.join(OUT, `${l.id}.critique-r${round}.json`), JSON.stringify(all[l.id], null, 2));
  }
  console.log('\nSUMMARY ' + JSON.stringify(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { average: v.average, blocking: v.blocking }]))));
}

async function main() {
  const args = process.argv.slice(2);
  const round = Number((args.find(a => a.startsWith('--round=')) || '--round=1').slice(8));
  const ids = args.filter(a => !a.startsWith('--') && a !== 'critique' && a !== 'direct');
  if (args[0] === 'critique') await critique(ids, round); else await direct(ids);
}
main().catch(e => { console.error(e); process.exit(1); });
