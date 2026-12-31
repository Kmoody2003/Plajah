import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';
import { createMarketRouter, type MarketRouterDeps, type MarketStore } from '../routes/market';
import {
  PRODUCER_CATEGORIES,
  MARKET_TERMS_VERSION,
  missingToListProducer,
  parseProducerDraft,
  type MarketProducer,
  type MarketQuote,
  type MarketRequest,
} from '../services/market/types';
import {
  extractIngredientTerms,
  inferCategoriesForIngredients,
  matchProducersForIngredients,
} from '../services/market/ingredientMatch';
import { SAMPLE_PILOT_PRODUCERS } from '../services/market/sampleData';
import { FUNCTIONAL_FOODS } from '../data/holisticHealthData';

const NOW = Date.UTC(2026, 4, 15, 12, 0, 0);

function makeWorld(opts: { enabled?: boolean } = {}) {
  const producers = new Map<string, MarketProducer>();
  const requests = new Map<string, MarketRequest>();
  const quotes = new Map<string, MarketQuote[]>();
  let seq = 0;

  const store: MarketStore = {
    listProducers: async () => [...producers.values()].map(p => structuredClone(p)),
    getProducer: async uid => (producers.has(uid) ? structuredClone(producers.get(uid)!) : null),
    saveProducer: async (uid, data) => { producers.set(uid, structuredClone(data)); return true; },
    deleteProducer: async uid => { producers.delete(uid); return true; },
    listRequests: async () => [...requests.values()].map(r => structuredClone(r)),
    getRequest: async id => (requests.has(id) ? structuredClone(requests.get(id)!) : null),
    createRequest: async data => {
      const id = `req_${++seq}`;
      requests.set(id, { ...structuredClone(data), id });
      return id;
    },
    updateRequest: async (id, data) => {
      if (!requests.has(id)) return false;
      requests.set(id, structuredClone(data));
      return true;
    },
    listQuotes: async reqId => structuredClone(quotes.get(reqId) ?? []),
    createQuote: async (reqId, data) => {
      const id = `q_${++seq}`;
      const list = quotes.get(reqId) ?? [];
      list.push({ ...structuredClone(data), id });
      quotes.set(reqId, list);
      return id;
    },
  };

  const deps: MarketRouterDeps = {
    enabled: () => opts.enabled !== false,
    store,
    uidOf: async req => {
      const h = req.headers['x-uid'];
      return typeof h === 'string' && h.trim() ? h.trim() : null;
    },
    now: () => NOW,
  };

  return { producers, requests, quotes, deps };
}

