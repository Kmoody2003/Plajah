// services/make/money.ts — credits said plainly: dollars and real outputs (feedback: honest, direct pricing).
import { getEngine } from '../genCloud/catalog';
import { CREDIT_USD } from '../genCloud/pricing';

export const dollars = (credits: number) => `$${(credits * CREDIT_USD).toFixed(2)}`;

export const creditsLine = (credits: number) => credits <= 0 ? 'Free' : `${credits.toLocaleString('en-US')} credits (${dollars(credits)})`;

/** "About 310 quick images, or 49 seconds of Motion video." */
export function whatItMakes(balance: number): string {
  const img = getEngine('spark-image')?.credits.default ?? 4;
  const sec = getEngine('motion')?.credits['1080p'] ?? 25;
  const images = Math.floor(balance / img);
  const seconds = Math.floor(balance / sec);
  return `About ${images.toLocaleString('en-US')} quick images, or ${seconds} seconds of Motion video.`;
}

export function duration(sec?: number): string {
  if (!sec) return '';
  if (sec < 60) return `~${Math.max(1, Math.round(sec))} s`;
  return `~${Math.round(sec / 60)} min`;
}
