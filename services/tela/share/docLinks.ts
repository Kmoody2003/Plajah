// services/tela/share/docLinks.ts — "anyone with the link" for a Tela document.
//
// The owner turns a link on from the Share panel. The link carries a random token (?k=…); the server keeps
// docLinks/{pid} = { token, access, ownerId, … } where no client can read it (no Firestore rule = denied).
//   view  anyone holding the link, signed in or not, opens the streamlined reader. Nobody is added to the doc.
//   edit  a signed-in person holding the link joins the document as an Editor (coedit membership), then gets full
//         Tela. Signed out, an edit link still opens the reader and asks them to sign in to edit.
// Turning the link off (or making a new one) ends it at once: every open and every picture request checks it.
// Images in the doc live behind /api/tela-media; the copy a link viewer receives has ?k=<token> on each media URL,
// and the media route lets that token read only the media pids the linked document itself refers to.
//
// Pure: no Firebase, no DOM. The server (routes/docLinks.ts, routes/coeditSecurity.ts) and the browser both use it.

export type DocLinkAccess = 'view' | 'edit';

export interface DocLink {
  pid: string;
  kind: string;
  localId: string;
  ownerId: string;
  token: string;
  access: DocLinkAccess;
  createdAt: number;
  updatedAt: number;
}

/** What an owner sees about their own link (the token is theirs to copy). */
export interface DocLinkInfo { token: string; access: DocLinkAccess; createdAt: number; updatedAt: number }

/** What GET /api/doc-links/open/:token returns. */
export interface DocLinkOpen {
  pid: string;
  localId: string;
  kind: string;
  title: string;
  ownerName: string;
  access: DocLinkAccess;
  updatedAt: number;
  /** The document JSON as stored, media URLs already carrying the link key. */
  json: string;
  /** The caller is already the owner or a live member: the normal shared flow applies. */
  member: boolean;
}

/** Link kinds the server can open. Only Tela has a reader today. */
export const LINKABLE_KINDS = ['tela'] as const;

const TOKEN = /^[A-Za-z0-9_-]{22,64}$/;
export const isLinkToken = (s: unknown): s is string => typeof s === 'string' && TOKEN.test(s);
export const isLinkAccess = (s: unknown): s is DocLinkAccess => s === 'view' || s === 'edit';

/** Splits a creative project id ("tela__tela_123_abc") into kind + localId; null when it isn't linkable. */
export function linkablePid(pid: unknown): { kind: string; localId: string } | null {
  if (typeof pid !== 'string' || pid.length > 240 || /[/\\]/.test(pid)) return null;
  const at = pid.indexOf('__');
  if (at <= 0) return null;
  const kind = pid.slice(0, at);
  const localId = pid.slice(at + 2);
  if (!localId || !(LINKABLE_KINDS as readonly string[]).includes(kind)) return null;
  return { kind, localId };
}

export function docLinkUrl(origin: string, localId: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/?view=tela&doc=${encodeURIComponent(localId)}&k=${encodeURIComponent(token)}`;
}

/** Puts ?k=<token> on every /api/tela-media URL in a stored document (replacing any key already there). */
export function withLinkKey(json: string, token: string): string {
  if (!isLinkToken(token)) return json;
  return json.replace(/(\/api\/tela-media\/[^"'\\\s?#)]+)(\?[^"'\\\s#)]*)?/g, (_m, path: string, q: string | undefined) => {
    const rest = (q ? q.slice(1).split('&') : []).filter((p) => p && !p.startsWith('k='));
    return `${path}?${[...rest, `k=${token}`].join('&')}`;
  });
}
