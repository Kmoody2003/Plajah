import { ref as storageRef, uploadBytes } from 'firebase/storage';
import { storage } from './firebase';
import { gatedRef } from './sanctuaryMediaCore';
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, orderBy, limit, addDoc, increment, arrayUnion, arrayRemove, type QueryConstraint } from 'firebase/firestore';
import { onSnapshot } from './safeSnapshot';
import { db, auth } from './firebase';
import { DEMO_SANCTUARY_ID } from '../data/demoShowcase';
import { DEMO_SANCTUARY_TIERS, DEMO_SANCTUARY_CONTENT } from '../data/sanctuaryDemo';
import type {
  SanctuaryTier, SanctuaryMembership, SanctuaryExclusiveContent,
  SanctuaryCreatorConfig, Sanctuary, SanctuaryPost, SanctuaryPurchase,
  SanctuaryGate, SanctuaryAccessType, SanctuaryChatMessage,
  SanctuaryGalleryItem, SanctuaryEvent, SanctuaryPledge,
} from '../types';
import type {
  BackstageBenefitFulfillmentMap, BackstageCollection, BackstageComment,
  BackstageMembership, BackstagePayoutStatus, BackstagePoll, BackstagePost,
  BackstageSanctuary, BackstageTier,
} from './sanctuary/backstageTypes';

const stripUndefined = <T extends Record<string, any>>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

// ── TIERS ─────────────────────────────────────────────────────────────────────

export const saveSanctuaryTier = async (tier: Omit<BackstageTier, 'id' | 'memberCount' | 'createdAt'>): Promise<string> => {
  if (!auth.currentUser) throw new Error('Not authenticated');
  const ref = doc(collection(db, 'sanctuaryTiers'));
  const now = Date.now();
  const full: BackstageTier = stripUndefined({
    ...tier,
    id: ref.id,
    // Honor an explicit creatorId (org-owned sanctuaries) — falls back to the user.
    creatorId: tier.creatorId || auth.currentUser.uid,
    memberCount: 0,
    createdAt: now,
  }) as BackstageTier;
  await setDoc(ref, full);
  return ref.id;
};

export const updateSanctuaryTier = async (tierId: string, updates: Partial<BackstageTier>): Promise<void> => {
  await updateDoc(doc(db, 'sanctuaryTiers', tierId), stripUndefined({ ...updates }));
};

export const deleteSanctuaryTier = async (tierId: string): Promise<void> => {
  await deleteDoc(doc(db, 'sanctuaryTiers', tierId));
};

export const archiveSanctuaryTier = async (tierId: string, archived: boolean): Promise<void> => {
  await updateDoc(doc(db, 'sanctuaryTiers', tierId), { archived, isActive: !archived });
};

export const reorderSanctuaryTiers = async (orderedTierIds: string[]): Promise<void> => {
  await Promise.all(
    orderedTierIds.map((id, idx) => updateDoc(doc(db, 'sanctuaryTiers', id), { sortOrder: idx })),
  );
};

export const fetchCreatorTiers = async (creatorId: string): Promise<SanctuaryTier[]> => {
  const q = query(
    collection(db, 'sanctuaryTiers'),
    where('creatorId', '==', creatorId),
    where('isActive', '==', true),
    orderBy('sortOrder', 'asc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as SanctuaryTier));
};

export const listenToCreatorTiers = (creatorId: string, callback: (tiers: BackstageTier[]) => void) => {
  // Always-on demo sanctuary: serve seeded tiers in-memory (no Firestore) so the redesign shows full.
  if (creatorId === DEMO_SANCTUARY_ID) { callback(DEMO_SANCTUARY_TIERS); return () => {}; }
  const q = query(
    collection(db, 'sanctuaryTiers'),
    where('creatorId', '==', creatorId),
    orderBy('sortOrder', 'asc'),
  );
  return onSnapshot(q,
    snap => { callback(snap.docs.map(d => ({ id: d.id, ...d.data() } as BackstageTier))); },
    err => console.warn('[sanctuary] tiers listener:', err.message),
  );
};

// ── MEMBERSHIPS ───────────────────────────────────────────────────────────────

/** Authenticated POST to the API (memberships are server-written; see firestore.rules). */
async function sanctuaryApi<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Sign in to continue');
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || 'Something went wrong');
  return data as T;
}

