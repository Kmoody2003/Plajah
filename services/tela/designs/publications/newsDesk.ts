// newsDesk — the four news-outlet layouts for Tutto Editions (Newsroom outlet spec, Workstream A):
//
//   news-tech-daily    ARTICLE  1080×1500 screen  — header · review verdict · body (+ Outlet TV) · end (newsletter + membership)
//   news-broadsheet    ARTICLE   816×1056 print   — front page · inside jump · opinion · back page
//   news-feature       MAGAZINE  816×1056 print   — feature opener · body · sidebar · photo essay · end (bio + podcast)
//   news-buyers-guide  CATALOG   816×1056 print   — guide cover · ranked picks · comparison table · deal roundup
//
// Directed by the Design/Art Council (scripts/council/runNewsLayoutCouncil.ts → docs/tela/publications/council/news-*.json)
// and critiqued page by page against rendered proofs. Each layout has its own VOICE (type pairing, grid, margins,
// masthead treatment) so no two share geometry.
//
// Binding contract (services/journalist/articleTela.ts): every OPENER page carries exactly one HEADLINE, DECK, LABEL,
// KICKER, BYLINE and DATELINE text and one HERO image well. Everything else on an opener uses other roles (CAPTION,
// COVER_LINE, LOGO, FOLIO, ORNAMENT) so the bridge never fills the wrong box. Review and guide pages mark PRICE, SKU
// and SPEC consistently so a product feed can bind to them.
//
// Plajah rules drawn into the pages: synthetic voices/presenters are labelled "AI voice"/"AI presenter"; breaking
// strips read "Confirmed by the desk"; membership panels name the tier and price and say the money goes to the outlet;
// Outlet TV, podcast and playlist slots are first-class blocks; affiliate links are disclosed next to the price.
import type { TelaVectorObject } from '../../../../types';
import type { DesignLesson } from '../types';
import type { PublicationDesigner, PublicationCtx } from './types';
import type { FontKey } from '../../telaFonts';
import { rect, circle, hr, vr, path, below, mix, alpha, type Role } from '../../templateKit';
import * as orn from '../../ornaments';
import { typeset, table, pill, meter, productCard, type Block, type Box } from './pubKit';
import { text as magText, barChart, sparkBars, sidebar, adSlot, BL } from './magazineKit';

/** magazineKit text, plus Bricolage Grotesque, which the node estimator under-measures by ~8% at display weights. */
const T: typeof magText = (x, y, w, value, o) => o.font === 'bricolage' && o.wrap !== false ? magText(x, y, w / 1.08, value, o) : magText(x, y, w, value, o);

type Obj = TelaVectorObject;
const obj = (...parts: Array<Obj | Obj[]>): Obj[] => parts.flat();

/** Image well. Its hint is a CAPTION (never a LABEL) so an opener keeps exactly one LABEL slot. */
function well(x: number, y: number, w: number, h: number, o: { shade: string; hint?: string; ink?: string; hero?: boolean; label?: string; rx?: number; frame?: string }): Obj[] {
  const out: Obj[] = [rect(x, y, w, h, o.shade, { rx: o.rx ?? 0, stroke: o.frame, strokeWidth: o.frame ? 1 : 0, label: o.label ?? (o.hero ? 'Hero image' : 'Image well'), role: o.hero ? 'HERO' : 'IMAGE_SLOT' })];
  // A well that runs into the bleed keeps its hint inside the trim.
  const ix = Math.max(0, x), iw = w - 2 * (ix - x), iy = Math.max(0, y), ih = h - (iy - y);
  if (o.hint && Math.min(w, h) > 56) out.push(T(ix + 10, iy + ih / 2 - 6, iw - 20, o.hint, { size: 9, font: 'inter', weight: 700, color: o.ink ?? 'rgba(20,16,24,.55)', align: 'center', tracking: .14, transform: 'uppercase', wrap: false, label: 'Image slot hint', role: 'CAPTION' }));
  return out;
}
/** Play button: disc + triangle. */
const play = (cx: number, cy: number, r: number, disc: string, tri: string): Obj[] => [circle(cx, cy, r, disc, { label: 'Play button', role: 'ORNAMENT' }), path(cx - r * .32, cy - r * .42, r * .8, r * .84, 'M0 0 L100 50 L0 100 Z', tri, { label: 'Play glyph', role: 'ORNAMENT' })];
/** Small framed tag (AI voice, Confirmed). Role CAPTION by default so openers stay clean. */
function tag(x: number, y: number, value: string, o: { fill: string; color: string; font: FontKey; size?: number; stroke?: string; role?: Role; h?: number }): { objs: Obj[]; right: number } {
  const size = o.size ?? 10, h = o.h ?? size + 10, w = Math.ceil(value.length * size * .68) + 16;
  return { objs: [rect(x, y, w, h, o.fill, { rx: 3, stroke: o.stroke, strokeWidth: o.stroke ? 1 : 0, label: 'Tag', role: 'ORNAMENT' }), T(x, y + (h - size) / 2 - 1, w, value, { size, font: o.font, weight: 700, color: o.color, align: 'center', tracking: .08, transform: 'uppercase', wrap: false, label: 'Tag label', role: o.role ?? 'CAPTION' })], right: x + w };
}
/** Button with a 44 px+ touch target; label role CAPTION. */
const btn = (x: number, y: number, w: number, h: number, value: string, o: { fill: string; color: string; font: FontKey; size?: number; rx?: number; stroke?: string }): Obj[] =>
  [rect(x, y, w, h, o.fill, { rx: o.rx ?? 6, stroke: o.stroke, strokeWidth: o.stroke ? 1.5 : 0, label: 'Button', role: 'ORNAMENT' }), T(x, y + (h - (o.size ?? 14)) / 2 - 1, w, value, { size: o.size ?? 14, font: o.font, weight: 700, color: o.color, align: 'center', wrap: false, label: 'Button label', role: 'CAPTION' })];

// ═════════════════════════════════════════════════════════════════════════════
// 1 · news-tech-daily — Voltline (screen 1080×1500; electric violet on warm white, grotesque + mono)
// ═════════════════════════════════════════════════════════════════════════════
const TECH_BODY: Block[] = [
  'Every laptop launch promises that this is the one that finally feels instant. The Halden Slate 14 is the first in a long time that actually does. Lift the lid and it is awake before the hinge stops moving; close it on a train and open it three days later and the battery has dropped by four percent.',
  { t: 'A chip that never asks for a fan', size: 20, font: 'instrumentSerif', weight: 400, before: 14, after: 8, keepNext: true },
  'Halden designed the M3 chip inside around one idea: never get hot enough to need a fan. In a week of writing, browsing, video calls and light photo editing, the bottom of the case never passed body temperature. Push it with a long export and it slows down gently rather than roaring, finishing a ten-minute 4K render about eighteen percent behind the fastest fan-cooled rivals.',
  'For most people that trade is invisible. For anyone who edits long video every day, it is the reason to look elsewhere, and it is the only serious caveat in this review.',
  { t: 'The screen is the star', size: 20, font: 'instrumentSerif', weight: 400, before: 14, after: 8, keepNext: true },
  'The 14-inch matte panel runs at 120 Hz and reaches 600 nits outdoors. The etched glass kills reflections without the grainy sparkle older matte screens had, and text looks printed. It is the best laptop screen we have used in daylight, by a margin.',
  'Speakers are full and clear for the size; the webcam is a sharp 1080p with sensible exposure; the keyboard has short, firm travel that took a day to like and a week to love.',
  { t: 'Twenty-one hours, measured', size: 20, font: 'instrumentSerif', weight: 400, before: 14, after: 8, keepNext: true },
  'Our standard battery test loops web pages and video at 200 nits until the machine shuts down. The Slate lasted twenty-one hours and twelve minutes, the longest result we have recorded for a laptop under three pounds. In daily use that meant charging twice a week.',
  'Halden ships a 65-watt charger in the box and the Slate charges from any USB-C phone brick, slowly but reliably, which matters more on the road than the headline number.',
  { t: 'Ports, and the catch', size: 20, font: 'instrumentSerif', weight: 400, before: 14, after: 8, keepNext: true },
  'Two USB-C ports and a headphone jack are all you get. Both ports carry power and video, and either can drive a 6K monitor, but anyone who lives on SD cards and HDMI will need a small dock. Halden sells one for $49; we used a cheaper one without trouble.',
  'The bigger catch is the base model. Eight gigabytes of memory was fine in 2023. In 2026, with a browser full of tabs and a video call running, it is the difference between instant and almost. Spend the extra $200 on sixteen gigabytes; it is the single best upgrade on the order page.',
  { t: 'Price and the rivals', size: 20, font: 'instrumentSerif', weight: 400, before: 14, after: 8, keepNext: true },
  'At $1,299 as tested, the Slate costs about the same as its closest rivals from Pixelbook and Corvid. Both are faster at sustained work and both have fans you will hear. Neither matches this screen outdoors, and neither came within five hours of this battery result.',
];
const TECH_END: Block[] = [
  'So who should buy it? Almost anyone who writes, studies, codes or travels. The Slate 14 is quiet, fast where it counts and so efficient that battery anxiety simply goes away. If your work lives in a video timeline, wait for the Pro model next spring. Everyone else can stop waiting.',
];

/** The header page's intro box. Fixed, so the body page can continue the story exactly where the header leaves off. */
// Work Sans renders ~8% wider than the node measurer reads, so the column is set narrower than its slot.
const TECH_INTRO = { x: 72, y: 1232, w: 590, h: 172 };
const TECH_ST = { size: 13, font: 'workSans' as FontKey, color: '#0E0E12', leading: 1.62 };

