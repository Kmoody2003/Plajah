// Create (or reuse) a Stripe product + price for every entry in services/payments/planCatalog.ts.
// Idempotent: prices are found by lookup_key, products by metadata.plajah_sku. Never edits or archives a price
// (Stripe prices are immutable; legacy Spark/Nova prices stay live for existing subscribers).
//
//   node node_modules/tsx/dist/cli.mjs scripts/stripeSyncCatalog.ts            # TEST mode (.env.stripe-test.local)
//   node node_modules/tsx/dist/cli.mjs scripts/stripeSyncCatalog.ts --dry-run  # print what it would create
//   ... --live   # LIVE mode from .env.local — only after the owner approves the list
import { readFileSync } from 'node:fs';
import Stripe from 'stripe';
import { CATALOG } from '../services/payments/planCatalog';

const live = process.argv.includes('--live');
const dryRun = process.argv.includes('--dry-run');
const FILE = live ? '.env.local' : '.env.stripe-test.local';

function readEnv(file: string): Record<string, string> {
  const text = readFileSync(file, 'utf8');
  return Object.fromEntries(text.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#') && l.includes('='))
    .map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]));
}

const key = readEnv(FILE).STRIPE_SECRET_KEY || '';
if (live ? !/^(sk|rk)_live_/.test(key) : !/^(sk|rk)_test_/.test(key)) {
  console.error(`${FILE} STRIPE_SECRET_KEY is not a ${live ? 'live' : 'test'} key. Refusing.`);
  process.exit(1);
}
const stripe = new Stripe(key, { apiVersion: '2024-12-18.acacia' as any });
console.log(`${live ? 'LIVE' : 'TEST'} mode${dryRun ? ' (dry run)' : ''} — ${CATALOG.length} products`);

async function findProduct(sku: string) {
  const r = await stripe.products.search({ query: `metadata['plajah_sku']:'${sku}'`, limit: 1 });
  return r.data[0];
}

let created = 0, reused = 0;
for (const item of CATALOG) {
  const existing = await stripe.prices.list({ lookup_keys: item.prices.map(p => p.lookupKey), limit: 10 });
  const have = new Map(existing.data.map(p => [p.lookup_key, p]));
  const missing = item.prices.filter(p => !have.has(p.lookupKey));
  for (const p of item.prices) if (have.has(p.lookupKey)) { reused++; console.log(`  = ${p.lookupKey} ${have.get(p.lookupKey)!.id}`); }
  if (!missing.length) continue;
  if (dryRun) { for (const p of missing) console.log(`  + ${p.lookupKey} ${(p.unitAmountCents / 100).toFixed(2)}${p.interval ? '/' + p.interval : ''} (${item.name})`); continue; }

  let product = await findProduct(item.sku);
  if (!product) {
    product = await stripe.products.create({
      name: item.name,
      metadata: { plajah_sku: item.sku, plajah_kind: item.kind, ...(item.planId ? { plajah_plan: item.planId } : {}), ...(item.tier ? { plajah_tier: String(item.tier) } : {}) },
    });
  }
  for (const p of missing) {
    const price = await stripe.prices.create({
      product: product.id,
      currency: 'usd',
      unit_amount: p.unitAmountCents,
      lookup_key: p.lookupKey,
      ...(p.interval ? { recurring: { interval: p.interval } } : {}),
      metadata: { plajah_sku: item.sku, ...(p.unit ? { plajah_unit: p.unit } : {}) },
    });
    created++;
    console.log(`  + ${p.lookupKey} ${price.id}`);
  }
}
console.log(`Done: ${created} created, ${reused} already there.`);
