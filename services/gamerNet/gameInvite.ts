// Game invites for the Parlor table games: one link, one sentence, every way to send it.
// The link is https://<site>/play/<CODE>; the server gives it a preview card that reads
// "<host> has invited you to play <game> with them on Plajah", and opening it seats the friend
// at the table (or opens a fresh lobby if the seat was taken). Chat cards and posts carry the
// same code in a `gameInvite` field so they render a Join button instead of a bare link.
// Titles kept here (not imported from the rules modules) so chat and the feed stay light.
const TITLES: Record<string, string> = {
  chess: 'Chess', checkers: 'Checkers', dominoes: 'Dominoes', spades: 'Spades', euchre: 'Euchre', bidwhist: 'Bid Whist',
  tunk: 'Tunk', hearts: 'Hearts', holdem: "Texas Hold'em", pool8: '8-ball pool', pool9: '9-ball pool',
};

export interface GameInvite { code: string; game: string; title: string; host: string; hostUid?: string; at?: number }

/** sessionStorage key GamesView reads on mount; the event covers a GamesView that is already open. */
export const JOIN_GAME_KEY = 'plajah.joinGame';
export const JOIN_GAME_EVENT = 'plajah:join-game';

const ORIGIN = () => (typeof window !== 'undefined' && /^https?:/.test(window.location.origin) ? window.location.origin : 'https://plajah.com');

export const gameTitle = (game: string): string => TITLES[game] ?? 'a game';

export const inviteUrl = (code: string): string => `${ORIGIN()}/play/${encodeURIComponent(code)}`;

/** The one sentence every invite carries: "Kenne has invited you to play Spades with them on Plajah". */
export const inviteLine = (host: string, game: string): string =>
  `${(host || 'A friend').trim()} has invited you to play ${gameTitle(game)} with them on Plajah`;

export const inviteMessage = (inv: Pick<GameInvite, 'host' | 'game' | 'code'>): string =>
  `${inviteLine(inv.host, inv.game)} 🎲 Tap to join: ${inviteUrl(inv.code)}`;

export const isPhone = (): boolean =>
  typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent)));

/** sms: link with the message filled in. iOS wants `&body=`, Android `?body=`. */
export const smsHref = (text: string): string => {
  const ios = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Mac/.test(navigator.userAgent);
  return `sms:${ios ? '&' : '?'}body=${encodeURIComponent(text)}`;
};

export const canNativeShare = (): boolean => typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/** System share sheet (WhatsApp, Messenger, mail…). Resolves false if cancelled or unavailable. */
export async function nativeShare(inv: Pick<GameInvite, 'host' | 'game' | 'code'>): Promise<boolean> {
  if (!canNativeShare()) return false;
  try {
    await navigator.share({ title: `Play ${gameTitle(inv.game)} on Plajah`, text: inviteLine(inv.host, inv.game), url: inviteUrl(inv.code) });
    return true;
  } catch { return false; }
}

export async function copyInvite(inv: Pick<GameInvite, 'host' | 'game' | 'code'>): Promise<boolean> {
  try { await navigator.clipboard.writeText(inviteMessage(inv)); return true; } catch { return false; }
}

/** Reads /play/CODE or ?join=CODE from the address bar. */
export function inviteCodeFromUrl(loc: { pathname: string; search: string } = window.location): string | null {
  const m = /^\/play\/([A-Za-z0-9]{6})\/?$/.exec(loc.pathname);
  const raw = m?.[1] ?? new URLSearchParams(loc.search).get('join');
  const code = (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === 6 ? code : null;
}

/** Ask the Games page to seat this player at an invite table (from chat, a post or a link). */
export function requestJoinGame(code: string, game?: string): void {
  const v = JSON.stringify({ code, game: game ?? '' });
  try { sessionStorage.setItem(JOIN_GAME_KEY, v); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(JOIN_GAME_EVENT, { detail: { code, game } }));
}

export function takePendingJoin(): { code: string; game: string } | null {
  try {
    const v = sessionStorage.getItem(JOIN_GAME_KEY);
    if (!v) return null;
    sessionStorage.removeItem(JOIN_GAME_KEY);
    const o = JSON.parse(v);
    return o && typeof o.code === 'string' ? { code: o.code, game: String(o.game || '') } : null;
  } catch { return null; }
}
