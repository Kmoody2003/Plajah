// Weaving posts from the networks (Bluesky, Threads, Mastodon, Audius) into the Plajah timeline.
//
// The native timeline is a list of entries (posts, cards, discovery modules). `weaveExternalEntries` mixes the
// outside posts in evenly: one after every N Plajah posts, rotating networks so no network stacks up, newest
// first within each network. Slotting by time (mergeExternalEntries, kept for reference) clumped them: network
// posts are usually newer than most Plajah posts, so they all landed in one block at the top.

import type { FediversePost } from './fediverse/types';

export interface ExternalEntry { type: 'external'; key: string; post: FediversePost }

/** Posts worth showing in the main timeline: top-level, not already on Plajah as the author's own native post. */
export function selectExternalForFeed(
  posts: readonly FediversePost[],
  nativePosts: readonly { fediverse?: { posts?: { uri?: string; url?: string }[] } }[],
  opts: { max?: number } = {},
): FediversePost[] {
  // A Plajah post shared out to Bluesky comes back in the user's own timeline — it must not appear twice.
  const crossposted = new Set<string>();
  for (const p of nativePosts) for (const x of p.fediverse?.posts ?? []) { if (x.uri) crossposted.add(x.uri); if (x.url) crossposted.add(x.url); }
  const seen = new Set<string>();
  const out: FediversePost[] = [];
  for (const p of posts) {
    if (p.inReplyToUri || p.inReplyToId) continue;        // replies are conversation fragments without their parent
    if (crossposted.has(p.uri) || crossposted.has(p.url)) continue;
    const key = `${p.protocol}:${p.uri}`;
    if (seen.has(key)) continue; seen.add(key);
    out.push(p);
  }
  out.sort((a, b) => b.createdAt - a.createdAt);
  return out.slice(0, opts.max ?? 60);
}

/** Insert external posts among native entries by timestamp. Entries without a timestamp (cards, modules) stay put. */
export function mergeExternalEntries<E extends { type: string }>(
  entries: readonly E[],
  external: readonly FediversePost[],
  nativeTime: (entry: E) => number | null,
): (E | ExternalEntry)[] {
  if (!external.length) return entries as (E | ExternalEntry)[];
  const queue = [...external]; // newest first
  const out: (E | ExternalEntry)[] = [];
  const emit = (p: FediversePost) => out.push({ type: 'external', key: `ext:${p.protocol}:${p.uri}`, post: p });
  for (const e of entries) {
    const t = nativeTime(e);
    if (t !== null) while (queue.length && queue[0].createdAt > t) emit(queue.shift()!);
    out.push(e);
  }
  // Anything older than every native post trails the list (only the first few, so it never swamps a short timeline).
  for (const p of queue.slice(0, 3)) emit(p);
  return out;
}

/**
 * Order outside posts so networks take turns (Bluesky, Audius, Threads, Mastodon…), newest first within each.
 * The network with the newest post leads.
 */
export function roundRobinByNetwork(posts: readonly FediversePost[]): FediversePost[] {
  const groups = new Map<string, FediversePost[]>();
  for (const p of [...posts].sort((a, b) => b.createdAt - a.createdAt)) {
    const k = String(p.protocol);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(p);
  }
  const lanes = [...groups.values()];
  const out: FediversePost[] = [];
  for (let i = 0; lanes.some(l => i < l.length); i++) for (const l of lanes) if (i < l.length) out.push(l[i]);
  return out;
}

/**
 * Mix outside posts evenly between Plajah posts: one after every `every` native posts (cards and modules don't
 * count), networks rotating. Positions depend only on the post count before them, so loading the next page of
 * Plajah posts appends without reshuffling what's on screen. Left-over outside posts (short Plajah timelines)
 * follow at the end, up to `tail`.
 */
export function weaveExternalEntries<E extends { type: string }>(
  entries: readonly E[],
  external: readonly FediversePost[],
  opts: { every?: number; tail?: number; isPost?: (e: E) => boolean } = {},
): (E | ExternalEntry)[] {
  if (!external.length) return entries as (E | ExternalEntry)[];
  const every = Math.max(1, Math.floor(opts.every ?? 1));
  const isPost = opts.isPost ?? ((e: E) => e.type === 'post');
  const queue = roundRobinByNetwork(external);
  const out: (E | ExternalEntry)[] = [];
  const emit = (p: FediversePost) => out.push({ type: 'external', key: `ext:${p.protocol}:${p.uri}`, post: p });
  let posts = 0;
  for (const e of entries) {
    out.push(e);
    if (isPost(e) && ++posts % every === 0 && queue.length) emit(queue.shift()!);
  }
  for (const p of queue.slice(0, opts.tail ?? 8)) emit(p);
  return out;
}
