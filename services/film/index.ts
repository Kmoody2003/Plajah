export * from './model';
export * from './chart';
export * from './budget';
export * from './costReport';
export * from './sample';
export * from './posting';
// Firestore IO lives in './store' (imports firebase) — import it directly, not through this pure index.

export const usdCents = (c: number, opts: { cents?: boolean } = {}) =>
  (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: opts.cents ? 2 : 0, maximumFractionDigits: opts.cents ? 2 : 0 });
