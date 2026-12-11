// The Follow button on a post header — Plajah posts and network posts alike.
// Solid and labelled so it reads at a glance in the feed; once following it steps back to a quiet outline.

import React from 'react';
import { UserPlus, UserCheck, Loader2 } from 'lucide-react';

export interface FollowPillProps {
  following: boolean;
  busy?: boolean;
  onClick: (e: React.MouseEvent) => void;
  /** Tooltip, e.g. "Follow on Bluesky". */
  title?: string;
}

const FollowPill: React.FC<FollowPillProps> = ({ following, busy, onClick, title }) => (
  <button
    type="button"
    onClick={e => { e.stopPropagation(); onClick(e); }}
    disabled={busy}
    title={title ?? (following ? 'Following — tap to unfollow' : 'Follow')}
    aria-pressed={following}
    className={`shrink-0 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-[12px] font-black tracking-wide transition-all active:scale-95 disabled:opacity-60 touch-manipulation ${
      following
        ? 'border border-white/20 text-white/70 hover:border-red-400/50 hover:text-red-300'
        : 'bg-gradient-to-r from-[#D40055] to-[#FF8C00] text-white shadow-[0_2px_14px_rgba(255,120,0,0.35)] hover:brightness-110'
    }`}
  >
    {busy ? <Loader2 size={13} className="animate-spin" /> : following ? <UserCheck size={13} /> : <UserPlus size={13} />}
    {following ? 'Following' : 'Follow'}
  </button>
);

export default FollowPill;