/**
 * Join a FREE tier. The server checks the tier really is free and writes the membership
 * (`sanctuaryMemberships/{creatorId}_{uid}`); paid tiers go through startSanctuaryTierCheckout.
 */
export const joinSanctuaryTier = async (
  tier: SanctuaryTier,
  billingCycle: 'MONTHLY' | 'ANNUAL' = 'MONTHLY',
): Promise<string> => {
  if (!auth.currentUser) throw new Error('Not authenticated');
  const { id } = await sanctuaryApi<{ id: string }>('/api/sanctuary/join-free', { tierId: tier.id, billingCycle });
  return id;
};

/**
 * Cancel a membership. Free → ends now. Paid → the Stripe subscription stops renewing and access
 * lasts until the paid period ends (`endsAt`); the webhook ends the membership then.
 */
export const cancelMembership = async (creatorId: string): Promise<{ status: 'ACTIVE' | 'CANCELLED'; cancelAtPeriodEnd?: boolean; endsAt?: number | null }> =>
  sanctuaryApi('/api/sanctuary/cancel', { creatorId });

export const resumeSanctuaryMembership = async (creatorId: string): Promise<{ status: string; cancelAtPeriodEnd: boolean; renewsAt?: number | null }> =>
  sanctuaryApi('/api/sanctuary/resume', { creatorId });

export const joinFreeBackstage = async (creatorId: string, tierId?: string): Promise<{ id: string; welcomeNote?: string }> =>
  sanctuaryApi('/api/sanctuary/join-free', { creatorId, ...(tierId ? { tierId } : { tierId: 'free' }) });

export const changeSanctuaryPlan = async (opts: {
  creatorId: string;
  targetTierId: string;
  billingCycle: 'MONTHLY' | 'ANNUAL';
}): Promise<{ mode: 'updated' | 'checkout' | 'scheduled_cancel'; url?: string; status?: string; endsAt?: number | null; renewsAt?: number }> => {
  const res = await sanctuaryApi<{ mode: 'updated' | 'checkout' | 'scheduled_cancel'; url?: string; status?: string; endsAt?: number | null; renewsAt?: number }>(
    '/api/sanctuary/change-plan',
    opts,
  );
  if (res.mode === 'checkout' && res.url) {
    window.location.href = res.url;
  }
  return res;
};

export const fetchCreatorPayoutStatus = async (creatorId: string): Promise<BackstagePayoutStatus> => {
  if (creatorId === DEMO_SANCTUARY_ID) {
    return { payoutsEnabled: true, connectAccountReady: true, hasPlajahPlus: false, feePct: 5, route: 'direct' };
  }
  try {
    const res = await fetch(`/api/sanctuary/payout-status/${encodeURIComponent(creatorId)}`);
    if (!res.ok) throw new Error('payout status unavailable');
    return (await res.json()) as BackstagePayoutStatus;
  } catch {
    return { payoutsEnabled: false, connectAccountReady: false, hasPlajahPlus: false, feePct: 5, route: 'unconnected' };
  }
};

/**
 * Fetch all Backstage memberships for a creator (ACTIVE, PAUSED, CANCELLED) using a single
 * equality filter + client-side sort (never requires a composite Firestore index).
 */
export const fetchAllCreatorMembers = async (creatorId: string): Promise<BackstageMembership[]> => {
  if (creatorId === DEMO_SANCTUARY_ID) return [];
  const q = query(collection(db, 'sanctuaryMemberships'), where('creatorId', '==', creatorId), limit(500));
  const snap = await getDocs(q);
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() } as BackstageMembership))
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
};

export const fetchMyMemberships = async (): Promise<SanctuaryMembership[]> => {
  if (!auth.currentUser) return [];
  const q = query(
    collection(db, 'sanctuaryMemberships'),
    where('memberId', '==', auth.currentUser.uid),
    where('status', '==', 'ACTIVE'),
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as SanctuaryMembership));
};

