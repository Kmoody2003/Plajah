// Small shared checks for the Museion routes.
import { randomBytes } from 'node:crypto';
import type express from 'express';

export class Refused extends Error { constructor(public status: number, message: string) { super(message); } }
export const newId = () => randomBytes(9).toString('base64url').replace(/[-_]/g, 'x');
export const okId = (s: unknown): s is string => typeof s === 'string' && /^[\w-]{4,64}$/.test(s);

/** Trimmed text, refused (not silently cut) when it is too long or missing. */
export function text(v: unknown, what: string, max: number, min = 0): string {
  const s = typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : '';
  if (s.length < min) throw new Refused(400, min > 1 && s ? `${what} needs at least ${min} characters.` : `${what} is needed.`);
  if (s.length > max) throw new Refused(400, `${what} is too long (${max.toLocaleString('en-US')} characters at most).`);
  return s;
}
export function link(v: unknown, what: string): string | undefined {
  if (!v) return undefined;
  try { const u = new URL(text(v, what, 600)); if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString(); } catch (e) { if (e instanceof Refused) throw e; }
  throw new Refused(400, `${what} must be a full web address, starting with https://`);
}
export function pick<T extends string>(v: unknown, from: Record<T, unknown>, what: string): T {
  if (typeof v === 'string' && Object.prototype.hasOwnProperty.call(from, v)) return v as T;
  throw new Refused(400, `Choose ${what}.`);
}
export const param = (req: express.Request, k: string) => String(req.params[k] ?? '');
export const drop = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