async function call(deps: MarketRouterDeps, method: string, path: string, uid?: string, body?: unknown) {
  const app = express();
  app.use(express.json());
  app.use('/api/market', createMarketRouter(deps));
  const server = app.listen(0);
  try {
    const { port } = server.address() as any;
    const res = await fetch(`http://127.0.0.1:${port}/api/market${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(uid ? { 'x-uid': uid } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: (await res.json()) as any };
  } finally {
    server.close();
  }
}

const nurseryDraft = {
  name: 'Belle Isle Herb & Spice Nursery',
  tagline: 'Fresh culinary herbs, live potted starts, turmeric & ginger',
  about: 'Year-round greenhouse nursery growing live herb starts and fresh tonic roots.',
  categories: ['nursery', 'pantry', 'bogus-category'],
  offerings: ['holy basil', 'turmeric', 'ginger', 'rosemary', 'raw honey'],
  modes: ['pickup', 'subscription', 'wholesale'],
  city: 'Detroit',
  region: 'MI',
  country: 'US',
  pickupSheds: [{ name: 'City Market Shed 3', window: 'Sat 7-11 AM', area: 'Russell St', hostKind: 'public_market' }],
  subscription: { title: 'Biweekly Herb Box', cadence: 'biweekly', priceHint: '$24', summary: 'Fresh herbs + live start' },
  acceptsEbt: true,
  acceptsDoubleUp: true,
  certifications: ['State Inspected Nursery', 'Organic Practices', 'Fake Cert'],
  usePlajahStore: true,
  orderUrl: 'https://belleherbs.example/order',
  website: 'javascript:alert(1)', // stripped because non-https
  contact: 'grow@belleherbs.example',
  promoteAcrossPlajah: true,
  safetyAck: true,
  listed: true,
};

test('all six requested producer verticals exist in schema', () => {
  const ids = PRODUCER_CATEGORIES.map(c => c.id);
  for (const required of ['farm', 'butcher', 'dairy', 'seafood', 'nursery', 'pantry']) {
    assert.ok(ids.includes(required as any), `missing category ${required}`);
  }
});

test('kill switch returns 404 when MARKET_ENABLED is off', async () => {
  const w = makeWorld({ enabled: false });
  assert.equal((await call(w.deps, 'GET', '/producers')).status, 404);
  assert.equal((await call(w.deps, 'GET', '/requests')).status, 404);
  assert.equal((await call(w.deps, 'PUT', '/producers/me', 'u1', { draft: nurseryDraft })).status, 404);
});

test('producer sanitization strips invalid categories, certs, non-https URLs, and enforces safetyAck', async () => {
  const parsed = parseProducerDraft({ ...nurseryDraft, safetyAck: false });
  assert.deepEqual(parsed.categories, ['nursery', 'pantry']);
  assert.deepEqual(parsed.certifications, ['State Inspected Nursery', 'Organic Practices']);
  assert.equal(parsed.website, '');
  assert.equal(parsed.orderUrl, 'https://belleherbs.example/order');
  assert.ok(missingToListProducer(parsed).some(m => /food-safety/i.test(m)));

  const w = makeWorld();
  const unack = await call(w.deps, 'PUT', '/producers/me', 'farm1', { draft: { ...nurseryDraft, safetyAck: false, uid: 'forged' } });
  assert.equal(unack.status, 200);
  assert.equal(unack.body.listed, false);
  assert.equal(unack.body.producer.uid, 'farm1');
  assert.deepEqual((await call(w.deps, 'GET', '/producers')).body.producers, []);
});

test('published farms, butchers, dairies, fisheries & nurseries filter cleanly in directory', async () => {
  const w = makeWorld();
  const ok1 = await call(w.deps, 'PUT', '/producers/me', 'nursery1', { draft: nurseryDraft });
  assert.equal(ok1.status, 200);
  assert.equal(ok1.body.listed, true);
  assert.equal(ok1.body.producer.termsVersion, MARKET_TERMS_VERSION);

  await call(w.deps, 'PUT', '/producers/me', 'fish1', {
    draft: {
      ...nurseryDraft,
      name: 'Straits Great Lakes Fishery',
      categories: ['seafood'],
      offerings: ['lake whitefish', 'walleye', 'salmon', 'smoked fish'],
      city: 'Alpena',
      acceptsEbt: false,
      acceptsDoubleUp: false,
      certifications: ['Licensed Commercial Fishery', 'Wild-Caught / Sustainable'],
    },
  });

  await call(w.deps, 'PUT', '/producers/me', 'butcher1', {
    draft: {
      ...nurseryDraft,
      name: 'Huron Pasture Butcher & Dairy',
      categories: ['butcher', 'dairy'],
      offerings: ['grass-fed beef', 'bone broth', 'whole milk', 'butter', 'eggs'],
      city: 'Detroit',
      certifications: ['USDA Inspected Meat', 'State Licensed Dairy / Creamery'],
    },
  });

  const all = await call(w.deps, 'GET', '/producers');
  assert.equal(all.body.producers.length, 3);
  // Private safetyAck & termsVersion must not leak in public directory
  assert.equal(all.body.producers[0].safetyAck, undefined);
  assert.equal(all.body.producers[0].termsVersion, undefined);

  const seafood = await call(w.deps, 'GET', '/producers?category=seafood');
  assert.equal(seafood.body.producers.length, 1);
  assert.equal(seafood.body.producers[0].name, 'Straits Great Lakes Fishery');

  const detroitEbt = await call(w.deps, 'GET', '/producers?city=detroit&ebt=1');
  assert.equal(detroitEbt.body.producers.length, 2);

  const byHerb = await call(w.deps, 'GET', '/producers?q=holy%20basil');
  assert.equal(byHerb.body.producers.length, 1);
  assert.equal(byHerb.body.producers[0].id, 'nursery1');

  // Producer can delete their listing
  assert.equal((await call(w.deps, 'DELETE', '/producers/me', 'fish1')).status, 200);
  assert.equal((await call(w.deps, 'GET', '/producers?category=seafood')).body.producers.length, 0);
});

test('wholesale restaurant/org RFQ flow: post, quote privacy, only listed producers quote, owner closes', async () => {
  const w = makeWorld();
  // Signed-out buyer cannot post
  assert.equal((await call(w.deps, 'POST', '/requests', undefined, { draft: { title: 'Tomatoes', categories: ['farm'], city: 'Detroit' } })).status, 401);

  const posted = await call(w.deps, 'POST', '/requests', 'chef1', {
    draft: {
      title: 'Weekly heirloom tomatoes, fresh basil & whitefish',
      buyerName: 'Woodward Hearth',
      buyerType: 'restaurant',
      categories: ['farm', 'nursery', 'seafood'],
      itemsNeeded: ['heirloom tomatoes', 'basil', 'whitefish'],
      qtyNote: '35 lb / week',
      cadence: 'weekly',
      city: 'Detroit',
      region: 'MI',
      needBy: 'Tue 7 AM',
      details: 'Direct dock or City Market wholesale pickup.',
    },
  });
  assert.equal(posted.status, 201);
  const reqId = posted.body.id as string;

  // Public list hides ownerUid, sets isMine only for requester
  const pubList = await call(w.deps, 'GET', '/requests');
  assert.equal(pubList.body.requests.length, 1);
  assert.equal(pubList.body.requests[0].ownerUid, undefined);
  assert.equal(pubList.body.requests[0].isMine, undefined);

  const chefList = await call(w.deps, 'GET', '/requests', 'chef1');
  assert.equal(chefList.body.requests[0].isMine, true);

  // Unlisted account cannot quote
  const blockedQuote = await call(w.deps, 'POST', `/requests/${reqId}/quotes`, 'randomUser', {
    draft: { priceNote: '$2/lb', leadDays: 1, contact: 'x@example.com' },
  });
  assert.equal(blockedQuote.status, 403);

  // Publish producer then quote
  await call(w.deps, 'PUT', '/producers/me', 'farm1', { draft: nurseryDraft });
  const quoted = await call(w.deps, 'POST', `/requests/${reqId}/quotes`, 'farm1', {
    draft: { priceNote: '$3.25/lb fresh basil bunches', leadDays: 2, fulfillmentNote: 'Tue 6:30 AM Shed 3' },
  });
  assert.equal(quoted.status, 201);

  // Random third party cannot read quotes
  assert.equal((await call(w.deps, 'GET', `/requests/${reqId}/quotes`, 'snooper')).status, 403);
  // Quoting producer can see their own quote
  const farmQuotes = await call(w.deps, 'GET', `/requests/${reqId}/quotes`, 'farm1');
  assert.equal(farmQuotes.status, 200);
  assert.equal(farmQuotes.body.quotes.length, 1);
  // Requester sees all quotes and can close the request
  const chefQuotes = await call(w.deps, 'GET', `/requests/${reqId}/quotes`, 'chef1');
  assert.equal(chefQuotes.status, 200);
  assert.equal(chefQuotes.body.quotes[0].producerName, nurseryDraft.name);

  // Non-owner cannot close
  assert.equal((await call(w.deps, 'POST', `/requests/${reqId}/close`, 'farm1')).status, 403);
  // Owner closes
  assert.equal((await call(w.deps, 'POST', `/requests/${reqId}/close`, 'chef1')).status, 200);
  assert.equal((await call(w.deps, 'GET', '/requests')).body.requests.length, 0);
});

test('contextual ingredient matcher links Holistic recipes, herbs, dairy, butcher & seafood accurately', () => {
  const goldenMilk = FUNCTIONAL_FOODS.find(f => f.id === 'golden-milk');
  assert.ok(goldenMilk, 'golden-milk recipe should exist in holisticHealthData');

  const terms = extractIngredientTerms(goldenMilk.recipeOrRitual.ingredients);
  assert.ok(terms.some(t => t.includes('turmeric')), `expected turmeric in ${terms.join(', ')}`);
  assert.ok(terms.some(t => t.includes('ginger')), `expected ginger in ${terms.join(', ')}`);

  const goldenMatches = matchProducersForIngredients(SAMPLE_PILOT_PRODUCERS, goldenMilk.recipeOrRitual.ingredients);
  assert.ok(goldenMatches.length >= 2);
  // Herb & spice nursery should rank at or near the top with turmeric + ginger + black pepper / honey
  const nurseryHit = goldenMatches.find(m => m.producer.categories.includes('nursery'));
  assert.ok(nurseryHit && nurseryHit.matchedTerms.length >= 2, 'nursery should match Golden Milk spices/roots');

  // Seafood + butcher + dairy inference
  const dinnerCats = inferCategoriesForIngredients(['2 lb fresh lake whitefish', '1 lb grass-fed beef marrow bones', '1 cup whole milk', 'fresh rosemary']);
  assert.ok(dinnerCats.includes('seafood'));
  assert.ok(dinnerCats.includes('butcher'));
  assert.ok(dinnerCats.includes('dairy'));
  assert.ok(dinnerCats.includes('nursery'));

  const seafoodMatches = matchProducersForIngredients(SAMPLE_PILOT_PRODUCERS, ['fresh lake whitefish', 'wild salmon']);
  assert.equal(seafoodMatches[0].producer.id, 'pilot-straits-fishery');
  assert.ok(seafoodMatches[0].matchedTerms.includes('whitefish'));
});

test('server.ts mounts /api/market exactly once', () => {
  const src = fs.readFileSync('server.ts', 'utf8');
  const matches = src.match(/app\.use\(['"]\/api\/market['"]/g) ?? [];
  assert.equal(matches.length, 1);
});
