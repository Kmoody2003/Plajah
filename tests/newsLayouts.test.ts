// News-outlet publication layouts (services/tela/designs/publications/newsDesk.ts): build health, opener
// binding contract and the article fill in services/journalist/articleTela.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TELA_PUBLICATION_TEMPLATES, instantiatePublicationPage, type TelaPublicationTemplate } from '../services/telaPublicationTemplates';
import { openerPage, fillTemplateObjects, buildArticleTelaDoc, type TemplateLike, type ArticleLike } from '../services/journalist/articleTela';
import type { TelaVectorObject } from '../types';

const IDS = ['news-tech-daily', 'news-broadsheet', 'news-feature', 'news-buyers-guide'] as const;
const OPENER: Record<(typeof IDS)[number], string> = {
  'news-tech-daily': 'ARTICLE HEADER', 'news-broadsheet': 'FRONT PAGE', 'news-feature': 'FEATURE OPENER', 'news-buyers-guide': 'GUIDE COVER',
};

const tplOf = (id: string): TelaPublicationTemplate => {
  const t = TELA_PUBLICATION_TEMPLATES.find(x => x.id === id);
  assert.ok(t, `template ${id} registered`);
  return t!;
};
/** The same page labels the gallery uses (`${n} · ${pageType}`). */
const asTemplateLike = (t: TelaPublicationTemplate): TemplateLike => ({
  id: `pub:${t.id}`, name: t.name, group: t.category, palette: [...t.palette], width: t.width, height: t.height,
  pages: t.pages.map((pt, i) => ({ label: `${i + 1} · ${pt}`, build: () => instantiatePublicationPage(t, pt, i) })),
});
const roles = (objs: TelaVectorObject[], role: string) => objs.filter(o => o.templateRole === role);

test('every news layout builds every page: ground first, 10–220 objects, inside the page', () => {
  for (const id of IDS) {
    const t = tplOf(id);
    t.pages.forEach((pt, i) => {
      const objs = instantiatePublicationPage(t, pt, i);
      assert.ok(objs.length >= 10 && objs.length <= 220, `${id} ${pt}: ${objs.length} objects`);
      const g = objs[0];
      assert.equal(g.kind, 'RECT', `${id} ${pt}: ground first`);
      assert.ok(g.x <= 0 && g.y <= 0 && g.w >= t.width && g.h >= t.height, `${id} ${pt}: ground covers the page`);
      for (const o of objs) assert.ok(o.templateRole, `${id} ${pt}: ${o.objectLabel} has a role`);
      // Running copy (paragraph-length BODY text) sits at 10.5–13px; short BODY strings are subheads and names.
      for (const o of objs.filter(o => o.kind === 'TEXT' && o.templateRole === 'BODY' && (o.text || '').length >= 80)) {
        assert.ok((o.fontSize ?? 0) >= 10.5 && (o.fontSize ?? 0) <= 13, `${id} ${pt}: body size ${o.fontSize} (${o.objectLabel})`);
      }
    });
  }
});

test('openerPage picks the binding-ready opener of each news layout', () => {
  for (const id of IDS) assert.match(openerPage(asTemplateLike(tplOf(id)))!.label, new RegExp(OPENER[id]), id);
});

test('news openers carry exactly one headline, deck, label, kicker, byline and dateline, and a hero', () => {
  for (const id of IDS) {
    const objs = openerPage(asTemplateLike(tplOf(id)))!.build();
    const text = objs.filter(o => o.kind === 'TEXT');
    for (const r of ['HEADLINE', 'DECK', 'LABEL', 'KICKER', 'BYLINE', 'DATELINE']) assert.equal(roles(text, r).length, 1, `${id}: one ${r}`);
    assert.ok(roles(objs.filter(o => o.kind !== 'TEXT'), 'HERO').length >= 1, `${id}: hero well`);
    assert.ok(roles(text, 'HEADLINE')[0].fontSize! >= 40, `${id}: headline ≥ 40px`);
  }
});

test('review and guide pages expose PRICE, SKU and SPEC slots for a product feed', () => {
  const t = tplOf('news-tech-daily'), g = tplOf('news-buyers-guide');
  const verdict = instantiatePublicationPage(t, 'REVIEW VERDICT', t.pages.indexOf('REVIEW VERDICT'));
  const picks = instantiatePublicationPage(g, 'RANKED PICKS', g.pages.indexOf('RANKED PICKS'));
  for (const [name, objs] of [['verdict', verdict], ['picks', picks]] as const) {
    for (const r of ['PRICE', 'SKU', 'SPEC']) assert.ok(roles(objs, r).length >= 1, `${name}: ${r}`);
  }
  assert.ok(roles(picks, 'PRICE').length >= 4 && roles(picks, 'SKU').length >= 4, 'four ranked picks');
});

const article: ArticleLike = {
  id: 'a1', title: 'Council votes to bury the riverfront freeway', subtitle: 'The 7–2 vote ends a decade of argument.',
  authorName: 'Rosa Quinn', category: 'Metro', coverImage: 'https://cdn.example.test/cover.jpg', timestamp: Date.UTC(2026, 11, 8),
  blocks: [{ id: 'b1', type: 'TEXT', content: Array.from({ length: 460 }, () => 'word').join(' ') }],
};

test('fillTemplateObjects replaces the sample opener copy with the article', () => {
  for (const id of IDS) {
    const objs = fillTemplateObjects(openerPage(asTemplateLike(tplOf(id)))!.build(), article);
    const one = (r: string) => roles(objs.filter(o => o.kind === 'TEXT'), r);
    assert.equal(one('HEADLINE')[0].text, article.title, id);
    assert.equal(one('DECK')[0].text, article.subtitle, id);
    assert.equal(one('KICKER')[0].text, 'Metro', id);
    assert.equal(one('BYLINE')[0].text, 'By Rosa Quinn', id);
    assert.equal(one('DATELINE')[0].text, 'Dec. 8, 2026', id);
    assert.equal(one('LABEL')[0].text, '2 min read', id);
    const hero = objs.find(o => o.templateRole === 'HERO')!;
    assert.equal(hero.kind, 'IMAGE', id);
    assert.equal(hero.sourceImageSrc, article.coverImage, id);
    assert.ok(hero.sourceCrop && hero.sourceCrop.width > 0, id);
    // Sample body copy and captions stay out of the masthead (the Writer frames own the story).
    assert.ok(!objs.some(o => o.kind === 'TEXT' && (o.templateRole === 'BODY' || o.templateRole === 'CAPTION')), id);
  }
});

test('missing author, section and date drop their slots instead of keeping sample copy', () => {
  const bare: ArticleLike = { title: 'A headline', blocks: [] };
  const objs = fillTemplateObjects(openerPage(asTemplateLike(tplOf('news-broadsheet')))!.build(), bare);
  for (const r of ['KICKER', 'BYLINE', 'DATELINE', 'DECK']) assert.equal(roles(objs, r).length, 0, r);
  assert.equal(objs.find(o => o.templateRole === 'HERO')!.kind, 'RECT', 'no cover → well stays a well');
});

test('a masthead that shows the cover skips the separate cover frame', () => {
  const doc = buildArticleTelaDoc(article, { template: asTemplateLike(tplOf('news-feature')), now: 1 });
  assert.ok(!doc.frames.some(f => f.label === 'Cover'), 'no duplicate cover frame');
  const plain = buildArticleTelaDoc(article, { now: 1 });
  assert.ok(plain.frames.some(f => f.label === 'Cover'), 'built-in masthead still gets its cover frame');
});
