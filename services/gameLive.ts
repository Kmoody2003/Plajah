/**
 * gameLive — the Reello side of streaming from a game: makes the stream, announces it, keeps it marked live and ends it.
 * Used by IframeGameFrame (a Playkit game asks for it) and StreamAnyGame (any window on the computer).
 * The picture itself is made and sent by playkit/live.
 */
import { doc, setDoc, updateDoc, getDoc } from 'firebase/firestore';
import { allocateChannelNumber, auth, createPost, db, notifyFollowers } from './backendService';
import { endLiveDiscovery, endLiveDiscoveryByStream, heartbeatLiveDiscovery, publishLiveDiscovery } from './liveStreamService';
import { HEARTBEAT_INTERVAL_MS } from './liveFeedLiveness';

export interface GameLive { streamId: string; end(): Promise<void> }

export async function startGameLive(o: { title: string; gameId: string }): Promise<GameLive> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to go live.');
  const me = (await getDoc(doc(db, 'users', user.uid))).data() as { isChild?: boolean; accountType?: string } | undefined;
  if (me?.isChild || me?.accountType === 'CHILD') throw new Error('Going live is not available on child accounts.');
  const streamId = `game_${crypto.randomUUID().replace(/-/g, '')}`, title = o.title.trim().slice(0, 90) || 'Live game';
  await setDoc(doc(db, 'streams', streamId), { title, ownerName: user.displayName || 'Creator', ownerUid: user.uid, viewerCount: 0, totalViews: 0, peakViewers: 0, startedAt: Date.now(), isLive: true, gameId: o.gameId.slice(0, 60) });
  let feedId: string | null = null, beat: ReturnType<typeof setInterval> | null = null, over = false;
  const announce = async () => {
    const channelNumber = await allocateChannelNumber(user.uid).catch(() => null);
    feedId = await publishLiveDiscovery({ streamId, title, ownerName: user.displayName || 'Creator', ownerPhoto: user.photoURL || '', isPublic: true, ...(typeof channelNumber === 'number' ? { channelNumber } : {}) }) as string | null;
    if (over) { if (feedId) endLiveDiscovery(feedId); return; }
    if (feedId) { heartbeatLiveDiscovery(feedId); beat = setInterval(() => heartbeatLiveDiscovery(feedId!), HEARTBEAT_INTERVAL_MS); }
    createPost({ text: `🔴 Live now: ${title}`, isLiveNow: true, liveStreamId: streamId } as any).catch(() => {});
    notifyFollowers(user.uid, 'CONTENT', '🔴 Live Now', `${user.displayName || 'A creator you follow'} is live: ${title}`, 'LIVE_HUB', streamId).catch(() => {});
  };
  void announce().catch(e => console.warn('[live] could not announce the stream', e));
  return {
    streamId,
    async end() {
      if (over) return; over = true;
      if (beat) clearInterval(beat);
      if (feedId) endLiveDiscovery(feedId);
      endLiveDiscoveryByStream(streamId);
      await updateDoc(doc(db, 'streams', streamId), { isLive: false, endedAt: Date.now() }).catch(() => {});
    },
  };
}