export const fetchCreatorMembers = async (creatorId: string): Promise<SanctuaryMembership[]> => {
  const q = query(
    collection(db, 'sanctuaryMemberships'),
    where('creatorId', '==', creatorId),
    where('status', '==', 'ACTIVE'),
    orderBy('startedAt', 'desc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as SanctuaryMembership));
};

/**
 * The creator's most recent joins, for compact surfaces (the profile marquee's Sanctuary cell).
 *
 * Deliberately does NOT use `orderBy` — `fetchCreatorMembers` pairs two `where`s with an
 * `orderBy`, which needs a composite index this project has not deployed, and a missing index
 * fails SILENTLY (the promise rejects and the surface just looks empty). One equality filter
 * plus a client-side sort needs no index at all.
 *
 * Readable only by the creator themselves (firestore.rules → sanctuaryMemberships).
 */
export const fetchRecentMembers = async (creatorId: string, max = 4): Promise<SanctuaryMembership[]> => {
  const q = query(
    collection(db, 'sanctuaryMemberships'),
    where('creatorId', '==', creatorId),
    limit(50),
  );
  const snap = await getDocs(q);
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() } as SanctuaryMembership))
    .filter(m => m.status === 'ACTIVE')
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    .slice(0, max);
};

export const checkMembership = async (creatorId: string): Promise<BackstageMembership | null> => {
  if (!auth.currentUser) return null;
  const q = query(
    collection(db, 'sanctuaryMemberships'),
    where('creatorId', '==', creatorId),
    where('memberId', '==', auth.currentUser.uid),
    where('status', '==', 'ACTIVE'),
    limit(1),
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;
  return { id: snap.docs[0].id, ...snap.docs[0].data() } as BackstageMembership;
};

// ── EXCLUSIVE CONTENT ─────────────────────────────────────────────────────────

/**
 * Live items of a gated collection, as this viewer may see them. The rules refuse a query that could return
 * something the viewer can't read, so a non-member asks for FREE items plus the ones they bought one by one,
 * and switches to the full list the moment their membership turns ACTIVE.
 */
function listenGated<T extends { id: string }>(
  col: string, ownerField: string, ownerId: string, constraints: QueryConstraint[],
  callback: (items: T[]) => void, label: string,
): () => void {
  const uid = auth.currentUser?.uid;
  if (!uid) { callback([]); return () => {}; }
  let unsubList: (() => void) | null = null;
  let alive = true;
  const toItems = (snap: { docs: { id: string; data: () => any }[] }) => snap.docs.map(d => ({ id: d.id, ...d.data() } as T));
  const watch = (full: boolean) => {
    unsubList?.();
    const q = query(collection(db, col), where(ownerField, '==', ownerId), ...(full ? [] : [where('accessType', '==', 'FREE')]), ...constraints);
    unsubList = onSnapshot(q, async (snap) => {
      const items = toItems(snap);
      if (!full) {
        const bought = await fetchMyPurchases(ownerId).catch(() => []);
        const have = new Set(items.map(i => i.id));
        const extra = await Promise.all(bought.map(p => p.itemId).filter(id => id && !have.has(id)).map(id =>
          getDoc(doc(db, col, id)).then(s => (s.exists() ? ({ id: s.id, ...s.data() } as unknown as T) : null)).catch(() => null)));
        items.push(...extra.filter((x): x is Awaited<T> & T => !!x));
      }
      if (alive) callback(items);
    }, err => console.warn(`[sanctuary] ${label} listener:`, err.message));
  };
  if (uid === ownerId) { watch(true); return () => { alive = false; unsubList?.(); }; }
  let wasFull: boolean | null = null;
  const unsubMember = onSnapshot(doc(db, 'sanctuaryMemberships', `${ownerId}_${uid}`), (s) => {
    const full = s.exists() && s.data()?.status === 'ACTIVE';
    if (full !== wasFull) { wasFull = full; watch(full); }
  }, () => { if (wasFull === null) { wasFull = false; watch(false); } });
  return () => { alive = false; unsubMember(); unsubList?.(); };
}

export const publishExclusiveContent = async (
  content: Omit<SanctuaryExclusiveContent, 'id' | 'publishedAt' | 'likesCount' | 'commentsCount'>,
): Promise<string> => {
  if (!auth.currentUser) throw new Error('Not authenticated');
  const ref = doc(collection(db, 'sanctuaryContent'));
  const now = Date.now();
  await setDoc(ref, {
    ...content,
    // The rules gate on accessType: a public preview has to say FREE.
    ...(content.isPublicPreview ? { accessType: 'FREE' } : {}),
    id: ref.id,
    publishedAt: now,
    likesCount: 0,
    commentsCount: 0,
  });
  return ref.id;
};

export const fetchCreatorExclusiveContent = async (creatorId: string): Promise<SanctuaryExclusiveContent[]> => {
  const inside = auth.currentUser?.uid === creatorId || !!(await checkMembership(creatorId).catch(() => null));
  const q = query(
    collection(db, 'sanctuaryContent'),
    where('creatorId', '==', creatorId),
    ...(inside ? [] : [where('accessType', '==', 'FREE')]),
    orderBy('publishedAt', 'desc'),
    limit(30),
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as SanctuaryExclusiveContent));
};

