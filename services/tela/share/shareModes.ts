// services/tela/share/shareModes.ts — the two ways a shared Tela document opens, and what a viewer may send back.
//
// Viewer (the default): a streamlined reader with zoom and page scroll. Signature, initials, date, form and
// assignment-answer fields stay live, and what the person fills in goes to the server as their response
// (routes/coeditSecurity.ts → coedit/{pid}/responses/{uid}); the owner's or an editor's Tela then folds each
// response into the document as a row of its Base.
// Editor: the full Tela UI, for the owner and people the owner made an editor. Firestore rules refuse live edits
// from anyone else (firestore.ops.rules coWriter), so a viewer holding an editor link still gets the viewer.
//
// Pure: no Firebase, no DOM. The server and the browser both use it.

import { CANVAS_BRAND } from '../telaBrand';
export type TelaShareMode = 'view' | 'edit';
export type TelaShareRole = 'owner' | 'editor' | 'commenter' | 'viewer';

/** The role picker in the share panel, in the order shown. Viewer comes first: it's the default. */
export const TELA_SHARE_ROLES = ['viewer', 'editor'] as const;
export const TELA_DEFAULT_SHARE_ROLE = 'viewer' as const;
export const TELA_SHARE_ROLE_LABEL: Record<(typeof TELA_SHARE_ROLES)[number] | 'commenter', string> = {
  viewer: 'Viewer: reads, signs, answers',
  editor: `Editor: full ${CANVAS_BRAND}`,
  commenter: 'Viewer: reads, signs, answers',
};

export const canOpenEditor = (role: TelaShareRole | '' | undefined | null) => role === 'owner' || role === 'editor';

/** What a link actually opens for this person: the editor only when they asked for it and hold the right. */
export function effectiveMode(role: TelaShareRole | '' | undefined | null, requested: TelaShareMode | null | undefined): TelaShareMode {
  return requested === 'edit' && canOpenEditor(role) ? 'edit' : 'view';
}

export function telaShareLink(origin: string, localId: string, mode: TelaShareMode = 'view'): string {
  return `${origin.replace(/\/+$/, '')}/?view=tela&doc=${encodeURIComponent(localId)}&mode=${mode}`;
}

export function readTelaShareLink(search: string): { localId: string; mode: TelaShareMode; key?: string } | null {
  const q = new URLSearchParams(search);
  const localId = q.get('doc') || '';
  if (q.get('view') !== 'tela' || !localId || localId.length > 200 || /[/\\]/.test(localId)) return null;
  // k: an "anyone with the link" token (services/tela/share/docLinks.ts).
  const key = q.get('k') || '';
  return { localId, mode: q.get('mode') === 'edit' ? 'edit' : 'view', ...(/^[A-Za-z0-9_-]{22,64}$/.test(key) ? { key } : {}) };
}

// ── Responses ───────────────────────────────────────────────────────────────

/** A drawn or typed signature (or initials), kept as a field value in a Base row. */
export interface TelaSignatureValue { kind: 'signature' | 'initials'; method: 'drawn' | 'typed'; data: string; name: string; at: number }

export const encodeSignature = (s: TelaSignatureValue) => JSON.stringify({ sig: 1, ...s });
export function decodeSignature(v: string | undefined | null): TelaSignatureValue | null {
  if (!v || v[0] !== '{') return null;
  try {
    const o = JSON.parse(v);
    if (o?.sig !== 1 || (o.method !== 'drawn' && o.method !== 'typed') || typeof o.data !== 'string') return null;
    return { kind: o.kind === 'initials' ? 'initials' : 'signature', method: o.method, data: o.data, name: String(o.name || ''), at: Number(o.at) || 0 };
  } catch {
    return null;
  }
}

/** One submission from the viewer: the values of one Form, keyed by the Base's field ids. */
export interface TelaShareResponse {
  id: string;
  formDeviceId: string;
  baseDeviceId: string;
  values: Record<string, string>;
  submittedAt: number;
  openedAt?: number;
}

/** Everything one person sent back on one document. The server stamps uid, name and times. */
export interface TelaResponseSheet {
  uid: string;
  name: string;
  responses: TelaShareResponse[];
  /** Response ids already written into the document by the owner or an editor. */
  folded: string[];
  updatedAt: number;
}

export const RESPONSE_LIMITS = { perPerson: 40, fields: 80, valueChars: 16000, idChars: 120 } as const;

const okId = (s: unknown): s is string => typeof s === 'string' && !!s && s.length <= RESPONSE_LIMITS.idChars && /^[A-Za-z0-9_.:-]+$/.test(s);

/** Checks a response from the browser. Returns the clean copy, or why it was refused. */
export function cleanResponse(input: unknown, now = Date.now()): { ok: true; response: TelaShareResponse } | { ok: false; error: string } {
  const r = (input || {}) as Record<string, unknown>;
  if (!okId(r.id) || !okId(r.formDeviceId) || !okId(r.baseDeviceId)) return { ok: false, error: 'Bad request.' };
  const raw = r.values && typeof r.values === 'object' && !Array.isArray(r.values) ? (r.values as Record<string, unknown>) : null;
  if (!raw) return { ok: false, error: 'Bad request.' };
  const entries = Object.entries(raw).filter(([, v]) => typeof v === 'string' && v !== '');
  if (!entries.length) return { ok: false, error: 'Fill in at least one field first.' };
  if (entries.length > RESPONSE_LIMITS.fields) return { ok: false, error: 'Too many fields.' };
  const values: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (!okId(k)) return { ok: false, error: 'Bad request.' };
    if ((v as string).length > RESPONSE_LIMITS.valueChars) return { ok: false, error: 'One of the answers is too long.' };
    values[k] = v as string;
  }
  const openedAt = Number(r.openedAt);
  return {
    ok: true,
    response: { id: r.id, formDeviceId: r.formDeviceId, baseDeviceId: r.baseDeviceId, values, submittedAt: now, ...(openedAt > 0 && openedAt <= now ? { openedAt } : {}) },
  };
}

/** Adds (or replaces, same id) a response on a person's sheet. A response already folded into the document stays as it was. */
export function addResponse(sheet: TelaResponseSheet | null, uid: string, name: string, response: TelaShareResponse, now = Date.now()): { ok: true; sheet: TelaResponseSheet } | { ok: false; error: string } {
  const base: TelaResponseSheet = sheet ? { ...sheet, responses: [...(sheet.responses || [])], folded: [...(sheet.folded || [])] } : { uid, name, responses: [], folded: [], updatedAt: now };
  if (base.folded.includes(response.id)) return { ok: false, error: 'That response was already added to the document.' };
  const rest = base.responses.filter((x) => x.id !== response.id);
  if (rest.length >= RESPONSE_LIMITS.perPerson) return { ok: false, error: `You can send ${RESPONSE_LIMITS.perPerson} responses on one document.` };
  return { ok: true, sheet: { ...base, uid, name, responses: [...rest, response], updatedAt: now } };
}

/** Who may read which sheets: the owner and editors read everyone's; anyone else only their own. */
export const canReadAllResponses = canOpenEditor;

/** Responses not yet in the document, oldest first, across sheets. */
export function pendingResponses(sheets: TelaResponseSheet[]): Array<TelaShareResponse & { uid: string; name: string }> {
  return sheets
    .flatMap((s) => (s.responses || []).filter((r) => !(s.folded || []).includes(r.id)).map((r) => ({ ...r, uid: s.uid, name: s.name })))
    .sort((a, b) => a.submittedAt - b.submittedAt);
}
