// Sending a game invite somewhere on Plajah: into a chat (a GAME embed, so the bubble shows a Join
// card) or onto your feed (a post with `gameInviteEmbed`). Both carry the same /play/<code> link in
// their text, so older apps and notifications still get a tappable link.
import { auth } from '../firebase';
import { inviteLine, inviteUrl, type GameInvite } from './gameInvite';

export async function sendGameInviteToRoom(roomId: string, inv: GameInvite): Promise<void> {
  const { sendEmbedToRoom } = await import('../chat/chatActions');
  await sendEmbedToRoom(roomId, { kind: 'GAME', id: inv.code, game: inv.game, title: inviteLine(inv.host, inv.game), subtitle: inv.host },
    `${inviteLine(inv.host, inv.game)} 🎲 ${inviteUrl(inv.code)}`);
}

export interface GameInviteEmbed { v: 1; code: string; game: string; host: string }

export function sanitizeGameInviteEmbed(e: unknown): GameInviteEmbed | null {
  const x = e as GameInviteEmbed;
  if (!x || typeof x !== 'object' || x.v !== 1) return null;
  if (typeof x.code !== 'string' || !/^[A-Z0-9]{6}$/.test(x.code)) return null;
  if (typeof x.game !== 'string' || !/^[a-z]{2,20}$/.test(x.game)) return null;
  return { v: 1, code: x.code, game: x.game, host: String(x.host || '').slice(0, 80) };
}

/** A feed post anyone can Join from. The first friend takes the seat; later taps open a fresh lobby. */
export async function postGameInvite(inv: GameInvite): Promise<boolean> {
  const user = auth.currentUser; if (!user) return false;
  const { createPost } = await import('../backendService');
  const id = await createPost({
    text: `${inviteLine(inv.host, inv.game)} — tap Join to sit down.`,
    authorId: user.uid, authorName: user.displayName || inv.host, authorPhoto: user.photoURL || '',
    likesCount: 0, commentsCount: 0, timestamp: Date.now(), isPublic: true, tags: ['PlajahGames', 'GameInvite'],
    gameInviteEmbed: { v: 1, code: inv.code, game: inv.game, host: inv.host },
  } as any).catch(() => null);
  return !!id;
}