export const listenToExclusiveContent = (creatorId: string, callback: (items: SanctuaryExclusiveContent[]) => void) => {
  if (creatorId === DEMO_SANCTUARY_ID) { callback(DEMO_SANCTUARY_CONTENT); return () => {}; }
  return listenGated<SanctuaryExclusiveContent>('sanctuaryContent', 'creatorId', creatorId, [orderBy('publishedAt', 'desc'), limit(30)], callback, 'content');
};

export const likeExclusiveContent = async (contentId: string): Promise<void> => {
  await updateDoc(doc(db, 'sanctuaryContent', contentId), { likesCount: increment(1) });
};

export const deleteExclusiveContent = async (contentId: string): Promise<void> => {
  await deleteDoc(doc(db, 'sanctuaryContent', contentId));
};

// ── SANCTUARY IDENTITY (one per account; doc id == ownerId) ─────────────────────

export const fetchSanctuary = async (ownerId: string): Promise<Sanctuary | null> => {
  const snap = await getDoc(doc(db, 'sanctuaries', ownerId));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as Sanctuary) : null;
};

export const listenToSanctuary = (ownerId: string, callback: (s: BackstageSanctuary | null) => void) =>
  onSnapshot(doc(db, 'sanctuaries', ownerId),
    snap => callback(snap.exists() ? ({ id: snap.id, ...snap.data() } as BackstageSanctuary) : null),
    err => console.warn('[sanctuary] identity listener:', err.message),
  );

/** Create or update the caller's Sanctuary. Doc id is the owner id so every
 *  account has at most one — a standard, discoverable space. */
export const createOrUpdateSanctuary = async (
  data: Partial<BackstageSanctuary> & { ownerId?: string },
): Promise<BackstageSanctuary> => {
  if (!auth.currentUser) throw new Error('Not authenticated');
  const ownerId = data.ownerId || auth.currentUser.uid;
  const ref = doc(db, 'sanctuaries', ownerId);
  const existing = await getDoc(ref);
  const now = Date.now();
  if (existing.exists()) {
    const updates = stripUndefined({ ...data, id: ownerId, ownerId, updatedAt: now });
    await updateDoc(ref, updates);
    return { ...(existing.data() as BackstageSanctuary), ...updates } as BackstageSanctuary;
  }
  const full: BackstageSanctuary = stripUndefined({
    id: ownerId,
    ownerId,
    ownerType: data.ownerType || 'USER',
    ownerName: data.ownerName || auth.currentUser.displayName || 'Creator',
    ownerPhoto: data.ownerPhoto || auth.currentUser.photoURL || '',
    name: data.name || `${auth.currentUser.displayName || 'My'} Backstage`,
    handle: data.handle,
    tagline: data.tagline,
    about: data.about,
    bannerUrl: data.bannerUrl,
    avatarUrl: data.avatarUrl,
    accentColor: data.accentColor,
    visibility: data.visibility || 'PUBLIC',
    accessModel: data.accessModel || 'MIXED',
    welcomeMessage: data.welcomeMessage,
    freeTierEnabled: data.freeTierEnabled ?? true,
    freeTierPerks: data.freeTierPerks,
    freeTierWelcomeNote: data.freeTierWelcomeNote,
    memberShopDiscountPct: data.memberShopDiscountPct,
    collections: data.collections,
    campaign: data.campaign,
    memberCount: 0,
    contentCount: 0,
    isEnabled: data.isEnabled ?? true,
    createdAt: now,
    updatedAt: now,
  }) as BackstageSanctuary;
  await setDoc(ref, full);
  return full;
};