const techDaily: PublicationDesigner = (ctx) => {
  const { W, H, paper, ink, accent, secondary, pageType, pageIndex, seed } = ctx;
  const M = 72, R = W - M, CW = W - 2 * M, soft = mix(ink, .26), hair = alpha(ink, .16), tint = mix(paper, -.035);
  const HEAD: FontKey = 'instrumentSerif', UI: FontKey = 'bricolage', BODY: FontKey = 'workSans', MONO: FontKey = 'dmMono';
  const G = rect(0, 0, W, H, paper, { role: 'GROUND', label: 'Page ground' });
  const nav = (): Obj[] => obj(
    rect(0, 0, W, 64, ink, { label: 'Site bar', role: 'ORNAMENT' }),
    T(M, 13, 200, 'voltline', { size: 31, font: UI, weight: 800, color: paper, tracking: -.02, wrap: false, label: 'Wordmark', role: 'LOGO' }),
    ...['News', 'Reviews', 'Science', 'Culture', 'TV', 'Podcasts'].map((n, i) => T(M + 226 + i * 84, 23, 80, n, { size: 14, font: BODY, weight: 600, color: alpha(paper, .86), wrap: false, label: 'Section link', role: 'CAPTION' })),
    ...btn(R - 186, 10, 186, 44, 'Become a member', { fill: accent, color: '#FFFFFF', font: BODY, size: 14, rx: 22 }),
  );
  const pager = (n: number): Obj[] => obj(hr(M, H - 64, CW, hair, 1, { label: 'Foot rule' }), T(M, H - 46, 500, 'Voltline  ·  Reviews  ·  Published on Plajah', { size: 12, font: BODY, color: soft, wrap: false, label: 'Site foot', role: 'FOLIO' }), T(R - 120, H - 46, 120, `${n} / 4`, { size: 12, font: MONO, weight: 700, color: ink, align: 'right', wrap: false, label: 'Page indicator', role: 'FOLIO' }));

  switch (pageType) {
    case 'ARTICLE HEADER': {
      const kick = obj(rect(M, 117, 12, 12, accent, { label: 'Kicker mark', role: 'ORNAMENT' }), T(M + 22, 112, 600, 'Reviews  /  Laptops', { size: 15, font: MONO, weight: 700, color: accent, tracking: .08, transform: 'uppercase', wrap: false, label: 'Kicker', role: 'KICKER' }));
      const head = T(M, 146, 910, 'The Halden Slate 14 is the first thin laptop that never makes you wait', { size: 72, font: HEAD, weight: 400, color: ink, leading: .98, tracking: -.02, label: 'Headline', role: 'HEADLINE' });
      const deck = T(M, below(head, 22), 780, 'A fanless chip, a 120 Hz matte screen and twenty-one hours of battery make this the easiest laptop to recommend this year, with one catch.', { size: 23, font: BODY, color: soft, leading: 1.38, label: 'Deck', role: 'DECK' });
      const by = below(deck, 30);
      const listen = tag(R - 214, by + 30, 'AI voice', { fill: mix(secondary, .78), color: ink, font: MONO, size: 10 });
      const byline = obj(hr(M, by, CW, hair, 1, { label: 'Byline rule' }), circle(M + 24, by + 46, 24, mix(accent, .62), { label: 'Author portrait', role: 'IMAGE_SLOT' }),
        T(M + 62, by + 24, 360, 'By Priya Raman', { size: 16, font: BODY, weight: 700, color: ink, wrap: false, label: 'Byline', role: 'BYLINE' }),
        T(M + 62, by + 48, 210, 'Dec. 9, 2026, 7:30 a.m. ET', { size: 13, font: BODY, color: soft, wrap: false, label: 'Dateline', role: 'DATELINE' }),
        circle(M + 282, by + 56, 2, soft, { label: 'Separator dot', role: 'ORNAMENT' }),
        T(M + 294, by + 48, 160, '11 min read', { size: 13, font: BODY, color: soft, wrap: false, label: 'Read time', role: 'LABEL' }),
        rect(R - 352, by + 22, 222, 48, 'none', { stroke: ink, strokeWidth: 1.5, rx: 24, label: 'Listen control', role: 'ORNAMENT' }), ...play(R - 326, by + 46, 13, ink, paper),
        T(R - 306, by + 37, 90, 'Listen', { size: 14, font: BODY, weight: 700, color: ink, wrap: false, label: 'Listen label', role: 'CAPTION' }), listen.objs,
        ...btn(R - 112, by + 22, 112, 48, 'Share', { fill: 'none', color: ink, font: BODY, size: 14, rx: 24, stroke: ink }),
        hr(M, by + 92, CW, hair, 1, { label: 'Byline rule' }));
      const hy = by + 116, hh = TECH_INTRO.y - 72 - hy;
      const hero = well(0, hy, W, hh, { shade: mix(paper, -.1), hint: 'Hero photograph · 16:9 crop, full width', hero: true });
      const cap = obj(T(M, hy + hh + 12, 700, 'The Slate 14 in graphite. The etched matte glass is the best outdoor screen we have tested.', { size: 13, font: BODY, color: soft, label: 'Caption', role: 'CAPTION' }), T(R - 220, hy + hh + 12, 220, 'Photo: Voltline Lab', { size: 11, font: MONO, color: soft, align: 'right', tracking: .06, wrap: false, label: 'Photo credit', role: 'CREDIT' }));
      const iy = TECH_INTRO.y;
      const intro = typeset(TECH_BODY, [TECH_INTRO], { ...TECH_ST, color: ink });
      const jump = obj(rect(760, iy, R - 760, H - 96 - iy, tint, { rx: 12, label: 'Jump list panel', role: 'SIDEBAR' }), T(780, iy + 16, 200, 'In this review', { size: 13, font: MONO, weight: 700, color: accent, tracking: .06, transform: 'uppercase', wrap: false, label: 'Jump list title', role: 'CAPTION' }),
        ...['The verdict', 'Chip and heat', 'The screen', 'Battery, measured', 'Who should buy it'].flatMap((s, i) => [T(780, iy + 46 + i * 26, 24, String(i + 1), { size: 14, font: MONO, weight: 700, color: accent, wrap: false, label: 'Jump number', role: 'CAPTION' }), T(806, iy + 46 + i * 26, 190, s, { size: 14, font: BODY, weight: 600, color: ink, wrap: false, label: 'Jump link', role: 'CAPTION' })]));
      return obj(G, nav(), kick, head, deck, byline, hero, cap, intro.objs, jump, pager(1));
    }
    case 'REVIEW VERDICT': {
      const top = obj(T(M, 100, 400, 'The verdict', { size: 15, font: MONO, weight: 700, color: accent, tracking: .08, transform: 'uppercase', wrap: false, label: 'Section label', role: 'LABEL' }), hr(M, 126, CW, ink, 2, { label: 'Section rule' }));
      const score = obj(rect(M, 150, 340, 340, ink, { rx: 18, label: 'Score panel', role: 'ORNAMENT' }),
        T(M + 26, 168, 220, '9', { size: 232, font: HEAD, weight: 400, color: paper, leading: 1, wrap: false, label: 'Score', role: 'ORNAMENT' }),
        T(M + 176, 372, 140, '/10', { size: 48, font: HEAD, weight: 400, color: alpha(paper, .7), wrap: false, label: 'Score scale', role: 'ORNAMENT' }),
        T(M + 28, 444, 280, 'Voltline score', { size: 14, font: MONO, weight: 700, color: mix(accent, .55), tracking: .06, transform: 'uppercase', wrap: false, label: 'Score label', role: 'CAPTION' }),
        ...btn(M, 506, 340, 52, 'Voltline Recommended', { fill: accent, color: '#FFFFFF', font: UI, size: 18, rx: 12 }));
      const rx = 460, rw = R - rx;
      const name = T(rx, 148, rw, 'Halden Slate 14 (M3, 2026)', { size: 46, font: HEAD, weight: 400, color: ink, leading: 1.02, tracking: -.02, label: 'Product name', role: 'HEADLINE' });
      const verdict = T(rx, below(name, 12), rw, 'Buy it if you want a laptop that disappears into your day. Skip it if you edit long 4K video for a living.', { size: 20, font: BODY, color: ink, leading: 1.4, label: 'Verdict line', role: 'DECK' });
      const sku = T(rx, below(verdict, 12), rw, 'Model HS14-M3  ·  16 GB  ·  512 GB  ·  Graphite', { size: 13, font: MONO, color: soft, wrap: false, label: 'Model line', role: 'SKU' });
      const py = below(sku, 22);
      const shops: Array<[string, string, string]> = [['Halden Store', '$1,299', 'Buy'], ['Northgate Electronics', '$1,249', 'Buy']];
      const buy = obj(rect(rx, py, rw, 148, tint, { rx: 12, label: 'Where to buy panel', role: 'SIDEBAR' }), ...shops.flatMap(([s, p, b], i) => [T(rx + 20, py + 24 + i * 62, 240, s, { size: 16, font: BODY, weight: 600, color: ink, wrap: false, label: 'Retailer', role: 'BODY' }), T(rx + 280, py + 18 + i * 62, 120, p, { size: 26, font: UI, weight: 800, color: ink, wrap: false, label: 'Price', role: 'PRICE' }), ...btn(R - 126, py + 12 + i * 62, 106, 48, b, { fill: ink, color: paper, font: BODY, size: 14, rx: 22 })]), hr(rx + 20, py + 72, rw - 40, hair, 1, { label: 'Row rule' }));
      const disc = T(rx, py + 160, rw, 'Prices checked Dec. 9, 2026, 9:00 a.m. ET. Voltline may earn a commission when you buy through these links. Commissions never change a score: this review was finished before any retailer was contacted.', { size: 12, font: BODY, color: soft, leading: 1.45, label: 'Affiliate disclosure', role: 'CAPTION' });
      const pcY = 600, half = (CW - 36) / 2;
      const pros = obj(T(M, pcY, half, 'The good', { size: 22, font: UI, weight: 800, color: ink, wrap: false, label: 'Pros title', role: 'LABEL' }), rect(M, pcY + 34, half, 4, accent, { label: 'Pros bar', role: 'RULE' }),
        typeset(['Silent: no fan, never hot on the lap', 'Best daylight screen we have tested', 'Twenty-one hours in our battery loop', 'Charges from any USB-C brick'].map(t => ({ t, marker: { t: '+', dx: -24, size: 18, font: UI, weight: 800, color: accent, dy: -3 }, after: 8 })), [{ x: M + 24, y: pcY + 54, w: half - 24, h: 190 }], { size: 14, font: BODY, color: ink, leading: 1.45 }).objs,
        T(M + half + 36, pcY, half, 'The bad', { size: 22, font: UI, weight: 800, color: ink, wrap: false, label: 'Cons title', role: 'LABEL' }), rect(M + half + 36, pcY + 34, half, 4, secondary, { label: 'Cons bar', role: 'RULE' }),
        typeset(['Long 4K exports run 18% slower than fan-cooled rivals', 'Only two USB-C ports', 'The 8 GB base model is too tight for 2026'].map(t => ({ t, marker: { t: '−', dx: -24, size: 18, font: UI, weight: 800, color: mix(secondary, -.25), dy: -3 }, after: 8 })), [{ x: M + half + 60, y: pcY + 54, w: half - 24, h: 190 }], { size: 14, font: BODY, color: ink, leading: 1.45 }).objs);
      const sy = 820;
      const subs: Array<[string, number]> = [['Design', 9], ['Screen', 10], ['Performance', 8], ['Battery', 10], ['Value', 7]];
      const meters = obj(T(M, sy, half, 'How it scored', { size: 13, font: MONO, weight: 700, color: accent, tracking: .06, transform: 'uppercase', wrap: false, label: 'Sub-score title', role: 'LABEL' }),
        ...subs.flatMap(([k, v], i) => [T(M, sy + 36 + i * 52, 160, k, { size: 15, font: BODY, weight: 600, color: ink, wrap: false, label: 'Sub-score name', role: 'BODY' }), ...meter(M + 150, sy + 42 + i * 52, half - 210, 10, v, 10, i === 3 ? accent : ink, alpha(ink, .1)), T(M + half - 44, sy + 32 + i * 52, 44, String(v), { size: 20, font: UI, weight: 800, color: ink, align: 'right', wrap: false, label: 'Sub-score value', role: 'BODY' })]));
      const spec = table(M + half + 36, sy + 26, [{ w: 150, font: MONO, size: 12, color: soft }, { w: half - 150, font: BODY, size: 14, weight: 600, role: 'SPEC' }],
        [['Display', '14.2 in, 120 Hz matte'], ['Chip', 'Halden M3, 10-core'], ['Memory', '16 GB'], ['Storage', '512 GB'], ['Battery', '21 h 12 min (our test)'], ['Weight', '2.7 lb / 1.22 kg'], ['Ports', '2 × USB-C, headphone']],
        { size: 14, font: BODY, color: ink, rule: hair, pad: 8, head: ['Spec', 'As tested'], headFont: MONO, headSize: 11, headColor: soft, headRule: ink, label: 'Spec table', role: 'SPEC' });
      const ay = 1150, aw = (CW - 48) / 3;
      const alts: Array<[string, string, string, string]> = [['Pixelbook Air 2', 'PBA2-13', 'Faster, louder, $100 more', '$1,399'], ['Corvid Lite 14', 'CVL-14R', 'Cheaper, dimmer screen', '$999'], ['Halden Slate 16', 'HS16-M3', 'Same chip, bigger canvas', '$1,599']];
      const also = obj(T(M, ay, 400, 'Also consider', { size: 13, font: MONO, weight: 700, color: accent, tracking: .06, transform: 'uppercase', wrap: false, label: 'Alternatives title', role: 'LABEL' }), hr(M, ay + 24, CW, ink, 2, { label: 'Alternatives rule' }),
        ...alts.flatMap(([n, k, d, p], i) => { const x = M + i * (aw + 24), y = ay + 44; return [rect(x, y, aw, 150, tint, { rx: 12, label: 'Alternative card', role: 'SIDEBAR' }), T(x + 18, y + 16, aw - 36, n, { size: 19, font: UI, weight: 700, color: ink, wrap: false, label: 'Alternative name', role: 'BODY' }), T(x + 18, y + 44, aw - 36, k, { size: 11, font: MONO, color: soft, wrap: false, label: 'Alternative model', role: 'SKU' }), T(x + 18, y + 66, aw - 36, d, { size: 14, font: BODY, color: ink, wrap: false, label: 'Alternative note', role: 'BODY' }), T(x + 18, y + 100, 140, p, { size: 24, font: UI, weight: 800, color: ink, wrap: false, label: 'Price', role: 'PRICE' })]; }));
      return obj(G, nav(), top, score, name, verdict, sku, buy, disc, pros, meters, spec.objs, also, pager(2));
    }
    case 'BODY PAGE': {
      const mx = M, mw = 600, rx = 720, rw = R - rx;
      const runner = obj(T(M, 86, 600, 'Halden Slate 14 review', { size: 13, font: MONO, weight: 700, color: soft, tracking: .06, transform: 'uppercase', wrap: false, label: 'Story slug', role: 'RUNNING_HEAD' }), hr(M, 110, CW, hair, 1, { label: 'Slug rule' }));
      const pq = { y: 690 };
      const rest = typeset(TECH_BODY, [TECH_INTRO], { ...TECH_ST, color: ink }).rest;
      const body = typeset(rest, [{ x: mx, y: 136, w: mw - 48, h: pq.y - 150 }, { x: mx, y: pq.y + 168, w: mw - 48, h: 1172 - pq.y - 168 }], { ...TECH_ST, color: ink });
      const quote = obj(rect(mx, pq.y, 8, 128, accent, { label: 'Pull quote bar', role: 'RULE' }), T(mx + 32, pq.y + 6, mw - 32, '“It is the best laptop screen we have used in daylight, by a margin.”', { size: 34, font: HEAD, weight: 700, color: ink, leading: 1.12, tracking: -.015, label: 'Pull quote', role: 'PULLQUOTE' }), T(mx + 32, pq.y + 104, 400, 'Priya Raman, on the matte panel', { size: 12, font: MONO, color: soft, tracking: .06, transform: 'uppercase', wrap: false, label: 'Quote attribution', role: 'CREDIT' }));
      const fig = obj(well(mx, 1184, mw, 180, { shade: mix(paper, -.09), hint: 'Battery chart or lab photograph' }), T(mx, 1374, mw, 'Our battery loop: web pages and video at 200 nits until shutdown.', { size: 12, font: BODY, color: soft, label: 'Figure caption', role: 'CAPTION' }));
      const tv = obj(T(rx, 136, rw, 'Voltline TV', { size: 13, font: MONO, weight: 700, color: accent, tracking: .06, transform: 'uppercase', wrap: false, label: 'Media slot label', role: 'LABEL' }),
        well(rx, 162, rw, 162, { shade: mix(ink, .12), hint: '', label: 'Outlet TV video slot' }), ...play(rx + rw / 2, 243, 26, accent, '#FFFFFF'),
        T(rx + 12, 296, 80, '8:14', { size: 12, font: MONO, weight: 700, color: '#FFFFFF', wrap: false, label: 'Duration', role: 'CAPTION' }),
        T(rx, 336, rw, 'Inside Halden’s fanless lab', { size: 18, font: HEAD, weight: 700, color: ink, leading: 1.2, label: 'Video title', role: 'BODY' }),
        ...btn(rx, 372, rw, 44, 'Watch on Voltline TV', { fill: 'none', color: ink, font: BODY, size: 14, rx: 22, stroke: ink }));
      const wave = sparkBars(rx + 20, 520, rw - 40, 34, Array.from({ length: 32 }, (_, i) => { const r = orn.rng(seed + i)(); return .25 + r * .75; }), alpha(ink, .35), accent);
      const audio = obj(rect(rx, 446, rw, 186, tint, { rx: 14, label: 'Audio player panel', role: 'SIDEBAR' }), T(rx + 20, 464, 200, 'Listen to this review', { size: 15, font: BODY, weight: 700, color: ink, wrap: false, label: 'Audio title', role: 'BODY' }),
        tag(rx + 20, 490, 'AI voice', { fill: mix(secondary, .78), color: ink, font: MONO, size: 10 }).objs, T(rx + 106, 492, 120, '11 min', { size: 12, font: MONO, color: soft, wrap: false, label: 'Audio length', role: 'CAPTION' }), wave,
        T(rx + 20, 568, rw - 40, 'Synthetic narration, checked against the text by our editors.', { size: 12, font: BODY, color: soft, leading: 1.4, label: 'AI voice note', role: 'CAPTION' }));
      const rel = obj(T(rx, 668, rw, 'More reviews', { size: 13, font: MONO, weight: 700, color: accent, tracking: .06, transform: 'uppercase', wrap: false, label: 'Rail title', role: 'LABEL' }), hr(rx, 692, rw, ink, 2, { label: 'Rail rule' }),
        ...['Pixelbook Air 2 review: lovely, late, expensive', 'The best USB-C chargers for travel', 'Halden Slate 14 vs. its rivals, tested'].flatMap((t, i) => [...well(rx, 712 + i * 96, 96, 72, { shade: mix(paper, -.08), label: 'Related thumbnail' }), T(rx + 110, 712 + i * 96, rw - 110, t, { size: 15, font: HEAD, weight: 700, color: ink, leading: 1.22, label: 'Related title', role: 'BODY' })]));
      return obj(G, nav(), runner, body.objs, quote, fig, tv, audio, rel, pager(3));
    }
    default: { // END PAGE
      const end = typeset(TECH_END, [{ x: M, y: 110, w: 640, h: 200 }], { size: 13, font: BODY, color: ink, leading: 1.62 });
      const mark = rect(end.endX + 8, end.endY + 4, 11, 11, accent, { label: 'End mark', role: 'ORNAMENT' });
      let tx = M; const tags: Obj[] = [];
      for (const t of ['Laptops', 'Halden', 'Reviews', 'Battery life']) { const p = pill(tx, 250, t, { fill: tint, color: ink, font: MONO, size: 11, h: 30, tracking: .04 }); tags.push(...p.objs); tx = p.right + 10; }
      const author = obj(rect(720, 104, R - 720, 186, tint, { rx: 14, label: 'Author panel', role: 'SIDEBAR' }), circle(752, 140, 22, mix(accent, .62), { label: 'Author portrait', role: 'IMAGE_SLOT' }), T(786, 126, R - 806, 'Priya Raman', { size: 17, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Author name', role: 'BODY' }), T(786, 150, R - 806, 'Senior reviews editor', { size: 12, font: MONO, color: soft, wrap: false, label: 'Author title', role: 'CAPTION' }), T(740, 180, R - 760, 'Priya has tested more than 300 laptops and still carries the lightest one she can find.', { size: 13, font: BODY, color: ink, leading: 1.45, label: 'Author bio', role: 'BODY' }));
      const ky = 330, cw = (CW - 48) / 3;
      const keep = obj(T(M, ky, 400, 'Keep reading', { size: 26, font: HEAD, weight: 800, color: ink, wrap: false, label: 'Related title', role: 'LABEL' }), hr(M, ky + 42, CW, ink, 2, { label: 'Related rule' }),
        ...([['Reviews', 'Pixelbook Air 2 review: lovely, late and far too expensive'], ['Science', 'Why fanless chips finally caught up with laptops that roar'], ['Voltline TV', 'We left three laptops in a freezer for a week. Here is what happened']] as const).flatMap(([k, t], i) => { const x = M + i * (cw + 24); return [...well(x, ky + 64, cw, 186, { shade: mix(paper, -.09), label: 'Related image' }), T(x, ky + 266, cw, k, { size: 12, font: MONO, weight: 700, color: accent, tracking: .06, transform: 'uppercase', wrap: false, label: 'Related kicker', role: 'KICKER' }), T(x, ky + 288, cw, t, { size: 20, font: HEAD, weight: 700, color: ink, leading: 1.18, label: 'Related headline', role: 'BODY' })]; }));
      const ny = 760;
      const news = obj(rect(M, ny, CW, 196, ink, { rx: 18, label: 'Newsletter panel', role: 'SIDEBAR' }), T(M + 36, ny + 32, 460, 'The Voltline Daily', { size: 32, font: HEAD, weight: 800, color: paper, wrap: false, label: 'Newsletter name', role: 'BODY' }), T(M + 36, ny + 80, 420, 'The five tech stories that matter, in your inbox at 7 a.m. Free, and easy to leave.', { size: 13, font: BODY, color: alpha(paper, .82), leading: 1.45, label: 'Newsletter pitch', role: 'BODY' }),
        rect(M + 500, ny + 74, 250, 52, paper, { rx: 26, label: 'Email field', role: 'ORNAMENT' }), T(M + 524, ny + 91, 200, 'Email address', { size: 14, font: BODY, color: soft, wrap: false, label: 'Email field hint', role: 'CAPTION' }), ...btn(M + 762, ny + 74, 138, 52, 'Sign up', { fill: accent, color: '#FFFFFF', font: BODY, size: 15, rx: 26 }));
      const my = 990, tw = (CW - 72 - 24) / 2;
      const tiers: Array<[string, string, string]> = [['Reader', '$6 / month', 'Every story and review, no paywall, plus the members-only weekly letter.'], ['Insider', '$12 / month', 'Everything in Reader, Voltline TV in full, early reviews and a monthly live Q&A with the desk.']];
      const member = obj(rect(M, my, CW, 380, 'none', { stroke: accent, strokeWidth: 2, rx: 18, label: 'Membership panel', role: 'SIDEBAR' }), T(M + 36, my + 30, 400, 'Membership', { size: 13, font: MONO, weight: 700, color: accent, tracking: .06, transform: 'uppercase', wrap: false, label: 'Membership kicker', role: 'KICKER' }), T(M + 36, my + 54, 700, 'Keep Voltline independent', { size: 34, font: HEAD, weight: 800, color: ink, wrap: false, label: 'Membership headline', role: 'BODY' }),
        ...tiers.flatMap(([n, p, d], i) => { const x = M + 36 + i * (tw + 24), y = my + 116; return [rect(x, y, tw, 196, i ? mix(accent, .9) : tint, { rx: 14, label: 'Tier card', role: 'SIDEBAR' }), T(x + 22, y + 20, tw - 44, n, { size: 20, font: HEAD, weight: 800, color: ink, wrap: false, label: 'Tier name', role: 'BODY' }), T(x + 22, y + 48, tw - 44, p, { size: 26, font: HEAD, weight: 800, color: accent, wrap: false, label: 'Tier price', role: 'PRICE' }), T(x + 22, y + 88, tw - 170, d, { size: 13, font: BODY, color: ink, leading: 1.45, label: 'Tier perks', role: 'BODY' }), ...btn(x + tw - 134, y + 130, 112, 44, 'Join', { fill: i ? accent : ink, color: '#FFFFFF', font: BODY, size: 15, rx: 22 })]; }),
        T(M + 36, my + 330, CW - 72, 'Paid directly to Voltline through Plajah. Cancel any time in two taps.', { size: 13, font: BODY, color: soft, wrap: false, label: 'Membership terms', role: 'CAPTION' }));
      return obj(G, nav(), end.objs, mark, tags, author, keep, news, member, pager(4));
    }
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// 2 · news-broadsheet — The Lakeshore Ledger (Letter print; six narrow columns, blackletter nameplate, red rule)
// ═════════════════════════════════════════════════════════════════════════════
const LEDGER_LEAD = 'The City Council voted 7 to 2 on Tuesday night to bury the riverfront freeway, ending a forty-year argument over the six-lane trench that cut the east side off from the water. The $1.2 billion plan replaces the ramps with a boulevard, a park and four blocks of land the city says it will sell for housing. Opponents warned that the plan pays for concrete first and neighbors last, and that the housing money depends on a state grant that has not been approved. Supporters, who packed the chamber past midnight, said the city had waited long enough. “My grandmother watched them dig this,” said Carla Mendes, who lives two blocks from the trench. “I would like to watch them fill it.” Construction is scheduled to begin in the spring of 2028 and to take six years.';
const LEDGER_JUMP = 'The vote followed three hours of public comment, most of it from residents of the blocks closest to the trench. Several asked the council to guarantee that the land freed by the project would be sold first to the families who lost homes when the freeway was built in 1964. Council President Ruth Adeyemi said the city would write that preference into the sale terms, but stopped short of a guarantee.\nThe state transportation department will pay roughly two thirds of the cost. The city’s share, about $410 million, will come from a bond the council approved last year and from the sale of the freed land. Budget analysts told the council that the sale estimates assume the housing market of 2025, not today’s.\nThe two members who voted no, Darnell Price and Irene Kowalski, both said they supported removing the freeway but not this plan. “We are being asked to buy the park now and hope the homes come later,” Price said. Kowalski asked for an independent review of the traffic study, which predicts that the boulevard will carry 38,000 cars a day without new congestion.\nFor businesses along Water Street, the six years of construction are the more urgent question. The plan sets aside $14 million for a relief fund, and the city has promised that at least one lane in each direction will stay open. Owners who spoke on Tuesday said they had heard similar promises during the bridge repairs of 2019.\nThe first public design workshop is scheduled for Jan. 14 at the Eastside Library. The full plan, the traffic study and the council vote are posted on the city’s website.\n\nSome residents said they would believe it when they saw it. “They told my father this would be temporary,” said Walter Hughes, 81, who has lived on Antietam Street since before the trench was dug. “I am going to the workshop. I am bringing his letters.”';

const broadsheet: PublicationDesigner = (ctx) => {
  const { W, H, paper, ink, accent, secondary, pageType } = ctx;
  const M = 36, CW = W - 2 * M, GUT = 12, CWID = (CW - GUT * 5) / 6, cx = (i: number) => M + i * (CWID + GUT), spanW = (a: number, b: number) => cx(b) + CWID - cx(a);
  const soft = mix(ink, .35), hair = alpha(ink, .3);
  const NAME: FontKey = 'unifraktur', HEAD: FontKey = 'playfair', BODY: FontKey = 'ebGaramond', CAPS: FontKey = 'oswald', META: FontKey = 'jetbrains';
  const G = rect(0, 0, W, H, paper, { role: 'GROUND', label: 'Newsprint ground' });
  const bodySt = { size: 11, font: BODY, color: ink, leading: 1.3 } as const;
  const runHead = (pg: string, section: string): Obj[] => obj(
    T(M, 26, 60, pg, { size: 20, font: CAPS, weight: 600, color: ink, wrap: false, label: 'Page number', role: 'FOLIO' }),
    T(M + 120, 32, CW - 240, 'The Lakeshore Ledger  ·  Wednesday, December 9, 2026', { size: 9, font: CAPS, weight: 500, color: ink, align: 'center', tracking: .14, transform: 'uppercase', wrap: false, label: 'Running head', role: 'RUNNING_HEAD' }),
    T(W - M - 120, 32, 120, section, { size: 9, font: CAPS, weight: 600, color: accent, align: 'right', tracking: .18, transform: 'uppercase', wrap: false, label: 'Section name', role: 'RUNNING_HEAD' }),
    hr(M, 56, CW, ink, 2, { label: 'Head rule' }), hr(M, 59.5, CW, ink, .6, { label: 'Head rule' }));
  const colRules = (from: number, to: number, y0: number, y1: number): Obj[] => Array.from({ length: to - from }, (_, i) => vr(cx(from + i) + CWID + GUT / 2, y0, y1 - y0, hair, .5, { label: 'Column rule' }));

  switch (pageType) {
    case 'FRONT PAGE': {
      const ears = obj(rect(M, 22, 128, 54, 'none', { stroke: ink, strokeWidth: .75, label: 'Weather ear', role: 'ORNAMENT' }), T(M + 8, 28, 112, 'Today', { size: 8.5, font: CAPS, weight: 600, color: accent, tracking: .16, transform: 'uppercase', wrap: false, label: 'Ear title', role: 'CAPTION' }), T(M + 8, 42, 112, '38° / 29°, flurries late. Weather, A14', { size: 9, font: BODY, color: ink, leading: 1.25, label: 'Weather ear text', role: 'CAPTION' }),
        rect(W - M - 128, 22, 128, 54, 'none', { stroke: ink, strokeWidth: .75, label: 'Edition ear', role: 'ORNAMENT' }), T(W - M - 120, 28, 112, 'Home edition', { size: 8.5, font: CAPS, weight: 600, color: accent, tracking: .16, transform: 'uppercase', wrap: false, label: 'Ear title', role: 'CAPTION' }), T(W - M - 120, 42, 112, 'Members read every edition on Plajah', { size: 9, font: BODY, color: ink, leading: 1.25, label: 'Edition ear text', role: 'CAPTION' }));
      const plate = T(M + 136, 18, CW - 272, 'The Lakeshore Ledger', { size: 46, font: NAME, color: ink, align: 'center', wrap: false, label: 'Nameplate', role: 'LOGO' });
      const folio = obj(hr(M, 88, CW, ink, 2.2, { label: 'Folio rule' }), hr(M, 91.5, CW, ink, .6, { label: 'Folio rule' }),
        T(M, 98, 200, 'Vol. CXII · No. 284', { size: 8, font: META, weight: 500, color: ink, tracking: .14, transform: 'uppercase', wrap: false, label: 'Volume line', role: 'FOLIO' }),
        T(M + 200, 97, CW - 400, 'Wednesday, December 9, 2026', { size: 8.5, font: CAPS, weight: 500, color: ink, align: 'center', tracking: .14, transform: 'uppercase', wrap: false, label: 'Edition date', role: 'FOLIO' }),
        T(W - M - 200, 98, 200, '$2.00', { size: 8, font: META, weight: 500, color: ink, align: 'right', tracking: .1, transform: 'uppercase', wrap: false, label: 'Price and web', role: 'FOLIO' }),
        hr(M, 112, CW, ink, .6, { label: 'Folio rule' }), hr(M, 115.5, CW, ink, 2.2, { label: 'Folio rule' }));
      const tick = obj(rect(M, 124, CW, 22, ink, { label: 'Ticker strip', role: 'ORNAMENT' }), rect(M, 124, 196, 22, accent, { label: 'Confirmed block', role: 'ORNAMENT' }),
        T(M + 8, 130, 184, 'Confirmed by the desk · 6:42 a.m.', { size: 8.5, font: CAPS, weight: 600, color: '#FFFFFF', tracking: .1, transform: 'uppercase', wrap: false, label: 'Breaking confirmation', role: 'COVER_LINE' }),
        T(M + 206, 129, CW - 214, 'Port strike talks resume at noon  ·  Lions sign Okafor through 2029  ·  Snow emergency lifted', { size: 9.5, font: BODY, weight: 600, color: paper, wrap: false, label: 'Ticker headlines', role: 'COVER_LINE' }));
      const top = 162;
      const idx: Array<[string, string, string]> = [['Metro', 'A3', 'Water Street owners brace for six years of work'], ['Business', 'B1', 'Port strike: what a deal would mean for prices'], ['Opinion', 'A10', 'The freeway vote was right. Now pay the neighbors'], ['Arts', 'C1', 'The symphony’s first season in the old depot'], ['Sports', 'D1', 'Okafor’s new deal, by the numbers'], ['Puzzles', 'C6', 'Crossword, Spelling Bee, chess']];
      const rail = obj(T(M, top, CWID, 'Inside', { size: 11, font: CAPS, weight: 600, color: accent, tracking: .2, transform: 'uppercase', wrap: false, label: 'Index title', role: 'CAPTION' }), hr(M, top + 18, CWID, ink, 1.4, { label: 'Index rule' }),
        ...idx.flatMap(([s, p, t], i) => { const y = top + 28 + i * 84; return [T(M, y, 80, s, { size: 12, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Index section', role: 'CAPTION' }), T(M + CWID - 34, y + 1, 34, p, { size: 10, font: CAPS, weight: 600, color: accent, align: 'right', wrap: false, label: 'Index page', role: 'CAPTION' }), T(M, y + 18, CWID, t, { size: 9.5, font: BODY, italic: true, color: ink, leading: 1.3, label: 'Index teaser', role: 'CAPTION' }), hr(M, y + 74, CWID, hair, .5, { label: 'Index divider' })]; }),
        rect(M, top + 532, CWID, 166, mix(paper, -.05), { label: 'Member box', role: 'SIDEBAR' }), T(M + 8, top + 542, CWID - 16, 'Members', { size: 11, font: CAPS, weight: 600, color: accent, tracking: .2, transform: 'uppercase', wrap: false, label: 'Member box title', role: 'CAPTION' }), T(M + 8, top + 560, CWID - 16, 'The Ledger is funded by its readers: $9 a month, paid directly to the newsroom. Join from any page of this edition.', { size: 9.5, font: BODY, color: ink, leading: 1.3, label: 'Member box text', role: 'CAPTION' }));
      const lx = cx(1), lw = spanW(1, 5);
      const kick = T(lx, top, 300, 'City Hall', { size: 11, font: CAPS, weight: 600, color: accent, tracking: .2, transform: 'uppercase', wrap: false, label: 'Kicker', role: 'KICKER' });
      const head = T(lx, top + 18, lw, 'Council votes to bury the riverfront freeway', { size: 42, font: HEAD, weight: 800, color: ink, leading: 1.02, tracking: -.01, label: 'Headline', role: 'HEADLINE' });
      const deck = T(lx, below(head, 8), lw - 40, 'A 7–2 vote ends a forty-year fight over the trench and promises a park where the ramps stand. Neighbors say the money for housing is still missing.', { size: 15, font: BODY, italic: true, color: ink, leading: 1.3, label: 'Deck', role: 'DECK' });
      const by = below(deck, 8);
      const byl = obj(T(lx, by, 300, 'By Marcus Webb and Lena Okafor', { size: 10, font: CAPS, weight: 500, color: ink, tracking: .1, transform: 'uppercase', wrap: false, label: 'Byline', role: 'BYLINE' }), T(lx + lw - 160, by, 160, 'A1  ·  9 min read', { size: 10, font: CAPS, weight: 500, color: soft, tracking: .1, transform: 'uppercase', align: 'right', wrap: false, label: 'Read time', role: 'LABEL' }), hr(lx, by + 20, lw, ink, .75, { label: 'Byline rule' }));
      const hy = by + 32, hw = spanW(1, 3), hh = 248;
      const hero = obj(well(lx, hy, hw, hh, { shade: mix(paper, -.12), hint: 'Lead photograph', hero: true }), T(lx, hy + hh + 6, hw, 'Residents filled the council chamber past midnight on Tuesday. The trench, right, was dug in 1964.', { size: 9, font: BODY, italic: true, color: ink, leading: 1.3, label: 'Caption', role: 'CAPTION' }), T(lx, hy + hh + 32, hw, 'Lena Okafor / The Ledger', { size: 7.5, font: CAPS, color: soft, tracking: .12, transform: 'uppercase', wrap: false, label: 'Photo credit', role: 'CREDIT' }));
      const sx = cx(4), sw = spanW(4, 5);
      const secA = obj(T(sx, hy, sw, 'Business', { size: 10, font: CAPS, weight: 600, color: accent, tracking: .2, transform: 'uppercase', wrap: false, label: 'Secondary kicker', role: 'CAPTION' }), T(sx, hy + 16, sw, 'Port strike talks resume as shelves thin', { size: 22, font: HEAD, weight: 700, color: ink, leading: 1.08, label: 'Secondary headline', role: 'COVER_LINE' }),
        typeset(['Negotiators for the dockworkers’ union and the port authority will meet at noon, the first talks in nine days. Grocers say produce deliveries are running two days late and some cold-storage warehouses are near capacity.', 'The union is asking for a 14 percent raise over three years and limits on automated cranes. The authority has offered 9 percent.'], [{ x: sx, y: hy + 92, w: CWID, h: 196 }, { x: cx(5), y: hy + 92, w: CWID, h: 196 }], bodySt).objs,
        T(sx, hy + 296, sw, 'Strike, continued on B1 ›', { size: 9, font: CAPS, weight: 600, color: accent, tracking: .08, transform: 'uppercase', wrap: false, label: 'Jump line', role: 'CAPTION' }));
      const ly = hy + hh + 56, lb = 864;
      const dl = T(lx, ly, hw, 'LAKESHORE, Dec. 8 —', { size: 10.5, font: BODY, weight: 700, color: ink, wrap: false, label: 'Dateline', role: 'DATELINE' });
      const lead = typeset([LEDGER_LEAD], [{ x: lx, y: ly + 16, w: CWID, h: lb - ly - 16 }, { x: cx(2), y: ly, w: CWID, h: lb - ly }, { x: cx(3), y: ly, w: CWID, h: lb - ly - 18 }], bodySt);
      const jump = T(cx(3), lb - 14, CWID, 'Freeway, A6 ›', { size: 9, font: CAPS, weight: 600, color: accent, tracking: .08, transform: 'uppercase', wrap: false, label: 'Jump line', role: 'CAPTION' });
      const sbHead = T(sx, hy + 348, sw, 'Okafor signs on through 2029', { size: 19, font: HEAD, weight: 700, italic: true, color: ink, leading: 1.1, label: 'Secondary headline', role: 'COVER_LINE' });
      const sb = obj(hr(sx, hy + 322, sw, ink, 1.2, { label: 'Story divider' }), T(sx, hy + 332, sw, 'Sports', { size: 10, font: CAPS, weight: 600, color: accent, tracking: .2, transform: 'uppercase', wrap: false, label: 'Secondary kicker', role: 'CAPTION' }), sbHead,
        typeset(['The Lions locked up their best pass rusher with a four-year extension worth a reported $92 million, the richest deal in team history.', 'Okafor, 27, led the league with 16 sacks last season.'], [{ x: sx, y: below(sbHead, 8), w: CWID, h: lb - below(sbHead, 8) }, { x: cx(5), y: below(sbHead, 8), w: CWID, h: lb - below(sbHead, 8) }], bodySt).objs);
      const by2 = 878, bHead = T(cx(2), by2, spanW(2, 5), 'Snow emergency lifted; parking rules return', { size: 20, font: HEAD, weight: 700, color: ink, leading: 1.08, label: 'Brief headline', role: 'COVER_LINE' }), bb = below(bHead, 6), bh = H - 52 - bb;
      const bottom = obj(hr(M, by2 - 8, CW, ink, 1.4, { label: 'Fold rule' }), ...well(cx(1), by2, CWID, H - 58 - by2, { shade: mix(paper, -.1), label: 'Brief photo' }), bHead,
        typeset(['Plows cleared all primary routes by 4 a.m. Odd-even parking on residential streets resumes at 6 a.m. Thursday.', 'Towed vehicles can be collected without a fee until Friday at the Mack Avenue lot, which is open around the clock.', 'Trash pickup delayed by the storm will run one day late through Saturday.'], [{ x: cx(2), y: bb, w: CWID, h: bh }, { x: cx(3), y: bb, w: CWID, h: bh }, { x: cx(4), y: bb, w: CWID, h: bh }, { x: cx(5), y: bb, w: CWID, h: bh }], bodySt).objs,
        hr(M, H - 44, CW, ink, .6, { label: 'Foot rule' }), T(M, H - 36, CW, 'Printed and published on Plajah  ·  Corrections, A2  ·  Letters to the editor, A10', { size: 8.5, font: CAPS, color: soft, tracking: .1, transform: 'uppercase', wrap: false, label: 'Foot line', role: 'FOLIO' }));
      return obj(G, ears, plate, folio, tick, rail, vr(cx(0) + CWID + GUT / 2, top, 860 - top, hair, .5, { label: 'Rail rule' }), kick, head, deck, byl, hero, secA, vr(cx(3) + CWID + GUT / 2, hy, lb - hy, hair, .5, { label: 'Column rule' }), dl, lead.objs, jump, sb, colRules(1, 3, ly, lb), bottom);
    }
    case 'INSIDE PAGE': {
      const jt = 76;
      const head = obj(T(M, jt, 300, 'Continued from A1', { size: 10, font: CAPS, weight: 600, color: accent, tracking: .2, transform: 'uppercase', wrap: false, label: 'Jump label', role: 'LABEL' }),
        T(M, jt + 16, CW, 'Freeway: A vote that ends a forty-year fight', { size: 32, font: HEAD, weight: 800, color: ink, leading: 1.05, label: 'Jump headline', role: 'HEADLINE' }), hr(M, jt + 62, CW, ink, .75, { label: 'Jump rule' }));
      const y0 = jt + 76, yb = 770, px = cx(2), pw = spanW(2, 5);
      const ph = obj(well(px, y0, pw, 250, { shade: mix(paper, -.12), hint: 'Photograph · 4 columns' }), T(px, y0 + 256, pw, 'The trench at Water Street at dawn on Wednesday. The plan replaces the ramps with a boulevard and a park.', { size: 9, font: BODY, italic: true, color: ink, leading: 1.3, label: 'Caption', role: 'CAPTION' }), T(px, y0 + 282, pw, 'Marcus Webb / The Ledger', { size: 7.5, font: META, color: soft, tracking: .06, transform: 'uppercase', wrap: false, label: 'Photo credit', role: 'CREDIT' }));
      const qy = y0 + 306;
      const quote = obj(hr(px, qy, spanW(2, 3), accent, 2, { label: 'Pull quote rule' }), T(px, qy + 10, spanW(2, 3), '“We are being asked to buy the park now and hope the homes come later.”', { size: 17, font: HEAD, italic: true, weight: 600, color: ink, leading: 1.18, label: 'Pull quote', role: 'PULLQUOTE' }), T(px, qy + 106, spanW(2, 3), 'Councilman Darnell Price', { size: 8.5, font: CAPS, color: accent, tracking: .12, transform: 'uppercase', wrap: false, label: 'Quote attribution', role: 'CREDIT' }));
      const nums = sidebar(cx(4), qy, spanW(4, 5), 'By the numbers', ['$1.2 billion total cost', '$410 million city share', '38,000 cars a day predicted', '6 years of construction', '1964, the year the trench was dug'], { fill: mix(paper, -.05), titleFont: CAPS, titleColor: accent, bodyFont: BODY, bodyColor: ink, size: 10.5, lead: 14, pad: 10, rule: ink, tracking: .14 });
      const nb = Math.max(...nums.map(o => o.y + o.h));
      const map = obj(well(cx(4), nb + 14, spanW(4, 5), yb - nb - 40, { shade: mix(paper, -.1), hint: 'Locator map' }), T(cx(4), yb - 20, spanW(4, 5), 'The trench runs 1.1 miles from Water Street to Mack.', { size: 9, font: BODY, italic: true, color: ink, wrap: false, label: 'Map caption', role: 'CAPTION' }));
      const by = qy + 132;
      const body = typeset(LEDGER_JUMP.split('\n\n'), [{ x: cx(0), y: y0, w: CWID, h: yb - y0 }, { x: cx(1), y: y0, w: CWID, h: yb - y0 }, { x: cx(2), y: by, w: CWID, h: yb - by }, { x: cx(3), y: by, w: CWID, h: yb - by }], bodySt);
      const ad = adSlot(M, 790, CW, 210, { fill: mix(paper, -.06), ink, accent: alpha(ink, .35), font: CAPS, spec: '6 col × 2.2 in  ·  Lakeshore local rate card', kind: 'Advertisement' });
      return obj(G, runHead('A6', 'Metro'), head, ph, quote, nums, map, body.objs, colRules(0, 1, y0, yb), colRules(1, 2, y0, yb), colRules(2, 3, by, yb), ad, hr(M, H - 40, CW, ink, .6, { label: 'Foot rule' }), T(M, H - 32, CW, 'The Lakeshore Ledger  ·  A6', { size: 8.5, font: CAPS, color: soft, tracking: .12, transform: 'uppercase', wrap: false, label: 'Folio', role: 'FOLIO' }));
    }
    case 'OPINION PAGE': {
      const top = 74;
      const title = obj(T(M, top - 4, 400, 'Opinion', { size: 48, font: HEAD, italic: true, weight: 700, color: ink, wrap: false, label: 'Page title', role: 'HEADLINE' }), T(W - M - 300, top + 26, 300, 'Editorials, columns and letters', { size: 10, font: CAPS, weight: 500, color: soft, align: 'right', tracking: .14, transform: 'uppercase', wrap: false, label: 'Page subtitle', role: 'CAPTION' }), hr(M, top + 54, CW, ink, 2, { label: 'Title rule' }), hr(M, top + 57.5, CW, ink, .6, { label: 'Title rule' }));
      const y0 = top + 74;
      const mast = obj(rect(M, y0, CWID, 360, mix(paper, -.05), { label: 'Editorial masthead box', role: 'SIDEBAR' }), T(M + 8, y0 + 10, CWID - 16, 'The Lakeshore\nLedger', { size: 15, font: NAME, color: ink, leading: 1.15, label: 'Masthead name', role: 'LOGO' }), T(M + 8, y0 + 52, CWID - 16, 'Founded 1891', { size: 8.5, font: CAPS, color: accent, tracking: .14, transform: 'uppercase', wrap: false, label: 'Founded line', role: 'CAPTION' }),
        ...[['Publisher', 'Dana Whitfield'], ['Editor', 'Samuel Ortiz'], ['Opinion editor', 'Grace Liu'], ['Managing editor', 'Theo Brandt']].flatMap(([k, v], i) => [T(M + 8, y0 + 76 + i * 38, CWID - 16, k, { size: 8.5, font: CAPS, color: soft, tracking: .12, transform: 'uppercase', wrap: false, label: 'Staff role', role: 'CAPTION' }), T(M + 8, y0 + 90 + i * 38, CWID - 16, v, { size: 10.5, font: BODY, weight: 600, color: ink, wrap: false, label: 'Staff name', role: 'BODY' })]),
        T(M + 8, y0 + 240, CWID - 16, 'An independent newspaper published on Plajah. Members fund the newsroom directly.', { size: 9, font: BODY, italic: true, color: ink, leading: 1.3, label: 'Masthead statement', role: 'CAPTION' }));
      const ex = cx(1), ew = spanW(1, 3);
      const ed = obj(T(ex, y0, ew, 'The Ledger’s view', { size: 10, font: CAPS, weight: 600, color: accent, tracking: .2, transform: 'uppercase', wrap: false, label: 'Editorial kicker', role: 'KICKER' }), T(ex, y0 + 16, ew, 'The freeway vote was right. Now pay the neighbors back.', { size: 26, font: HEAD, weight: 800, color: ink, leading: 1.06, label: 'Editorial headline', role: 'DECK' }),
        typeset(['For forty years the trench has done what it was built to do: move cars quickly past the east side, and keep the east side from the water. Tuesday’s vote to bury it was overdue, and the council deserves credit for holding its nerve through a long night.', 'But a park is not a promise kept. The families who lost homes in 1964, and their children who still live within sight of the ramps, were told this plan would bring housing they could afford. The plan as written sells the freed land at market prices and hopes for a state grant to close the gap.', 'The council can fix that before the first workshop in January. Write the right of first purchase into the sale terms. Set a floor for affordable units that does not depend on Lansing. And publish, every quarter, what has been spent and what has been built.', 'None of that slows the project down. All of it makes the promise checkable, which is the least a city owes the people it moved the last time it rebuilt the riverfront.'], [{ x: ex, y: y0 + 86, w: CWID, h: 420 }, { x: cx(2), y: y0 + 86, w: CWID, h: 420 }, { x: cx(3), y: y0 + 86, w: CWID, h: 420 }], bodySt).objs);
      const oped = (y: number, name: string, role: string, head: string, copy: string): Obj[] => obj(circle(cx(4) + 18, y + 18, 18, mix(secondary, .55), { label: 'Columnist portrait', role: 'IMAGE_SLOT' }), T(cx(4) + 44, y + 6, spanW(4, 5) - 44, name, { size: 11, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Columnist name', role: 'BYLINE' }), T(cx(4) + 44, y + 22, spanW(4, 5) - 44, role, { size: 8.5, font: CAPS, color: soft, tracking: .12, transform: 'uppercase', wrap: false, label: 'Columnist title', role: 'CAPTION' }),
        T(cx(4), y + 46, spanW(4, 5), head, { size: 17, font: HEAD, italic: true, weight: 600, color: ink, leading: 1.12, label: 'Column headline', role: 'COVER_LINE' }), typeset([copy], [{ x: cx(4), y: y + 96, w: spanW(4, 5), h: 150 }], bodySt).objs);
      const cols2 = obj(oped(y0, 'Ana Ferreira', 'Columnist', 'I drove that trench for thirty years. Bury it.', 'Every morning for three decades I took the ramp at Water Street and never once looked at the houses above it. That is what a trench is for: it lets you not look. The vote on Tuesday asks the rest of us to look, finally, at what we built.'), hr(cx(4), y0 + 262, spanW(4, 5), hair, .75, { label: 'Column divider' }), oped(y0 + 274, 'Rev. Isaiah Moore', 'Guest essay', 'Before the park, the homes.', 'My congregation has buried people who were promised, in 1964, that they would be moved somewhere better. Some of them waited thirty years. The council can make sure no one waits that long again.'));
      const ly = y0 + 520;
      const letters = obj(hr(M, ly - 12, CW, ink, 1.4, { label: 'Letters rule' }), T(M, ly, 300, 'Letters to the editor', { size: 20, font: HEAD, weight: 700, italic: true, color: ink, wrap: false, label: 'Letters title', role: 'COVER_LINE' }),
        ...[['Count the buses, too', 'The traffic study counts cars. It does not count the 9 and the 14, which carry more of my neighbors than any lane.', 'Joyce Tran, Eastside'], ['A park needs keepers', 'Who mows it? The plan has $14 million for businesses and nothing for maintenance after year six.', 'Ben Albright, Riverside'], ['Thank you, Ledger', 'Your map of who lost homes in 1964 was the first time I saw my grandfather’s street in print.', 'Maria Delgado, Lakeshore']].flatMap(([h, b, s], i) => { const x = cx(i * 2), w = spanW(i * 2, i * 2 + 1); const lt = T(x, ly + 56, w, b, { size: 11, font: BODY, color: ink, leading: 1.3, label: 'Letter text', role: 'BODY' }); return [T(x, ly + 36, w, h, { size: 13, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Letter headline', role: 'COVER_LINE' }), lt, T(x, below(lt, 6), w, s, { size: 9.5, font: BODY, italic: true, color: soft, wrap: false, label: 'Letter signature', role: 'CAPTION' })]; }));
      const cy0 = ly + 150;
      const cart = obj(well(M, cy0, spanW(0, 3), H - 60 - cy0, { shade: mix(paper, -.1), hint: 'Editorial cartoon' }), rect(cx(4), cy0, spanW(4, 5), H - 60 - cy0, 'none', { stroke: ink, strokeWidth: .75, label: 'Write to us box', role: 'SIDEBAR' }), T(cx(4) + 10, cy0 + 10, spanW(4, 5) - 20, 'Write to us', { size: 15, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Write to us title', role: 'COVER_LINE' }), T(cx(4) + 10, cy0 + 34, spanW(4, 5) - 20, 'Letters of 200 words or fewer to letters@lakeshoreledger.example. Include your name and neighborhood; we verify every letter before we print it.', { size: 10.5, font: BODY, color: ink, leading: 1.35, label: 'Write to us text', role: 'BODY' }));
      return obj(G, runHead('A10', 'Opinion'), title, mast, ed, vr(cx(3) + CWID + GUT / 2, y0, 500, hair, .5, { label: 'Column rule' }), colRules(1, 3, y0 + 86, y0 + 486), cols2, letters, cart, hr(M, H - 40, CW, ink, .6, { label: 'Foot rule' }), T(M, H - 32, CW, 'The Lakeshore Ledger  ·  A10', { size: 8.5, font: CAPS, color: soft, tracking: .12, transform: 'uppercase', wrap: false, label: 'Folio', role: 'FOLIO' }));
    }
    default: { // BACK PAGE
      const y0 = 76, ww = spanW(0, 2);
      const days: Array<[string, number, number, 'sun' | 'cloud' | 'snow']> = [['Thu', 35, 27, 'snow'], ['Fri', 33, 24, 'cloud'], ['Sat', 39, 30, 'sun'], ['Sun', 42, 33, 'sun'], ['Mon', 37, 28, 'cloud']];
      const icon = (x: number, y: number, k: string): Obj[] => k === 'sun' ? [circle(x, y, 9, accent, { label: 'Sun icon' })] : k === 'cloud' ? [circle(x - 5, y + 2, 7, alpha(ink, .45), { label: 'Cloud icon' }), circle(x + 5, y, 9, alpha(ink, .45), { label: 'Cloud icon' })] : [circle(x, y - 2, 8, alpha(ink, .35), { label: 'Snow cloud icon' }), ...[-6, 0, 6].map(d => circle(x + d, y + 11, 1.8, secondary, { label: 'Snowflake' }))];
      const weather = obj(T(M, y0, ww, 'Weather', { size: 28, font: HEAD, weight: 800, color: ink, wrap: false, label: 'Weather title', role: 'HEADLINE' }), hr(M, y0 + 40, ww, ink, 1.4, { label: 'Weather rule' }),
        T(M, y0 + 52, 140, '38°', { size: 72, font: HEAD, weight: 700, color: ink, wrap: false, leading: 1, label: 'Temperature', role: 'ORNAMENT' }), T(M + 150, y0 + 60, ww - 150, 'Flurries after dark, an inch at most. Wind northwest at 14 mph. Low 29°.', { size: 12, font: BODY, color: ink, leading: 1.35, label: 'Forecast text', role: 'BODY' }),
        ...days.flatMap(([d, hi, lo, k], i) => { const x = M + i * (ww / 5); return [T(x, y0 + 152, ww / 5, d, { size: 10, font: CAPS, weight: 600, color: soft, tracking: .14, transform: 'uppercase', align: 'center', wrap: false, label: 'Forecast day', role: 'CAPTION' }), ...icon(x + ww / 10, y0 + 186, k), T(x, y0 + 210, ww / 5, `${hi}° / ${lo}°`, { size: 11, font: BODY, weight: 600, color: ink, align: 'center', wrap: false, label: 'Forecast temperatures', role: 'CAPTION' })]; }),
        T(M, y0 + 236, ww, 'Sunrise 7:52 a.m.  ·  Sunset 5:02 p.m.  ·  Lake 41°', { size: 9, font: CAPS, color: soft, tracking: .1, transform: 'uppercase', wrap: false, label: 'Almanac line', role: 'CAPTION' }));
      const corrT = T(M + 10, y0 + 304, ww - 20, 'A Dec. 7 article misstated the year the Water Street bridge reopened. It was 2019, not 2018.\nA Dec. 8 caption misidentified a council aide. She is Monique Hart.\nThe Ledger corrects every error of fact: corrections@lakeshoreledger.example.', { size: 11, font: BODY, color: ink, leading: 1.3, label: 'Corrections text', role: 'BODY' });
      const corr = obj(rect(M, y0 + 270, ww, below(corrT, 12) - y0 - 270, 'none', { stroke: ink, strokeWidth: .75, label: 'Corrections box', role: 'SIDEBAR' }), T(M + 10, y0 + 280, ww - 20, 'Corrections', { size: 15, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Corrections title', role: 'COVER_LINE' }), corrT);
      const bx = cx(3), bw = spanW(3, 5);
      const briefs: Array<[string, string]> = [['Library hours extended', 'All eleven branches stay open until 9 p.m. through the holidays, the library board said.'], ['Bus route 14 detour', 'Buses skip Mack Avenue between Fourth and Ninth until Friday while crews repair a water main.'], ['Food bank needs drivers', 'Volunteers with a car can sign up for two-hour shifts on Saturday mornings at the Eastside depot.'], ['School board meets', 'The board takes up next year’s calendar on Monday at 6 p.m. Public comment opens at 5:30.'], ['Ice rink opens Saturday', 'The riverfront rink opens at 10 a.m. Skate rental is $6; children under 6 skate free.'], ['Recycling schedule', 'Holiday collection moves to Saturday for the weeks of Dec. 21 and Dec. 28.']];
      let ny = y0 + 52;
      const news = obj(T(bx, y0, bw, 'News in brief', { size: 28, font: HEAD, weight: 800, color: ink, wrap: false, label: 'Briefs title', role: 'COVER_LINE' }), hr(bx, y0 + 40, bw, ink, 1.4, { label: 'Briefs rule' }),
        ...briefs.flatMap(([h, b]) => { const hh = T(bx, ny, bw, h, { size: 13, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Brief headline', role: 'COVER_LINE' }); const bb = T(bx, ny + 20, bw, b, { size: 10.5, font: BODY, color: ink, leading: 1.38, label: 'Brief text', role: 'BODY' }); ny = below(bb, 14); return [hh, bb, hr(bx, ny - 7, bw, hair, .5, { label: 'Brief divider' })]; }));
      const ry = Math.max(ny, below(corrT, 12)) + 16;
      const tracks: Array<[string, string, string]> = [['1', 'The morning headlines', '4:12'], ['2', 'Council vote, explained', '6:40'], ['3', 'Port strike: the view from the docks', '5:05'], ['4', 'Weekend: what to do in the snow', '3:30']];
      const radio = obj(rect(M, ry, CW, 168, ink, { label: 'Ledger Radio band', role: 'SIDEBAR' }), T(M + 16, ry + 14, 300, 'Ledger Radio', { size: 22, font: HEAD, weight: 800, color: paper, wrap: false, label: 'Radio title', role: 'COVER_LINE' }), T(M + 16, ry + 44, 300, 'Morning Edition playlist  ·  19 min', { size: 10.5, font: BODY, color: alpha(paper, .8), wrap: false, label: 'Playlist line', role: 'CAPTION' }),
        ...play(M + 40, ry + 104, 20, accent, '#FFFFFF'), tag(M + 72, ry + 94, 'AI presenter', { fill: mix(secondary, .35), color: '#FFFFFF', font: CAPS, size: 9.5 }).objs,
        T(M + 16, ry + 132, 300, 'Read by Ledger Voice, a synthetic presenter, from stories edited by our desk.', { size: 9.5, font: BODY, italic: true, color: alpha(paper, .82), leading: 1.3, label: 'AI presenter note', role: 'CAPTION' }),
        ...tracks.flatMap(([n, t, d], i) => { const y = ry + 18 + i * 36; return [T(cx(3), y, 30, n, { size: 13, font: CAPS, weight: 600, color: accent, wrap: false, label: 'Track number', role: 'CAPTION' }), T(cx(3) + 30, y, bw - 90, t, { size: 12, font: BODY, weight: 600, color: paper, wrap: false, label: 'Track title', role: 'BODY' }), T(cx(3) + bw - 60, y, 60, d, { size: 11, font: CAPS, color: alpha(paper, .75), align: 'right', wrap: false, label: 'Track length', role: 'CAPTION' }), hr(cx(3), y + 26, bw, alpha(paper, .2), .6, { label: 'Track divider' })]; }));
      const my = ry + 196;
      const tiers: Array<[string, string, string]> = [['Digital', '$9 a month', 'Every story, the daily edition on Plajah and Ledger Radio.'], ['Digital + Sunday', '$15 a month', 'Everything in Digital, and the Sunday paper on your step.']];
      const mh = H - 64 - my, tx0 = cx(3), tw2 = (W - M - 16 - tx0 - 12) / 2;
      const perks = ['Every story, every edition', 'Ledger Radio, ad-free', 'Comment on the stories you read'].flatMap((t, i) => [rect(M + 18, my + 102 + i * 22, 7, 7, accent, { label: 'Perk bullet', role: 'ORNAMENT' }), T(M + 32, my + 97 + i * 22, 300, t, { size: 11, font: BODY, color: ink, wrap: false, label: 'Perk', role: 'BODY' })]);
      const member = obj(rect(M, my, CW, mh, 'none', { stroke: accent, strokeWidth: 2.5, label: 'Membership panel', role: 'SIDEBAR' }), perks, T(M + 18, my + 16, 400, 'Support local reporting', { size: 28, font: HEAD, weight: 800, color: ink, wrap: false, label: 'Membership headline', role: 'COVER_LINE' }), T(M + 18, my + 56, 330, 'The Ledger has covered Lakeshore since 1891. Membership pays for the reporters who sat through Tuesday’s vote.', { size: 11, font: BODY, color: ink, leading: 1.38, label: 'Membership pitch', role: 'BODY' }),
        ...tiers.flatMap(([n, p, d], i) => { const x = tx0 + i * (tw2 + 12), w = tw2; return [rect(x, my + 16, w, mh - 32, i ? mix(accent, .9) : mix(paper, -.05), { label: 'Tier card', role: 'SIDEBAR' }), T(x + 10, my + 30, w - 20, n, { size: 14, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Tier name', role: 'COVER_LINE' }), T(x + 10, my + 52, w - 20, p, { size: 20, font: HEAD, weight: 800, color: accent, wrap: false, label: 'Tier price', role: 'PRICE' }), T(x + 10, my + 84, w - 20, d, { size: 10.5, font: BODY, color: ink, leading: 1.35, label: 'Tier perks', role: 'BODY' }), ...btn(x + 10, my + mh - 70, w - 20, 44, 'Join', { fill: i ? accent : ink, color: '#FFFFFF', font: CAPS, size: 13, rx: 2 })]; }),
        T(M + 18, my + mh - 34, 330, 'Paid directly to the Ledger. Cancel in two taps.', { size: 10, font: BODY, italic: true, color: soft, wrap: false, label: 'Membership terms', role: 'CAPTION' }));
      return obj(G, runHead('A14', 'Back page'), weather, corr, news, vr(cx(2) + CWID + GUT / 2, y0, 420, hair, .5, { label: 'Column rule' }), radio, member,
        T(M, H - 44, 300, 'The Lakeshore Ledger', { size: 20, font: NAME, color: ink, wrap: false, label: 'Nameplate (small)', role: 'LOGO' }), T(W - M - 360, H - 36, 360, '200 Water Street, Lakeshore  ·  Published on Plajah', { size: 8.5, font: CAPS, color: soft, tracking: .1, transform: 'uppercase', align: 'right', wrap: false, label: 'Colophon', role: 'FOLIO' }));
    }
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// 3 · news-feature — Northbound (magazine Letter; hushed serif, one rust accent, wide outer margins)
// ═════════════════════════════════════════════════════════════════════════════
const FEATURE_BODY = [
  'The ferry leaves the foot of Mt. Elliott Street at 6:10 every morning, whether or not anyone is on it. For most of the last winter, nobody was. Captain Ray Dorsey would sound the horn twice, count to sixty, and pull away from the dock with an empty cabin and a thermos of coffee he had stopped offering to share.',
  'He has made the crossing to Belle Isle more than eleven thousand times. He knows where the current pushes the bow east in April, which gulls will follow the boat for bread, and the exact sound the engine makes a week before it needs a part. What he does not know is whether he will make the crossing next year.',
  'The city has run a ferry to the island since 1889, longer than it has run buses, and for most of that time the boats were full. Families came on Sundays with baskets and folding chairs; factory workers came after shifts to swim. When the bridge opened in 1923 the ferry became the slow way, and then the romantic way, and then, for a while, the forgotten way.',
  'What saved it the first time was a fight. In 1976 the city tried to sell the last boat for scrap, and a group of retired line workers chained themselves to the railings for nine days. The photographs of men in their seventies sleeping on a deck in November made the evening news in three states.',
  'Dorsey was nineteen and working the concession stand. “I thought they were crazy,” he says. “Then I thought they were right. Then I asked for a job on the boat.”',
  'This winter the fight is quieter and the numbers are worse. Ridership fell to fourteen thousand last year, from sixty thousand a decade ago. The boat needs a new engine. The council has budgeted for one more season and asked for a plan.',
  'The plan, so far, is Dorsey. He opens the cabin at 5:40 so the heaters can catch up, wipes the condensation off the windows with a towel he keeps for the purpose, and writes the water temperature on a whiteboard nobody reads. On the island side he walks the length of the dock and back, checking the lines, before he lets himself sit down.',
  'His deckhand, Luis Ortega, is twenty-three and has worked the boat for two seasons. He films the crossings on his phone and posts them without captions: the gulls, the ice in March, the skyline turning orange behind the stern. Some of the videos have been watched more times than the ferry has carried passengers this year.',
  '“People tell me they love it,” Ortega says. “I tell them it leaves at ten after six.”',
  'The economics are not complicated. A round trip costs two dollars. The boat burns about forty dollars of diesel an hour, and the city pays two salaries, insurance, and a dock lease that has not changed since 1994. Every serious study of the ferry, and there have been four, has concluded that it will never pay for itself and that the city should keep it anyway.',
  'Belle Isle itself has changed less than the boat. The aquarium reopened in 2012, the conservatory still keeps its palms through the winter, and on weekday mornings the island belongs to dog walkers, rowers and a man who practices the trumpet beside the casino every day at seven.',
  'Most of the people who ride the 6:10 are going to work there: groundskeepers, a nurse at the island clinic, two cooks from the boathouse café. Dorsey knows their names and their coffee orders, and he waits for the ones who are late.',
  'What the studies cannot agree on is why. One called it a transit link; another called it a park amenity; the most recent, commissioned by a council member who wanted to close it, described it as “a cultural asset of indeterminate value,” which Dorsey has had printed on a mug.',
];
const FEATURE_END = [
  'In March the council will vote on the ferry’s future, and Dorsey says he has stopped guessing. He has seen the boat saved by retirees, by a newspaper columnist and once, in 1998, by a city treasurer who found the money in a line item for snow removal that went unspent in a warm winter.',
  'What he hopes for is smaller than a rescue. He would like a schedule that runs past six in the evening, so people can ride home from work. He would like the island side to have a coffee cart. He would like, just once, to count to sixty and see someone running down the dock.',
  'On the last crossing of the season, the cabin was full. Somebody had posted the schedule on a neighborhood board, and somebody else had brought a thermos big enough to share. Dorsey sounded the horn twice, counted to sixty, and did not need to.',
];

const feature: PublicationDesigner = (ctx) => {
  const { W, H, paper, ink, accent, secondary, pageType, pageIndex, seed } = ctx;
  const verso = pageIndex % 2 === 1, inner = 56, outer = 76, L = verso ? outer : inner, R = W - (verso ? inner : outer), CW = R - L;
  const soft = mix(ink, .38), hair = alpha(ink, .22);
  const DISP: FontKey = 'fraunces', BODY: FontKey = 'spectral', SANS: FontKey = 'manrope';
  const G = rect(-BL, -BL, W + BL * 2, H + BL * 2, paper, { role: 'GROUND', label: 'Ground (runs into bleed)' });
  const bodySt = { size: 11, font: BODY, color: ink, leading: 1.55 } as const;
  const run = (): Obj[] => obj(T(verso ? L : R - 300, 40, 300, verso ? 'Northbound  ·  Winter 2026' : 'The last ferry to Belle Isle', { size: 8.5, font: SANS, weight: 700, color: soft, tracking: .16, transform: 'uppercase', align: verso ? 'left' : 'right', wrap: false, label: 'Running head', role: 'RUNNING_HEAD' }),
    T(verso ? L : R - 60, H - 46, 60, String(pageIndex + 1 + 40), { size: 10, font: DISP, weight: 600, color: accent, align: verso ? 'left' : 'right', wrap: false, label: 'Folio', role: 'FOLIO' }), hr(L, H - 54, CW, hair, .6, { label: 'Foot rule' }));
  const c2 = (CW - 28) / 2;

  switch (pageType) {
    case 'FEATURE OPENER': {
      const hh = 640;
      const hero = well(-BL, -BL, W + BL * 2, hh + BL, { shade: mix(ink, .18), hint: 'Opening photograph · full bleed', ink: alpha(paper, .6), hero: true });
      const slug = T(inner, hh - 34, 400, 'Northbound  ·  Winter 2026', { size: 9, font: SANS, weight: 700, color: alpha(paper, .85), tracking: .2, transform: 'uppercase', wrap: false, label: 'Issue slug', role: 'CAPTION' });
      const kick = T(inner, hh + 34, 300, 'The long read', { size: 10, font: SANS, weight: 800, color: accent, tracking: .24, transform: 'uppercase', wrap: false, label: 'Kicker', role: 'KICKER' });
      const head = T(inner, hh + 54, 500, 'The Last Ferry to Belle Isle', { size: 60, font: DISP, weight: 300, color: ink, leading: .98, tracking: -.02, label: 'Headline', role: 'HEADLINE' });
      const deck = T(inner, below(head, 18), 470, 'For 137 years a boat has carried this city to its island. One captain, one engine and one more season are all that is left.', { size: 17, font: BODY, italic: true, color: soft, leading: 1.38, label: 'Deck', role: 'DECK' });
      const sx = 600, sw = W - outer - sx;
      const credits = obj(vr(sx - 20, hh + 40, 250, accent, 1.5, { label: 'Credit rule' }), T(sx, hh + 38, sw, 'Words by\nAna Lucía Ortega', { size: 13, font: DISP, weight: 500, color: ink, leading: 1.3, label: 'Byline', role: 'BYLINE' }), T(sx, hh + 100, sw, 'Photographs by\nDev Okafor', { size: 13, font: DISP, weight: 500, color: ink, leading: 1.3, label: 'Photo credit', role: 'CREDIT' }),
        hr(sx, hh + 160, sw, hair, .6, { label: 'Credit divider' }), T(sx, hh + 172, sw, 'December 2026', { size: 9, font: SANS, weight: 700, color: soft, tracking: .16, transform: 'uppercase', wrap: false, label: 'Dateline', role: 'DATELINE' }), T(sx, hh + 192, sw, '24 min read', { size: 9, font: SANS, weight: 700, color: soft, tracking: .16, transform: 'uppercase', wrap: false, label: 'Read time', role: 'LABEL' }));
      const chapters = obj(hr(inner, H - 150, 470, hair, .6, { label: 'Chapter rule' }), ...['I  The 6:10', 'II  Nine days in 1976', 'III  Two dollars', 'IV  Sixty seconds'].map((c, i) => T(inner + (i % 2) * 240, H - 136 + Math.floor(i / 2) * 22, 230, c, { size: 11, font: DISP, italic: true, color: soft, wrap: false, label: 'Chapter', role: 'CAPTION' })));
      const foot = obj(chapters, hr(inner, H - 54, W - inner - outer, hair, .6, { label: 'Foot rule' }), T(inner, H - 44, 400, 'Published by Northbound on Plajah', { size: 8.5, font: SANS, weight: 600, color: soft, tracking: .14, transform: 'uppercase', wrap: false, label: 'Publisher line', role: 'FOLIO' }), rect(W - outer - 8, H - 46, 8, 8, accent, { label: 'Opener mark', role: 'ORNAMENT' }));
      return obj(G, hero, slug, kick, head, deck, credits, foot);
    }
    case 'BODY PAGE': {
      const y0 = 78, yb = H - 72;
      const fig = obj(well(L + c2 + 28, y0, c2, 250, { shade: mix(paper, -.1), hint: 'Figure · portrait' }), T(L + c2 + 28, y0 + 258, c2, 'Captain Ray Dorsey in the wheelhouse, 6:04 a.m. He has made the crossing more than eleven thousand times.', { size: 9, font: BODY, italic: true, color: soft, leading: 1.35, label: 'Caption', role: 'CAPTION' }));
      const qy = yb - 128;
      const quote = obj(T(L + c2 + 28, qy, c2, '“I thought they were crazy. Then I thought they were right. Then I asked for a job on the boat.”', { size: 22, font: DISP, weight: 400, italic: true, color: accent, leading: 1.2, label: 'Pull quote', role: 'PULLQUOTE' }), hr(L + c2 + 28, qy - 14, 40, accent, 1.5, { label: 'Pull quote rule' }));
      const body = typeset(FEATURE_BODY.map((t, i) => i === 0 ? { t, drop: { font: DISP, lines: 4, color: accent, weight: 400 } } : t), [{ x: L, y: y0, w: c2, h: yb - y0 }, { x: L + c2 + 28, y: y0 + 310, w: c2, h: qy - y0 - 330 }], bodySt);
      return obj(G, run(), fig, quote, body.objs);
    }
    case 'SIDEBAR': {
      const y0 = 78;
      const title = obj(T(L, y0, 300, 'Explainer', { size: 9, font: SANS, weight: 800, color: accent, tracking: .24, transform: 'uppercase', wrap: false, label: 'Sidebar kicker', role: 'KICKER' }), T(L, y0 + 18, CW, 'How the ferry kept running', { size: 40, font: DISP, weight: 300, color: ink, leading: 1, label: 'Sidebar headline', role: 'HEADLINE' }), T(L, y0 + 72, CW - 120, 'Four rescues, one bridge and a long decline: the numbers behind the crossing.', { size: 15, font: BODY, italic: true, color: soft, leading: 1.35, label: 'Sidebar deck', role: 'DECK' }));
      const ty = y0 + 136;
      const events: Array<[string, string]> = [['1889', 'First city ferry to the island, a wooden side-wheeler.'], ['1923', 'The bridge opens. The ferry becomes the slow way.'], ['1976', 'Retired line workers chain themselves to the railings for nine days.'], ['2009', 'The current boat, the Mary Kowal, enters service.'], ['2026', 'Ridership falls to 14,000. One season is budgeted.']];
      const tl = obj(vr(L + 52, ty + 8, 4 * 104 + 12, accent, 1.5, { label: 'Timeline spine' }), ...events.flatMap(([y, t], i) => [circle(L + 52, ty + 14 + i * 104, 5, i === events.length - 1 ? accent : paper, { stroke: accent, strokeWidth: 1.5, label: 'Timeline node' }), T(L, ty + 6 + i * 104, 44, y, { size: 13, font: DISP, weight: 600, color: ink, wrap: false, label: 'Timeline year', role: 'LABEL' }), T(L + 68, ty + 4 + i * 104, c2 - 68, t, { size: 11, font: BODY, color: ink, leading: 1.4, label: 'Timeline event', role: 'BODY' })]));
      const px = L + c2 + 28;
      const chart = obj(rect(px, ty, c2, 300, mix(paper, -.045), { label: 'Chart panel', role: 'SIDEBAR' }), T(px + 16, ty + 14, c2 - 32, 'Riders per year, thousands', { size: 9, font: SANS, weight: 700, color: soft, tracking: .12, transform: 'uppercase', wrap: false, label: 'Chart title', role: 'CAPTION' }),
        barChart(px + 16, ty + 40, c2 - 32, 230, [['1976', 88], ['1990', 71], ['2006', 60], ['2016', 41], ['2021', 22], ['2025', 14]], { font: SANS, ink, accent, highlight: 5, size: 8.5, barColor: mix(secondary, .15), max: 100, ticks: 4 }),
        T(px + 16, ty + 276, c2 - 32, 'Source: city parks department ridership counts.', { size: 8.5, font: SANS, color: soft, wrap: false, label: 'Chart source', role: 'CAPTION' }));
      const facts = sidebar(px, ty + 330, c2, 'Five things to know', ['The crossing takes eleven minutes.', 'A round trip costs $2; children ride free.', 'The engine is a 1987 diesel rebuilt twice.', 'The boat carries 140 people and 30 bicycles.', 'The council decides its future in March.'], { fill: secondary, titleFont: SANS, titleColor: mix(paper, -.02), bodyFont: BODY, bodyColor: paper, size: 11, lead: 15.5, pad: 16, numbered: true, accent: mix(accent, .55), tracking: .18 });
      const ny = Math.max(ty + 4 * 104 + 40, Math.max(...facts.map(o => o.y + o.h)) + 28);
      const note = typeset([{ t: 'What it costs', size: 15, font: DISP, weight: 500, after: 6, keepNext: true }, 'The ferry’s budget is $1.1 million a year, about the cost of maintaining a mile of the bridge approach. Fares cover a tenth of it.', 'Every other city ferry on the Great Lakes is subsidized at a similar rate, and every one of them has been threatened with closure at least once since 2000. Two of them, in Erie and Sandusky, closed and later reopened, at roughly three times the cost of keeping them running.', 'The council’s March decision will weigh three options: run the ferry as it is, cut it to weekends, or contract it out to the island conservancy.'], [{ x: L, y: ny + 18, w: c2, h: H - 76 - ny - 18 }], bodySt);
      const stats: Array<[string, string]> = [['$1.1M', 'a year to run the ferry, about the upkeep of a mile of bridge approach'], ['10%', 'of the cost covered by fares'], ['4', 'studies since 1990, all saying keep it']];
      const sx = L + c2 + 28, statObjs = obj(...stats.flatMap(([n, t], i) => [T(sx, ny + 18 + i * 84, 130, n, { size: 34, font: DISP, weight: 300, color: i === 0 ? accent : ink, wrap: false, label: 'Stat figure', role: 'CAPTION' }), T(sx + 136, ny + 26 + i * 84, c2 - 136, t, { size: 11, font: BODY, color: ink, leading: 1.4, label: 'Stat text', role: 'BODY' }), ...(i < stats.length - 1 ? [hr(sx, ny + 84 + i * 84, c2, hair, .6, { label: 'Stat rule' })] : [])]));
      return obj(G, run(), title, tl, hr(L, ny, CW, hair, .6, { label: 'Section rule' }), note.objs, statObjs, chart, facts);
    }
    case 'PHOTO ESSAY': {
      const y0 = 70;
      const big = well(L, y0, CW, 440, { shade: mix(ink, .2), hint: 'Plate I · landscape', ink: alpha(paper, .6) });
      const plateNo = (x: number, y: number, n: string, c = accent): Obj => T(x, y, 60, n, { size: 15, font: DISP, weight: 500, italic: true, color: c, wrap: false, label: 'Plate number', role: 'LABEL' });
      const tw = (CW - 32) / 3, ty = y0 + 494;
      const small = [0, 1, 2].flatMap(i => well(L + i * (tw + 16), ty, tw, 330, { shade: mix(paper, -.1 - i * .02), hint: `Plate ${['II', 'III', 'IV'][i]}` }));
      const caps: Array<[string, string]> = [['I', 'The Mary Kowal leaves the Mt. Elliott dock at 6:10 a.m. with no passengers aboard.'], ['II', 'Deckhand Luis Ortega coils the bow line.'], ['III', 'The cabin, January.'], ['IV', 'The last crossing of the season, full.']];
      const capObjs = obj(plateNo(L, y0 + 450, 'I'), T(L + 30, y0 + 452, CW - 30, caps[0][1], { size: 10, font: BODY, italic: true, color: soft, leading: 1.35, label: 'Plate caption', role: 'CAPTION' }),
        ...[1, 2, 3].flatMap(i => [plateNo(L + (i - 1) * (tw + 16), ty + 338, caps[i][0]), T(L + (i - 1) * (tw + 16) + 34, ty + 340, tw - 34, caps[i][1], { size: 10, font: BODY, italic: true, color: soft, leading: 1.35, label: 'Plate caption', role: 'CAPTION' })]),
        T(L, ty + 392, CW, 'Photographs by Dev Okafor for Northbound', { size: 8.5, font: SANS, weight: 700, color: soft, tracking: .14, transform: 'uppercase', wrap: false, label: 'Photo credit', role: 'CREDIT' }));
      return obj(G, run(), big, small, capObjs);
    }
    default: { // END PAGE
      const y0 = 78;
      const end = typeset(FEATURE_END, [{ x: L, y: y0, w: c2, h: 230 }, { x: L + c2 + 28, y: y0, w: c2, h: 230 }], bodySt);
      const mark = rect(end.endX + 6, end.endY + 4, 8, 8, accent, { label: 'End mark', role: 'ORNAMENT' });
      const bioY = 330;
      const bio = obj(hr(L, bioY, CW, ink, 1, { label: 'Bio rule' }), circle(L + 40, bioY + 62, 38, mix(secondary, .55), { label: 'Writer portrait', role: 'IMAGE_SLOT' }), T(L + 100, bioY + 28, CW - 100, 'Ana Lucía Ortega', { size: 22, font: DISP, weight: 400, color: ink, wrap: false, label: 'Writer name', role: 'BYLINE' }),
        T(L + 100, bioY + 60, CW - 140, 'Ana Lucía Ortega is a contributing writer at Northbound. She grew up three blocks from the ferry dock and rode it every Sunday until she was twelve. Dev Okafor is a documentary photographer based in Lakeshore.', { size: 11.5, font: BODY, color: ink, leading: 1.45, label: 'Writer bio', role: 'BODY' }));
      const py = 510;
      const wave = sparkBars(L + 120, py + 132, CW - 260, 40, Array.from({ length: 44 }, (_, i) => .2 + orn.rng(seed + i * 7)() * .8), alpha(paper, .45), mix(accent, .4));
      const pod = obj(rect(L, py, CW, 236, secondary, { label: 'Podcast panel', role: 'SIDEBAR' }), T(L + 24, py + 22, 200, 'Listen', { size: 9, font: SANS, weight: 800, color: mix(accent, .55), tracking: .24, transform: 'uppercase', wrap: false, label: 'Podcast kicker', role: 'KICKER' }),
        T(L + 24, py + 42, CW - 48, 'The Long Read podcast  ·  Episode 41', { size: 22, font: DISP, weight: 400, color: paper, wrap: false, label: 'Podcast title', role: 'BODY' }), T(L + 24, py + 78, CW - 48, 'Ana Lucía Ortega reads “The Last Ferry to Belle Isle,” with sound recorded on the crossing.  38 min', { size: 11.5, font: BODY, italic: true, color: alpha(paper, .85), leading: 1.4, label: 'Episode description', role: 'BODY' }),
        ...play(L + 64, py + 152, 26, accent, '#FFFFFF'), wave, T(R - 120, py + 144, 96, '38:02', { size: 13, font: SANS, weight: 700, color: paper, align: 'right', wrap: false, label: 'Episode length', role: 'CAPTION' }),
        tag(L + 24, py + 196, 'Read by the author', { fill: 'none', color: paper, font: SANS, size: 9, stroke: alpha(paper, .6) }).objs, T(L + 200, py + 199, CW - 224, 'An AI-voice version is also available, labelled “AI voice” wherever it plays.', { size: 10, font: BODY, italic: true, color: alpha(paper, .85), wrap: false, label: 'AI voice note', role: 'CAPTION' }));
      const my = 780;
      const more = obj(T(L, my, 300, 'More from Northbound', { size: 9, font: SANS, weight: 800, color: accent, tracking: .24, transform: 'uppercase', wrap: false, label: 'More title', role: 'KICKER' }), hr(L, my + 18, CW, hair, .6, { label: 'More rule' }),
        ...[['The Night Shift at Zug Island', 'Six workers, one blast furnace, and the last of the overnight crews.'], ['A River Without Ice', 'What the warmest winter on record did to the fishing camps.']].flatMap(([t, d], i) => [...well(L + i * (c2 + 28), my + 34, 90, 90, { shade: mix(paper, -.1), label: 'Story thumbnail' }), T(L + i * (c2 + 28) + 106, my + 34, c2 - 106, t, { size: 16, font: DISP, weight: 500, color: ink, leading: 1.15, label: 'Story title', role: 'BODY' }), T(L + i * (c2 + 28) + 106, my + 78, c2 - 106, d, { size: 10.5, font: BODY, italic: true, color: soft, leading: 1.35, label: 'Story teaser', role: 'BODY' })]),
        T(L, my + 150, CW, 'Northbound is reader-funded. Members pay $7 a month, directly to the magazine.', { size: 10, font: BODY, italic: true, color: soft, wrap: false, label: 'Membership line', role: 'CAPTION' }));
      return obj(G, run(), end.objs, mark, bio, pod, more);
    }
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// 4 · news-buyers-guide — The Bench (catalog Letter; lab-notebook grid, tomato rank badges, mono data)
// ═════════════════════════════════════════════════════════════════════════════
const PICKS = [
  { rank: '1', sku: 'SKU AUR-QC9', name: 'Aurel QuietCrest 9', desc: 'The best noise canceling we measured, with a calm, natural sound and a fit that disappears after an hour. Skip it if you need a folding pair.', price: '$349', bestFor: 'Best overall', specs: ['ANC  −31 dB', 'Battery  38 h', 'Weight  254 g'] },
  { rank: '2', sku: 'SKU MRN-ST2', name: 'Marlow Studio Two', desc: 'Nearly as quiet as our top pick for a hundred dollars less, and the comfiest band we tried. Calls sound thin in wind.', price: '$249', bestFor: 'Best value', specs: ['ANC  −28 dB', 'Battery  44 h', 'Weight  238 g'] },
  { rank: '3', sku: 'SKU KST-AIR', name: 'Kestrel Air Fold', desc: 'Folds flat into a coat pocket and still blocks a plane engine. The case is the smallest we have seen. Bass is a little light.', price: '$199', bestFor: 'Best for travel', specs: ['ANC  −25 dB', 'Battery  30 h', 'Weight  196 g'] },
  { rank: '4', sku: 'SKU OBL-PR', name: 'Oblique Pro Reference', desc: 'Wired and wireless, with the most accurate sound in the test. Noise canceling is good, not great, and they are heavy.', price: '$429', bestFor: 'Best sound', specs: ['ANC  −22 dB', 'Battery  26 h', 'Weight  312 g'] },
];

const buyersGuide: PublicationDesigner = (ctx) => {
  const { W, H, paper, ink, accent, secondary, pageType, pageIndex } = ctx;
  const M = 44, R = W - M, CW = W - 2 * M, soft = mix(ink, .38), hair = alpha(ink, .18), card = '#FFFFFF';
  const HEAD: FontKey = 'dmSerif', BODY: FontKey = 'libreBaskerville', MONO: FontKey = 'jetbrains';
  const G = rect(-BL, -BL, W + BL * 2, H + BL * 2, paper, { role: 'GROUND', label: 'Ground (runs into bleed)' });
  const head = (section: string): Obj[] => obj(T(M, 30, 300, 'The Bench', { size: 16, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Wordmark', role: 'LOGO' }), rect(M + 92, 36, 8, 8, accent, { label: 'Wordmark mark', role: 'ORNAMENT' }), T(M + 200, 34, CW - 200, section, { size: 9.5, font: MONO, color: soft, align: 'right', wrap: false, label: 'Section line', role: 'RUNNING_HEAD' }), hr(M, 58, CW, ink, 1.5, { label: 'Head rule' }));
  const foot = (): Obj[] => obj(hr(M, H - 48, CW, hair, .75, { label: 'Foot rule' }), T(M, H - 38, 520, 'We buy every product we test. Links may earn us a commission; it never changes a rank.', { size: 9, font: BODY, color: soft, wrap: false, label: 'Affiliate disclosure', role: 'CAPTION' }), T(R - 40, H - 38, 40, String(pageIndex + 1), { size: 10, font: MONO, weight: 700, color: ink, align: 'right', wrap: false, label: 'Folio', role: 'FOLIO' }));
  const cardStyle = { ink, accent, soft, hair: alpha(ink, .55), card, shade: mix(paper, -.06), skuFont: MONO, nameFont: HEAD, bodyFont: BODY, priceFont: HEAD, qty: false, imgH: 150, rx: 0, rankFill: accent, rankInk: '#FFFFFF', bodyK: 1.12 } as const;

  switch (pageType) {
    case 'GUIDE COVER': {
      const band = obj(rect(-BL, -BL, W + BL * 2, 72 + BL, ink, { label: 'Cover band', role: 'ORNAMENT' }), T(M, 20, 300, 'The Bench', { size: 30, font: HEAD, weight: 700, color: paper, wrap: false, label: 'Wordmark', role: 'LOGO' }), rect(M + 168, 34, 10, 10, accent, { label: 'Wordmark mark', role: 'ORNAMENT' }), T(R - 300, 30, 300, 'Tested gear  ·  Winter 2026', { size: 10, font: MONO, color: alpha(paper, .8), align: 'right', wrap: false, label: 'Issue line', role: 'CAPTION' }));
      const kick = T(M, 102, 500, 'Buyer’s guide  ·  Headphones', { size: 11, font: MONO, weight: 600, color: accent, tracking: .06, transform: 'uppercase', wrap: false, label: 'Kicker', role: 'KICKER' });
      const title = T(M, 122, CW, 'The best noise-canceling headphones', { size: 56, font: HEAD, weight: 400, color: ink, leading: 1.0, tracking: -.025, label: 'Headline', role: 'HEADLINE' });
      const deck = T(M, below(title, 14), 560, 'We wore 41 pairs on planes, trains and an open-plan office, then measured every one in the lab. Four earned a place.', { size: 15, font: BODY, color: soft, leading: 1.45, label: 'Deck', role: 'DECK' });
      const by = below(deck, 14);
      const byl = obj(T(M, by, 260, 'Tested by Jonah Park', { size: 11, font: BODY, weight: 700, color: ink, wrap: false, label: 'Byline', role: 'BYLINE' }), T(M + 170, by, 220, 'Updated Dec. 9, 2026', { size: 11, font: MONO, color: soft, wrap: false, label: 'Dateline', role: 'DATELINE' }), T(M + 350, by, 160, '14 min read', { size: 11, font: MONO, color: soft, wrap: false, label: 'Read time', role: 'LABEL' }));
      const hy = by + 30, hh = 400;
      const hero = obj(well(M, hy, CW, hh, { shade: mix(paper, -.07), hint: 'Hero photograph · the four picks on the bench', hero: true, frame: ink }), ...[[M + 12, hy + 12], [R - 12, hy + 12], [M + 12, hy + hh - 12], [R - 12, hy + hh - 12]].map(([x, y]) => circle(x, y, 2.5, accent, { label: 'Corner pin', role: 'ORNAMENT' })));
      const sy = hy + hh + 24, sw = CW / 3;
      const stats = obj(...([['41', 'pairs tested'], ['212', 'hours of listening'], ['6', 'lab measurements each']] as const).flatMap(([n, l], i) => [i ? vr(M + i * sw, sy, 74, hair, .75, { label: 'Stat divider' }) : [], T(M + i * sw + (i ? 20 : 0), sy, sw - 24, n, { size: 44, font: HEAD, weight: 400, color: accent, wrap: false, leading: 1, label: 'Stat number', role: 'COVER_LINE' }), T(M + i * sw + (i ? 20 : 0), sy + 52, sw - 24, l, { size: 11, font: MONO, color: ink, wrap: false, label: 'Stat label', role: 'COVER_LINE' })].flat()));
      const ty = sy + 96;
      const glance = obj(rect(M, ty, CW, 132, card, { stroke: ink, strokeWidth: 1, label: 'At a glance panel', role: 'SIDEBAR' }), T(M + 16, ty + 14, 300, 'Our picks at a glance', { size: 10, font: MONO, weight: 600, color: accent, tracking: .06, transform: 'uppercase', wrap: false, label: 'Glance title', role: 'COVER_LINE' }),
        ...PICKS.flatMap((p, i) => { const x = M + 16 + (i % 2) * (CW / 2), y = ty + 42 + Math.floor(i / 2) * 42; return [rect(x, y, 26, 26, accent, { rx: 3, label: 'Rank badge', role: 'ORNAMENT' }), T(x, y + 5, 26, p.rank, { size: 13, font: HEAD, weight: 700, color: '#FFFFFF', align: 'center', wrap: false, label: 'Rank', role: 'COVER_LINE' }), T(x + 36, y, 200, p.name, { size: 13, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Pick name', role: 'COVER_LINE' }), T(x + 36, y + 16, 200, p.bestFor, { size: 10, font: BODY, color: soft, wrap: false, label: 'Pick best for', role: 'COVER_LINE' }), T(x + CW / 2 - 100, y + 4, 60, p.price, { size: 15, font: HEAD, weight: 700, color: ink, align: 'right', wrap: false, label: 'Price', role: 'PRICE' })]; }));
      return obj(G, band, kick, title, deck, byl, hero, stats, glance, hr(M, H - 48, CW, hair, .75, { label: 'Foot rule' }), T(M, H - 38, CW, 'We buy every product we test. Links may earn us a commission; it never changes a rank.', { size: 9, font: BODY, color: soft, wrap: false, label: 'Affiliate disclosure', role: 'CAPTION' }));
    }
    case 'RANKED PICKS': {
      const t = obj(T(M, 76, 520, 'Ranked: the four we recommend', { size: 30, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Page title', role: 'HEADLINE' }), T(M, 116, 600, 'Ranked on noise canceling, sound, comfort and battery, in that order. Prices checked Dec. 9, 2026.', { size: 11.5, font: BODY, color: soft, wrap: false, label: 'Ranking note', role: 'BODY' }));
      const cw = (CW - 20) / 2, ch = 404, y0 = 146;
      const shops = ['at Northgate Electronics', 'at Marlow direct', 'at Harbor & Pine', 'at Oblique Audio'];
      const cards = PICKS.flatMap((p, i) => { const x = M + (i % 2) * (cw + 20), y = y0 + Math.floor(i / 2) * (ch + 18); return [...productCard(x, y, cw, ch, p, true, cardStyle), T(x + 110, y + ch - 32, cw - 124, shops[i], { size: 10, font: BODY, italic: true, color: soft, wrap: false, label: 'Retailer', role: 'CAPTION' })]; });
      return obj(G, head('Buyer’s guide  ·  Headphones  ·  Ranked picks'), t, cards, foot());
    }
    case 'COMPARISON TABLE': {
      const t = obj(T(M, 76, 560, 'Side by side', { size: 30, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Page title', role: 'HEADLINE' }), T(M, 116, 640, 'Every pair we would consider, measured the same way. Noise reduction is the average from 100 to 1,000 Hz.', { size: 11.5, font: BODY, color: soft, leading: 1.4, label: 'Table note', role: 'BODY' }));
      const rows = [['1', 'Aurel QuietCrest 9', 'AUR-QC9', '−31 dB', '38 h', '254 g', 'LDAC', '$349'], ['2', 'Marlow Studio Two', 'MRN-ST2', '−28 dB', '44 h', '238 g', 'AAC', '$249'], ['3', 'Kestrel Air Fold', 'KST-AIR', '−25 dB', '30 h', '196 g', 'aptX', '$199'], ['4', 'Oblique Pro Reference', 'OBL-PR', '−22 dB', '26 h', '312 g', 'LDAC', '$429'], ['–', 'Sable Commuter', 'SBL-C1', '−20 dB', '33 h', '221 g', 'AAC', '$179'], ['–', 'Halden Sound One', 'HLD-S1', '−19 dB', '24 h', '265 g', 'AAC', '$299'], ['–', 'Brio Lite ANC', 'BRO-L2', '−16 dB', '50 h', '205 g', 'SBC', '$89'], ['–', 'Tamsin Over-Ear 3', 'TMS-O3', '−14 dB', '28 h', '290 g', 'aptX', '$159']];
      const ty = 160, cdefs = [{ w: 40, font: HEAD, size: 13, weight: 700, color: accent }, { w: 188, font: HEAD, size: 12.5, weight: 700 }, { w: 92, font: MONO, size: 10, color: soft, role: 'SKU' as const }, { w: 88, font: MONO, size: 11, align: 'right' as const, role: 'SPEC' as const }, { w: 72, font: MONO, size: 11, align: 'right' as const, role: 'SPEC' as const }, { w: 76, font: MONO, size: 11, align: 'right' as const, role: 'SPEC' as const }, { w: 76, font: MONO, size: 11, align: 'right' as const, role: 'SPEC' as const }, { w: 96, font: HEAD, size: 13, weight: 700, align: 'right' as const, role: 'PRICE' as const }];
      const tb = table(M, ty, cdefs, rows, { size: 12, font: BODY, color: ink, rule: hair, pad: 9, head: ['Rank', 'Model', 'SKU', 'ANC', 'Battery', 'Weight', 'Codec', 'Price'], headFont: MONO, headSize: 9, headColor: paper, headRule: ink, headFill: ink, zebra: mix(paper, .5), label: 'Comparison table' });
      const hi = rect(M, tb.rowYs[0], 4, tb.rowYs[1] - tb.rowYs[0], accent, { label: 'Top pick marker', role: 'ORNAMENT' });
      const cy = tb.bottom + 34;
      const chart = obj(T(M, cy, 400, 'Noise reduction, dB (higher is quieter)', { size: 10, font: MONO, weight: 600, color: ink, tracking: .04, transform: 'uppercase', wrap: false, label: 'Chart title', role: 'LABEL' }),
        barChart(M, cy + 20, CW * .62, 230, rows.map(r => [r[2].split('-')[0], Number(r[3].replace(/[^\d]/g, ''))] as [string, number]), { font: MONO, ink, accent, highlight: 0, size: 8.5, barColor: mix(secondary, .1), max: 35, unit: ' dB' }));
      const nx = M + CW * .62 + 28, nw = R - nx;
      const how = sidebar(nx, cy, nw, 'How we test', ['Noise: pink noise at 85 dB through a head-and-torso simulator.', 'Battery: music at 75 dB with ANC on, until shutdown.', 'Comfort: three testers, four-hour sessions, glasses on.', 'Calls: recorded in a café at lunch, judged blind.'], { fill: card, titleFont: MONO, titleColor: accent, bodyFont: BODY, bodyColor: ink, size: 10.5, lead: 14.5, pad: 14, numbered: true, accent, stroke: hair, rx: 6, tracking: .06 });
      const wy = cy + 292, ww = CW * .62;
      const weights: Array<[string, number]> = [['Noise canceling', 40], ['Sound', 25], ['Comfort', 20], ['Battery', 15]];
      const scoring = obj(T(M, wy, 400, 'How the rank is weighted', { size: 10, font: MONO, weight: 600, color: ink, tracking: .04, transform: 'uppercase', wrap: false, label: 'Weights title', role: 'LABEL' }), hr(M, wy + 18, ww, ink, 1, { label: 'Weights rule' }),
        ...weights.flatMap(([k, v], i) => [T(M, wy + 32 + i * 30, 150, k, { size: 11, font: BODY, color: ink, wrap: false, label: 'Weight name', role: 'BODY' }), ...meter(M + 150, wy + 37 + i * 30, ww - 210, 8, v, 40, i === 0 ? accent : ink, alpha(ink, .1), { rx: 0 }), T(M + ww - 50, wy + 30 + i * 30, 50, `${v}%`, { size: 12, font: MONO, weight: 700, color: ink, align: 'right', wrap: false, label: 'Weight value', role: 'BODY' })]));
      const nr = obj(T(nx, wy, nw, 'Tested, not recommended', { size: 10, font: MONO, weight: 600, color: accent, tracking: .04, transform: 'uppercase', label: 'Not recommended title', role: 'LABEL' }), T(nx, wy + 34, nw, 'Halden Sound One: great app, ear cups that pinch after an hour. Brio Lite ANC: astonishing battery, weak noise canceling. Tamsin Over-Ear 3: discontinued in January.', { size: 10.5, font: BODY, color: ink, leading: 1.45, label: 'Not recommended text', role: 'BODY' }));
      return obj(G, head('Buyer’s guide  ·  Headphones  ·  Comparison'), t, tb.objs, hi, chart, how, scoring, nr, foot());
    }
    default: { // DEAL ROUNDUP
      const t = obj(T(M, 76, 560, 'Deals we would actually buy', { size: 30, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Page title', role: 'HEADLINE' }), ...tag(M, 118, 'Checked Dec. 9, 2026, 9:00 a.m. ET', { fill: mix(secondary, .85), color: ink, font: MONO, size: 9.5 }).objs, T(M + 268, 120, 360, 'Prices change fast. We recheck every morning.', { size: 11, font: BODY, color: soft, wrap: false, label: 'Deal note', role: 'BODY' }));
      const deals: Array<[string, string, string, string, string, string]> = [['Aurel QuietCrest 9', 'AUR-QC9', 'Northgate Electronics', '$349', '$279', '20%'], ['Marlow Studio Two', 'MRN-ST2', 'Marlow direct', '$249', '$199', '20%'], ['Kestrel Air Fold', 'KST-AIR', 'Harbor & Pine', '$199', '$149', '25%'], ['Brio Lite ANC', 'BRO-L2', 'Northgate Electronics', '$89', '$64', '28%'], ['Oblique Pro Reference', 'OBL-PR', 'Oblique Audio', '$429', '$379', '12%'], ['Sable Commuter', 'SBL-C1', 'Corner Hi-Fi', '$179', '$139', '22%']];
      const y0 = 162, rh = 104;
      const rows = deals.flatMap(([n, sku, shop, was, now, off], i) => {
        const y = y0 + i * rh;
        const wasT = T(M + 360, y + 34, 70, was, { size: 14, font: HEAD, color: soft, align: 'right', wrap: false, label: 'Was price', role: 'CAPTION' });
        return obj(rect(M, y, CW, rh - 12, card, { stroke: alpha(ink, .55), strokeWidth: 1, label: 'Deal row', role: 'SIDEBAR' }), well(M + 10, y + 10, 72, 72, { shade: mix(paper, -.06), label: 'Deal thumbnail' }),
          T(M + 98, y + 14, 300, n, { size: 15, font: HEAD, weight: 700, color: ink, wrap: false, label: 'Product name', role: 'BODY' }), T(M + 98, y + 36, 300, sku, { size: 10, font: MONO, color: soft, wrap: false, label: 'SKU', role: 'SKU' }), T(M + 98, y + 56, 300, `at ${shop}`, { size: 11, font: BODY, color: ink, wrap: false, label: 'Retailer', role: 'BODY' }),
          wasT, hr(M + 360 + 70 - Math.min(70, was.length * 7.2), y + 44, Math.min(70, was.length * 7.2), soft, 1.2, { label: 'Strike-through' }),
          T(M + 436, y + 24, 90, now, { size: 28, font: HEAD, weight: 400, color: ink, align: 'right', wrap: false, label: 'Price', role: 'PRICE' }),
          ...tag(M + 540, y + 32, `−${off}`, { fill: accent, color: '#FFFFFF', font: MONO, size: 10.5, role: 'LABEL' }).objs, ...btn(R - 104, y + 24, 92, 44, 'Shop', { fill: ink, color: paper, font: BODY, size: 12, rx: 0 }));
      });
      const ay = y0 + deals.length * rh + 8;
      const method = obj(T(M, ay + 120, CW, 'How we pick deals', { size: 10, font: MONO, weight: 600, color: accent, tracking: .04, transform: 'uppercase', wrap: false, label: 'Method title', role: 'LABEL' }), T(M, ay + 140, CW, 'A deal makes this page only if the product is one we recommend, the price is the lowest we have tracked in 90 days, and the seller handles returns itself.', { size: 10.5, font: BODY, color: ink, leading: 1.45, label: 'Method text', role: 'BODY' }));
      const alerts = obj(method, rect(M, ay, CW, 100, ink, { label: 'Deal alerts panel', role: 'SIDEBAR' }), T(M + 20, ay + 18, 360, 'Deal alerts', { size: 20, font: HEAD, weight: 700, color: paper, wrap: false, label: 'Alerts title', role: 'BODY' }), T(M + 20, ay + 46, 380, 'One email when a pick we recommend drops 15 percent or more. Nothing else.', { size: 11, font: BODY, color: alpha(paper, .82), leading: 1.4, label: 'Alerts pitch', role: 'BODY' }),
        ...btn(R - 160, ay + 28, 140, 44, 'Get alerts', { fill: accent, color: '#FFFFFF', font: BODY, size: 12, rx: 0 }));
      return obj(G, head('Buyer’s guide  ·  Headphones  ·  Deals'), t, rows, alerts, foot());
    }
  }
};

export const DESIGNS_N: Record<string, PublicationDesigner> = {
  'news-tech-daily': techDaily,
  'news-broadsheet': broadsheet,
  'news-feature': feature,
  'news-buyers-guide': buyersGuide,
};

export const LESSONS_N: Record<string, DesignLesson> = {
  'news-tech-daily': { principle: 'A review page answers the reader’s first question, “should I buy it?”, before it asks them to read: score, verdict line, price and where to buy sit together, and the argument follows for those who want it.', history: 'Web tech publications of the 2000s and 2010s turned the magazine review box into a page system: a numeric score, pros and cons, a spec table and buy buttons. As affiliate links paid more of the bills, honest outlets added plain-language disclosures beside the price, and a verdict that reads the same whether or not a reader clicks.', tryThis: 'Cover the score and read only the verdict line and the pros and cons. If you can guess the number within one point, the page is honest.', interestTag: 'Article design', related: ['Reviews', 'Affiliate disclosure', 'Web typography'] },
  'news-broadsheet': { principle: 'A front page is an argument about importance: one lead, two secondaries and an index, each sized to how much it matters, with column rules keeping six narrow measures readable at a glance.', history: 'The newspaper front page took its modern shape in the late nineteenth century, when wider presses and telegraph news made multi-column headlines possible. Blackletter nameplates survive from the earliest English papers as a signal of continuity, and the jump line (“continued on A6”) let editors put more stories above the fold.', tryThis: 'Move the lead photo from three columns to two and give the space to a secondary. Watch how the page’s opinion of the day changes.', interestTag: 'Newspaper design', related: ['Nameplates', 'Column grids', 'Jump lines'] },
  'news-feature': { principle: 'A long feature is paced like a film: a full-bleed opening frame, generous margins that slow the eye, one accent colour used only for what the writer wants remembered, and a photo essay that lets the story breathe between chapters.', history: 'Magazine longform grew from the nineteenth-century illustrated monthlies into the New Journalism of the 1960s, when art directors paired immersive reporting with full-page photography and quiet serif type. Digital outlets revived the form in the 2010s with scroll-length features and, later, narrated audio editions.', tryThis: 'Set the pull quote in the body colour instead of the accent. Notice how much harder the page has to work to tell you what matters.', interestTag: 'Magazine design', related: ['Longform', 'Photo essays', 'Podcasts'] },
  'news-buyers-guide': { principle: 'A buyer’s guide earns trust by repeating one structure for every product (rank, name, price, SKU, three measured specs, a “best for” tag) so readers can compare without reading, and by putting the method and the money in plain view.', history: 'Consumer testing magazines of the 1930s introduced ranked ratings and side-by-side comparison tables based on lab measurements. Service journalism online kept the lab notebook, added live prices and deal tracking, and made disclosure of affiliate income a basic duty to readers.', tryThis: 'Delete the “best for” tags and ask a friend to pick a pair. Then put them back. The tags do more selling than the photographs.', interestTag: 'Catalog design', related: ['Service journalism', 'Comparison tables', 'Product cards'] },
};
