// Browser-side wrappers for /api/support/* (routes/support.ts).
import { auth } from '../firebase';
import { getTrace, formatTrace } from '../sessionTrace';
import type { AriaReply, HelpArticle, RepairId, RepairPreview, SupportTicket, TicketContext, TicketView } from './supportTypes';

declare const __PJ_VERSION__: string | undefined; // injected by vite

export interface QueueCounts { active: number; withOwner: number; urgent: number; unread: number; withAria: number }
export interface RepairAuditEntry {
  id: string; at: number; action: 'apply' | 'undo'; by: 'user' | 'owner'; ticketId: string; ref: string; uid: string;
  repairId: RepairId; title: string; target?: string; changes: string[]; result?: string;
}
export interface IntakeItem { kind: 'error' | 'login'; id: string; at: number; text: string; who: string; view: string; feature: string }
// `error`/`status` exist (undefined) on success too, so callers can read them without narrowing —
// this repo's tsconfig isn't strict, and `r.ok` alone doesn't narrow there.
export type Result<T> = ({ ok: true; error?: undefined; status?: undefined } & T) | { ok: false; error: string; status: number };

let tokenOverride: (() => Promise<string | null>) | null = null;
let baseOverride = '';
let headerOverride: Record<string, string> = {};
/** Lets a lab supply a token, base URL and extra headers without Firebase. */
export function configureSupportClient(opts: { token?: () => Promise<string | null>; base?: string; headers?: Record<string, string> }) {
  if (opts.token) tokenOverride = opts.token;
  if (opts.base !== undefined) baseOverride = opts.base;
  if (opts.headers) headerOverride = opts.headers;
}

async function token(): Promise<string | null> {
  if (tokenOverride) return tokenOverride();
  const user = auth?.currentUser;
  if (!user) return null;
  try { return await user.getIdToken(); } catch { return null; }
}

async function call<T>(method: string, path: string, body?: unknown, signed = true): Promise<Result<T>> {
  const t = signed ? await token() : null;
  try {
    const res = await fetch(`${baseOverride}/api/support/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headerOverride, ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: String((data as any)?.error || `Something went wrong (${res.status}).`), status: res.status };
    return { ok: true, ...(data as T) };
  } catch {
    return { ok: false, error: 'You look offline — I’ll keep your message here so you can send it again.', status: 0 };
  }
}

/** What the app knows right now, attached to a new ticket. The person can see this is sent. */
export function captureContext(view?: string, feature?: string): TicketContext {
  const events = getTrace();
  return {
    view, feature,
    url: typeof location !== 'undefined' ? location.href.slice(0, 500) : undefined,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : undefined,
    viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : undefined,
    traceText: formatTrace(events).slice(0, 8000),
    netFailures: events.filter(e => e.type === 'net').slice(-25).map(e => e.label),
    appVersion: typeof __PJ_VERSION__ !== 'undefined' ? String(__PJ_VERSION__) : undefined,
    platform: typeof window !== 'undefined' && (window as any).chrome?.webview ? 'windows-app'
      : typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent) ? 'android'
      : typeof navigator !== 'undefined' && /iPhone|iPad/i.test(navigator.userAgent) ? 'ios' : 'web',
  };
}

export const supportClient = {
  chat: (text: string, ticketId?: string, context?: TicketContext) =>
    call<{ ticket: TicketView; reply: AriaReply }>('POST', 'chat', { text, ticketId, context }),
  mine: () => call<{ tickets: TicketView[] }>('GET', 'mine'),
  ticket: (id: string) => call<{ ticket: TicketView }>('GET', `mine/${encodeURIComponent(id)}`),
  resolve: (id: string) => call<{ ticket: TicketView }>('POST', `mine/${encodeURIComponent(id)}/resolve`, { solved: true }),
  repairPreview: (id: string, repairId: RepairId, target?: string) =>
    call<{ ticket: TicketView; preview: RepairPreview }>('POST', `mine/${encodeURIComponent(id)}/repairs/preview`, { repairId, target }),
  /** `changes` = the preview lines the person saw. A 409 means something moved; show the new preview. */
  repairApply: (id: string, repairId: RepairId, changes: string[], target?: string) =>
    call<{ ticket: TicketView; result: string; askResolved: boolean }>('POST', `mine/${encodeURIComponent(id)}/repairs/apply`, { repairId, target, changes }),
  repairDismiss: (id: string) => call<{ ticket: TicketView }>('POST', `mine/${encodeURIComponent(id)}/repairs/dismiss`, {}),
  repairUndo: (id: string, rid: string) => call<{ ticket: TicketView }>('POST', `mine/${encodeURIComponent(id)}/repairs/${encodeURIComponent(rid)}/undo`, {}),
  guest: (email: string, text: string, name?: string, context?: TicketContext) =>
    call<{ ref: string; reply: AriaReply }>('POST', 'guest', { email, text, name, context }, false),
  // Owner / platform admins
  queue: (view: 'active' | 'done' = 'active') =>
    call<{ tickets: SupportTicket[]; counts?: QueueCounts; model: boolean }>('GET', `admin/queue?view=${view}`),
  adminTicket: (id: string) => call<{ ticket: SupportTicket }>('GET', `admin/tickets/${encodeURIComponent(id)}`),
  adminReply: (id: string, body: { text: string; internal?: boolean; status?: string; giveBackToAria?: boolean }) =>
    call<{ ticket: SupportTicket }>('POST', `admin/tickets/${encodeURIComponent(id)}/reply`, body),
  adminUpdate: (id: string, body: { status?: string; priority?: string; category?: string; holder?: 'aria' | 'owner' }) =>
    call<{ ticket: SupportTicket }>('POST', `admin/tickets/${encodeURIComponent(id)}/update`, body),
  adminRepairUndo: (id: string, rid: string) => call<{ ticket: SupportTicket }>('POST', `admin/tickets/${encodeURIComponent(id)}/repairs/${encodeURIComponent(rid)}/undo`, {}),
  repairLog: () => call<{ entries: RepairAuditEntry[]; on: boolean }>('GET', 'admin/repairs'),
  kb: () => call<{ articles: HelpArticle[]; isDefault: boolean }>('GET', 'admin/kb'),
  saveKb: (articles: HelpArticle[]) => call<{ articles: HelpArticle[]; isDefault: boolean }>('PUT', 'admin/kb', { articles }),
  intake: () => call<{ items: IntakeItem[] }>('GET', 'admin/intake'),
  intakeTicket: (kind: 'error' | 'login', id: string) => call<{ ticket: SupportTicket }>('POST', 'admin/intake/ticket', { kind, id }),
};
export type SupportClient = typeof supportClient;