/** The sanctuaries a user owns. One-per-account today, so this returns [it] or []. */
export const fetchUserSanctuaries = async (uid: string): Promise<Sanctuary[]> => {
  const s = await fetchSanctuary(uid);
  return s ? [s] : [];
};

/** Public sanctuaries for the discovery hub. */
export const fetchPublicSanctuaries = async (max = 40): Promise<Sanctuary[]> => {
  try {
    const q = query(
      collection(db, 'sanctuaries'),
      where('visibility', '==', 'PUBLIC'),
      where('isEnabled', '==', true),
      limit(max),
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as Sanctuary));
  } catch (e) {
    console.warn('[sanctuary] fetchPublicSanctuaries:', (e as Error).message);
    return [];
  }
};

// ── SANCTUARY FEED (gated posts) ────────────────────────────────────────────────

export const createSanctuaryPost = async (
  post: Partial<BackstagePost> & { sanctuaryId: string },
): Promise<BackstagePost | null> => {
  if (!auth.currentUser) return null;
  const ref = doc(collection(db, 'sanctuaryPosts'));
  const full: BackstagePost = stripUndefined({
    id: ref.id,
    sanctuaryId: post.sanctuaryId,
    authorId: auth.currentUser.uid,
    authorName: auth.currentUser.displayName || 'Creator',
    authorPhoto: auth.currentUser.photoURL || '',
    title: post.title,
    content: post.content || '',
    teaserText: post.teaserText,
    attachments: post.attachments,
    accessType: post.accessType || 'TIER',
    requiredTierIds: post.requiredTierIds,
    oneTimePrice: post.oneTimePrice,
    collectionId: post.collectionId,
    poll: post.poll,
    linkUrl: post.linkUrl,
    linkTitle: post.linkTitle,
    previewUrl: post.previewUrl,
    durationLabel: post.durationLabel,
    status: post.status || 'PUBLISHED',
    scheduledAt: post.scheduledAt,
    mediaKind: post.mediaKind,
    isPinned: post.isPinned ?? false,
    likes: [],
    commentCount: 0,
    timestamp: Date.now(),
  }) as BackstagePost;
  await setDoc(ref, full);
  return full;
};

export const updateSanctuaryPost = async (postId: string, updates: Partial<BackstagePost>): Promise<void> => {
  await updateDoc(doc(db, 'sanctuaryPosts', postId), stripUndefined({ ...updates }));
};

export const listenToSanctuaryPosts = (sanctuaryId: string, callback: (posts: BackstagePost[]) => void) => {
  return listenGated<BackstagePost>('sanctuaryPosts', 'sanctuaryId', sanctuaryId, [limit(100)], posts => {
    posts.sort((a, b) => ((b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0)) || (b.timestamp - a.timestamp));
    callback(posts);
  }, 'posts');
};

export const deleteSanctuaryPost = async (postId: string): Promise<void> => {
  await deleteDoc(doc(db, 'sanctuaryPosts', postId));
};

export const likeSanctuaryPost = async (postId: string, liked: boolean): Promise<void> => {
  if (!auth.currentUser) return;
  await updateDoc(doc(db, 'sanctuaryPosts', postId), {
    likes: liked ? arrayUnion(auth.currentUser.uid) : arrayRemove(auth.currentUser.uid),
  });
};

