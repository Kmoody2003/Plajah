// Inline reply thread under a network post in Plajah Social (Bluesky, Threads, Mastodon).
//
// Plajah posts have always shown their comment thread right under the post; a post from another network only had a
// compose box, so you could answer a conversation you couldn't read. This reads the replies where the post sits:
//   • Bluesky — the connected account's view of the thread, or the public AppView when there's no account
//     (the Discover feed everyone sees before connecting).
//   • Threads — the conversation through the connected Threads account.
//   • Mastodon — the status context, read publicly from the server the post lives on.
// Replies render as compact comments (two levels deep); anything deeper opens the full thread.

import React, { useCallback, useEffect, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { Heart, MessageSquare, Loader2, ExternalLink, PenLine } from 'lucide-react';
import { auth } from '../../services/firebase';
import type { FediversePost } from '../../services/fediverse/types';
import { bskyThread, bskyPublicThread } from '../../services/fediverse/blueskyClient';
import { mapStatus } from '../../services/fediverse/mastodon';
import { stripHtml } from '../FediversePostCard';

interface ReplyNode { post: FediversePost; replies: ReplyNode[] }

const SHOW_FIRST = 4;
const MAX_DEPTH = 2;

async function loadBluesky(post: FediversePost): Promise<ReplyNode[]> {
  if (post.accountId !== 'public') {
    try { return (await bskyThread(post.uri)).replies; } catch { /* account expired / signed out → read it publicly */ }
  }
  return (await bskyPublicThread(post.uri)).replies;
}

async function loadThreads(post: FediversePost): Promise<ReplyNode[]> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to read Threads replies.');
  const res = await fetch(`/api/fediverse/threads/c/post/${encodeURIComponent(post.id)}?accountId=${encodeURIComponent(post.accountId)}`, {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'Could not load replies');
  const flat: FediversePost[] = (json.replies ?? []).filter((r: FediversePost) => r.id !== post.id);
  return nest(flat, post.id);
}

async function loadMastodon(post: FediversePost): Promise<ReplyNode[]> {
  // The context is read from the server the post LIVES on (its uri), with that server's own status id — the id we
  // hold is the viewer's home-instance copy. Mastodon serves public context without a token.
  const m = /^(https:\/\/[^/]+)\/(?:users\/[^/]+\/statuses|@[^/]+)\/(\d+)/.exec(post.uri || post.url || '');
  if (!m) throw new Error('Replies for this server open on the network.');
  const [, origin, id] = m;
  const res = await fetch(`${origin}/api/v1/statuses/${id}/context`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('This server keeps its replies private.');
  const ctx = await res.json();
  const flat = ((ctx?.descendants ?? []) as Record<string, unknown>[]).map(s => mapStatus(s, post.accountId));
  return nest(flat, id);
}

/** Flat reply list (each knows its parent) → tree under `rootId`, oldest first like a comment thread. */
function nest(flat: FediversePost[], rootId: string): ReplyNode[] {
  const byParent = new Map<string, FediversePost[]>();
  for (const p of flat) {
    const parent = p.inReplyToId || rootId;
    byParent.set(parent, [...(byParent.get(parent) ?? []), p]);
  }
  const build = (id: string, seen: Set<string>): ReplyNode[] =>
    (byParent.get(id) ?? []).filter(p => !seen.has(p.id)).sort((a, b) => a.createdAt - b.createdAt)
      .map(p => ({ post: p, replies: build(p.id, new Set([...seen, p.id])) }));
  const tree = build(rootId, new Set([rootId]));
  // Threads' conversation can omit parent ids; anything not reachable still shows at the top level.
  if (!tree.length && flat.length) return flat.map(p => ({ post: p, replies: [] }));
  return tree;
}

const countAll = (nodes: ReplyNode[]): number => nodes.reduce((n, x) => n + 1 + countAll(x.replies), 0);

const ReplyRow: React.FC<{ node: ReplyNode; depth: number; onOpenThread: (p: FediversePost) => void }> = ({ node, depth, onOpenThread }) => {
  const p = node.post;
  const text = stripHtml(p.content || p.contentText || '');
  const img = p.media.find(m => m.type === 'image');
  return (
    <div className={depth > 0 ? 'ml-5 pl-3 border-l border-white/10' : ''}>
      <div className="flex gap-2.5 py-2">
        {p.authorAvatarUrl
          ? <img src={p.authorAvatarUrl} alt="" className="w-7 h-7 rounded-full object-cover shrink-0" referrerPolicy="no-referrer" />
          : <div className="w-7 h-7 rounded-full bg-white/10 shrink-0" />}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-[12.5px] font-bold text-white/90 truncate">{p.authorDisplayName || p.authorHandle}</span>
            <span className="text-[11px] text-white/35 truncate">{p.authorHandle}</span>
            <span className="text-[11px] text-white/25 shrink-0">· {formatDistanceToNow(p.createdAt, { addSuffix: false })}</span>
          </div>
          {text && <p className="text-[13px] leading-snug text-white/80 whitespace-pre-wrap break-words mt-0.5">{text}</p>}
          {img && <img src={img.previewUrl || img.url} alt={img.altText || ''} className="mt-1.5 max-h-48 rounded-lg object-cover" />}
          <div className="flex items-center gap-3 mt-1 text-[11px] text-white/35">
            {p.likeCount > 0 && <span className="flex items-center gap-1"><Heart size={11} />{p.likeCount}</span>}
            {p.replyCount > 0 && <span className="flex items-center gap-1"><MessageSquare size={11} />{p.replyCount}</span>}
          </div>
        </div>
      </div>
      {node.replies.length > 0 && (depth < MAX_DEPTH - 1
        ? node.replies.map(r => <ReplyRow key={r.post.uri || r.post.id} node={r} depth={depth + 1} onOpenThread={onOpenThread} />)
        : <button onClick={() => onOpenThread(p)} className="ml-5 mb-1 text-[11px] font-bold text-sky-400 hover:underline">
            Continue this thread ({countAll(node.replies)}) →
          </button>)}
    </div>
  );
};

export interface ExternalRepliesProps {
  post: FediversePost;
  /** Bumped after the viewer posts a reply, so the thread reloads with it. */
  reloadKey?: number;
  /** Open the whole conversation (in-app Bluesky thread, or the post on its network). */
  onOpenThread: (p: FediversePost) => void;
  /** Show the compose box (null when the viewer can't reply from here). */
  onWriteReply: (() => void) | null;
  writeLabel?: string;
}

const ExternalReplies: React.FC<ExternalRepliesProps> = ({ post, reloadKey = 0, onOpenThread, onWriteReply, writeLabel }) => {
  const [nodes, setNodes] = useState<ReplyNode[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(() => {
    setErr(null);
    const run = post.protocol === 'bluesky' ? loadBluesky(post) : post.protocol === 'threads' ? loadThreads(post) : loadMastodon(post);
    run.then(setNodes).catch(e => { setErr(e?.message || 'Could not load replies'); setNodes(n => n ?? []); });
  }, [post]);
  useEffect(() => { load(); }, [load, reloadKey]);

  const visible = nodes ? (showAll ? nodes : nodes.slice(0, SHOW_FIRST)) : [];
  return (
    <div className="mt-2 rounded-2xl bg-white/[0.03] border border-white/[0.06] px-3 py-1.5">
      {nodes === null ? (
        <div className="flex items-center gap-2 py-3 text-[12px] text-white/40"><Loader2 size={14} className="animate-spin" />Loading replies…</div>
      ) : (
        <>
          {visible.map(n => <ReplyRow key={n.post.uri || n.post.id} node={n} depth={0} onOpenThread={onOpenThread} />)}
          {!nodes.length && !err && <p className="py-2.5 text-[12px] text-white/40">No replies yet{onWriteReply ? ' — start the conversation.' : '.'}</p>}
          {err && <p className="py-2 text-[12px] text-white/40">{err} <button onClick={load} className="text-sky-400 font-bold hover:underline">Retry</button></p>}
          <div className="flex items-center gap-3 flex-wrap py-1.5 border-t border-white/[0.06] mt-1">
            {nodes.length > SHOW_FIRST && (
              <button onClick={() => setShowAll(s => !s)} className="text-[12px] font-bold text-white/60 hover:text-white">
                {showAll ? 'Show fewer' : `Show ${nodes.length - SHOW_FIRST} more ${nodes.length - SHOW_FIRST === 1 ? 'reply' : 'replies'}`}
              </button>
            )}
            {onWriteReply && (
              <button onClick={onWriteReply} className="flex items-center gap-1.5 text-[12px] font-bold text-sky-400 hover:underline">
                <PenLine size={12} />{writeLabel || 'Write a reply'}
              </button>
            )}
            <button onClick={() => onOpenThread(post)} className="ml-auto flex items-center gap-1 text-[11px] text-white/35 hover:text-white/70">
              Full thread <ExternalLink size={11} />
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default ExternalReplies;
