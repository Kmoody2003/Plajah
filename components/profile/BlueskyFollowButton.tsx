import React, { useEffect, useState } from 'react';
import { auth } from '../../services/firebase';
import { bskyProfile, bskyFollow, bskyUnfollow } from '../../services/fediverse/blueskyClient';

/**
 * Follow a Plajah member's Bluesky account without leaving Plajah. Acts as the viewer's
 * connected Bluesky account (/api/fediverse/bluesky/c/follow). With no connected account
 * it opens their Bluesky profile instead and says how to connect.
 */
const BLUE = '#1185FE';

function cleanHandle(raw?: string): string {
  if (!raw) return '';
  let h = raw.trim().replace(/^https?:\/\/(www\.)?bsky\.app\/profile\//i, '').replace(/^@/, '').replace(/\/.*$/, '');
  if (h && !h.includes('.') && !h.startsWith('did:')) h = `${h}.bsky.social`;
  return /^(did:[a-z]+:[A-Za-z0-9._:%-]+|[A-Za-z0-9.-]+\.[A-Za-z]{2,})$/.test(h) ? h : '';
}

const ButterflyIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M5.2 3.6C7.8 5.5 10.6 9.4 12 11.4c1.4-2 4.2-5.9 6.8-7.8 1.9-1.4 5-2.5 5 1 0 .7-.4 5.8-.6 6.6-.8 2.9-3.7 3.6-6.3 3.2 4.5.8 5.7 3.3 3.2 5.9-4.7 4.8-6.8-1.2-7.3-2.8l-.8-2.1-.8 2.1c-.5 1.6-2.6 7.6-7.3 2.8-2.5-2.6-1.3-5.1 3.2-5.9-2.6.4-5.5-.3-6.3-3.2C.5 10.4.1 5.3.1 4.6c0-3.5 3.1-2.4 5.1-1z" />
  </svg>
);

interface Props {
  handle?: string;
  className?: string;
  /** Compact icon-plus-label pill (default) or a full-width row for menus. */
  variant?: 'pill' | 'row';
}

const BlueskyFollowButton: React.FC<Props> = ({ handle: rawHandle, className = '', variant = 'pill' }) => {
  const handle = cleanHandle(rawHandle);
  const [did, setDid] = useState<string | undefined>();
  const [followUri, setFollowUri] = useState<string | undefined>();
  const [following, setFollowing] = useState(false);
  const [noAccount, setNoAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!handle || !auth.currentUser) { setNoAccount(!auth.currentUser); return; }
    let live = true;
    bskyProfile(handle)
      .then(p => { if (!live) return; setDid(p.did); setFollowing(!!p.isFollowing); setFollowUri(p.followRecordUri); setNoAccount(false); })
      .catch((e: any) => { if (live && e?.code === 'NO_ACCOUNT') setNoAccount(true); });
    return () => { live = false; };
  }, [handle]);

  if (!handle) return null;
  const profileUrl = `https://bsky.app/profile/${handle}`;

  const onClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (noAccount || !did) {
      window.open(profileUrl, '_blank', 'noopener,noreferrer');
      setNote(auth.currentUser ? 'Connect Bluesky in Settings › Open networks to follow from Plajah.' : 'Sign in and connect Bluesky to follow from Plajah.');
      return;
    }
    setBusy(true); setNote('');
    try {
      if (following && followUri) { await bskyUnfollow(followUri); setFollowing(false); setFollowUri(undefined); }
      else { const r = await bskyFollow(did); setFollowing(r.isFollowing !== false); setFollowUri(r.followRecordUri); }
    } catch (err: any) {
      setNote(err?.message || "Couldn't reach Bluesky. Try again.");
    } finally { setBusy(false); }
  };

  const label = following ? 'Following on Bluesky' : 'Follow on Bluesky';
  const base = variant === 'row'
    ? 'w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[12px] font-bold text-left hover:bg-white/10 transition-colors'
    : 'inline-flex h-[34px] items-center gap-2 rounded-full px-4 text-[12px] font-bold transition-colors';
  const style: React.CSSProperties = variant === 'row'
    ? { color: following ? undefined : BLUE }
    : following
      ? { border: `1px solid ${BLUE}66`, color: BLUE, background: 'transparent' }
      : { background: BLUE, color: '#fff' };

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" onClick={onClick} disabled={busy} aria-pressed={following} title={`@${handle} on Bluesky`} className={`${base} ${busy ? 'opacity-60' : ''} ${className}`} style={style}>
        <ButterflyIcon />
        <span>{busy ? 'Working…' : label}</span>
      </button>
      {note && <span role="status" className="text-[11px] opacity-70 max-w-[260px]">{note}</span>}
    </span>
  );
};

export default BlueskyFollowButton;