// ── POLLS, THREADED COMMENTS, COLLECTIONS & FULFILLMENT ───────────────────────

export const voteOnBackstagePoll = async (postId: string, optionId: string): Promise<BackstagePoll> => {
  const { poll } = await sanctuaryApi<{ poll: BackstagePoll }>('/api/sanctuary/poll-vote', { postId, optionId });
  return poll;
};

export const fetchSanctuaryPostComments = async (postId: string): Promise<BackstageComment[]> => {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return [];
  const res = await fetch(`/api/sanctuary/post-comments/${encodeURIComponent(postId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as { comments?: BackstageComment[] };
  return Array.isArray(data.comments) ? data.comments : [];
};

export const addSanctuaryPostComment = async (
  postId: string,
  content: string,
  parentId?: string,
): Promise<BackstageComment> => {
  const { comment } = await sanctuaryApi<{ comment: BackstageComment }>('/api/sanctuary/post-comment', {
    postId,
    content,
    ...(parentId ? { parentId } : {}),
  });
  return comment;
};

export const deleteSanctuaryPostComment = async (postId: string, commentId: string): Promise<void> => {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Sign in to continue');
  const res = await fetch('/api/sanctuary/post-comment', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ postId, commentId }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error || 'Could not delete comment');
  }
};

export const saveBackstageCollections = async (
  sanctuaryId: string,
  collections: BackstageCollection[],
): Promise<void> => {
  await updateDoc(doc(db, 'sanctuaries', sanctuaryId), { collections, updatedAt: Date.now() });
};

export const toggleMemberBenefitFulfillment = async (
  sanctuaryId: string,
  memberId: string,
  benefitKey: string,
  fulfilled: boolean,
  currentMap: BackstageBenefitFulfillmentMap = {},
): Promise<BackstageBenefitFulfillmentMap> => {
  const next: BackstageBenefitFulfillmentMap = {
    ...currentMap,
    [memberId]: { ...(currentMap[memberId] || {}), [benefitKey]: fulfilled },
  };
  await updateDoc(doc(db, 'sanctuaries', sanctuaryId), {
    benefitFulfillments: next,
    updatedAt: Date.now(),
  });
  return next;
};

// ── À LA CARTE (one-time unlocks of a single item) ──────────────────────────────

// One-time unlocks are recorded by the Stripe webhook only (purchaseSanctuaryUnlock → checkout);
// clients can't create sanctuaryPurchases (firestore.rules).

export const fetchMyPurchases = async (sanctuaryId?: string): Promise<SanctuaryPurchase[]> => {
  if (!auth.currentUser) return [];
  const clauses = [where('buyerId', '==', auth.currentUser.uid)];
  if (sanctuaryId) clauses.push(where('sanctuaryId', '==', sanctuaryId));
  const snap = await getDocs(query(collection(db, 'sanctuaryPurchases'), ...clauses));
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as SanctuaryPurchase));
};

// ── GALLERY (gated media wall) ──────────────────────────────────────────────────

/** Uploads a gated file: no public URL, only a reference the server resolves per viewer. */
export const uploadGatedSanctuaryFile = async (sanctuaryId: string, folder: 'gallery' | 'posts', file: Blob, name: string): Promise<string> => {
  const path = `sanctuaries/${sanctuaryId}/${folder}/${Date.now()}_${name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  await uploadBytes(storageRef(storage, path), file, { contentType: file.type || undefined, customMetadata: auth.currentUser ? { ownerUid: auth.currentUser.uid } : undefined });
  return gatedRef(path);
};

export const addSanctuaryGalleryItem = async (
  item: Partial<SanctuaryGalleryItem> & { sanctuaryId: string; url: string; type: SanctuaryGalleryItem['type'] },
): Promise<SanctuaryGalleryItem | null> => {
  if (!auth.currentUser) return null;
  const ref = doc(collection(db, 'sanctuaryGallery'));
  const full: SanctuaryGalleryItem = stripUndefined({
    id: ref.id,
    sanctuaryId: item.sanctuaryId,
    uploaderId: auth.currentUser.uid,
    uploaderName: auth.currentUser.displayName || 'Creator',
    type: item.type,
    url: item.url,
    thumbnailUrl: item.thumbnailUrl,
    title: item.title,
    accessType: item.accessType || 'TIER',
    requiredTierIds: item.requiredTierIds,
    oneTimePrice: item.oneTimePrice,
    timestamp: Date.now(),
  }) as SanctuaryGalleryItem;
  await setDoc(ref, full);
  return full;
};

export const listenToSanctuaryGallery = (sanctuaryId: string, callback: (items: SanctuaryGalleryItem[]) => void) => {
  return listenGated<SanctuaryGalleryItem>('sanctuaryGallery', 'sanctuaryId', sanctuaryId, [limit(100)],
    items => callback(items.sort((a, b) => b.timestamp - a.timestamp)), 'gallery');
};

export const deleteSanctuaryGalleryItem = async (itemId: string): Promise<void> => {
  await deleteDoc(doc(db, 'sanctuaryGallery', itemId));
};

// ── EVENTS (scheduled member sessions) ──────────────────────────────────────────

export const createSanctuaryEvent = async (
  ev: Partial<SanctuaryEvent> & { sanctuaryId: string; title: string; scheduledAt: number },
): Promise<SanctuaryEvent | null> => {
  if (!auth.currentUser) return null;
  const ref = doc(collection(db, 'sanctuaryEvents'));
  const full: SanctuaryEvent = stripUndefined({
    id: ref.id,
    sanctuaryId: ev.sanctuaryId,
    hostId: auth.currentUser.uid,
    title: ev.title,
    description: ev.description,
    type: ev.type || 'LIVESTREAM',
    scheduledAt: ev.scheduledAt,
    accessType: ev.accessType || 'TIER',
    requiredTierIds: ev.requiredTierIds,
    attendeeIds: [],
    isLive: false,
    timestamp: Date.now(),
  }) as SanctuaryEvent;
  await setDoc(ref, full);
  return full;
};

export const listenToSanctuaryEvents = (sanctuaryId: string, callback: (events: SanctuaryEvent[]) => void) => {
  return listenGated<SanctuaryEvent>('sanctuaryEvents', 'sanctuaryId', sanctuaryId, [limit(50)],
    items => callback(items.sort((a, b) => a.scheduledAt - b.scheduledAt)), 'events');
};

export const rsvpSanctuaryEvent = async (eventId: string, attending: boolean): Promise<void> => {
  if (!auth.currentUser) return;
  await updateDoc(doc(db, 'sanctuaryEvents', eventId), {
    attendeeIds: attending ? arrayUnion(auth.currentUser.uid) : arrayRemove(auth.currentUser.uid),
  });
};

export const deleteSanctuaryEvent = async (eventId: string): Promise<void> => {
  await deleteDoc(doc(db, 'sanctuaryEvents', eventId));
};

// ── MEMBER CHAT (open lounge or à la carte paid channel) ────────────────────────

export const sendSanctuaryChat = async (
  sanctuaryId: string, content: string, channelId?: string,
): Promise<void> => {
  if (!auth.currentUser || !content.trim()) return;
  const ref = doc(collection(db, 'sanctuaryChat'));
  const msg: SanctuaryChatMessage = stripUndefined({
    id: ref.id,
    sanctuaryId,
    channelId,
    senderId: auth.currentUser.uid,
    senderName: auth.currentUser.displayName || 'Member',
    senderPhoto: auth.currentUser.photoURL || '',
    content: content.trim(),
    timestamp: Date.now(),
  }) as SanctuaryChatMessage;
  await setDoc(ref, msg);
};

export const listenToSanctuaryChat = (
  sanctuaryId: string, callback: (msgs: SanctuaryChatMessage[]) => void, channelId?: string,
) => {
  const q = query(collection(db, 'sanctuaryChat'), where('sanctuaryId', '==', sanctuaryId), limit(200));
  return onSnapshot(q,
    snap => {
      const msgs = snap.docs
        .map(d => ({ id: d.id, ...d.data() } as SanctuaryChatMessage))
        .filter(m => (channelId ? m.channelId === channelId : !m.channelId))
        .sort((a, b) => a.timestamp - b.timestamp);
      callback(msgs);
    },
    err => console.warn('[sanctuary] chat listener:', err.message),
  );
};

// ── CROWDFUNDING CAMPAIGN (Kickstarter / GoFundMe) ──────────────────────────────

export const contributeToCampaign = async (sanctuaryId: string, amount: number): Promise<void> => {
  if (!auth.currentUser || amount <= 0) return;
  await updateDoc(doc(db, 'sanctuaries', sanctuaryId), {
    'campaign.raisedAmount': increment(amount),
    'campaign.backerCount': increment(1),
    updatedAt: Date.now(),
  });
};

// Real Stripe pledges are recorded server-side (webhook); the campaign's live
// totals are summed from them so the banner reflects money actually collected.
export const listenToSanctuaryPledgeTotals = (sanctuaryId: string, callback: (totals: { raised: number; backers: number }) => void) =>
  onSnapshot(doc(db, 'sanctuaryPledgeTotals', sanctuaryId),
    snap => callback({ raised: Number(snap.data()?.raised) || 0, backers: Number(snap.data()?.backers) || 0 }),
    err => console.warn('[sanctuary] pledge totals listener:', err.message),
  );

// ── ACCESS CHECK (pure; usable anywhere a gate applies) ─────────────────────────

interface AccessCtx {
  isOwner?: boolean;
  membership?: SanctuaryMembership | null;   // the viewer's active membership in this sanctuary
  purchasedItemIds?: Set<string> | string[]; // items the viewer already unlocked à la carte
}

/** Does the viewer have access to a gated item? Owners always do; otherwise it
 *  depends on the access type: FREE → yes, TIER → active membership in a required
 *  tier, ONE_TIME → a recorded purchase of this item. */
export const hasAccess = (
  gate: { accessType?: SanctuaryAccessType; requiredTierIds?: string[]; isPublicPreview?: boolean },
  itemId: string,
  ctx: AccessCtx = {},
): boolean => {
  if (ctx.isOwner) return true;
  const type = gate.accessType || (gate.isPublicPreview ? 'FREE' : 'TIER');
  if (type === 'FREE' || gate.isPublicPreview) return true;
  if (type === 'ONE_TIME') {
    const owned = ctx.purchasedItemIds instanceof Set
      ? ctx.purchasedItemIds
      : new Set(ctx.purchasedItemIds || []);
    return owned.has(itemId);
  }
  // TIER
  if (!ctx.membership || ctx.membership.status !== 'ACTIVE') return false;
  const required = gate.requiredTierIds || [];
  return required.length === 0 || required.includes(ctx.membership.tierId);
};

/** Convenience for a portable SanctuaryGate carried by any platform asset. */
export const hasSanctuaryAccess = (gate: SanctuaryGate, itemId: string, ctx: AccessCtx = {}): boolean =>
  hasAccess({ accessType: gate.accessType, requiredTierIds: gate.requiredTierIds }, itemId, ctx);

/** Resolve a gate for the current viewer by fetching their membership + purchases
 *  in the gate's sanctuary. Use for gated content that lives anywhere on the
 *  platform (a track, a film, a post) — not just inside the sanctuary view. */
export const resolveGateAccess = async (gate: SanctuaryGate, itemId: string): Promise<boolean> => {
  if (gate.accessType === 'FREE') return true;
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  if (uid === gate.sanctuaryId) return true; // the owner
  const [membership, purchases] = await Promise.all([
    checkMembership(gate.sanctuaryId).catch(() => null),
    fetchMyPurchases(gate.sanctuaryId).catch(() => []),
  ]);
  return hasSanctuaryAccess(gate, itemId, {
    membership,
    purchasedItemIds: new Set(purchases.map(p => p.itemId)),
  });
};
