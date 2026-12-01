// Create (or reuse) the Stripe billing-portal setup every "Manage billing" button uses: store plans, Plajah+ and
// org/business Plajah+. Buyers can cancel (at the end of the paid period), change their card and see invoices.
// They can NOT switch plans or quantities there — those go through Plajah's own checks (one base plan, owner/finance
// only, catalog prices). Found by metadata.plajah = 'store_portal', so the server needs no env var.
// Idempotent: an existing tagged setup is updated to these settings, never duplicated.
//
//   node node_modules/tsx/dist/cli.mjs scripts/stripePortalConfig.ts          # TEST mode (.env.stripe-test.local)
//   node node_modules/tsx/dist/cli.mjs scripts/stripePortalConfig.ts --live   # LIVE mode (.env.local)
import { readFileSync } from 'node:fs';
import Stripe from 'stripe';

const live = process.argv.includes('--live');
const FILE = live ? '.env.local' : '.env.stripe-test.local';
const env = Object.fromEntries(readFileSync(FILE, 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#') && l.includes('='))
  .map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]));
const key = env.STRIPE_SECRET_KEY || '';
if (live ? !/^(sk|rk)_live_/.test(key) : !/^(sk|rk)_test_/.test(key)) { console.error(`${FILE} STRIPE_SECRET_KEY is not a ${live ? 'live' : 'test'} key. Refusing.`); process.exit(1); }
const stripe = new Stripe(key, { apiVersion: '2024-12-18.acacia' as any });

const settings = {
  business_profile: { headline: 'Plajah — manage your plan' },
  default_return_url: 'https://plajah.com/?view=store&store=plans',
  features: {
    subscription_cancel: { enabled: true, mode: 'at_period_end' as const, proration_behavior: 'none' as const,
      cancellation_reason: { enabled: true, options: ['too_expensive', 'unused', 'missing_features', 'switched_service', 'other'] as any } },
    subscription_update: { enabled: false },
    payment_method_update: { enabled: true },
    invoice_history: { enabled: true },
    customer_update: { enabled: true, allowed_updates: ['email', 'address', 'name'] as any },
  },
  metadata: { plajah: 'store_portal' },
};

const all = await stripe.billingPortal.configurations.list({ limit: 100 });
const mine = all.data.find(c => c.metadata?.plajah === 'store_portal');
const cfg = mine
  ? await stripe.billingPortal.configurations.update(mine.id, { ...settings, active: true } as any)
  : await stripe.billingPortal.configurations.create(settings as any);
console.log(`${live ? 'LIVE' : 'TEST'} portal setup ${mine ? 'updated' : 'created'}: ${cfg.id} (plan switching ${cfg.features.subscription_update.enabled ? 'ON' : 'off'}, cancel ${cfg.features.subscription_cancel.mode})`);
