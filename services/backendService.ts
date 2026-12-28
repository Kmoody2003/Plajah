import { finishSignOut, markSigningOut, runBeforeSignOut } from './userScope';
import { visibleToReader } from './journalist/embargo';
import { canAirTrack } from './rights/trackClearance';
import { isFutureRelease as isFutureReleaseVideo, visibleToViewer as videoVisibleToViewer, filterReleased as filterReleasedVideos } from './releases/visibility';
import {
  ref,
  uploadBytes,
  uploadBytesResumable,
  getDownloadURL,
  updateMetadata,
  getMetadata,
  deleteObject,
} from 'firebase/storage';
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch,
  query, where, orderBy, limit, onSnapshot as rawOnSnapshot, Timestamp, increment,
  arrayUnion, arrayRemove, runTransaction, serverTimestamp, addDoc, or, getDocFromServer, deleteField
} from 'firebase/firestore';

// Firestore's watch stream can corrupt itself after quota/permission errors
// (firebase-js-sdk bug: INTERNAL ASSERTION FAILED ca9/b815) and then throw
// SYNCHRONOUSLY from any later onSnapshot registration — crashing whatever
// React tree subscribed. Every subscription in this file goes through this
// guard: a failed registration logs and returns a no-op unsubscribe instead
// of taking down the UI. Realtime updates degrade; reading/playback survives.
const onSnapshot: typeof rawOnSnapshot = ((...args: any[]) => {
  try {
    return (rawOnSnapshot as any)(...args);
  } catch (e) {
    console.warn('[backendService] snapshot subscription failed:', (e as Error)?.message?.slice(0, 200));
    return () => {};
  }
}) as typeof rawOnSnapshot;
import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithCredential,
  linkWithPopup,
  getAdditionalUserInfo,
  GoogleAuthProvider,
  TwitterAuthProvider,
  FacebookAuthProvider,
  OAuthProvider,
  signInWithEmailAndPassword,
  signInAnonymously,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  User
} from 'firebase/auth';
import { db, opsDb, dbFor, storage, auth as firebaseAuth } from './firebase';
import { videosOwnedBy } from './videoQuery';
import { isUnlisted, visibilityFields } from './visibility';
import { deviceTokens } from './pushTokensCore';
import { hydrateClassRosters } from './classRoster';
import { fetchGuardiansOf, listenMergedProfile, readPrivateProfile, splitUserFields, withPrivateFields, writePrivateProfile, privateProfileRef } from './userPrivate';
import { CHILD_ACTIVITY_COLLECTION, ACTIVITY_LOG_DOC, SCREEN_TIME_DOC } from './childActivityCore';
import { isWindowsApp } from './windowsBridgeService';
import { followNeedsApproval, requestFollow } from './socialSafetyService';
// Social perf pass (docs/SOCIAL_MIGRATION_AND_PERF.md): paged chat, throttled typing subdoc, index fallbacks, shared room list.
import { setTypingStatus as setTypingStatusPerf, snapshotWithIndexFallback, listenToRecentMessages, MESSAGE_PAGE_SIZE, type MessageWindowMeta } from './socialPerf';
import { resolveStoryAudience, recordStoryView } from './storyAudience';
import type { AudienceSpec } from './audienceCore';
import { sharedSubscription } from './sharedSubscription';
import { chunkArray, mergeByTimestamp, uniqueIds } from './followGraphUtils';
import { tryConsume } from './socialRateLimit';
import { saveResumable, updateResumableProgress, clearResumable } from './resumableUpload';
import { registerTransfer, updateTransfer, removeTransfer } from './activeUpload';
export const auth = firebaseAuth;
export { db };

// Catch any pending redirect credentials (fallback for redirect auth)
if (typeof window !== 'undefined') {
  getRedirectResult(auth).then(async (result) => {
    if (result?.user) {
      try { await result.user.getIdToken(true); } catch { /* non-fatal */ }
      await syncUserProfile(result.user);
    }
  }).catch((err) => {
    console.warn('[auth] getRedirectResult error:', err);
  });
}

/**
 * Ensure we have *some* Firebase identity so spectator features (video-room
 * "watch" mode) can establish WebRTC signaling, which our rules gate on
 * `request.auth != null`. Returns the existing user if signed in, otherwise
 * mints an anonymous (guest) session. Guests are flagged `isAnonymous` so the
 * UI can keep them read-only (e.g. no chat posting). Requires Anonymous sign-in
 * to be enabled in Firebase Console → Authentication → Sign-in method.
 */
export const ensureGuestAuth = async (): Promise<User | null> => {
  if (auth.currentUser) return auth.currentUser;
  try {
    const cred = await signInAnonymously(auth);
    return cred.user;
  } catch (e) {
    console.warn('[backendService] anonymous sign-in failed:', (e as Error)?.message);
    return null;
  }
};

// ── Sacred Library: legacy `bibleNotes` collection (read-only) ────────────────
// Verse notes now live in the shared notebook (services/readerNotes →
// users/{uid}/notebook). This is only used to import notes written by older
// builds, once per account. Nothing writes here any more.
export const loadBibleNotes = async (uid: string): Promise<Record<string, string>> => {
  try {
    const snap = await getDocs(query(collection(db, 'bibleNotes'), where('uid', '==', uid)));
    const out: Record<string, string> = {};
    snap.forEach(d => { const x = d.data() as any; if (x.ref) out[x.ref] = x.text || ''; });
    return out;
  } catch { return {}; }
};
import { allTakenNumbers, canClaim, isAllocatableMajor, legacyMajors, numberFor, type NumberRegistry } from './fast/channelNumbers';
import { guideAccounts, type GuideAccount } from './fast/guideLineup';
import { Album, Comment, Track, UserProfile, FeedItem, LiveFeed, StreamArchive, Video, MerchItem, Donation, TVChannel, Game, Photo, PhotoAlbum, PhotoAlbum as PhotoAlbumType, EventPhotoPool, ChatMessage, ChatRoom, CollabProject, CallSession, Membership, ArtistMembershipConfig, PPVEvent, Classroom, Lesson, Assignment, Submission, ProgressReport, VideoChatSession, Playlist, VideoComment, VideoPlaylist, Post, PayItForwardPool, PayItForwardWinner, PayItForwardDonation, PayItForwardVault, Newsletter, MailingListSubscriber, SystemStats, AdConfig, Article, ArticleBlock, BrandAccount, FanPage, FollowRelation, AdCampaign, PartnerConfig, Review, UserRevenue, StoreSettings, PostThemeBackground, ClassroomModule, WebApp, AppReview, AppNotification, SystemSettingsConfig, AdRatioConfig, StationIDStinger, AutoFastChannelConfig, IPWorld, Character, LoreEntry, TimelineEvent, Universe, LiveTalk, SharedAsset, PrivateBoard, BoardItem, ProfileThemePreset, HideNSeekConfig, HideNSeekAlternate, HideNSeekUserProgress, HideNSeekStats, Story, Club, ClubMembership, ClubPost, ClubGalleryItem, ClubChatMessage, ClubEvent, ClubStickyNote, ClubRole, ClubType, FastChannel, ChannelSource, ChannelSourceSet, SavedFeed, FastChannelSchedule, FastChannelSlot, ChannelBumper, FastChannelAssetGrant, FastChannelLibraryEntry, EarlyAccessEntry, ReviewCode, EarlyAccessRequest, PodcastRssSettings, ImportedRssEpisode, AccountType, NotifyLevel, SecurityPlatformStats, SecurityThreatEvent, SecurityGeoPing, CsoAssessment, UserThreatWarning } from '../types';
import { accountFlagUpdate } from './accountCapabilities';
import { isTalkAlive } from './liveTalk/liveTalkCore';
// Creator Passport provenance (blueprint 1C.5) — attribution record, not crypto proof.
import { buildProvenance, stampVideo } from './creatorPassport';
import { exactDurationSec, extractTimeInfoFromFile, extractTimeInfoFromUrl } from './mediaTimebase';
import { sanitizeScheduleForPlayout } from './fastChannelTimeline';
import { viewerTimeZone } from './platformClock';
// Education-chat safety (Phase C): student DM policy backstop on the write path.
import { canDM, isStudentAccount, classroomRoomId, classroomParticipants } from './educationChat';
import { previewLine as chatPreviewLine } from './chat/chatCore';
// Classroom coursework lives in a private subdoc; the public classroom doc carries only a preview.
import { saveClassroomCoursework, courseworkPreview } from './classroomCoursework';
import { aspectLabel } from './reello/shortForm';

export const getPrivateBoards = async (uid: string): Promise<PrivateBoard[]> => {
  const q = query(collection(db, 'privateBoards'), where('ownerId', '==', uid));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as PrivateBoard));
};

export const createPrivateBoard = async (uid: string, name: string): Promise<PrivateBoard | null> => {
  const docRef = doc(collection(db, 'privateBoards'));
  const board: PrivateBoard = {
    id: docRef.id,
    ownerId: uid,
    name,
    createdAt: Date.now(),
    items: []
  };
  await setDoc(docRef, board);
  return board;
};

export const updatePrivateBoard = async (boardId: string, updates: Partial<PrivateBoard>) => {
  await updateDoc(doc(db, 'privateBoards', boardId), updates);
};

export const deletePrivateBoard = async (boardId: string) => {
  await deleteDoc(doc(db, 'privateBoards', boardId));
};
// geminiService pulls in @google/genai (~250 KB); load it only when demo worlds are seeded.

// --- LIVE TALK ---
export const createLiveTalk = async (talk: Partial<LiveTalk>) => {
  if (!auth.currentUser) return;
  const path = 'liveTalks';
  try {
    const docRef = doc(collection(db, path));
    const newTalk: LiveTalk = {
      id: docRef.id,
      hostId: auth.currentUser.uid,
      hostName: auth.currentUser.displayName || 'Anonymous',
      hostPhoto: auth.currentUser.photoURL || '',
      title: talk.title || 'Live Talk',
      description: talk.description || '',
      topic: talk.topic || 'General',
      category: talk.category || 'Discussion',
      isActive: true,
      speakers: [{ uid: auth.currentUser.uid, name: auth.currentUser.displayName || 'Anonymous', photoURL: auth.currentUser.photoURL || '', isMuted: false }],
      listeners: [],
      sharedAssets: [],
      timestamp: Date.now()
    };
    await setDoc(docRef, removeUndefined(newTalk));
    
    // Notify followers
    notifyFollowers(auth.currentUser.uid, 'CONTENT', 'Live Talk Started', `${auth.currentUser.displayName} is LIVE now: ${newTalk.title}`, 'LIVETALK', docRef.id, { highlight: true });
    
    return newTalk;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const updateLiveTalk = async (talkId: string, updates: Partial<LiveTalk>) => {
  const path = `liveTalks/${talkId}`;
  try {
    await updateDoc(doc(db, 'liveTalks', talkId), removeUndefined(updates));
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const listenToActiveLiveTalks = (callback: (talks: LiveTalk[]) => void) => {
  const path = 'liveTalks';
  const q = query(
    collection(db, path),
    where('isActive', '==', true),
    orderBy('timestamp', 'desc')
  );
  // Hide zombie rooms (host tab died → heartbeat stopped). Re-check every 15s because a talk can
  // die without any doc change. Index: liveTalks(isActive ASC, timestamp DESC). See docs/LIVE_TALK.md.
  let latest: LiveTalk[] = [];
  const emit = () => callback(latest.filter(t => isTalkAlive(t as any, Date.now())));
  const unsub = onSnapshot(q, (snapshot) => {
    latest = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as LiveTalk));
    emit();
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, path);
  });
  const timer = setInterval(emit, 15_000);
  return () => { clearInterval(timer); unsub(); };
};

export const listenToLiveTalk = (talkId: string, callback: (talk: LiveTalk) => void) => {
  const path = `liveTalks/${talkId}`;
  return onSnapshot(doc(db, 'liveTalks', talkId), (docSnap) => {
    if (docSnap.exists()) {
      callback({ id: docSnap.id, ...docSnap.data() } as LiveTalk);
    }
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, path);
  });
};

export const joinLiveTalk = async (talkId: string, isSpeaker: boolean = false) => {
  if (!auth.currentUser) return;
  const path = `liveTalks/${talkId}`;
  try {
    const talkRef = doc(db, 'liveTalks', talkId);
    if (isSpeaker) {
      // `speakers` holds objects {uid,name,photoURL,isMuted} — push a real one, not a bare uid,
      // so promoted speakers carry their identity (matches the shape the room UI builds).
      const speaker = { uid: auth.currentUser.uid, name: auth.currentUser.displayName || 'Speaker', photoURL: auth.currentUser.photoURL || '', isMuted: false };
      await updateDoc(talkRef, {
        speakers: arrayUnion(speaker),
        listeners: arrayRemove(auth.currentUser.uid)
      });
    } else {
      await updateDoc(talkRef, {
        listeners: arrayUnion(auth.currentUser.uid)
      });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const leaveLiveTalk = async (talkId: string) => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const path = `liveTalks/${talkId}`;
  try {
    const talkRef = doc(db, 'liveTalks', talkId);
    // `speakers` are OBJECTS, so arrayRemove(uid-string) never matched and a departing speaker's
    // tile/stream lingered forever. Read-modify-write to filter by uid; listeners are uid strings
    // so arrayRemove still works for them.
    const snap = await getDoc(talkRef);
    const speakers = Array.isArray((snap.data() as any)?.speakers)
      ? (snap.data() as any).speakers.filter((s: any) => (s?.uid ?? s) !== uid)
      : [];
    await updateDoc(talkRef, {
      speakers,
      listeners: arrayRemove(uid),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const shareAssetToTalk = async (talkId: string, asset: Partial<SharedAsset>) => {
  if (!auth.currentUser) return;
  const path = `liveTalks/${talkId}`;
  try {
    const talkRef = doc(db, 'liveTalks', talkId);
    const newAsset: SharedAsset = {
      id: `asset_${Date.now()}`,
      type: asset.type || 'MUSIC',
      title: asset.title || 'Untitled',
      url: asset.url || '',
      sharedBy: auth.currentUser.uid,
      timestamp: Date.now(),
      mediaId: asset.mediaId
    };
    await updateDoc(talkRef, {
      sharedAssets: arrayUnion(newAsset)
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const endLiveTalk = async (talkId: string) => {
  const path = `liveTalks/${talkId}`;
  try {
    await updateDoc(doc(db, 'liveTalks', talkId), { isActive: false });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const fetchThemeBackgrounds = async (theme?: string) => {
  const path = 'postThemeBackgrounds';
  try {
    let q = query(collection(db, path), orderBy('createdAt', 'desc'));
    if (theme) {
      q = query(q, where('theme', '==', theme));
    }
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as PostThemeBackground));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const saveThemeBackground = async (bg: Partial<PostThemeBackground>) => {
  const path = 'postThemeBackgrounds';
  try {
    if (bg.id) {
      const data = removeUndefined({
        ...bg,
        createdAt: bg.createdAt || Date.now()
      });
      await setDoc(doc(db, path, bg.id), data);
      return bg.id;
    } else {
      const newDocRef = doc(collection(db, path));
      const data = removeUndefined({
        ...bg,
        id: newDocRef.id,
        createdAt: Date.now(),
        zones: bg.zones || []
      });
      await setDoc(newDocRef, data);
      return newDocRef.id;
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const deleteThemeBackground = async (id: string) => {
  const path = `postThemeBackgrounds/${id}`;
  try {
    await deleteDoc(doc(db, 'postThemeBackgrounds', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const fetchWorldById = async (worldId: string): Promise<IPWorld | null> => {
  try {
    const snap = await getDoc(doc(db, 'worlds', worldId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as IPWorld;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, `worlds/${worldId}`);
    return null;
  }
};

export const fetchAllPublicWorlds = async (): Promise<IPWorld[]> => {
  try {
    const q = query(
      collection(db, 'worlds'),
      where('status', '==', 'PUBLISHED'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as IPWorld));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'worlds');
    return [];
  }
};

export const fetchUserWorlds = async (uid: string) => {
  const path = 'worlds';
  try {
    const q = query(collection(db, path), where('creatorId', '==', uid), orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as IPWorld));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchWorldCharacters = async (worldId: string, onlyPublished: boolean = true) => {
  const path = `worlds/${worldId}/characters`;
  try {
    let q = query(collection(db, 'worlds', worldId, 'characters'));
    if (onlyPublished) {
      q = query(q, where('isPublished', '==', true));
    }
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as Character));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

/**
 * Every Character across all of a user's worlds — the pool of artist "personas" a
 * creator can credit a release to. Includes unpublished/private characters (onlyPublished
 * = false) since a persona may be work-in-progress, and drops discarded (merged) entries.
 * Each returned character carries its worldId so callers can round-trip to the world.
 */
export const fetchUserCharacters = async (uid: string): Promise<Character[]> => {
  try {
    const worlds = await fetchUserWorlds(uid);
    const perWorld = await Promise.all(
      worlds.map(w => fetchWorldCharacters(w.id, false).catch(() => [] as Character[]))
    );
    return perWorld.flat().filter(c => !c.discarded);
  } catch (e) {
    console.error('[fetchUserCharacters]', e);
    return [];
  }
};

export const fetchWorldLore = async (worldId: string, onlyPublished: boolean = true) => {
  const path = `worlds/${worldId}/lore`;
  try {
    let q = query(collection(db, 'worlds', worldId, 'lore'));
    if (onlyPublished) {
      q = query(q, where('isPublished', '==', true));
    }
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as LoreEntry));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchWorldTimeline = async (worldId: string, onlyPublished: boolean = true) => {
  const path = `worlds/${worldId}/timeline`;
  try {
    let q = query(collection(db, 'worlds', worldId, 'timeline'));
    if (onlyPublished) {
      q = query(q, where('isPublished', '==', true));
    }
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as TimelineEvent));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const seedDemoWorld = async (uid: string) => {
  const worldData: Partial<IPWorld> = {
    name: "The Aetherium Nexus",
    description: "A suspended city-state between dimensions where logic and magic coexist in a delicate weave. Created as a safeguard against the entropy of the Void.",
    coverImage: "/src/assets/images/aetherium_nexus_cover_1777698118642.png",
    worldType: 'FICTION',
    status: 'PUBLISHED',
    timelineConfig: { startYear: 0, endYear: 5000, unitName: 'Eras' },
    themeConfig: { primaryColor: '#ff8c00', secondaryColor: '#fbbf24', backgroundId: 'stars', useFrostedGlassDefault: true },
    assetIds: [],
    characterIds: [],
    loreIds: [],
    timelineIds: [],
    storyListIds: [],
    moduleIds: [],
    associatedClubIds: [],
    graphConnections: [],
  };
  
  try {
    const world = await createIPWorld(worldData);
    if (!world) return;

    // Add a character
    await createCharacter({
      worldId: world.id,
      name: "Arch-Sage Elara",
      role: "Guardian of the Seal",
      bio: "The oldest living soul in the Nexus, she remembers the day the dimension was anchored.",
      imageUrl: "/src/assets/images/sage_elara_char_1777698135254.png",
      stats: { wisdom: 99, power: 85, origin: 'Void-Born' }
    });

    // Add lore
    await createLore({
      worldId: world.id,
      title: "The Anchor Protocol",
      content: "A series of rituals designed to keep the Nexus from slipping into the nothingness of the surrounding dimensions.",
      type: 'PLOT_POINT'
    });

    // Add timeline event
    await createTimelineEvent({
      worldId: world.id,
      title: "The Great Anchorage",
      year: 1,
      description: "The moment the floating islands were first bound by the Aether chains.",
      timelineId: 'main'
    });

    return world;
  } catch (e) {
    console.error("Demo seeding failed", e);
  }
};

export const createIPWorld = async (world: Partial<IPWorld>) => {
  const path = 'worlds';
  try {
    const docRef = doc(collection(db, path));
    const newWorld: IPWorld = {
      id: docRef.id,
      creatorId: world.creatorId || auth.currentUser?.uid || '',
      name: world.name || 'Untitled World',
      description: world.description || '',
      coverImage: world.coverImage || '',
      worldType: world.worldType || 'FICTION',
      themeConfig: world.themeConfig || {
        primaryColor: '#000000',
        secondaryColor: '#ffffff',
        backgroundId: '',
        useFrostedGlassDefault: true
      },
      assetIds: world.assetIds || [],
      characterIds: world.characterIds || [],
      loreIds: world.loreIds || [],
      timelineIds: world.timelineIds || [],
      storyListIds: world.storyListIds || [],
      moduleIds: world.moduleIds || [],
      associatedClubIds: world.associatedClubIds || [],
      parentWorldId: world.parentWorldId || null,
      timelineConfig: world.timelineConfig || { startYear: 0, endYear: 2000, unitName: 'Years' },
      graphConnections: world.graphConnections || [],
      createdAt: Date.now()
    };
    await setDoc(docRef, newWorld);
    return newWorld;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
    throw e;
  }
};

export const updateIPWorld = async (worldId: string, updates: Partial<IPWorld>) => {
  const path = `worlds/${worldId}`;
  try {
    await updateDoc(doc(db, 'worlds', worldId), removeUndefined(updates));
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const addAssetToWorld = async (worldId: string, assetId: string) => {
  try {
    await updateDoc(doc(db, 'worlds', worldId), { assetIds: arrayUnion(assetId) });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `worlds/${worldId}`);
  }
};

export const addCharactersToWorld = async (worldId: string, characterIds: string[]) => {
  if (!characterIds.length) return;
  try {
    await updateDoc(doc(db, 'worlds', worldId), { characterIds: arrayUnion(...characterIds) });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `worlds/${worldId}`);
  }
};

export const publishWorld = async (worldId: string) => {
  const path = `worlds/${worldId}`;
  try {
    const worldRef = doc(db, 'worlds', worldId);
    const worldSnap = await getDoc(worldRef);
    if (!worldSnap.exists()) return;

    const updates: any = {
      status: 'PUBLISHED',
      publishedAt: Date.now()
    };
    await updateDoc(worldRef, updates);

    // Also publish characters, lore, and timeline events for this world (subcollections)
    const subCollections = ['characters', 'lore', 'timeline'];
    for (const collName of subCollections) {
      const q = collection(db, 'worlds', worldId, collName);
      const snap = await getDocs(q);
      const batchPromises = snap.docs.map(d => updateDoc(d.ref, { isPublished: true }));
      await Promise.all(batchPromises);
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const seedDemoWorlds = async () => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;

  try {
    // Check if worlds already exist to avoid spamming demo content
    const existing = await fetchUserWorlds(uid);
    if (existing.length > 0) return;

    const { generateDemoWorlds } = await import('./geminiService');
    const demoData = await generateDemoWorlds();
    if (!demoData || demoData.length === 0) return;

    const images = {
      'Sci-Fi': {
        cover: "/src/assets/images/scifi_world_cover_1777698033630.png",
        char: "/src/assets/images/scifi_character_1777698077214.png"
      },
      'High Fantasy': {
        cover: "/src/assets/images/fantasy_world_cover_1777698049115.png",
        char: "/src/assets/images/fantasy_character_1777698090574.png"
      },
      'Surreal/Abstract': {
        cover: "/src/assets/images/surreal_world_cover_1777698063339.png",
        char: "/src/assets/images/surreal_character_1777698103671.png"
      }
    };

    const types = ['Sci-Fi', 'High Fantasy', 'Surreal/Abstract'];

    for (let i = 0; i < demoData.length; i++) {
      const data = demoData[i];
      const category = types[i] as keyof typeof images;
      
      const moduleId = await createClassroomModule({
        name: data.module.name,
        description: data.module.description,
        coverArt: images[category]?.cover || "/src/assets/images/aetherium_nexus_cover_1777697080242.png",
        isActive: true
      });

      const world = await createIPWorld({
        creatorId: uid,
        name: data.name,
        description: data.description,
        coverImage: images[category]?.cover || "/src/assets/images/aetherium_nexus_cover_1777697080242.png",
        worldType: 'FICTION',
        status: 'PUBLISHED',
        timelineConfig: { startYear: 0, endYear: 3000, unitName: 'Years' },
        themeConfig: { 
          primaryColor: data.primaryColor, 
          secondaryColor: data.secondaryColor, 
          backgroundId: 'stars', 
          useFrostedGlassDefault: true 
        },
        moduleIds: moduleId ? [moduleId] : [],
        createdAt: Date.now()
      });

      if (world) {
        await createCharacter({
          worldId: world.id,
          name: data.character.name,
          role: data.character.role,
          bio: data.character.bio,
          imageUrl: images[category]?.char || "/src/assets/images/sage_elara_1777697095344.png",
          stats: { influence: 80, resonance: 90 },
          tags: [category.split(' ')[0], 'AI-Generated'],
          appearanceAt: []
        });

        await createLore({
          worldId: world.id,
          title: data.lore.title,
          content: data.lore.content,
          type: data.lore.type as any,
          tags: ['Lore', category.split(' ')[0]]
        });

        await createTimelineEvent({
          worldId: world.id,
          timelineId: 'main',
          title: data.timelineEvent.title,
          description: data.timelineEvent.description,
          year: data.timelineEvent.year
        });
      }
    }
  } catch (error) {
    console.error("AI Seeding failed:", error);
  }
};

export const createCharacter = async (char: Partial<Character>) => {
  if (!char.worldId) throw new Error('worldId is required to create a character');
  const path = `worlds/${char.worldId}/characters`;
  try {
    const docRef = doc(collection(db, 'worlds', char.worldId, 'characters'));
    const newChar: Character = {
      // Keep World Hub tags (sourceApp/sourceRefId) and enhanced fields, or re-syncs duplicate.
      ...(removeUndefined(char) as Partial<Character>),
      id: docRef.id,
      worldId: char.worldId,
      name: char.name || 'Unknown',
      bio: char.bio || '',
      imageUrl: char.imageUrl || '',
      role: char.role || '',
      tags: char.tags || [],
      appearanceAt: char.appearanceAt || [],
      isPublished: char.isPublished ?? true
    };
    await setDoc(docRef, newChar);
    return newChar;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const updateCharacter = async (id: string, char: Partial<Character>) => {
  if (!char.worldId) throw new Error('worldId is required to update a character');
  const path = `worlds/${char.worldId}/characters/${id}`;
  try {
    const ref = doc(db, 'worlds', char.worldId, 'characters', id);
    // Only write fields that are actually set — never overwrite existing data with empty strings
    const updates = Object.fromEntries(
      Object.entries(char).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    await updateDoc(ref, updates);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const createLore = async (lore: Partial<LoreEntry>) => {
  if (!lore.worldId) throw new Error('worldId is required to create a lore entry');
  const path = `worlds/${lore.worldId}/lore`;
  try {
    const docRef = doc(collection(db, 'worlds', lore.worldId, 'lore'));
    const newLore: LoreEntry = {
      // Keep World Hub tags (sourceApp/sourceRefId) and enhanced fields, or re-syncs duplicate.
      ...(removeUndefined(lore) as Partial<LoreEntry>),
      id: docRef.id,
      worldId: lore.worldId,
      title: lore.title || 'Untitled',
      content: lore.content || '',
      tags: lore.tags || [],
      type: lore.type || 'BACKSTORY',
      conflictsDetected: [],
      isPublished: lore.isPublished ?? true
    };
    await setDoc(docRef, newLore);
    return newLore;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const updateLore = async (id: string, lore: Partial<LoreEntry>) => {
  if (!lore.worldId) throw new Error('worldId is required to update a lore entry');
  const path = `worlds/${lore.worldId}/lore/${id}`;
  try {
    const ref = doc(db, 'worlds', lore.worldId, 'lore', id);
    const updates = Object.fromEntries(
      Object.entries(lore).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    await updateDoc(ref, updates);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const createTimelineEvent = async (event: Partial<TimelineEvent>) => {
  if (!event.worldId) throw new Error('worldId is required to create a timeline event');
  const path = `worlds/${event.worldId}/timeline`;
  try {
    const docRef = doc(collection(db, 'worlds', event.worldId, 'timeline'));
    const newEvent: TimelineEvent = {
      // Keep World Hub tags (sourceApp/sourceRefId) and enhanced fields, or re-syncs duplicate.
      ...(removeUndefined(event) as Partial<TimelineEvent>),
      id: docRef.id,
      worldId: event.worldId,
      timelineId: event.timelineId || 'main',
      title: event.title || 'Untitled Event',
      description: event.description || '',
      year: event.year || 0,
      isPublished: event.isPublished ?? true,
      linkedCharacterIds: event.linkedCharacterIds || [],
      linkedLoreIds: event.linkedLoreIds || [],
      linkedAssetIds: event.linkedAssetIds || []
    };
    await setDoc(docRef, newEvent);
    return newEvent;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const updateTimelineEvent = async (id: string, event: Partial<TimelineEvent>) => {
  if (!event.worldId) throw new Error('worldId is required to update a timeline event');
  const path = `worlds/${event.worldId}/timeline/${id}`;
  try {
    const ref = doc(db, 'worlds', event.worldId, 'timeline', id);
    const updates = Object.fromEntries(
      Object.entries(event).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    await updateDoc(ref, updates);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

// --- TIMELINES ---

export const fetchWorldTimelines = async (worldId: string) => {
  try {
    const snap = await getDocs(collection(db, 'worlds', worldId, 'timelines'));
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as import('../types').Timeline));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, `worlds/${worldId}/timelines`);
    return [];
  }
};

export const createTimeline = async (timeline: { worldId: string; name: string; description?: string; color?: string }) => {
  const path = `worlds/${timeline.worldId}/timelines`;
  if (!auth.currentUser) throw new Error('Not authenticated');
  // Verify world exists. If creatorId is missing or blank (data from an older
  // creation path), patch it now so the Firestore rule's get() check passes.
  const worldSnap = await getDocFromServer(doc(db, 'worlds', timeline.worldId));
  if (!worldSnap.exists()) throw new Error(`World document not found (id: ${timeline.worldId}). Save the world first.`);
  const worldData = worldSnap.data();
  if (!worldData?.creatorId) {
    await updateDoc(doc(db, 'worlds', timeline.worldId), { creatorId: auth.currentUser.uid });
  } else if (worldData.creatorId !== auth.currentUser.uid) {
    throw new Error('You are not the creator of this world.');
  }
  try {
    const docRef = doc(collection(db, 'worlds', timeline.worldId, 'timelines'));
    const newTimeline = {
      id: docRef.id,
      worldId: timeline.worldId,
      name: timeline.name,
      description: timeline.description || '',
      color: timeline.color || '#a855f7',
      createdAt: Date.now(),
    };
    await setDoc(docRef, newTimeline);
    await updateDoc(doc(db, 'worlds', timeline.worldId), { timelineIds: arrayUnion(docRef.id) });
    return newTimeline;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
    throw e;
  }
};

export const updateTimeline = async (worldId: string, timelineId: string, updates: { name?: string; description?: string; color?: string }) => {
  try {
    const filtered = Object.fromEntries(Object.entries(updates).filter(([, v]) => v !== undefined && v !== ''));
    await updateDoc(doc(db, 'worlds', worldId, 'timelines', timelineId), filtered);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `worlds/${worldId}/timelines/${timelineId}`);
  }
};

export const deleteTimeline = async (worldId: string, timelineId: string) => {
  try {
    await deleteDoc(doc(db, 'worlds', worldId, 'timelines', timelineId));
    await updateDoc(doc(db, 'worlds', worldId), { timelineIds: arrayRemove(timelineId) });
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `worlds/${worldId}/timelines/${timelineId}`);
  }
};

export const setAssetTimeline = async (albumId: string, timelineId: string | null) => {
  try {
    await updateDoc(doc(db, 'albums', albumId), { timelineId: timelineId ?? null });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `albums/${albumId}`);
  }
};

export const setVideoTimeline = async (videoId: string, timelineId: string | null) => {
  try {
    await updateDoc(doc(db, 'videos', videoId), { timelineId: timelineId ?? null });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `videos/${videoId}`);
  }
};

// --- CURATED CONTENT ---

export const fetchAllPublicPlaylists = async () => {
  const path = 'playlists';
  try {
    const q = query(collection(db, path), orderBy('timestamp', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Playlist));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchAllPublicVideoPlaylists = async () => {
  const path = 'video_playlists';
  try {
    const q = query(collection(db, path), orderBy('timestamp', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as VideoPlaylist));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchPlaylistsByIds = async (ids: string[]) => {
  if (!ids || ids.length === 0) return [];
  try {
    const results = await Promise.all(ids.map(async id => {
      // First check playlists
      let docSnap = await getDoc(doc(db, 'playlists', id));
      if (docSnap.exists()) {
        return { ...docSnap.data(), id: docSnap.id } as Playlist;
      }
      // If not, check albums (projects)
      docSnap = await getDoc(doc(db, 'albums', id));
      if (docSnap.exists()) {
        const albumData = docSnap.data();
        // Convert album to Playlist shape
        return {
          id: docSnap.id,
          ownerId: albumData.ownerId || '',
          authorName: albumData.artist || 'Curator',
          title: albumData.title,
          coverImage: albumData.coverImage || '',
          tracks: albumData.tracks || [],
          trackIds: (albumData.tracks || []).map((t: Track) => t.id),
          isPublic: albumData.isPublic || true,
          timestamp: albumData.createdAt || Date.now()
        } as Playlist;
      }
      return null;
    }));
    return results.filter(Boolean) as Playlist[];
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, 'playlists/albums');
    return [];
  }
};

export const fetchVideoPlaylistsByIds = async (ids: string[]) => {
  if (!ids || ids.length === 0) return [];
  const path = 'video_playlists';
  try {
    const results = await Promise.all(ids.map(id => getDoc(doc(db, path, id))));
    return results.filter(d => d.exists()).map(d => ({ id: d.id, ...d.data() } as VideoPlaylist));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchVideosByIds = async (ids: string[]) => {
  if (!ids || ids.length === 0) return [];
  const path = 'videos';
  try {
    const results = await Promise.all(ids.map(id => getDoc(doc(db, path, id))));
    return filterReleasedVideos(results.filter(d => d.exists()).map(d => ({ id: d.id, ...d.data() } as Video)), auth.currentUser?.uid);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};


export const fetchGlobalArchiveItems = async (type?: 'MUSIC' | 'VIDEO' | 'BOOK' | 'PHOTO') => {
  const path = 'albums';
  try {
    let q = query(collection(db, path), where('isGlobalArchive', '==', true), orderBy('createdAt', 'desc'));
    if (type) {
      q = query(q, where('type', '==', type));
    }
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Album));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const syncPublicDomainAsset = async (item: any, mediaUrl: string, type: 'VIDEO' | 'AUDIO' | 'BOOK') => {
  try {
    const rawId = String(item.identifier || item.id || '').replace(/^public_domain_/, '');
    if (!rawId) return;

    // For public-domain VIDEO assets, always notify the server-side background ingestion worker
    // so the film is downloaded to the platform vault, passed through Mux (muxPlaybackId / muxAssetId),
    // and synced into both Firestore `albums` and `videos` just like a natively uploaded movie.
    if (type === 'VIDEO' && typeof window !== 'undefined') {
      fetch('/api/admin/film-ingest/ensure-on-platform', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: rawId,
          title: item.title,
          description: item.description || '',
          director: item.director || item.artist || 'Public Domain Archive',
          year: item.year || '',
          runtime: item.runtime || '',
          genre: item.genre || 'Classic Cinema',
          thumbnailUrl: item.thumbnailUrl || item.coverImage || '',
          source: item.source || 'INTERNET_ARCHIVE',
          videoUrl: mediaUrl || item.videoUrl || '',
          sourceUrl: item.sourceUrl || '',
          rights: item.rights || 'Public Domain',
        }),
      }).catch(() => {});
    }

    // Check if it already exists
    const existingDoc = await getDoc(doc(db, 'albums', `public_domain_${rawId}`));
    if (existingDoc.exists()) {
      return; // Already hosted (server worker will patch muxPlaybackId onto it once ready)
    }

    // Creating the platform-hosted version
    const newAlbum: Partial<Album> = {
      id: `public_domain_${rawId}`,
      title: item.title,
      artist: item.director || item.artist || item.genre || 'Public Domain Archive',
      description: item.description || '',
      coverImage: item.thumbnailUrl || item.coverImage || '',
      headerImage: item.thumbnailUrl || item.coverImage || '',
      type: type === 'AUDIO' ? 'MUSIC' : type,
      ownerId: 'system_admin',
      isGlobalArchive: true,
      isPublic: true,
      createdAt: Date.now(),
      themeColor: '#000000',
      genre: item.genre,
    };

    if (type === 'VIDEO') {
      newAlbum.subType = 'MOVIE'; // Movement or movie
      newAlbum.tracks = [{
        id: `track_${rawId}`,
        title: item.title,
        artist: item.director || item.artist || item.genre || 'Public Domain Archive',
        url: mediaUrl,
        videoUrl: mediaUrl,
        audioUrl: mediaUrl,
        albumCover: item.thumbnailUrl || item.coverImage || '',
        mediaKind: 'VIDEO',
        isGlobalArchive: true,
      } as any];
    } else if (type === 'AUDIO') {
      newAlbum.type = 'MUSIC';
      newAlbum.tracks = [{
        id: `track_${rawId}`,
        title: item.title,
        artist: item.artist,
        url: mediaUrl,
        albumCover: item.thumbnailUrl || '',
        isGlobalArchive: true
      }];
    } else if (type === 'BOOK') {
      newAlbum.bookChapters = [{
        id: `chapter_${rawId}`,
        title: 'Full Book',
        url: mediaUrl
      }];
    }

    await setDoc(doc(db, 'albums', newAlbum.id!), newAlbum);
    console.log('[System Admin] Automagically cloned public domain asset to Global platform hosting: ', newAlbum.id);

  } catch (error) {
    console.error('Failed to sync public domain asset to platform:', error);
  }
};

export const saveGlobalArchiveItem = async (album: Partial<Album>) => {
  const path = 'albums';
  try {
    const id = album.id || `global_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const data = removeUndefined({
      ...album,
      id,
      isGlobalArchive: true,
      isPublic: true,
      ownerId: 'system_library',
      createdAt: album.createdAt || Date.now()
    });
    await setDoc(doc(db, path, id), data);
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

/**
 * Automator tool to fetch public domain books from Library of Congress
 * and populate the global library.
 */
export const syncLibraryOfCongressBooks = async () => {
  const path = 'albums';
  console.log('Starting Library of Congress Sync...');
  try {
    // LOC Search for public domain books
    const locUrl = 'https://www.loc.gov/books/?fo=json&at=results&c=10&fa=access-restricted:false&q=public+domain';
    const response = await fetch(locUrl);
    const data = await response.json();
    
    if (!data.results) {
      console.warn('No results found from Library of Congress API');
      return [];
    }

    const savedIds: string[] = [];

    for (const item of data.results) {
      // Check if already exists by title/author
      const q = query(
        collection(db, path), 
        where('isGlobalArchive', '==', true),
        where('title', '==', item.title || 'Untitled')
      );
      const existing = await getDocs(q);
      if (!existing.empty) continue;

      // Extract metadata
      const title = item.title || 'Untitled Archive';
      const author = (item.contributor && item.contributor[0]) || 'Various Authors';
      const description = item.description ? item.description[0] : (item.summary ? item.summary[0] : 'Historical public domain archive from the Library of Congress.');
      const coverImage = (item.image_url && item.image_url[0]) || `https://picsum.photos/seed/${item.id}/800/1200`;
      
      // Attempt to find a direct text or PDF link in the resources/links
      // LoC search results often have 'url' which is the landing page.
      // We simulate deep-linked text extraction.
      const sourceUrl = item.url || `https://www.loc.gov/item/${item.id}/`;
      
      const bookChapters = [
        {
          id: `chapter_1_${Date.now()}`,
          title: 'Title Page & Introduction',
          content: `${title}\nBy ${author}\n\n${description}\n\n[ This book has been automatically archived from the Library of Congress Public Domain collection. ]`,
          price: 0
        },
        {
          id: `chapter_full_${Date.now()}`,
          title: 'Full Text Access',
          content: `To provide the most accurate reading experience, the system has connected to the Library of Congress servers. \n\nOriginal Digital Identifier: ${item.id}\nSource: ${sourceUrl}\n\n[ FULL TEXT INTEGRATION ACTIVE ]\n\nThis is a placeholder for the digitized full-text stream retrieved from the LoC Open Access archives.`,
          url: sourceUrl, // Link to LoC viewer
          price: 0
        }
      ];

      const album: Partial<Album> = {
        title,
        artist: author, // Author for books
        description,
        coverImage,
        type: 'BOOK',
        bookChapters,
        createdAt: Date.now(),
        genre: 'History/Classics',
        tags: ['PUBLIC_DOMAIN', 'LIBRARY_OF_CONGRESS', 'ARCHIVE']
      };

      const id = await saveGlobalArchiveItem(album);
      if (id) savedIds.push(id);
    }

    console.log(`Sync completed. Added ${savedIds.length} new items.`);
    
    // Update last sync time in system config
    await setDoc(doc(db, 'systemConfig', 'library_sync'), {
      lastSync: Date.now(),
      status: 'SUCCESS',
      newItemsCount: savedIds.length
    }, { merge: true });

    return savedIds;
  } catch (e) {
    console.error('Library of Congress Sync Failed:', e);
    await setDoc(doc(db, 'systemConfig', 'library_sync'), {
      status: 'FAILED',
      lastError: e instanceof Error ? e.message : 'Unknown Error',
      lastAttempt: Date.now()
    }, { merge: true });
    return [];
  }
};

export const fetchLibrarySyncConfig = async () => {
  try {
    const d = await getDoc(doc(db, 'systemConfig', 'library_sync'));
    return d.exists() ? d.data() : null;
  } catch (e) {
    return null;
  }
};

export const updateLibrarySyncConfig = async (config: any) => {
  try {
    await setDoc(doc(db, 'systemConfig', 'library_sync'), config, { merge: true });
  } catch (e) {
    console.error('Failed to update sync config', e);
  }
};

export const resyncBookItem = async (albumId: string) => {
  const albumRef = doc(db, 'albums', albumId);
  try {
    const snap = await getDoc(albumRef);
    if (!snap.exists()) return;
    // Simulate re-fetching latest metadata/content
    await updateDoc(albumRef, {
      lastResynced: Date.now(),
      status: 'VERIFIED'
    });
  } catch (e) {
    console.error("Resync failed", e);
  }
};

export const toggleGlobalArchiveVisibility = async (id: string, isVisible: boolean) => {
  try {
    await updateDoc(doc(db, 'albums', id), { isPublic: isVisible });
  } catch (e) {
    console.error("Visibility toggle failed", e);
  }
};

export const claimPioneerReward = async (uid: string) => {
  try {
    await updateDoc(doc(db, 'users', uid), {
      pioneerRewardClaimed: true,
      storageLimit: 0, // 0 = Unlimited
      tier: 'PIONEER'
    });
  } catch (e) {
    console.error("Failed to claim reward:", e);
  }
};

export const fetchSystemSettingsConfig = async (): Promise<SystemSettingsConfig> => {
  const path = 'systemConfig/settings';
  const defaultConfig: SystemSettingsConfig = {
    id: 'settings',
    adRatios: { userPromos: 50, partners: 20, thirdParty: 30 },
    fastChannelAds: { adInterval: 5, maxAdDuration: 90, rulesEnabled: true },
    globalFreeStorageLimit: 25 * 1024 * 1024 * 1024,
    radioAdInterval: 20,
    stingers: [],
    isLiveStreamAdsEnabledDefault: true,
    externalSocialLinks: {
      xEnabled: false,
      mastodonEnabled: false,
      blueskyEnabled: false,
      threadsEnabled: false
    },
    crossoverEnabled: true,
    updatedAt: Date.now()
  };
  try {
    const docSnap = await getDoc(doc(db, 'systemConfig', 'settings'));
    if (docSnap.exists()) {
      return docSnap.data() as SystemSettingsConfig;
    } else {
      // Only write the default doc if the user is authenticated (admin check skipped for speed)
      if (auth.currentUser) {
        setDoc(doc(db, 'systemConfig', 'settings'), defaultConfig).catch(() => {});
      }
      return defaultConfig;
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
    return defaultConfig;
  }
};

export const updateSystemSettingsConfig = async (config: Partial<SystemSettingsConfig>) => {
  const path = 'systemConfig/settings';
  try {
    await setDoc(doc(db, 'systemConfig', 'settings'), config, { merge: true });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

// ── Landing Background ────────────────────────────────────────────────────────

export const fetchLandingBgConfig = async (): Promise<import('../types').LandingBgConfig | null> => {
  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'landingBg'));
    return snap.exists() ? (snap.data() as import('../types').LandingBgConfig) : null;
  } catch {
    return null;
  }
};

export const saveLandingBgConfig = async (config: import('../types').LandingBgConfig): Promise<void> => {
  await setDoc(doc(db, 'systemConfig', 'landingBg'), config);
};

// ── The Endless Hour (channel 8.1) — Inflection Points config ──────────────────
// The song pool + policy an admin edits. The channel's deterministic scheduler and the admin panel
// both read this; a dedicated doc (like landingBg) rather than overloading systemConfig/settings.

export const fetchEndlessHourConfig = async (): Promise<import('./fast/inflection').EndlessHourConfig> => {
  const { EMPTY_ENDLESS_HOUR_CONFIG } = await import('./fast/inflection');
  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'endlessHour'));
    if (snap.exists()) {
      const d = snap.data() as Partial<import('./fast/inflection').EndlessHourConfig>;
      return {
        pool: Array.isArray(d.pool) ? d.pool : [],
        policy: { ...EMPTY_ENDLESS_HOUR_CONFIG.policy, ...(d.policy || {}) },
        sound: d.sound,
      };
    }
    return EMPTY_ENDLESS_HOUR_CONFIG;
  } catch {
    return EMPTY_ENDLESS_HOUR_CONFIG;
  }
};

export const updateEndlessHourConfig = async (config: import('./fast/inflection').EndlessHourConfig): Promise<void> => {
  await setDoc(doc(db, 'systemConfig', 'endlessHour'), config);
};

/** The one global, platform-curated "Inflection Points" playlist. Fixed id so re-syncing overwrites
 *  it rather than making a new one each time. */
export const INFLECTION_PLAYLIST_ID = 'curated_inflection_points';

/**
 * Mirror the enabled pool into the global "Inflection Points" Chora playlist and feature it.
 *
 * The songs that surface on the channel are the same tracks people can then play on their own —
 * so the pool IS the playlist. Idempotent: overwrites the fixed playlist doc and ensures its id is
 * in the curated list (which is what makes it appear for everyone under Staff Picks in Chora).
 */
export const syncInflectionPlaylist = async (pool: import('./fast/inflection').InflectionSong[]): Promise<void> => {
  const enabled = pool.filter((s) => s.enabled && s.audioUrl);
  const tracks = enabled.map((s, i) => ({
    id: s.id,
    title: s.title,
    artist: s.artist,
    url: s.audioUrl,
    duration: s.durationSec,
    albumCover: s.coverUrl || '',
    trackNo: i + 1,
  }));
  const playlist = {
    id: INFLECTION_PLAYLIST_ID,
    ownerId: 'plajah',
    authorName: 'Plajah',
    title: 'Inflection Points',
    description: 'The songs that surface on The Endless Hour — and bend it afterward.',
    coverImage: enabled[0]?.coverUrl || '',
    trackIds: tracks.map((t) => t.id),
    tracks,
    isDraft: false,
    timestamp: Date.now(),
  };
  await setDoc(doc(db, 'playlists', INFLECTION_PLAYLIST_ID), playlist);
  // Feature it globally (idempotent) so it appears for every user.
  try {
    const settings = await fetchSystemSettingsConfig();
    const curated = new Set(settings.curatedMusicPlaylists || []);
    if (!curated.has(INFLECTION_PLAYLIST_ID)) {
      curated.add(INFLECTION_PLAYLIST_ID);
      await updateSystemSettingsConfig({ curatedMusicPlaylists: [...curated] });
    }
  } catch { /* featuring is best-effort; the playlist doc still exists */ }
};

export const uploadLandingBgAsset = async (
  file: File,
  onProgress?: (pct: number) => void
): Promise<{ url: string; thumbnailUrl?: string }> => {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const path = `landing-bg/${Date.now()}_${file.name}`;
  const sRef = ref(storage, path);
  const task = uploadBytesResumable(sRef, file);
  await new Promise<void>((resolve, reject) => {
    task.on('state_changed',
      snap => onProgress?.(Math.round(snap.bytesTransferred / snap.totalBytes * 100)),
      reject,
      resolve
    );
  });
  const url = await getDownloadURL(task.snapshot.ref);
  return { url };
};

/** Upload one Fabula project asset (a local blob) to durable cloud storage and return its
 *  download URL, so the project's media is available on any device. Path is scoped to the
 *  signed-in user + project + asset id (stable — re-uploads overwrite the same object). */
export const uploadFabulaAsset = async (
  projectId: string,
  assetId: string,
  blob: Blob,
  filename?: string,
  onProgress?: (pct: number) => void
): Promise<string> => {
  const uid = firebaseAuth.currentUser?.uid;
  if (!uid) throw new Error('Sign in to sync');
  const ext = (filename?.split('.').pop() || blob.type.split('/')[1] || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  // Under users/{uid}/** — the existing storage rule already lets the owner write here.
  const path = `users/${uid}/fabula/${projectId}/${assetId}.${ext || 'bin'}`;
  const sRef = ref(storage, path);
  const task = uploadBytesResumable(sRef, blob, blob.type ? { contentType: blob.type } : undefined);
  await new Promise<void>((resolve, reject) => {
    task.on('state_changed',
      snap => onProgress?.(Math.round(snap.bytesTransferred / Math.max(1, snap.totalBytes) * 100)),
      reject, resolve);
  });
  return await getDownloadURL(task.snapshot.ref);
};

export const fetchSportsHeroConfig = async (): Promise<import('../types').SportsHeroConfig | null> => {
  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'sportsHero'));
    return snap.exists() ? (snap.data() as import('../types').SportsHeroConfig) : null;
  } catch {
    return null;
  }
};

export const saveSportsHeroConfig = async (config: import('../types').SportsHeroConfig): Promise<void> => {
  await setDoc(doc(db, 'systemConfig', 'sportsHero'), config);
};

export const uploadSportsHeroAsset = async (
  file: File,
  onProgress?: (pct: number) => void
): Promise<{ url: string }> => {
  const path = `sports-hero/${Date.now()}_${file.name}`;
  const sRef = ref(storage, path);
  const task = uploadBytesResumable(sRef, file);
  await new Promise<void>((resolve, reject) => {
    task.on('state_changed',
      snap => onProgress?.(Math.round(snap.bytesTransferred / snap.totalBytes * 100)),
      reject,
      resolve
    );
  });
  const url = await getDownloadURL(task.snapshot.ref);
  return { url };
};


// ── Club Cover Media ─────────────────────────────────────────────────────────

export interface ClubCoverMediaDoc {
  id: string;
  url: string;
  type: 'image' | 'video';
  name: string;
  order: number;
  uploadedAt: number;
}

export const uploadClubCoverMediaFile = async (
  file: File,
  order: number,
  onProgress?: (pct: number) => void,
): Promise<ClubCoverMediaDoc> => {
  const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
  const ext  = file.name.split('.').pop()?.toLowerCase() ?? '';
  const type = IMAGE_EXTS.includes(ext) ? 'image' : 'video';
  const slug = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase();
  const sRef = ref(storage, `club-cover-media/${slug}`);
  // Explicit contentType so Storage rules isAllowedContentType() check passes.
  const contentType = file.type || (type === 'video' ? 'video/mp4' : 'image/jpeg');
  const task = uploadBytesResumable(sRef, file, { contentType });
  await new Promise<void>((resolve, reject) => {
    task.on('state_changed',
      snap => onProgress?.(Math.round(snap.bytesTransferred / snap.totalBytes * 100)),
      reject,
      resolve,
    );
  });
  const url = await getDownloadURL(task.snapshot.ref);
  const docData: Omit<ClubCoverMediaDoc, 'id'> = {
    url, type, name: file.name, order, uploadedAt: Date.now(),
  };
  await setDoc(doc(db, 'clubCoverMedia', slug), docData);
  return { id: slug, ...docData };
};

export const deleteClubCoverMediaFile = async (id: string): Promise<void> => {
  await deleteDoc(doc(db, 'clubCoverMedia', id));
};

export const saveClubCoverSettings = async (settings: {
  mode: 'off' | 'single' | 'slideshow';
  singleItemId?: string | null;
  slideshowOrder?: 'random' | 'sequential';
}): Promise<void> => {
  await setDoc(doc(db, 'clubCoverSettings', 'main'), settings, { merge: true });
};

export const deleteGlobalArchiveItem = async (id: string) => {
  const path = `albums/${id}`;
  try {
    await deleteDoc(doc(db, 'albums', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const fetchUniverses = async () => {
    const path = 'universes';
    try {
      const q = query(collection(db, path), orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as Universe));
    } catch (e) {
      handleFirestoreError(e, OperationType.LIST, path);
      return [];
    }
  };
  
  export const saveUniverse = async (universe: Partial<Universe>) => {
    const path = 'universes';
    try {
      const id = universe.id || `uni_${Date.now()}`;
      const data = removeUndefined({
        ...universe,
        id,
        createdAt: universe.createdAt || Date.now()
      });
      await setDoc(doc(db, path, id), data);
      return id;
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, path);
    }
  };
  
  export const deleteUniverse = async (id: string) => {
    const path = `universes/${id}`;
    try {
      await deleteDoc(doc(db, 'universes', id));
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, path);
    }
  };

// --- POSTS & FEED ---
// Resolve an author's education role (cached ~5min) so posts from schools/teachers/students —
// and participating parents — get tagged for the Academia school-community feed. NOT generic
// platform admins. Returns null for everyone else (their posts stay out of the school feed).
const _eduRoleCache = new Map<string, { role: Post['eduRole'] | null; at: number }>();
export const resolveEduRole = async (uid: string): Promise<Post['eduRole'] | null> => {
  const cached = _eduRoleCache.get(uid);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.role;
  let role: Post['eduRole'] | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const d: any = snap.exists() ? snap.data() : {};
    const t = d.accountType;
    if (t === 'TEACHER' || d.isTeacher || (d.teacherVerification && d.teacherVerification !== 'UNVERIFIED')) role = 'TEACHER';
    else if (t === 'STUDENT' || t === 'CHILD' || d.childState === 'SCHOOL_PROVISIONED' || d.provisionedByTeacherUid) role = 'STUDENT';
    else if (d.isSchoolAdmin) role = 'SCHOOL';
    else if (t === 'PARENT') role = 'PARENT';
  } catch { /* non-fatal — just don't tag */ }
  _eduRoleCache.set(uid, { role, at: Date.now() });
  return role;
};

export const createPost = async (post: Partial<Post>, opts?: { postId?: string }) => {
  if (!auth.currentUser) return;
  // Audience (services/audienceCore): Public → posts; plain Followers → private_posts (live
  // follow check); lists / custom / only me → circle_posts readable by audienceUids only.
  // With no explicit audience, private accounts write to `private_posts` as before.
  let path: 'posts' | 'private_posts' | 'circle_posts';
  let audienceFields: Record<string, unknown> = {};
  if (post.audienceSpec && post.orgAudience !== 'DEPARTMENT' && post.orgAudience !== 'INTERNAL') {
    const r = await import('./audienceService').then(m => m.resolveForMe(post.audienceSpec!));
    path = r.collection;
    audienceFields = {
      audience: r.spec.preset, audienceSpec: r.spec,
      ...(r.collection === 'circle_posts' ? { audienceUids: r.audienceUids || [], audienceLists: r.audienceLists || [] } : {}),
    };
  } else {
    path = await import('./privatePostsService')
      .then(m => m.resolvePostCollectionForMe(post)).catch(() => 'posts' as const);
  }
  const feedPath = 'feed';
  try {
    // "Operate as org": a caller may present the post as an organization the user
    // runs. authorId STAYS the user's uid (ownership + Storage/rules), while the
    // displayed name/photo become the org's + authorOrgId/authorIsOrg mark it.
    const orgId = (post as any).authorOrgId as string | undefined;
    const authorName = post.authorName || auth.currentUser.displayName || 'Anonymous';
    const authorPhoto = post.authorPhoto || auth.currentUser.photoURL || '';
    // Tag posts from education accounts so they surface in the Academia school-community feed.
    const eduRole = post.eduRole ?? (await resolveEduRole(auth.currentUser.uid).catch(() => null)) ?? undefined;
    const eduFields = eduRole ? { isEduPost: true, eduRole } : {};
    const postData = removeUndefined({
      ...post,
      ...audienceFields,
      text: post.text || '',
      authorId: auth.currentUser.uid,
      authorName,
      authorPhoto,
      ...eduFields,
      // authorIsOrg:false = a member posting as THEMSELF into the org's feed (authorOrgId only routes it there).
      ...(orgId ? { authorIsOrg: (post as any).authorIsOrg !== false, authorOrgId: orgId } : {}),
      likesCount: 0,
      commentsCount: 0,
      timestamp: Date.now(),
      // Elevate DEPARTMENT-thread posts are private to that department (rules grant read via orgInDepartment).
      // INTERNAL (org members only) is private the same way: never on a public timeline, read via orgIsMember in rules.
      isPublic: post.orgAudience === 'DEPARTMENT' || post.orgAudience === 'INTERNAL' ? false : path === 'posts',
      targetUserId: post.targetUserId || null,
      targetUserName: post.targetUserName || null
    });
    // opts.postId = deterministic id (scheduled posts: `sched_<scheduledId>`, shared with the server publisher in
    // routes/socialServer.ts) so a client+server double publish can never create two posts. If a post with that
    // id already exists (in either collection) it was already published — return it untouched.
    let docRef: { id: string };
    if (opts?.postId) {
      const siblings = (['posts', 'private_posts', 'circle_posts'] as const).filter(c => c !== path);
      const found = await Promise.all([path, ...siblings].map(c => getDoc(doc(db, c, opts.postId!)).catch(() => null)));
      if (found.some(s => s?.exists())) return opts.postId;
      const ref = doc(db, path, opts.postId);
      await setDoc(ref, postData);
      docRef = ref;
    } else {
      docRef = await addDoc(collection(db, path), postData);
    }
    // Server media-safety scan (routes/trustSafety.ts) — non-blocking; the cron sweep is the backstop.
    void import('./safety/safetyScanClient').then(m => m.scanCreatedPost(path, docRef.id, post.media)).catch(() => {});

    // Department-private posts never mirror to the global feed or notify followers.
    if (post.orgAudience === 'DEPARTMENT' || post.orgAudience === 'INTERNAL' || postData.isPublic === false) return docRef.id;
    // List / custom posts: no feed mirror, no follower blast (only the chosen people can open them).
    if (path === 'circle_posts') return docRef.id;
    // Followers-only posts never mirror to the world-readable `feed` collection.
    if (path === 'private_posts') {
      notifyFollowers(auth.currentUser.uid, 'CONTENT', 'New Post', `${auth.currentUser.displayName} shared a new post`, 'FEED', docRef.id);
      return docRef.id;
    }

    // Mirror to feed collection — fire-and-forget so a feed write failure can't kill the post
    addDoc(collection(db, feedPath), {
      authorId: auth.currentUser.uid,
      authorName,
      authorPhoto,
      // Same mark as the post: a member posting as themself into an org feed stays authorIsOrg:false here too.
      ...(orgId ? { authorIsOrg: postData.authorIsOrg === true, authorOrgId: orgId } : {}),
      type: mediaFeedType(post.media),
      content: post.text || '',
      timestamp: Date.now(),
      likesCount: 0,
      commentCount: 0,
      shareCount: 0,
      ...(firstImageUrl(post.media) ? { imageUrl: firstImageUrl(post.media) } : {}),
      ...(sanitizeMediaForWrite(post.media) ? { media: sanitizeMediaForWrite(post.media) } : {}),
      originalPostId: docRef.id
    }).catch(() => {});

    // Notify followers
    notifyFollowers(auth.currentUser.uid, 'CONTENT', 'New Post', `${auth.currentUser.displayName} shared a new post`, 'FEED', docRef.id);
    // Open networks (fediverse followers, Nostr auto-publish): server re-checks author + rules; never blocks the post.
    void import('./openNetworks/federateClient').then(m => m.announcePost(docRef.id, 'create')).catch(() => {});

    // Posting directly on someone else's feed/wall → notify that person specifically.
    const targetUid = (post as any).targetUserId as string | undefined;
    if (targetUid && targetUid !== auth.currentUser.uid) {
      createNotification({
        userId: targetUid,
        senderId: auth.currentUser.uid,
        senderName: authorName,
        senderPhoto: authorPhoto,
        type: 'CONTENT',
        title: 'New post on your feed',
        message: `${authorName} posted on your feed`,
        link: 'FEED',
        targetId: docRef.id,
      }).catch(() => {});
    }

    return docRef.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

/**
 * Resolve a composer AssetEmbed into the post fields that render it. A shared ALBUM (Chora
 * music) becomes a full `albumEmbed` so PostCard shows the inline MiniMusicPlayer; every
 * platform asset also keeps a light `assetEmbed` reference so nothing is silently dropped.
 * (The three composer onPost handlers previously ignored assetEmbed entirely — music never
 * embedded in posts.)
 */
export const postFieldsForAssetEmbed = async (
  assetEmbed?: { type: string; id: string; title?: string; imageUrl?: string; subtitle?: string }
): Promise<Record<string, any>> => {
  if (!assetEmbed?.id) return {};
  const fields: Record<string, any> = { assetEmbed };
  if (assetEmbed.type === 'ALBUM' || assetEmbed.type === 'TRACK') {
    try {
      const snap = await getDoc(doc(db, 'albums', assetEmbed.id));
      if (snap.exists()) { fields.albumEmbed = { id: snap.id, ...snap.data() }; fields.autoPlayEmbed = false; }
    } catch { /* keep the light reference card */ }
  } else if (assetEmbed.type === 'VIDEO') {
    try {
      const snap = await getDoc(doc(db, 'videos', assetEmbed.id));
      if (snap.exists()) {
        const d: any = snap.data();
        const pid = d.muxPlaybackId;
        fields.media = [{
          type: 'VIDEO',
          id: snap.id,
          title: d.title || assetEmbed.title || 'Reello Video',
          thumbnail: d.thumbnailUrl || d.coverImageUrl || assetEmbed.imageUrl,
          muxPlaybackId: pid,
          url: hostedStreamUrl({ ...d, muxPlaybackId: pid }),
        }];
      }
    } catch { /* keep the light reference card */ }
  }
  return fields;
};

export const updatePost = async (postId: string, updates: Partial<Post>, col: 'posts' | 'private_posts' | 'circle_posts' = 'posts') => {
  if (!auth.currentUser) return;
  const path = `${col}/${postId}`;
  try {
    const updateData = removeUndefined({
      ...updates,
      modifiedAt: Date.now()
    });
    await updateDoc(doc(db, col, postId), updateData);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const deletePost = async (postId: string, col: 'posts' | 'private_posts' | 'circle_posts' = 'posts') => {
  if (!auth.currentUser) return;
  const path = `${col}/${postId}`;
  try {
    await deleteDoc(doc(db, col, postId));
    if (col !== 'posts') return; // no feed mirror for private / list posts
    // Tell fediverse servers that held a copy (no-op if it never federated).
    void import('./openNetworks/federateClient').then(m => m.announcePost(postId, 'delete')).catch(() => {});
    // Cascade delete the corresponding feed mirror (created by createPost)
    const feedQuery = query(collection(db, 'feed'), where('originalPostId', '==', postId));
    const feedSnap = await getDocs(feedQuery);
    await Promise.all(feedSnap.docs.map(d => deleteDoc(d.ref)));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const deleteFeedItem = async (itemId: string) => {
  if (!auth.currentUser) return;
  const path = `feed/${itemId}`;
  try {
    await deleteDoc(doc(db, 'feed', itemId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const togglePostLike = async (postId: string): Promise<{ liked: boolean; likesCount: number } | undefined> => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const postRef = doc(db, 'posts', postId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(postRef);
      if (!snap.exists()) return;
      const data = snap.data();
      const likedBy: string[] = data.likedBy || [];
      const alreadyLiked = likedBy.includes(uid);
      tx.update(postRef, {
        likedBy: alreadyLiked ? arrayRemove(uid) : arrayUnion(uid),
        likesCount: increment(alreadyLiked ? -1 : 1)
      });
      return { liked: !alreadyLiked, likesCount: (data.likesCount || 0) + (alreadyLiked ? -1 : 1) };
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `posts/${postId}`);
  }
};

// --- POST COMMENTS (clean, dedicated functions) ---
export const subscribeToPostComments = (postId: string, callback: (comments: any[]) => void, col: 'posts' | 'private_posts' | 'circle_posts' = 'posts') => {
  const q = query(
    collection(db, col, postId, 'comments'),
    orderBy('timestamp', 'asc')
  );
  return onSnapshot(q, snapshot => {
    callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
  }, err => handleFirestoreError(err, OperationType.LIST, `${col}/${postId}/comments`));
};

export const addPostComment = async (
  postId: string, text: string, parentId?: string | null,
  videoUrl?: string, audioUrl?: string, gifUrl?: string, imageUrl?: string,
  col: 'posts' | 'private_posts' | 'circle_posts' = 'posts',
  /** Extra embeds, e.g. `show` ({ owner, id, title, cover }: a published Themed Show). */
  extra?: { show?: { owner: string; id: string; title?: string; cover?: string } },
) => {
  if (!auth.currentUser) throw new Error('Not authenticated');
  const displayName = auth.currentUser.displayName || 'Anonymous';
  const commentData: Record<string, any> = {
    author: displayName,
    text: text.trim(),
    authorId: auth.currentUser.uid,
    authorName: displayName,
    authorPhoto: auth.currentUser.photoURL || '',
    uid: auth.currentUser.uid,
    timestamp: Date.now(),
    parentId: parentId || null,
    likedBy: [] as string[],
    likesCount: 0,
  };
  if (imageUrl) commentData.imageUrl = imageUrl;
  if (videoUrl) commentData.videoUrl = videoUrl;
  if (audioUrl) commentData.audioUrl = audioUrl;
  if (gifUrl)   commentData.gifUrl   = gifUrl;
  if (extra?.show?.owner && extra.show.id) {
    const s = extra.show;
    commentData.show = { owner: s.owner, id: s.id, ...(s.title ? { title: s.title.slice(0, 200) } : {}), ...(s.cover ? { cover: s.cover } : {}) };
  }
  const docRef = await addDoc(collection(db, col, postId, 'comments'), commentData);
  updateDoc(doc(db, col, postId), { commentsCount: increment(1) }).catch(() => {});
  return { id: docRef.id, ...commentData };
};

export const deletePostComment = async (postId: string, commentId: string, col: 'posts' | 'private_posts' | 'circle_posts' = 'posts') => {
  if (!auth.currentUser) return;
  await deleteDoc(doc(db, col, postId, 'comments', commentId));
  updateDoc(doc(db, col, postId), { commentsCount: increment(-1) }).catch(() => {});
};

export const toggleCommentLike = async (postId: string, commentId: string, col: 'posts' | 'private_posts' | 'circle_posts' = 'posts'): Promise<boolean | undefined> => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const ref = doc(db, col, postId, 'comments', commentId);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return false;
    const likedBy: string[] = snap.data().likedBy || [];
    const liked = likedBy.includes(uid);
    tx.update(ref, {
      likedBy: liked ? arrayRemove(uid) : arrayUnion(uid),
      likesCount: increment(liked ? -1 : 1)
    });
    return !liked;
  });
};

// ─── CLUB POST COMMENTS ───────────────────────────────────────────────────────

export const subscribeToClubPostComments = (postId: string, callback: (comments: any[]) => void) => {
  const q = query(
    collection(db, 'clubPosts', postId, 'comments'),
    orderBy('timestamp', 'asc')
  );
  return onSnapshot(q, snapshot => {
    callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
  }, err => handleFirestoreError(err, OperationType.LIST, `clubPosts/${postId}/comments`));
};

export const addClubPostComment = async (
  postId: string, text: string, parentId?: string | null, gifUrl?: string,
  media?: { imageUrl?: string; videoUrl?: string; audioUrl?: string },
) => {
  if (!auth.currentUser) throw new Error('Not authenticated');
  const displayName = auth.currentUser.displayName || 'Anonymous';
  const commentData: Record<string, any> = {
    author: displayName,
    text: text.trim(),
    authorId: auth.currentUser.uid,
    authorName: displayName,
    authorPhoto: auth.currentUser.photoURL || '',
    uid: auth.currentUser.uid,
    timestamp: Date.now(),
    parentId: parentId || null,
    likedBy: [],
    likesCount: 0,
  };
  if (gifUrl) commentData.gifUrl = gifUrl;
  if (media?.imageUrl) commentData.imageUrl = media.imageUrl;
  if (media?.videoUrl) commentData.videoUrl = media.videoUrl;
  if (media?.audioUrl) commentData.audioUrl = media.audioUrl;
  const docRef = await addDoc(collection(db, 'clubPosts', postId, 'comments'), commentData);
  updateDoc(doc(db, 'clubPosts', postId), { commentCount: increment(1) }).catch(() => {});
  return { id: docRef.id, ...commentData };
};

export const deleteClubPostComment = async (postId: string, commentId: string) => {
  if (!auth.currentUser) return;
  await deleteDoc(doc(db, 'clubPosts', postId, 'comments', commentId));
  updateDoc(doc(db, 'clubPosts', postId), { commentCount: increment(-1) }).catch(() => {});
};

export const toggleClubPostCommentLike = async (postId: string, commentId: string) => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const ref = doc(db, 'clubPosts', postId, 'comments', commentId);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const likedBy: string[] = snap.data().likedBy || [];
    const liked = likedBy.includes(uid);
    tx.update(ref, {
      likedBy: liked ? arrayRemove(uid) : arrayUnion(uid),
      likesCount: increment(liked ? -1 : 1),
    });
  });
};

export const listenToUserPosts = (uid: string, callback: (posts: Post[]) => void) => {
  const postsPath = 'posts';

  const postsQuery = query(
    collection(db, postsPath),
    or(
      where('authorId', '==', uid),
      where('targetUserId', '==', uid)
    ),
    orderBy('timestamp', 'desc')
  );

  const unsubscribePosts = onSnapshot(postsQuery, (snapshot) => {
    const items = snapshot.docs.map(d => ({
      id: d.id,
      ...d.data(),
      sourceCollection: 'posts',
      timestamp: safeToMillis(d.data().timestamp || (d.metadata.hasPendingWrites ? Date.now() : 0))
    } as Post));
    callback(items);
  }, (err) => handleFirestoreError(err, OperationType.LIST, postsPath));

  return unsubscribePosts;
};

export const listenToGlobalPosts = (callback: (posts: Post[]) => void) => {
  const postsPath = 'posts';
  // No isPublic filter — createPost forces isPublic:true on all posts and the
  // single-field orderBy index is auto-created by Firestore (no composite index needed)
  const postsQuery = query(collection(db, postsPath), orderBy('timestamp', 'desc'), limit(50));

  const unsubscribePosts = onSnapshot(postsQuery, (snapshot) => {
    const items = snapshot.docs
      .map(d => ({
        id: d.id,
        ...d.data(),
        sourceCollection: 'posts',
        timestamp: safeToMillis(d.data().timestamp)
      } as Post))
      .filter(p => p.timestamp > 0)
      .sort((a, b) => b.timestamp - a.timestamp);
    callback(items);
  }, (err) => handleFirestoreError(err, OperationType.LIST, postsPath));

  return unsubscribePosts;
};

/** The Academia school-community feed: public posts from schools, teachers & students (and
 *  participating parents) across Plajah. Single-field `isEduPost==true` index (auto) + client
 *  sort — no composite index needed. Callers still run filterPostsForViewer for kid safety. */
export const listenToEduFeed = (callback: (posts: Post[]) => void) => {
  const q = query(collection(db, 'posts'), where('isEduPost', '==', true), limit(120));
  return onSnapshot(q, (snap) => {
    const items = snap.docs
      .map(d => ({ id: d.id, ...d.data(), sourceCollection: 'posts', timestamp: safeToMillis(d.data().timestamp) } as Post))
      .filter(p => p.timestamp > 0 && p.isPublic !== false)
      .sort((a, b) => b.timestamp - a.timestamp);
    callback(items);
  }, (err) => handleFirestoreError(err, OperationType.LIST, 'posts'));
};

/** A guardian's lens: their own children's posts (authorId in childUids), regardless of privacy —
 *  the parent has visibility into their kids. `in` supports ≤10 ids; single-field authorId index. */
export const listenToChildrenPosts = (childUids: string[], callback: (posts: Post[]) => void) => {
  const ids = (childUids || []).filter(Boolean).slice(0, 10);
  if (!ids.length) { callback([]); return () => {}; }
  const q = query(collection(db, 'posts'), where('authorId', 'in', ids), limit(60));
  return onSnapshot(q, (snap) => {
    const items = snap.docs
      .map(d => ({ id: d.id, ...d.data(), sourceCollection: 'posts', timestamp: safeToMillis(d.data().timestamp) } as Post))
      .filter(p => p.timestamp > 0)
      .sort((a, b) => b.timestamp - a.timestamp);
    callback(items);
  }, (err) => handleFirestoreError(err, OperationType.LIST, 'posts'));
};

/**
 * A business/organization's own feed. Posts made "as" the org (createPost with
 * authorOrgId) live in the shared `posts` collection; an org page surfaces its
 * feed by filtering to its id. Client-side sort avoids a composite index.
 */
export const listenToOrgPosts = (orgId: string, callback: (posts: Post[]) => void, opts?: { announcementsOnly?: boolean }) => {
  const q = query(collection(db, 'posts'), where('authorOrgId', '==', orgId), where('isPublic', '==', true), limit(50));
  return onSnapshot(q, snapshot => {
    const items = snapshot.docs
      .map(d => ({ id: d.id, ...d.data(), sourceCollection: 'posts', timestamp: safeToMillis(d.data().timestamp) } as Post))
      .filter(p => p.timestamp > 0)
      // Announcements box: only what was posted AS an announcement, never ordinary feed posts.
      .filter(p => !opts?.announcementsOnly || p.orgPostKind === 'ANNOUNCEMENT')
      .sort((a, b) => b.timestamp - a.timestamp);
    callback(items);
  }, (err) => handleFirestoreError(err, OperationType.LIST, 'posts'));
};

/**
 * Elevate threads: the org-wide thread (no departmentId) or one ministry/department thread.
 * DEPARTMENT threads query orgAudience=='DEPARTMENT' so the rules can prove access per department.
 */
export const listenToOrgThread = (
  orgId: string,
  opts: { departmentId?: string; audience?: 'ORG' | 'PUBLIC' | 'DEPARTMENT' },
  callback: (posts: Post[]) => void,
  onError?: (e: any) => void,
) => {
  const q = opts.departmentId
    ? (opts.audience === 'DEPARTMENT'
      ? query(collection(db, 'posts'), where('authorOrgId', '==', orgId), where('orgAudience', '==', 'DEPARTMENT'), where('orgDepartmentId', '==', opts.departmentId), limit(50))
      : query(collection(db, 'posts'), where('authorOrgId', '==', orgId), where('orgDepartmentId', '==', opts.departmentId), where('isPublic', '==', true), limit(50)))
    : query(collection(db, 'posts'), where('authorOrgId', '==', orgId), where('isPublic', '==', true), limit(50));
  return onSnapshot(q, snapshot => {
    const items = snapshot.docs
      .map(d => ({ id: d.id, ...d.data(), sourceCollection: 'posts', timestamp: safeToMillis(d.data().timestamp) } as Post))
      // The org-wide feed includes its departments' public posts (filterable by department in OrgThread).
      .filter(p => p.timestamp > 0)
      .sort((a, b) => b.timestamp - a.timestamp);
    callback(items);
  }, (err) => { onError?.(err); handleFirestoreError(err, OperationType.LIST, 'posts'); });
};

/**
 * The org's members-only posts (orgAudience 'INTERNAL'). Rules let only active members and org leaders read these,
 * so only call it for a viewer who is one; anyone else gets a permission error (onError) and an empty list.
 */
export const listenToOrgInternal = (
  orgId: string,
  callback: (posts: Post[]) => void,
  onError?: (e: any) => void,
) => {
  const q = query(collection(db, 'posts'), where('authorOrgId', '==', orgId), where('orgAudience', '==', 'INTERNAL'), limit(50));
  return onSnapshot(q, snapshot => {
    const items = snapshot.docs
      .map(d => ({ id: d.id, ...d.data(), sourceCollection: 'posts', timestamp: safeToMillis(d.data().timestamp) } as Post))
      .filter(p => p.timestamp > 0)
      .sort((a, b) => b.timestamp - a.timestamp);
    callback(items);
  }, (err) => { onError?.(err); });
};

/**
 * One department's members-only posts (orgAudience 'DEPARTMENT'). Rules let only that department's members and
 * org leaders read these; anyone else gets a permission error (onError) — call it only for a department member.
 */
export const listenToOrgDepartmentInternal = (
  orgId: string,
  departmentId: string,
  callback: (posts: Post[]) => void,
  onError?: (e: any) => void,
) => {
  const q = query(collection(db, 'posts'), where('authorOrgId', '==', orgId), where('orgAudience', '==', 'DEPARTMENT'), where('orgDepartmentId', '==', departmentId), limit(50));
  return onSnapshot(q, snapshot => {
    const items = snapshot.docs
      .map(d => ({ id: d.id, ...d.data(), sourceCollection: 'posts', timestamp: safeToMillis(d.data().timestamp) } as Post))
      .filter(p => p.timestamp > 0)
      .sort((a, b) => b.timestamp - a.timestamp);
    callback(items);
  }, (err) => { onError?.(err); });
};

/**
 * Post as a business/organization the caller runs (appears on the org's feed + globally).
 * Elevate: `orgAudience` 'PUBLIC' (default) = public timeline, open comments; 'MEMBERS' = readable by all,
 * members + followers may comment; 'DEPARTMENT' + orgDepartmentId = that department only.
 */
export const createOrgPost = async (
  orgId: string, orgName: string, orgPhoto: string, post: Partial<Post>,
): Promise<string | undefined> =>
  createPost({ ...post, authorOrgId: orgId, authorName: orgName, authorPhoto: orgPhoto, authorIsOrg: true } as any);

/**
 * Post into an org's feed as YOURSELF (your name + photo), not as the org. authorOrgId only places it on
 * the org's page/feed; authorIsOrg stays false so nobody reads it as the organization speaking.
 */
export const createOrgFeedPostAsMe = async (orgId: string, post: Partial<Post>): Promise<string | undefined> => {
  const { authorName: _n, authorPhoto: _p, ...rest } = post as any;
  return createPost({ ...rest, authorOrgId: orgId, authorIsOrg: false } as any);
};

/**
 * Genre-based FOR_YOU feed — no ML needed.
 * Strategy: query posts where genre matches any of the user's preferred genres.
 * Falls back to recency if no preferences are set.
 * Requires a Firestore index on: posts(genre ASC, timestamp DESC).
 * Add to firestore.indexes.json:
 *   { "collectionGroup":"posts","queryScope":"COLLECTION","fields":[{"fieldPath":"genre","order":"ASCENDING"},{"fieldPath":"timestamp","order":"DESCENDING"}] }
 */
export const listenToForYouPosts = (
  preferredGenres: string[],
  callback: (posts: Post[]) => void
): (() => void) => {
  if (!preferredGenres.length) {
    // No preferences → fall back to global feed
    return listenToGlobalPosts(callback);
  }
  // Firestore 'in' supports up to 10 values
  const genres = preferredGenres.slice(0, 10);
  const q = query(
    collection(db, 'posts'),
    where('genre', 'in', genres),
    orderBy('timestamp', 'desc'),
    limit(60)
  );
  return onSnapshot(q, snapshot => {
    const posts = snapshot.docs.map(d => ({
      id: d.id, ...d.data(),
      sourceCollection: 'posts',
      timestamp: safeToMillis(d.data().timestamp),
    } as Post)).filter(p => p.timestamp > 0).sort((a, b) => b.timestamp - a.timestamp);
    callback(posts);
  }, err => handleFirestoreError(err, OperationType.LIST, 'posts'));
};

export const listenToLikedPosts = (uid: string, callback: (posts: Post[]) => void): (() => void) => {
  const postsPath = 'posts';
  const q = query(
    collection(db, postsPath),
    where('likedBy', 'array-contains', uid),
    orderBy('timestamp', 'desc'),
    limit(100)
  );
  const unsub = onSnapshot(q, (snap) => {
    const items = snap.docs.map(d => ({
      id: d.id,
      ...d.data(),
      timestamp: safeToMillis((d.data() as any).timestamp)
    } as Post));
    callback(items);
  }, () => callback([]));
  return unsub;
};

/** Ids the user follows, read straight from the `follows` collection (source of truth —
 *  UserProfile.following is legacy and never written). Capped at `max` (default 1000). */
export const fetchFollowingIds = async (uid: string, max: number = 1000): Promise<string[]> => {
  if (!uid) return [];
  try {
    const snap = await getDocs(query(collection(db, 'follows'), where('followerId', '==', uid), limit(max)));
    return uniqueIds(snap.docs.map(d => d.data().followingId as string));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'follows');
    return [];
  }
};

/**
 * Run one onSnapshot per chunk of ids (Firestore `in` caps at 10), hold the latest result of
 * each chunk, and emit the merged/deduped/newest-first/capped union whenever any chunk changes.
 * First emission waits until every chunk has answered once (or errored) so the list doesn't flicker.
 */
function listenChunked<T extends { id: string; timestamp: number }>(
  ids: string[],
  buildQuery: (chunk: string[]) => any,
  mapDoc: (d: any) => T,
  cap: number,
  callback: (items: T[]) => void,
  onError: (e: unknown) => void,
): () => void {
  const chunks = chunkArray(uniqueIds(ids));
  if (chunks.length === 0) { callback([]); return () => {}; }
  const results: T[][] = chunks.map(() => []);
  const ready: boolean[] = chunks.map(() => false);
  const emit = () => { if (ready.every(Boolean)) callback(mergeByTimestamp(results, cap)); };
  const unsubs = chunks.map((chunk, i) => onSnapshot(buildQuery(chunk), (snap: any) => {
    results[i] = snap.docs.map(mapDoc);
    ready[i] = true;
    emit();
  }, (err: unknown) => { ready[i] = true; emit(); onError(err); }));
  return () => unsubs.forEach(u => u());
}

export const listenToFollowedPosts = async (uid: string, callback: (posts: Post[]) => void) => {
  const postsPath = 'posts';
  try {
    const followingIds = await fetchFollowingIds(uid, 500);
    const targetIds = uniqueIds([uid, ...followingIds]);
    return listenChunked<Post>(
      targetIds,
      (chunk) => query(collection(db, postsPath), where('authorId', 'in', chunk), orderBy('timestamp', 'desc'), limit(50)),
      (d) => ({
        id: d.id,
        ...d.data(),
        sourceCollection: 'posts',
        timestamp: safeToMillis(d.data().timestamp),
      } as Post),
      50,
      (items) => callback(items.filter(p => p.timestamp > 0)),
      (err) => handleFirestoreError(err, OperationType.LIST, postsPath),
    );
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, postsPath);
    return () => {};
  }
};

// --- PPV EVENTS ---
export const createPPVEvent = async (event: Partial<PPVEvent>) => {
  if (!auth.currentUser) return;
  const id = `ppv_${Date.now()}`;
  const path = `ppv_events/${id}`;
  const newEvent: PPVEvent = {
    id,
    ownerId: auth.currentUser!.uid,
    ownerName: auth.currentUser.displayName || 'Artist',
    title: event.title || 'Untitled Event',
    description: event.description || '',
    thumbnailUrl: event.thumbnailUrl || 'https://picsum.photos/seed/concert/800/450',
    price: event.price || 0,
    isExclusive: event.isExclusive || false,
    startTime: event.startTime || Date.now(),
    duration: event.duration || 60,
    status: 'UPCOMING',
    purchasedBy: []
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'ppv_events', id), newEvent);
    // The event is public; the link goes where only the organizer and ticket holders can read it.
    if (event.streamUrl) batch.set(doc(db, 'ppv_events', id, 'private', 'stream'), { url: event.streamUrl, ownerId: newEvent.ownerId });
    await batch.commit();
    
    // Notify followers
    notifyFollowers(auth.currentUser.uid, 'CONTENT', 'New PPV Event', `${auth.currentUser.displayName} scheduled a new live event: ${newEvent.title}`, 'CONTENT', id);
    
    return newEvent;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchPPVEvents = async () => {
  const path = 'ppv_events';
  try {
    const q = query(collection(db, 'ppv_events'), orderBy('startTime', 'asc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as PPVEvent);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

/** The stream link, for the organizer and ticket holders (firestore.rules). Null for anyone else, or when none is set. */
export const fetchPPVStreamUrl = async (eventId: string): Promise<string | null> => {
  try {
    const snap = await getDoc(doc(db, 'ppv_events', eventId, 'private', 'stream'));
    return (snap.data()?.url as string | undefined) || null;
  } catch {
    return null;
  }
};

/**
 * Get a ticket (server routes/ppv.ts). Free events are granted at once and resolve 'granted'. Paid events leave for
 * Stripe Checkout and resolve 'checkout'; the ticket appears after Stripe confirms payment.
 */
export const purchasePPVEvent = async (eventId: string): Promise<'granted' | 'checkout'> => {
  if (!auth.currentUser) throw new Error('Please sign in to get a ticket');
  const res = await fetch(`/api/ppv/${encodeURIComponent(eventId)}/access`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not get a ticket');
  if (data.granted) return 'granted';
  if (!data.url) throw new Error('Could not start checkout');
  window.location.href = data.url;
  return 'checkout';
};

// --- CLASSROOMS ---
export const createClassroom = async (classroom: Partial<Classroom>) => {
  if (!auth.currentUser) return;
  const id = `class_${Date.now()}`;
  const path = `classrooms/${id}`;
  const newClass: Omit<Classroom, 'enrolledStudents'> = {
    id,
    ownerId: auth.currentUser!.uid,
    ownerName: auth.currentUser.displayName || 'Teacher',
    title: classroom.title || 'Untitled Class',
    description: classroom.description || '',
    thumbnailUrl: classroom.thumbnailUrl || 'https://picsum.photos/seed/class/800/450',
    price: classroom.price || 0,
    syllabus: classroom.syllabus || '',
    // The public doc is world-readable: coursework goes to classrooms/{id}/private/coursework
    // below, and only the titles-only outline + assignment count are published here.
    lessons: [],
    assignments: [],
    ...courseworkPreview(classroom.lessons || [], classroom.assignments || []),
    category: classroom.category || 'Music',
    // Persist the track (it was silently dropped, so every academic class read back as CREATOR)
    // and the creator-course fields. Firestore throws on undefined, so only copy what is set.
    track: classroom.track || 'CREATOR',
    createdAt: Date.now(),
    ...Object.fromEntries(
      (['status', 'enrollment', 'tagline', 'outcomes', 'level', 'format', 'startDate', 'capacity', 'accent', 'publishedAt', 'gradeBand', 'schoolId'] as const)
        .filter(k => (classroom as any)[k] !== undefined)
        .map(k => [k, (classroom as any)[k]]),
    ),
  };
  try {
    // Public doc first: the private doc's rules resolve ownership through its parent.
    await setDoc(doc(db, 'classrooms', id), newClass);
    await saveClassroomCoursework(id, { lessons: classroom.lessons || [], assignments: classroom.assignments || [] });

    // Notify followers — a draft is not announced until it is published.
    if (newClass.status !== 'DRAFT') {
      notifyFollowers(auth.currentUser.uid, 'CONTENT', 'New Class', `${auth.currentUser.displayName} opened a new classroom: ${newClass.title}`, 'CONTENT', id);
    }
    
    // Hand the creator back the full class (in memory only) so the UI can show what they just built.
    return { ...newClass, enrolledStudents: [], lessons: classroom.lessons || [], assignments: classroom.assignments || [] };
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchClassrooms = async () => {
  const path = 'classrooms';
  try {
    const snap = await getDocs(collection(db, 'classrooms'));
    return await hydrateClassRosters(snap.docs.map(d => d.data() as Classroom), auth.currentUser?.uid);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

async function classAccessCall(path: string, body: Record<string, unknown>): Promise<any> {
  if (!auth.currentUser) throw new Error('Please sign in first.');
  const r = await fetch(`/api/learner-auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({} as any));
  if (!r.ok) throw new Error(data.error || 'That did not work. Try again.');
  return data;
}
/** The teacher's join code for a closed class, created on first ask. */
export const fetchClassJoinCode = async (classId: string): Promise<string> => (await classAccessCall('class-code', { classId })).code;
/** Joins whichever class this code belongs to. Returns its id. */
export const joinClassWithCode = async (code: string): Promise<string> => (await classAccessCall('join-class', { code })).classId;

export const enrollInClassroom = async (classId: string) => {
  if (!auth.currentUser) return;
  const path = `classrooms/${classId}`;
  try {
    await classAccessCall('join-open-class', { classId });
    
    // Create initial progress report
    const reportId = `${auth.currentUser.uid}_${classId}`;
    const reportPath = `progress_reports/${reportId}`;
    await setDoc(doc(opsDb, 'progress_reports', reportId), {
      id: reportId,
      classId,
      studentId: auth.currentUser.uid,
      overallGrade: 0,
      completedLessons: [],
      lastAccessed: Date.now()
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const submitAssignment = async (submission: Partial<Submission>) => {
  if (!auth.currentUser) return;
  // The rules only accept a submission tied to a class the student is enrolled in.
  if (!submission.classroomId) throw new Error('A submission must name its classroom.');
  const id = `sub_${Date.now()}`;
  const path = `submissions/${id}`;
  const newSub: Submission = {
    id,
    assignmentId: submission.assignmentId!,
    studentId: auth.currentUser.uid,
    studentName: auth.currentUser.displayName || 'Student',
    timestamp: Date.now(),
    classroomId: submission.classroomId,
    // Firestore throws on undefined, so only send the parts the student filled in.
    ...(submission.textContent !== undefined ? { textContent: submission.textContent } : {}),
    ...(submission.contentUrl !== undefined ? { contentUrl: submission.contentUrl } : {}),
  };
  try {
    await setDoc(doc(db, 'submissions', id), newSub);
    return newSub;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const gradeSubmission = async (submissionId: string, grade: number, feedback: string) => {
  const path = `submissions/${submissionId}`;
  try {
    const subRef = doc(db, 'submissions', submissionId);
    await updateDoc(subRef, { grade, feedback });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

// --- CLASSROOM MODULES ---
export const fetchClassroomModules = async () => {
  const path = 'classroom_modules';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClassroomModule));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const createClassroomModule = async (module: Partial<ClassroomModule>) => {
  if (!auth.currentUser) return;
  const path = 'classroom_modules';
  try {
    const id = module.id || `mod_${Date.now()}`;
    const data = removeUndefined({
      ...module,
      id,
      createdAt: Date.now(),
      isActive: module.isActive ?? true
    });
    await setDoc(doc(db, path, id), data);
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const deleteClassroomModule = async (id: string) => {
  const path = `classroom_modules/${id}`;
  try {
    await deleteDoc(doc(db, 'classroom_modules', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

// --- VIDEO CHAT ---
export const startVideoChat = async (roomId: string) => {
  if (!auth.currentUser) return;
  const id = `vchat_${roomId}`;
  const path = `video_chats/${id}`;
  const session: VideoChatSession = {
    id,
    roomId,
    participants: [{
      uid: auth.currentUser.uid,
      displayName: auth.currentUser.displayName || 'User',
      photoURL: auth.currentUser.photoURL || '',
      isMuted: false,
      isVideoOff: false
    }],
    startTime: Date.now(),
    isActive: true
  };
  try {
    await setDoc(doc(db, 'video_chats', id), session);
    return session;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const joinVideoChat = async (roomId: string) => {
  if (!auth.currentUser) return;
  const id = `vchat_${roomId}`;
  const path = `video_chats/${id}`;
  try {
    const chatRef = doc(db, 'video_chats', id);
    await updateDoc(chatRef, {
      participants: arrayUnion({
        uid: auth.currentUser.uid,
        displayName: auth.currentUser.displayName || 'User',
        photoURL: auth.currentUser.photoURL || '',
        isMuted: false,
        isVideoOff: false
      })
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function removeUndefined(obj: any): any {
  if (obj === null || obj === undefined) return undefined;
  if (Array.isArray(obj)) {
    return obj
      .map(v => (v && typeof v === 'object' && !(v instanceof File) && !(v instanceof Blob) && !(v as any)._methodName) ? removeUndefined(v) : v)
      .filter(v => v !== undefined && v !== null);
  }
  if (typeof obj !== 'object' || obj instanceof File || obj instanceof Blob || obj instanceof Timestamp || (obj as any)._methodName) {
    return obj;
  }
  return Object.entries(obj)
    .filter(([_, v]) => v !== undefined && v !== null)
    .reduce((acc, [k, v]) => ({
      ...acc,
      [k]: (v && typeof v === 'object' && !(v instanceof File) && !(v instanceof Blob) && !(v as any)._methodName) ? removeUndefined(v) : v
    }), {});
}

function safeToMillis(ts: any): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts === 'number') return ts > 0 ? ts : 0;
  if (ts instanceof Timestamp) return ts.toMillis();
  if (ts.seconds !== undefined) return ts.seconds * 1000 + (ts.nanoseconds || 0) / 1000000;
  return 0;
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  // Do NOT re-throw here — callers that need to propagate errors must do so explicitly with `throw e`.
  // Re-throwing here causes every `catch (e) { handleFirestoreError(...); return []; }` fallback to be dead code.
}

/**
 * Verifies if the application can successfully communicate with Firestore.
 */
export const checkCloudConnection = async (): Promise<boolean> => {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if(error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration. ");
      return false;
    }
    return true; // Other errors don't necessarily mean offline
  }
};

const dataUrlToBlob = async (url: string): Promise<Blob> => {
  const res = await fetch(url);
  return await res.blob();
};

export const uploadFile = async (path: string, blobOrFile: Blob | File, onProgress?: (p: number) => void): Promise<string> => {
  // Sanitize path: remove special characters from filename but keep extension
  const pathParts = path.split('/');
  const filename = pathParts.pop() || 'file';
  const sanitizedFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const rawJoinedPath = [...pathParts, sanitizedFilename].join('/');
  // Route organization uploads through uploads/organizations/... so they match the live /uploads/{allPaths=**} Storage rule
  const sanitizedPath = (rawJoinedPath.startsWith('organizations/') || rawJoinedPath.startsWith('orgs/')) ? `uploads/${rawJoinedPath}` : rawJoinedPath;

  // Determine content type
  let contentType = (blobOrFile as any).type;
  
  if (!contentType || contentType === 'application/octet-stream') {
    // Try to guess from filename — exhaustive map so Firebase serves correct Content-Type
    const ext = filename.split('.').pop()?.toLowerCase();
    const mimeMap: Record<string, string> = {
      // Audio — lossy
      'mp3': 'audio/mpeg', 'mp2': 'audio/mpeg', 'mp1': 'audio/mpeg',
      'm4a': 'audio/mp4', 'aac': 'audio/aac',
      'ogg': 'audio/ogg', 'oga': 'audio/ogg', 'opus': 'audio/ogg; codecs=opus',
      'webm': 'audio/webm', 'weba': 'audio/webm',
      'wma': 'audio/x-ms-wma', 'ra': 'audio/x-realaudio', 'rm': 'audio/x-realaudio',
      'amr': 'audio/amr', 'gsm': 'audio/gsm',
      // Audio — lossless / PCM
      'wav': 'audio/wav', 'wave': 'audio/wav', 'bwf': 'audio/wav',
      'rf64': 'audio/wav', 'w64': 'audio/wav',
      'flac': 'audio/flac',
      'aiff': 'audio/aiff', 'aif': 'audio/aiff', 'aifc': 'audio/aiff',
      'alac': 'audio/mp4', 'ape': 'audio/x-ape',
      'wv': 'audio/x-wavpack', 'tta': 'audio/x-tta', 'tak': 'audio/x-tak',
      'shn': 'audio/x-shorten', 'caf': 'audio/x-caf',
      // Audio — surround / broadcast
      'ac3': 'audio/ac3', 'eac3': 'audio/eac3',
      'dts': 'audio/vnd.dts', 'dtshd': 'audio/vnd.dts.hd',
      'mpc': 'audio/x-musepack', 'mka': 'audio/x-matroska',
      // Audio — game / immersive
      'iamf': 'audio/iamf',
      // Audio — MIDI / tracker
      'mid': 'audio/midi', 'midi': 'audio/midi', 'kar': 'audio/midi',
      'mod': 'audio/x-mod', 'xm': 'audio/x-xm', 'it': 'audio/x-it', 's3m': 'audio/x-s3m',
      // Video
      'mp4': 'video/mp4', 'mov': 'video/quicktime', 'mkv': 'video/x-matroska',
      'm4v': 'video/mp4', 'avi': 'video/x-msvideo', 'wmv': 'video/x-ms-wmv',
      'ts': 'video/mp2t', 'm2ts': 'video/mp2t', 'mts': 'video/mp2t',
      // Image
      'png': 'image/png', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg',
      'gif': 'image/gif', 'webp': 'image/webp', 'avif': 'image/avif', 'jxl': 'image/jxl',
      'heic': 'image/heic', 'heif': 'image/heif', 'svg': 'image/svg+xml',
    };
    if (ext && mimeMap[ext]) {
      contentType = mimeMap[ext];
    } else {
      contentType = 'application/octet-stream';
    }
  }

  console.log(`Attempting upload to: ${sanitizedPath} (Type: ${contentType})`);
  console.log(`Current Origin: ${window.location.origin}`);

  // Ensure Firebase auth is restored before uploading. The app can render a user as "logged in"
  // from a cached profile while auth.currentUser is briefly null right after load → request.auth is
  // null in the Storage rules → storage/unauthorized (mislabeled "must be signed in"). Wait briefly
  // for restoration; only after that is "not signed in" genuinely true.
  if (!auth.currentUser) {
    await new Promise<void>((res) => {
      const unsub = onAuthStateChanged(auth, () => { unsub(); res(); });
      setTimeout(() => { try { unsub(); } catch { /* */ } res(); }, 6000);
    });
  }
  if (!auth.currentUser) {
    const e = new Error('You must be signed in to upload. Your session may have expired — please sign in again.');
    import('./errorReporting').then(m => m.reportError(e, { source: 'upload', context: `auth-missing · ${sanitizedPath}` })).catch(() => {});
    throw e;
  }

  const storageRef = ref(storage, sanitizedPath);

  try {
    if (auth.currentUser) {
      await auth.currentUser.getIdToken(true);
    }
    
    return new Promise((resolve, reject) => {
      const metadata = {
        contentType: contentType,
        // Every upload path is content-addressed by a unique id; edits write new objects.
        // Immutable caching makes second views instant on web, Android and TV webviews.
        cacheControl: 'public,max-age=31536000,immutable',
        // Storage rules scope shared prefixes (albums/, videos/, comments/, chat/, uploads/ …)
        // by this uploader stamp: only the uid that created an object may overwrite/delete it.
        customMetadata: { ownerUid: auth.currentUser!.uid },
      };

      const uploadTask = uploadBytesResumable(storageRef, blobOrFile, metadata);
      
      uploadTask.on('state_changed', 
        (snapshot) => {
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
          if (onProgress) onProgress(progress);
        }, 
        (error: any) => {
          console.error("Upload failed details:", {
            code: error.code,
            message: error.message,
            path: sanitizedPath,
            origin: window.location.origin
          });

          if (error.message?.includes('ERR_FAILED') || error.code === 'storage/unknown') {
            reject(new Error("Network Error: The upload was blocked by the browser. This is usually a CORS issue. Please ensure you have configured CORS for your Firebase Storage bucket."));
          } else if (error.code === 'storage/unauthorized') {
            import('./errorReporting').then(m => m.reportError(error, { source: 'upload', context: `storage/unauthorized · ${sanitizedPath} · signedIn=${!!auth.currentUser} · type=${contentType}` })).catch(() => {});
            reject(new Error("Storage permission denied. If you're signed in, please retry — your session may have just refreshed."));
          } else if (error.code === 'storage/retry-limit-exceeded') {
            reject(new Error("Upload timed out. Please check your connection and try again."));
          } else {
            reject(new Error(`Upload failed: ${error.message}`));
          }
        }, 
        async () => {
          const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
          resolve(downloadURL);
        }
      );
    });
  } catch (error: any) {
    throw new Error(`Upload failed: ${error.message}`);
  }
};

/** What an optimised image upload produced. `display` is what the platform should render. */
export interface UploadedImage {
  /** Optimised, render-everywhere URL. Falls back to the original if optimisation was skipped. */
  display: string;
  /** Grid-sized variant, when the source was big enough to warrant one. */
  thumb?: string;
  /** The untouched upload — for editors, downloads, and re-derivation. */
  original: string;
  width?: number;
  height?: number;
}

/**
 * Upload an image AND its derivatives. `basePath` is the path WITHOUT an extension, e.g.
 * `albums/abc/cover`; variants land beside it as `cover.webp` / `cover_thumb.webp`, with the
 * untouched upload at `cover_original.<ext>`.
 *
 * Callers should store `display` in whatever field the app already renders and keep `original`
 * in a companion field — that way every existing reader gets the small file with no code change.
 *
 * Never throws for optimisation reasons: if derivation fails we upload the original alone, because
 * a heavy image is a performance bug while a failed upload loses the user's work.
 */
export const uploadImageWithDerivatives = async (
  basePath: string,
  file: Blob | File,
  onProgress?: (p: number) => void,
): Promise<UploadedImage> => {
  const srcExt = ((file as File).name?.split('.').pop() || (file.type.split('/')[1] || 'bin'))
    .toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';

  let set: import('./imageDerivatives').DerivativeSet | null = null;
  try {
    const { makeDerivatives } = await import('./imageDerivatives');
    set = await makeDerivatives(file);
  } catch { /* optimisation is best-effort */ }

  // The original always goes up — it is the source of truth for editing and re-derivation.
  const original = await uploadFile(`${basePath}_original.${srcExt}`, file, onProgress);
  if (!set?.display) return { display: original, original, width: set?.srcWidth, height: set?.srcHeight };

  try {
    const display = await uploadFile(`${basePath}.${set.display.ext}`, set.display.blob);
    let thumb: string | undefined;
    if (set.thumb) {
      thumb = await uploadFile(`${basePath}_thumb.${set.thumb.ext}`, set.thumb.blob).catch(() => undefined) || undefined;
    }
    return { display, thumb, original, width: set.srcWidth, height: set.srcHeight };
  } catch {
    return { display: original, original, width: set.srcWidth, height: set.srcHeight };
  }
};

// ─── Audio metadata fixer ─────────────────────────────────────────────────────

/**
 * Extract the Firebase Storage path from a Firebase download URL.
 * Returns null for non-Firebase or object-URL tracks.
 */
const storagePathFromUrl = (url: string): string | null => {
  try {
    // Firebase download URLs: https://firebasestorage.googleapis.com/v0/b/{bucket}/o/{encoded-path}?...
    const match = url.match(/\/o\/([^?]+)/);
    if (!match) return null;
    return decodeURIComponent(match[1]);
  } catch { return null; }
};

/**
 * Fix the Content-Type metadata on an already-uploaded Firebase Storage file
 * without re-uploading the bytes. Safe to call fire-and-forget.
 * Returns the corrected MIME type, or null if not applicable/failed.
 */
export const fixTrackStorageMetadata = async (trackUrl: string): Promise<string | null> => {
  if (!trackUrl || trackUrl.startsWith('blob:') || !trackUrl.includes('firebasestorage.googleapis.com')) {
    return null;
  }
  try {
    const storagePath = storagePathFromUrl(trackUrl);
    if (!storagePath) return null;
    const storageRef = ref(storage, storagePath);
    const meta = await getMetadata(storageRef);
    const ext = (meta.name ?? '').split('.').pop()?.toLowerCase() ?? '';
    if (!ext) return null;

    const MIME_MAP: Record<string, string> = {
      mp3: 'audio/mpeg', mp2: 'audio/mpeg', mp1: 'audio/mpeg',
      m4a: 'audio/mp4', aac: 'audio/aac',
      ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs=opus',
      webm: 'audio/webm', weba: 'audio/webm',
      wav: 'audio/wav', wave: 'audio/wav', bwf: 'audio/wav', rf64: 'audio/wav', w64: 'audio/wav',
      flac: 'audio/flac',
      aiff: 'audio/aiff', aif: 'audio/aiff', aifc: 'audio/aiff',
      alac: 'audio/mp4', ape: 'audio/x-ape', wv: 'audio/x-wavpack', tta: 'audio/x-tta',
      tak: 'audio/x-tak', shn: 'audio/x-shorten', caf: 'audio/x-caf',
      mka: 'audio/x-matroska', wma: 'audio/x-ms-wma', ra: 'audio/x-realaudio',
      ac3: 'audio/ac3', eac3: 'audio/eac3', dts: 'audio/vnd.dts', mpc: 'audio/x-musepack',
      amr: 'audio/amr', gsm: 'audio/gsm', iamf: 'audio/iamf',
      mid: 'audio/midi', midi: 'audio/midi',
    };

    const correctMime = MIME_MAP[ext];
    if (!correctMime) return null;

    const currentMime = meta.contentType ?? '';
    // Strip codec params before comparing
    const currentBase = currentMime.split(';')[0].trim();
    const correctBase = correctMime.split(';')[0].trim();

    if (currentBase === correctBase) return currentMime; // already correct

    console.info(`[Plajah Storage Fix] "${meta.name}": "${currentMime}" → "${correctMime}"`);
    await updateMetadata(storageRef, { contentType: correctMime });
    return correctMime;
  } catch (e) {
    // Non-fatal — metadata fix is best-effort
    console.warn('[Plajah Storage Fix] Could not update metadata:', e);
    return null;
  }
};

export interface TrackFixResult {
  trackId: string;
  title: string;
  url: string;
  previousMime: string | null;
  fixedMime: string | null;
  fixed: boolean;
  error?: string;
}

/**
 * Scan every track in an album and fix any wrong Content-Types in Firebase Storage.
 * Returns a per-track report. Pass onProgress to stream results as they come in.
 */
export const fixAlbumAudioMetadata = async (
  album: { id: string; tracks: { id: string; title: string; url: string }[] },
  onProgress?: (done: number, total: number, latest: TrackFixResult) => void
): Promise<TrackFixResult[]> => {
  const results: TrackFixResult[] = [];
  const tracks = album.tracks ?? [];

  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    const result: TrackFixResult = { trackId: t.id, title: t.title, url: t.url, previousMime: null, fixedMime: null, fixed: false };
    try {
      if (!t.url || t.url.startsWith('blob:') || !t.url.includes('firebasestorage.googleapis.com')) {
        result.error = 'Not a Firebase Storage URL — skipped';
      } else {
        const tPath = storagePathFromUrl(t.url);
        if (!tPath) { result.error = 'Could not parse storage path'; continue; }
        const storageRef = ref(storage, tPath);
        const meta = await getMetadata(storageRef);
        result.previousMime = meta.contentType ?? null;
        result.fixedMime = await fixTrackStorageMetadata(t.url);
        result.fixed = !!result.fixedMime && result.fixedMime !== result.previousMime;
      }
    } catch (e: any) {
      result.error = e?.message ?? String(e);
    }
    results.push(result);
    onProgress?.(i + 1, tracks.length, result);
  }

  const fixedCount = results.filter(r => r.fixed).length;
  console.info(`[Plajah Storage Fix] Album "${album.id}" — ${fixedCount}/${tracks.length} tracks corrected.`);
  return results;
};

// --- WEB APPS ---
export const fetchGlobalApps = async (): Promise<WebApp[]> => {
  const path = 'web_apps';
  try {
    const q = query(collection(db, path), where('isGlobalArchive', '==', true), orderBy('timestamp', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as WebApp));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchUserApps = async (uid: string): Promise<WebApp[]> => {
  const path = 'web_apps';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), orderBy('timestamp', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as WebApp));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const saveWebApp = async (app: Partial<WebApp>) => {
  const path = 'web_apps';
  try {
    const id = app.id || `app_${Date.now()}`;
    const data = removeUndefined({
      ...app,
      id,
      timestamp: app.timestamp || Date.now()
    });
    await setDoc(doc(db, path, id), data);
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const fetchAppReviews = async (appId: string): Promise<AppReview[]> => {
  const path = `web_apps/${appId}/reviews`;
  try {
    const q = query(collection(db, 'web_apps', appId, 'reviews'), orderBy('timestamp', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AppReview));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const submitAppReview = async (appId: string, review: Partial<AppReview>) => {
  if (!auth.currentUser) return;
  const path = `web_apps/${appId}/reviews`;
  try {
    const id = `rev_${Date.now()}`;
    const data = removeUndefined({
      ...review,
      id,
      appId,
      userId: auth.currentUser.uid,
      userName: auth.currentUser.displayName || 'Anonymous',
      userPhoto: auth.currentUser.photoURL || '',
      timestamp: Date.now()
    });
    await setDoc(doc(db, 'web_apps', appId, 'reviews', id), data);
    
    // Update app rating (simplified average sync)
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const updateAppStats = async (appId: string, field: 'installCount' | 'playCount' | 'rating' | 'reviewCount') => {
  const path = `web_apps/${appId}`;
  try {
    await updateDoc(doc(db, 'web_apps', appId), {
      [field]: increment(1)
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const syncUserProfile = async (user: User) => {
  const userRef = doc(db, 'users', user.uid);
  // NOTE: `role` is never written from the client. It is the platform-admin flag, and
  // firestore.rules forbids owners from setting or changing it (the owner is recognised by
  // verified email in rules/server; staff are added in the server-only `admins` collection).

  try {
    const docSnap = await getDoc(userRef);
    if (!docSnap.exists()) {
      // Count existing users to see if this is a Pioneer (first 25)
      const userCountSnap = await getDocs(query(collection(db, 'users'), where('listable', '==', true), limit(50)));
      const count = userCountSnap.size;
      const isPioneer = count < 25;

      const profile = {
        uid: user.uid,
        displayName: user.displayName || 'Anonymous Artist',
        photoURL: user.photoURL || '',
        listable: true,
        followerCount: 0,
        followingCount: 0,
        createdAt: Date.now(),
        role: 'user',
        tier: isPioneer ? 'PIONEER' : 'FREE',
        isPioneer: isPioneer,
        storageLimit: isPioneer ? 0 : 5 * 1024 * 1024 * 1024, // Pioneer gets unlimited (0)
        storageUsage: { total: 0, audio: 0, video: 0, photos: 0 },
        pioneerRewardClaimed: false
      };
      
      await setDoc(userRef, profile);
      if (user.email) await writePrivateProfile(user.uid, { email: user.email });
    } else {
      const d = docSnap.data();
      // Backfill the fields isValidUserProfile REQUIRES (uid/displayName/photoURL).
      // A profile clobbered by the old full-replace firestoreWrite loses
      // these, and then every owner update fails the rule → nothing persists.
      // Including uid + guaranteed non-null strings here self-heals it on login.
      const updates: Partial<UserProfile> = {
        uid: user.uid,
        displayName: user.displayName || d.displayName || 'Anonymous Artist',
        photoURL: (user.photoURL ?? d.photoURL ?? '') as string,
      };
      // An adult account the migration missed still becomes findable; a child never does.
      if (d.listable === undefined && !d.isChild && d.accountType !== 'CHILD' && !d.guardianUid && !d.provisionedByTeacherUid) updates.listable = true;
      await updateDoc(userRef, updates);
      // Email lives in the private doc. Only written when it changed, to spare a write per login.
      if (user.email && (await readPrivateProfile(user.uid)).email !== user.email) await writePrivateProfile(user.uid, { email: user.email });
    }
  } catch (e) {
    console.error("Profile sync failed:", e);
  }
};

export const searchUsers = async (searchTerm: string): Promise<UserProfile[]> => {
  const path = 'users';
  try {
    const snapshot = await getDocs(query(collection(db, path), where('listable', '==', true)));
    const users = snapshot.docs.map(d => d.data() as UserProfile);
    if (!searchTerm) return users;
    const needle = searchTerm.trim().toLowerCase();
    return users.filter(u => [u.displayName, (u as any).username, (u as any).handle, (u as any).artistName, (u as any).genre, (u as any).bio]
      .some(value => String(value || '').toLowerCase().includes(needle)));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const postToFeed = async (item: Omit<FeedItem, 'id' | 'timestamp'>) => {
  const path = 'feed';
  try {
    await addDoc(collection(db, path), {
      ...removeUndefined(item),
      timestamp: Date.now(),
      score: 0,
      scoreUpdatedAt: Date.now(),
      interactions: { deep: {}, medium: {}, base: {}, dmSharerIds: [] },
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

// ── Feed Scoring ──────────────────────────────────────────────────────────────

import {
  computeFeedScore,
  buildDebateSignals,
  emptyInteractions,
  type DeepAction, type MediumAction, type BaseAction,
  type PostInteractions, type CreatorSignals,
} from './feedScoreEngine';
import { hostedStreamUrl, hostedThumbUrl } from './video/playback';

type AnyAction = DeepAction | MediumAction | BaseAction;
type ActionBucket = 'deep' | 'medium' | 'base';

const ACTION_BUCKET_MAP: Record<AnyAction, ActionBucket> = {
  // deep
  SANCTUARY_SUBSCRIBE: 'deep', PITCH_DECK_CONVERT: 'deep', SEED_RAISER_CONTRIB: 'deep',
  TIP_DONATION: 'deep', PAY_IT_FORWARD: 'deep', BOOK_PURCHASE: 'deep',
  // medium
  FEDIVERSE_BROADCAST: 'medium', DM_SHARE: 'medium', LONG_COMMENT: 'medium',
  DEBATE_REPLY: 'medium',
  NATIVE_SHARE: 'medium', CLUB_SHARE: 'medium', BOOKMARK: 'medium', PLAYLIST_ADD: 'medium',
  // base
  LIKE: 'base', SONG_PLAY_START: 'base', SONG_PLAY_COMPLETE: 'base', DWELL_10S: 'base',
};

/** Record a single interaction on a feed post and re-derive the score. */
export const recordFeedInteraction = async (
  postId: string,
  action: AnyAction,
  sourceCollection: 'feed' | 'posts' = 'feed',
  opts?: { isDMShare?: boolean; sharerId?: string },
): Promise<void> => {
  if (!auth.currentUser) return;
  const path = sourceCollection;
  try {
    const ref = doc(db, path, postId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;

    const data = snap.data();
    const interactions: PostInteractions = data.interactions ?? emptyInteractions();
    const bucket = ACTION_BUCKET_MAP[action];

    // Increment the action counter in the appropriate bucket
    const currentCount = (interactions as any)[bucket][action] ?? 0;
    // Hard-cap dwell at 6 events client-side (60s max contribution)
    const newCount = action === 'DWELL_10S'
      ? Math.min(currentCount + 1, 6)
      : currentCount + 1;

    (interactions as any)[bucket][action] = newCount;

    // Track DM sharers for word-of-mouth detection
    if (opts?.isDMShare && opts.sharerId) {
      const dmSharerIds: string[] = interactions.dmSharerIds ?? [];
      if (!dmSharerIds.includes(opts.sharerId)) {
        dmSharerIds.push(opts.sharerId);
        interactions.dmSharerIds = dmSharerIds;
      }
    }

    // Recompute score using creator signals already stored on the doc
    const creatorSignals: CreatorSignals = data.creatorSignals ?? {
      hasPaidSanctuaryMembers: false, hasActivePitchDeck: false,
      hasActiveFundraiser: false, isNewProjectLaunch: false,
      isFediverseConnected: false, isVerifiedIndependent: false,
    };

    // Track comment author IDs for debate detection
    const isDiscourseAction = action === 'LONG_COMMENT' || action === 'DEBATE_REPLY';
    const uid = auth.currentUser?.uid;
    if (isDiscourseAction && uid) {
      const commentAuthorIds: string[] = interactions.commentAuthorIds ?? [];
      if (!commentAuthorIds.includes(uid)) {
        commentAuthorIds.push(uid);
        interactions.commentAuthorIds = commentAuthorIds;
      }
    }

    const debateSignals = buildDebateSignals(interactions);

    const newScore = computeFeedScore({
      interactions,
      createdAt: data.timestamp ?? Date.now(),
      creatorSignals,
      debateSignals,
      // δ_discovery = 1.0 server-side; applied client-side per viewer by useViewerDiscovery
    });

    await updateDoc(ref, {
      [`interactions.${bucket}.${action}`]: newCount,
      ...(opts?.isDMShare && opts.sharerId ? { 'interactions.dmSharerIds': arrayUnion(opts.sharerId) } : {}),
      ...(isDiscourseAction && uid ? { 'interactions.commentAuthorIds': arrayUnion(uid) } : {}),
      score: newScore,
      scoreUpdatedAt: Date.now(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `${path}/${postId}`);
  }
};

/** Attach creator signals to a post (call after Sanctuary/pitch deck state changes). */
export const updatePostCreatorSignals = async (
  postId: string,
  signals: CreatorSignals,
  sourceCollection: 'feed' | 'posts' = 'feed',
): Promise<void> => {
  try {
    const ref = doc(db, sourceCollection, postId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data();
    const interactions: PostInteractions = data.interactions ?? emptyInteractions();
    const newScore = computeFeedScore({
      interactions, creatorSignals: signals,
      debateSignals: buildDebateSignals(interactions),
      createdAt: data.timestamp ?? Date.now(),
    });
    await updateDoc(ref, { creatorSignals: signals, score: newScore, scoreUpdatedAt: Date.now() });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `${sourceCollection}/${postId}`);
  }
};

// ── Post.media → FeedItem helpers ────────────────────────────────────────────
// The feed used to collapse a post's whole media[] into a single imageUrl, so
// videos rendered inside an <img> (broken → "text only") and multi-image posts
// lost everything but the first shot. These carry the intent through instead.
const mediaFeedType = (media: any): FeedItem['type'] => {
  if (!Array.isArray(media) || media.length === 0) return 'NEWS';
  return media.some((m: any) => m?.type === 'VIDEO') ? 'VIDEO' : 'PICTURE';
};
/** First still-image URL for the legacy imageUrl slot (skip videos — an <img>
 *  pointed at a video URL is exactly the broken thumbnail we're fixing). */
const firstImageUrl = (media: any): string | undefined => {
  if (!Array.isArray(media)) return undefined;
  const img = media.find((m: any) => m?.url && m.type !== 'VIDEO' && m.type !== 'AUDIO');
  return img?.url;
};
/** Firestore rejects `undefined` fields — strip them from each media item before
 *  mirroring into the feed collection. */
const sanitizeMediaForWrite = (media: any): any[] | undefined => {
  if (!Array.isArray(media) || media.length === 0) return undefined;
  return media.map((m: any) => {
    const out: any = {};
    for (const k of ['type', 'url', 'id', 'title', 'thumbnail', 'muxPlaybackId'] as const) {
      if (m?.[k] !== undefined && m?.[k] !== null) out[k] = m[k];
    }
    if (m?.linkPreview) out.linkPreview = m.linkPreview;
    return out;
  });
};

export const fetchFeed = (callback: (items: FeedItem[]) => void) => {
  const feedPath = 'feed';
  const postsPath = 'posts';

  let feedItems: FeedItem[] = [];
  let postItems: FeedItem[] = [];

  const updateItems = () => {
    // Deduplicate by id
    const seen = new Set<string>();
    const combined = [...feedItems, ...postItems]
      .filter(item => { if (seen.has(item.id)) return false; seen.add(item.id); return item.timestamp > 0; })
      // Primary sort: score descending; secondary: recency (so unscored legacy posts fall back to time)
      .sort((a, b) => {
        const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
        if (Math.abs(scoreDiff) > 0.001) return scoreDiff;
        return b.timestamp - a.timestamp;
      });
    callback(combined.slice(0, 60));
  };

  // Prefer score-ordered query; fall back to timestamp for legacy docs that have no score field
  const feedQuery = query(collection(db, feedPath), orderBy('score', 'desc'), orderBy('timestamp', 'desc'), limit(60));
  const postsQuery = query(collection(db, postsPath), orderBy('timestamp', 'desc'), limit(100));

  const unsubscribeFeed = onSnapshot(feedQuery, (snapshot) => {
    feedItems = snapshot.docs.map(d => ({ 
      id: d.id, 
      ...d.data(),
      timestamp: safeToMillis(d.data().timestamp),
      sourceCollection: 'feed'
    } as FeedItem));
    updateItems();
  }, (err) => handleFirestoreError(err, OperationType.LIST, feedPath));

  const unsubscribePosts = onSnapshot(postsQuery, (snapshot) => {
    postItems = snapshot.docs
      .filter(d => d.data().isPublic === true)
      .map(d => {
      const data = d.data();
      return {
        id: d.id,
        authorId: data.authorId,
        authorName: data.authorName,
        authorPhoto: data.authorPhoto,
        content: data.text || '',
        timestamp: safeToMillis(data.timestamp),
        type: mediaFeedType(data.media),
        imageUrl: firstImageUrl(data.media),
        media: Array.isArray(data.media) ? data.media : undefined,
        likesCount: data.likesCount || 0,
        commentCount: data.commentsCount || 0,
        shareCount: 0,
        sourceCollection: 'posts'
      } as FeedItem;
    });
    updateItems();
  }, (err) => handleFirestoreError(err, OperationType.LIST, postsPath));

  return () => {
    unsubscribeFeed();
    unsubscribePosts();
  };
};

export const migratePostsToFeed = async () => {
  const postsSnap = await getDocs(collection(db, 'posts'));
  let migrated = 0;
  for (const d of postsSnap.docs) {
    const data = d.data();
    if (data.migratedToFeed) continue;
    
    await addDoc(collection(db, 'feed'), {
      authorId: data.authorId,
      authorName: data.authorName,
      authorPhoto: data.authorPhoto,
      type: mediaFeedType(data.media),
      content: data.text || '',
      timestamp: data.timestamp || Date.now(),
      likesCount: data.likesCount || 0,
      commentCount: data.commentsCount || 0,
      shareCount: 0,
      ...(firstImageUrl(data.media) ? { imageUrl: firstImageUrl(data.media) } : {}),
      ...(sanitizeMediaForWrite(data.media) ? { media: sanitizeMediaForWrite(data.media) } : {}),
      originalPostId: d.id
    });
    await updateDoc(doc(db, 'posts', d.id), { migratedToFeed: true });
    migrated++;
  }
  console.log(`Migrated ${migrated} posts to feed.`);
  return migrated;
};

export const fetchFollowedFeed = async (uid: string, callback: (items: FeedItem[]) => void) => {
  const feedPath = 'feed';
  const postsPath = 'posts';

  try {
    // Ids come from the follows collection and are CHUNKED (10 per `in` query) — no more
    // 9-author truncation. Each of the two sources is merged across chunks, then the union is
    // deduped, sorted newest-first and capped.
    const followingIds = await fetchFollowingIds(uid, 500);
    const targetIds = uniqueIds([uid, ...followingIds]);

    let feedItems: FeedItem[] = [];
    let postItems: FeedItem[] = [];
    const updateItems = () => callback(mergeByTimestamp([feedItems, postItems], 50));

    const unsubscribeFeed = listenChunked<FeedItem>(
      targetIds,
      (chunk) => query(collection(db, feedPath), where('authorId', 'in', chunk)),
      (d) => ({
        id: d.id,
        ...d.data(),
        timestamp: safeToMillis(d.data().timestamp),
        sourceCollection: 'feed',
      } as FeedItem),
      200,
      (items) => { feedItems = items; updateItems(); },
      (err) => handleFirestoreError(err, OperationType.LIST, feedPath),
    );

    const unsubscribePosts = listenChunked<FeedItem>(
      targetIds,
      (chunk) => query(collection(db, postsPath), where('authorId', 'in', chunk)),
      (d) => {
        const data = d.data();
        return {
          id: d.id,
          authorId: data.authorId,
          authorName: data.authorName,
          authorPhoto: data.authorPhoto,
          content: data.text || '',
          timestamp: safeToMillis(data.timestamp),
          type: mediaFeedType(data.media),
          imageUrl: firstImageUrl(data.media),
          media: Array.isArray(data.media) ? data.media : undefined,
          likesCount: data.likesCount || 0,
          commentCount: data.commentsCount || 0,
          shareCount: 0,
          sourceCollection: 'posts',
        } as FeedItem;
      },
      200,
      (items) => { postItems = items; updateItems(); },
      (err) => handleFirestoreError(err, OperationType.LIST, postsPath),
    );

    return () => {
      unsubscribeFeed();
      unsubscribePosts();
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, feedPath);
    return () => {};
  }
};

export const publishToCloud = async (album: Album, onProgress?: (status: string, percent: number) => void): Promise<Album> => {
  if (!auth.currentUser) {
    throw new Error("You must be signed in to publish to the cloud.");
  }

  if (!album.id) {
    console.error("publishToCloud: album.id is undefined", album);
    throw new Error("Cannot publish album without a valid ID.");
  }

  onProgress?.("Initiating Cloud Uplink...", 5);

  // 1. Upload Cover Image
  // Artwork was written as cover.png. PNG is lossless and built for flat graphics — for a
  // photographic cover it costs 30–50× WebP at identical pixel size, which is what made album
  // art the slowest thing on the platform. Now: coverImage carries the optimised copy (so all
  // ~90 existing readers speed up untouched) and the original is kept for editing.
  let finalCover = album.coverImage || '';
  let coverThumb: string | undefined;
  let coverOriginal: string | undefined;
  const coverSource = album.coverFile
    ? album.coverFile
    : finalCover.startsWith('blob:') ? await dataUrlToBlob(album.coverImage) : null;
  if (coverSource) {
    onProgress?.(album.coverFile ? "Uploading Artwork..." : "Uploading Artwork (Legacy)...", 10);
    // Versioned names: an edit writes NEW objects (immutable cache + storage owner-stamp rules
    // deny overwriting legacy objects that predate the ownerUid metadata).
    const img = await uploadImageWithDerivatives(`albums/${album.id}/cover_${Date.now().toString(36)}`, coverSource);
    finalCover = img.display;
    coverThumb = img.thumb;
    if (img.original !== img.display) coverOriginal = img.original;
  }

  // 2. Upload Artist Image
  let finalArtistImg = album.artistImage;
  if (album.artistFile) {
    const img = await uploadImageWithDerivatives(`albums/${album.id}/artist_${Date.now().toString(36)}`, album.artistFile);
    finalArtistImg = img.display;
  } else if (album.artistImage && album.artistImage.startsWith('blob:')) {
    const blob = await dataUrlToBlob(album.artistImage);
    const img = await uploadImageWithDerivatives(`albums/${album.id}/artist_${Date.now().toString(36)}`, blob);
    finalArtistImg = img.display;
  }

  // 3. Upload Slideshow (optimised via uploadImageWithDerivatives so slideshows stream compact JXL/WebP derivatives)
  const finalSlideshow: string[] = [];
  // Keep any previously-saved URLs (not blob: URLs which are local-only previews)
  if (album.slideshow) {
    for (const url of album.slideshow) {
      if (url && !url.startsWith('blob:')) finalSlideshow.push(url);
    }
  }
  // Upload new files with derivatives and append the optimised display URL
  if (album.slideshowFiles && album.slideshowFiles.length > 0) {
    for (let i = 0; i < album.slideshowFiles.length; i++) {
      const file = album.slideshowFiles[i];
      const img = await uploadImageWithDerivatives(`albums/${album.id}/slideshow/img_${Date.now()}_${i}`, file);
      finalSlideshow.push(img.display);
    }
  }

  // 4. Upload Tracks — label by the actual content type, not always "Track"
  const itemNoun = album.subType === 'PODCAST' ? 'Episode'
    : album.type === 'VIDEO' ? 'Video'
    : album.type === 'PHOTO' ? 'Photo'
    : album.type === 'BOOK' ? 'Chapter'
    : 'Track';
  const finalTracks: Track[] = [];
  // Movie/TV video files uploaded directly to Mux — polled for their playback id after transcode.
  const pendingTrackMux: Array<{ trackId: string; uploadId: string }> = [];
  const pendingEpisodeMux: Array<{ seasonId: string; episodeId: string; uploadId: string }> = [];
  for (let i = 0; i < album.tracks.length; i++) {
    const track = album.tracks[i];
    const trackProgressBase = 20 + (i / album.tracks.length) * 60;
    const span = 60 / album.tracks.length;

    if (track.file && album.type === 'VIDEO') {
      // A film file (e.g. a MOVIE album's main track) — upload straight to Mux (resumable,
      // chunked, no 25 GB Firebase cap; survives a crash via the ResumeUploadPrompt), exactly
      // like music videos. The playback id arrives after transcode and is patched onto the album
      // doc below; until then the player shows a "Processing…" state.
      onProgress?.(`Uploading ${itemNoun} ${i + 1}/${album.tracks.length}`, Math.round(trackProgressBase));
      const uploadId = await uploadVideoFileMux(track.file, (p) => {
        onProgress?.(`Uploading ${itemNoun} ${i + 1}/${album.tracks.length} (${Math.round(p)}%)`, Math.round(trackProgressBase + (p / 100) * span));
      }, undefined, {
        surface: 'TALEO', role: album.subType === 'TV_SERIES' ? 'EPISODE' : 'FILM',
        targetId: album.id, targetTitle: album.title,
      });
      pendingTrackMux.push({ trackId: track.id, uploadId });
      finalTracks.push({ ...track, url: '', muxUploadId: uploadId, file: undefined });
    } else if (track.file) {
      // Real per-file upload progress. uploadFile already emits 0–100 for THIS file via
      // uploadBytesResumable; fold it into this track's slice of the overall 20→80% band and
      // surface an MB counter so a big mix master (hundreds of MB) shows live movement instead
      // of a frozen bar. Throttled to whole-percent changes to avoid re-render spam.
      const sizeMb = (track.file.size || 0) / (1024 * 1024);
      onProgress?.(`Transferring ${itemNoun} ${i + 1}/${album.tracks.length}`, Math.round(trackProgressBase));
      const gcsPath = `albums/${album.id}/tracks/${track.id}_${track.file.name}`;
      let lastPct = -1;
      const url = await uploadFile(gcsPath, track.file, (p) => {
        const overall = Math.round(trackProgressBase + (p / 100) * span);
        if (overall === lastPct) return;
        lastPct = overall;
        const mb = sizeMb > 0 ? ` — ${(sizeMb * p / 100).toFixed(0)}/${sizeMb.toFixed(0)} MB` : '';
        onProgress?.(`Uploading ${itemNoun} ${i + 1}/${album.tracks.length}${mb} (${Math.round(p)}%)`, overall);
      });
      finalTracks.push({ ...track, url, file: undefined });
    } else {
      finalTracks.push(track);
    }
  }

  // ── SAFEGUARD: persist a resumable DRAFT the moment the heavy files are uploaded ──
  // The big cost (multi-hundred-MB film/track uploads) is done by here. The steps that
  // follow — Mux uploads, season episodes, AI metadata, the final write — are slower and
  // can fail or be interrupted (tab close, network drop). Write the album doc NOW as a
  // draft so the uploaded video is never orphaned: the creator just reopens the draft and
  // finishes. The final write below upgrades this same doc to its true published state.
  try {
    if (auth.currentUser && finalTracks.some(t => t.url || t.muxUploadId)) {
      const draftDoc = removeUndefined({
        ...album,
        ownerId: auth.currentUser!.uid,
        coverImage: finalCover || album.coverImage || '',
        artistImage: finalArtistImg || finalCover || album.artistImage,
        tracks: finalTracks.map(t => { const { file, ...rest } = t; return { ...rest, rightsOwnerId: auth.currentUser?.uid }; }),
        slideshow: finalSlideshow,
        isDraft: true,
        createdAt: album.createdAt || Date.now(),
        // Strip File-bearing / not-yet-uploaded fields — the final write adds these.
        musicVideos: undefined,
        seasons: undefined,
        coverFile: undefined,
        artistFile: undefined,
        slideshowFiles: undefined,
      });
      await setDoc(doc(db, 'albums', album.id), draftDoc, { merge: true });
      onProgress?.('Draft saved — your upload is safe', Math.round(80));
    }
  } catch (e) {
    console.warn('[publishToCloud] draft safeguard write failed (non-fatal):', e);
  }

  // 5. Upload Music Videos
  const finalVideos: Video[] = [];
  const pendingMuxUploads: Array<{ videoId: string; uploadId: string }> = [];
  if (album.musicVideos && album.musicVideos.length > 0) {
    for (let i = 0; i < album.musicVideos.length; i++) {
      const video = album.musicVideos[i];
      let videoUrl = video.url;
      let thumbUrl = video.thumbnailUrl;

      if (video.file) {
        onProgress?.(`Uploading Video ${i + 1}/${album.musicVideos.length}`, 85);
        // Direct upload to Mux — browser → Mux, skipping Firebase Storage
        const uploadId = await uploadVideoFileMux(video.file);
        pendingMuxUploads.push({ videoId: video.id, uploadId });
        videoUrl = undefined; // playbackId will arrive via pollMuxUploadUntilReady
      }
      
      if (video.thumbnailFile) {
        const img = await uploadImageWithDerivatives(`albums/${album.id}/videos/thumb_${video.id}_${Date.now().toString(36)}`, video.thumbnailFile);
        thumbUrl = img.display;
      }
      
      let coverUrl = video.coverImageUrl;
      if (video.coverImageFile) {
        const img = await uploadImageWithDerivatives(`albums/${album.id}/videos/cover_${video.id}_${Date.now().toString(36)}`, video.coverImageFile);
        coverUrl = img.display;
      }
      
      finalVideos.push({
        ...video,
        url: videoUrl,
        thumbnailUrl: thumbUrl,
        coverImageUrl: coverUrl,
        file: undefined,
        thumbnailFile: undefined,
        coverImageFile: undefined
      });
    }
  }

  // 6. Upload TV Seasons & Episodes
  const finalSeasons: any[] = [];
  if (album.seasons && album.seasons.length > 0) {
    for (let s = 0; s < album.seasons.length; s++) {
      const season = album.seasons[s];
      const finalEpisodes: any[] = [];
      for (let e = 0; e < season.episodes.length; e++) {
        const ep = season.episodes[e];
        let epUrl = ep.url;
        let epMuxUploadId: string | undefined;
        if (ep.file) {
          onProgress?.(`Uploading S${season.number} E${ep.episodeNumber || e + 1}`, 90);
          // Episodes go to Mux too (resumable, no size cap) — the playback id is patched onto the
          // album doc after transcode; the episode player already streams from muxPlaybackId.
          epMuxUploadId = await uploadVideoFileMux(ep.file, undefined, undefined, {
            surface: 'TALEO', role: 'EPISODE', targetId: album.id,
            targetTitle: `${album.title} — S${season.number}E${ep.episodeNumber || e + 1}`,
          });
          pendingEpisodeMux.push({ seasonId: season.id, episodeId: ep.id, uploadId: epMuxUploadId });
          epUrl = '';
        }
        finalEpisodes.push({ ...ep, url: epUrl, muxUploadId: epMuxUploadId, file: undefined });
      }
      finalSeasons.push({ ...season, episodes: finalEpisodes });
    }
  }

  onProgress?.("Indexing Project...", 95);

  // ── GUARD: never publish a film with nothing to play ────────────────────────────
  // A VIDEO album whose media never arrived (no track url, no Mux id, no direct video
  // url, no episode) used to sail through this write as isPublic:true — a live catalog
  // entry with a cover, a synopsis, cast and crew, and no film behind it. Viewers hit
  // play and got nothing, and because no upload ever errored, nothing was reported.
  // Such a publish now lands as a DRAFT the creator can finish, and files an upload
  // report so it shows up in the admin Upload Reports panel instead of vanishing.
  const hasPlayableTrack = finalTracks.some(t => t.url || (t as any).muxUploadId || (t as any).muxPlaybackId);
  const hasPlayableEpisode = (finalSeasons.length > 0 ? finalSeasons : (album.seasons || []))
    .some((s: any) => (s.episodes || []).some((e: any) => e.url || e.muxUploadId || e.muxPlaybackId));
  const hasDirectVideo = !!album.customVideoUrl || (album.alternateVersions || []).some((v: any) => v.url || v.muxPlaybackId);
  const isFilmLike = album.type === 'VIDEO' && (album.subType === 'MOVIE' || album.subType === 'TV_SERIES');
  const publishedEmpty = isFilmLike && !hasPlayableTrack && !hasPlayableEpisode && !hasDirectVideo;
  if (publishedEmpty) {
    import('./uploadReports').then(m => m.reportEmptyPublish({
      surface: 'TALEO',
      targetId: album.id,
      targetTitle: album.title,
      kind: album.subType || 'MOVIE',
      reason: 'Publish completed with no playable media — no track url, video upload id, episode, or direct video url. Held as a draft.',
    })).catch(() => {});
    onProgress?.('No video attached — saved as a draft', 95);
  }

  // Construct the cloud album object, ensuring no File objects or undefined fields
  const cloudAlbum = removeUndefined({
    ...album,
    ownerId: auth.currentUser?.uid,
    coverImage: finalCover,
    coverThumb,
    coverOriginal,
    artistImage: finalArtistImg || finalCover,
    tracks: finalTracks.map(t => {
      const { file, ...rest } = t;
      return { ...rest, isGlobalArchive: true, rightsOwnerId: auth.currentUser?.uid };
    }),
    musicVideos: finalVideos,
    seasons: finalSeasons.length > 0 ? finalSeasons : album.seasons,
    slideshow: finalSlideshow,
    isDraft: publishedEmpty,
    isPublic: !album.isPrivate && !publishedEmpty,
    isPrivate: album.isPrivate ?? false,
    isScheduled: album.isScheduled ?? false,
    ...(album.releaseDate ? { releaseDate: album.releaseDate } : {}),
    galleryUrl: album.galleryUrl || '',
    // Explicitly exclude File fields
    coverFile: undefined,
    artistFile: undefined,
    slideshowFiles: undefined
  });

  const path = `albums/${album.id}`;
  // Publish options ride on the album object but are never stored.
  const publishUpdate = (cloudAlbum as any).publishUpdate;
  const saveOnly = !!(cloudAlbum as any).saveOnly;
  delete (cloudAlbum as any).publishUpdate; delete (cloudAlbum as any).saveOnly;
  if (cloudAlbum.type === 'BOOK') {
    if (Array.isArray(cloudAlbum.bookChapters)) {
      const { toVaultRefs } = await import('./bookVault');
      cloudAlbum.bookChapters = toVaultRefs(cloudAlbum.bookChapters);
    }
    // Versions, editions and the sealed flag are written by the server. The editor's copy may be stale
    // (another device published since it opened), and this setDoc replaces the whole doc — keep the live ones.
    try {
      const live = (await getDoc(doc(db, 'albums', album.id))).data() as any;
      for (const k of ['sealed', 'sealedAt', 'bookVersions', 'bookEditions'] as const) {
        if (live?.[k] !== undefined) (cloudAlbum as any)[k] = live[k];
      }
      if (live?.bookTela?.versions && (cloudAlbum as any).bookTela) (cloudAlbum as any).bookTela = { ...(cloudAlbum as any).bookTela, versions: live.bookTela.versions };
    } catch { /* first publish: nothing to keep */ }
  }
  try {
    await setDoc(doc(db, "albums", album.id), cloudAlbum);
    // A paid book's content must not stay on the public album doc: move it into the vault now.
    if (cloudAlbum.type === 'BOOK' && (Number(cloudAlbum.price) || 0) > 0) {
      onProgress?.('Securing your book for buyers…', 97);
      try {
        const { sealPaidBook } = await import('./bookVault');
        // Autosaves and drafts secure the content without releasing a new version to readers.
        await sealPaidBook(album.id, { update: publishUpdate, draft: saveOnly || !!cloudAlbum.isDraft });
      } catch (error) {
        console.error('[Lorea] Book saved, but sealing its paid content failed:', error);
        throw new Error('Your book was saved, but we could not secure its paid content. Publish again to retry.');
      }
    }
    if (cloudAlbum.type === 'MUSIC') {
      try {
        const { requestChoraConversion } = await import('./choraUploadQueue');
        await requestChoraConversion('album', album.id, await auth.currentUser!.getIdToken());
      } catch (error) { console.warn('[Chora] Album saved; conversion enqueue failed:', error); }
    }

    // Canonical cross-service index record (media-library API Phase 1). Best-effort.
    import('./mediaAssets').then(m => m.upsertMediaAssetFromAlbum(cloudAlbum as any)).catch(() => {});

    // ── Fill in Mux playback ids for movie tracks / TV episodes ──────────────────
    // The film/episode bytes are in Mux; transcode runs in the background. As each asset
    // becomes ready we patch its muxPlaybackId onto the album doc (and the Reello mirror
    // doc if it exists) so Taleo streams it. Until then CinemaPlayer shows "Processing…".
    if (pendingTrackMux.length || pendingEpisodeMux.length) {
      const persistedTracks: any[] = Array.isArray((cloudAlbum as any).tracks) ? (cloudAlbum as any).tracks : [];
      const persistedSeasons: any[] = Array.isArray((cloudAlbum as any).seasons) ? (cloudAlbum as any).seasons : [];
      for (const { trackId, uploadId } of pendingTrackMux) {
        pollHostedUploadUntilReady(uploadId, async (fields) => {
          const t = persistedTracks.find(x => x.id === trackId);
          if (t) Object.assign(t, fields);
          try { await updateDoc(doc(db, 'albums', album.id), removeUndefined({ tracks: persistedTracks })); } catch {}
          try { await updateDoc(doc(db, 'videos', `sys_${album.id}_${trackId}`), fields); } catch {}
        }, 450, 4000);
      }
      for (const { seasonId, episodeId, uploadId } of pendingEpisodeMux) {
        pollHostedUploadUntilReady(uploadId, async (fields) => {
          const ep = persistedSeasons.find(s => s.id === seasonId)?.episodes?.find((x: any) => x.id === episodeId);
          if (ep) Object.assign(ep, fields);
          try { await updateDoc(doc(db, 'albums', album.id), removeUndefined({ seasons: persistedSeasons })); } catch {}
          try { await updateDoc(doc(db, 'videos', `sys_${album.id}_${seasonId}_${episodeId}`), fields); } catch {}
        }, 450, 4000);
      }
    }

    // Chora Music Intelligence (fire-and-forget — never blocks publish). Server-side and
    // incremental: only songs that are new or re-uploaded get heard again, so re-saves are cheap.
    if (cloudAlbum.type === 'MUSIC' && cloudAlbum.tracks?.length && !cloudAlbum.isDraft && !saveOnly) {
      void import('./musicIntelService').then(m => m.driveMusicIntel(album.id)).catch(() => {});
    }
    // A new film can give the creator's soundtrack albums their story context.
    if (cloudAlbum.type === 'VIDEO' && (cloudAlbum.subType === 'MOVIE' || cloudAlbum.subType === 'TV_SERIES') && !cloudAlbum.isDraft) {
      void import('./musicIntelService').then(m => m.linkFilmToSoundtracks(cloudAlbum.id)).catch(() => {});
    }

    // Trigger Cora beat analysis for MUSIC albums (fire-and-forget — never blocks publish)
    if (cloudAlbum.type === 'MUSIC' && cloudAlbum.tracks?.length) {
      (async () => {
        try {
          const token = await auth.currentUser!.getIdToken();
          const appUrl = (import.meta as any).env?.VITE_APP_URL ?? window.location.origin;
          await fetch(`${appUrl}/api/cora/analyze-album`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              albumId: album.id,
              ownerId: auth.currentUser!.uid,
              genre:   cloudAlbum.genre,
              tracks:  cloudAlbum.tracks.map((t: any) => ({
                id:       t.id,
                title:    t.title,
                artist:   t.artist,
                genre:    t.genre,
                duration: t.duration,
                lyrics:   t.lyrics,
              })),
            }),
          });
        } catch { /* analysis failure must never surface to the user */ }
      })();
    }

    // Trigger Taleo Story Intelligence for movies / TV series (fire-and-forget — never blocks publish)
    if (cloudAlbum.type === 'VIDEO' && (cloudAlbum.subType === 'MOVIE' || cloudAlbum.subType === 'TV_SERIES')) {
      (async () => {
        try {
          const token = await auth.currentUser!.getIdToken();
          const appUrl = (import.meta as any).env?.VITE_APP_URL ?? window.location.origin;
          await fetch(`${appUrl}/api/taleo/analyze`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ albumId: cloudAlbum.id }),
          });
        } catch { /* analysis failure must never surface to the user */ }
      })();
    }

    // Set user as artist
    await setDoc(doc(db, "users", auth.currentUser.uid), { isArtist: true }, { merge: true });

    if (cloudAlbum.publishVideosToGallery) {
      const videosCollectionPath = 'videos';
      const uid = auth.currentUser.uid;
      const videosToPublish: Video[] = [];

      // 1. If it's a Movie Album, the main tracks are the movie videos
      if (cloudAlbum.type === 'VIDEO' && cloudAlbum.subType === 'MOVIE' && cloudAlbum.tracks && cloudAlbum.tracks.length > 0) {
        for (const track of cloudAlbum.tracks) {
          videosToPublish.push({
            id: `sys_${cloudAlbum.id}_${track.id}`,
            ownerId: uid,
            title: track.title || cloudAlbum.title,
            url: track.url,
            thumbnailUrl: cloudAlbum.coverImage,
            description: cloudAlbum.description,
            artist: cloudAlbum.artist,
            genre: cloudAlbum.genre,
            // Reliable Taleo marker so a movie shows in Taleo regardless of its genre
            // (Taleo's genre-only filter missed movies tagged with a content genre).
            subType: 'MOVIE',
            // This whole block only runs when the creator opted into publishVideosToGallery
            // ("Also send to Reello"), so flag it so it ALSO appears in the Reello feed.
            isRello: true,
            timestamp: Date.now()
          } as any);
        }
      }

      // 2. Extra music videos
      if (cloudAlbum.musicVideos && cloudAlbum.musicVideos.length > 0) {
        for (const mv of cloudAlbum.musicVideos) {
          videosToPublish.push({
            ...mv,
            id: `sys_${cloudAlbum.id}_${mv.id}`,
            ownerId: uid,
            artist: mv.artist || cloudAlbum.artist,
            genre: mv.genre || cloudAlbum.genre,
            isRello: true, // opted into the gallery/Reello via publishVideosToGallery
            timestamp: mv.timestamp || Date.now()
          });
        }
      }

      // 3. TV Series Episodes
      if (cloudAlbum.type === 'VIDEO' && cloudAlbum.subType === 'TV_SERIES' && cloudAlbum.seasons) {
        for (const season of cloudAlbum.seasons) {
          if (season.episodes) {
            for (const ep of season.episodes) {
              videosToPublish.push({
                id: `sys_${cloudAlbum.id}_${season.id}_${ep.id}`,
                ownerId: uid,
                title: `${cloudAlbum.title} - S${season.number} E${ep.episodeNumber || '?'}: ${ep.title}`,
                url: ep.url,
                thumbnailUrl: ep.thumbnailUrl || cloudAlbum.coverImage,
                description: ep.description || cloudAlbum.description,
                artist: cloudAlbum.artist,
                genre: cloudAlbum.genre,
                subType: 'TV_SERIES',
                isRello: true, // opted into the gallery/Reello via publishVideosToGallery
                timestamp: Date.now()
              });
            }
          }
        }
      }

      // A scheduled album must not leak its gallery copies: stamp the album's schedule onto each one so every video reader hides
      // them until release. The album's own announcement covers the release, so the video sweep is told to stay quiet.
      const albumSchedule = cloudAlbum.isScheduled && cloudAlbum.releaseDate
        ? { isScheduled: true, releaseDate: cloudAlbum.releaseDate, releaseAnnouncement: { enabled: false } } : {};
      for (const v of videosToPublish) {
        try {
          await setDoc(doc(db, videosCollectionPath, v.id), { ...v, ...albumSchedule });
        } catch (e) {
          handleFirestoreError(e, OperationType.WRITE, videosCollectionPath);
        }
      }

      // Poll for playback IDs from direct Mux uploads (music videos uploaded via uploadVideoFileMux)
      for (const { videoId, uploadId } of pendingMuxUploads) {
        const docId = `sys_${cloudAlbum.id}_${videoId}`;
        const ownThumb = videosToPublish.find(v => v.id === docId)?.thumbnailUrl;
        pollHostedUploadUntilReady(uploadId, async (fields, poster) => {
          try {
            await updateDoc(doc(db, videosCollectionPath, docId), { ...fields, ...(poster && !ownThumb ? { thumbnailUrl: poster } : {}) });
          } catch {}
        }, 450, 4000);
      }

      // Kick off Mux transcoding in background for URL-based videos (no direct upload)
      const { isOnBunny } = await import('./video/bunnyUpload');
      for (const v of videosToPublish) {
        const srcUrl = v.url ?? '';
        if (
          srcUrl &&
          !v.muxPlaybackId &&
          !isOnBunny(v as any) &&
          !srcUrl.includes('youtube.com') &&
          !srcUrl.includes('youtu.be') &&
          !srcUrl.includes('vimeo.com')
        ) {
          const videoId = v.id;
          (async () => {
            try {
              const muxData = await createMuxAssetFromUrl(srcUrl);
              await updateDoc(doc(db, videosCollectionPath, videoId), {
                ...(muxData.assetId   ? { muxAssetId: muxData.assetId }     : {}),
                ...(muxData.playbackId ? { muxPlaybackId: muxData.playbackId } : {}),
                muxUploadId: null,
              });
            } catch (err) {
              console.error('[Mux] Background transcoding failed for video', videoId, err);
            }
          })();
        }
      }
    }

    // Automatically post to feed if public
    if (cloudAlbum.isPublic && !cloudAlbum.isScheduled) {
      await postToFeed({
        authorId: auth.currentUser.uid,
        authorName: auth.currentUser.displayName || 'Artist',
        authorPhoto: auth.currentUser.photoURL || '',
        type: album.type === 'VIDEO' ? 'VIDEO' : (album.type === 'BOOK' ? 'BOOK' : 'SONG') as any,
        content: `Just published a new ${album.type?.toLowerCase() || 'project'}: ${album.title}`,
        imageUrl: finalCover,
        albumId: album.id,
        songTitle: finalTracks[0]?.title || album.title || 'Untitled',
        songUrl: finalTracks[0]?.url || '',
        shareCount: 0
      });

      // Notify followers
      notifyFollowers(auth.currentUser.uid, 'CONTENT', 'New Content', `${auth.currentUser.displayName} published ${album.title}`, 'ALBUM', album.id);
    }

  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  
  onProgress?.("Deployment Successful", 100);

  return { ...cloudAlbum, id: album.id } as Album;
};

// --- ARTICLES & NEWSLETTERS ---
export const createArticle = async (article: Partial<Article>) => {
  if (!auth.currentUser) return;
  const path = 'articles';
  try {
    const articleData = removeUndefined({
      ...article,
      authorId: auth.currentUser.uid,
      authorName: auth.currentUser.displayName || 'Anonymous Author',
      authorPhoto: auth.currentUser.photoURL || '',
      likesCount: 0,
      commentsCount: 0,
      timestamp: serverTimestamp(),
      isPublic: article.isPublic ?? true,
      blocks: article.blocks || []
    });
    const docRef = await addDoc(collection(db, path), articleData);
    
    // Automatically post to feed if public
    if (articleData.isPublic) {
      await postToFeed({
        authorId: auth.currentUser.uid,
        authorName: auth.currentUser.displayName || 'Author',
        authorPhoto: auth.currentUser.photoURL || '',
        type: 'NEWS',
        content: `Just published a new article: ${articleData.title}`,
        imageUrl: articleData.coverImage,
        url: docRef.id, // Use ID as reference
        shareCount: 0
      });
    }
    
    return docRef.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const updateArticle = async (articleId: string, updates: Partial<Article>) => {
  if (!auth.currentUser) return;
  const path = `articles/${articleId}`;
  try {
    const updateData = removeUndefined({
      ...updates,
      modifiedAt: Date.now()
    });
    await updateDoc(doc(db, 'articles', articleId), updateData);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const deleteArticle = async (articleId: string) => {
  if (!auth.currentUser) return;
  const path = `articles/${articleId}`;
  try {
    await deleteDoc(doc(db, 'articles', articleId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const listenToUserArticles = (uid: string, callback: (articles: Article[]) => void) => {
  const path = 'articles';
  const q = query(
    collection(db, path),
    where('authorId', '==', uid),
    orderBy('timestamp', 'desc')
  );
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(d => ({
      id: d.id,
      ...d.data(),
      timestamp: safeToMillis(d.data().timestamp)
    } as Article)));
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, path);
  });
};

export const listenToGlobalArticles = (callback: (articles: Article[]) => void) => {
  const path = 'articles';
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    limit(50)
  );
  return onSnapshot(q, (snapshot) => {
    const arr = snapshot.docs.map(d => ({
      id: d.id,
      ...d.data(),
      timestamp: safeToMillis(d.data().timestamp)
    } as Article));
    arr.sort((a, b) => b.timestamp - a.timestamp);
    // Embargoed pieces stay hidden from everyone but their author (same read-time rule as scheduled albums).
    callback(arr.filter(a => visibleToReader(a, auth.currentUser?.uid)));
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, path);
  });
};

export const fetchArticleById = async (articleId: string): Promise<Article | null> => {
  const path = `articles/${articleId}`;
  try {
    const docSnap = await getDoc(doc(db, 'articles', articleId));
    if (docSnap.exists()) {
      const art = {
        id: docSnap.id,
        ...docSnap.data(),
        timestamp: safeToMillis(docSnap.data().timestamp)
      } as Article;
      return visibleToReader(art as any, auth.currentUser?.uid) ? art : null;   // embargoed: not found for everyone but the author
    }
    return null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
    return null;
  }
};

export const updateAccountType = async (type: AccountType) => {
  if (!auth.currentUser) return;
  const path = `users/${auth.currentUser.uid}`;
  try {
    const userRef = doc(db, 'users', auth.currentUser.uid);
    const snap = await getDoc(userRef).catch(() => null);
    const current = (snap?.exists() ? snap.data() : {}) as Partial<UserProfile>;

    const nonPersonalTypes: AccountType[] = ['BRAND', 'ORGANIZATION', 'PARTNER', 'STUDENT', 'TEACHER', 'CHILD', 'EMPLOYEE'];
    const isNextPersonal = !nonPersonalTypes.includes(type);
    const relationshipPatch: Record<string, any> = {};

    if (!isNextPersonal) {
      // If a user is switching to TEACHER, stash their personal relationship status so it is
      // restored when they switch back to their personal profile. All non-personal account types
      // have relationshipStatus cleared on the active profile.
      if (
        type === 'TEACHER' &&
        (current.relationshipPartnerUid || (current.relationshipStatus && current.relationshipStatus !== 'SINGLE'))
      ) {
        relationshipPatch.personalRelationshipBackup = {
          relationshipStatus: current.relationshipStatus,
          relationshipPartnerUid: current.relationshipPartnerUid ?? null,
          relationshipPartnerName: current.relationshipPartnerName || '',
          relationshipPublic: current.relationshipPublic ?? false,
          relationshipSince: current.relationshipSince || Date.now(),
        };
      }
      relationshipPatch.relationshipStatus = 'SINGLE';
      relationshipPatch.relationshipPartnerUid = null;
      relationshipPatch.relationshipPartnerName = '';
      relationshipPatch.relationshipPublic = false;
    } else if (current.personalRelationshipBackup) {
      // Teacher switching back to their personal profile — restore their personal relationship state
      const b = current.personalRelationshipBackup;
      relationshipPatch.relationshipStatus = b.relationshipStatus || 'SINGLE';
      relationshipPatch.relationshipPartnerUid = b.relationshipPartnerUid ?? null;
      relationshipPatch.relationshipPartnerName = b.relationshipPartnerName || '';
      relationshipPatch.relationshipPublic = b.relationshipPublic ?? false;
      if (b.relationshipSince) relationshipPatch.relationshipSince = b.relationshipSince;
      relationshipPatch.personalRelationshipBackup = null;
    }

    // Single source of truth: persist the enum, the derived legacy booleans, AND the
    // personal-account relationship gating state in one write.
    await updateDoc(userRef, {
      accountType: type,
      ...accountFlagUpdate(type),
      ...relationshipPatch,
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const createDemoArticle = async () => {
  if (!auth.currentUser) return;
  const demoId = `demo_article_${auth.currentUser.uid}`;
  const path = `articles/${demoId}`;
  try {
    const docSnap = await getDoc(doc(db, 'articles', demoId));
    if (docSnap.exists()) return demoId;

    const demoArticle: Article = {
      id: demoId,
      authorId: auth.currentUser.uid,
      authorName: auth.currentUser.displayName || 'Author',
      authorPhoto: auth.currentUser.photoURL || '',
      title: 'The Future of Creative Journalism',
      subtitle: 'Exploring the intersection of rich media, auto-flowing text, and decentralized publishing.',
      coverImage: 'https://picsum.photos/seed/journalism/1920/1080',
      timestamp: Date.now(),
      isPublic: true,
      likesCount: 124,
      commentsCount: 12,
      readTime: 8,
      category: 'Journalism',
      blocks: [
        {
          id: 'b1',
          type: 'HEADING',
          content: 'A New Era for Writers',
          layout: 'FULL'
        },
        {
          id: 'b2',
          type: 'TEXT',
          content: 'In the rapidly evolving landscape of digital media, the traditional boundaries between text, image, and sound are dissolving. Writers are no longer just purveyors of words; they are architects of immersive experiences. This platform empowers you to break free from the constraints of static layouts and embrace a dynamic, media-rich approach to storytelling.',
          layout: 'FULL'
        },
        {
          id: 'b3',
          type: 'IMAGE',
          content: 'https://picsum.photos/seed/writing/800/800',
          layout: 'LEFT',
          caption: 'The art of modern storytelling'
        },
        {
          id: 'b4',
          type: 'TEXT',
          content: 'Notice how this text flows seamlessly around the image on the left. This "cut-out" style layout allows for a more editorial feel, reminiscent of high-end print magazines but with the interactivity of the web. You can pull assets directly from your backend—photos from your gallery, audio from your music library, or videos from your personal archive.',
          layout: 'FULL'
        },
        {
          id: 'b5',
          type: 'QUOTE',
          content: 'The medium is the message, but the experience is the memory.',
          layout: 'FULL'
        },
        {
          id: 'b6',
          type: 'HEADING',
          content: 'Integrating Rich Media',
          layout: 'FULL'
        },
        {
          id: 'b7',
          type: 'AUDIO',
          content: '', // Placeholder for audio
          layout: 'FULL',
          caption: 'Listen to the author read this section'
        },
        {
          id: 'b8',
          type: 'TEXT',
          content: 'By embedding audio commentary or ambient soundscapes, you can add a layer of intimacy to your articles. Imagine a journalist reporting from the field, where the reader can hear the background noise of a bustling city or a quiet forest while reading the report. This is not just an article; it is a newsletter that speaks to the audience.',
          layout: 'FULL'
        },
        {
          id: 'b9',
          type: 'VIDEO',
          content: 'https://www.w3schools.com/html/mov_bbb.mp4',
          layout: 'FULL',
          caption: 'A demonstration of video integration'
        }
      ]
    };

    await setDoc(doc(db, 'articles', demoId), demoArticle);
    return demoId;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

// --- PAY IT FORWARD ---

export const updatePayItForwardOptIn = async (optIn: boolean) => {
  if (!auth.currentUser) return;
  const path = `users/${auth.currentUser.uid}`;
  try {
    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      payItForwardOptIn: optIn
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const donateToPayItForward = async (amount: number) => {
  if (!auth.currentUser) return;
  const donationId = `pif_don_${Date.now()}`;
  const donationPath = `pay_it_forward_donations/${donationId}`;
  const vaultPath = 'pay_it_forward/vault';
  
  try {
    // 1. Record donation
    await setDoc(doc(db, 'pay_it_forward_donations', donationId), {
      amount,
      donorId: auth.currentUser.uid,
      timestamp: Date.now()
    });

    // 2. Update vault (Admin only in real rules, but we simulate here)
    // In a real app, this would be a Cloud Function triggered by the donation
    await updateDoc(doc(db, 'pay_it_forward', 'vault'), {
      currentPot: increment(amount)
    });

    return true;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, donationPath);
  }
};

export const listenToPayItForwardStatus = (callback: (status: PayItForwardPool | null) => void) => {
  const path = 'pay_it_forward/status';
  return onSnapshot(doc(db, 'pay_it_forward', 'status'), (snapshot) => {
    callback(snapshot.exists() ? snapshot.data() as PayItForwardPool : null);
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, path);
  });
};

export const listenToMyPayItForwardWins = (callback: (wins: PayItForwardWinner[]) => void) => {
  if (!auth.currentUser) return () => {};
  const path = 'pay_it_forward_winners';
  const q = query(
    collection(db, path),
    where('uid', '==', auth.currentUser.uid),
    where('status', '==', 'PENDING'),
    orderBy('timestamp', 'desc')
  );
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as PayItForwardWinner)));
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, path);
  });
};

export const claimPayItForward = async (winnerId: string) => {
  if (!auth.currentUser) return;
  const path = `pay_it_forward_winners/${winnerId}`;
  try {
    const winnerRef = doc(db, 'pay_it_forward_winners', winnerId);
    const winnerSnap = await getDoc(winnerRef);
    if (!winnerSnap.exists()) return;
    const winnerData = winnerSnap.data() as PayItForwardWinner;

    // 1. Update winner status
    await updateDoc(winnerRef, { status: 'CLAIMED' });

    // 2. Update user win history
    const userRef = doc(db, 'users', auth.currentUser.uid);
    await updateDoc(userRef, {
      payItForwardWinsMonth: increment(1),
      payItForwardWinsYear: increment(1),
      lastPayItForwardWinTimestamp: Date.now()
    });

    // 3. Update pool status and reset vault
    // In a real app, this would be a Cloud Function
    await updateDoc(doc(db, 'pay_it_forward', 'status'), {
      status: 'ACTIVE',
      totalGivenOutMonth: increment(winnerData.amount),
      totalGivenOutYear: increment(winnerData.amount)
    });

    await updateDoc(doc(db, 'pay_it_forward', 'vault'), {
      currentPot: 0
    });

  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const passPayItForward = async (winnerId: string) => {
  if (!auth.currentUser) return;
  const path = `pay_it_forward_winners/${winnerId}`;
  try {
    // 1. Update winner status
    await updateDoc(doc(db, 'pay_it_forward_winners', winnerId), { status: 'PASSED' });

    // 2. Update pool status
    await updateDoc(doc(db, 'pay_it_forward', 'status'), {
      status: 'PASSED'
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const fetchPayItForwardHistory = async () => {
  const path = 'pay_it_forward_winners';
  try {
    const q = query(collection(db, path), where('status', '==', 'CLAIMED'), orderBy('timestamp', 'desc'), limit(10));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as PayItForwardWinner);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

/**
 * Simulation of the daily selection logic.
 * In a real app, this would be a Cloud Function cron job.
 */
export const simulateDailySelection = async () => {
  if (!auth.currentUser) return;
  
  try {
    const statusRef = doc(db, 'pay_it_forward', 'status');
    const statusSnap = await getDoc(statusRef);
    const vaultRef = doc(db, 'pay_it_forward', 'vault');
    const vaultSnap = await getDoc(vaultRef);

    if (!statusSnap.exists() || !vaultSnap.exists()) {
      // Initialize if not exists
      await setDoc(statusRef, {
        status: 'ACTIVE',
        lastWinnerId: '',
        lastWinTimestamp: 0,
        totalGivenOutMonth: 0,
        totalGivenOutYear: 0,
        resetMonthTimestamp: Date.now(),
        resetYearTimestamp: Date.now()
      });
      await setDoc(vaultRef, { currentPot: 100 }); // Seed some initial money
      return;
    }

    const status = statusSnap.data() as PayItForwardPool;
    const vault = vaultSnap.data() as PayItForwardVault;

    // Check if we already ran today (demo purposes: check if last win was > 1 min ago for testing)
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;
    const isTestMode = true; // Set to true for easier testing
    const threshold = isTestMode ? 60 * 1000 : oneDay;

    if (now - status.lastWinTimestamp < threshold) {
      console.log("Daily selection already ran recently.");
      return;
    }

    // 1. Fetch eligible users
    const usersSnap = await getDocs(query(collection(db, 'users'), where('listable', '==', true), where('payItForwardOptIn', '==', true)));
    const eligibleUsers = usersSnap.docs.map(d => d.data() as UserProfile).filter(u => {
      // Frequency limits
      if (u.uid === status.lastWinnerId) return false; // No back-to-back
      if (u.payItForwardWinsMonth && u.payItForwardWinsMonth >= 2) return false; // Max 2 per month
      if (u.payItForwardWinsYear && u.payItForwardWinsYear >= 4) return false; // Max 4 per year
      if (u.lastPayItForwardWinTimestamp && now - u.lastPayItForwardWinTimestamp < 7 * oneDay) return false; // Not in same week
      return true;
    });

    if (eligibleUsers.length === 0) {
      console.log("No eligible users for Pay It Forward.");
      return;
    }

    // 2. Pick random winner
    const winner = eligibleUsers[Math.floor(Math.random() * eligibleUsers.length)];
    
    // 3. Create winner record
    const winnerId = `pif_win_${now}`;
    await setDoc(doc(db, 'pay_it_forward_winners', winnerId), {
      uid: winner.uid,
      amount: vault.currentPot,
      timestamp: now,
      status: 'PENDING'
    });

    // 4. Update status
    await updateDoc(statusRef, {
      lastWinnerId: winner.uid,
      lastWinTimestamp: now,
      status: 'ACTIVE'
    });

    console.log(`New Pay It Forward winner selected: ${winner.displayName}`);
  } catch (e) {
    console.error("Simulation failed:", e);
  }
};

export const saveAlbumToCloud = publishToCloud;

export const fetchWorldContentByWorldId = async (worldId: string): Promise<{ albums: Album[]; videos: Video[] }> => {
  try {
    const [albumSnap, videoSnap] = await Promise.all([
      getDocs(query(collection(db, 'albums'), where('worldId', '==', worldId), limit(20))),
      getDocs(query(collection(db, 'videos'), where('worldId', '==', worldId), where('isPrivate', '==', false), limit(20))),
    ]);
    return {
      albums: albumSnap.docs.map(d => ({ id: d.id, ...d.data() } as Album)),
      videos: filterReleasedVideos(videoSnap.docs.map(d => ({ id: d.id, ...d.data() } as Video)), auth.currentUser?.uid),
    };
  } catch {
    return { albums: [], videos: [] };
  }
};

export const fetchAlbumById = async (albumId: string): Promise<Album | null> => {
  try {
    const snap = await getDoc(doc(db, 'albums', albumId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Album) : null;
  } catch { return null; }
};

export const fetchAllPublicAlbums = async (): Promise<Album[]> => {
  const path = 'albums';
  try {
    const now = Date.now();
    // Query by isPrivate==false to catch all uploaded content regardless of whether
    // isPublic was explicitly set (older uploads may have isPublic missing/false from
    // the isDraft default that was previously true).
    const q = query(collection(db, path), where("isPrivate", "==", false));
    const snapshot = await getDocs(q);

    let albums = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Album));
    albums.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    return albums.filter(album => {
      if (album.isPrivate) return false;
      if (album.isDraft) return false;
      if (isUnlisted(album)) return false; // link-only: opens by id, never on a shelf
      if (album.isScheduled && album.releaseDate && album.releaseDate > now) return false;
      return true;
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchPublicBooks = async (): Promise<Album[]> => {
  const path = 'albums';
  try {
    const q = query(
      collection(db, path),
      where('isPrivate', '==', false),
      where('type', '==', 'BOOK')
    );
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() } as Album))
      .filter(a => !a.isDraft && !a.isPrivate && !isUnlisted(a))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchUpcomingAlbums = async (): Promise<Album[]> => {
  const path = 'albums';
  try {
    const now = Date.now();
    const q = query(collection(db, path), where('isPrivate', '==', false), where('isScheduled', '==', true));
    const snapshot = await getDocs(q);
    return snapshot.docs
      .map(d => ({ id: d.id, ...d.data() } as Album))
      .filter(a => !a.isDraft && !isUnlisted(a) && !!a.releaseDate && a.releaseDate > now && !!a.coverImage)
      .sort((a, b) => (a.releaseDate || 0) - (b.releaseDate || 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchProjectFromCloud = async (id: string): Promise<Album | null> => {
  const path = `albums/${id}`;
  try {
    const d = await getDoc(doc(db, "albums", id));
    return d.exists() ? ({ ...d.data(), id: d.id } as Album) : null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
    return null;
  }
};

export const deleteCloudAlbum = async (id: string): Promise<void> => {
  if (!id) {
    console.error("deleteCloudAlbum: id is undefined");
    return;
  }
  const path = `albums/${id}`;
  try {
    await deleteDoc(doc(db, "albums", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

export const updateAlbum = async (albumId: string, data: Partial<Album>): Promise<void> => {
  if (!albumId) {
    console.error("updateAlbum: albumId is undefined");
    return;
  }
  const path = `albums/${albumId}`;
  try {
    await setDoc(doc(db, "albums", albumId), data, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const subscribeToComments = (parentId: string, trackId: string | null, videoId: string | null = null, callback: (comments: Comment[]) => void, parentCollection: string = 'albums') => {
  const path = `${parentCollection}/${parentId}/comments`;
  let q;
  // IMPORTANT: an equality filter (where) combined with orderBy on a *different*
  // field requires a composite index. We don't ship one for the per-item
  // `comments` subcollection, so that query would fail `failed-precondition`,
  // the snapshot would never deliver, and a just-posted comment would vanish.
  // Equality-only queries use the auto single-field index — so we filter on the
  // server and sort newest-first on the client. No composite index needed.
  if (videoId) {
    q = query(
      collection(db, parentCollection, parentId, "comments"),
      where("videoId", "==", videoId)
    );
  } else if (trackId || parentCollection === 'albums') {
    q = query(
      collection(db, parentCollection, parentId, "comments"),
      where("trackId", "==", trackId || "album")
    );
  } else {
    // For posts and feed, we just get all comments on the item (orderBy alone is
    // covered by the auto single-field index).
    q = query(
      collection(db, parentCollection, parentId, "comments"),
      orderBy("timestamp", "desc")
    );
  }
  return onSnapshot(q, (snapshot) => {
    const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Comment));
    list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)); // newest-first
    callback(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, path);
  });
};

export const postComment = async (parentId: string, comment: Omit<Comment, 'id'>, parentCollection: string = 'albums') => {
  const path = `${parentCollection}/${parentId}/comments`;
  if (!auth.currentUser) throw new Error('Sign in to comment');
  const commentWithUid: Record<string, any> = {
    ...comment,
    uid: auth.currentUser.uid,
    parentId: comment.parentId || null
  };
  Object.keys(commentWithUid).forEach(k => { if (commentWithUid[k] === undefined) delete commentWithUid[k]; });
  // The comment write must surface failure; notifications / counters below are best-effort.
  await addDoc(collection(db, parentCollection, parentId, "comments"), commentWithUid);
  try {
    // Firestore is initialized without `ignoreUndefinedProperties`, so writing an
    // `undefined` value (e.g. videoId on a track comment, or trackId on a video
    // comment) THROWS "Unsupported field value: undefined" — the comment never
    // persists and appears to "vanish" after posting. Strip undefined fields so
    // the write always succeeds and satisfies isValidComment (which also forbids
    // a `videoId`/`trackId` key that isn't a string). (Stripped above, before the write.)
    
    // Notify parent owner (content owner gets COMMENT notification)
    const parentRef = doc(db, parentCollection, parentId);
    const parentSnap = await getDoc(parentRef);
    if (parentSnap.exists() && auth.currentUser) {
      const parentData = parentSnap.data();
      const ownerId = parentData.ownerId || parentData.authorId || parentData.uid;
      if (ownerId && ownerId !== auth.currentUser.uid) {
        createNotification({
          userId: ownerId,
          senderId: auth.currentUser.uid,
          senderName: auth.currentUser.displayName || 'Anonymous',
          senderPhoto: auth.currentUser.photoURL || '',
          type: 'COMMENT',
          title: 'New Comment',
          message: `${auth.currentUser.displayName} commented on your ${parentCollection === 'articles' ? 'article' : 'album'}`,
          link: parentCollection === 'articles' ? 'READ' : 'ALBUM',
          targetId: parentId
        });
      }
    }

    // Notify the author of the parent comment when this is a reply
    if (comment.parentId && auth.currentUser) {
      try {
        const parentCommentSnap = await getDoc(doc(db, parentCollection, parentId, 'comments', comment.parentId));
        if (parentCommentSnap.exists()) {
          const parentComment = parentCommentSnap.data();
          const replyTargetUid = parentComment.uid;
          if (replyTargetUid && replyTargetUid !== auth.currentUser.uid) {
            createNotification({
              userId: replyTargetUid,
              senderId: auth.currentUser.uid,
              senderName: auth.currentUser.displayName || 'Anonymous',
              senderPhoto: auth.currentUser.photoURL || '',
              type: 'COMMENT',
              title: 'New Reply',
              message: `${auth.currentUser.displayName} replied to your comment`,
              link: parentCollection === 'articles' ? 'READ' : 'ALBUM',
              targetId: parentId
            });
          }
        }
      } catch {}
    }
    
    // Also post to feed if it's a significant comment
    if (auth.currentUser && comment.text.length > 10) {
      await postToFeed({
        authorId: auth.currentUser.uid,
        authorName: auth.currentUser.displayName || 'User',
        authorPhoto: auth.currentUser.photoURL || '',
        type: 'COMMENT',
        content: `Commented on ${parentCollection === 'articles' ? 'an article' : 'an album'}: "${comment.text.substring(0, 50)}..."`,
        shareCount: 0
      });
    }

    // Update comment count (only some parents allow non-owners to bump it — best-effort).
    await updateDoc(parentRef, {
      commentsCount: increment(1)
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
};

export const loginWithGoogle = async (loginHint?: string): Promise<User | null> => {
  // Native (Capacitor) apps run inside a WebView, where Google refuses web-OAuth
  // popups (disallowed_useragent — "this browser or app may not be secure"). Use
  // the native Google Sign-In plugin to obtain a credential, then sign THAT into
  // the JS SDK so the rest of the app (which reads auth.currentUser) is unchanged.
  if ((window as any).Capacitor?.isNativePlatform?.()) {
    try {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      const res = await FirebaseAuthentication.signInWithGoogle();
      const idToken = res.credential?.idToken;
      if (!idToken) throw new Error('No idToken returned from native Google sign-in');
      const credential = GoogleAuthProvider.credential(idToken, (res.credential as any)?.accessToken);
      const result = await signInWithCredential(auth, credential);
      if (result.user) {
        try { await result.user.getIdToken(true); } catch { /* non-fatal */ }
        await syncUserProfile(result.user);
        return result.user;
      }
    } catch (error: any) {
      if (error?.code === 'auth/cancelled' || /cancel/i.test(error?.message || '')) return null;
      console.error('Native Google login failed:', error);
      void import('./errorReporting').then(m => m.reportLoginIssue({ provider: 'google-native', error, email: loginHint }));
      alert(`Google sign-in failed: ${error?.message || 'Unknown error'}. Please try again.`);
    }
    return null;
  }

  const provider = new GoogleAuthProvider();
  // Always force the account chooser (so a hot-switch never silently reuses the
  // currently-remembered Google session), and pre-select the target account when
  // switching to a known slot — this keeps each account siloed to the right user.
  provider.setCustomParameters(loginHint
    ? { prompt: 'select_account', login_hint: loginHint }
    : { prompt: 'select_account' });
  try {
    const result = await signInWithPopup(auth, provider);
    if (result.user) {
      // Mint a fresh token for the newly-active account immediately, so the very
      // next Storage/Firestore call is credentialed for THIS user, not the last one.
      try { await result.user.getIdToken(true); } catch { /* non-fatal */ }
      await syncUserProfile(result.user);
      return result.user;
    }
  } catch (error: any) {
    console.error("Google login failed:", error);
    void import('./errorReporting').then(m => m.reportLoginIssue({ provider: 'google', error, email: loginHint }));
    const errorCode = error?.code || "";
    if (errorCode === 'auth/operation-not-allowed') {
      alert("Google sign-in is not enabled. Go to Firebase Console → Authentication → Sign-in method and enable Google.");
    } else if (errorCode === 'auth/popup-blocked') {
      alert("Sign-in popup was blocked by your browser. Please allow popups for this site and try again.");
    } else if (errorCode === 'auth/cancelled-popup-request' || errorCode === 'auth/popup-closed-by-user') {
      // User closed the popup — no need to alert
    } else {
      alert(`Google sign-in failed: ${error.message || "Unknown error"}. Please try again.`);
    }
  }
  return null;
};

export const loginWithTwitter = async (): Promise<string | null> => {
  if ((window as any).Capacitor?.isNativePlatform?.()) {
    try {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      const res = await FirebaseAuthentication.signInWithTwitter();
      const credential = TwitterAuthProvider.credential(
        res.credential?.accessToken as string,
        (res.credential as any)?.secret as string,
      );
      const result = await signInWithCredential(auth, credential);
      if (result.user) {
        await syncUserProfile(result.user);
        const screenName = (res as any)?.additionalUserInfo?.username as string | undefined;
        if (screenName) {
          await updateDoc(doc(db, 'users', result.user.uid), { xHandle: screenName });
          return screenName;
        }
      }
      return null;
    } catch (error: any) {
      if (!/cancel/i.test(error?.message || '')) {
        console.error('Native Twitter login failed:', error);
        void import('./errorReporting').then(m => m.reportLoginIssue({ provider: 'twitter-native', error }));
        alert(`Twitter sign-in failed: ${error?.message || 'Unknown error'}.`);
      }
      return null;
    }
  }

  const provider = new TwitterAuthProvider();
  try {
    if (isWindowsApp()) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    const result = await signInWithPopup(auth, provider);
    if (result.user) {
      await syncUserProfile(result.user);
      const info = getAdditionalUserInfo(result);
      const screenName = info?.username as string | undefined;
      if (screenName) {
        await updateDoc(doc(db, 'users', result.user.uid), { xHandle: screenName });
        return screenName;
      }
    }
    return null;
  } catch (error: any) {
    console.error("Twitter login failed:", error);
    void import('./errorReporting').then(m => m.reportLoginIssue({ provider: 'twitter', error }));
    const errorCode = error?.code || "";
    if (errorCode === 'auth/operation-not-allowed') {
      alert("Twitter sign-in is not enabled in the Firebase Console. Please go to Authentication > Sign-in method and enable Twitter.");
    } else if (errorCode === 'auth/invalid-credential') {
      alert("Twitter Login Error: 'Invalid Credential'. This usually means the API Key or Secret entered in your Firebase Console is incorrect, or the Callback URL in your Twitter Developer App doesn't match Firebase's expectations. Please verify your Twitter App credentials and the OAuth redirect URL.");
    } else if (errorCode === 'auth/popup-blocked') {
      alert("Registration failed because the sign-in popup was blocked by your browser. Please allow popups for this site.");
    } else {
      alert(`Twitter sign-in failed: ${error.message || "Unknown error"}. Please check your connection or try Google sign-in.`);
    }
    return null;
  }
};

export const linkXAccount = async (): Promise<string | null> => {
  if (!auth.currentUser) return null;
  const provider = new TwitterAuthProvider();
  try {
    const result = await linkWithPopup(auth.currentUser, provider);
    const info = getAdditionalUserInfo(result);
    const screenName = info?.username as string | undefined;
    if (screenName) {
      await updateDoc(doc(db, 'users', auth.currentUser.uid), { xHandle: screenName });
      return screenName;
    }
    return null;
  } catch (error: any) {
    const code = error?.code || '';
    if (code === 'auth/provider-already-linked' || code === 'auth/credential-already-in-use') {
      return loginWithTwitter();
    }
    console.error('X account link failed:', error);
    return null;
  }
};

export const loginWithFacebook = async () => {
  if ((window as any).Capacitor?.isNativePlatform?.()) {
    try {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      const res = await FirebaseAuthentication.signInWithFacebook();
      const credential = FacebookAuthProvider.credential(res.credential?.accessToken as string);
      const result = await signInWithCredential(auth, credential);
      if (result.user) await syncUserProfile(result.user);
    } catch (error: any) {
      if (!/cancel/i.test(error?.message || '')) {
        console.error('Native Facebook login failed:', error);
        void import('./errorReporting').then(m => m.reportLoginIssue({ provider: 'facebook-native', error }));
        alert(`Facebook sign-in failed: ${error?.message || 'Unknown error'}.`);
      }
    }
    return;
  }

  const provider = new FacebookAuthProvider();
  try {
    if (isWindowsApp()) {
      await signInWithRedirect(auth, provider);
      return;
    }
    const result = await signInWithPopup(auth, provider);
    if (result.user) await syncUserProfile(result.user);
  } catch (error: any) {
    const code = error?.code || '';
    void import('./errorReporting').then(m => m.reportLoginIssue({ provider: 'facebook', error }));
    if (code === 'auth/account-exists-with-different-credential') {
      alert('An account already exists with this email. Sign in with your original method, then link Facebook from Account Settings.');
    } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
      alert(`Facebook sign-in failed: ${error.message || 'Unknown error'}`);
    }
  }
};

export const loginWithMicrosoft = async () => {
  if ((window as any).Capacitor?.isNativePlatform?.()) {
    try {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      const res = await FirebaseAuthentication.signInWithMicrosoft();
      const oauth = new OAuthProvider('microsoft.com');
      const credential = oauth.credential({
        idToken: res.credential?.idToken,
        accessToken: res.credential?.accessToken,
      });
      const result = await signInWithCredential(auth, credential);
      if (result.user) await syncUserProfile(result.user);
    } catch (error: any) {
      if (!/cancel/i.test(error?.message || '')) {
        console.error('Native Microsoft login failed:', error);
        void import('./errorReporting').then(m => m.reportLoginIssue({ provider: 'microsoft-native', error }));
        alert(`Microsoft sign-in failed: ${error?.message || 'Unknown error'}.`);
      }
    }
    return;
  }

  const provider = new OAuthProvider('microsoft.com');
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    if (isWindowsApp()) {
      await signInWithRedirect(auth, provider);
      return;
    }
    const result = await signInWithPopup(auth, provider);
    if (result.user) await syncUserProfile(result.user);
  } catch (error: any) {
    const code = error?.code || '';
    void import('./errorReporting').then(m => m.reportLoginIssue({ provider: 'microsoft', error }));
    if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
      alert(`Microsoft sign-in failed: ${error.message || 'Unknown error'}`);
    }
  }
};

// ── “Which way did I sign up?” ──────────────────────────────────────────
// Email & password only works for accounts CREATED with a password. Someone who joined with
// Google/Facebook/Microsoft/X has no password at all, and Firebase's email-enumeration
// protection (on for this project) collapses that case into the same auth/invalid-credential
// as a simple typo — which is how a Google user ended up staring at “Invalid email or
// password.” with no way to find out why. /api/auth-methods/lookup asks the server (admin
// credentials, not subject to enumeration protection) which providers the address really has.

// Anti-enumeration (2026-10-08): the server answers EVERY address with the same shape and only
// fills `labels` for an account that has NO password and signs in with a social provider. A
// missing address, a password account and a server error are indistinguishable, so this can
// never be used to test whether an email is registered. Copy below matches: "if an account
// exists…", never "no account found".
export type EmailAuthMethods = {
  providers: string[];   // raw providerIds of a social-only account, e.g. ['google.com']; else []
  hasPassword: boolean;  // always false in the hardened shape (kept for type compatibility)
  labels: string[];      // human names of those providers, e.g. ['Google']; else []
};

const UNKNOWN_METHODS: EmailAuthMethods = { providers: [], hasPassword: false, labels: [] };

/** Provider label ← providerId, for messages the client builds itself. */
export const PROVIDER_LABEL: Record<string, string> = {
  'google.com': 'Google',
  'facebook.com': 'Facebook',
  'microsoft.com': 'Microsoft',
  'twitter.com': 'X (Twitter)',
  'apple.com': 'Apple',
  'github.com': 'GitHub',
};

export const fetchEmailAuthMethods = async (email: string): Promise<EmailAuthMethods> => {
  const addr = (email || '').trim().toLowerCase();
  if (!addr) return UNKNOWN_METHODS;
  try {
    const res = await fetch('/api/auth-methods/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: addr }),
    });
    if (!res.ok) return UNKNOWN_METHODS;
    const d = await res.json();
    return {
      providers: Array.isArray(d.providers) ? d.providers : [],
      hasPassword: !!d.hasPassword,
      labels: Array.isArray(d.labels) ? d.labels : [],
    };
  } catch {
    return UNKNOWN_METHODS;
  }
};

const listNames = (names: string[]) =>
  names.length <= 1 ? (names[0] || '') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;

/**
 * Thrown when an address exists but has no password — the caller (a sign-in form) can read
 * `.providers` / `.labels` off it and offer the right button instead of just printing text.
 */
export class WrongProviderError extends Error {
  providers: string[];
  labels: string[];
  constructor(labels: string[], providers: string[], verb: 'sign in' | 'reset') {
    super(
      verb === 'reset'
        ? `There’s no password on this account to reset — you joined with ${listNames(labels)}. Use the ${listNames(labels)} button to sign in.`
        : `This account signs in with ${listNames(labels)}, not a password. Use the ${listNames(labels)} button instead.`
    );
    this.name = 'WrongProviderError';
    this.providers = providers;
    this.labels = labels;
  }
}

export const loginWithEmail = async (email: string, password: string) => {
  try {
    const result = await signInWithEmailAndPassword(auth, email, password);
    if (result.user) await syncUserProfile(result.user);
    return result.user;
  } catch (error: any) {
    const code = error?.code || '';
    if (code === 'auth/user-not-found' || code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      // Before calling it a typo, find out whether this address even HAS a password. That is
      // the difference between “check your password” and “you signed up with Google”.
      const m = await fetchEmailAuthMethods(email);
      if (!m.hasPassword && m.labels.length) throw new WrongProviderError(m.labels, m.providers, 'sign in');
      if (m.hasPassword) throw new Error('That password doesn\u2019t match this account. Try again, or use “Forgot password?”.');
      throw new Error('That email and password don’t match. Check for typos or use “Forgot password?”. If you originally joined with Google, Facebook, Microsoft or X, use that button instead.');
    }
    // Everything past this point is a system/config/network problem (not a user typo) — worth alerting on.
    void import('./errorReporting').then(m => m.reportLoginIssue({ provider: 'email', error, email }));
    if (code === 'auth/too-many-requests') {
      throw new Error('Too many attempts. Please try again later.');
    }
    throw new Error(error.message || 'Sign-in failed.');
  }
};

export const registerWithEmail = async (email: string, password: string, displayName: string) => {
  // Anti-bot pre-check (services/signupClient): rejects disposable inboxes with friendly copy;
  // never blocks on network/server trouble. Thrown errors carry user-facing text.
  const { preSignupCheck, afterEmailSignup } = await import('./signupClient');
  await preSignupCheck(email);
  try {
    const result = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(result.user, { displayName });
    await syncUserProfile(result.user);
    afterEmailSignup(result.user); // fire-and-forget verification email + gentle nudge
    return result.user;
  } catch (error: any) {
    const code = error?.code || '';
    if (code === 'auth/email-already-in-use') {
      // Name the provider they already have, so “already registered” isn't a dead end.
      const m = await fetchEmailAuthMethods(email);
      if (!m.hasPassword && m.labels.length) throw new WrongProviderError(m.labels, m.providers, 'sign in');
      throw new Error('This email is already registered. Try signing in instead.');
    } else if (code === 'auth/weak-password') {
      throw new Error('Password must be at least 6 characters.');
    }
    throw new Error(error.message || 'Registration failed.');
  }
};

/**
 * Send a password-reset mail. Firebase resolves this successfully even for an address with no
 * password account, so on its own it leaves people waiting for mail that never arrives — we
 * check the account's real providers first and say so out loud.
 */
export const sendPasswordReset = async (email: string) => {
  const addr = (email || '').trim();
  const m = await fetchEmailAuthMethods(addr);
  if (!m.hasPassword && m.labels.length) throw new WrongProviderError(m.labels, m.providers, 'reset');
  // Otherwise send. If a password account exists the mail arrives; if not, nothing is sent and we
  // deliberately don't say so (no account enumeration). UI copy reads "If an account exists…".
  try {
    await sendPasswordResetEmail(auth, addr);
  } catch (error: any) {
    const code = error?.code || '';
    if (code === 'auth/user-not-found') return; // same outcome as success: never confirm (non-)existence
    if (code === 'auth/invalid-email') throw new Error('That doesn\u2019t look like a valid email address.');
    if (code === 'auth/too-many-requests') throw new Error('Too many reset requests. Please wait a few minutes and try again.');
    // A misconfigured action URL / authorised-domain list is a platform problem, not a user
    // one: it silently breaks reset for EVERY email signup, so it gets reported.
    void import('./errorReporting').then(r => r.reportLoginIssue({ provider: 'email-reset', error, email: addr }));
    if (code === 'auth/unauthorized-continue-uri' || code === 'auth/missing-android-pkg-name' || code === 'auth/invalid-continue-uri') {
      throw new Error('We couldn\u2019t send the reset email because of a configuration problem on our side. We\u2019ve been notified — please try a social sign-in for now.');
    }
    throw new Error(error?.message || 'Could not send the reset email. Please try again.');
  }
};

export const linkAuthProvider = async (providerName: 'GOOGLE' | 'TWITTER' | 'FACEBOOK' | 'MICROSOFT') => {
  if (!auth.currentUser) throw new Error('Not signed in');
  let provider;
  if (providerName === 'GOOGLE') provider = new GoogleAuthProvider();
  else if (providerName === 'TWITTER') provider = new TwitterAuthProvider();
  else if (providerName === 'FACEBOOK') provider = new FacebookAuthProvider();
  else provider = new OAuthProvider('microsoft.com');
  try {
    await linkWithPopup(auth.currentUser, provider);
  } catch (error: any) {
    const code = error?.code || '';
    if (code === 'auth/credential-already-in-use') {
      throw new Error('This account is already linked to a different Plajah user.');
    } else if (code === 'auth/provider-already-linked') {
      throw new Error('This provider is already linked to your account.');
    }
    throw error;
  }
};

export const logout = async () => {
  try {
    // Detach this device's push token from the user first, so after sign-out they
    // stop receiving pushes on a device that may now be used by someone else.
    const uid = auth.currentUser?.uid;
    if (uid && _thisDeviceToken) {
      await setDoc(privateProfileRef(uid), { fcmTokens: arrayRemove(_thisDeviceToken) }, { merge: true }).catch(() => {});
    }
    await runBeforeSignOut(); // open editors save, and queued cloud copies get their chance to land
    markSigningOut(true);
    await signOut(auth);
    // Drop every per-user cache. These reset helpers all existed but NOTHING called them, so on
    // an account switch the next user inherited the previous one's taste vector, play-count
    // cache and metrics session — which on a shared device means one person's "% Match" scored
    // against another person's viewing. Imported lazily so this module keeps no load-time
    // dependency on the services that import IT.
    await Promise.all([
      import('./tasteService').then(m => m.resetTasteCaches()).catch(() => {}),
      import('./videoTasteService').then(m => m.resetVideoTasteCaches()).catch(() => {}),
      import('./publicStats').then(m => m.resetPublicStatsCache()).catch(() => {}),
      import('./contentMetrics').then(m => m.resetMetricsSession()).catch(() => {}),
    ]);
    finishSignOut();
  } catch (error) {
    markSigningOut(false);
    console.error("Logout failed:", error);
  }
};

export const onAuthUpdate = (callback: (user: User | null) => void) => {
  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      await syncUserProfile(user);
    }
    callback(user);
  });
};

export const publishLiveFeed = async (feed: Partial<LiveFeed> & { title: string, url: string }) => {
  if (!auth.currentUser) throw new Error("Must be signed in to publish a live feed.");
  const path = 'live_feeds';
  try {
    const feedData = removeUndefined({
      ...feed,
      ownerId: auth.currentUser!.uid,
      ownerName: auth.currentUser.displayName || 'Artist',
      ownerPhoto: auth.currentUser.photoURL || '',
      timestamp: serverTimestamp(),
      status: feed.status || 'LIVE',
      isPublic: feed.isPublic ?? true,
      price: feed.price || 0,
      sanctuaryOnly: feed.sanctuaryOnly || false,
      genre: feed.genre || '',
      subject: feed.subject || '',
      brandId: feed.brandId || ''
    });
    return await addDoc(collection(db, path), feedData);
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchAllLiveFeeds = (callback: (feeds: LiveFeed[]) => void) => {
  const path = 'live_feeds';
  // Older permanent channels must not be evicted by new broadcasts.
  const q = query(collection(db, path));
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(d => ({
      id: d.id,
      ...d.data(),
      timestamp: safeToMillis(d.data().timestamp)
    } as LiveFeed)).sort((a, b) => Number(b.timestamp) - Number(a.timestamp)));
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, path);
  });
};

/**
 * Live feeds, once.
 *
 * `fetchAllLiveFeeds` is a subscription, which is right for a guide that has to stay current and
 * wrong for anything that needs one answer and then stops — the numbering admin, and the
 * migration that has to see every account before it assigns anything.
 */
export const fetchLiveFeedsOnce = async (max = 200): Promise<LiveFeed[]> => {
  try {
    const snap = await getDocs(query(collection(db, 'live_feeds'), orderBy('timestamp', 'desc'), limit(max)));
    return snap.docs.map(d => ({
      id: d.id, ...d.data(), timestamp: safeToMillis(d.data().timestamp),
    } as LiveFeed));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'live_feeds');
    return [];
  }
};

export const updateLiveFeed = async (id: string, updates: Partial<LiveFeed>) => {
  const path = `live_feeds/${id}`;
  try {
    await updateDoc(doc(db, 'live_feeds', id), removeUndefined(updates));
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const deleteLiveFeed = async (id: string) => {
  const path = `live_feeds/${id}`;
  try {
    await deleteDoc(doc(db, 'live_feeds', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

// --- Stream Archives (rewatch / VOD after live ends) ---

export const saveStreamArchive = async (archive: Omit<StreamArchive, 'id'>): Promise<string | null> => {
  try {
    const ref = await addDoc(collection(db, 'stream_archives'), {
      ...archive,
      endedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, 'stream_archives');
    return null;
  }
};

export const fetchStreamArchives = async (limitCount = 24): Promise<StreamArchive[]> => {
  try {
    const q = query(collection(db, 'stream_archives'), orderBy('endedAt', 'desc'), limit(limitCount));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data(), endedAt: safeToMillis(d.data().endedAt), startedAt: d.data().startedAt || 0 } as StreamArchive));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'stream_archives');
    return [];
  }
};

export const fetchUserStreamArchives = async (userId: string): Promise<StreamArchive[]> => {
  try {
    const q = query(collection(db, 'stream_archives'), where('ownerId', '==', userId), orderBy('endedAt', 'desc'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data(), endedAt: safeToMillis(d.data().endedAt), startedAt: d.data().startedAt || 0 } as StreamArchive));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'stream_archives');
    return [];
  }
};

// --- Social Features ---

export type FollowResult = 'followed' | 'requested' | 'already' | 'blocked' | 'rate' | 'none';

/**
 * Follow `targetUserId`. The follow doc and both counters are written in ONE transaction and the
 * existing doc is checked first, so double-clicks / retries / two tabs can never double-count.
 * Private accounts (SAFETY's followNeedsApproval) get a follow REQUEST instead of a follow.
 * Rules: others may bump the target's followerCount by exactly 1; the follower owns followingCount.
 */
export const followUser = async (targetUserId: string, opts: { bypassRateLimit?: boolean } = {}): Promise<FollowResult> => {
  const me = auth.currentUser;
  if (!me || !targetUserId || me.uid === targetUserId) return 'none';
  const path = 'follows';
  try {
    // client-side anti-spam throttle (services/socialRateLimit); onboarding's small seed batch bypasses the per-click cooldown
    if (!opts.bypassRateLimit) {
      const created = Date.parse(me.metadata?.creationTime || '');
      if (!tryConsume(me.uid, 'follow', Number.isNaN(created) ? null : created).ok) return 'rate';
    }
    if (await followNeedsApproval(targetUserId)) {
      const status = await requestFollow(targetUserId);
      if (status === 'blocked') return 'blocked';
      if (status === 'rate_limited') return 'rate';
      return 'requested';
    }
    const followRef = doc(db, path, `${me.uid}_${targetUserId}`);
    const created = await runTransaction(db, async (tx) => {
      const existing = await tx.get(followRef);
      if (existing.exists()) return false;
      tx.set(followRef, {
        followerId: me.uid,
        followingId: targetUserId,
        timestamp: serverTimestamp(),
      });
      tx.update(doc(db, 'users', targetUserId), { followerCount: increment(1) });
      tx.update(doc(db, 'users', me.uid), { followingCount: increment(1) });
      return true;
    });
    if (!created) return 'already';

    // Notify target user
    createNotification({
      userId: targetUserId,
      senderId: me.uid,
      senderName: me.displayName || 'Anonymous',
      senderPhoto: me.photoURL || '',
      type: 'FOLLOW',
      title: 'New Follower',
      message: `${me.displayName || 'Someone'} is now following you`,
      link: 'USER_PROFILE',
      targetId: me.uid
    });
    return 'followed';
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
    return 'none';
  }
};

/** Unfollow in one transaction; a no-op when the follow doc is already gone (no count drift). */
export const unfollowUser = async (targetUserId: string): Promise<void> => {
  if (!auth.currentUser || !targetUserId) return;
  const meUid = auth.currentUser.uid;
  const path = 'follows';
  try {
    const followRef = doc(db, path, `${meUid}_${targetUserId}`);
    const targetRef = doc(db, 'users', targetUserId);
    const meRef = doc(db, 'users', meUid);
    await runTransaction(db, async (tx) => {
      const [existing, targetSnap, meSnap] = await Promise.all([tx.get(followRef), tx.get(targetRef), tx.get(meRef)]);
      if (!existing.exists()) return;
      tx.delete(followRef);
      // rules require the follower-count change to be exactly 1, so skip when already 0
      if (targetSnap.exists() && (targetSnap.data().followerCount || 0) > 0) tx.update(targetRef, { followerCount: increment(-1) });
      if (meSnap.exists() && (meSnap.data().followingCount || 0) > 0) tx.update(meRef, { followingCount: increment(-1) });
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const isFollowing = async (targetUserId: string): Promise<boolean> => {
  if (!auth.currentUser) return false;
  const followId = `${auth.currentUser.uid}_${targetUserId}`;
  const d = await getDoc(doc(db, 'follows', followId));
  return d.exists();
};

// --- Subscription bell (per-follow notify level) ---
// A follow with no notifyLevel behaves as 'ALL' so existing subscriptions keep working.

/** Set how loudly a followed creator may notify the caller. No-op if not following. */
export const setNotifyLevel = async (targetUserId: string, level: NotifyLevel): Promise<void> => {
  if (!auth.currentUser) return;
  const path = 'follows';
  const followId = `${auth.currentUser.uid}_${targetUserId}`;
  try {
    await setDoc(doc(db, path, followId), { notifyLevel: level }, { merge: true });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

/** Read the caller's bell setting for a creator. Defaults to 'ALL'. */
export const getNotifyLevel = async (targetUserId: string): Promise<NotifyLevel> => {
  if (!auth.currentUser) return 'NONE';
  const followId = `${auth.currentUser.uid}_${targetUserId}`;
  try {
    const d = await getDoc(doc(db, 'follows', followId));
    if (!d.exists()) return 'NONE';
    return ((d.data() as any)?.notifyLevel as NotifyLevel) || 'ALL';
  } catch {
    return 'ALL';
  }
};

/**
 * Followers of `userId` paired with their bell level (missing === 'ALL').
 * Used by notifyFollowers to honour the bell without a second read per follower.
 */
export const fetchFollowersWithNotifyLevel = async (
  userId: string,
): Promise<{ followerId: string; notifyLevel: NotifyLevel }[]> => {
  const path = 'follows';
  try {
    const snapshot = await getDocs(query(collection(db, path), where('followingId', '==', userId)));
    return snapshot.docs.map(d => {
      const data = d.data() as any;
      return { followerId: data.followerId as string, notifyLevel: (data.notifyLevel as NotifyLevel) || 'ALL' };
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

// --- PUSH NOTIFICATIONS ---
// The FCM token for THIS device (web or native), remembered so sign-out can detach it
// from the user — otherwise a signed-out user keeps getting pushes on a shared device.
let _thisDeviceToken: string | null = null;

export const saveFcmToken = async (uid: string, token: string): Promise<void> => {
  _thisDeviceToken = token;
  try {
    // Multi-device set: web + every native install a user has. Private, so nobody can harvest push tokens.
    await setDoc(privateProfileRef(uid), { fcmTokens: arrayUnion(token) }, { merge: true });
  } catch {
    // Non-critical
  }
};

// Maps each notification type to a user-facing preference category + Android channel id.
const PUSH_CATEGORY: Record<string, 'messages' | 'social' | 'content' | 'system'> = {
  MESSAGE: 'messages',
  COMMENT: 'social', LIKE: 'social', FOLLOW: 'social', HELLO: 'social',
  CONTENT: 'content',
  SYSTEM: 'system',
};

interface PushMeta {
  link?: string; type?: string; targetId?: string;
  senderId?: string; senderName?: string; senderPhoto?: string;
  notificationId?: string;
  /** Chat @mention: the server lets it through a muted room. */
  mention?: boolean;
}

const sendPushToUser = async (uid: string, title: string, body: string, meta: PushMeta = {}): Promise<void> => {
  try {
    // One server call per notification: the server reads the recipient's prefs, devices and
    // verified email itself, stamps the real sender, and decides push + email independently
    // (email = unread-message delay / daily digest). The client never reads another user's tokens.
    const category = PUSH_CATEGORY[meta.type || 'SYSTEM'] || 'system';
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    if (!idToken) return;
    await fetch('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({
        toUid: uid, title, body,
        link: meta.link,
        channelId: category,
        // Forwarded in the FCM data payload so a native tap can deep-link exactly
        // like an in-app tap (handleNotificationNavigate reads link + targetId + type).
        targetId: meta.targetId, type: meta.type,
        senderName: meta.senderName, senderPhoto: meta.senderPhoto,
        // Lets the email worker skip messages you already read in-app.
        notificationId: meta.notificationId,
        threadId: meta.type === 'MESSAGE' ? meta.targetId : undefined,
        mention: meta.mention === true || undefined,
      }),
    });
  } catch {
    // Non-critical — push failures must never break the main flow
  }
};

/** Removes a device token on sign-out so a shared device stops receiving the prior user's pushes. */
export const removeFcmToken = async (uid: string, token: string): Promise<void> => {
  try {
    await setDoc(privateProfileRef(uid), { fcmTokens: arrayRemove(token) }, { merge: true });
  } catch {
    // Non-critical
  }
};

/** Reads a user's saved notification preferences (empty object = all defaults / enabled). */
export const getNotificationPrefs = async (uid: string): Promise<Record<string, boolean>> => {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return (snap.data()?.notificationPrefs || {}) as Record<string, boolean>;
  } catch {
    return {};
  }
};

/**
 * Sends a test push to the signed-in user's own devices (every registered token).
 * Bypasses preference gating so a test always fires. Returns how many were accepted
 * by FCM and how many devices are registered — sent:0/total:0 means no device has
 * registered a token yet (install the app + allow notifications on that device first).
 */
export const sendTestPush = async (): Promise<{ sent: number; total: number }> => {
  const uid = auth.currentUser?.uid;
  if (!uid) return { sent: 0, total: 0 };
  try {
    const tokens = deviceTokens(await readPrivateProfile(uid));
    if (!tokens.length) return { sent: 0, total: 0 };
    const idToken = await auth.currentUser!.getIdToken();
    const res = await fetch('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({
        self: true,
        title: 'Plajah',
        body: '🔔 Test notification — your push notifications are working!',
        link: 'FEED',
        channelId: 'system',
        type: 'SYSTEM',
        senderName: 'Plajah',
      }),
    });
    const json = await res.json().catch(() => null) as { sent?: number } | null;
    return { sent: json?.sent ?? 0, total: tokens.length };
  } catch {
    return { sent: 0, total: 0 };
  }
};

/**
 * Admin: broadcast a push to a single user (mode:'user' + uid) or to ALL users
 * (mode:'all'). Server verifies the caller's Firebase ID token + admin role before
 * fanning out. Returns delivery counts, or { error } on failure.
 */
export const sendAdminBroadcast = async (
  payload: { mode: 'user' | 'all'; uid?: string; title: string; body: string; link?: string;
    channels?: { push?: boolean; inApp?: boolean; email?: boolean } }
): Promise<{ sent: number; total: number; recipients: number; devices: number; inAppQueued?: number; emailQueued?: number } | { error: string }> => {
  if (!auth.currentUser) return { error: 'Not signed in' };
  try {
    const token = await auth.currentUser.getIdToken();
    const res = await fetch('/api/push/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) return { error: json?.error || `Request failed (HTTP ${res.status})` };
    return json;
  } catch (e: any) {
    return { error: e?.message || 'Request failed' };
  }
};

/** Persists a user's notification preferences (master + per-category push toggles). */
export const updateNotificationPrefs = async (uid: string, prefs: Record<string, boolean>): Promise<void> => {
  try {
    await updateDoc(doc(db, 'users', uid), { notificationPrefs: prefs });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${uid}`);
  }
};

// --- NOTIFICATIONS ---
export const fetchNotifications = (uid: string, callback: (notifications: AppNotification[]) => void) => {
  const path = 'notifications';
  // Newest 50 (needs the userId+timestamp desc index). Without orderBy, limit(50) returned an arbitrary 50
  // (doc-id order), so new notifications could be missing from the bell. Falls back to the old query until
  // the index is deployed; the result is always sorted newest-first client-side.
  const ordered = query(collection(db, path), where('userId', '==', uid), orderBy('timestamp', 'desc'), limit(50));
  const legacy = query(collection(db, path), where('userId', '==', uid), limit(50));
  return snapshotWithIndexFallback(ordered, legacy, (snapshot) => {
    callback(snapshot.docs.map(d => ({
      id: d.id,
      ...d.data(),
      timestamp: safeToMillis(d.data().timestamp)
    } as AppNotification)).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)));
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, path);
  }, 'notifications');
};

/** `opts.mention` lets a chat @mention through a muted room's push (see chatCore.shouldPushChatMessage). */
export const createNotification = async (notif: Omit<AppNotification, 'id' | 'timestamp' | 'isRead'>, opts: { mention?: boolean } = {}) => {
  const path = 'notifications';
  try {
    const data = removeUndefined({
      ...notif,
      isRead: false,
      timestamp: serverTimestamp()
    });
    const docRef = await addDoc(collection(db, path), data);
    // Fire push in background — never await, never block the main flow. Pass the full
    // meta so native taps deep-link and per-category preferences are honored.
    sendPushToUser(notif.userId, notif.title, notif.message, {
      link: notif.link, type: notif.type, targetId: notif.targetId, notificationId: docRef.id,
      senderId: notif.senderId, senderName: notif.senderName, senderPhoto: notif.senderPhoto,
      mention: opts.mention,
    }).catch(() => {});
    return docRef.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const markNotificationAsRead = async (notifId: string) => {
  const path = `notifications/${notifId}`;
  try {
    await updateDoc(doc(db, 'notifications', notifId), { isRead: true });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

/** Sends the one-time welcome package as a SYSTEM message to the user's private system inbox room. */
export const sendSystemWelcomeDM = async (uid: string, displayName: string): Promise<void> => {
  const roomId = `system_inbox_${uid}`;
  try {
    // Upsert the system inbox room
    await setDoc(doc(db, 'chat_rooms', roomId), {
      id: roomId,
      type: 'SYSTEM_INBOX',
      name: 'Plajah',
      participants: [uid],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }, { merge: true });

    const body = `Dear ${displayName?.split(' ')[0] || 'traveller'},

Welcome aboard. This is a one-way ticket to your own potential — and you're one of the first to hold one. 🎫

You made it in early, which means some gates are wide open and boarding, and some are still being built (signposted on purpose, so you can see where we're headed). It's a big terminal — you don't have to see all of it today. Walk to the one gate that's useful to you now; the rest reveals itself as you go.

Your ticket already reaches ten places: Chora (music), Reello (video), Cinema (film & TV), Lorea (books & comics), Plajah Labs, Academia, Business, Backstage, Live & Rooms, and Aria — one companion across all of it.

Two promises for the road: you keep up to 100% of what you make — 0% commerce fee with Plajah+, a flat 5% without — and every sale settles straight to your own account. We never hold your money. Your work and your audience are yours: portable, DRM-free.

We build in the open, with you. If Plajah helps you grow, tell us. If it hasn't yet, tell us that too.

Safe travels,
Love, Plajah ✈`;

    await addDoc(collection(db, 'chat_rooms', roomId, 'messages'), {
      senderId: 'plajah_system',
      senderName: 'Plajah',
      senderPhoto: 'https://plajah.com/icons/icon-192.png',
      text: body,
      type: 'SYSTEM',
      timestamp: Date.now(),
    });
  } catch (e) {
    console.warn('[Welcome DM]', e);
  }
};

export const notifyFollowers = async (
  senderId: string,
  type: AppNotification['type'],
  title: string,
  message: string,
  link?: string,
  targetId?: string,
  /** Mark this as a "highlight" (new upload / going live) so HIGHLIGHTS-bell followers get it. */
  opts?: { highlight?: boolean },
) => {
  try {
    const withLevels = await fetchFollowersWithNotifyLevel(senderId);
    const senderProfile = await fetchUserProfile(senderId);
    // Bell semantics: NONE never; HIGHLIGHTS only for highlight-flagged events; ALL always.
    const followers = withLevels
      .filter(f => f.notifyLevel !== 'NONE' && (f.notifyLevel !== 'HIGHLIGHTS' || !!opts?.highlight))
      .map(f => f.followerId);
    if (!senderProfile || followers.length === 0) return;

    const promises = followers.map(followerId =>
      createNotification({
        userId: followerId,
        senderId,
        senderName: senderProfile.displayName,
        senderPhoto: senderProfile.photoURL,
        type,
        title,
        message,
        link,
        targetId,
      })
    );
    await Promise.all(promises);
  } catch (e) {
    console.error("Failed to notify followers:", e);
  }
};

export const fetchFollowers = async (userId: string): Promise<string[]> => {
  const path = 'follows';
  const q = query(collection(db, path), where('followingId', '==', userId));
  try {
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => d.data().followerId);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchFollowing = async (userId: string): Promise<string[]> => {
  const path = 'follows';
  const q = query(collection(db, path), where('followerId', '==', userId));
  try {
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => d.data().followingId);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

// --- PHOTOS & ALBUMS ---

export const uploadPhoto = async (
  file: File,
  metadata: Partial<Photo>,
  opts?: import('./photos/photoService').UploadPhotoOpts,
) => {
  try {
    const { uploadLibraryPhoto } = await import('./photos/photoService');
    return await uploadLibraryPhoto(file, metadata, opts);
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, 'photos');
  }
};

export const uploadWorldPhoto = async (
  file: File,
  worldId: string,
  opts: { title?: string; description?: string; addToLibrary?: boolean }
): Promise<Photo | undefined> => {
  if (!auth.currentUser) return;
  const id = `photo_${Date.now()}`;
  try {
    // Store under worlds/{worldId}/images in Firebase Storage so assets are world-scoped
    const storagePath = `worlds/${worldId}/images/${id}`;
    const url = await uploadFile(storagePath, file);
    const newPhoto: Photo = {
      id,
      url,
      ownerId: auth.currentUser!.uid,
      timestamp: Date.now(),
      isPublic: false,
      isGalleryEligible: false,
      mediaType: file.type.startsWith('video/') ? 'VIDEO' : 'PHOTO',
      title: opts.title || file.name,
      description: opts.description || '',
      likesCount: 0,
      favorites: [],
      worldId,
      addedToLibrary: opts.addToLibrary ?? false,
    };
    await setDoc(doc(db, 'photos', id), newPhoto);
    return newPhoto;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `photos/${id}`);
  }
};

export const fetchWorldPhotos = async (worldId: string): Promise<Photo[]> => {
  try {
    const q = query(
      collection(db, 'photos'),
      where('worldId', '==', worldId),
      orderBy('timestamp', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...(d.data() as Photo) }))
      .filter(p => !p.deletedAt);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'photos');
    return [];
  }
};

export const fetchUserWorldPhotos = async (uid: string): Promise<Photo[]> => {
  try {
    const q = query(collection(db, 'photos'), where('ownerId', '==', uid), orderBy('timestamp', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as Photo).filter(p => !!p.worldId);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'photos');
    return [];
  }
};

export const createPhotoAlbum = async (album: Partial<PhotoAlbum>) => {
  if (!auth.currentUser) return;
  const id = `album_${Date.now()}`;
  const path = `photo_albums/${id}`;
  const newAlbum: PhotoAlbum = {
    id,
    ownerId: auth.currentUser!.uid,
    title: album.title || 'Untitled Album',
    description: album.description || '',
    photoIds: album.photoIds || [],
    isPublic: album.isPublic ?? false,
    timestamp: Date.now(),
    order: album.order || []
  };
  try {
    await setDoc(doc(db, 'photo_albums', id), newAlbum);
    return newAlbum;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchGlobalPhotos = async (onlyGallery = false): Promise<Photo[]> => {
  const path = 'photos';
  try {
    let q = query(
      collection(db, 'photos'),
      where('isPublic', '==', true),
      orderBy('timestamp', 'desc'),
      limit(100)
    );
    if (onlyGallery) {
      q = query(
        collection(db, 'photos'),
        where('isPublic', '==', true),
        where('isGalleryEligible', '==', true),
        orderBy('timestamp', 'desc'),
        limit(50)
      );
    }
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...(d.data() as Photo) }))
      .filter(p => !p.deletedAt);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchUserPhotos = async (uid: string): Promise<Photo[]> => {
  const path = 'photos';
  try {
    const q = query(
      collection(db, 'photos'),
      where('ownerId', '==', uid),
      orderBy('timestamp', 'desc')
    );
    const snap = await getDocs(q);
    // Fall back to the doc id when the stored payload doesn't carry one — otherwise the
    // Content Manager would key photo assets on `undefined` and edits would target nothing.
    return snap.docs.map(d => ({ id: d.id, ...(d.data() as Photo) }));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

/** Edit a photo's own fields (title / description / visibility) from the Content Manager. */
export const updatePhoto = async (photoId: string, updates: Partial<Photo>) => {
  const path = `photos/${photoId}`;
  try {
    await updateDoc(doc(db, 'photos', photoId), removeUndefined(updates));
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const deletePhoto = async (photoId: string, photo?: Pick<Photo, 'url' | 'thumbUrl' | 'originalUrl'>) => {
  const path = `photos/${photoId}`;
  try {
    const { permanentlyDeletePhotos } = await import('./photos/photoService');
    await permanentlyDeletePhotos([photoId], photo ? [photo as Photo] : []);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const bulkDeletePhotos = async (photoIds: string[], photos?: Photo[]) => {
  try {
    const { permanentlyDeletePhotos } = await import('./photos/photoService');
    await permanentlyDeletePhotos(photoIds, photos);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, 'photos/bulk');
  }
};

export const addPhotosToAlbum = async (albumId: string, photoIds: string[]) => {
  const path = `photo_albums/${albumId}`;
  try {
    const { addPhotosToLibraryAlbum } = await import('./photos/photoService');
    await addPhotosToLibraryAlbum(albumId, photoIds);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const favoritePhoto = async (photoId: string, isFavoriting: boolean) => {
  if (!auth.currentUser) return;
  const path = `photos/${photoId}`;
  try {
    const photoRef = doc(db, 'photos', photoId);
    await updateDoc(photoRef, {
      favorites: isFavoriting ? arrayUnion(auth.currentUser.uid) : arrayRemove(auth.currentUser.uid),
      likesCount: increment(isFavoriting ? 1 : -1)
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

// --- EVENT PHOTO POOLS ---

export const createEventPhotoPool = async (pool: Partial<EventPhotoPool>) => {
  if (!auth.currentUser) return;
  const id = `pool_${Date.now()}`;
  const path = `event_photo_pools/${id}`;
  const newPool: EventPhotoPool = {
    id,
    eventId: pool.eventId || '',
    ownerId: auth.currentUser!.uid,
    title: pool.title || 'Event Photo Pool',
    description: pool.description || '',
    mediaIds: [],
    qrCodeUrl: `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${window.location.origin}/pool/${id}`,
    inviteLink: `${window.location.origin}/pool/${id}`,
    timestamp: Date.now()
  };
  try {
    await setDoc(doc(db, 'event_photo_pools', id), newPool);
    // If linked to a PPV event, update the event
    if (pool.eventId) {
      await updateDoc(doc(db, 'ppv_events', pool.eventId), { photoPoolId: id });
    }
    return newPool;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchEventPhotoPool = async (poolId: string): Promise<EventPhotoPool | null> => {
  const path = `event_photo_pools/${poolId}`;
  try {
    const d = await getDoc(doc(db, 'event_photo_pools', poolId));
    return d.exists() ? d.data() as EventPhotoPool : null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
    return null;
  }
};

export const subscribeToPhotoPool = (poolId: string, callback: (media: Photo[]) => void) => {
  const path = 'photos';
  const q = query(
    collection(db, 'photos'),
    where('albumId', '==', poolId), // We use albumId as the poolId for photos in a pool
    orderBy('timestamp', 'desc')
  );
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(d => d.data() as Photo));
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, path);
  });
};

export const subscribeToUserProfile = (
  uid: string,
  callback: (profile: UserProfile | null) => void
): (() => void) => {
  return listenMergedProfile(uid, (data) => callback(data as UserProfile | null), () => callback(null));
};

export const listenToUserProfile = (uid: string, callback: (profile: UserProfile | null) => void): (() => void) => {
  return listenMergedProfile(uid, (data) => callback(data as UserProfile | null));
};

/** Live profile for the profile page. Unlike a one-shot getDoc it can't strand the page: the
 *  listener delivers as soon as the connection recovers. `onMissing` fires only when the SERVER
 *  confirms the doc doesn't exist — an offline cache miss is not "user not found". The signed-in
 *  owner's missing/clobbered doc is re-synced and arrives through the same listener. */
export const watchUserProfile = (
  uid: string,
  handlers: { onProfile: (p: UserProfile) => void; onMissing: () => void; onError: (e: unknown) => void }
): (() => void) => {
  let healed = false;
  const heal = () => {
    if (healed || auth.currentUser?.uid !== uid) return false;
    healed = true;
    syncUserProfile(auth.currentUser).catch(() => {});
    return true;
  };
  return onSnapshot(
    doc(db, 'users', uid),
    { includeMetadataChanges: true },
    (snap) => {
      const fromCache = snap.metadata.fromCache;
      if (snap.exists()) {
        const data = snap.data();
        if (!data.uid || !data.displayName || data.photoURL === undefined) heal();
        withPrivateFields(snap.id, { uid: snap.id, ...data }).then(p => handlers.onProfile(p as UserProfile));
      } else if (!fromCache) {
        if (!heal()) handlers.onMissing();
      }
    },
    handlers.onError
  );
};

export const fetchUserProfile = async (uid: string): Promise<UserProfile | null> => {
  const d = await getDoc(doc(db, 'users', uid));
  if (d.exists()) {
    const data = d.data();
    // Self-heal a profile clobbered by the old full-replace bug: if it's missing
    // the fields isValidUserProfile requires, owner updates silently fail and
    // "nothing persists." Re-sync (only for the signed-in owner) to backfill them.
    if (auth.currentUser?.uid === uid &&
        (!data.uid || !data.displayName || data.photoURL === undefined)) {
      await syncUserProfile(auth.currentUser).catch(() => {});
      const dh = await getDoc(doc(db, 'users', uid));
      if (dh.exists()) return withPrivateFields(uid, { uid: dh.id, ...dh.data() }) as Promise<UserProfile>;
    }
    return withPrivateFields(uid, { uid: d.id, ...d.data() }) as Promise<UserProfile>;
  }
  if (auth.currentUser && auth.currentUser.uid === uid) {
    await syncUserProfile(auth.currentUser);
    const d2 = await getDoc(doc(db, 'users', uid));
    if (d2.exists()) {
      return withPrivateFields(uid, { uid: d2.id, ...d2.data() }) as Promise<UserProfile>;
    }
  }
  return null;
};

export const fetchUserProfiles = async (uids: string[]): Promise<UserProfile[]> => {
  if (uids.length === 0) return [];
  try {
    const results = await Promise.all(uids.map(uid => fetchUserProfile(uid)));
    return results.filter((p): p is UserProfile => p !== null);
  } catch (e) {
    console.error("Error fetching multiple user profiles:", e);
    return [];
  }
};

/** Case variants of a search term. Firestore prefix ranges are case-sensitive and we have no
 *  lowercase search field, so we query the original, lower, Capitalised and Title Case forms. */
const nameSearchVariants = (term: string): string[] => {
  const t = term.trim();
  const cap = t.charAt(0).toUpperCase() + t.slice(1);
  const title = t.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  return uniqueIds([t, t.toLowerCase(), cap, title]);
};

/**
 * Prefix search over displayName AND handle (case-insensitive via variants). Pass
 * `{ excludeRestricted: true }` from people-discovery UI to drop child + managed-employee profiles
 * (default keeps them so existing DM/mention flows are unchanged). Accounts that opted out of
 * suggestions stay findable by search. Results are deduped and capped at `max` (default 10).
 */
export const searchUserProfiles = async (searchTerm: string, max: number = 10, opts: { excludeRestricted?: boolean } = {}): Promise<UserProfile[]> => {
  const term = searchTerm.replace(/^@/, '').trim();
  if (!term) return [];
  const path = 'users';
  try {
    const variants = nameSearchVariants(term);
    const runs: Promise<{ docs: any[] }>[] = [];
    for (const v of variants) {
      runs.push(getDocs(query(collection(db, path), where('listable', '==', true), where('displayName', '>=', v), where('displayName', '<=', v + ''), limit(max))));
      runs.push(getDocs(query(collection(db, path), where('listable', '==', true), where('handle', '>=', v.toLowerCase()), where('handle', '<=', v.toLowerCase() + ''), limit(max))).catch(() => ({ docs: [] })));
    }
    const snaps = await Promise.all(runs);
    const byId = new Map<string, UserProfile>();
    for (const snap of snaps) {
      for (const d of snap.docs) {
        if (byId.has(d.id)) continue;
        const u = { uid: d.id, ...d.data() } as UserProfile;
        if (opts.excludeRestricted && (u.isChild || u.isEmployee)) continue;
        byId.set(d.id, u);
      }
    }
    return [...byId.values()].slice(0, max);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const searchLiveChannels = async (searchTerm: string): Promise<UserProfile[]> => {
  if (!searchTerm.trim()) return [];
  const path = 'users';
  try {
    const q = query(
      collection(db, path),
      where('listable', '==', true),
      where('liveStreamConfig.isActive', '==', true),
      limit(20)
    );
    const snapshot = await getDocs(q);
    const allLive = snapshot.docs.map(d => ({ uid: d.id, ...d.data() } as UserProfile));
    return allLive.filter(u => 
      u.displayName.toLowerCase().includes(searchTerm.toLowerCase()) || 
      u.liveStreamConfig?.title.toLowerCase().includes(searchTerm.toLowerCase())
    );
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

/** @deprecated random-of-first-50 users. Use `suggestPeople` (services/discoveryService) for real
 *  suggestions. Remaining callers: components/FeedView.tsx (~1566), components/LandingPage.tsx (~155). */
export const fetchRandomActiveUser = async (): Promise<UserProfile | null> => {
  const path = 'users';
  try {
    const q = query(collection(db, path), where('listable', '==', true), limit(50));
    const snapshot = await getDocs(q);
    if (snapshot.empty) return null;
    const users = snapshot.docs.map(d => ({ uid: d.id, ...d.data() } as UserProfile));
    return users[Math.floor(Math.random() * users.length)];
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return null;
  }
};

// --- USER PROFILES & INTERESTS ---
export const updateUserProfile = async (uid: string, data: Partial<UserProfile>) => {
  const path = `users/${uid}`;
  try {
    const { pub, priv } = splitUserFields(data as Record<string, any>);
    if (Object.keys(pub).length) await updateDoc(doc(db, 'users', uid), pub);
    await writePrivateProfile(uid, priv);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

// ── Display-name propagation ────────────────────────────────────────────────
// A user's display name is denormalized (copied) into many documents at creation
// time — a post stores `authorName`, a comment stores `userName`, a room stores
// `hostName`, etc. Changing `users/{uid}.displayName` alone leaves every old copy
// stale, so the new name never "reads everywhere". `propagateDisplayName` re-syncs
// those copies across the user's own content.
//
// DELIBERATELY EXCLUDED — these are INDEPENDENT identities, not the account name,
// and must never be overwritten by a display-name change:
//   • Artist / persona names: albums.artist, personal_albums.artist,
//     personal_tracks.artist, videos.artist, tracks[].artist. A user releases under
//     independent artist names / Worlds characters (see Album.artistCharacterId).
//   • Anonymous / alias flows: discussionPosts, discussionComments, sanctuary* —
//     the stored name may be a chosen alias, not the account name.
//   • Org / business / church entity names: notifications.senderName (often an org
//     or the literal 'Plajah'), brand_accounts, organizations, businessPages, etc.
//
// Firestore rules only let a user (or an admin, where the rule allows) write their
// own docs, so every target is queried strictly by its owner-uid field. Each target
// is committed independently and guarded — a permission failure on one collection is
// reported and never aborts the rest.
type DisplayNameSyncTarget = {
  collection: string;
  uidField: string;
  nameFields: string[];
  /** Skip an individual doc when this returns true (e.g. authored as an org / anonymously). */
  skip?: (data: any) => boolean;
};

const DISPLAY_NAME_SYNC_TARGETS: DisplayNameSyncTarget[] = [
  { collection: 'posts',              uidField: 'authorId',   nameFields: ['authorName'], skip: d => !!d.authorOrgId },
  { collection: 'feed',               uidField: 'authorId',   nameFields: ['authorName'], skip: d => !!d.authorOrgId },
  { collection: 'articles',           uidField: 'authorId',   nameFields: ['authorName'] },
  { collection: 'video_playlists',    uidField: 'ownerId',    nameFields: ['ownerName'] },
  { collection: 'communityPlaylists', uidField: 'ownerId',    nameFields: ['authorName'] },
  { collection: 'clubPosts',          uidField: 'authorId',   nameFields: ['authorName'] },
  { collection: 'clubGallery',        uidField: 'uploaderId', nameFields: ['uploaderName'] },
  { collection: 'clubChat',           uidField: 'senderId',   nameFields: ['senderName'] },
  { collection: 'clubMemberships',    uidField: 'userId',     nameFields: ['displayName'] },
  { collection: 'orgMemberships',     uidField: 'userId',     nameFields: ['displayName'] },
  { collection: 'liveTalks',          uidField: 'hostId',     nameFields: ['hostName'] },
  { collection: 'parties',            uidField: 'hostId',     nameFields: ['hostName'] },
  { collection: 'rooms',              uidField: 'hostId',     nameFields: ['hostName'] },
  { collection: 'live_feeds',         uidField: 'ownerId',    nameFields: ['ownerName'] },
  { collection: 'ppv_events',         uidField: 'ownerId',    nameFields: ['ownerName'] },
  { collection: 'classrooms',         uidField: 'ownerId',    nameFields: ['ownerName'] },
  { collection: 'churchPrayers',      uidField: 'authorId',   nameFields: ['authorName'], skip: d => d.isAnonymous === true },
];

export interface DisplayNameSyncResult {
  /** collection name → number of docs updated */
  updated: Record<string, number>;
  /** total docs updated across all collections */
  total: number;
  /** collections that could not be fully synced (permission / query error), with reason */
  skipped: string[];
}

/**
 * Re-sync a user's ACCOUNT display name across every denormalized copy on their own
 * content, and update the canonical `users/{uid}` doc (+ Firebase Auth profile when the
 * signed-in user is renaming themselves). Artist/persona, alias and org names are left
 * untouched by design (see the block comment above). Safe to run repeatedly — it only
 * writes docs whose stored name actually differs from the new one.
 */
export const propagateDisplayName = async (
  uid: string,
  newName: string,
): Promise<DisplayNameSyncResult> => {
  const result: DisplayNameSyncResult = { updated: {}, total: 0, skipped: [] };
  const name = (newName || '').trim();
  if (!uid || !name) return result;

  // 1) Canonical source of truth.
  try {
    await updateDoc(doc(db, 'users', uid), { displayName: name });
  } catch (e) {
    result.skipped.push(`users/${uid}: ${(e as any)?.message || e}`);
  }

  // 2) Firebase Auth profile — only mutable for the currently signed-in user.
  if (auth.currentUser && auth.currentUser.uid === uid) {
    try { await updateProfile(auth.currentUser, { displayName: name }); } catch { /* non-fatal */ }
  }

  // 3) Fan out to denormalized copies, one collection at a time (independently guarded).
  for (const target of DISPLAY_NAME_SYNC_TARGETS) {
    try {
      // churchPrayers lives in plajah-ops: query and batch in the target's own database.
      const tdb = dbFor(target.collection);
      const snap = await getDocs(query(collection(tdb, target.collection), where(target.uidField, '==', uid)));
      let batch = writeBatch(tdb);
      let ops = 0, updatedHere = 0;
      for (const d of snap.docs) {
        const data = d.data() as any;
        if (target.skip?.(data)) continue;
        const changes: Record<string, string> = {};
        for (const f of target.nameFields) {
          if (data[f] !== undefined && data[f] !== name) changes[f] = name;
        }
        if (Object.keys(changes).length === 0) continue;
        batch.update(d.ref, changes);
        ops++; updatedHere++;
        if (ops >= 400) { await batch.commit(); batch = writeBatch(tdb); ops = 0; }
      }
      if (ops > 0) await batch.commit();
      if (updatedHere > 0) { result.updated[target.collection] = updatedHere; result.total += updatedHere; }
    } catch (e) {
      result.skipped.push(`${target.collection}: ${(e as any)?.message || e}`);
    }
  }

  return result;
};

/**
 * Server-side display-name resync (the Admin-SDK path). Covers what the client can't:
 * comment subcollections (collection-group scan) and — for admins — ANY user's content.
 * A normal user may call it for their OWN uid; the server rejects other targets unless admin.
 * Returns the total docs updated, or ok:false with a reason (endpoint 403/unavailable is non-fatal).
 */
export const serverResyncDisplayName = async (
  uid: string,
  newName: string,
): Promise<{ ok: boolean; total: number; error?: string }> => {
  try {
    const u = auth.currentUser;
    if (!u) return { ok: false, total: 0, error: 'not signed in' };
    const token = await u.getIdToken();
    const res = await fetch('/api/admin/resync-display-name', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ uid, newName }),
    });
    if (!res.ok) return { ok: false, total: 0, error: `HTTP ${res.status}` };
    const data = await res.json().catch(() => ({}));
    return { ok: true, total: Number(data.total) || 0 };
  } catch (e: any) {
    return { ok: false, total: 0, error: e?.message || String(e) };
  }
};

// ── Family / managed CHILD accounts ─────────────────────────────────────────
// Child accounts are Firestore-only profiles (no separate Firebase Auth login) owned by
// a guardian. Safe-by-default controls are applied at creation. The guardian switches
// into a child's "kids mode" in-session (the active-profile overlay in App.tsx).

/** Create a managed child profile under `guardianUid`. Returns the new profile. */
export const createChildProfile = async (
  guardianUid: string,
  data: { displayName: string; birthYear?: number; photoURL?: string }
): Promise<UserProfile | null> => {
  try {
    const childUid = `child_${guardianUid.slice(0, 6)}_${Math.random().toString(36).slice(2, 9)}`;
    const profile = {
      uid: childUid,
      displayName: data.displayName || 'Kid',
      photoURL: data.photoURL || '',
      isChild: true,
      accountType: 'CHILD',
      role: 'user',
      tier: 'FREE',
      followerCount: 0,
      followingCount: 0,
      createdAt: Date.now(),
      storageUsage: { total: 0, audio: 0, video: 0, photos: 0 },
    } as Record<string, any>;
    const priv: Record<string, any> = {
      guardianUid,
      parentalControls: { adultFilter: true, maxMaturity: 'PG', hideAdultPosts: true, kidsMode: true },
    };
    if (data.birthYear !== undefined) priv.birthYear = data.birthYear;
    // One batch: the rules check each half against the other.
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', childUid), profile);
    batch.set(privateProfileRef(childUid), priv);
    await batch.commit();
    await writePrivateProfile(guardianUid, { childUids: arrayUnion(childUid) });
    return { ...profile, ...priv } as UserProfile;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `users (child of ${guardianUid})`);
    return null;
  }
};

/** All child profiles managed by this guardian. */
export const listChildProfiles = async (guardianUid: string): Promise<UserProfile[]> => {
  try {
    // The guardian's own private doc names the children; each child's private half is readable by them.
    const ids: string[] = (await readPrivateProfile(guardianUid)).childUids || [];
    const kids = await fetchUserProfiles(ids);
    return kids.filter(k => (k as any).guardianUid === guardianUid);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'users (children)');
    return [];
  }
};

/** Remove a managed child profile + unlink it from the guardian. */
export const deleteChildProfile = async (guardianUid: string, childUid: string): Promise<void> => {
  try {
    // Subcollections outlive their parent doc, so the child's activity history is deleted by name.
    for (const id of [ACTIVITY_LOG_DOC, SCREEN_TIME_DOC]) {
      await deleteDoc(doc(db, 'users', childUid, CHILD_ACTIVITY_COLLECTION, id)).catch(() => {});
    }
    await deleteDoc(doc(db, 'users', childUid));
    await writePrivateProfile(guardianUid, { childUids: arrayRemove(childUid) });
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `users/${childUid}`);
  }
};

/**
 * Generates a private interest profile for the user based on their tags and behavior.
 * This is a simulated algorithm.
 */
export const generateInterestProfile = async (uid: string) => {
  const path = `users/${uid}`;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) return;
    const profile = userSnap.data() as UserProfile;
    
    const notebookTags = (profile.interestsNotebook || '').split(',').map(t => t.trim().toLowerCase()).filter(t => t);
    const publicTags = (profile.publicInterests || []).map(t => t.toLowerCase());
    const privateTags = (profile.privateInterests || []).map(t => t.toLowerCase());
    
    // Combine all tags
    const allTags = Array.from(new Set([...notebookTags, ...publicTags, ...privateTags]));
    
    if (allTags.length === 0) return "No interests defined yet.";
    
    // Create a descriptive profile
    const profileText = `User shows strong interest in ${allTags.slice(0, 5).join(', ')}${allTags.length > 5 ? ' and more' : ''}. ` +
                       `Primary focus areas: ${allTags.filter(t => t.length > 5).slice(0, 3).join(', ') || 'General content'}.`;
    
    await updateDoc(doc(db, 'users', uid), {
      interestAlgorithmProfile: profileText
    });
    
    return profileText;
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const fetchVideosByInterests = async (uid: string) => {
  const path = 'videos';
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) return await fetchAllVideos();
    const profile = userSnap.data() as UserProfile;
    const interests = Array.from(new Set([
      ...(profile.publicInterests || []),
      ...(profile.privateInterests || [])
    ])).map(t => t.toLowerCase());
    
    const allVideos = await fetchAllVideos();
    if (interests.length === 0) return allVideos;
    
    // Sort by relevance to interests
    return allVideos.sort((a, b) => {
      const aMatch = (a.tags || []).filter(t => interests.includes(t.toLowerCase())).length;
      const bMatch = (b.tags || []).filter(t => interests.includes(t.toLowerCase())).length;
      return bMatch - aMatch;
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchUserVideos = async (uid: string): Promise<Video[]> => {
  const path = 'videos';
  try {
    const q = query(collection(db, path), ...videosOwnedBy(uid), orderBy('timestamp', 'desc'));
    const snap = await getDocs(q);
    // The owner keeps their own scheduled videos (VideoManager shows the badge); everyone else only sees released ones.
    return filterReleasedVideos(snap.docs.map(d => ({ id: d.id, ...d.data() } as Video)), auth.currentUser?.uid);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const deleteVideo = async (videoId: string) => {
  if (!auth.currentUser) return;
  const path = `videos/${videoId}`;
  try {
    await deleteDoc(doc(db, 'videos', videoId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const fetchFollowedVideos = async (uid: string): Promise<Video[]> => {
  const path = 'videos';
  try {
    const following = await fetchFollowedArtists(uid);
    const followingIds = following.map(f => f.uid);
    if (followingIds.length === 0) return [];
    
    // Firestore 'in' limit is 10
    const targetIds = followingIds.slice(0, 10);
    const q = query(collection(db, path), where('isPrivate', '==', false), where('ownerId', 'in', targetIds), orderBy('timestamp', 'desc'), limit(20));
    const snap = await getDocs(q);
    return filterReleasedVideos(snap.docs.map(d => ({ id: d.id, ...d.data() } as Video)), auth.currentUser?.uid);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchUserContent = async (uid: string): Promise<Album[]> => {
  const path = 'albums';
  try {
    const q = query(collection(db, path), where("ownerId", "==", uid));
    const snapshot = await getDocs(q);
    let albums = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Album));
    
    albums.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    
    if (auth.currentUser?.uid === uid) return albums;
    
    const now = Date.now();
    return albums.filter(album => {
      if (album.isPrivate) return false;
      if (album.isScheduled && album.releaseDate && album.releaseDate > now) return false;
      return true;
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchPurchasedAlbums = async (uid: string): Promise<Album[]> => {
  const q = query(collection(db, 'purchases'), where("userId", "==", uid));
  const snapshot = await getDocs(q);
  const albumIds = snapshot.docs.map(d => d.data().albumId);
  
  if (albumIds.length === 0) return [];
  
  const albums: Album[] = [];
  for (const id of albumIds) {
    const d = await getDoc(doc(db, 'albums', id));
    if (d.exists()) albums.push({ id: d.id, ...d.data() } as Album);
  }
  return albums;
};

export const fetchFollowedArtists = async (uid: string): Promise<UserProfile[]> => {
  try {
    const followingIds = (await fetchFollowingIds(uid, 300)).slice(0, 100);   // profiles are fetched one by one; callers wanting ALL ids use fetchFollowingIds
    if (followingIds.length === 0) return [];
    const results = await Promise.all(followingIds.map(id => fetchUserProfile(id).catch(() => null)));
    return results.filter((p): p is UserProfile => p !== null);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'follows');
    return [];
  }
};

export const fetchFriends = async (uid: string): Promise<UserProfile[]> => {
  try {
    const [followingSnap, followersSnap] = await Promise.all([
      getDocs(query(collection(db, 'follows'), where("followerId", "==", uid), limit(200))),
      getDocs(query(collection(db, 'follows'), where("followingId", "==", uid), limit(200))),
    ]);
    const followingIds = new Set(followingSnap.docs.map(d => d.data().followingId));
    const friendIds = followersSnap.docs.map(d => d.data().followerId).filter(id => followingIds.has(id));
    if (friendIds.length === 0) return [];
    const results = await Promise.all(friendIds.slice(0, 50).map(id => fetchUserProfile(id).catch(() => null)));
    return results.filter((p): p is UserProfile => p !== null);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'follows');
    return [];
  }
};

export const fetchArtistMerch = async (artistId: string): Promise<MerchItem[]> => {
  try {
    const q = query(collection(db, 'merch'), where("artistId", "==", artistId), orderBy('timestamp', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as MerchItem));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'merch');
    return [];
  }
};

export const updateStoreSettings = async (settings: Partial<StoreSettings>) => {
  if (!auth.currentUser) return;
  const path = `users/${auth.currentUser.uid}`;
  try {
    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      storeSettings: settings
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const addMerchItem = async (item: Omit<MerchItem, 'id' | 'timestamp'>): Promise<string | undefined> => {
  if (!auth.currentUser) return;
  const id = `merch_${Date.now()}_${auth.currentUser.uid}`;
  const path = `merch/${id}`;
  try {
    const newItem: MerchItem = {
      ...item,
      id,
      timestamp: Date.now(),
      rating: 0,
      reviewCount: 0
    };
    await setDoc(doc(db, 'merch', id), newItem);
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const updateMerchItem = async (id: string, updates: Partial<MerchItem>) => {
  const path = `merch/${id}`;
  try {
    await updateDoc(doc(db, 'merch', id), updates);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const deleteMerchItem = async (id: string) => {
  const path = `merch/${id}`;
  try {
    await deleteDoc(doc(db, 'merch', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const addReview = async (productId: string, review: Omit<Review, 'id' | 'timestamp'>) => {
  const id = `review_${Date.now()}_${review.userId}`;
  const path = `merch/${productId}/reviews/${id}`;
  try {
    await runTransaction(db, async (transaction) => {
      const merchDoc = await transaction.get(doc(db, 'merch', productId));
      if (!merchDoc.exists()) throw new Error("Product not found");

      const data = merchDoc.data() as MerchItem;
      const newReviewCount = (data.reviewCount || 0) + 1;
      const newRating = ((data.rating || 0) * (data.reviewCount || 0) + review.rating) / newReviewCount;

      transaction.set(doc(db, 'merch', productId, 'reviews', id), {
        ...review,
        id,
        timestamp: Date.now()
      });

      transaction.update(doc(db, 'merch', productId), {
        rating: newRating,
        reviewCount: newReviewCount
      });
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const fetchReviews = async (productId: string) => {
  const path = `merch/${productId}/reviews`;
  try {
    const q = query(collection(db, 'merch', productId, 'reviews'), orderBy('timestamp', 'desc'));
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => doc.data() as Review);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const updateRevenue = async (userId: string, type: keyof Omit<UserRevenue, 'cryptoWallet'>, amount: number) => {
  const path = `users/${userId}`;
  try {
    await updateDoc(doc(db, 'users', userId), {
      [`revenue.${type}`]: increment(amount)
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const updateCryptoWallet = async (wallet: UserRevenue['cryptoWallet']) => {
  if (!auth.currentUser) return;
  const path = `users/${auth.currentUser.uid}`;
  try {
    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      'revenue.cryptoWallet': wallet
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const createDemoStoreContent = async (artistId: string) => {
  const demoItems: Omit<MerchItem, 'id' | 'timestamp'>[] = [
    {
      ownerId: artistId,
      title: "Signature Hoodie",
      description: "Premium quality cotton hoodie with artist logo. Sleek and comfortable for everyday wear.",
      price: 59.99,
      salePrice: 49.99,
      imageUrl: "https://picsum.photos/seed/hoodie/800/800",
      category: "APPAREL",
      stock: 100
    },
    {
      ownerId: artistId,
      title: "Limited Edition Vinyl",
      description: "Exclusive 180g colored vinyl featuring the latest album. Includes digital download code.",
      price: 34.99,
      imageUrl: "https://picsum.photos/seed/vinyl/800/800",
      category: "MUSIC",
      stock: 50
    },
    {
      ownerId: artistId,
      title: "Digital Production Kit",
      description: "A collection of high-quality samples and presets used in the making of the latest hits.",
      price: 24.99,
      imageUrl: "https://picsum.photos/seed/digital/800/800",
      category: "DIGITAL",
      stock: 999,
      isDigitalAsset: true
    }
  ];

  for (const item of demoItems) {
    await addMerchItem(item);
  }
};

export const processDonation = async (donation: Omit<Donation, 'id' | 'timestamp'>): Promise<string> => {
  try {
    const docRef = await addDoc(collection(opsDb, 'donations'), {
      ...donation,
      timestamp: serverTimestamp()
    });

    // Update artist's tip current
    const artistRef = doc(db, 'users', donation.toId);
    await updateDoc(artistRef, {
      tipCurrent: increment(donation.amount)
    });

    // Update album's donation current if applicable
    if (donation.albumId) {
      const albumRef = doc(db, 'albums', donation.albumId);
      await updateDoc(albumRef, {
        donationCurrent: increment(donation.amount)
      });
    }

    // Post to feed
    await addDoc(collection(db, 'feed'), {
      type: 'DONATION',
      userId: donation.fromId,
      userName: donation.fromName,
      targetId: donation.toId,
      albumId: donation.albumId,
      amount: donation.amount,
      timestamp: serverTimestamp()
    });

    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'donations');
    throw error;
  }
};

export const fetchRadioTracks = async (): Promise<Track[]> => {
  const path = 'albums';
  try {
    const q = query(collection(db, path), where("isPublic", "==", true));
    const snapshot = await getDocs(q);
    const albums = snapshot.docs.map(d => d.data() as Album);
    const radioTracks: Track[] = [];
    
    albums.forEach(album => {
      album.tracks?.forEach(track => {
        if (track.isRadioEligible && canAirTrack(track)) {
          radioTracks.push({
            ...track,
            artistId: album.ownerId,
            artist: album.artist,
            // Propagate the album artwork so Plajah FM (RadioView + the ad-break FM card) can show the
            // cover for each song — the track itself often carries no image, only the album does.
            albumCover: (album as any).coverImage || (album as any).coverImageUrl || (album as any).coverArt || (track as any).images?.[0],
            albumId: (track as any).albumId || (album as any).id,
          } as any);
        }
      });
    });
    
    return radioTracks;
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const likeTrack = async (albumId: string, trackId: string) => {
  const path = `albums/${albumId}`;
  try {
    const albumRef = doc(db, 'albums', albumId);
    const albumSnap = await getDoc(albumRef);
    if (albumSnap.exists()) {
      const album = albumSnap.data() as Album;
      const updatedTracks = album.tracks.map(t => {
        if (t.id === trackId) {
          return { ...t, likes: (t.likes || 0) + 1 };
        }
        return t;
      });
      await updateDoc(albumRef, { tracks: updatedTracks });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const addToLibrary = async (trackId: string) => {
  if (!auth.currentUser) return;
  const path = `users/${auth.currentUser.uid}`;
  try {
    const userRef = doc(db, 'users', auth.currentUser.uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      const userData = userSnap.data() as UserProfile;
      const library = userData.library || [];
      if (!library.includes(trackId)) {
        await updateDoc(userRef, { library: [...library, trackId] });
      }
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const subscribeToPodcast = async (podcastId: string): Promise<void> => {
  if (!auth.currentUser) return;
  const userRef = doc(db, 'users', auth.currentUser.uid);
  try {
    await updateDoc(userRef, { subscribedPodcastIds: arrayUnion(podcastId) });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `users/${auth.currentUser.uid}`);
  }
};

export const unsubscribeFromPodcast = async (podcastId: string): Promise<void> => {
  if (!auth.currentUser) return;
  const userRef = doc(db, 'users', auth.currentUser.uid);
  try {
    await updateDoc(userRef, { subscribedPodcastIds: arrayRemove(podcastId) });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `users/${auth.currentUser.uid}`);
  }
};

export const fetchAlbumsByIds = async (ids: string[]): Promise<Album[]> => {
  if (!ids || ids.length === 0) return [];
  const results: Album[] = [];
  await Promise.all(
    ids.map(async (id) => {
      try {
        const snap = await getDoc(doc(db, 'albums', id));
        if (snap.exists()) results.push({ id: snap.id, ...snap.data() } as Album);
      } catch { /* skip missing */ }
    })
  );
  return results;
};

export const fetchTVChannels = async (): Promise<TVChannel[]> => {
  const path = 'tv_channels';
  try {
    const snapshot = await getDocs(collection(db, path));
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as TVChannel));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const updateTVChannel = async (channel: Omit<TVChannel, 'id'>) => {
  if (!auth.currentUser) return;
  const path = `tv_channels/${auth.currentUser.uid}`;
  try {
    await setDoc(doc(db, 'tv_channels', auth.currentUser.uid), channel, { merge: true });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const fetchGames = async (): Promise<Game[]> => {
  const path = 'games';
  try {
    const q = query(collection(db, path), orderBy('playCount', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Game));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const addGame = async (game: Omit<Game, 'id' | 'timestamp' | 'playCount'>) => {
  const path = 'games';
  try {
    await addDoc(collection(db, path), {
      ...game,
      playCount: 0,
      timestamp: serverTimestamp()
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const addUserGame = async (game: Omit<Game, 'id' | 'timestamp' | 'playCount' | 'ownerId'>) => {
  if (!auth.currentUser) return;
  const path = 'games';
  try {
    const gameId = `game_${Date.now()}`;
    const newGame: Game = {
      ...game,
      id: gameId,
      ownerId: auth.currentUser!.uid,
      playCount: 0,
      timestamp: Date.now()
    };
    
    // Add to global games collection
    await setDoc(doc(db, 'games', gameId), newGame);
    
    // Add to user's games array
    const userRef = doc(db, 'users', auth.currentUser.uid);
    await updateDoc(userRef, {
      games: arrayUnion(newGame)
    });
    
    return newGame;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const updateGamePlayCount = async (gameId: string) => {
  const path = `games/${gameId}`;
  try {
    await updateDoc(doc(db, 'games', gameId), {
      playCount: increment(1)
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

// --- LIBRARY & MEMBERSHIP ---

export const removeFromLibrary = async (trackId: string) => {
  if (!auth.currentUser) return;
  const userRef = doc(db, 'users', auth.currentUser.uid);
  await updateDoc(userRef, {
    library: arrayRemove(trackId)
  });
};

// --- PERSONAL LIBRARY & VAULT ---

export const createPersonalAlbum = async (album: Partial<Album>) => {
  if (!auth.currentUser) return;
  const id = `palbum_${Date.now()}`;
  const path = `personal_albums/${id}`;
  const newAlbum: Album = {
    id,
    ownerId: auth.currentUser!.uid,
    title: album.title || 'Untitled Album',
    artist: album.artist || 'Personal Collection',
    coverImage: album.coverImage || 'https://picsum.photos/seed/album/400/400',
    description: album.description || '',
    tracks: [],
    createdAt: Date.now(),
    themeColor: '#1a1a1a',
    isPrivate: true,
    isGlobalArchive: false,
    rightsOwnerId: auth.currentUser.uid
  };
  try {
    await setDoc(doc(db, 'personal_albums', id), newAlbum);
    return newAlbum;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchPersonalTracks = async () => {
  if (!auth.currentUser) return [];
  const path = 'personal_tracks';
  try {
    // No orderBy — that would require a composite index (ownerId+timestamp) which,
    // if absent, makes the whole query fail silently and the locker looks empty.
    // Single-field where() is auto-indexed; sort newest-first in JS.
    const q = query(collection(db, 'personal_tracks'), where('ownerId', '==', auth.currentUser.uid));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as Track).sort((a, b) => ((b as any).timestamp || 0) - ((a as any).timestamp || 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchPersonalAlbums = async () => {
  if (!auth.currentUser) return [];
  const path = 'personal_albums';
  try {
    const q = query(collection(db, 'personal_albums'), where('ownerId', '==', auth.currentUser.uid));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as Album).sort((a, b) => ((b as any).createdAt || 0) - ((a as any).createdAt || 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const updatePersonalAlbum = async (id: string, updates: Partial<Album>) => {
  if (!auth.currentUser || !id) return;
  try {
    await setDoc(doc(db, 'personal_albums', id), removeUndefined(updates as any), { merge: true });
    if (updates.tracks) {
      try {
        const { requestChoraConversion } = await import('./choraUploadQueue');
        await requestChoraConversion('album', id, await auth.currentUser.getIdToken());
      } catch (error) { console.warn('[Chora] Personal album saved; conversion enqueue failed:', error); }
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `personal_albums/${id}`);
  }
};

export const deletePersonalAlbum = async (id: string) => {
  if (!auth.currentUser || !id) return;
  try {
    await deleteDoc(doc(db, 'personal_albums', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `personal_albums/${id}`);
  }
};

/** Merge-update a locker track (e.g. enriched lyrics/art). Owner-gated by rules. */
export const updatePersonalTrack = async (id: string, updates: Partial<Track>) => {
  if (!auth.currentUser || !id) return;
  try {
    await setDoc(doc(db, 'personal_tracks', id), removeUndefined(updates as any), { merge: true });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `personal_tracks/${id}`);
  }
};

export const createPlaylist = async (playlist: Partial<Playlist>) => {
  if (!auth.currentUser) return;
  const id = `playlist_${Date.now()}`;
  const path = `personal_playlists/${id}`;
  const newPlaylist: Playlist = {
    id,
    ownerId: auth.currentUser!.uid,
    title: playlist.title || 'New Playlist',
    description: playlist.description || '',
    coverUrl: playlist.coverUrl || 'https://picsum.photos/seed/playlist/400/400',
    trackIds: playlist.trackIds || [],
    timestamp: Date.now()
  };
  try {
    await setDoc(doc(db, 'personal_playlists', id), newPlaylist);
    return newPlaylist;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchPersonalPlaylists = async () => {
  if (!auth.currentUser) return [];
  const path = 'personal_playlists';
  try {
    // No orderBy — avoids composite index requirement on named database; sort in JS instead
    const q = query(collection(db, 'personal_playlists'), where('ownerId', '==', auth.currentUser.uid));
    const snap = await getDocs(q);
    const playlists = snap.docs.map(d => d.data() as Playlist);
    return playlists.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const updatePlaylist = async (playlistId: string, updates: Partial<Playlist>) => {
  const path = `personal_playlists/${playlistId}`;
  try {
    const ref = doc(db, 'personal_playlists', playlistId);
    await updateDoc(ref, updates.trackIds ? { ...updates, updatedAt: Date.now() } : updates);
    // A playlist published from the Melos Album Arranger carries its new order
    // back into the arrangement (no-op for ordinary playlists).
    if (updates.trackIds) {
      void import('./melosChoraPlaylist')
        .then(m => m.syncPlaylistIntoArrangement(playlistId))
        .catch(err => console.warn('[Chora] Album Arranger order sync failed', err));
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const deletePlaylist = async (playlistId: string) => {
  const path = `personal_playlists/${playlistId}`;
  try {
    await deleteDoc(doc(db, 'personal_playlists', playlistId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

// ── Community Playlists ────────────────────────────────────────────────────────
// Shared to the public `communityPlaylists` collection with tags like
// 'workout', 'wellness', 'meditation', 'study', 'hype', 'chill', 'sleep'.

export const sharePlaylistToCommunity = async (
  playlist: Playlist,
  tags: string[],
) => {
  if (!auth.currentUser) return null;
  const u = auth.currentUser;
  const id = `cp_${playlist.id}_${u.uid}`;
  const doc_ = doc(db, 'communityPlaylists', id);
  const data = {
    ...playlist,
    id,
    ownerId: u.uid,
    authorName: u.displayName ?? 'Unknown',
    authorPhoto: u.photoURL ?? '',
    tags,
    likes: 0,
    plays: 0,
    isPublic: true,
    sharedAt: Date.now(),
    timestamp: Date.now(),
  };
  try {
    await setDoc(doc_, data);
    return data;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, 'communityPlaylists');
    return null;
  }
};

export const fetchCommunityPlaylistsByTag = async (tag: string, limitCount = 20) => {
  try {
    const q = query(
      collection(db, 'communityPlaylists'),
      where('isPublic', '==', true),
      where('tags', 'array-contains', tag),
      limit(limitCount),
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data()) as import('../types').CommunityPlaylist[];
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'communityPlaylists');
    return [];
  }
};

export const fetchAllCommunityPlaylists = async (limitCount = 40) => {
  try {
    const q = query(
      collection(db, 'communityPlaylists'),
      where('isPublic', '==', true),
      limit(limitCount),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map(d => d.data() as import('../types').CommunityPlaylist)
      .sort((a, b) => (b.sharedAt ?? 0) - (a.sharedAt ?? 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'communityPlaylists');
    return [];
  }
};

export const likeCommunityPlaylist = async (playlistId: string) => {
  try {
    await updateDoc(doc(db, 'communityPlaylists', playlistId), {
      likes: (await getDoc(doc(db, 'communityPlaylists', playlistId))).data()?.likes + 1 || 1,
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `communityPlaylists/${playlistId}`);
  }
};

export const incrementPlaylistPlays = async (playlistId: string) => {
  try {
    const ref = doc(db, 'communityPlaylists', playlistId);
    const snap = await getDoc(ref);
    if (snap.exists()) await updateDoc(ref, { plays: (snap.data().plays ?? 0) + 1 });
  } catch {}
};

export const fetchMySharedPlaylists = async () => {
  if (!auth.currentUser) return [];
  try {
    const q = query(
      collection(db, 'communityPlaylists'),
      where('ownerId', '==', auth.currentUser.uid),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map(d => d.data() as import('../types').CommunityPlaylist)
      .sort((a, b) => (b.sharedAt ?? 0) - (a.sharedAt ?? 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'communityPlaylists');
    return [];
  }
};

export const uploadPersonalTrack = async (track: Partial<Track>, file: File, albumId?: string) => {
  if (!auth.currentUser) return;
  const path = `personal/${auth.currentUser.uid}/${Date.now()}_${file.name}`;
  const url = await uploadFile(path, file);
  
  const id = `ptrack_${Math.random().toString(36).substr(2, 9)}`;
  const newTrack: Track = {
    ...track,
    id,
    title: track.title || file.name.replace(/\.[^/.]+$/, ""),
    artist: track.artist || 'Personal Collection',
    url,
    albumId: albumId || undefined,
    albumTitle: track.albumTitle,
    albumCover: track.albumCover,
    isPersonalMedia: true,
    isGlobalArchive: false,
    rightsOwnerId: auth.currentUser.uid,
    timestamp: Date.now(),
  } as Track;

  const trackPath = `personal_tracks/${id}`;
  try {
    await setDoc(doc(db, 'personal_tracks', id), removeUndefined({
      ...newTrack,
      ownerId: auth.currentUser.uid
    }));
    // NOTE: the `personal_tracks` collection is the source of truth (fetchPersonalTracks).
    try {
      const { requestChoraConversion } = await import('./choraUploadQueue');
      await requestChoraConversion('track', id, await auth.currentUser!.getIdToken());
    } catch (error) { console.warn('[Chora] Locker upload saved; conversion enqueue failed:', error); }
    // We deliberately do NOT append to a `personalTracks` array on the user doc — a music
    // locker can hold thousands of tracks and that array would blow the 1MB doc limit
    // (and would leak private locker tracks into artist-mode displays).
    return newTrack;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, trackPath);
  }
};

/** Delete a track from the private music locker (personal_tracks). Owner-only. */
export const deletePersonalTrack = async (trackId: string) => {
  if (!auth.currentUser) return;
  try {
    await deleteDoc(doc(db, 'personal_tracks', trackId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `personal_tracks/${trackId}`);
  }
};

// ── Personal VIDEO locker (Plex-style: movies/TV the user owns → Taleo) ──────────
// Private to the owner (personal_videos, owner-only rules). Never shared.
export const uploadPersonalVideo = async (video: Partial<Video>, file: File, onProgress?: (p: number) => void): Promise<Video | undefined> => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const id = `pvid_${Math.random().toString(36).substr(2, 9)}`;
  // Resumable chunked upload to our video host, into the private library once that is set up. If the host can't
  // be reached (no bytes sent yet), the owner-only personal/<uid>/ area of Firebase Storage takes the file.
  let url = '';
  let muxUploadId: string | undefined;
  try {
    muxUploadId = await uploadVideoFileMux(file, onProgress, undefined, undefined, { locker: true });
  } catch (e: any) {
    if (e?.resumable) throw e; // mid-transfer drop: don't silently start again from 0
    url = await uploadFile(`personal/${uid}/videos/${Date.now()}_${file.name}`, file, onProgress);
  }
  const newVideo: Video = removeUndefined({
    id,
    ownerId: uid,
    title: video.title || file.name.replace(/\.[^/.]+$/, ''),
    category: video.category || 'MOVIE',
    isPersonalMedia: true,
    isPrivate: true,
    rightsOwnerId: uid,
    timestamp: Date.now(),
    ...video,
    url,               // '' when streaming from Mux; the tokenized Storage URL on the fallback path
    muxUploadId,       // present while Mux transcodes; cleared once the playback id lands
  }) as Video;
  try {
    await setDoc(doc(db, 'personal_videos', id), removeUndefined({ ...newVideo, ownerId: uid }));
    // Patch in the Mux playback id once transcode finishes so the locker can stream it.
    if (muxUploadId) {
      pollHostedUploadUntilReady(muxUploadId, async (fields, poster) => {
        try { await updateDoc(doc(db, 'personal_videos', id), { ...fields, ...(poster && !newVideo.thumbnailUrl ? { thumbnailUrl: poster } : {}) }); } catch {}
      }, 450, 4000);
    }
    return newVideo;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `personal_videos/${id}`);
  }
};

/** The owner's private movie/TV locker, newest first (no composite index needed). */
export const fetchPersonalVideos = async (): Promise<Video[]> => {
  if (!auth.currentUser) return [];
  try {
    const q = query(collection(db, 'personal_videos'), where('ownerId', '==', auth.currentUser.uid));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as Video).sort((a, b) => ((b as any).timestamp || 0) - ((a as any).timestamp || 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'personal_videos');
    return [];
  }
};

/** One film from the viewer's own locker, or null (gone, or someone else's: the rules refuse the read). */
export const fetchPersonalVideoById = async (id: string): Promise<Video | null> => {
  if (!auth.currentUser) return null;
  try {
    const snap = await getDoc(doc(db, 'personal_videos', id));
    return snap.exists() && snap.data().ownerId === auth.currentUser.uid ? ({ ...snap.data(), id: snap.id } as Video) : null;
  } catch { return null; }
};

/** Signed, expiring link to a private-library film. The server gives it to the owner only. */
export const fetchLockerPlayUrl = async (guid: string): Promise<string | null> => {
  const { getPrivatePlayback } = await import('./video/bunnyUpload');
  return (await getPrivatePlayback(getRequiredIdToken, guid))?.hlsUrl ?? null;
};

/** True once locker uploads go to the private library, where a film's address only works when signed. */
export const lockerLinksAreSigned = async (): Promise<boolean> =>
  (await (await import('./video/bunnyUpload')).videoUploadProvider()).privateReady === true;

/** Remove a locker film for good: its file, its hosted copy, then its record. Throws if any part of the film is
 *  still there, and the record stays so the owner can try again. */
export const deletePersonalVideo = async (videoId: string): Promise<string> => {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in first.');
  const film = await fetchPersonalVideoById(videoId);
  const removeFile = async (url?: string) => {
    if (!url?.includes('firebasestorage') || !url.includes(encodeURIComponent(`personal/${uid}/`))) return;
    await deleteObject(ref(storage, url)).catch((e: any) => { if (e?.code !== 'storage/object-not-found') throw e; });
  };
  await removeFile(film?.url);
  const { deleteLockerVideo } = await import('./video/bunnyUpload');
  const { hosted } = await deleteLockerVideo(getRequiredIdToken, videoId);
  await removeFile(film?.thumbnailUrl).catch(() => {}); // the poster is a leftover, not the film
  return hosted;
};

// ── Personal BOOK locker (ebooks the user OWNS → private Lorea library) ───────────
// Private to the owner (personal_books, owner-only rules). Stored as a BOOK Album with
// a single chapter pointing at the uploaded file, so it opens in the native reader.
// LEGAL INVARIANT: these are the user's own files — NEVER shared, posted, or discoverable.
export const uploadPersonalBook = async (meta: Partial<Album>, file: File): Promise<Album | undefined> => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const path = `personal/${uid}/books/${Date.now()}_${file.name}`;
  const url = await uploadFile(path, file);
  const id = `pbook_${Math.random().toString(36).substr(2, 9)}`;
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const format = ext === 'pdf' ? 'PDF' : ext === 'txt' ? 'TXT' : ext === 'epub' ? 'EPUB'
    : (ext === 'cbz' || ext === 'cbr') ? 'COMIC' : 'FILE';
  const title = meta.title || file.name.replace(/\.[^/.]+$/, '');
  const chapter = removeUndefined({ id: `${id}-c0`, title, url, format });
  const album = removeUndefined({
    id,
    ownerId: uid,
    type: 'BOOK',
    title,
    artist: meta.artist || '',
    coverImage: meta.coverImage || '',
    description: meta.description || 'Imported to your private library',
    genre: 'My Library',
    bookChapters: [chapter],
    isPersonalMedia: true,
    isPrivate: true,
    rightsOwnerId: uid,
    tracks: [],
    createdAt: Date.now(),
    timestamp: Date.now(),
  }) as unknown as Album;
  try {
    await setDoc(doc(db, 'personal_books', id), album);
    return album;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `personal_books/${id}`);
  }
};

/** The owner's private ebook library, newest first (no composite index needed). */
export const fetchPersonalBooks = async (): Promise<Album[]> => {
  if (!auth.currentUser) return [];
  try {
    const q = query(collection(db, 'personal_books'), where('ownerId', '==', auth.currentUser.uid));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as Album).sort((a, b) => ((b as any).timestamp || 0) - ((a as any).timestamp || 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'personal_books');
    return [];
  }
};

export const deletePersonalBook = async (bookId: string) => {
  if (!auth.currentUser) return;
  try {
    await deleteDoc(doc(db, 'personal_books', bookId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `personal_books/${bookId}`);
  }
};

export const fetchUserLibraryTracks = async (
  trackIds: string[],
  external?: Record<string, { id: string; title: string; artist: string; url: string; artistId?: string; albumId?: string; albumCover?: string; duration?: number }>,
) => {
  if (!trackIds || !trackIds.length) return [];
  const albums = await fetchAllPublicAlbums();
  const allTracks: (Track & { albumId?: string; albumArtist?: string; albumCover?: string })[] = [];
  albums.forEach(album => {
    album.tracks?.forEach(track => {
      if (trackIds.includes(track.id)) {
        allTracks.push({ 
          ...track, 
          albumId: album.id, 
          artistId: album.ownerId,
          albumArtist: album.artist, 
          albumCover: album.coverImage 
        });
      }
    });
  });
  // Saved tracks with no public Chora album (Audius, saved from a post) come from their snapshot.
  if (external) {
    const found = new Set(allTracks.map(t => t.id));
    trackIds.forEach(id => {
      const x = external[id];
      if (x && !found.has(id)) {
        allTracks.push({ id: x.id, title: x.title, artist: x.artist, url: x.url, duration: x.duration, artistId: x.artistId, albumId: x.albumId, albumArtist: x.artist, albumCover: x.albumCover });
      }
    });
  }
  return allTracks;
};


export const updateMembershipStatus = async (membershipId: string, status: 'ACTIVE' | 'REVOKED') => {
  const membershipRef = doc(db, 'memberships', membershipId);
  await updateDoc(membershipRef, { status });
  
  const membershipSnap = await getDoc(membershipRef);
  const membershipData = membershipSnap.data() as Membership;
  
  const userRef = doc(db, 'users', membershipData.memberId);
  if (status === 'ACTIVE') {
    await updateDoc(userRef, {
      activeMemberships: arrayUnion(membershipData.artistId)
    });
  } else {
    const userSnap = await getDoc(userRef);
    const userData = userSnap.data() as UserProfile;
    const updated = (userData.activeMemberships || []).filter(id => id !== membershipData.artistId);
    await updateDoc(userRef, { activeMemberships: updated });
  }
};

export const fetchArtistMemberships = async (artistId: string) => {
  const q = query(collection(db, 'memberships'), where('artistId', '==', artistId));
  const snap = await getDocs(q);
  return snap.docs.map(d => d.data() as Membership);
};

export const updateArtistMembershipConfig = async (artistId: string, config: ArtistMembershipConfig) => {
  const artistRef = doc(db, 'users', artistId);
  await updateDoc(artistRef, { membershipConfig: config });
};

// Chat & Collaboration
export const createChatRoom = async (participants: string[], type: ChatRoom['type'], name?: string): Promise<string> => {
  const path = 'chat_rooms';
  try {
    const q = query(collection(db, path), where("participants", "array-contains", auth.currentUser?.uid), where("type", "==", type));
    const snap = await getDocs(q);
    
    // Education safety backstop: a student can only DM their teachers/guardians (never other
    // students or strangers). Enforced in the UI too; this is defense-in-depth on the write path.
    if (type === 'PRIVATE' && participants.length === 2) {
      try {
        const [a, b] = await fetchUserProfiles(participants);
        if (isStudentAccount(a) || isStudentAccount(b)) {
          const decision = canDM(a, b);
          if (!decision.allowed) throw new Error(decision.reason || 'This message isn\'t allowed.');
        }
      } catch (guardErr) {
        if (guardErr instanceof Error && guardErr.message && !/index|permission|network/i.test(guardErr.message)) throw guardErr;
        // profile-fetch hiccup (not a policy block) — fall through and let normal creation proceed.
      }
    }

    // For private chats, check if one already exists
    if (type === 'PRIVATE' && participants.length === 2) {
      const existing = snap.docs.find(d => {
        const p = d.data().participants as string[];
        return p.length === 2 && participants.every(uid => p.includes(uid));
      });
      if (existing) return existing.id;
      // Trust tier: meters NEW cold DMs (to people who don't follow you) — services/trust/trustClient.
      await (await import('./trust/trustClient')).enforceChatCreateTrust(participants, type);
      // Deterministic id for a DM pair — concurrent creates converge on the SAME
      // doc (setDoc/merge) instead of racing into two rooms for the same pair.
      const dmId = 'dm_' + [...participants].sort().join('_');
      await setDoc(doc(db, path, dmId), {
        participants,
        type,
        name: name || '',
        updatedAt: Date.now(),
        ownerId: auth.currentUser?.uid,
      }, { merge: true });
      return dmId;
    }

    // Trust tier: group-size cap for newer accounts — services/trust/trustClient.
    await (await import('./trust/trustClient')).enforceChatCreateTrust(participants, type);
    const docRef = await addDoc(collection(db, path), {
      participants,
      type,
      name: name || '',
      updatedAt: Date.now(),
      ownerId: auth.currentUser?.uid
    });
    return docRef.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
    throw e;
  }
};

/**
 * Create or open a class group chat (CLASSROOM room). Deterministic id (class_<classId>) so the
 * teacher and every student converge on one thread. Membership = teacher + students. Safe to call
 * repeatedly; it merges the roster (arrayUnion) without clobbering existing messages/metadata.
 */
export const ensureClassroomRoom = async (
  classId: string,
  teacherUid: string,
  studentUids: string[],
  name?: string,
): Promise<string> => {
  const roomId = classroomRoomId(classId);
  try {
    await setDoc(doc(db, 'chat_rooms', roomId), {
      type: 'CLASSROOM',
      classId,
      name: name || 'Class Chat',
      ownerId: teacherUid,
      participants: arrayUnion(...classroomParticipants(teacherUid, studentUids)),
      updatedAt: Date.now(),
    }, { merge: true });
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `chat_rooms/${roomId}`);
  }
  return roomId;
};

export const deleteChatRoom = async (roomId: string): Promise<void> => {
  const path = `chat_rooms/${roomId}`;
  try {
    // Delete all messages in batches of 400 (Firestore batch limit is 500)
    const msgsSnap = await getDocs(collection(db, 'chat_rooms', roomId, 'messages'));
    const chunks: typeof msgsSnap.docs[] = [];
    for (let i = 0; i < msgsSnap.docs.length; i += 400) {
      chunks.push(msgsSnap.docs.slice(i, i + 400));
    }
    await Promise.all(chunks.map(chunk => {
      const batch = writeBatch(db);
      chunk.forEach(d => batch.delete(d.ref));
      return batch.commit();
    }));
    // Delete the room document itself
    await deleteDoc(doc(db, 'chat_rooms', roomId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
    throw e;
  }
};

export const renameChatRoom = async (roomId: string, newName: string) => {
  const path = `chat_rooms/${roomId}`;
  try {
    await updateDoc(doc(db, 'chat_rooms', roomId), {
      name: newName,
      updatedAt: Date.now()
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

/**
 * Typing indicator. Writes chat_rooms/{id}/meta/typing (NOT the room doc — rewriting the room doc re-fired
 * every participant's room-list listener on each keystroke burst). Throttled to ≤1 write per 3s; safe to call
 * on every keystroke. Falls back to the legacy room-doc `typingUsers` field if the subdoc rule isn't deployed.
 * Readers: services/socialPerf.listenToTyping (ChatWindow).
 */
export const updateTypingStatus = async (roomId: string, isTyping: boolean) => {
  if (!auth.currentUser) return;
  await setTypingStatusPerf(roomId, isTyping);
};

export const markMessageAsSeen = async (roomId: string, messageId: string) => {
  if (!auth.currentUser) return;
  const path = `chat_rooms/${roomId}/messages/${messageId}`;
  try {
    const msgRef = doc(db, 'chat_rooms', roomId, 'messages', messageId);
    // Read first to check burnAfterSeen flag — only triggers countdown when recipient (not sender) sees it
    const snap = await getDoc(msgRef);
    const data = snap.data();
    const uid = auth.currentUser.uid;
    const updates: Record<string, any> = { seenBy: arrayUnion(uid) };
    // If burn-after-read is armed and NOT yet stamped, set the 30s countdown now
    if (data?.burnAfterSeen && !data?.burnAfter && data?.senderId !== uid) {
      updates.burnAfter = Date.now() + 30_000;
    }
    await updateDoc(msgRef, updates);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

/**
 * Guardian CC (school transparency): if a student/child account is a participant in a chat room,
 * their guardian(s) are automatically added to the room so they see everything sent to OR by the
 * child — the COPPA/FERPA "parent has visibility" guarantee. Runs once per room (guarded by
 * `guardianCcResolved`); returns the guardian uids so the send path can also notify them.
 * A guardian who is already a participant (e.g. a parent↔teacher thread) is never re-added.
 */
export const ensureGuardianCc = async (
  roomId: string,
  roomData: { participants?: string[]; guardianCcResolved?: boolean; ccGuardianUids?: string[]; type?: string },
): Promise<string[]> => {
  // Guardian CC applies to 1:1/small threads only — never public live chat, and never the big
  // CLASSROOM announcement channels (CCing every student's parents would balloon the room).
  if (roomData.type === 'PUBLIC_LIVE' || roomData.type === 'CLASSROOM') return [];
  if (roomData.guardianCcResolved) return roomData.ccGuardianUids || [];
  const participants: string[] = roomData.participants || [];
  if (participants.length < 2) return []; // wait until both sides are present before resolving
  try {
    const profiles = await fetchUserProfiles(participants);
    const students = profiles.filter(p =>
      (p as any).isChild || p.accountType === 'CHILD' || (p as any).accountType === 'STUDENT' ||
      (p as any).childState === 'SCHOOL_PROVISIONED').map(p => p.uid);
    const links = await fetchGuardiansOf(students, { roomId });
    const guardians = new Set<string>(Object.values(links).flat());
    // Student rooms stay unresolved if the server couldn't answer, so a guardian is never silently dropped.
    if (students.some(u => !(u in links))) return [];
    // Guardians not already in the room need adding as observers; the rest are already present.
    const toAdd = [...guardians].filter(g => g && !participants.includes(g));
    await updateDoc(doc(db, 'chat_rooms', roomId), {
      guardianCcResolved: true,
      ccGuardianUids: [...guardians],
      ...(toAdd.length ? { participants: arrayUnion(...toAdd) } : {}),
    });
    return [...guardians];
  } catch {
    return roomData.ccGuardianUids || [];
  }
};

export const sendMessage = async (roomId: string, message: Omit<ChatMessage, 'id' | 'timestamp'>) => {
  // Fair Process: messaging is never removed, only limited under the strictest tiers (throws StandingDMError).
  await (await import('./enforcement/dmGuard')).assertCanSendMessage(roomId, message);
  const path = `chat_rooms/${roomId}/messages`;
  if (!auth.currentUser || auth.currentUser.isAnonymous) throw new Error('Sign in to chat');
  // The message write itself must surface failure so the composer can restore the draft;
  // notifications and room metadata below are best-effort.
  const messageRef = await addDoc(collection(db, 'chat_rooms', roomId, 'messages'), {
    ...message,
    timestamp: Date.now()
  });
  try {

    // Notify other participants in room
    const roomRef = doc(db, 'chat_rooms', roomId);
    const roomSnap = await getDoc(roomRef);
    if (roomSnap.exists() && auth.currentUser) {
      const roomData = roomSnap.data();
      // School transparency: make sure any student's guardian is CC'd onto this thread, then
      // fold the guardian uids into the recipient set so they're notified of this message too.
      const ccGuardians = await ensureGuardianCc(roomId, roomData as any);
      const participants: string[] = Array.from(new Set([...(roomData.participants || []), ...ccGuardians]));
      const others = participants.filter((pId: string) => pId !== (auth.currentUser?.uid || ''));

      // Source Mode — Protected Threads: a protected room's notification must name nothing.
      // The payload flows through FCM/APNs and renders on a lock screen, so no sender name,
      // no photo, no message text. This is the source of the notification, so redacting here
      // guarantees nothing downstream re-introduces the preview.
      const isProtected = roomData.protected === true;

      others.forEach((pId: string) => {
        const isGuardianCopy = ccGuardians.includes(pId);
        const isMention = message.mentionUids?.includes(pId) === true;
        createNotification({
          userId: pId,
          senderId: auth.currentUser?.uid || '',
          senderName: isProtected ? '' : (auth.currentUser?.displayName || 'Anonymous'),
          senderPhoto: isProtected ? '' : (auth.currentUser?.photoURL || ''),
          type: 'MESSAGE',
          title: isProtected ? 'Plajah' : (isGuardianCopy ? 'Copied on your child\'s message' : isMention ? `Mentioned in ${roomData.name || 'chat'}` : 'New Message'),
          message: isProtected
            ? 'New protected message'
            : (message.text?.startsWith('enc:') ? 'New encrypted message' : `${auth.currentUser?.displayName}: ${(message.text ?? '').substring(0, 50)}${(message.text ?? '').length > 50 ? '...' : ''}`),
          link: 'MESSAGES',
          targetId: roomId
        }, { mention: isMention });
      });
    }
    
    // Update room metadata — preserve existing type for already-created rooms (PRIVATE, GROUP, etc.)
    // Only default type for truly new rooms (lazy-created live chats that have no document yet)
    const existingType = roomSnap.exists() ? roomSnap.data().type : null;
    const roomType = existingType || (roomId.startsWith('live_chat_') ? 'PUBLIC_LIVE' : 'GROUP');
    // A protected room's list preview must not carry message text either.
    const protectedRoom = roomSnap.exists() && roomSnap.data().protected === true;
    await setDoc(doc(db, 'chat_rooms', roomId), {
      lastMessage: protectedRoom
        ? 'Protected message'
        : chatPreviewLine(message as any).slice(0, 900),
      // Read cursors (users/{uid}/chat_prefs) compare against this to decide unread.
      lastSenderId: auth.currentUser?.uid,
      updatedAt: Date.now(),
      type: roomType,
      // Always add sender to participants so Firestore security rules never block reads
      participants: arrayUnion(auth.currentUser?.uid),
    }, { merge: true });

    // If it's a media message, update the album's sharedWith list
    if (message.type === 'MEDIA' && message.mediaId) {
      const albumRef = doc(db, 'albums', message.mediaId);
      await updateDoc(albumRef, {
        sharedWith: arrayUnion(roomId)
      });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
  return messageRef.id;
};

/** Upsert a live_chat room document with song metadata so ChatSystem can show cover art. */
export const ensureLiveChatRoom = async (
  roomId: string,
  meta: { name: string; coverUrl?: string; mediaId?: string; mediaArtist?: string }
): Promise<void> => {
  if (!auth.currentUser) return;
  await setDoc(doc(db, 'chat_rooms', roomId), {
    type: 'PUBLIC_LIVE',
    name: meta.name,
    coverUrl: meta.coverUrl ?? null,
    mediaId: meta.mediaId ?? null,
    mediaTitle: meta.name,
    mediaArtist: meta.mediaArtist ?? null,
    participants: arrayUnion(auth.currentUser.uid),
    updatedAt: Date.now(),
  }, { merge: true });
};

/**
 * Persist intimate-mode settings on a chat room (shared: both participants read the same doc).
 * Merged onto chat_rooms/{roomId}; only defined keys are written (undefined would throw).
 */
export const updateRoomIntimate = async (
  roomId: string,
  patch: { isIntimate?: boolean; intimateBackgroundUrl?: string | null; intimateTheme?: string; intimatePetName?: string | null; nibblesConsent?: Record<string, unknown> },
): Promise<void> => {
  if (!auth.currentUser) return;
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) clean[k] = v;
  if (Object.keys(clean).length === 0) return;
  // No updatedAt bump — the existing doc already satisfies isValidChatRoom, and bumping would
  // reorder the DM list every time a couple tweaks their theme/background.
  await setDoc(doc(db, 'chat_rooms', roomId), clean, { merge: true });
};

/**
 * Live window of a room's NEWEST messages (ascending), not its whole history — public live chats can hold
 * thousands. Older pages: socialPerf.fetchEarlierMessages(roomId, meta.cursor). `meta` is optional to use.
 */
export const listenToMessages = (
  roomId: string,
  callback: (messages: ChatMessage[], meta?: MessageWindowMeta) => void,
  pageSize: number = MESSAGE_PAGE_SIZE,
) => listenToRecentMessages<ChatMessage>(roomId, (msgs, meta) => callback(msgs, meta), pageSize,
  (e) => handleFirestoreError(e, OperationType.LIST, `chat_rooms/${roomId}/messages`));

/**
 * Collapse duplicate DM conversations. Two things cause dupes in the inbox:
 *  1. a race in createChatRoom can create two chat_room docs for the same pair,
 *  2. an onSnapshot listener can re-fire / re-register (React strict mode).
 * For PRIVATE rooms we key by the SORTED participant set so the same DM pair
 * shows once (keeping the most recently active doc); everything else keys by id.
 */
export const dedupeChatRooms = (rooms: ChatRoom[]): ChatRoom[] => {
  const byKey = new Map<string, ChatRoom>();
  for (const r of rooms) {
    const parts = Array.isArray(r.participants) ? r.participants : [];
    const key = r.type === 'PRIVATE' && parts.length
      ? 'dm:' + [...parts].sort().join('|')
      : 'id:' + r.id;
    const existing = byKey.get(key);
    if (!existing || (r.updatedAt || 0) > (existing.updatedAt || 0)) byKey.set(key, r);
  }
  return [...byKey.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
};

/** Most recent rooms only — the inbox never needs a user's entire room history live. */
export const CHAT_ROOMS_LIMIT = 100;
/**
 * The signed-in user's room list. ONE shared Firestore listener per uid no matter how many components
 * subscribe (ChatSystem, ChatFlyout and GlobalPlayer all do) — see services/sharedSubscription.
 * Each subscriber gets its own array copy, so in-place sorts can't leak between components.
 */
export const listenToChatRooms = (callback: (rooms: ChatRoom[]) => void) => {
  if (!auth.currentUser) return () => {};
  const uid = auth.currentUser.uid;
  return sharedSubscription<ChatRoom[]>(`chat_rooms:${uid}`, (emit) => {
    const q = query(collection(db, 'chat_rooms'), where("participants", "array-contains", uid), orderBy('updatedAt', 'desc'), limit(CHAT_ROOMS_LIMIT));
    return onSnapshot(q, (snap) => {
      emit(dedupeChatRooms(snap.docs.map(d => ({ id: d.id, ...d.data() } as ChatRoom))));
    }, (e) => handleFirestoreError(e, OperationType.LIST, 'chat_rooms'));
  }, (rooms) => callback(rooms.slice()));
};

export const fetchChatRooms = async (): Promise<ChatRoom[]> => {
  if (!auth.currentUser) return [];
  const q = query(collection(db, 'chat_rooms'), where("participants", "array-contains", auth.currentUser.uid), orderBy('updatedAt', 'desc'));
  try {
    const snap = await getDocs(q);
    return dedupeChatRooms(snap.docs.map(d => ({ id: d.id, ...d.data() } as ChatRoom)));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'chat_rooms');
    return [];
  }
};

export const createCollabProject = async (name: string, chatRoomId: string): Promise<string> => {
  const path = 'collab_projects';
  try {
    const docRef = await addDoc(collection(db, path), {
      name,
      chatRoomId,
      whiteboardData: '',
      assets: [],
      links: [],
      updatedAt: Date.now(),
      ownerId: auth.currentUser?.uid
    });
    return docRef.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
    throw e;
  }
};

export const updateCollabProject = async (projectId: string, data: Partial<CollabProject>) => {
  const path = `collab_projects/${projectId}`;
  try {
    await updateDoc(doc(db, 'collab_projects', projectId), {
      ...data,
      updatedAt: Date.now()
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const listenToCollabProject = (projectId: string, callback: (project: CollabProject) => void) => {
  return onSnapshot(doc(db, 'collab_projects', projectId), (snap) => {
    if (snap.exists()) {
      callback({ id: snap.id, ...snap.data() } as CollabProject);
    }
  }, (e) => handleFirestoreError(e, OperationType.GET, `collab_projects/${projectId}`));
};

export const fetchCollabProjects = async (chatRoomId: string): Promise<CollabProject[]> => {
  const path = 'collab_projects';
  try {
    const q = query(collection(db, path), where("chatRoomId", "==", chatRoomId), orderBy('updatedAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as CollabProject));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const startCall = async (
  receiverId: string,
  type: CallSession['type'],
  meta?: { roomId?: string; roomName?: string; callerName?: string; callerPhoto?: string },
): Promise<string> => {
  const path = 'calls';
  try {
    const docRef = await addDoc(collection(db, path), {
      callerId: auth.currentUser?.uid,
      receiverId,
      type,
      status: 'RINGING',
      timestamp: Date.now(),
      roomId: meta?.roomId || '',
      roomName: meta?.roomName || '',
      callerName: meta?.callerName || auth.currentUser?.displayName || 'Someone',
      callerPhoto: meta?.callerPhoto || auth.currentUser?.photoURL || '',
    });
    // Push notification so the callee is alerted even outside the app.
    try {
      await createNotification({
        userId: receiverId,
        senderId: auth.currentUser?.uid || '',
        senderName: meta?.callerName || auth.currentUser?.displayName || 'Someone',
        senderPhoto: meta?.callerPhoto || auth.currentUser?.photoURL || '',
        type: 'SYSTEM',
        title: `Incoming ${type === 'VIDEO' ? 'video' : 'voice'} call`,
        message: `${meta?.callerName || auth.currentUser?.displayName || 'Someone'} is calling you`,
        targetId: docRef.id,
      } as any);
    } catch { /* non-fatal */ }
    return docRef.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
    throw e;
  }
};

/** The CALLER watches its own call doc to learn when it's answered / declined / missed. */
export const listenToCall = (callId: string, callback: (call: CallSession | null) => void) => {
  return onSnapshot(doc(db, 'calls', callId), (snap) => {
    callback(snap.exists() ? ({ id: snap.id, ...snap.data() } as CallSession) : null);
  }, (e) => handleFirestoreError(e, OperationType.LIST, `calls/${callId}`));
};

export const listenToCalls = (callback: (calls: CallSession[]) => void) => {
  if (!auth.currentUser) return () => {};
  const q = query(collection(db, 'calls'), where("receiverId", "==", auth.currentUser.uid), where("status", "==", "RINGING"));
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() } as CallSession)));
  }, (e) => handleFirestoreError(e, OperationType.LIST, 'calls'));
};

export const updateCallStatus = async (callId: string, status: CallSession['status']) => {
  const path = `calls/${callId}`;
  try {
    await updateDoc(doc(db, 'calls', callId), { status });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const seedMockUsers = async () => {
  const mockUsers = [
    { uid: 'mock_1', displayName: 'Luna Vibe', photoURL: 'https://picsum.photos/seed/luna/400/400', email: 'luna@plajah.io', bio: 'Electronic soundscapes and neon dreams.', followerCount: 120, followingCount: 45, isArtist: true },
    { uid: 'mock_2', displayName: 'Echo Ghost', photoURL: 'https://picsum.photos/seed/echo/400/400', email: 'echo@plajah.io', bio: 'Ambient textures for late night coding.', followerCount: 85, followingCount: 90, isArtist: true },
    { uid: 'mock_3', displayName: 'Solar Pulse', photoURL: 'https://picsum.photos/seed/solar/400/400', email: 'solar@plajah.io', bio: 'High energy beats for the morning rush.', followerCount: 250, followingCount: 12, isArtist: true },
    { uid: 'mock_4', displayName: 'Deep Bass', photoURL: 'https://picsum.photos/seed/bass/400/400', email: 'bass@plajah.io', bio: 'Sub-woofer testing specialist.', followerCount: 400, followingCount: 150, isArtist: true },
    { uid: 'mock_5', displayName: 'Synth Wave', photoURL: 'https://picsum.photos/seed/synth/400/400', email: 'synth@plajah.io', bio: 'Retro-futuristic melodies.', followerCount: 15, followingCount: 200, isArtist: false }
  ];

  for (const user of mockUsers) {
    await setDoc(doc(db, 'users', user.uid), {
      ...user,
      createdAt: serverTimestamp()
    });
  }

  // Create some mutual follows for the current user if logged in
  if (auth.currentUser) {
    const myUid = auth.currentUser.uid;
    // Follow some mock users
    for (let i = 0; i < 3; i++) {
      const targetId = mockUsers[i].uid;
      const followId = `${myUid}_${targetId}`;
      await setDoc(doc(db, 'follows', followId), {
        followerId: myUid,
        followingId: targetId,
        timestamp: serverTimestamp()
      });
      // Mutual follow back
      const backFollowId = `${targetId}_${myUid}`;
      await setDoc(doc(db, 'follows', backFollowId), {
        followerId: targetId,
        followingId: myUid,
        timestamp: serverTimestamp()
      });
    }
  }
  
  console.log("Mock users seeded successfully.");
};export const seedPublicDomainBooks = async () => {
  const books = [
    {
      id: 'book_pride_prejudice',
      title: 'Pride and Prejudice',
      artist: 'Jane Austen',
      description: 'A classic novel of manners, marriage, and morality in Regency England.',
      coverImage: 'https://picsum.photos/seed/pride/800/1200',
      genre: 'Classic Literature',
      type: 'BOOK',
      bookChapters: [
        {
          id: 'pp_epub',
          title: 'Full Book (EPUB)',
          url: 'https://www.gutenberg.org/ebooks/1342.epub.images',
          description: 'The complete novel in EPUB format.'
        }
      ]
    },
    {
      id: 'book_frankenstein',
      title: 'Frankenstein',
      artist: 'Mary Shelley',
      description: 'The story of Victor Frankenstein and the monstrous creature he creates.',
      coverImage: 'https://picsum.photos/seed/monster/800/1200',
      genre: 'Gothic Horror',
      type: 'BOOK',
      bookChapters: [
        {
          id: 'fr_epub',
          title: 'Full Book (EPUB)',
          url: 'https://www.gutenberg.org/ebooks/84.epub.images'
        }
      ]
    },
    {
      id: 'book_pdf_sample',
      title: 'Platform Guide (PDF)',
      artist: 'Plajah Engine',
      description: 'Documentation for the Plajah technical engine and microsite ecosystem.',
      coverImage: 'https://picsum.photos/seed/guide/800/1200',
      genre: 'Technical',
      type: 'BOOK',
      bookChapters: [
        {
          id: 'guide_pdf',
          title: 'Engine Specifications',
          url: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf'
        }
      ]
    },
    {
      id: 'book_graphic_novel',
      title: 'Neon Odyssey',
      artist: 'Kira Vane',
      description: 'A cyber-noir graphic novel set in the floating cities of Neo-Tokyo.',
      coverImage: 'https://picsum.photos/seed/cyber/800/1200',
      genre: 'Graphic Novel',
      type: 'BOOK',
      subType: 'GRAPHIC_NOVEL',
      bookChapters: [
        {
          id: 'nv_ch1',
          title: 'Issue #1: The Glitch',
          pages: [
            { id: 'p1', url: 'https://picsum.photos/seed/manga1/1200/1800', pageNumber: 1 },
            { id: 'p2', url: 'https://picsum.photos/seed/manga2/1200/1800', pageNumber: 2 },
            { id: 'p3', url: 'https://picsum.photos/seed/manga3/1200/1800', pageNumber: 3 },
            { id: 'p4', url: 'https://picsum.photos/seed/manga4/1200/1800', pageNumber: 4 },
            { id: 'p5', url: 'https://picsum.photos/seed/manga5/1200/1800', pageNumber: 5 },
            { id: 'p6', url: 'https://picsum.photos/seed/manga6/1200/1800', pageNumber: 6 }
          ]
        },
        {
          id: 'nv_ch2',
          title: 'Issue #2: Ghost Signal',
          pages: [
            { id: 'p7', url: 'https://picsum.photos/seed/manga7/1200/1800', pageNumber: 1 },
            { id: 'p8', url: 'https://picsum.photos/seed/manga8/1200/1800', pageNumber: 2 }
          ]
        }
      ]
    }
  ];

  for (const book of books) {
    const album: Album = {
      ...book,
      tracks: [], // Books use bookChapters instead of tracks
      createdAt: Date.now(),
      themeColor: '#1a1a1a',
      isPublic: true,
      isGlobalArchive: true,
      ownerId: 'system_library'
    } as Album;

    await setDoc(doc(db, 'albums', book.id), album);
  }

  console.log("Public domain books seeded successfully.");
};

// --- VIDEO FEATURES ---

// Upload a video file straight to the video host (browser → host, skipping Firebase Storage).
// Host = Bunny Stream when the server says so (GET /api/video-host/provider), otherwise Mux.
// Both are RESUMABLE and chunked (Mux: UpChunk; Bunny: TUS), so multi-GB films survive dropped
// connections. Returns a hosted-upload ref — a Mux upload id, or "bunny:<guid>" — which callers
// store in `muxUploadId` (the "still processing" marker) and hand to pollHostedUploadUntilReady().
// `opts.forceMux` keeps flows that depend on Mux-only features (Dossier captions/assets) on Mux.
export const uploadVideoFileMux = async (
  file: File,
  onProgress?: (p: number) => void,
  existing?: { id: string; url: string },   // pass to RESUME an interrupted upload
  ledger?: { surface: import('./uploadReports').UploadSurface; role: string; targetId?: string; targetTitle?: string },
  opts?: { forceMux?: boolean; locker?: boolean },
): Promise<string> => {
  const hosted = await import('./video/bunnyUpload');
  const host = existing ? null : await hosted.videoUploadProvider();
  const toBunny = existing ? hosted.isBunnyUploadRef(existing.id) : !opts?.forceMux && host?.provider === 'bunny';
  if (toBunny) return uploadVideoFileBunny(file, onProgress, existing, ledger, !!opts?.locker && host?.privateReady === true);
  if (opts?.locker) throw Object.assign(new Error('Video host unavailable'), { muxUnavailable: true }); // → owner-only Storage
  return uploadVideoFileMuxOnly(file, onProgress, existing, ledger);
};

// Bunny Stream branch of uploadVideoFileMux: same ledger row, resume entry, and Pause/Resume tray.
const uploadVideoFileBunny = async (
  file: File,
  onProgress: ((p: number) => void) | undefined,
  existing: { id: string; url: string } | undefined,
  ledger: { surface: import('./uploadReports').UploadSurface; role: string; targetId?: string; targetTitle?: string } | undefined,
  isPrivate = false,
): Promise<string> => {
  const hosted = await import('./video/bunnyUpload');
  const { beginUploadAttempt } = await import('./uploadReports');
  const attempt = beginUploadAttempt({
    surface: ledger?.surface || 'OTHER', role: ledger?.role || 'VIDEO',
    fileName: file.name, sizeBytes: file.size, contentType: file.type,
    targetId: ledger?.targetId, targetTitle: ledger?.targetTitle,
    transport: existing ? `bunny:resume:${hosted.bunnyGuidOfRef(existing.id)}` : 'bunny',
  });
  let ticket: import('./video/bunnyUpload').BunnyUploadTicket;
  try {
    const trace = [
      attempt.id ? `ua=${attempt.id}` : '',
      auth.currentUser?.uid ? `uid=${auth.currentUser.uid}` : '',
      ledger?.targetId ? `target=${ledger.targetId}` : '',
      ledger?.surface ? `via=${ledger.surface}` : '',
    ].filter(Boolean).join(';');
    ticket = existing
      ? await hosted.resumeBunnyUpload(getRequiredIdToken, hosted.bunnyGuidOfRef(existing.id))
      : await hosted.createBunnyUpload(getRequiredIdToken, file.name.replace(/\.[^.]+$/, ''), trace, isPrivate);
  } catch (e: any) {
    // No bytes sent: same contract as Mux, so uploadVideo() may fall back to Firebase Storage.
    if (e && typeof e === 'object') e.muxUnavailable = true;
    attempt.settle('FAILED', e);
    throw e;
  }
  const ref = `${hosted.BUNNY_REF}${ticket.videoId}`;
  attempt.attach({ transport: ref });
  // Not for a private film: the resume prompt finishes an upload as a `videos` doc, outside the locker.
  if (!isPrivate) saveResumable({
    uploadId: ref, uploadUrl: '',
    fileName: file.name, fileSize: file.size,
    title: file.name.replace(/\.[^.]+$/, ''),
    createdAt: Date.now(), progress: 0,
  });
  const handle = await hosted.uploadToBunny(file, ticket, p => {
    onProgress?.(p); if (!isPrivate) updateResumableProgress(p); updateTransfer(ref, { progress: p }); attempt.beat(p, Math.round((p / 100) * file.size));
  });
  registerTransfer({
    id: ref, fileName: file.name, progress: 0, paused: false,
    pause: () => { handle.pause(); updateTransfer(ref, { paused: true }); },
    resume: () => { handle.resume(); updateTransfer(ref, { paused: false }); },
  });
  try {
    await handle.done;
  } catch (err: any) {
    removeTransfer(ref);
    attempt.settle('FAILED', err);
    throw err; // flagged resumable: the ResumeUploadPrompt continues it against the same video
  }
  removeTransfer(ref);
  if (!isPrivate) clearResumable();
  attempt.settle('COMPLETED');
  return ref;
};

/**
 * Resolves a hosted-upload ref (Mux upload id or "bunny:<guid>") once it can play, handing the caller
 * the exact fields to write onto its doc / track / episode — Mux ids, or the Bunny fields (with
 * url = Bunny HLS so players that only know `url` play it). Always includes muxUploadId: null.
 * `poster` is the host's generated frame: write it as thumbnailUrl only where the creator set none
 * (Mux posters are derived from muxPlaybackId by the players, so it's undefined for Mux).
 */
export const pollHostedUploadUntilReady = (
  ref: string,
  onReady: (fields: Record<string, any>, poster?: string) => void | Promise<void>,
  maxAttempts = 30,
  intervalMs = 3000,
): void => {
  if (!ref.startsWith('bunny:')) {
    void pollMuxUploadUntilReady(ref, (playbackId, assetId) => onReady({ muxPlaybackId: playbackId, muxAssetId: assetId, muxUploadId: null }), maxAttempts, intervalMs);
    return;
  }
  void (async () => {
    const hosted = await import('./video/bunnyUpload');
    const { bunnyDocFields, lockerDocFields } = await import('./video/playback');
    const guid = hosted.bunnyGuidOfRef(ref);
    try {
      const s = await hosted.waitForBunnyReady(getRequiredIdToken, guid, { intervalMs, timeoutMs: maxAttempts * intervalMs });
      if (s.library === 'private') { await onReady(lockerDocFields(guid)); return; }
      const cdnHost = s.hlsUrl ? new URL(s.hlsUrl).host : (await hosted.videoUploadProvider()).cdnHost;
      if (!cdnHost) return;
      const { thumbnailUrl, ...fields } = bunnyDocFields(guid, cdnHost);
      await onReady({ ...fields, muxUploadId: null }, thumbnailUrl);
    } catch (e: any) {
      // Timed out or failed: the Bunny webhook still finishes top-level `videos` docs server-side.
      console.warn('[bunny] upload not ready:', guid, e?.message);
    }
  })();
};

// Mux branch of uploadVideoFileMux (the original implementation).
const uploadVideoFileMuxOnly = async (
  file: File,
  onProgress?: (p: number) => void,
  existing?: { id: string; url: string },
  ledger?: { surface: import('./uploadReports').UploadSurface; role: string; targetId?: string; targetTitle?: string },
): Promise<string> => {
  // Open the attempt row BEFORE any network call. A film upload that dies mid-transfer
  // fires no handler at all (tab close, deploy, network drop) — the row left in UPLOADING
  // with a stale heartbeat is what makes that failure visible at all. See uploadReports.ts.
  const { beginUploadAttempt } = await import('./uploadReports');
  const attempt = beginUploadAttempt({
    surface: ledger?.surface || 'OTHER',
    role: ledger?.role || 'VIDEO',
    fileName: file.name,
    sizeBytes: file.size,
    contentType: file.type,
    targetId: ledger?.targetId,
    targetTitle: ledger?.targetTitle,
    transport: existing ? `mux:resume:${existing.id}` : 'mux',
  });

  let uploadId: string;
  let uploadUrl: string;
  try {
    // Stamp the attempt + target onto the Mux asset so an abandoned upload is attributable
    // to a creator and a release instead of being an anonymous orphan in the Mux dashboard.
    const passthrough = [
      attempt.id ? `ua=${attempt.id}` : '',
      auth.currentUser?.uid ? `uid=${auth.currentUser.uid}` : '',
      ledger?.targetId ? `target=${ledger.targetId}` : '',
      ledger?.surface ? `via=${ledger.surface}` : '',
    ].filter(Boolean).join(';');
    ({ id: uploadId, url: uploadUrl } = existing ?? await createMuxDirectUpload(passthrough));
  } catch (e: any) {
    // Couldn't even mint a Mux upload URL — the server/endpoint is unreachable and NO
    // bytes have been sent. Flag this so uploadVideo() can safely fall back to Firebase
    // Storage (a mid-transfer failure, by contrast, is resumable and must NOT restart).
    if (e && typeof e === 'object') e.muxUnavailable = true;
    attempt.settle('FAILED', e);
    throw e;
  }
  attempt.attach({ transport: `mux:${uploadId}`, muxUploadId: uploadId });
  // Persist so a tab close / crash / network drop mid-upload can be resumed. The
  // Mux url is a resumable GCS endpoint, so re-running UpChunk against it continues
  // from the last byte instead of restarting.
  saveResumable({
    uploadId, uploadUrl,
    fileName: file.name, fileSize: file.size,
    title: file.name.replace(/\.[^.]+$/, ''),
    createdAt: Date.now(), progress: 0,
  });
  const UpChunk = await import('@mux/upchunk');
  await new Promise<void>((resolve, reject) => {
    const upload = UpChunk.createUpload({
      endpoint: uploadUrl,
      file,
      chunkSize: 30720,   // 30 MB chunks — good balance for big files on real networks
      attempts: 6,        // retry each chunk up to 6× before failing
      delayBeforeAttempt: 1, // seconds; UpChunk backs off between retries
    });
    // Expose live progress + Pause/Resume to the publish tray.
    registerTransfer({
      id: uploadId, fileName: file.name, progress: 0, paused: false,
      pause: () => { upload.pause(); updateTransfer(uploadId, { paused: true }); },
      resume: () => { upload.resume(); updateTransfer(uploadId, { paused: false }); },
    });
    upload.on('progress', (e: any) => { const p = Math.round(e.detail); if (onProgress) onProgress(p); updateResumableProgress(p); updateTransfer(uploadId, { progress: p }); attempt.beat(p, Math.round((p / 100) * file.size)); });
    upload.on('success', () => { removeTransfer(uploadId); resolve(); });
    upload.on('error', (e: any) => {
      removeTransfer(uploadId);
      // The upload session exists and the resumable entry is persisted — flag this error
      // as resumable so callers surface it for the ResumeUploadPrompt instead of restarting
      // a whole new (capped, non-crash-safe) Firebase upload from 0%.
      const err = new Error(e?.detail?.message || 'Video upload failed') as any;
      err.resumable = true;
      attempt.settle('FAILED', err);
      reject(err);
    });
  });
  clearResumable();
  attempt.settle('COMPLETED');
  return uploadId;
};

// Resume an interrupted film upload (from the persisted resumable entry + the
// re-selected file). Finishes the Mux upload to the SAME url, then creates the
// video doc owned by the current account and starts Mux transcode polling.
export const resumeVideoUpload = async (
  entry: { uploadId: string; uploadUrl: string; title: string },
  file: File,
  onProgress?: (p: number) => void,
): Promise<string | null> => {
  const uploaderUid = auth.currentUser?.uid;
  if (!uploaderUid) throw new Error('Sign in to resume your upload.');
  await uploadVideoFileMux(file, onProgress, { id: entry.uploadId, url: entry.uploadUrl });
  const id = `vid_${Date.now()}`;
  const newVideo = removeUndefined({
    id,
    ownerId: uploaderUid,
    title: entry.title || 'Untitled Video',
    url: '',
    muxUploadId: entry.uploadId,
    isPrivate: true,   // resumed uploads land as a private draft the owner can publish
    timestamp: Date.now(),
  });
  await setDoc(doc(db, 'videos', id), newVideo as any);
  pollHostedUploadUntilReady(entry.uploadId, async (fields, poster) => {
    await updateDoc(doc(db, 'videos', id), { ...fields, ...(poster ? { thumbnailUrl: poster } : {}) }).catch(() => {});
  }, 450, 4000);
  return id;
};

export const uploadVideo = async (video: Partial<Video>, onProgress?: (p: number) => void): Promise<Video> => {
  if (!auth.currentUser) throw new Error("Must be signed in to upload videos.");
  // Pin ownership to the account that STARTED the upload. A large film can upload
  // for many minutes; if the user hot-switches accounts mid-upload we must NOT
  // re-own the video to whoever is active when it finishes — it stays with the
  // uploader until they delete it.
  const uploaderUid = auth.currentUser.uid;
  const id = `vid_${Date.now()}`;
  const path = `videos/${id}`;

  // Measure the source's real timebase from the local bytes, in parallel with the upload. This is the
  // most accurate moment we will ever have, and it costs no wall-clock: a probe is seconds, the upload
  // is minutes. Without this every consumer falls back to a default block — the bug that made a
  // 102-second teaser occupy a 30-minute FAST slot.
  const timeInfoPromise: Promise<import('./mediaTimebase').TimeInfo> = video.file
    ? extractTimeInfoFromFile(video.file).catch(() => ({ timebase: null, durationSec: 0 }))
    : Promise.resolve({ timebase: null, durationSec: 0 });

  let videoUrl = video.url || '';
  let muxUploadId: string | undefined;
  if (video.file) {
    try {
      // Preferred path: upload directly to Mux (browser → Mux, no Firebase Storage hop)
      muxUploadId = await uploadVideoFileMux(video.file, onProgress);
    } catch (e: any) {
      if (e?.resumable) {
        // The upload started and its resumable entry is persisted — a mid-transfer drop.
        // Surface the error so the global ResumeUploadPrompt can continue from the last
        // byte against the SAME Mux url; do NOT restart a full Firebase upload from 0%
        // (that path is capped and can't survive a crash).
        throw e;
      }
      // Mux endpoint unreachable (no bytes sent) — fall back to Firebase Storage, then
      // trigger Mux URL ingestion after the file is in Storage.
      videoUrl = await uploadFile(`videos/${id}/source_${Date.now().toString(36)}.mp4`, video.file, onProgress);
    }
  }
  
  let thumbUrl = video.thumbnailUrl || '';
  if (video.thumbnailFile) {
    const img = await uploadImageWithDerivatives(`videos/${id}/thumb_${Date.now().toString(36)}`, video.thumbnailFile);
    thumbUrl = img.display;
  }

  let coverUrl = video.coverImageUrl || '';
  if (video.coverImageFile) {
    const img = await uploadImageWithDerivatives(`videos/${id}/cover_${Date.now().toString(36)}`, video.coverImageFile);
    coverUrl = img.display;
  }
  
  // Resolves well before a real upload finishes. A duration with no fps is still recorded — losing
  // the length is what forces consumers back onto a default block.
  const sourceTime = await timeInfoPromise;

  const scheduledRelease = video.isScheduled === true && typeof video.releaseDate === 'number' && video.releaseDate > Date.now() ? video.releaseDate : 0;
  const newVideo: Video = {
    id,
    ownerId: uploaderUid,
    title: video.title || 'Untitled Video',
    url: videoUrl,
    thumbnailUrl: thumbUrl,
    coverImageUrl: coverUrl,
    description: video.description || '',
    price: video.price || 0,
    isPaywalled: video.isPaywalled || false,
    genre: video.genre || 'General',
    artist: auth.currentUser.displayName || 'Artist',
    isPrivate: video.isPrivate || video.visibility === 'UNLISTED' || video.visibility === 'PRIVATE' || false,
    // Unlisted rides on isPrivate: true (never listed, never notified); the rules open it by id.
    ...(video.visibility ? { visibility: video.visibility, unlisted: video.visibility === 'UNLISTED' } : {}),
    timestamp: Date.now(),
    likesCount: 0,
    commentsCount: 0,
    // "Release later": hidden from everyone but the owner until releaseDate (see services/releases/visibility.ts). The sweep
    // (releaseAnnouncer) announces it at release; the immediate follower notification below is skipped for it.
    ...(scheduledRelease ? { isScheduled: true, releaseDate: scheduledRelease, releaseAnnouncement: video.releaseAnnouncement || { enabled: true } } : {}),
    // Store the Mux direct-upload ID so we can resume polling if the tab is
    // refreshed before Mux finishes transcoding a large file.
    ...(muxUploadId ? { muxUploadId } : {}),
    // Real-time cloud recording (live replay) hands us the Mux playback id directly — no file
    // upload, so persist it here so the replay plays immediately.
    ...((video as any).muxPlaybackId ? { muxPlaybackId: (video as any).muxPlaybackId } : {}),
    // Saved live-stream replays surface in Reello's "Past Live Streams".
    ...(video.isLiveRecording ? { isLiveRecording: true } : {}),
    // Reello UGC marker — REQUIRED for the video to show in the Reello feed
    // (RelloView filters by isRello === true). Was being dropped here.
    ...(video.isRello ? { isRello: true } : {}),
    // Fabula-library marker — one uploaded file can surface in Reello, the Fabula
    // video bin, or both; these flags are the routing conditions.
    ...((video as any).isFabula ? { isFabula: true } : {}),
    // Taleo routing: MoviesTVView surfaces videos with subType MOVIE / TV_SERIES.
    ...((video as any).subType ? { subType: (video as any).subType } : {}),
    ...(Array.isArray(video.tags) && video.tags.length ? { tags: video.tags } : {}),
    // The measured timebase wins over a caller-supplied duration; `duration` stays in sync for the
    // many existing readers that only know about whole seconds.
    // Picture shape, so Shorts (vertical/square, ≤3 min — services/reello/shortForm) never sweep in a landscape upload.
    ...(aspectLabel((sourceTime.timebase as any)?.width, (sourceTime.timebase as any)?.height)
      ? { aspectRatio: aspectLabel((sourceTime.timebase as any)?.width, (sourceTime.timebase as any)?.height) }
      : {}),
    ...(sourceTime.timebase
      ? { timebase: sourceTime.timebase, duration: Math.round(sourceTime.timebase.durationSec) }
      : sourceTime.durationSec > 0
        ? { duration: Math.round(sourceTime.durationSec) }
        : (typeof video.duration === 'number' ? { duration: video.duration } : {})),
    // Remix lineage must survive the write — provenance below depends on it.
    ...(video.remixOfVideoId ? { remixOfVideoId: video.remixOfVideoId } : {}),
    // Creator Passport provenance (blueprint 1C.5). For an ORIGINAL upload the record
    // is knowable inline and costs nothing extra. A REMIX needs its source's origin,
    // which is an async read — that case is stamped just after the write below.
    // NB: this is an attribution record, NOT cryptographic proof — see
    // services/creatorPassport.ts before writing any UI copy about it.
    ...(video.remixOfVideoId ? {} : { provenance: buildProvenance({ videoId: id, ownerId: uploaderUid }) }),
  } as any;
  
  // Save to Firestore immediately so the creator can see the video right away.
  try {
    await setDoc(doc(db, 'videos', id), newVideo);
    // Remix uploads: resolve the source's origin and stamp provenance. Fire-and-forget —
    // a failed stamp must never fail an upload that already succeeded.
    if (video.remixOfVideoId) {
      stampVideo(id, uploaderUid, { remixOfVideoId: video.remixOfVideoId }).catch(() => {});
    }
    // New video is new content — notify the creator's followers (unless it's a private upload).
    if (!newVideo.isPrivate && !scheduledRelease) {
      notifyFollowers(uploaderUid, 'CONTENT', 'New Video', `${auth.currentUser.displayName || 'A creator'} posted a new video: ${newVideo.title}`, 'FEED', id, { highlight: true });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
    throw e;
  }

  if (muxUploadId) {
    // Direct-upload path: poll the host (Mux or Bunny) until the video can play.
    // 450 attempts × 4s = 30 minutes — enough for feature-length movie files. Bunny uploads that
    // outlive this tab are finished server-side by the Bunny webhook.
    pollHostedUploadUntilReady(muxUploadId, async (fields, poster) => {
      try {
        await updateDoc(doc(db, 'videos', id), { ...fields, ...(poster && !thumbUrl ? { thumbnailUrl: poster } : {}) });
      } catch {}
      // Re-stamp from the transcoded asset: the host's master playlist DECLARES frame rate and exact VOD
      // duration, so this supersedes the locally measured (possibly fps-estimated) source timebase.
      // Fire-and-forget — a failed stamp must never undo an upload that already succeeded.
      try {
        const info = await extractTimeInfoFromUrl(fields.muxPlaybackId ? `https://stream.mux.com/${fields.muxPlaybackId}.m3u8` : fields.url);
        if (info.timebase) await updateDoc(doc(db, 'videos', id), { timebase: info.timebase, duration: Math.round(info.timebase.durationSec) });
        else if (info.durationSec > 0) await updateDoc(doc(db, 'videos', id), { duration: Math.round(info.durationSec) });
      } catch {}
    }, 450, 4000);
  } else if (videoUrl && !videoUrl.includes('youtube.com') && !videoUrl.includes('youtu.be') && !videoUrl.includes('vimeo.com')) {
    // Firebase Storage fallback path — ingest the URL into Mux in the background.
    (async () => {
      try {
        const muxData = await createMuxAssetFromUrl(videoUrl);
        await updateDoc(doc(db, 'videos', id), {
          ...(muxData.assetId   ? { muxAssetId:    muxData.assetId    } : {}),
          ...(muxData.playbackId ? { muxPlaybackId: muxData.playbackId } : {}),
          muxUploadId: null,
        });
      } catch (err) {
        console.error('Background Mux transcoding failed for video', id, ':', err);
      }
    })();
  }

  return newVideo;
};

// --- Mux Live Streaming ---

const getRequiredIdToken = async (): Promise<string> => {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('Sign in required.');
  return idToken;
};

/** Firebase ID token if the user is signed in, else null. Used by callers that
 *  can attach auth opportunistically (e.g. the Crossover cloud converter). */
export const getOptionalIdToken = async (): Promise<string | null> => {
  try { return (await auth.currentUser?.getIdToken()) || null; } catch { return null; }
};

export const createMuxLiveStream = async (): Promise<{
  streamId: string;
  streamKey: string;
  rtmpUrl: string;
  srtUrl: string;
  playbackId: string | null;
  /** Set when the server streams through Plajah's own origin + Bunny (LIVE_PROVIDER=livewire). */
  playbackUrl?: string | null;
  provider?: 'livewire';
}> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/mux/live/create', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to create live stream' }));
    throw new Error(err.error || 'Could not create the live stream');
  }
  return res.json();
};

export const endMuxLiveStream = async (streamId: string): Promise<{ assetId: string | null; playbackId: string | null }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/mux/live/${streamId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to end stream' }));
    throw new Error(err.error || 'Could not end the live stream');
  }
  const data = await res.json();
  return { assetId: data.assetId ?? null, playbackId: data.playbackId ?? null };
};

export const getMuxLiveStreamStatus = async (streamId: string): Promise<{ status: string; playbackId: string | null }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/mux/live/${streamId}/status`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) throw new Error('Failed to fetch stream status');
  return res.json();
};

export const fetchAllVideos = async (): Promise<Video[]> => {
  const path = 'videos';
  try {
    // No orderBy — avoids composite index requirement on named database; sort in JS instead
    const q = query(collection(db, path), where("isPrivate", "==", false), limit(100));
    const snap = await getDocs(q);
    const videos = filterReleasedVideos(snap.docs.map(d => ({ id: d.id, ...d.data() } as Video)), auth.currentUser?.uid);
    return videos.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 50);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

/** Fetch a single video by id — for deep links (fetchAllVideos only returns the
 *  recent-50, so a shared older video must be fetched directly). */
export const fetchVideoById = async (id: string): Promise<Video | null> => {
  try {
    const snap = await getDoc(doc(db, 'videos', id));
    if (!snap.exists()) return null;
    const v = { id: snap.id, ...snap.data() } as Video;
    // A scheduled video does not exist for anyone but its owner until releaseDate passes.
    return videoVisibleToViewer(v, auth.currentUser?.uid) ? v : null;
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, `videos/${id}`);
    return null;
  }
};

export const checkIfLiked = async (videoId: string) => {
  if (!auth.currentUser) return false;
  const likeId = `${auth.currentUser.uid}_${videoId}`;
  const snap = await getDoc(doc(db, 'videos', videoId, 'likes', likeId));
  return snap.exists();
};

export const fetchUserVideoPlaylists = async (uid: string) => {
  const path = 'video_playlists';
  const q = query(collection(db, path), where('ownerId', '==', uid), orderBy('timestamp', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as VideoPlaylist));
};

export const likeVideo = async (videoId: string) => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const likeId = `${uid}_${videoId}`;
  const path = `videos/${videoId}/likes/${likeId}`;
  try {
    // ONE batch: the anti-abuse rules only allow likesCount +1 when the caller's like edge is
    // created in the same write (firestore.rules videos/{id}; docs/rules-patches/anti-abuse.rules.snippet).
    const likeBatch = writeBatch(db);
    likeBatch.set(doc(db, 'videos', videoId, 'likes', likeId), {
      id: likeId,
      videoId,
      userId: uid,
      timestamp: Date.now()
    });
    likeBatch.update(doc(db, 'videos', videoId), { likesCount: increment(1) });
    await likeBatch.commit();
    // Mirror into the owner's liked-videos list (powers the "Liked videos" surface).
    await setDoc(doc(db, 'users', uid, 'likedVideos', videoId), { videoId, timestamp: Date.now() }).catch(() => {});
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const unlikeVideo = async (videoId: string) => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const likeId = `${uid}_${videoId}`;
  const path = `videos/${videoId}/likes/${likeId}`;
  try {
    // ONE batch: likesCount -1 is only allowed alongside deleting the caller's like edge.
    const unlikeBatch = writeBatch(db);
    unlikeBatch.delete(doc(db, 'videos', videoId, 'likes', likeId));
    unlikeBatch.update(doc(db, 'videos', videoId), { likesCount: increment(-1) });
    await unlikeBatch.commit();
    await deleteDoc(doc(db, 'users', uid, 'likedVideos', videoId)).catch(() => {});
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

/** All videos the current user has liked, newest first (from the mirrored list). */
export const getLikedVideos = async (uid?: string): Promise<Video[]> => {
  const userId = uid || auth.currentUser?.uid;
  if (!userId) return [];
  try {
    const snap = await getDocs(query(collection(db, 'users', userId, 'likedVideos'), orderBy('timestamp', 'desc'), limit(60)));
    const ids = snap.docs.map(d => (d.data() as any).videoId).filter(Boolean);
    return fetchPlaylistVideos(ids);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, `users/${userId}/likedVideos`);
    return [];
  }
};

export const postVideoComment = async (
  videoId: string, text: string, parentId?: string, gifUrl?: string, mediaTimestamp?: number,
  media?: { imageUrl?: string; videoUrl?: string; audioUrl?: string; gifUrl?: string },
) => {
  if (!auth.currentUser) throw new Error('Sign in to comment');
  // Random suffix: two sends in the same millisecond must not overwrite each other.
  const id = `vcom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `videos/${videoId}/comments/${id}`;
  const comment: VideoComment = removeUndefined({
    id,
    videoId,
    userId: auth.currentUser.uid,
    userName: auth.currentUser.displayName || 'User',
    userPhoto: auth.currentUser.photoURL || '',
    text: text || '',
    timestamp: Date.now(),
    parentId: parentId || undefined,
    gifUrl: gifUrl || media?.gifUrl || undefined,
    imageUrl: media?.imageUrl || undefined,
    videoUrl: media?.videoUrl || undefined,
    audioUrl: media?.audioUrl || undefined,
    mediaTimestamp: typeof mediaTimestamp === 'number' && !isNaN(mediaTimestamp) ? mediaTimestamp : undefined,
  });
  // The comment write itself must surface failure, or the UI shows a comment that never saved.
  await setDoc(doc(db, 'videos', videoId, 'comments', id), comment);
  try {
    await updateDoc(doc(db, 'videos', videoId), { commentsCount: increment(1) });

    // Notify video owner
    const videoRef = doc(db, 'videos', videoId);
    const videoSnap = await getDoc(videoRef);
    if (videoSnap.exists() && auth.currentUser) {
      const videoData = videoSnap.data();
      const ownerId = videoData.ownerId || videoData.artistId || videoData.uid;
      if (ownerId && ownerId !== auth.currentUser.uid) {
        createNotification({
          userId: ownerId,
          senderId: auth.currentUser.uid,
          senderName: auth.currentUser.displayName || 'Anonymous',
          senderPhoto: auth.currentUser.photoURL || '',
          type: 'COMMENT',
          title: 'New Video Comment',
          message: `${auth.currentUser.displayName} commented on your video`,
          link: 'VIDEO',
          targetId: videoId
        });
      }
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const listenToVideoComments = (videoId: string, callback: (comments: VideoComment[]) => void) => {
  const q = query(collection(db, 'videos', videoId, 'comments'), orderBy('timestamp', 'desc'));
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map(d => d.data() as VideoComment));
  }, (e) => handleFirestoreError(e, OperationType.LIST, `videos/${videoId}/comments`));
};

export const createVideoPlaylist = async (playlist: Partial<VideoPlaylist>) => {
  if (!auth.currentUser) return;
  const id = `vpl_${Date.now()}`;
  const path = `video_playlists/${id}`;
  const newPlaylist: VideoPlaylist = removeUndefined({
    id,
    ownerId: auth.currentUser!.uid,
    ownerName: auth.currentUser.displayName || 'Creator',
    ownerPhoto: auth.currentUser.photoURL || '',
    title: playlist.title || 'New Playlist',
    description: playlist.description || '',
    videoIds: playlist.videoIds || [],
    thumbnailUrl: playlist.thumbnailUrl || '',
    ...visibilityFields(playlist.visibility
      || (playlist.unlisted ? 'UNLISTED' : (playlist.isPrivate || playlist.isPublic === false) ? 'PRIVATE' : 'PUBLIC'), 'playlist'),
    system: playlist.system,
    updatedAt: Date.now(),
    timestamp: Date.now()
  }) as VideoPlaylist;
  try {
    await setDoc(doc(db, 'video_playlists', id), newPlaylist);
    return newPlaylist;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchVideoPlaylists = async (uid?: string): Promise<VideoPlaylist[]> => {
  const path = 'video_playlists';
  try {
    // No orderBy — avoids composite index requirement on named database; sort in JS instead
    let q;
    if (uid) {
      q = query(collection(db, path), where("ownerId", "==", uid));
    } else {
      q = query(collection(db, path), where("isPublic", "==", true), limit(100));
    }
    const snap = await getDocs(q);
    const playlists = snap.docs.map(d => d.data() as VideoPlaylist);
    return playlists.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 50);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

/** Fetch a single video playlist by id (for the detail view + shared links). */
export const fetchVideoPlaylistById = async (playlistId: string): Promise<VideoPlaylist | null> => {
  try {
    const snap = await getDoc(doc(db, 'video_playlists', playlistId));
    return snap.exists() ? (snap.data() as VideoPlaylist) : null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, `video_playlists/${playlistId}`);
    return null;
  }
};

/** Add a video to a playlist (YouTube "Save to…"). Sets the cover to the first video's thumb. */
export const addVideoToPlaylist = async (playlistId: string, video: Video | string): Promise<void> => {
  if (!auth.currentUser) return;
  const videoId = typeof video === 'string' ? video : video.id;
  const path = `video_playlists/${playlistId}`;
  try {
    const ref = doc(db, 'video_playlists', playlistId);
    const snap = await getDoc(ref);
    const cur = snap.data() as VideoPlaylist | undefined;
    const patch: any = { videoIds: arrayUnion(videoId), updatedAt: Date.now() };
    // First video becomes the cover if none set yet.
    if (cur && (!cur.videoIds || cur.videoIds.length === 0) && !cur.thumbnailUrl && typeof video !== 'string') {
      const thumb = hostedThumbUrl(video as any, 'width=640&height=360&time=5', null, 'png')
        || video.thumbnailUrl || video.coverImageUrl || '';
      if (thumb) patch.thumbnailUrl = thumb;
    }
    await updateDoc(ref, patch);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

/** Remove a video from a playlist. */
export const removeVideoFromPlaylist = async (playlistId: string, videoId: string): Promise<void> => {
  if (!auth.currentUser) return;
  const path = `video_playlists/${playlistId}`;
  try {
    await updateDoc(doc(db, 'video_playlists', playlistId), { videoIds: arrayRemove(videoId), updatedAt: Date.now() });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

/** Patch a playlist's editable fields (title, description, privacy). */
export const updateVideoPlaylist = async (playlistId: string, patch: Partial<VideoPlaylist>): Promise<void> => {
  if (!auth.currentUser) return;
  const path = `video_playlists/${playlistId}`;
  try {
    await updateDoc(doc(db, 'video_playlists', playlistId), removeUndefined({ ...patch, updatedAt: Date.now() }) as any);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

/** Delete a playlist (system playlists like Watch Later are protected in the UI). */
export const deleteVideoPlaylist = async (playlistId: string): Promise<void> => {
  if (!auth.currentUser) return;
  const path = `video_playlists/${playlistId}`;
  try {
    await deleteDoc(doc(db, 'video_playlists', playlistId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

/** Find-or-create the caller's "Watch Later" system playlist, then add the video. */
export const addToWatchLater = async (video: Video | string): Promise<void> => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  try {
    const existing = (await fetchUserVideoPlaylists(uid)).find(p => p.system === 'WATCH_LATER');
    let plId = existing?.id;
    if (!plId) {
      const created = await createVideoPlaylist({ title: 'Watch Later', system: 'WATCH_LATER', isPublic: false, isPrivate: true } as any);
      plId = created?.id;
    }
    if (plId) await addVideoToPlaylist(plId, video);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, 'video_playlists/watch_later');
  }
};

/** The caller's "Watch Later" system playlist, or null if they've never saved anything. */
export const fetchWatchLaterPlaylist = async (): Promise<VideoPlaylist | null> => {
  if (!auth.currentUser) return null;
  try {
    const found = (await fetchUserVideoPlaylists(auth.currentUser.uid)).find(p => p.system === 'WATCH_LATER');
    return found || null;
  } catch {
    return null;
  }
};

/** Remove a video from Watch Later. Silent no-op when the playlist doesn't exist yet. */
export const removeFromWatchLater = async (videoId: string): Promise<void> => {
  const pl = await fetchWatchLaterPlaylist();
  if (pl?.id) await removeVideoFromPlaylist(pl.id, videoId);
};

/**
 * One-tap Watch Later toggle used by video cards.
 * Returns the resulting saved-state so the caller can flip its icon optimistically.
 */
export const toggleWatchLater = async (video: Video | string): Promise<boolean> => {
  if (!auth.currentUser) return false;
  const videoId = typeof video === 'string' ? video : video.id;
  const pl = await fetchWatchLaterPlaylist();
  if (pl?.videoIds?.includes(videoId)) {
    await removeVideoFromPlaylist(pl.id, videoId);
    return false;
  }
  await addToWatchLater(video);
  return true;
};

/** Hydrate a playlist's videoIds into full Video objects, preserving order. */
export const fetchPlaylistVideos = async (videoIds: string[]): Promise<Video[]> => {
  if (!videoIds?.length) return [];
  try {
    const results = await Promise.all(videoIds.map(id => fetchVideoById(id).catch(() => null)));
    return results.filter(Boolean) as Video[];
  } catch {
    return [];
  }
};

// --- BRAND ACCOUNTS & FAN PAGES ---

export const createBrandAccount = async (name: string, description: string = '') => {
  if (!auth.currentUser) return;
  const id = `brand_${Date.now()}`;
  const path = `brand_accounts/${id}`;
  const newBrand: BrandAccount = {
    id,
    name,
    description,
    adminId: auth.currentUser.uid,
    managers: [auth.currentUser.uid],
    brandPages: [],
    managedArtistIds: [],
    timestamp: Date.now()
  };
  try {
    await setDoc(doc(db, 'brand_accounts', id), newBrand);
    
    // Update user profile to include managed brand
    const userRef = doc(db, 'users', auth.currentUser.uid);
    await updateDoc(userRef, {
      managedBrandIds: arrayUnion(id),
      isBrandAdmin: true
    });
    
    return newBrand;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const addBrandManager = async (brandId: string, managerEmail: string) => {
  if (!auth.currentUser) return;
  const path = `brand_accounts/${brandId}`;
  try {
    const r = await fetch('/api/learner-auth/brand-manager', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
      body: JSON.stringify({ brandId, email: managerEmail }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({} as any))).error || 'User not found');
    return true;
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const fetchBrandAccounts = async (): Promise<BrandAccount[]> => {
  if (!auth.currentUser) return [];
  const path = 'brand_accounts';
  try {
    const q = query(collection(db, path), where('managers', 'array-contains', auth.currentUser.uid));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as BrandAccount);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchAllPublicBrandAccounts = async (): Promise<BrandAccount[]> => {
  const path = 'brand_accounts';
  try {
    const q = query(collection(db, path), orderBy('timestamp', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as BrandAccount));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const createFanPage = async (name: string, description: string) => {
  if (!auth.currentUser) return;
  const id = `fanpage_${Date.now()}`;
  const path = `fan_pages/${id}`;
  const newPage: FanPage = {
    id,
    ownerId: auth.currentUser!.uid,
    name,
    description,
    members: [auth.currentUser.uid],
    timestamp: Date.now()
  };
  try {
    await setDoc(doc(db, 'fan_pages', id), newPage);
    return newPage;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchFanPages = async (): Promise<FanPage[]> => {
  const path = 'fan_pages';
  try {
    const q = query(collection(db, path), orderBy('timestamp', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as FanPage);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

// --- LIVE STREAM CONFIG & RANKING ---

export const fetchRankedLiveFeeds = async (uid: string): Promise<LiveFeed[]> => {
  const path = 'live_feeds';
  try {
    const [allFeeds, following] = await Promise.all([
      getDocs(query(collection(db, path), where('isPublic', '==', true), orderBy('timestamp', 'desc'))),
      getDocs(query(collection(db, 'follows'), where('followerId', '==', uid)))
    ]);
    const followedIds = following.docs.map(d => (d.data() as FollowRelation).followingId);
    const userSnap = await getDoc(doc(db, 'users', uid));
    const profile = userSnap.exists() ? userSnap.data() as UserProfile : null;
    const interests = (profile?.publicInterests || []).map(i => i.toLowerCase());
    const feeds = allFeeds.docs.map(d => ({ id: d.id, ...d.data() } as LiveFeed));
    return feeds.sort((a, b) => {
      const aFollowed = followedIds.includes(a.ownerId) ? 1 : 0;
      const bFollowed = followedIds.includes(b.ownerId) ? 1 : 0;
      if (aFollowed !== bFollowed) return bFollowed - aFollowed;
      const aInterest = (a.genre && interests.includes(a.genre.toLowerCase())) ? 1 : 0;
      const bInterest = (b.genre && interests.includes(b.genre.toLowerCase())) ? 1 : 0;
      if (aInterest !== bInterest) return bInterest - aInterest;
      return b.timestamp - a.timestamp;
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const updateLiveStreamConfig = async (config: UserProfile['liveStreamConfig']) => {
  if (!auth.currentUser) return;
  const path = `users/${auth.currentUser.uid}`;
  try {
    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      liveStreamConfig: config
    });
    
    // If active, also publish to live hub
    if (config?.isActive) {
      await publishLiveFeed({
        title: config.title,
        url: config.streamUrl
      });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const searchLiveEvents = async (searchTerm: string): Promise<LiveFeed[]> => {
  const path = 'live_feeds';
  try {
    const q = query(collection(db, path), orderBy('timestamp', 'desc'), limit(100));
    const snap = await getDocs(q);
    const feeds = snap.docs.map(d => ({ id: d.id, ...d.data() } as LiveFeed));
    
    if (!searchTerm) return feeds;
    
    const lowerTerm = searchTerm.toLowerCase();
    return feeds.filter(f => 
      f.title.toLowerCase().includes(lowerTerm) || 
      f.ownerName.toLowerCase().includes(lowerTerm)
    );
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

// --- ADS ---
export const fetchAllAdCampaigns = async (): Promise<AdCampaign[]> => {
  const path = 'ad_campaigns';
  try {
    const q = query(collection(opsDb, path), orderBy('timestamp', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as AdCampaign));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const createAdCampaign = async (campaign: Partial<AdCampaign>) => {
  if (!auth.currentUser) return;
  const path = 'ad_campaigns';
  try {
    const data = removeUndefined({
      ...campaign,
      ownerId: auth.currentUser!.uid,
      timestamp: serverTimestamp(),
      isActive: campaign.isActive ?? true,
      status: 'ACTIVE'
    });
    const docRef = await addDoc(collection(opsDb, path), data);
    return docRef.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const deleteAdCampaign = async (id: string) => {
  const path = `ad_campaigns/${id}`;
  try {
    await deleteDoc(doc(opsDb, 'ad_campaigns', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

// --- CONTENT UPDATES ---
export const updateVideo = async (videoId: string, updates: Partial<Video>) => {
  const path = `videos/${videoId}`;
  try {
    await updateDoc(doc(db, 'videos', videoId), removeUndefined(updates));
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

/**
 * Owner-only: change or cancel a video's "Release later" schedule.
 *  - `{ releaseDate }` (future)  -> (re)schedule, optionally with a new announcement choice.
 *  - `{ publishNow: true }`      -> release immediately; runs the follower notification ONCE (the same one a normal upload
 *    sends), because the sweep only announces scheduled items when their time arrives and will never see this one.
 */
export const rescheduleVideo = async (
  videoId: string,
  change: { publishNow: true } | { releaseDate: number; releaseAnnouncement?: { enabled?: boolean; message?: string } },
): Promise<void> => {
  if (!auth.currentUser) throw new Error('Must be signed in.');
  const ref = doc(db, 'videos', videoId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Video not found.');
  const v = { id: snap.id, ...snap.data() } as Video;
  if (v.ownerId !== auth.currentUser.uid) throw new Error('Only the owner can change a release schedule.');
  if ('publishNow' in change) {
    const wasPending = isFutureReleaseVideo(v);
    await updateDoc(ref, { isScheduled: false, releaseDate: deleteField(), timestamp: Date.now() });
    if (wasPending && !v.isPrivate) {
      notifyFollowers(v.ownerId, 'CONTENT', 'New Video', `${auth.currentUser.displayName || 'A creator'} posted a new video: ${v.title}`, 'FEED', videoId, { highlight: true });
    }
    return;
  }
  if (!(change.releaseDate > Date.now())) throw new Error('Pick a release time in the future, or publish now.');
  await updateDoc(ref, removeUndefined({ isScheduled: true, releaseDate: change.releaseDate, releaseAnnouncement: change.releaseAnnouncement }) as any);
};

export const updateTrack = async (trackId: string, updates: Partial<Track>) => {
  const path = `tracks/${trackId}`;
  try {
    await updateDoc(doc(db, 'tracks', trackId), removeUndefined(updates));
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const fetchFastChannelVideos = async (uid: string): Promise<Video[]> => {
  const path = 'videos';
  try {
    const q = query(collection(db, path), ...videosOwnedBy(uid), where('allowInFastChannel', '==', true));
    const snap = await getDocs(q);
    const videos = filterReleasedVideos(snap.docs.map(d => ({ id: d.id, ...d.data() } as Video)), auth.currentUser?.uid);
    return videos.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

/**
 * Switch an account's FAST channel on or off in the guide.
 *
 * Switching OFF retires the number. That reads as harsh until you follow it through: the
 * tombstone records the owner, so switching back on returns the SAME number rather than a new
 * one, and in the meantime nobody else can be given an address this account's audience already
 * knows. Retirement is how a number is held, not how it is lost.
 *
 * NOTE: account deletion has no flow yet. When one is built it must call retireChannelNumber —
 * without it, a deleted creator's channel number returns to circulation.
 */
export const updateFastChannelEnabled = async (uid: string, enabled: boolean) => {
  await updateUserProfile(uid, { fastChannelEnabled: enabled } as any);
  if (enabled) await assignChannelNumber(uid).catch(() => null);
  else await retireChannelNumber(uid).catch(() => undefined);
};

// ── FAST CHANNEL SCHEDULE ─────────────────────────────────────────────────────

// ─── Channel sources + saved-feed library (channel_sources/{ownerId}) ──
/** The full set — sources (active broadcasts) + savedFeeds (the reusable library). */
export const fetchChannelSourceSet = async (uid: string): Promise<{ sources: ChannelSource[]; savedFeeds: SavedFeed[] }> => {
  try {
    const snap = await getDoc(doc(db, 'channel_sources', uid));
    const data = snap.exists() ? (snap.data() as ChannelSourceSet) : null;
    return {
      sources: Array.isArray(data?.sources) ? data!.sources : [],
      savedFeeds: Array.isArray(data?.savedFeeds) ? data!.savedFeeds : [],
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, `channel_sources/${uid}`);
    return { sources: [], savedFeeds: [] };
  }
};

/** Back-compat: just the active sources. */
export const fetchChannelSources = async (uid: string): Promise<ChannelSource[]> =>
  (await fetchChannelSourceSet(uid)).sources;

/** Every account's currently-live sources (EXTERNAL_LIVE / REELLO_LIVE, isActive) for the TV Live
 *  rails. Firestore can't query inside the `sources[]` array, so we page the collection and flatten
 *  client-side (small N). Members-only sources ride along; the player gates them at play time. */
export const fetchActiveLiveSources = async (max = 120): Promise<{ ownerId: string; source: ChannelSource }[]> => {
  try {
    const snap = await getDocs(query(collection(db, 'channel_sources'), limit(max)));
    const out: { ownerId: string; source: ChannelSource }[] = [];
    // A REELLO_LIVE source can be saved with a blank playback id and "use my active live stream" —
    // those need the owner's liveStreamConfig to become playable, so collect them for a second pass.
    const needResolve: { ownerId: string; source: ChannelSource }[] = [];
    snap.docs.forEach(d => {
      const set = d.data() as ChannelSourceSet;
      const ownerId = (set as any).ownerId || d.id;
      (set.sources || []).forEach(s => {
        if (!s.isActive || (s.type !== 'EXTERNAL_LIVE' && s.type !== 'REELLO_LIVE')) return;
        if (s.url || s.muxPlaybackId) out.push({ ownerId, source: s });
        else if (s.type === 'REELLO_LIVE') needResolve.push({ ownerId, source: s });
      });
    });

    // Fill blank REELLO_LIVE sources from each owner's active live stream (small N; unique owners).
    if (needResolve.length) {
      const owners = Array.from(new Set(needResolve.map(x => x.ownerId)));
      const configs = new Map<string, any>();
      await Promise.all(owners.map(async id => {
        try {
          const us = await getDoc(doc(db, 'users', id));
          configs.set(id, us.exists() ? (us.data() as any)?.liveStreamConfig : null);
        } catch { configs.set(id, null); }
      }));
      needResolve.forEach(({ ownerId, source }) => {
        const lc = configs.get(ownerId);
        if (!lc?.isActive) return;
        const muxPlaybackId = lc.muxPlaybackId || source.muxPlaybackId;
        const url = !muxPlaybackId ? (lc.streamUrl || source.url) : source.url;
        if (muxPlaybackId || url) out.push({ ownerId, source: { ...source, muxPlaybackId, url } });
      });
    }
    return out;
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'channel_sources(active)');
    return [];
  }
};

/** Persist sources + library. `maxSources` caps concurrent broadcasts (3 for a regular account,
 *  higher for BRAND/ORGANIZATION/PARTNER — the caller decides). The library is uncapped. */
export const saveChannelSources = async (ownerId: string, sources: ChannelSource[], savedFeeds: SavedFeed[] = [], maxSources = 3): Promise<void> => {
  try {
    const capped = (sources || []).slice(0, Math.max(1, maxSources)).map(s => removeUndefined({ ...s, updatedAt: Date.now() }));
    const feeds = (savedFeeds || []).map(f => removeUndefined(f));
    await setDoc(doc(db, 'channel_sources', ownerId), { ownerId, sources: capped, savedFeeds: feeds, updatedAt: Date.now() } as any);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `channel_sources/${ownerId}`);
    throw e;
  }
};

// ─── FAST channel identity (fast_channels/{ownerId}) ────────────────────────────
export const fetchFastChannelMeta = async (uid: string): Promise<FastChannel | null> => {
  try {
    const snap = await getDoc(doc(db, 'fast_channels', uid));
    return snap.exists() ? (snap.data() as FastChannel) : null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, `fast_channels/${uid}`);
    return null;
  }
};

const NUMBER_REGISTRY = () => doc(db, 'fast_channel_numbers', 'registry');

const emptyRegistry = (): NumberRegistry => ({ byOwner: {}, retired: {} });

/**
 * Give an account its guide number.
 *
 * The number is an address, so it is handed out ONCE, at creation, and honoured from then on. A
 * single registry document holds every number ever given, live and retired; the transaction reads
 * it, takes the lowest number that has never been handed out, and writes the registry entry and
 * the channel doc together.
 *
 * It has to be a transaction over a registry rather than a query over existing channels. A query
 * lets two simultaneous claimants see the same gap and both take it — and, worse, cannot see the
 * numbers of accounts that have been deleted, which are exactly the ones that must not be reused.
 *
 * Idempotent, and an account returning after deletion is given its own number back.
 */
export const assignChannelNumber = async (uid: string): Promise<number | null> => {
  const channelRef = doc(db, 'fast_channels', uid);
  try {
    return await runTransaction(db, async (tx) => {
      const [regSnap, chSnap] = await Promise.all([tx.get(NUMBER_REGISTRY()), tx.get(channelRef)]);

      const existing = chSnap.exists() ? (chSnap.data() as FastChannel).number : undefined;
      if (typeof existing === 'number') return existing;

      const reg: NumberRegistry = regSnap.exists()
        ? { byOwner: (regSnap.data() as any).byOwner || {}, retired: (regSnap.data() as any).retired || {} }
        : emptyRegistry();

      const n = numberFor(reg, uid);
      const retired = { ...(reg.retired || {}) };
      // Coming back from the dead: the tombstone becomes a live assignment again.
      delete retired[String(n)];

      tx.set(NUMBER_REGISTRY(), {
        byOwner: { ...reg.byOwner, [uid]: n },
        retired,
        updatedAt: Date.now(),
      }, { merge: true });
      tx.set(channelRef, { number: n, updatedAt: Date.now() }, { merge: true });
      return n;
    });
  } catch (e) {
    // A channel with no number shows as unnumbered rather than borrowing a neighbour's.
    handleFirestoreError(e, OperationType.WRITE, 'fast_channel_numbers/registry');
    return null;
  }
};

/**
 * Give an account a SPECIFIC number it asked for.
 *
 * This is the answer to "I want a good number" — additive, and it does not require anyone else's
 * channel to be deleted first. A retired number belonging to someone else is refused at any
 * price: a gap in the guide is usually a tombstone, not an opening.
 */
export const requestChannelNumber = async (uid: string, wanted: number): Promise<
  { ok: true; number: number } | { ok: false; reason: 'taken' | 'reserved' | 'error' }
> => {
  if (!isAllocatableMajor(wanted)) return { ok: false, reason: 'reserved' };
  const channelRef = doc(db, 'fast_channels', uid);
  try {
    return await runTransaction(db, async (tx) => {
      const regSnap = await tx.get(NUMBER_REGISTRY());
      const reg: NumberRegistry = regSnap.exists()
        ? { byOwner: (regSnap.data() as any).byOwner || {}, retired: (regSnap.data() as any).retired || {} }
        : emptyRegistry();

      if (!canClaim(reg, wanted, uid)) return { ok: false as const, reason: 'taken' as const };

      const byOwner = { ...reg.byOwner };
      const retired = { ...(reg.retired || {}) };
      // The number being given up is retired, not freed. Trading up must not put an address
      // somebody memorised back into circulation.
      const previous = byOwner[uid];
      if (typeof previous === 'number' && previous !== wanted) {
        retired[String(previous)] = { ownerId: uid, at: Date.now() };
      }
      byOwner[uid] = wanted;
      delete retired[String(wanted)];

      tx.set(NUMBER_REGISTRY(), { byOwner, retired, updatedAt: Date.now() }, { merge: true });
      tx.set(channelRef, { number: wanted, updatedAt: Date.now() }, { merge: true });
      return { ok: true as const, number: wanted };
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, 'fast_channel_numbers/registry');
    return { ok: false, reason: 'error' };
  }
};

/**
 * Retire an account's number.
 *
 * Called when a channel or account goes away. It is a TOMBSTONE, not a release: the number leaves
 * circulation permanently and is recorded against the account that held it, so nobody inherits an
 * address other people still have written down, and so the same account returning gets its own
 * number back.
 */
export const retireChannelNumber = async (uid: string): Promise<void> => {
  try {
    await runTransaction(db, async (tx) => {
      const regSnap = await tx.get(NUMBER_REGISTRY());
      if (!regSnap.exists()) return;
      const byOwner: Record<string, number> = (regSnap.data() as any).byOwner || {};
      const n = byOwner[uid];
      if (typeof n !== 'number') return;
      const retired = { ...((regSnap.data() as any).retired || {}) };
      retired[String(n)] = { ownerId: uid, at: Date.now() };
      const nextOwners = { ...byOwner };
      delete nextOwners[uid];
      tx.set(NUMBER_REGISTRY(), { byOwner: nextOwners, retired, updatedAt: Date.now() }, { merge: true });
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, 'fast_channel_numbers/registry');
  }
};

/** The whole registry. One document, so the guide costs one read to number every channel. */
export const fetchChannelNumberRegistry = async (): Promise<NumberRegistry> => {
  try {
    const snap = await getDoc(NUMBER_REGISTRY());
    if (!snap.exists()) return emptyRegistry();
    const d = snap.data() as any;
    return { byOwner: d.byOwner || {}, retired: d.retired || {} };
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, 'fast_channel_numbers/registry');
    return emptyRegistry();
  }
};

/**
 * Every account the guide gives a number to.
 *
 * Both sources, because an account can be in the guide on the strength of a live channel alone.
 * Numbering only the FAST owners is how an account ends up with a number in the guide that the
 * registry has never heard of — and therefore one that something else could later be given.
 */
export const fetchGuideAccounts = async (): Promise<GuideAccount[]> => {
  const [listings, feeds] = await Promise.all([
    fetchAllFastChannels(1000),
    fetchLiveFeedsOnce(200),
  ]);
  return guideAccounts(feeds, listings);
};

/**
 * Freeze the numbers every channel already had.
 *
 * The one-time migration. It does NOT hand out fresh numbers: it replays the old read-time
 * algorithm over the full set of enabled channels and writes the result down, so every account
 * keeps the address its audience already knows. The old numbers were never stored anywhere, so
 * recomputing them is the only way to preserve them.
 *
 * Idempotent — a channel that already has a registry entry is left alone, so this can be run
 * again safely and a second run assigns nothing.
 */
export const backfillChannelNumbers = async (): Promise<{ assigned: number; total: number; numbers: Record<string, number> }> => {
  const accounts = await fetchGuideAccounts();
  const reg = await fetchChannelNumberRegistry();

  // Replay over EVERY account in the guide, including ones already in the registry — their
  // numbers have to be part of the picture or the replay would hand their addresses to somebody
  // else.
  const legacy = legacyMajors(accounts.map((a) => ({
    ownerId: a.ownerId,
    name: a.name,
    // A registry entry outranks the stored one: it is what has already been committed to.
    number: reg.byOwner[a.ownerId] ?? a.number,
  })));

  const byOwner = { ...reg.byOwner };
  const retired = { ...(reg.retired || {}) };
  const pending = accounts.filter((a) => typeof reg.byOwner[a.ownerId] !== 'number');

  for (const a of pending) {
    const n = legacy.get(a.ownerId);
    if (typeof n !== 'number') continue;
    byOwner[a.ownerId] = n;
    // If this address was tombstoned by the same account, the tombstone is now redundant.
    if (retired[String(n)]?.ownerId === a.ownerId) delete retired[String(n)];
  }

  if (pending.length) {
    await setDoc(NUMBER_REGISTRY(), { byOwner, retired, updatedAt: Date.now() }, { merge: true });
    // Mirror onto the channel doc where there is one. An account in the guide on a live feed
    // alone has no fast_channels doc, and does not need one — the registry is the source of
    // truth and the mirror is only a convenience for single-channel reads.
    await Promise.all(pending
      .filter((a) => a.sources.some((src) => src.kind === 'fast'))
      .map((a) =>
        setDoc(doc(db, 'fast_channels', a.ownerId), { number: byOwner[a.ownerId], updatedAt: Date.now() }, { merge: true })
          .catch(() => { /* the registry is the source of truth; a failed mirror self-heals */ })));
  }
  return { assigned: pending.length, total: accounts.length, numbers: byOwner };
};

export const saveFastChannelMeta = async (channel: Partial<FastChannel> & { ownerId: string }): Promise<void> => {
  try {
    const now = Date.now();
    const existing = await fetchFastChannelMeta(channel.ownerId);
    const merged: FastChannel = {
      id: channel.ownerId,
      ownerId: channel.ownerId,
      name: channel.name ?? existing?.name ?? 'My Channel',
      subNames: channel.subNames ?? existing?.subNames,
      subLogos: channel.subLogos ?? existing?.subLogos,
      number: channel.number ?? existing?.number,
      category: channel.category ?? existing?.category,
      logoUrl: channel.logoUrl ?? existing?.logoUrl,
      tagline: channel.tagline ?? existing?.tagline,
      description: channel.description ?? existing?.description,
      language: channel.language ?? existing?.language ?? 'en',
      isPublished: channel.isPublished ?? existing?.isPublished ?? true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await setDoc(doc(db, 'fast_channels', channel.ownerId), removeUndefined(merged) as any);
    // Claim an address the first time a channel is saved. Doing it here rather than at first
    // VIEW matters: a number allocated when someone tunes in would depend on who else had tuned
    // in first, which is the behaviour this replaces.
    if (typeof merged.number !== 'number') await assignChannelNumber(channel.ownerId);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `fast_channels/${channel.ownerId}`);
    throw e;
  }
};

export const fetchFastChannelSchedule = async (uid: string): Promise<FastChannelSchedule | null> => {
  try {
    const snap = await getDoc(doc(db, 'fast_channel_schedules', uid));
    if (snap.exists()) return snap.data() as FastChannelSchedule;
    return null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, `fast_channel_schedules/${uid}`);
    return null;
  }
};

/** Follow a channel's schedule while it is being watched: a live cut-in is announced seconds before it airs. */
export const watchFastChannelSchedule = (uid: string, cb: (s: FastChannelSchedule | null) => void): (() => void) =>
  onSnapshot(doc(db, 'fast_channel_schedules', uid), (snap) => cb(snap.exists() ? (snap.data() as FastChannelSchedule) : null), () => {});

// Firestore is initialized without ignoreUndefinedProperties → an `undefined` field THROWS. Playout
// slots carry optional keys (bugLabel, isReplay, weeklySlots, liveSourceKind, …), so deep-strip
// undefined before any schedule write or the whole doc fails to persist.
const stripUndefinedDeep = (v: any): any => {
  if (Array.isArray(v)) return v.map(stripUndefinedDeep);
  if (v && typeof v === 'object') {
    const out: Record<string, any> = {};
    for (const k of Object.keys(v)) { if (v[k] !== undefined) out[k] = stripUndefinedDeep(v[k]); }
    return out;
  }
  return v;
};

export const saveFastChannelSchedule = async (schedule: FastChannelSchedule): Promise<void> => {
  try {
    // Stamp the station's home timezone once, from whoever is editing. Without it each viewer anchors
    // the schedule to their OWN midnight, so two viewers in different zones see different programmes
    // at the same instant and no absolute-time EPG can be published. Never overwrite an existing zone —
    // that would silently re-time a live channel.
    const timezone = schedule.timezone || viewerTimeZone();
    await setDoc(doc(db, 'fast_channel_schedules', schedule.userId), stripUndefinedDeep({ ...schedule, timezone, lastUpdated: Date.now() }));
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `fast_channel_schedules/${schedule.userId}`);
    throw e;
  }
};

// ── RADIO station schedule ──────────────────────────────────────────────────
// A radio station is the SAME linear-slot model as a FAST channel (reuses FastChannelSchedule /
// FastChannelSlot / the shared timeline resolver) but its slots are AUDIO — music tracks, audio
// stingers/station-IDs, ad breaks, and scheduled LIVE audio (a Reello live stream, Live Talk room,
// or podcast episode). Stored in its own collection so TV and Radio run side-by-side (never either/or).
export const fetchRadioSchedule = async (uid: string): Promise<FastChannelSchedule | null> => {
  try {
    const snap = await getDoc(doc(db, 'radio_schedules', uid));
    if (snap.exists()) return snap.data() as FastChannelSchedule;
    return null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, `radio_schedules/${uid}`);
    return null;
  }
};

export const saveRadioSchedule = async (schedule: FastChannelSchedule): Promise<void> => {
  try {
    await setDoc(doc(db, 'radio_schedules', schedule.userId), stripUndefinedDeep({ ...schedule, stationKind: 'radio', lastUpdated: Date.now() }));
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `radio_schedules/${schedule.userId}`);
    throw e;
  }
};

/**
 * Auto-build a radio station schedule from the artist's radio-eligible tracks (falls back to all
 * tracks), interleaving audio stingers every N songs and ad breaks every M songs per radioSettings.
 * Audio tracks become VIDEO slots tagged assetKind:'audio' so the shared resolver plays their url.
 */
export const autoGenerateRadioSchedule = async (uid: string): Promise<FastChannelSchedule> => {
  const [albums, profile, existing] = await Promise.all([
    fetchUserAlbums(uid),
    fetchUserProfile(uid),
    fetchRadioSchedule(uid),
  ]);
  const rs = (profile as any)?.radioSettings || {};
  const stingerFreq = Math.max(1, rs.stingerFrequency || 4);
  const adFreq = Math.max(1, rs.adFrequency || 6);
  const stingers: string[] = rs.stingers || [];
  const adDur = existing?.adDurationSeconds ?? 30;

  const tracks = albums
    .filter(a => a.type === 'MUSIC' || !a.type)
    .flatMap(a => (a.tracks || []).map(t => ({ ...t, albumTitle: a.title })))
    .filter(canAirTrack);
  const eligible = tracks.filter(t => (t as any).isRadioEligible);
  const pool = (eligible.length ? eligible : tracks).filter(t => (t as any).url || (t as any).audioUrl);

  const slots: FastChannelSlot[] = [];
  let order = 0, sinceSting = 0, sinceAd = 0;
  for (const t of pool) {
    slots.push({
      id: `rslot_${order}`, type: 'VIDEO', order, assetKind: 'audio',
      videoId: t.id, videoUrl: (t as any).url || (t as any).audioUrl || '',
      videoTitle: t.title || 'Track', videoThumbnail: (t as any).coverArt || (t as any).artworkUrl,
      videoDurationSeconds: Math.round(Number((t as any).duration) || 0) > 0 ? Math.round(Number((t as any).duration)) : 210,
      sourceUserId: uid,
    });
    order++; sinceSting++; sinceAd++;
    if (stingers.length && sinceSting >= stingerFreq) {
      const url = stingers[order % stingers.length];
      slots.push({ id: `rslot_${order}`, type: 'BUMPER', order, assetKind: 'audio', bumperUrl: url, bumperTitle: 'Station ID', bumperDurationSeconds: 8 });
      order++; sinceSting = 0;
    }
    if (sinceAd >= adFreq) {
      slots.push({ id: `rslot_${order}`, type: 'AD_BREAK', order, adDurationSeconds: adDur });
      order++; sinceAd = 0;
    }
  }

  const schedule: FastChannelSchedule = {
    userId: uid, slots,
    adFrequencyMinutes: existing?.adFrequencyMinutes ?? 20,
    adDurationSeconds: adDur,
    commercialFree: existing?.commercialFree ?? false,
    loopSchedule: true, autoGenerated: true, includePublicDomain: false,
    stationKind: 'radio', lastUpdated: Date.now(),
  };
  await saveRadioSchedule(schedule);
  return schedule;
};

/**
 * The FAST-channel flywheel: when a live stream ends and its replay is saved, append it to the
 * owner's FAST channel so their channel keeps playing (an individual stream is attributed to the
 * user's channel, not a one-off guide row). Enables + publishes the channel on first use. Called
 * from the end-of-stream save when the "Add to my channel" toggle is on. Non-fatal.
 */
export const addReplayToFastChannel = async (uid: string, video: Partial<Video>): Promise<void> => {
  if (!uid || !video?.id) return;
  try {
    // Real length only when known (>0); else the 30-min default. NOT `Math.max(1,…) || 1800`, which
    // silently stored 1 second for unknown durations and broke the whole schedule's timing.
    const measuredDuration = Math.round(exactDurationSec(video as any));
    const durationSeconds = measuredDuration > 0 ? measuredDuration : 1800;
    const slot: FastChannelSlot = {
      id: `v_${video.id}`,
      type: 'VIDEO',
      order: 0, // fixed below to the tail
      videoId: video.id,
      videoUrl: hostedStreamUrl(video as any),
      videoTitle: video.title || 'Live Replay',
      videoThumbnail: (video as any).thumbnailUrl || (video as any).coverImageUrl,
      videoDurationSeconds: durationSeconds,
      // Saved live streams from Reello air as a REPLAY — the playout shows a corner "REPLAY" bug.
      isReplay: true,
      bugLabel: 'REPLAY',
    };
    const existing = await fetchFastChannelSchedule(uid).catch(() => null);
    let schedule: FastChannelSchedule;
    if (existing && Array.isArray(existing.slots)) {
      schedule = { ...existing, slots: [...existing.slots, { ...slot, order: existing.slots.length }] };
    } else {
      schedule = {
        userId: uid,
        slots: [{ ...slot, order: 0 }],
        adFrequencyMinutes: 0,
        adDurationSeconds: 0,
        commercialFree: true,
        loopSchedule: true,
        autoGenerated: false,
        includePublicDomain: false,
      } as FastChannelSchedule;
    }
    await saveFastChannelSchedule(schedule);
    // Enable + publish the channel + bind its guide channel number, so it appears as the user's
    // channel in the Live Hub with a stable number.
    await updateFastChannelEnabled(uid, true).catch(() => {});
    await saveFastChannelMeta({ ownerId: uid, isPublished: true }).catch(() => {});
    await allocateChannelNumber(uid).catch(() => {});
  } catch (e) {
    console.warn('[fast] addReplayToFastChannel failed', e);
  }
};

/** Append one slot to the account's FAST channel schedule (creating + publishing it on first use). */
const appendFastSlot = async (uid: string, slot: FastChannelSlot): Promise<void> => {
  const existing = await fetchFastChannelSchedule(uid).catch(() => null);
  const schedule: FastChannelSchedule = (existing && Array.isArray(existing.slots))
    ? { ...existing, slots: [...existing.slots, { ...slot, order: existing.slots.length }] }
    : { userId: uid, slots: [{ ...slot, order: 0 }], adFrequencyMinutes: 20, adDurationSeconds: 60, commercialFree: false, loopSchedule: true, autoGenerated: false, includePublicDomain: false } as FastChannelSchedule;
  await saveFastChannelSchedule(schedule);
  await updateFastChannelEnabled(uid, true).catch(() => {});
  await saveFastChannelMeta({ ownerId: uid, isPublished: true }).catch(() => {});
  await allocateChannelNumber(uid).catch(() => {});
};

/** Add a Reello video to the account's FAST channel (from the Asset Manager). Live recordings get the
 *  REPLAY bug; everything else airs as a normal programme. */
export const addVideoToFastChannel = async (uid: string, video: Partial<Video>): Promise<void> => {
  if (!uid || !video?.id) return;
  try {
    const measuredDuration = Math.round(exactDurationSec(video as any));
    const durationSeconds = measuredDuration > 0 ? measuredDuration : 1800;
    const isReplay = !!(video as any).isLiveRecording;
    await appendFastSlot(uid, {
      id: `v_${video.id}_${Date.now()}`, type: 'VIDEO', order: 0,
      videoId: video.id,
      videoUrl: hostedStreamUrl(video as any),
      videoTitle: video.title || 'Programme',
      videoThumbnail: (video as any).thumbnailUrl || (video as any).coverImageUrl,
      videoDurationSeconds: durationSeconds,
      isReplay: isReplay || undefined,
      bugLabel: isReplay ? 'REPLAY' : undefined,
    });
  } catch (e) { console.warn('[fast] addVideoToFastChannel failed', e); }
};

/** Add a live source (a Reello live stream) to the account's FAST channel as a scheduled LIVE slot. */
export const addLiveToFastChannel = async (uid: string, live: { streamId?: string; url?: string; title?: string; maxDurationSeconds?: number }): Promise<void> => {
  if (!uid) return;
  try {
    await appendFastSlot(uid, {
      id: `live_${live.streamId || Date.now()}`, type: 'LIVE_INTERRUPT', order: 0,
      liveSourceKind: 'reello_live', liveSourceId: live.streamId, liveSourceUrl: live.url,
      liveSourceTitle: live.title || 'Live', videoTitle: live.title || 'Live',
      liveInterruptMaxDurationSeconds: live.maxDurationSeconds || 3600,
      bugLabel: 'LIVE',
    });
  } catch (e) { console.warn('[fast] addLiveToFastChannel failed', e); }
};

/**
 * Bind a persistent, guide-style CHANNEL NUMBER to an account (the "major" number; a user's
 * individual feeds/sources become sub-channels N.1, N.2 in the UI). Idempotent — returns the
 * existing number if already assigned. Allocated sequentially from a global counter, capped at 5
 * digits (99999) for now. For very large scale this single counter can later shard, but assignment
 * is rare (once per account when it first gets a channel), so contention is minimal.
 */
export const allocateChannelNumber = async (uid: string): Promise<number | null> => {
  if (!uid) return null;
  try {
    const existing = await fetchFastChannelMeta(uid).catch(() => null);
    if (existing && typeof existing.number === 'number') return existing.number;
    const counterRef = doc(db, 'counters', 'liveChannelNumber');
    const num = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const cur = snap.exists() ? ((snap.data() as any).value || 0) : 0;
      const next = Math.min(cur + 1, 99999);
      tx.set(counterRef, { value: next }, { merge: true });
      return next;
    });
    await saveFastChannelMeta({ ownerId: uid, number: num });
    return num;
  } catch (e) {
    console.warn('[channel] allocateChannelNumber failed', e);
    return null;
  }
};

/** Let an account name its channel (shown in the guide instead of their display name). */
export const setChannelName = async (uid: string, name: string): Promise<void> => {
  if (!uid) return;
  // Let permission/network failures reach the caller so an inline editor never claims an update
  // succeeded when Firestore rejected it. Firestore rules enforce that uid is the signed-in owner.
  await saveFastChannelMeta({ ownerId: uid, name: (name || '').trim().slice(0, 60) });
};

/** Name ONE of an account's sub-channels (N.1, N.2…) without touching the others or the account name.
 *  Reads the current map first so a second rename adds to it rather than replacing it. */
export const setChannelSubName = async (uid: string, subId: string, name: string): Promise<void> => {
  if (!uid || !subId) return;
  const existing = await fetchFastChannelMeta(uid).catch(() => null);
  const subNames = { ...(existing?.subNames || {}) };
  const clean = (name || '').trim().slice(0, 60);
  if (clean) subNames[subId] = clean; else delete subNames[subId];
  await saveFastChannelMeta({ ownerId: uid, subNames });
};

/** Upload a channel logo to the owner's own storage folder; returns its URL. */
export const uploadChannelLogo = async (uid: string, file: File | Blob): Promise<string> => {
  if (!uid) throw new Error('Sign in to change a channel logo.');
  const type = (file as any).type || '';
  if (!/^image\/(png|jpe?g|webp|gif|svg\+xml)$/i.test(type)) throw new Error('Choose a PNG, JPG, WebP or SVG image.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Logo must be under 5 MB.');
  const ext = type.split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg');
  return uploadFile(`users/${uid}/channel-logos/${Date.now()}.${ext}`, file);
};

/** Set (or clear, with null) the logo of ONE sub-channel without touching the others. */
export const setChannelSubLogo = async (uid: string, subKey: string, url: string | null): Promise<void> => {
  if (!uid || !subKey) return;
  const existing = await fetchFastChannelMeta(uid).catch(() => null);
  const subLogos = { ...(existing?.subLogos || {}) };
  if (url) subLogos[subKey] = url; else delete subLogos[subKey];
  await saveFastChannelMeta({ ownerId: uid, subLogos });
};

/** The account-wide default logo (every channel of the account that has no logo of its own). */
export const setChannelAccountLogo = async (uid: string, url: string | null): Promise<void> => {
  if (!uid) return;
  await saveFastChannelMeta({ ownerId: uid, logoUrl: url || '' });
};

export const scheduleLiveInterrupt = async (uid: string, scheduledAt: number, maxDurationSeconds: number, membersOnly = false): Promise<void> => {
  const scheduleRef = doc(db, 'fast_channel_schedules', uid);
  try {
    await updateDoc(scheduleRef, {
      pendingLiveInterrupt: { scheduledAt, maxDurationSeconds, membersOnly },
      lastUpdated: Date.now(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `fast_channel_schedules/${uid}`);
    throw e;
  }
};

export const clearLiveInterrupt = async (uid: string): Promise<void> => {
  try {
    await updateDoc(doc(db, 'fast_channel_schedules', uid), {
      pendingLiveInterrupt: null,
      lastUpdated: Date.now(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `fast_channel_schedules/${uid}`);
  }
};

/**
 * Auto-generates a looping 24/7 schedule from the user's FAST channel videos.
 * Inserts ad breaks at the configured frequency. Bumpers wrap each content block.
 */
export const autoGenerateFastChannelSchedule = async (uid: string): Promise<FastChannelSchedule> => {
  const [videos, bumpers, existing] = await Promise.all([
    fetchFastChannelVideos(uid),
    fetchChannelBumpers(uid),
    fetchFastChannelSchedule(uid),
  ]);

  const adFreq = existing?.adFrequencyMinutes ?? 20;
  const adDur = existing?.adDurationSeconds ?? 60;
  const commercialFree = existing?.commercialFree ?? false;   // no ad breaks when true
  const includePublicDomain = existing?.includePublicDomain ?? false;

  // Shuffle so every generation REORDERS the programming (Fisher-Yates; Math.random ok in app runtime).
  for (let i = videos.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [videos[i], videos[j]] = [videos[j], videos[i]];
  }

  const slots: FastChannelSlot[] = [];
  let order = 0;
  let minutesSinceLastAd = 0;

  const introBumper = bumpers.find(b => b.type === 'INTRO');
  const outroBumper = bumpers.find(b => b.type === 'OUTRO');
  const stationId = bumpers.find(b => b.type === 'STATION_ID');

  // Station ID at start
  if (stationId) {
    slots.push({ id: `slot_${order}`, type: 'BUMPER', order, bumperId: stationId.id, bumperUrl: stationId.url, bumperTitle: stationId.title, bumperDurationSeconds: stationId.durationSeconds });
    order++;
  }

  // Build one programme block (intro/video/outro/ad) and account its real running time.
  let totalSec = 0;
  const DAY_SEC = 86400;
  const MAX_SLOTS = 500;                       // keep the schedule doc well under Firestore's 1MB
  const pushVideo = (video: any) => {
    const measured = Math.round(exactDurationSec(video as any));
    const durationSec = measured > 0 ? measured : (Math.round(Number((video as any).duration) || 0) > 0 ? Math.round(Number((video as any).duration)) : 1800);
    if (introBumper) {
      const bd = introBumper.durationSeconds || 5;
      slots.push({ id: `slot_${order}`, type: 'BUMPER', order, bumperId: introBumper.id, bumperUrl: introBumper.url, bumperTitle: introBumper.title, bumperDurationSeconds: bd });
      order++; totalSec += bd;
    }
    const isPD = includePublicDomain && (video as any).license === 'CC0';
    const videoSlot: FastChannelSlot = {
      id: `slot_${order}`,
      type: isPD ? 'PUBLIC_DOMAIN' : 'VIDEO',
      order,
      videoId: video.id,
      videoUrl: hostedStreamUrl(video as any) || video.url,
      videoTitle: video.title,
      videoThumbnail: video.thumbnailUrl || video.coverImageUrl,
      videoDurationSeconds: durationSec,
      sourceUserId: uid,
      isPublicDomain: isPD || undefined,
    };
    if (video.adMarkers?.length) videoSlot.adMarkersSeconds = video.adMarkers.map((m: any) => m.time);
    slots.push(videoSlot); order++; totalSec += durationSec;
    if (outroBumper) {
      const bd = outroBumper.durationSeconds || 5;
      slots.push({ id: `slot_${order}`, type: 'BUMPER', order, bumperId: outroBumper.id, bumperUrl: outroBumper.url, bumperTitle: outroBumper.title, bumperDurationSeconds: bd });
      order++; totalSec += bd;
    }
    minutesSinceLastAd += durationSec / 60;
    if (!commercialFree && minutesSinceLastAd >= adFreq) {
      const last = slots[slots.length - 1];
      if (!last || last.type !== 'AD_BREAK') {
        slots.push({ id: `slot_${order}`, type: 'AD_BREAK', order, adDurationSeconds: adDur });
        order++; totalSec += adDur;
      }
      minutesSinceLastAd = 0;
    }
  };

  // ── Program-director scheduling ──────────────────────────────────────────────────────────────
  // The day is built as 3-HOUR BLOCKS whose order is randomised, so a channel doesn't play the same
  // run every cycle. A small library simply repeats within a block (short-form airing a few times an
  // hour is normal for a linear channel), and when the catalogue can't carry a block we schedule
  // PLAJAH FM as programming — chunked by the channel's ad frequency so commercials still run inside
  // it. That way the 24h grid is always filled with something real, never dead air.
  const BLOCK_SEC = 3 * 3600;
  const catalogueSec = videos.reduce((a, v) => {
    const d = Math.round(exactDurationSec(v as any)) || Math.round(Number((v as any).duration) || 0);
    return a + (d > 0 ? d : 1800);
  }, 0);
  const fmChunkSec = Math.max(300, Math.min(3600, Math.round(adFreq * 60))); // an FM stretch between ads

  const pushFmBlock = (sec: number) => {
    slots.push({ id: `slot_${order}`, type: 'FM_BLOCK', order, videoTitle: 'Plajah FM', videoDurationSeconds: Math.round(sec) });
    order++; totalSec += Math.round(sec);
  };
  const pushAd = () => {
    if (commercialFree) return;
    const last = slots[slots.length - 1];
    if (last && last.type === 'AD_BREAK') return; // NEVER place two ad breaks in a row
    slots.push({ id: `slot_${order}`, type: 'AD_BREAK', order, adDurationSeconds: adDur });
    order++; totalSec += adDur; minutesSinceLastAd = 0;
  };

  /** Build one ~3h block. `seed` rotates/varies the running order so blocks differ from each other. */
  const buildBlock = (seed: number) => {
    const blockStart = totalSec;
    if (videos.length) {
      const shift = seed % videos.length;
      let rotated = [...videos.slice(shift), ...videos.slice(0, shift)];
      // Every other block reverses, so repeats of a small library don't feel identical.
      if (seed % 2 === 1) rotated = rotated.slice().reverse();
      let guard = 0;
      while (totalSec - blockStart < BLOCK_SEC && slots.length < MAX_SLOTS && guard < 200) {
        for (const v of rotated) {
          if (totalSec - blockStart >= BLOCK_SEC || slots.length >= MAX_SLOTS) break;
          pushVideo(v);
        }
        guard++;
        // After a full pass, drop in an FM stretch before repeating — only add an ad if enough program time elapsed
        if (totalSec - blockStart < BLOCK_SEC && slots.length < MAX_SLOTS) {
          if (!commercialFree && minutesSinceLastAd >= adFreq) pushAd();
          pushFmBlock(Math.min(fmChunkSec, BLOCK_SEC - (totalSec - blockStart)));
        }
      }
    }
    // No content at all (or the block still has room): fill with FM programming, ad-broken per settings.
    let fmGuard = 0;
    while (totalSec - blockStart < BLOCK_SEC && slots.length < MAX_SLOTS && fmGuard < 40) {
      const room = BLOCK_SEC - (totalSec - blockStart);
      pushFmBlock(Math.min(fmChunkSec, room));
      if (BLOCK_SEC - (totalSec - blockStart) > adDur && minutesSinceLastAd >= adFreq) pushAd();
      fmGuard++;
    }
  };

  // Build the day out of blocks, then air them in a RANDOM order.
  const blockCount = Math.max(1, Math.ceil(DAY_SEC / BLOCK_SEC)); // 8 × 3h = 24h
  const seeds = Array.from({ length: blockCount }, (_, i) => i);
  for (let i = seeds.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [seeds[i], seeds[j]] = [seeds[j], seeds[i]]; }
  for (const seed of seeds) {
    if (totalSec >= DAY_SEC || slots.length >= MAX_SLOTS) break;
    buildBlock(seed);
  }

  const cleanSlots = sanitizeScheduleForPlayout(slots, videos as any);

  const schedule: FastChannelSchedule = {
    userId: uid,
    slots: cleanSlots,
    adFrequencyMinutes: adFreq,
    adDurationSeconds: adDur,
    commercialFree,
    loopSchedule: true,
    autoGenerated: true,
    includePublicDomain,
    lastUpdated: Date.now(),
  };

  await saveFastChannelSchedule(schedule);
  return schedule;
};

/**
 * One-tap FAST channel activation — the "don't make them think about it" path. Flipping the channel
 * ON should immediately give a creator a real, playable, published channel; everything after is
 * optional manual control (rearrange slots, prune videos, ads/bumpers in the manager).
 *   1. sets fastChannelEnabled (so it shows in the Live rails),
 *   2. creates the channel identity (fast_channels meta, published) if absent — powers the EPG +
 *      carriage feeds and a real channel name,
 *   3. seeds content: if nothing is opted in yet, auto-opts-in up to `seedLimit` of their most recent
 *      playable videos (they can toggle any off afterward),
 *   4. auto-generates the looping schedule.
 * Idempotent: re-running won't clobber a name they've set or re-seed once videos are opted in.
 */
export const activateFastChannel = async (
  uid: string,
  opts: { displayName?: string; seedLimit?: number } = {},
): Promise<{ schedule: FastChannelSchedule | null; seededVideoCount: number }> => {
  const seedLimit = Math.max(1, Math.min(opts.seedLimit ?? 100, 400)); // Firestore batch cap is 500
  await updateFastChannelEnabled(uid, true);

  // Channel identity — create once, never overwrite a name/logo they've already set.
  const meta = await fetchFastChannelMeta(uid);
  if (!meta) {
    await saveFastChannelMeta({
      ownerId: uid,
      name: opts.displayName ? `${opts.displayName}'s Channel` : 'My Channel',
      isPublished: true,
    });
  }

  // Seed content on first activation so the channel isn't empty — opt in recent playable videos.
  let optedIn = await fetchFastChannelVideos(uid);
  let seededVideoCount = 0;
  if (optedIn.length === 0) {
    const all = await fetchUserVideos(uid);
    const playable = all.filter(v => (v as any).muxPlaybackId || v.url).slice(0, seedLimit);
    if (playable.length) {
      const batch = writeBatch(db);
      playable.forEach(v => batch.update(doc(db, 'videos', v.id), { allowInFastChannel: true } as any));
      await batch.commit();
      optedIn = playable;
      seededVideoCount = playable.length;
    }
  }

  const schedule = optedIn.length > 0 ? await autoGenerateFastChannelSchedule(uid) : null;
  return { schedule, seededVideoCount };
};

// ── CHANNEL BUMPERS ───────────────────────────────────────────────────────────

export const fetchChannelBumpers = async (uid: string): Promise<ChannelBumper[]> => {
  try {
    const q = query(collection(db, 'channel_bumpers'), where('userId', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as ChannelBumper));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'channel_bumpers');
    return [];
  }
};

export const saveChannelBumper = async (bumper: Omit<ChannelBumper, 'id'> & { id?: string }): Promise<ChannelBumper> => {
  const id = bumper.id || `bumper_${auth.currentUser!.uid}_${Date.now()}`;
  const full: ChannelBumper = { ...bumper, id };
  try {
    await setDoc(doc(db, 'channel_bumpers', id), full);
    return full;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `channel_bumpers/${id}`);
    throw e;
  }
};

export const deleteChannelBumper = async (bumperId: string): Promise<void> => {
  try {
    await deleteDoc(doc(db, 'channel_bumpers', bumperId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `channel_bumpers/${bumperId}`);
  }
};

// ── FAST CHANNEL ASSET SHARING ────────────────────────────────────────────────

export const grantFastChannelAccess = async (grant: Omit<FastChannelAssetGrant, 'id' | 'timestamp'>): Promise<FastChannelAssetGrant> => {
  if (!auth.currentUser) throw new Error('Not authenticated');
  const id = `grant_${auth.currentUser.uid}_${grant.toUserId}_${Date.now()}`;
  const full: FastChannelAssetGrant = { ...grant, id, timestamp: Date.now() };
  try {
    await setDoc(doc(db, 'fast_channel_access', id), full);
    return full;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `fast_channel_access/${id}`);
    throw e;
  }
};

export const revokeGrantedFastChannelAccess = async (grantId: string): Promise<void> => {
  try {
    await deleteDoc(doc(db, 'fast_channel_access', grantId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `fast_channel_access/${grantId}`);
  }
};

/** Fetch all grants I have issued (from me → others) */
export const fetchMyFastChannelGrants = async (uid: string): Promise<FastChannelAssetGrant[]> => {
  try {
    const q = query(collection(db, 'fast_channel_access'), where('fromUserId', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as FastChannelAssetGrant);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'fast_channel_access');
    return [];
  }
};

/** Fetch all assets that have been granted TO a given user's FAST channel */
export const fetchGrantedFastChannelAssets = async (uid: string): Promise<FastChannelAssetGrant[]> => {
  try {
    const [personal, global] = await Promise.all([
      getDocs(query(collection(db, 'fast_channel_access'), where('toUserId', '==', uid), where('isActive', '==', true))),
      getDocs(query(collection(db, 'fast_channel_access'), where('toUserId', '==', '*'), where('isActive', '==', true))),
    ]);
    return [
      ...personal.docs.map(d => d.data() as FastChannelAssetGrant),
      ...global.docs.map(d => d.data() as FastChannelAssetGrant),
    ];
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'fast_channel_access');
    return [];
  }
};

// ── FAST CHANNEL PLATFORM LIBRARY ─────────────────────────────────────────────

export const fetchFastChannelLibrary = async (): Promise<FastChannelLibraryEntry[]> => {
  try {
    const snap = await getDocs(collection(db, 'fast_channel_library'));
    return snap.docs.map(d => d.data() as FastChannelLibraryEntry);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'fast_channel_library');
    return [];
  }
};

export const addToFastChannelLibrary = async (video: Video, isPaid: boolean = false, pricePerMonth?: number): Promise<void> => {
  if (!auth.currentUser) return;
  const id = `lib_${video.id}`;
  const entry: FastChannelLibraryEntry = {
    id,
    videoId: video.id,
    videoTitle: video.title,
    videoUrl: video.url || '',
    thumbnailUrl: video.thumbnailUrl || video.coverImageUrl || '',
    genre: video.genre,
    tags: video.tags,
    ownerUserId: auth.currentUser.uid,
    ownerName: auth.currentUser.displayName || '',
    isPublicDomain: false,
    isPaid,
    pricePerMonth,
    timestamp: Date.now(),
  };
  try {
    await setDoc(doc(db, 'fast_channel_library', id), entry);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `fast_channel_library/${id}`);
  }
};

export const removeFromFastChannelLibrary = async (videoId: string): Promise<void> => {
  try {
    await deleteDoc(doc(db, 'fast_channel_library', `lib_${videoId}`));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `fast_channel_library/lib_${videoId}`);
  }
};

export const updateVideoSettings = async (videoId: string, settings: Partial<Video>) => {
  const path = `videos/${videoId}`;
  try {
    await updateDoc(doc(db, 'videos', videoId), removeUndefined(settings));
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const updateOnboardingStatus = async (uid: string, completed: boolean) => {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), { 
      hasCompletedOnboarding: completed,
      onboardingStartTimestamp: Date.now()
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const updateTooltipSettings = async (uid: string, enabled: boolean) => {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), { tooltipsEnabled: enabled });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const fetchUserAlbums = async (userId: string): Promise<Album[]> => {
  const path = 'albums';
  try {
    const q = query(collection(db, path), where('ownerId', '==', userId), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as Album);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const subscribeToMailingList = async (artistId: string) => {
  if (!auth.currentUser) return;
  const subscriberId = auth.currentUser.uid;
  const id = `${artistId}_${subscriberId}`;
  const path = `mailing_lists/${id}`;
  try {
    const subscriber: MailingListSubscriber = {
      id,
      artistId,
      subscriberId,
      subscriberEmail: auth.currentUser.email || '',
      subscriberName: auth.currentUser.displayName || 'Anonymous',
      timestamp: Date.now()
    };
    await setDoc(doc(db, 'mailing_lists', id), subscriber);
    
    // Update artist's subscriber count
    const artistRef = doc(db, 'users', artistId);
    await updateDoc(artistRef, {
      mailingListCount: increment(1)
    });
    
    return true;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const unsubscribeFromMailingList = async (artistId: string) => {
  if (!auth.currentUser) return;
  const id = `${artistId}_${auth.currentUser.uid}`;
  const path = `mailing_lists/${id}`;
  try {
    await deleteDoc(doc(db, 'mailing_lists', id));
    
    const artistRef = doc(db, 'users', artistId);
    await updateDoc(artistRef, {
      mailingListCount: increment(-1)
    });
    
    return true;
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const isSubscribedToMailingList = async (artistId: string): Promise<boolean> => {
  if (!auth.currentUser) return false;
  const id = `${artistId}_${auth.currentUser.uid}`;
  const d = await getDoc(doc(db, 'mailing_lists', id));
  return d.exists();
};

export const fetchMailingListSubscribers = async (artistId: string): Promise<MailingListSubscriber[]> => {
  const path = 'mailing_lists';
  try {
    const q = query(collection(db, path), where('artistId', '==', artistId), orderBy('timestamp', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as MailingListSubscriber);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const importMailingList = async (artistId: string, emails: { email: string, name?: string }[]) => {
  const path = 'mailing_lists';
  try {
    const promises = emails.map(entry => {
      const id = `${artistId}_${entry.email.replace(/[^a-zA-Z0-9]/g, '_')}`;
      return setDoc(doc(db, path, id), {
        artistId,
        subscriberEmail: entry.email,
        subscriberName: entry.name || entry.email.split('@')[0],
        timestamp: Date.now()
      });
    });
    await Promise.all(promises);
    
    // Update artist's mailing list count
    const artistRef = doc(db, 'users', artistId);
    await updateDoc(artistRef, {
      mailingListCount: increment(emails.length)
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const sendNewsletter = async (newsletter: Omit<Newsletter, 'id' | 'timestamp' | 'sentCount'>) => {
  if (!auth.currentUser) return;
  const id = `news_${Date.now()}`;
  const path = `newsletters/${id}`;
  try {
    // 1. Get all subscribers
    const subscribers = await fetchMailingListSubscribers(newsletter.artistId);
    
    const newNewsletter: Newsletter = {
      ...newsletter,
      id,
      timestamp: Date.now(),
      sentCount: subscribers.length
    };
    
    await setDoc(doc(db, 'newsletters', id), newNewsletter);
    
    // In a real app, this would trigger a Cloud Function to actually send emails
    // For now we just record it in the database
    
    return newNewsletter;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchNewsletters = async (artistId: string): Promise<Newsletter[]> => {
  const path = 'newsletters';
  try {
    const q = query(collection(db, path), where('artistId', '==', artistId), orderBy('timestamp', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as Newsletter);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

// --- SYSTEM ADMINISTRATION ---

export const updateCloudAlbum = async (albumId: string, updates: Partial<Album>) => {
  if (!auth.currentUser) return;
  const path = `albums/${albumId}`;
  try {
    await updateDoc(doc(db, 'albums', albumId), removeUndefined(updates));
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

/** Everyone listable. `admin` (platform admin screens only) also returns unlisted accounts with
 *  their private fields, which the rules refuse to anyone else. */
export const fetchAllUsers = async (opts: { admin?: boolean } = {}): Promise<UserProfile[]> => {
  const path = 'users';
  try {
    const q = opts.admin
      ? query(collection(db, path), orderBy('displayName', 'asc'))
      : query(collection(db, path), where('listable', '==', true), orderBy('displayName', 'asc'));
    const snap = await getDocs(q);
    const users = snap.docs.map(d => ({ uid: d.id, ...d.data() } as UserProfile));
    if (!opts.admin) return users;
    for (let i = 0; i < users.length; i += 50) {
      await Promise.all(users.slice(i, i + 50).map(async u => { Object.assign(u, await readPrivateProfile(u.uid)); }));
    }
    return users;
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

/** A channel as a Live rail wants it: the branded identity (fast_channels doc, if any) plus the
 *  owner profile FastChannelPlayer needs to play it. Display fields fall back to the profile. */
export interface FastChannelListing {
  ownerId: string;
  name: string;
  number?: number;
  category?: string;
  logoUrl?: string;
  /** Owner-chosen names for individual sub-channels, keyed by sub-channel id. */
  subNames?: Record<string, string>;
  /** Raw account logo (fast_channels.logoUrl) — `logoUrl` above already falls back to the profile photo. */
  accountLogo?: string;
  subLogos?: Record<string, string>;
  /** The owner's own profile photo — the next fallback after a custom logo. */
  photoURL?: string;
  /** When the channel was created. The guide allocates unclaimed numbers oldest-first, so this
   *  is what keeps a channel on the number it already has — see fast/channelNumbers.ts. */
  createdAt?: number;
  profile: UserProfile;
}

/**
 * Every creator whose FAST channel is switched on, as branded listings. Merges each owner's
 * fast_channels identity doc (name/number/category/logo) over the profile fallback, and drops any
 * channel explicitly unpublished. The owner profile rides along so a listing plays straight through
 * FastChannelPlayer.
 */
export const fetchAllFastChannels = async (max = 300): Promise<FastChannelListing[]> => {
  try {
    // No orderBy on the query: with a small limit Firestore would return an ARBITRARY subset, so a
    // channel could appear in one fetch and vanish in the next ("inconsistently showing up"). A high
    // cap captures every enabled channel; sorting into guide order happens below.
    const snap = await getDocs(query(collection(db, 'users'), where('listable', '==', true), where('fastChannelEnabled', '==', true), limit(max)));
    const profiles = snap.docs.map(d => ({ uid: d.id, ...(d.data() as any) } as UserProfile));
    const metas = await Promise.all(profiles.map(p => fetchFastChannelMeta((p as any).uid).catch(() => null)));
    const listings: FastChannelListing[] = [];
    profiles.forEach((p, i) => {
      const m = metas[i];
      if (m && m.isPublished === false) return;   // explicitly unpublished → hide
      listings.push({
        ownerId: (p as any).uid,
        name: m?.name || ((p as any).displayName ? `${(p as any).displayName}'s Channel` : 'Channel'),
        number: m?.number,
        category: m?.category,
        subNames: m?.subNames,
        accountLogo: m?.logoUrl || undefined,
        subLogos: m?.subLogos,
        photoURL: (p as any).photoURL || undefined,
        logoUrl: m?.logoUrl || (p as any).photoURL || (p as any).headerImage,
        // Fall back to the account's own creation time: a channel doc written before createdAt
        // was recorded is still older than one written today, and the account age says so.
        createdAt: m?.createdAt ?? (p as any).createdAt,
        profile: p,
      });
    });
    // Guide-style ordering: numbered channels first (by number), then the rest by name.
    return listings.sort((a, b) =>
      (a.number ?? 9999) - (b.number ?? 9999) || a.name.localeCompare(b.name));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'users(fastChannelEnabled)');
    return [];
  }
};

export const fetchFeaturedProfiles = async (): Promise<UserProfile[]> => {
  try {
    const q = query(collection(db, 'users'), where('listable', '==', true), where('isArtist', '==', true), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ uid: d.id, ...d.data() } as UserProfile))
      .filter(u => !!u.photoURL && !!u.displayName);
  } catch {
    return [];
  }
};

export const fetchLatestAlbumForUser = async (uid: string): Promise<Album | null> => {
  try {
    const q = query(collection(db, 'albums'), where('ownerId', '==', uid), limit(10));
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const albums = snap.docs
      .map(d => ({ id: d.id, ...d.data() } as Album))
      .filter(a => a.isPublic !== false && (a.tracks?.length ?? 0) > 0);
    albums.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return albums[0] ?? null;
  } catch {
    return null;
  }
};

// ─── User Ad (Billboard Ad Creator) ────────────────────────────────────────

export const saveUserAd = async (
  ad: Partial<import('../types').UserAd> & { ownerId: string }
): Promise<string> => {
  const id = (ad as any).id || `uad_${Date.now()}`;
  const now = Date.now();
  const data = {
    ...ad,
    id,
    createdAt: (ad as any).createdAt || now,
    updatedAt: now,
    isActive: ad.isActive ?? true,
    profilePicX: ad.profilePicX ?? 50,
    profilePicY: ad.profilePicY ?? 40,
    backgroundType: ad.backgroundType ?? 'cover_art',
  };
  await setDoc(doc(db, 'userAds', id), data);
  return id;
};

export const loadUserAd = async (ownerId: string): Promise<import('../types').UserAd | null> => {
  try {
    const q = query(
      collection(db, 'userAds'),
      where('ownerId', '==', ownerId),
      where('isActive', '==', true),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    return { id: snap.docs[0].id, ...snap.docs[0].data() } as import('../types').UserAd;
  } catch {
    return null;
  }
};

export const deleteUserAd = async (id: string): Promise<void> => {
  await deleteDoc(doc(db, 'userAds', id));
};

// fetchSystemStats was removed: it returned simulated storage, bandwidth and active-user figures.
// Real platform numbers come from the server (services/adminPlatformService.ts → /api/admin/platform).

export const fetchAdConfigs = async (): Promise<AdConfig[]> => {
  const path = 'ads';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as AdConfig));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchArtistAlbums = fetchUserContent;
export const fetchArtistVideos = fetchUserVideos;

export const updateAdConfig = async (ad: AdConfig) => {
  const path = `ads/${ad.id}`;
  try {
    await setDoc(doc(db, 'ads', ad.id), ad);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
};

export const deleteAdConfig = async (id: string) => {
  const path = `ads/${id}`;
  try {
    await deleteDoc(doc(db, 'ads', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

export const fetchUserAssets = async (uid: string) => {
  try {
    const [albums, videos, photos, personalTracks] = await Promise.all([
      fetchUserContent(uid),
      fetchUserVideos(uid),
      fetchUserPhotos(uid),
      // We need a version of fetchPersonalTracks that takes a UID
      getDocs(query(collection(db, 'personal_tracks'), where('ownerId', '==', uid)))
    ]);

    return {
      albums,
      videos,
      photos,
      personalTracks: personalTracks.docs.map(d => d.data() as Track)
    };
  } catch (e) {
    console.error("Failed to fetch user assets:", e);
    return { albums: [], videos: [], photos: [], personalTracks: [] };
  }
};

export const fetchMerchItems = async (ownerId?: string): Promise<MerchItem[]> => {
  const path = 'merch';
  try {
    let q;
    if (ownerId) {
      q = query(collection(db, path), where('ownerId', '==', ownerId), orderBy('timestamp', 'desc'));
    } else {
      q = query(collection(db, path), orderBy('timestamp', 'desc'), limit(100));
    }
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as MerchItem));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const updateFundingGoal = async (targetId: string, type: 'ALBUM' | 'USER', amount: number) => {
  const path = type === 'ALBUM' ? `albums/${targetId}` : `users/${targetId}`;
  try {
    const ref = doc(db, type === 'ALBUM' ? 'albums' : 'users', targetId);
    await updateDoc(ref, {
      [type === 'ALBUM' ? 'donationCurrent' : 'tipCurrent']: increment(amount)
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};


export const fetchThemePresets = async (): Promise<ProfileThemePreset[]> => {
  const path = 'themePresets';
  try {
    const q = query(
      collection(db, path),
      where('isPublic', '==', true),
      orderBy('timestamp', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as ProfileThemePreset));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchUserThemePresets = async (uid: string): Promise<ProfileThemePreset[]> => {
  const path = 'themePresets';
  try {
    const q = query(
      collection(db, path),
      where('creatorId', '==', uid),
      orderBy('timestamp', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as ProfileThemePreset));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const createThemePreset = async (preset: Partial<ProfileThemePreset>): Promise<string | undefined> => {
  const user = auth.currentUser;
  if (!user) return;
  const id = `theme_${Date.now()}`;
  const path = `themePresets/${id}`;

  try {
    const newPreset: ProfileThemePreset = {
      id,
      creatorId: user.uid,
      title: preset.title || 'Untitled Theme',
      description: preset.description || '',
      mode: preset.mode || 'MIX',
      assets: preset.assets || [],
      coverImage: preset.coverImage || preset.assets?.[0]?.url || '',
      isPublic: preset.isPublic || false,
      timestamp: Date.now(),
      downloads: 0
    };

    await setDoc(doc(db, 'themePresets', id), newPreset);
    
    // Also add to user's saved themes library
    await updateDoc(doc(db, 'users', user.uid), {
      savedThemePresets: arrayUnion(id)
    });
    
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
};

export const fetchThemePresetsByIds = async (ids: string[]): Promise<ProfileThemePreset[]> => {
  if (!ids || ids.length === 0) return [];
  const path = 'themePresets';
  try {
    const chunks = [];
    for (let i = 0; i < ids.length; i += 10) {
      chunks.push(ids.slice(i, i + 10));
    }
    
    const results = await Promise.all(
      chunks.map(chunk => {
        const q = query(collection(db, path), where('id', 'in', chunk));
        return getDocs(q);
      })
    );
    
    return results.flatMap(snap => snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as ProfileThemePreset)));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const fetchThemePresetById = async (presetId: string): Promise<ProfileThemePreset | null> => {
  const path = `themePresets/${presetId}`;
  try {
    const docSnap = await getDoc(doc(db, 'themePresets', presetId));
    if (docSnap.exists()) {
      return { id: docSnap.id, ...(docSnap.data() as any) } as ProfileThemePreset;
    }
    return null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
    return null;
  }
};

export const updateThemePreset = async (presetId: string, updates: Partial<ProfileThemePreset>): Promise<void> => {
  const path = `themePresets/${presetId}`;
  try {
    await updateDoc(doc(db, 'themePresets', presetId), updates);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const deleteThemePreset = async (presetId: string): Promise<void> => {
  const path = `themePresets/${presetId}`;
  try {
    await deleteDoc(doc(db, 'themePresets', presetId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

/**
 * Mint a Mux direct-upload URL.
 *
 * `passthrough` is stamped onto the resulting Mux asset so an upload can be traced back to
 * the creator and the release it belongs to. Without it an abandoned upload sitting in Mux
 * is anonymous — you can see that someone's film died at 40% and have no way to learn whose
 * it was. Mux caps passthrough at 255 chars.
 */
export const createMuxDirectUpload = async (passthrough?: string): Promise<{ id: string; url: string }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/mux/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ passthrough: String(passthrough || '').slice(0, 255) }),
  });
  if (!res.ok) {
    const data = await res.json();
    throw new Error(data.error || 'Failed to create video upload');
  }
  return res.json();
};

export const getMuxPlaybackId = async (assetId: string): Promise<string | null> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/mux/playback?assetId=${assetId}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data.playbackId || null;
};

// Poll Mux upload status until the asset is ready, then return the playback ID
export const pollMuxUploadUntilReady = async (
  uploadId: string,
  onReady: (playbackId: string, assetId: string) => void,
  maxAttempts = 30,
  intervalMs = 3000,
): Promise<void> => {
  let attempts = 0;
  const poll = async () => {
    try {
      const idToken = await getRequiredIdToken();
      const res = await fetch(`/api/mux/asset?uploadId=${uploadId}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) return;
      const { status, assetId } = await res.json();
      if (status === 'asset_created' && assetId) {
        const playbackId = await getMuxPlaybackId(assetId);
        if (playbackId) { onReady(playbackId, assetId); return; }
      }
    } catch {}
    attempts++;
    if (attempts < maxAttempts) setTimeout(poll, intervalMs);
  };
  setTimeout(poll, intervalMs);
};

// Direct Mux API call — used as fallback when server.ts API is unreachable in production.
/*
const muxDirectCreateAsset = async (_url: string): Promise<{ assetId: string; playbackId: string | undefined } | null> => {
  return null;
  if (!tokenId || !tokenSecret) return null;
  try {
    const auth = 'Basic ' + btoa(`${tokenId}:${tokenSecret}`);
    const createRes = await fetch('https://api.mux.com/video/v1/assets', {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: [{ url }], playback_policy: ['public'] }),
    });
    if (!createRes.ok) return null;
    const data = await createRes.json();
    const assetId: string = data.data?.id;
    if (!assetId) return null;
    // Poll up to 90s for the asset to become ready so we get the playback ID immediately
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 3000));
      const poll = await fetch(`https://api.mux.com/video/v1/assets/${assetId}`, {
        headers: { Authorization: auth },
      });
      if (!poll.ok) break;
      const pollData = await poll.json();
      const asset = pollData.data;
      if (asset?.status === 'ready') {
        return { assetId, playbackId: asset.playback_ids?.[0]?.id };
      }
      if (asset?.status === 'errored') break;
    }
    // Asset created but not yet ready — return assetId without playbackId;
    // VideoPlayer's onSnapshot listener will pick up the playbackId once polling finishes
    return { assetId, playbackId: undefined };
  } catch {
    return null;
  }
};
*/

/**
 * Finalize a real-time cloud recording: the server concatenates the segments already uploaded
 * live (liveRecordings/{streamId}/seg_*) and hands them to Mux — NO device upload. Returns the
 * Mux playback id + the assembled source URL. Throws if the server/segments aren't available, so
 * the caller can fall back to the on-device blob upload.
 */
export const finalizeLiveRecording = async (
  streamId: string,
): Promise<{ muxPlaybackId?: string; url?: string }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/live/finalize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ streamId }),
    signal: AbortSignal.timeout(240000), // concat + Mux ingest can take a bit
  });
  if (!res.ok) {
    let msg = 'Cloud finalize failed';
    try { msg = (await res.json()).error || msg; } catch { /* */ }
    throw new Error(msg);
  }
  return res.json();
};

export const createMuxAssetFromUrl = async (url: string): Promise<{ assetId: string; playbackId: string | undefined }> => {
  // Choke point for every "re-ingest into Mux" backfill: a video already on Bunny Stream must never
  // be copied back into Mux (it would double-bill and fork the playback source).
  const { isOnBunny } = await import('./video/bunnyUpload');
  if (isOnBunny({ url })) throw new Error('This video is hosted on Bunny Stream; not re-ingesting into Mux.');
  const idToken = await getRequiredIdToken();

  // Try the server-side route first (works when server.ts is running locally or deployed)
  try {
    const res = await fetch('/api/mux/create-asset-from-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(5000), // fast fail if server isn't there
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      return res.json();
    }
  } catch {
    // Server not available — fall through to direct Mux API call
  }
  throw new Error('Video processing unavailable. Check the server streaming credentials configuration.');
};

/**
 * Bulk-optimize a whole catalogue to Mux HLS so every raw upload streams smoothly (esp. on TV).
 * Sequential + gently paced so it never stampedes Mux, tolerant of individual failures, and writes
 * the playback id back per video as it resolves. Skips anything already on Mux, still uploading, or
 * an external embed (YouTube/Vimeo) that Mux can't ingest. Returns a summary.
 */
export const bulkOptimizeVideosToMux = async (
  videos: Video[],
  onProgress?: (done: number, total: number, currentTitle?: string) => void,
  gapMs = 800,
): Promise<{ eligible: number; optimized: number; failed: number }> => {
  const { isOnBunny } = await import('./video/bunnyUpload');
  const eligible = (videos || []).filter(v =>
    !v.muxPlaybackId && !(v as any).muxUploadId && !!v.url && !isOnBunny(v as any) &&
    !v.url.includes('youtube.com') && !v.url.includes('youtu.be') && !v.url.includes('vimeo.com'),
  );
  let optimized = 0, failed = 0;
  for (let i = 0; i < eligible.length; i++) {
    const v = eligible[i];
    onProgress?.(i, eligible.length, v.title);
    try {
      const { assetId, playbackId } = await createMuxAssetFromUrl(v.url);
      if (playbackId || assetId) {
        await updateDoc(doc(db, 'videos', v.id), removeUndefined({ muxPlaybackId: playbackId, muxAssetId: assetId }) as any);
        optimized++;
      } else { failed++; }
    } catch { failed++; }
    if (i < eligible.length - 1) await new Promise(r => setTimeout(r, gapMs));
  }
  onProgress?.(eligible.length, eligible.length);
  return { eligible: eligible.length, optimized, failed };
};




// ─── HIDE N SEEK ─────────────────────────────────────────────────────────────

export const saveHideNSeekConfig = async (albumId: string, config: HideNSeekConfig) => {
  const path = `albums/${albumId}`;
  try {
    await updateDoc(doc(db, 'albums', albumId), { hideNSeekConfig: config });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
};

export const fetchHideNSeekAlternates = async (albumId: string): Promise<HideNSeekAlternate[]> => {
  const path = `albums/${albumId}/hideNSeekAlternates`;
  try {
    const snap = await getDocs(collection(db, 'albums', albumId, 'hideNSeekAlternates'));
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as HideNSeekAlternate));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const uploadHideNSeekAlternate = async (
  albumId: string,
  parentTrackId: string,
  slot: 1 | 2,
  file: File,
  title: string,
  artist: string
): Promise<HideNSeekAlternate> => {
  const altId = `${parentTrackId}_slot${slot}`;
  // Versioned object name (a re-upload never overwrites — legacy objects carry no ownerUid stamp)
  // + explicit type/owner so the storage rules' type allowlist and owner scoping pass.
  const storageRef = ref(storage, `hideNSeek/${albumId}/${altId}_${Date.now().toString(36)}`);
  await uploadBytes(storageRef, file, {
    ...(file.type ? { contentType: file.type } : {}),
    customMetadata: { ownerUid: auth.currentUser?.uid || '' },
  });
  const url = await getDownloadURL(storageRef);
  const alt: HideNSeekAlternate = {
    id: altId, albumId, parentTrackId, slot, title, artist, url, uploadedAt: Date.now()
  };
  await setDoc(doc(db, 'albums', albumId, 'hideNSeekAlternates', altId), alt);
  return alt;
};

// Assign an existing album track as a HNS slot alternate (no file upload needed)
export const assignTrackAsHnsSlot = async (
  albumId: string,
  parentTrackId: string,
  slot: 1 | 2,
  sourceTrack: { id: string; title: string; artist: string; url: string; duration?: number }
): Promise<HideNSeekAlternate> => {
  const altId = `${parentTrackId}_slot${slot}`;
  const alt: HideNSeekAlternate = {
    id: altId,
    albumId,
    parentTrackId,
    slot,
    title: sourceTrack.title,
    artist: sourceTrack.artist,
    url: sourceTrack.url,
    duration: sourceTrack.duration,
    uploadedAt: Date.now(),
  };
  await setDoc(doc(db, 'albums', albumId, 'hideNSeekAlternates', altId), alt);
  return alt;
};

export const deleteHideNSeekAlternate = async (albumId: string, altId: string) => {
  const path = `albums/${albumId}/hideNSeekAlternates/${altId}`;
  try {
    await deleteDoc(doc(db, 'albums', albumId, 'hideNSeekAlternates', altId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};

// ─── STRIPE CONNECT — Creator Payouts ────────────────────────────────────────

export const startCreatorConnectOnboarding = async (): Promise<{ url: string; accountId: string }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/stripe/connect/onboard', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnUrl: window.location.origin }),
  });
  if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Connect onboarding failed'); }
  return res.json();
};

export const fetchConnectStatus = async (): Promise<{
  connected: boolean; accountId?: string; onboarded?: boolean;
  chargesEnabled?: boolean; payoutsEnabled?: boolean; requiresAction?: boolean;
}> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/stripe/connect/status', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return { connected: false };
  return res.json();
};

export const openStripeDashboard = async (): Promise<void> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/stripe/connect/dashboard-link', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) throw new Error('Failed to get dashboard link');
  const { url } = await res.json();
  // Same-tab redirect — window.open() after an await is silently popup-blocked.
  if (url) window.location.href = url;
};

export const fetchCreatorEarnings = async (period: '7d' | '30d' | '90d' | '1y' = '30d') => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/stripe/earnings?period=${period}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) throw new Error('Failed to fetch earnings');
  return res.json();
};

export const fetchCreatorSplitConfig = async () => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/stripe/split', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return { recipients: [], appliesTo: [] };
  return res.json();
};

export const saveCreatorSplitConfig = async (
  recipients: Array<{ creatorUid: string; displayName: string; photoURL?: string; percentage: number }>,
  appliesTo: string[],
): Promise<void> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/stripe/split', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipients, appliesTo }),
  });
  if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Failed to save split config'); }
};

export const fetchHideNSeekProgress = async (albumId: string): Promise<HideNSeekUserProgress | null> => {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'hideNSeekProgress', `${uid}_${albumId}`));
    return snap.exists() ? (snap.data() as HideNSeekUserProgress) : null;
  } catch (e) {
    return null;
  }
};

export const recordHideNSeekDiscovery = async (albumId: string, alternateIds: string[]): Promise<string[]> => {
  const uid = auth.currentUser?.uid;
  if (!uid || alternateIds.length === 0) return [];
  const progressRef = doc(db, 'hideNSeekProgress', `${uid}_${albumId}`);
  const statsRef = doc(db, 'hideNSeekStats', albumId);
  try {
    const existing = await getDoc(progressRef);
    const existingIds: string[] = existing.exists() ? (existing.data().discoveredAlternateIds || []) : [];
    const newIds = alternateIds.filter(id => !existingIds.includes(id));
    if (newIds.length === 0) return existingIds;
    await setDoc(progressRef, {
      userId: uid, albumId,
      discoveredAlternateIds: arrayUnion(...newIds),
      updatedAt: Date.now()
    }, { merge: true });
    const statsUpdate: Record<string, any> = { uniqueDiscovererIds: arrayUnion(uid) };
    newIds.forEach(id => { statsUpdate[`discoveryCount.${id}`] = increment(1); });
    await setDoc(statsRef, statsUpdate, { merge: true });
    return [...existingIds, ...newIds];
  } catch (e) {
    console.error('recordHideNSeekDiscovery error', e);
    return [];
  }
};

export const fetchHideNSeekStats = async (albumId: string): Promise<HideNSeekStats | null> => {
  try {
    const snap = await getDoc(doc(db, 'hideNSeekStats', albumId));
    return snap.exists() ? (snap.data() as HideNSeekStats) : null;
  } catch (e) {
    return null;
  }
};

// ── Listen Counts ─────────────────────────────────────────────────────────────

// REMOVED: incrementTrackPlay().
//
// It wrote track_stats/{id} and albums/{id} straight from the client, and neither write could
// ever land: the track_stats rule allowed only ['playCount'] to change but this also sent
// trackId/albumId/lastPlayed, and the albums rule requires the doc OWNER, so a listener's
// increment was denied outright. Both failures went into the empty catch above, so the counters
// simply stayed near zero while looking like they worked.
//
// Plays now go through services/contentMetrics -> POST /api/metrics/events, where the server
// (which bypasses rules) owns every counter. That is also what makes them trustworthy: a
// client-writable counter is a forgeable counter. track_stats is now server-written, and
// fetchTrackStats below reads exactly the same numbers it always did.

export const fetchTrackStats = async (trackIds: string[]): Promise<Record<string, number>> => {
  if (!trackIds.length) return {};
  try {
    const snaps = await Promise.all(trackIds.map(id => getDoc(doc(db, 'track_stats', id))));
    const result: Record<string, number> = {};
    snaps.forEach((snap, i) => {
      result[trackIds[i]] = snap.exists() ? (snap.data()?.playCount || 0) : 0;
    });
    return result;
  } catch (_) { return {}; }
};

// ── Playlist Track Management ─────────────────────────────────────────────────

export const addTrackToPlaylist = async (playlistId: string, track: Track): Promise<void> => {
  try {
    const ref = doc(db, 'personal_playlists', playlistId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data() as Playlist;
    const existing = data.tracks || [];
    if (existing.some((t: Track) => t.id === track.id)) return;
    await updateDoc(ref, {
      tracks: [...existing, track],
      trackIds: arrayUnion(track.id),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `personal_playlists/${playlistId}`);
  }
};

// Add an external (Audius / archive) track to a playlist by converting it to Track format
export const addExternalTrackToPlaylist = async (
  playlistId: string,
  externalTrack: { id: string; title: string; artist: string; url: string; thumbnailUrl?: string; genre?: string; duration?: number }
): Promise<void> => {
  const track = {
    id: externalTrack.id,
    title: externalTrack.title,
    artist: externalTrack.artist,
    url: externalTrack.url,
    albumCover: externalTrack.thumbnailUrl ?? '',
    images: externalTrack.thumbnailUrl ? [externalTrack.thumbnailUrl] : [],
    genre: externalTrack.genre,
    duration: externalTrack.duration,
    isGlobalArchive: true,
  };
  return addTrackToPlaylist(playlistId, track as any);
};

export const removeTrackFromPlaylist = async (playlistId: string, trackId: string): Promise<void> => {
  try {
    const ref = doc(db, 'personal_playlists', playlistId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data() as Playlist;
    await updateDoc(ref, {
      tracks: (data.tracks || []).filter((t: Track) => t.id !== trackId),
      trackIds: arrayRemove(trackId),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `personal_playlists/${playlistId}`);
  }
};

/**
 * Add many tracks to a playlist in a single read + write (dedupes against what's
 * already there). Preferred over looping addTrackToPlaylist — one document write
 * avoids the lost-update races that N concurrent updates would cause.
 * Returns how many tracks were newly added.
 */
export const addTracksToPlaylist = async (playlistId: string, tracks: Track[]): Promise<number> => {
  try {
    const ref = doc(db, 'personal_playlists', playlistId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return 0;
    const data = snap.data() as Playlist;
    const existing = data.tracks || [];
    const have = new Set(existing.map((t: Track) => t.id));
    const toAdd = tracks.filter(t => t && t.id && !have.has(t.id));
    if (toAdd.length === 0) return 0;
    await updateDoc(ref, {
      tracks: [...existing, ...toAdd],
      trackIds: arrayUnion(...toAdd.map(t => t.id)),
    });
    return toAdd.length;
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `personal_playlists/${playlistId}`);
    return 0;
  }
};

/**
 * Remove many tracks from a playlist in a single read + write.
 * Returns how many tracks were removed.
 */
export const removeTracksFromPlaylist = async (playlistId: string, trackIds: string[]): Promise<number> => {
  try {
    const ref = doc(db, 'personal_playlists', playlistId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return 0;
    const data = snap.data() as Playlist;
    const remove = new Set(trackIds);
    const existing = data.tracks || [];
    const kept = existing.filter((t: Track) => !remove.has(t.id));
    const removedCount = existing.length - kept.length;
    if (removedCount === 0 && !(data.trackIds || []).some(id => remove.has(id))) return 0;
    await updateDoc(ref, {
      tracks: kept,
      trackIds: arrayRemove(...trackIds),
    });
    return removedCount;
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `personal_playlists/${playlistId}`);
    return 0;
  }
};

export const fetchPersonalPlaylist = async (playlistId: string): Promise<Playlist | null> => {
  try {
    const snap = await getDoc(doc(db, 'personal_playlists', playlistId));
    return snap.exists() ? (snap.data() as Playlist) : null;
  } catch (_) { return null; }
};

// ─── EARLY ACCESS & REVIEW CODES ──────────────────────────────────────────────

function makeCode(len = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export const generateReviewCode = async (
  albumId: string,
  label: string,
  maxUses = 1,
  expiresInDays?: number
): Promise<ReviewCode | null> => {
  if (!auth.currentUser) return null;
  const code = makeCode();
  const now = Date.now();
  const reviewCode: ReviewCode = {
    id: `rc_${now}`,
    albumId,
    code,
    label: label || `Review Code`,
    createdAt: now,
    expiresAt: expiresInDays ? now + expiresInDays * 86_400_000 : undefined,
    maxUses,
    useCount: 0,
    isRevoked: false,
  };
  try {
    const albumRef = doc(db, 'albums', albumId);
    await updateDoc(albumRef, {
      reviewCodes: arrayUnion(reviewCode),
      // earlyAccessEnabled is controlled explicitly by the creator toggle — not auto-set here
    });
    return reviewCode;
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `albums/${albumId}`);
    return null;
  }
};

export const revokeReviewCode = async (albumId: string, codeId: string): Promise<void> => {
  try {
    const albumRef = doc(db, 'albums', albumId);
    const snap = await getDoc(albumRef);
    if (!snap.exists()) return;
    const codes: ReviewCode[] = snap.data().reviewCodes || [];
    const updated = codes.map(c => c.id === codeId ? { ...c, isRevoked: true } : c);
    await updateDoc(albumRef, { reviewCodes: updated });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `albums/${albumId}`);
  }
};

export const addEarlyAccessUser = async (
  albumId: string,
  entry: { email?: string; uid?: string; displayName?: string; label?: string }
): Promise<void> => {
  const earlyEntry: EarlyAccessEntry = {
    ...entry,
    addedAt: Date.now(),
  };
  try {
    await updateDoc(doc(db, 'albums', albumId), {
      earlyAccessList: arrayUnion(earlyEntry),
      // earlyAccessEnabled is controlled explicitly by the creator toggle — not auto-set here
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `albums/${albumId}`);
  }
};

export const removeEarlyAccessUser = async (albumId: string, email?: string, uid?: string): Promise<void> => {
  try {
    const snap = await getDoc(doc(db, 'albums', albumId));
    if (!snap.exists()) return;
    const list: EarlyAccessEntry[] = snap.data().earlyAccessList || [];
    const updated = list.filter(e => {
      if (email && e.email === email) return false;
      if (uid && e.uid === uid) return false;
      return true;
    });
    await updateDoc(doc(db, 'albums', albumId), { earlyAccessList: updated });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `albums/${albumId}`);
  }
};

export const checkEarlyAccess = async (albumId: string): Promise<boolean> => {
  const user = auth.currentUser;
  if (!user) return false;
  try {
    const snap = await getDoc(doc(db, 'albums', albumId));
    if (!snap.exists()) return false;
    const data = snap.data();
    if (!data.earlyAccessEnabled) return true; // not restricted
    if (data.ownerId === user.uid) return true;  // owner always has access
    const list: EarlyAccessEntry[] = data.earlyAccessList || [];
    return list.some(e => e.uid === user.uid || e.email === user.email);
  } catch { return false; }
};

export const redeemReviewCode = async (code: string, albumId: string): Promise<boolean> => {
  const user = auth.currentUser;
  if (!user) return false;
  try {
    const snap = await getDoc(doc(db, 'albums', albumId));
    if (!snap.exists()) return false;
    const data = snap.data();
    const codes: ReviewCode[] = data.reviewCodes || [];
    const match = codes.find(c =>
      c.code === code.toUpperCase().trim() &&
      !c.isRevoked &&
      (c.maxUses === 0 || c.useCount < c.maxUses) &&
      (!c.expiresAt || c.expiresAt > Date.now())
    );
    if (!match) return false;
    // Increment use count
    const updatedCodes = codes.map(c => c.id === match.id ? { ...c, useCount: c.useCount + 1 } : c);
    const entry: EarlyAccessEntry = {
      uid: user.uid,
      email: user.email ?? undefined,
      displayName: user.displayName ?? undefined,
      addedAt: Date.now(),
      codeUsed: code.toUpperCase().trim(),
    };
    await updateDoc(doc(db, 'albums', albumId), {
      reviewCodes: updatedCodes,
      earlyAccessList: arrayUnion(entry),
    });
    return true;
  } catch { return false; }
};

// ─── Early Access Requests ────────────────────────────────────────────────────

export const requestEarlyAccess = async (
  albumId: string,
  albumTitle: string,
  albumCover: string | undefined,
  creatorId: string,
  message?: string
): Promise<string | null> => {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const docRef = doc(collection(db, 'earlyAccessRequests'));
    const request: EarlyAccessRequest = {
      id: docRef.id,
      albumId,
      albumTitle,
      albumCover,
      requesterId: user.uid,
      requesterName: user.displayName || 'User',
      requesterPhoto: user.photoURL || undefined,
      creatorId,
      status: 'PENDING',
      message: message || undefined,
      requestedAt: Date.now(),
    };
    await setDoc(docRef, removeUndefined(request));

    // Notify creator via DM
    const roomId = await createChatRoom([user.uid, creatorId], 'PRIVATE');
    await sendMessage(roomId, {
      senderId: 'system',
      senderName: 'Plajah',
      senderPhoto: '',
      type: 'ACTION',
      text: `${user.displayName || 'A user'} is requesting early access to "${albumTitle}"${message ? ` — "${message}"` : ''}.`,
      metadata: { action: 'EARLY_ACCESS_REQUEST', url: docRef.id },
    });

    return docRef.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, 'earlyAccessRequests');
    return null;
  }
};

export const fetchMyEarlyAccessRequest = async (albumId: string): Promise<EarlyAccessRequest | null> => {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const q = query(
      collection(db, 'earlyAccessRequests'),
      where('albumId', '==', albumId),
      where('requesterId', '==', user.uid)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    return { id: snap.docs[0].id, ...snap.docs[0].data() } as EarlyAccessRequest;
  } catch { return null; }
};

export const fetchEarlyAccessRequests = async (albumId: string): Promise<EarlyAccessRequest[]> => {
  try {
    const q = query(collection(db, 'earlyAccessRequests'), where('albumId', '==', albumId));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() } as EarlyAccessRequest))
      .sort((a, b) => b.requestedAt - a.requestedAt);
  } catch { return []; }
};

export const grantEarlyAccessRequest = async (
  requestId: string,
  albumId: string,
  requesterId: string,
  requesterName: string
): Promise<string | null> => {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const code = makeCode();
    const now = Date.now();
    const reviewCode: ReviewCode = {
      id: `rc_req_${now}`,
      albumId,
      code,
      label: `Granted to ${requesterName}`,
      createdAt: now,
      maxUses: 1,
      useCount: 0,
      isRevoked: false,
    };
    // Add code to album (pre-redeemed for this user)
    const albumRef = doc(db, 'albums', albumId);
    const earlyEntry: EarlyAccessEntry = {
      uid: requesterId,
      displayName: requesterName,
      addedAt: now,
      label: 'Access Request',
      codeUsed: code,
    };
    await updateDoc(albumRef, {
      reviewCodes: arrayUnion(reviewCode),
      earlyAccessList: arrayUnion(earlyEntry),
    });
    // Update request status
    await updateDoc(doc(db, 'earlyAccessRequests', requestId), {
      status: 'GRANTED',
      generatedCode: code,
      respondedAt: now,
    });
    // Send code to requester via DM
    const roomId = await createChatRoom([user.uid, requesterId], 'PRIVATE');
    await sendMessage(roomId, {
      senderId: 'system',
      senderName: 'Plajah',
      senderPhoto: '',
      type: 'ACTION',
      text: `Your early access request was approved! Enter this code on the release page: ${code}`,
      metadata: { action: 'EARLY_ACCESS_CODE', url: albumId },
    });
    return code;
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, 'earlyAccessRequests');
    return null;
  }
};

export const denyEarlyAccessRequest = async (requestId: string): Promise<void> => {
  await updateDoc(doc(db, 'earlyAccessRequests', requestId), {
    status: 'DENIED',
    respondedAt: Date.now(),
  });
};

// ─── Stories ─────────────────────────────────────────────────────────────────
const STORIES_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export const createStory = async (
  ownerId: string,
  data: Omit<Story, 'id' | 'ownerId' | 'timestamp' | 'expiresAt' | 'audience' | 'audienceUids' | 'audienceSpec' | 'audienceLists'>,
  wantedAudience: AudienceSpec = { preset: 'PUBLIC' },
): Promise<string | null> => {
  try {
    const now = Date.now();
    const ref = doc(collection(db, 'stories'));
    // Private accounts can't post PUBLIC; "Hidden from" narrows PUBLIC to followers.
    const r = await resolveStoryAudience(wantedAudience);
    const story: Story = {
      ...data, id: ref.id, ownerId, timestamp: now, expiresAt: now + STORIES_TTL_MS,
      audience: r.audience, audienceSpec: r.audienceSpec,
      ...(r.audienceUids ? { audienceUids: r.audienceUids, audienceLists: r.audienceLists || [] } : {}),
      isPublic: r.audience === 'PUBLIC',
    };
    // No caption / link / background → those keys are undefined, which Firestore rejects.
    await setDoc(ref, removeUndefined(story));
    return ref.id;
  } catch (e) { console.error('createStory', e); return null; }
};

export const listenToFollowedStories = (followedUids: string[], callback: (stories: Story[]) => void) => {
  const ids = uniqueIds(followedUids);
  if (ids.length === 0) { callback([]); return () => {}; }
  const now = Date.now();
  // chunked (10 owners per `in` query) and merged — no 30-owner truncation
  const chunks = chunkArray(ids);
  const results: Story[][] = chunks.map(() => []);
  const ready: boolean[] = chunks.map(() => false);
  const emit = () => {
    if (!ready.every(Boolean)) return;
    const seen = new Set<string>();
    const merged: Story[] = [];
    for (const list of results) for (const st of list) { if (!seen.has(st.id)) { seen.add(st.id); merged.push(st); } }
    merged.sort((a, b) => b.timestamp - a.timestamp);
    callback(merged);
  };
  // Followers / Close Friends stories reach me through audienceUids, so the rules can prove
  // every story in the result is one I'm allowed to see (they can't look up follows per doc).
  const me = auth.currentUser?.uid;
  const followed = new Set(ids);
  results.push([]); ready.push(false);
  const sharedIdx = results.length - 1;
  const unsubs = chunks.map((chunk, i) => onSnapshot(
    query(
      collection(db, 'stories'),
      where('ownerId', 'in', chunk),
      where('audience', '==', 'PUBLIC'),
      where('expiresAt', '>', now),
      orderBy('expiresAt'),
      orderBy('timestamp', 'desc'),
    ),
    snap => { results[i] = snap.docs.map(d => d.data() as Story); ready[i] = true; emit(); },
    () => { ready[i] = true; emit(); },
  ));
  if (me) {
    unsubs.push(onSnapshot(
      query(
        collection(db, 'stories'),
        where('audienceUids', 'array-contains', me),
        where('expiresAt', '>', now),
        orderBy('expiresAt'),
        orderBy('timestamp', 'desc'),
      ),
      // Only people I still follow show in my tray (unfollowing hides them right away).
      snap => { results[sharedIdx] = snap.docs.map(d => d.data() as Story).filter(st => followed.has(st.ownerId)); ready[sharedIdx] = true; emit(); },
      () => { ready[sharedIdx] = true; emit(); },
    ));
  } else { ready[sharedIdx] = true; }
  return () => unsubs.forEach(u => u());
};

/** One account's live stories. Your own: everything. Someone else's: their PUBLIC stories plus
 *  any they shared with you (rules only allow queries that prove the viewer may see each story). */
export const listenToUserStories = (uid: string, callback: (stories: Story[]) => void) => {
  const now = Date.now();
  const me = auth.currentUser?.uid;
  const live = (...filters: any[]) => query(collection(db, 'stories'), where('ownerId', '==', uid), ...filters,
    where('expiresAt', '>', now), orderBy('expiresAt'), orderBy('timestamp', 'desc'));
  if (me === uid) return onSnapshot(live(), snap => callback(snap.docs.map(d => d.data() as Story)), () => callback([]));
  let pub: Story[] = [], shared: Story[] = [];
  const emit = () => {
    const byId = new Map<string, Story>();
    [...pub, ...shared].forEach(st => byId.set(st.id, st));
    callback([...byId.values()].sort((a, b) => b.timestamp - a.timestamp));
  };
  const unsubs = [onSnapshot(live(where('audience', '==', 'PUBLIC')), snap => { pub = snap.docs.map(d => d.data() as Story); emit(); }, () => { pub = []; emit(); })];
  if (me) unsubs.push(onSnapshot(live(where('audienceUids', 'array-contains', me)), snap => { shared = snap.docs.map(d => d.data() as Story); emit(); }, () => { shared = []; emit(); }));
  return () => unsubs.forEach(u => u());
};

/** Views are owner-private (stories/{id}/views) — see services/storyAudience. */
export const markStoryViewed = async (story: Pick<Story, 'id' | 'ownerId' | 'expiresAt'>) => {
  try { await recordStoryView(story); } catch (_) {}
};

export const deleteStory = async (storyId: string) => {
  try { await deleteDoc(doc(db, 'stories', storyId)); } catch (_) {}
};

export const uploadStoryMedia = async (file: File, ownerId: string): Promise<string | null> => {
  try {
    const path = `stories/${ownerId}/${Date.now()}_${file.name}`;
    const storageRef = ref(storage, path);
    await uploadBytes(storageRef, file);
    return await getDownloadURL(storageRef);
  } catch (e) { console.error('uploadStoryMedia', e); return null; }
};

// ─── CLUBS ────────────────────────────────────────────────────────────────────

export const createClub = async (data: Partial<Club>): Promise<Club | null> => {
  if (!auth.currentUser) return null;
  try {
    const docRef = doc(collection(db, 'clubs'));
    const now = Date.now();
    const club: Club = {
      id: docRef.id,
      name: data.name || 'Untitled Club',
      description: data.description || '',
      creatorId: auth.currentUser.uid,
      admins: [auth.currentUser.uid],
      moderators: [],
      category: data.category || 'General',
      tags: data.tags || [],
      isPrivate: data.isPrivate ?? false,
      joinProcess: data.joinProcess || 'AUTO',
      questionnaire: data.questionnaire,
      rules: data.rules,
      allowedAssetTypes: data.allowedAssetTypes || ['MUSIC', 'VIDEO', 'PHOTO', 'ARTICLE', 'BOOK', 'PLAYLIST', 'WORLD', 'LINK'],
      linksAllowed: data.linksAllowed ?? true,
      memberCount: 1,
      type: data.type || 'CLUB',
      coverImage: data.coverImage,
      iconImage: data.iconImage,
      customBackground: data.customBackground,
      customThemeId: data.customThemeId,
      customFont: data.customFont,
      hasLiveChat: data.hasLiveChat ?? true,
      hasMerchStore: data.hasMerchStore ?? false,
      hasExclusiveEvents: data.hasExclusiveEvents ?? true,
      monthlyPrice: data.monthlyPrice,
      yearlyPrice: data.yearlyPrice,
      charityGoal: data.charityGoal,
      charityRaised: data.charityRaised ?? 0,
      charityOrgName: data.charityOrgName,
      timestamp: now,
      updatedAt: now,
    };
    await setDoc(docRef, removeUndefined(club));
    const memberRef = doc(collection(db, 'clubMemberships'));
    await setDoc(memberRef, removeUndefined({
      id: memberRef.id,
      clubId: club.id,
      userId: auth.currentUser.uid,
      role: 'OWNER' as ClubRole,
      status: 'ACTIVE',
      displayName: auth.currentUser.displayName || 'Creator',
      photoUrl: auth.currentUser.photoURL || '',
      joinedAt: now,
    } as ClubMembership));
    await setDoc(clubMarkerRef(club.id, auth.currentUser.uid), clubMarker(club.id, auth.currentUser.uid));
    return club;
  } catch (e: any) {
    console.error('createClub failed:', e);
    throw new Error(e?.message || 'Firestore write failed');
  }
};

export const updateClub = async (clubId: string, updates: Partial<Club>) => {
  await updateDoc(doc(db, 'clubs', clubId), { ...removeUndefined(updates), updatedAt: Date.now() });
};

export const deleteClub = async (clubId: string) => {
  await deleteDoc(doc(db, 'clubs', clubId));
};

export const fetchPublicClubs = async (category?: string): Promise<Club[]> => {
  // Avoid composite index requirement — filter/sort client-side
  const q = category && category !== 'All'
    ? query(collection(db, 'clubs'), where('isPrivate', '==', false), where('category', '==', category), limit(50))
    : query(collection(db, 'clubs'), where('isPrivate', '==', false), limit(50));
  const snap = await getDocs(q);
  const clubs = snap.docs.map(d => ({ id: d.id, ...d.data() } as Club));
  return clubs.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
};

const DEMO_CLUBS: Omit<Club, 'id' | 'timestamp' | 'updatedAt'>[] = [
  {
    name: 'Plajah Music Collective',
    description: 'The premier community for music creators and fans on Plajah. Share tracks, collaborate on projects, and discover underground artists before they blow up. From bedroom producers to touring musicians — all genres welcome.',
    creatorId: '',
    admins: [],
    moderators: [],
    category: 'Music',
    tags: ['music', 'producers', 'artists', 'collaboration'],
    isPrivate: false,
    joinProcess: 'AUTO',
    allowedAssetTypes: ['MUSIC', 'VIDEO', 'PHOTO', 'PLAYLIST', 'LINK'],
    linksAllowed: true,
    memberCount: 0,
    type: 'CLUB',
    hasLiveChat: true,
    hasMerchStore: true,
    hasExclusiveEvents: true,
    isDemo: true,
    coverImage: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=800&q=80',
    iconImage: 'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=200&q=80',
    charityRaised: 0,
  },
  {
    name: 'Visual Artists United',
    description: 'A sanctuary for visual artists, illustrators, photographers, and digital creators. Share your work, give feedback, and connect with collectors and fans who appreciate the craft.',
    creatorId: '',
    admins: [],
    moderators: [],
    category: 'Art',
    tags: ['art', 'illustration', 'photography', 'digital', 'design'],
    isPrivate: false,
    joinProcess: 'AUTO',
    allowedAssetTypes: ['PHOTO', 'VIDEO', 'LINK', 'ARTICLE'],
    linksAllowed: true,
    memberCount: 0,
    type: 'CLUB',
    hasLiveChat: true,
    hasMerchStore: true,
    hasExclusiveEvents: true,
    isDemo: true,
    coverImage: 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=800&q=80',
    iconImage: 'https://images.unsplash.com/photo-1460661419201-fd4cecdf8a8b?w=200&q=80',
    charityRaised: 0,
  },
  {
    name: 'Independent Film Society',
    description: 'Where independent filmmakers, cinematographers, and cinephiles unite. Screen your short films, discuss the craft, and find collaborators for your next project.',
    creatorId: '',
    admins: [],
    moderators: [],
    category: 'Film',
    tags: ['film', 'cinema', 'indie', 'screenwriting', 'directing'],
    isPrivate: false,
    joinProcess: 'AUTO',
    allowedAssetTypes: ['VIDEO', 'LINK', 'PHOTO', 'ARTICLE'],
    linksAllowed: true,
    memberCount: 0,
    type: 'CLUB',
    hasLiveChat: true,
    hasMerchStore: false,
    hasExclusiveEvents: true,
    isDemo: true,
    coverImage: 'https://images.unsplash.com/photo-1478720568477-152d9b164e26?w=800&q=80',
    iconImage: 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=200&q=80',
    charityRaised: 0,
  },
  {
    name: 'Plajah Gaming League',
    description: 'Compete, stream, and connect with gamers across every platform and genre. Tournaments, live playthroughs, and community challenges. GG.',
    creatorId: '',
    admins: [],
    moderators: [],
    category: 'Gaming',
    tags: ['gaming', 'esports', 'streaming', 'tournaments', 'fps', 'rpg'],
    isPrivate: false,
    joinProcess: 'AUTO',
    allowedAssetTypes: ['VIDEO', 'LINK', 'PHOTO', 'ARTICLE'],
    linksAllowed: true,
    memberCount: 0,
    type: 'CLUB',
    hasLiveChat: true,
    hasMerchStore: true,
    hasExclusiveEvents: true,
    isDemo: true,
    coverImage: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800&q=80',
    iconImage: 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=200&q=80',
    charityRaised: 0,
  },
  {
    name: 'The Literary Circle',
    description: 'For writers, poets, authors, and book lovers. Share chapters, get feedback, discuss literature, and find your next favorite read or writing partner.',
    creatorId: '',
    admins: [],
    moderators: [],
    category: 'Literature',
    tags: ['books', 'writing', 'poetry', 'authors', 'fiction'],
    isPrivate: false,
    joinProcess: 'AUTO',
    allowedAssetTypes: ['ARTICLE', 'BOOK', 'LINK', 'PHOTO'],
    linksAllowed: true,
    memberCount: 0,
    type: 'CLUB',
    hasLiveChat: true,
    hasMerchStore: false,
    hasExclusiveEvents: true,
    isDemo: true,
    coverImage: 'https://images.unsplash.com/photo-1481627834876-b7833e8f5570?w=800&q=80',
    iconImage: 'https://images.unsplash.com/photo-1543002588-bfa74002ed7e?w=200&q=80',
    charityRaised: 0,
  },
  {
    name: 'Tech Builders',
    description: 'Developers, designers, and digital makers building the future. Share side projects, discuss trends, collaborate on open source, and help each other ship.',
    creatorId: '',
    admins: [],
    moderators: [],
    category: 'Tech',
    tags: ['tech', 'coding', 'dev', 'ai', 'startups', 'design'],
    isPrivate: false,
    joinProcess: 'AUTO',
    allowedAssetTypes: ['LINK', 'ARTICLE', 'VIDEO', 'PHOTO'],
    linksAllowed: true,
    memberCount: 0,
    type: 'CLUB',
    hasLiveChat: true,
    hasMerchStore: false,
    hasExclusiveEvents: true,
    isDemo: true,
    coverImage: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800&q=80',
    iconImage: 'https://images.unsplash.com/photo-1461749280684-dccba630e2f6?w=200&q=80',
    charityRaised: 0,
  },
  {
    name: 'Global Sports Arena',
    description: 'All sports, all levels — from armchair fans to pro athletes. Live match reactions, highlights, fitness content, and sports debate from around the world.',
    creatorId: '',
    admins: [],
    moderators: [],
    category: 'Sports',
    tags: ['sports', 'fitness', 'football', 'basketball', 'soccer', 'athletics'],
    isPrivate: false,
    joinProcess: 'AUTO',
    allowedAssetTypes: ['VIDEO', 'PHOTO', 'LINK', 'ARTICLE'],
    linksAllowed: true,
    memberCount: 0,
    type: 'CLUB',
    hasLiveChat: true,
    hasMerchStore: true,
    hasExclusiveEvents: true,
    isDemo: true,
    coverImage: 'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?w=800&q=80',
    iconImage: 'https://images.unsplash.com/photo-1552674605-db6ffd4facb5?w=200&q=80',
    charityRaised: 0,
  },
  {
    name: 'Lifestyle Creators Hub',
    description: 'Fashion, food, travel, wellness, and everything in between. Lifestyle creators sharing content, building brands, and connecting with an engaged audience.',
    creatorId: '',
    admins: [],
    moderators: [],
    category: 'Lifestyle',
    tags: ['lifestyle', 'fashion', 'food', 'travel', 'wellness', 'beauty'],
    isPrivate: false,
    joinProcess: 'AUTO',
    allowedAssetTypes: ['PHOTO', 'VIDEO', 'LINK', 'ARTICLE'],
    linksAllowed: true,
    memberCount: 0,
    type: 'CLUB',
    hasLiveChat: true,
    hasMerchStore: true,
    hasExclusiveEvents: true,
    isDemo: true,
    coverImage: 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=800&q=80',
    iconImage: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?w=200&q=80',
    charityRaised: 0,
  },
  {
    name: 'Plajah Gives Back',
    description: 'A charity community raising funds and awareness for causes that matter. Every member, every post, every event moves the needle on real-world impact.',
    creatorId: '',
    admins: [],
    moderators: [],
    category: 'Charity',
    tags: ['charity', 'giving', 'community', 'nonprofit', 'impact'],
    isPrivate: false,
    joinProcess: 'AUTO',
    allowedAssetTypes: ['VIDEO', 'PHOTO', 'LINK', 'ARTICLE'],
    linksAllowed: true,
    memberCount: 0,
    type: 'CHARITY',
    hasLiveChat: true,
    hasMerchStore: false,
    hasExclusiveEvents: true,
    isDemo: true,
    charityGoal: 10000,
    charityRaised: 0,
    charityOrgName: 'Plajah Community Fund',
    coverImage: 'https://images.unsplash.com/photo-1469571486292-0ba58a3f068b?w=800&q=80',
    iconImage: 'https://images.unsplash.com/photo-1532629345422-7515f3d16bb6?w=200&q=80',
  },
];

export const seedDemoClubs = async (): Promise<void> => {
  try {
    const existing = await getDocs(query(collection(db, 'clubs'), where('isDemo', '==', true), limit(1)));
    if (!existing.empty) return; // already seeded
    const now = Date.now();
    for (const club of DEMO_CLUBS) {
      const docRef = doc(collection(db, 'clubs'));
      await setDoc(docRef, removeUndefined({ ...club, id: docRef.id, timestamp: now, updatedAt: now }));
    }
  } catch (e) {
    console.warn('seedDemoClubs failed', e);
  }
};

export const claimClubAsFounder = async (clubId: string): Promise<boolean> => {
  if (!auth.currentUser) return false;
  try {
    const uid = auth.currentUser.uid;
    await updateDoc(doc(db, 'clubs', clubId), {
      creatorId: uid,
      admins: [uid],
      isDemo: false,
      updatedAt: Date.now(),
    });
    // Create an OWNER membership for the claimer
    const memberRef = doc(collection(db, 'clubMemberships'));
    await setDoc(memberRef, removeUndefined({
      id: memberRef.id,
      clubId,
      userId: uid,
      role: 'OWNER' as ClubRole,
      status: 'ACTIVE',
      displayName: auth.currentUser.displayName || 'Founder',
      photoUrl: auth.currentUser.photoURL || '',
      joinedAt: Date.now(),
    }));
    await setDoc(clubMarkerRef(clubId, uid), clubMarker(clubId, uid));
    await updateDoc(doc(db, 'clubs', clubId), { memberCount: increment(1) });
    return true;
  } catch (e) {
    console.error('claimClubAsFounder', e);
    return false;
  }
};

export const fetchUserClubs = async (uid: string): Promise<Club[]> => {
  try {
    const q = query(collection(db, 'clubMemberships'), where('userId', '==', uid));
    const snap = await getDocs(q);
    if (snap.empty) return [];
    const clubIds = snap.docs
      .filter(d => d.data().status === 'ACTIVE')
      .map(d => d.data().clubId as string);
    const clubs: Club[] = [];
    for (const cid of clubIds.slice(0, 10)) {
      const d = await getDoc(doc(db, 'clubs', cid));
      if (d.exists()) clubs.push({ id: d.id, ...d.data() } as Club);
    }
    return clubs;
  } catch (e) {
    console.error('fetchUserClubs failed:', e);
    return [];
  }
};

export const fetchClub = async (clubId: string): Promise<Club | null> => {
  const d = await getDoc(doc(db, 'clubs', clubId));
  return d.exists() ? ({ id: d.id, ...d.data() } as Club) : null;
};

export const getUserClubMembership = async (clubId: string, uid: string): Promise<ClubMembership | null> => {
  const q = query(collection(db, 'clubMemberships'), where('clubId', '==', clubId), where('userId', '==', uid));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  return { id: snap.docs[0].id, ...snap.docs[0].data() } as ClubMembership;
};

const clubMarkerRef = (clubId: string, uid: string) => doc(db, 'clubMemberIndex', `${clubId}_${uid}`);
const clubMarker = (clubId: string, uid: string) => ({ clubId, userId: uid, at: Date.now() });

export const joinClub = async (clubId: string, role: ClubRole = 'MEMBER', answers?: string[]): Promise<ClubMembership | null> => {
  if (!auth.currentUser) return null;
  const club = await fetchClub(clubId);
  if (!club) return null;
  const existing = await getUserClubMembership(clubId, auth.currentUser.uid);
  if (existing) return existing;
  const memberRef = doc(collection(db, 'clubMemberships'));
  const status = club.joinProcess === 'AUTO' && !club.isPrivate ? 'ACTIVE' : 'PENDING';
  const mem: ClubMembership = {
    id: memberRef.id,
    clubId,
    userId: auth.currentUser.uid,
    role,
    status,
    displayName: auth.currentUser.displayName || 'Member',
    photoUrl: auth.currentUser.photoURL || '',
    questionnaireAnswers: answers,
    joinedAt: Date.now(),
  };
  const joinBatch = writeBatch(db);
  joinBatch.set(memberRef, removeUndefined(mem));
  if (status === 'ACTIVE') joinBatch.set(clubMarkerRef(clubId, auth.currentUser.uid), clubMarker(clubId, auth.currentUser.uid));
  await joinBatch.commit();
  if (status === 'ACTIVE') await updateDoc(doc(db, 'clubs', clubId), { memberCount: increment(1) });
  return mem;
};

/**
 * Official creator clubs: picking a fan-room team joins the club (if needed) and records the team,
 * whose room is club.teamRooms[teamId].
 */
export const joinClubTeam = async (clubId: string, teamId: string): Promise<ClubMembership | null> => {
  const mem = await joinClub(clubId);
  if (mem && mem.teamId !== teamId) {
    await updateDoc(doc(db, 'clubMemberships', mem.id), { teamId });
    mem.teamId = teamId;
  }
  return mem;
};

export const leaveClub = async (clubId: string) => {
  if (!auth.currentUser) return;
  const mem = await getUserClubMembership(clubId, auth.currentUser.uid);
  if (!mem) return;
  await deleteDoc(doc(db, 'clubMemberships', mem.id));
  await deleteDoc(clubMarkerRef(clubId, auth.currentUser.uid)).catch(() => {});
  await updateDoc(doc(db, 'clubs', clubId), { memberCount: increment(-1) });
};

export const fetchClubMembers = async (clubId: string): Promise<ClubMembership[]> => {
  try {
    const q = query(collection(db, 'clubMemberships'), where('clubId', '==', clubId), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() } as ClubMembership))
      .filter(m => m.status === 'ACTIVE')
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  } catch (e) {
    console.error('[fetchClubMembers]', e);
    return [];
  }
};

export const updateMemberRole = async (membershipId: string, role: ClubRole) => {
  await updateDoc(doc(db, 'clubMemberships', membershipId), { role });
};

export const approveMember = async (membershipId: string, clubId: string) => {
  const row = await getDoc(doc(db, 'clubMemberships', membershipId));
  const userId = String(row.data()?.userId || '');
  const approve = writeBatch(db);
  approve.update(row.ref, { status: 'ACTIVE' });
  if (userId) approve.set(clubMarkerRef(clubId, userId), clubMarker(clubId, userId));
  await approve.commit();
  await updateDoc(doc(db, 'clubs', clubId), { memberCount: increment(1) });
};

export const banMember = async (membershipId: string) => {
  const row = await getDoc(doc(db, 'clubMemberships', membershipId));
  const { clubId, userId } = (row.data() || {}) as { clubId?: string; userId?: string };
  const ban = writeBatch(db);
  ban.update(row.ref, { status: 'BANNED' });
  if (clubId && userId) ban.delete(clubMarkerRef(clubId, userId));
  await ban.commit();
};

// Club Posts
export const createClubPost = async (post: Partial<ClubPost>): Promise<ClubPost | null> => {
  if (!auth.currentUser) return null;
  const docRef = doc(collection(db, 'clubPosts'));
  const newPost: ClubPost = {
    id: docRef.id,
    clubId: post.clubId!,
    // Sub-room posts must keep their room, or the room filter hides them (they land in "general").
    channelId: post.channelId,
    authorId: auth.currentUser.uid,
    authorName: auth.currentUser.displayName || 'Member',
    authorPhoto: auth.currentUser.photoURL || '',
    content: post.content || '',
    type: post.type || 'POST',
    attachments: post.attachments,
    likes: [],
    commentCount: 0,
    isPinned: post.isPinned ?? false,
    isBulletin: post.isBulletin ?? false,
    isNewArticle: post.isNewArticle ?? false,
    timestamp: Date.now(),
  };
  await setDoc(docRef, removeUndefined(newPost));
  return newPost;
};

export const listenToClubPosts = (clubId: string, callback: (posts: ClubPost[]) => void) => {
  // Newest 100 (clubId+timestamp desc index); the unordered legacy query is the fallback until it deploys.
  const ordered = query(collection(db, 'clubPosts'), where('clubId', '==', clubId), orderBy('timestamp', 'desc'), limit(100));
  const legacy = query(collection(db, 'clubPosts'), where('clubId', '==', clubId), limit(100));
  return snapshotWithIndexFallback(ordered, legacy, snap => {
    const posts = snap.docs.map(d => ({ id: d.id, ...d.data() } as ClubPost));
    posts.sort((a, b) => {
      const pinDiff = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
      return pinDiff !== 0 ? pinDiff : (b.timestamp || 0) - (a.timestamp || 0);
    });
    callback(posts);
  }, err => console.error('[listenToClubPosts]', err), 'clubPosts');
};

export const deleteClubPost = async (postId: string) => {
  await deleteDoc(doc(db, 'clubPosts', postId));
};

export const toggleClubPostLike = async (postId: string, uid: string, liked: boolean) => {
  await updateDoc(doc(db, 'clubPosts', postId), { likes: liked ? arrayRemove(uid) : arrayUnion(uid) });
};

export const pinClubPost = async (postId: string, pinned: boolean) => {
  await updateDoc(doc(db, 'clubPosts', postId), { isPinned: pinned });
};

// Club Gallery
export const addClubGalleryItem = async (item: Partial<ClubGalleryItem>): Promise<ClubGalleryItem | null> => {
  if (!auth.currentUser) return null;
  const docRef = doc(collection(db, 'clubGallery'));
  const newItem: ClubGalleryItem = {
    id: docRef.id,
    clubId: item.clubId!,
    uploaderId: auth.currentUser.uid,
    uploaderName: auth.currentUser.displayName || 'Member',
    uploaderPhoto: auth.currentUser.photoURL || '',
    type: item.type || 'PHOTO',
    url: item.url || '',
    thumbnailUrl: item.thumbnailUrl,
    title: item.title || '',
    description: item.description,
    assetId: item.assetId,
    likes: [],
    timestamp: Date.now(),
  };
  await setDoc(docRef, removeUndefined(newItem));
  return newItem;
};

export const fetchClubGallery = async (clubId: string): Promise<ClubGalleryItem[]> => {
  try {
    const q = query(collection(db, 'clubGallery'), where('clubId', '==', clubId), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() } as ClubGalleryItem))
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  } catch (e) {
    console.error('[fetchClubGallery]', e);
    return [];
  }
};

export const deleteClubGalleryItem = async (itemId: string) => {
  await deleteDoc(doc(db, 'clubGallery', itemId));
};

// ── Club Events ───────────────────────────────────────────────────────────────

export const createClubEvent = async (
  // Accept the `eventType`/`date` aliases some callers (e.g. MovieUXView) use, plus the content-link
  // fields — previously these were silently dropped, so a scheduled movie watch party lost its date,
  // its linked movie, and defaulted to type LIVE_TALK.
  event: Partial<ClubEvent> & { eventType?: ClubEvent['type']; date?: number; rsvps?: string[] },
): Promise<ClubEvent | null> => {
  if (!auth.currentUser) return null;
  const docRef = doc(collection(db, 'clubEvents'));
  const newEvent: ClubEvent = {
    id: docRef.id,
    clubId: event.clubId!,
    hostId: auth.currentUser.uid,
    title: event.title || 'Untitled Event',
    description: event.description,
    type: event.type || event.eventType || 'LIVE_TALK',
    scheduledAt: event.scheduledAt || event.date || Date.now(),
    isExclusive: event.isExclusive ?? false,
    isActive: false,
    attendeeIds: event.rsvps || [],
    linkedContentId: event.linkedContentId,
    linkedContentTitle: event.linkedContentTitle,
    linkedContentThumb: event.linkedContentThumb,
    isVirtual: event.isVirtual,
    partyId: event.partyId,
    timestamp: Date.now(),
  };
  await setDoc(docRef, removeUndefined(newEvent));
  return newEvent;
};

export const fetchClubEvents = async (clubId: string): Promise<ClubEvent[]> => {
  try {
    const q = query(collection(db, 'clubEvents'), where('clubId', '==', clubId));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() } as ClubEvent))
      .sort((a, b) => (a.scheduledAt || 0) - (b.scheduledAt || 0));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'clubEvents');
    return [];
  }
};

export const deleteClubEvent = async (eventId: string): Promise<void> => {
  await deleteDoc(doc(db, 'clubEvents', eventId));
};

export const rsvpClubEvent = async (eventId: string, uid: string, attending: boolean): Promise<void> => {
  const ref = doc(db, 'clubEvents', eventId);
  await updateDoc(ref, {
    attendeeIds: attending ? arrayUnion(uid) : arrayRemove(uid),
  });
};

// Club Chat
export const sendClubChatMessage = async (clubId: string, content: string): Promise<void> => {
  if (!auth.currentUser) return;
  const docRef = doc(collection(db, 'clubChat'));
  await setDoc(docRef, removeUndefined({
    id: docRef.id,
    clubId,
    senderId: auth.currentUser.uid,
    senderName: auth.currentUser.displayName || 'Member',
    senderPhoto: auth.currentUser.photoURL || '',
    content,
    isSticky: false,
    timestamp: Date.now(),
  } as ClubChatMessage));
};

export const listenToClubChat = (clubId: string, callback: (msgs: ClubChatMessage[]) => void) => {
  // Newest 200 (clubId+timestamp desc index), shown oldest→newest. The old unordered limit(200) returned an
  // arbitrary 200, so busy clubs showed stale chat. Legacy query is the pre-deploy fallback.
  const ordered = query(collection(db, 'clubChat'), where('clubId', '==', clubId), orderBy('timestamp', 'desc'), limit(200));
  const legacy = query(collection(db, 'clubChat'), where('clubId', '==', clubId), limit(200));
  return snapshotWithIndexFallback(ordered, legacy, snap => {
    const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() } as ClubChatMessage));
    msgs.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    callback(msgs);
  }, err => console.error('[listenToClubChat]', err), 'clubChat');
};

export const deleteClubChatMessage = async (msgId: string) => {
  await deleteDoc(doc(db, 'clubChat', msgId));
};

export const stickyClubChatMessage = async (msgId: string, sticky: boolean) => {
  await updateDoc(doc(db, 'clubChat', msgId), { isSticky: sticky });
};

export const uploadClubImage = async (file: File, clubId: string, type: 'cover' | 'icon'): Promise<string | null> => {
  try {
    const path = `clubs/${clubId}/${type}_${Date.now()}_${file.name}`;
    const storageRef = ref(storage, path);
    await uploadBytes(storageRef, file);
    return await getDownloadURL(storageRef);
  } catch (e) { console.error('uploadClubImage', e); return null; }
};

// ── DISCUSSION FORUM ──────────────────────────────────────────────────────────

export const createDiscussionAlias = async (name: string, avatar?: string, bio?: string) => {
  if (!auth.currentUser) return null;
  const docRef = doc(collection(opsDb, 'discussionAliases'));
  const alias = { id: docRef.id, userId: auth.currentUser.uid, name, avatar: avatar || '', bio: bio || '', timestamp: Date.now() };
  await setDoc(docRef, alias);
  return alias;
};

export const fetchMyDiscussionAliases = async () => {
  if (!auth.currentUser) return [];
  try {
    const q = query(collection(opsDb, 'discussionAliases'), where('userId', '==', auth.currentUser.uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => (b.timestamp || 0) - (a.timestamp || 0)) as any[];
  } catch (e) {
    console.error('[fetchMyDiscussionAliases]', e);
    return [];
  }
};

export const fetchDiscussionBoards = async () => {
  try {
    const q = query(collection(opsDb, 'discussionBoards'), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => (b.memberCount || 0) - (a.memberCount || 0)) as any[];
  } catch (e) {
    console.error('[fetchDiscussionBoards]', e);
    return [];
  }
};

export const createDiscussionBoard = async (name: string, description: string, tags: string[] = []) => {
  if (!auth.currentUser) return null;
  const docRef = doc(collection(opsDb, 'discussionBoards'));
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const board = { id: docRef.id, name, slug, description, tags, creatorId: auth.currentUser.uid, memberCount: 1, postCount: 0, isNSFW: false, timestamp: Date.now() };
  await setDoc(docRef, board);
  return board;
};

export const fetchDiscussionPosts = async (boardId?: string, sortBy: 'hot' | 'new' | 'top' = 'hot') => {
  try {
    const q = boardId
      ? query(collection(opsDb, 'discussionPosts'), where('boardId', '==', boardId), limit(100))
      : query(collection(opsDb, 'discussionPosts'), limit(100));
    const snap = await getDocs(q);
    const posts = snap.docs.map(d => ({ id: d.id, ...(d.data() as object) })) as any[];
    if (sortBy === 'new') posts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    else posts.sort((a, b) => (b.upvotes || 0) - (a.upvotes || 0));
    return posts;
  } catch (e) {
    console.error('[fetchDiscussionPosts]', e);
    return [];
  }
};

export const createDiscussionPost = async (data: { boardId: string; boardName: string; title: string; body: string; aliasId?: string; displayName: string; displayPhoto?: string; isAnonymous: boolean; linkUrl?: string; imageUrls?: string[]; flair?: string }) => {
  if (!auth.currentUser) return null;
  const docRef = doc(collection(opsDb, 'discussionPosts'));
  const post = {
    id: docRef.id, ...data,
    authorId: auth.currentUser.uid,
    upvotes: 0, downvotes: 0, commentCount: 0, isPinned: false,
    timestamp: Date.now(),
  };
  await setDoc(docRef, removeUndefined(post));
  try { await updateDoc(doc(opsDb, 'discussionBoards', data.boardId), { postCount: increment(1) }); } catch {}
  return post;
};

export const voteDiscussionPost = async (postId: string, value: 1 | -1) => {
  if (!auth.currentUser) return;
  const voteId = `${auth.currentUser.uid}_post_${postId}`;
  const voteRef = doc(opsDb, 'discussionVotes', voteId);
  const existing = await getDoc(voteRef);
  const postRef = doc(opsDb, 'discussionPosts', postId);
  if (existing.exists() && existing.data().value === value) {
    await deleteDoc(voteRef);
    await updateDoc(postRef, { [value === 1 ? 'upvotes' : 'downvotes']: increment(-1) });
  } else {
    if (existing.exists()) {
      await updateDoc(postRef, { [existing.data().value === 1 ? 'upvotes' : 'downvotes']: increment(-1) });
    }
    await setDoc(voteRef, { id: voteId, userId: auth.currentUser.uid, targetId: postId, targetType: 'POST', value, timestamp: Date.now() });
    await updateDoc(postRef, { [value === 1 ? 'upvotes' : 'downvotes']: increment(1) });
  }
};

export const deleteDiscussionPost = async (postId: string) => {
  await deleteDoc(doc(opsDb, 'discussionPosts', postId));
};

export const fetchDiscussionComments = async (postId: string) => {
  try {
    const q = query(collection(opsDb, 'discussionComments'), where('postId', '==', postId), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => (a.timestamp || 0) - (b.timestamp || 0)) as any[];
  } catch (e) {
    console.error('[fetchDiscussionComments]', e);
    return [];
  }
};

export const createDiscussionComment = async (data: { postId: string; body: string; parentCommentId?: string; aliasId?: string; displayName: string; displayPhoto?: string; isAnonymous: boolean; depth: number }) => {
  if (!auth.currentUser) return null;
  try {
    const docRef = doc(collection(opsDb, 'discussionComments'));
    const comment = {
      id: docRef.id, ...data,
      authorId: auth.currentUser.uid,
      upvotes: 0, downvotes: 0, replyCount: 0,
      timestamp: Date.now(),
    };
    await setDoc(docRef, removeUndefined(comment));
    try { await updateDoc(doc(opsDb, 'discussionPosts', data.postId), { commentCount: increment(1) }); } catch {}
    if (data.parentCommentId) {
      try { await updateDoc(doc(opsDb, 'discussionComments', data.parentCommentId), { replyCount: increment(1) }); } catch {}
    }
    return comment;
  } catch (e) {
    console.error('[createDiscussionComment]', e);
    return null;
  }
};

export const voteDiscussionComment = async (commentId: string, value: 1 | -1) => {
  if (!auth.currentUser) return;
  const voteId = `${auth.currentUser.uid}_comment_${commentId}`;
  const voteRef = doc(opsDb, 'discussionVotes', voteId);
  const existing = await getDoc(voteRef);
  const commentRef = doc(opsDb, 'discussionComments', commentId);
  if (existing.exists() && existing.data().value === value) {
    await deleteDoc(voteRef);
    await updateDoc(commentRef, { [value === 1 ? 'upvotes' : 'downvotes']: increment(-1) });
  } else {
    if (existing.exists()) {
      await updateDoc(commentRef, { [existing.data().value === 1 ? 'upvotes' : 'downvotes']: increment(-1) });
    }
    await setDoc(voteRef, { id: voteId, userId: auth.currentUser.uid, targetId: commentId, targetType: 'COMMENT', value, timestamp: Date.now() });
    await updateDoc(commentRef, { [value === 1 ? 'upvotes' : 'downvotes']: increment(1) });
  }
};

// ── Club Invite Links ──────────────────────────────────────────────────────────

export const generateClubInviteToken = async (clubId: string): Promise<string> => {
  const token = Math.random().toString(36).slice(2, 10).toUpperCase();
  await updateDoc(doc(db, 'clubs', clubId), { inviteToken: token });
  return token;
};

export const joinClubByInviteToken = async (clubId: string, token: string): Promise<boolean> => {
  if (!auth.currentUser) return false;
  const clubDoc = await getDoc(doc(db, 'clubs', clubId));
  if (!clubDoc.exists()) return false;
  const club = clubDoc.data() as any;
  if (club.inviteToken !== token) return false;
  await joinClub(clubId, 'MEMBER');
  return true;
};

// ── Club Channels ─────────────────────────────────────────────────────────────

export const addClubChannel = async (clubId: string, channel: { name: string; type: string; description?: string; isReadOnly?: boolean }): Promise<void> => {
  const newChannel = { id: `ch_${Date.now()}`, ...channel, createdAt: Date.now() };
  const clubDoc = await getDoc(doc(db, 'clubs', clubId));
  const existing: any[] = clubDoc.data()?.channels ?? [];
  await updateDoc(doc(db, 'clubs', clubId), { channels: [...existing, newChannel] });
};

export const deleteClubChannel = async (clubId: string, channelId: string): Promise<void> => {
  const clubDoc = await getDoc(doc(db, 'clubs', clubId));
  const channels: any[] = (clubDoc.data()?.channels ?? []).filter((c: any) => c.id !== channelId);
  await updateDoc(doc(db, 'clubs', clubId), { channels });
};

// ── Club Analytics ────────────────────────────────────────────────────────────

export const fetchClubAnalytics = async (clubId: string) => {
  try {
    const [postsSnap, membersSnap, eventsSnap] = await Promise.all([
      getDocs(query(collection(db, 'clubPosts'), where('clubId', '==', clubId), limit(200))),
      getDocs(query(collection(db, 'clubMemberships'), where('clubId', '==', clubId))),
      getDocs(query(collection(db, 'clubEvents'), where('clubId', '==', clubId))),
    ]);
    const posts = postsSnap.docs.map(d => ({ id: d.id, ...d.data() } as any));
    const members = membersSnap.docs.map(d => d.data() as any);
    const events = eventsSnap.docs.map(d => ({ id: d.id, ...d.data() } as any));
    return { posts, members, events };
  } catch (e) {
    console.error('[fetchClubAnalytics]', e);
    return { posts: [], members: [], events: [] };
  }
};

// ── Discussion real-time listeners ────────────────────────────────────────────

export const listenToDiscussionPosts = (boardId: string | null, callback: (posts: any[]) => void) => {
  const q = boardId
    ? query(collection(opsDb, 'discussionPosts'), where('boardId', '==', boardId), limit(100))
    : query(collection(opsDb, 'discussionPosts'), limit(100));
  return onSnapshot(q, snap => {
    const posts = snap.docs.map(d => ({ id: d.id, ...d.data() })) as any[];
    posts.sort((a, b) => (b.upvotes || 0) - (a.upvotes || 0));
    callback(posts);
  }, err => console.error('[listenToDiscussionPosts]', err));
};

export const listenToDiscussionComments = (postId: string, callback: (comments: any[]) => void) => {
  const q = query(collection(opsDb, 'discussionComments'), where('postId', '==', postId), limit(200));
  return onSnapshot(q, snap => {
    const comments = snap.docs.map(d => ({ id: d.id, ...d.data() })) as any[];
    comments.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    callback(comments);
  }, err => console.error('[listenToDiscussionComments]', err));
};

// ── Discussion moderation ─────────────────────────────────────────────────────

export const reportDiscussionPost = async (postId: string): Promise<void> => {
  if (!auth.currentUser) return;
  await updateDoc(doc(opsDb, 'discussionPosts', postId), {
    reportedBy: arrayUnion(auth.currentUser.uid),
  });
};

export const reportDiscussionComment = async (commentId: string): Promise<void> => {
  if (!auth.currentUser) return;
  await updateDoc(doc(opsDb, 'discussionComments', commentId), {
    reportedBy: arrayUnion(auth.currentUser.uid),
  });
};

export const removeDiscussionPost = async (postId: string, reason?: string): Promise<void> => {
  await updateDoc(doc(opsDb, 'discussionPosts', postId), {
    isRemoved: true,
    removedReason: reason ?? 'Removed by moderator',
    body: '[removed]',
  });
};

export const removeDiscussionComment = async (commentId: string): Promise<void> => {
  await updateDoc(doc(opsDb, 'discussionComments', commentId), {
    isRemoved: true,
    body: '[removed]',
  });
};

export const deleteDiscussionComment = async (commentId: string): Promise<void> => {
  await deleteDoc(doc(opsDb, 'discussionComments', commentId));
};

export const pinDiscussionPost = async (postId: string, pinned: boolean): Promise<void> => {
  await updateDoc(doc(opsDb, 'discussionPosts', postId), { isPinned: pinned });
};

export const fetchReportedDiscussionContent = async (boardId: string) => {
  try {
    const [postsSnap, commentsSnap] = await Promise.all([
      getDocs(query(collection(opsDb, 'discussionPosts'), where('boardId', '==', boardId))),
      getDocs(query(collection(opsDb, 'discussionComments'))),
    ]);
    const posts = postsSnap.docs.map(d => ({ id: d.id, ...d.data() } as any))
      .filter(p => (p.reportedBy?.length ?? 0) > 0 && !p.isRemoved);
    return { reportedPosts: posts };
  } catch (e) {
    return { reportedPosts: [] };
  }
};

// ── Watchlist ─────────────────────────────────────────────────────────────────

export interface WatchlistItem {
  id: string;
  title: string;
  type: 'VIDEO' | 'ALBUM';
  thumbnailUrl?: string;
  genre?: string;
  addedAt: number;
}

const LOCAL_WATCHLIST_KEY = 'plajah:taleo:watchlist';

const readLocalWatchlist = (): WatchlistItem[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_WATCHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeLocalWatchlist = (items: WatchlistItem[]): void => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_WATCHLIST_KEY, JSON.stringify(items.slice(0, 200)));
    window.dispatchEvent(new CustomEvent('plajah:watchlist-changed'));
  } catch {}
};

export const addToWatchlist = async (item: Omit<WatchlistItem, 'addedAt'>): Promise<void> => {
  const entry: WatchlistItem = { ...item, addedAt: Date.now() };
  const current = readLocalWatchlist().filter(x => x.id !== item.id);
  writeLocalWatchlist([entry, ...current]);
  if (!auth.currentUser) return;
  try {
    const ref = doc(db, 'users', auth.currentUser.uid, 'watchlist', item.id);
    await setDoc(ref, entry);
  } catch {}
};

export const removeFromWatchlist = async (itemId: string): Promise<void> => {
  const current = readLocalWatchlist().filter(x => x.id !== itemId);
  writeLocalWatchlist(current);
  if (!auth.currentUser) return;
  try {
    await deleteDoc(doc(db, 'users', auth.currentUser.uid, 'watchlist', itemId));
  } catch {}
};

export const fetchWatchlist = async (): Promise<WatchlistItem[]> => {
  const local = readLocalWatchlist();
  if (!auth.currentUser) return local.sort((a, b) => b.addedAt - a.addedAt);
  try {
    const snap = await getDocs(collection(db, 'users', auth.currentUser.uid, 'watchlist'));
    const remote = snap.docs.map(d => d.data() as WatchlistItem);
    const mergedMap = new Map<string, WatchlistItem>();
    for (const item of [...remote, ...local]) {
      if (item && item.id && !mergedMap.has(item.id)) {
        mergedMap.set(item.id, item);
      }
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    writeLocalWatchlist(merged);
    return merged;
  } catch {
    return local.sort((a, b) => b.addedAt - a.addedAt);
  }
};

export const isInWatchlist = async (itemId: string): Promise<boolean> => {
  if (readLocalWatchlist().some(x => x.id === itemId)) return true;
  if (!auth.currentUser) return false;
  try {
    const d = await getDoc(doc(db, 'users', auth.currentUser.uid, 'watchlist', itemId));
    return d.exists();
  } catch { return false; }
};

// ── Discussion posts linked to content ────────────────────────────────────────

export const fetchDiscussionPostsByContentId = async (contentId: string): Promise<any[]> => {
  try {
    const q = query(collection(opsDb, 'discussionPosts'), where('linkedContentId', '==', contentId), limit(10));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => (b.upvotes || 0) - (a.upvotes || 0));
  } catch { return []; }
};

// ── Club membership Stripe checkout ───────────────────────────────────────────

// The server reads the club's price and owner; the client only picks monthly or yearly billing.
export const startClubMembershipCheckout = async (
  clubId: string,
  interval: 'month' | 'year',
  userIdToken: string,
): Promise<void> => {
  const res = await fetch('/api/stripe/club-membership', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userIdToken}` },
    body: JSON.stringify({ clubId, interval }),
  });
  if (!res.ok) {
    const { error } = await res.json().catch(() => ({ error: '' }));
    throw new Error(error || 'Failed to create club membership checkout');
  }
  const { url } = await res.json();
  if (url) window.location.href = url;
};

// ─── EVENTS & TICKETING ───────────────────────────────────────────────────────

export const createOrUpdateEvent = async (event: any): Promise<string> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/events', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
  });
  if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Failed to save event'); }
  const d = await res.json();
  return d.id;
};

export const fetchEvent = async (eventId: string): Promise<any> => {
  const res = await fetch(`/api/events/${eventId}`);
  if (!res.ok) return null;
  return res.json();
};

export const fetchPublicEvents = async (): Promise<any[]> => {
  const res = await fetch('/api/events/list');
  if (!res.ok) return [];
  const d = await res.json();
  return d.events ?? [];
};

export const fetchCreatorEvents = async (uid: string): Promise<any[]> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/events/creator/${uid}`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!res.ok) return [];
  const d = await res.json();
  return d.events ?? [];
};

export const DEFAULT_VENUE_PACKAGES: any[] = [
  {
    id: 'pkg_deluxe_bev',
    name: 'Deluxe Open Bar Package',
    category: 'ALCOHOL',
    type: 'UNLIMITED',
    description: 'Unlimited craft draft beers, premium wines by the glass, signature cocktails up to $16, zero-proof mocktails, fountain sodas, and energy drinks.',
    priceCents: 6500,
    totalUnits: -1,
    unitName: 'Drinks',
    eligibleItems: ['Craft Draft Beer', 'Wine by the Glass (up to $16)', 'Signature Craft Cocktails', 'Zero-Proof Mocktails', 'Fountain Soda', 'Red Bull & Energy Drinks', 'Still & Sparkling Water'],
    eligibleItemsDescription: 'All drinks up to $16 included at all bars. 1 drink at a time per pass.',
    stations: ['Main Stage Bar', 'Patio Lounge', 'VIP Mezzanine Bar'],
    cooldownMinutes: 5,
    souvenirCupIncluded: true,
    badgeColor: '#ec4899',
    isActive: true,
  },
  {
    id: 'pkg_refreshment',
    name: 'Refreshment Zero-Proof Package',
    category: 'DRINK',
    type: 'UNLIMITED',
    description: 'All-inclusive non-alcoholic craft mocktails, Coca-Cola Freestyle fountain refills, cold brew, energy drinks, and bottled sparkling waters with souvenir cup.',
    priceCents: 2800,
    totalUnits: -1,
    unitName: 'Drinks',
    eligibleItems: ['Artisan Mocktails', 'Coca-Cola Freestyle Fountain Refills', 'Nitro Cold Brew Coffee', 'San Pellegrino & Fiji Water', 'Red Bull'],
    eligibleItemsDescription: 'Unlimited non-alcoholic beverages at all venue stations.',
    stations: ['Main Stage Bar', 'Patio Lounge', 'Food Court Stations'],
    cooldownMinutes: 3,
    souvenirCupIncluded: true,
    badgeColor: '#06b6d4',
    isActive: true,
  },
  {
    id: 'pkg_food_tasting',
    name: 'Taste of the Venue / VIP 3-Course Food Pass',
    category: 'FOOD_AND_BEVERAGE',
    type: 'QUANTITY_CREDITS',
    description: '3 gourmet specialty food items or entrees across any participating festival food truck or venue culinary station.',
    priceCents: 3500,
    totalUnits: 3,
    unitName: 'Entrees / Plates',
    eligibleItems: ['Artisan Pizza Slices', 'Smoked BBQ Sliders', 'Gourmet Tacos', 'Truffle Fries & Loaded Nachos', 'Specialty Dessert'],
    eligibleItemsDescription: 'Valid for any 3 entrees or dishes across all culinary stalls.',
    stations: ['Food Truck Row', 'Main Concessions', 'VIP Chef Station'],
    badgeColor: '#f59e0b',
    isActive: true,
  },
  {
    id: 'pkg_craft_flight',
    name: 'Craft Brewery Tasting Flight (5 Pours)',
    category: 'ALCOHOL',
    type: 'QUANTITY_CREDITS',
    description: '5 pours of local craft beers, microbrew ciders, or hard seltzers. Perfect for sampling.',
    priceCents: 3000,
    totalUnits: 5,
    unitName: 'Pours / Cans',
    eligibleItems: ['Local IPA Drafts', 'Sour & Saison Ales', 'Hard Ciders', 'Craft Seltzers', 'Stout Pours'],
    eligibleItemsDescription: 'Redeemable for 5 distinct draft pours or 16oz craft cans.',
    stations: ['Main Stage Bar', 'Craft Beer Garden'],
    badgeColor: '#10b981',
    isActive: true,
  },
  {
    id: 'pkg_credit_50',
    name: '$50 Venue Dining & Bar Allowance',
    category: 'VALUE_ALLOWANCE',
    type: 'VALUE_ALLOWANCE',
    description: '$50.00 dollar-for-dollar credit balance redeemable for any food, drinks, or merch onsite at 10% discount.',
    priceCents: 4500,
    totalUnits: 5000,
    unitName: 'Cents',
    eligibleItems: ['All Bar Items', 'All Food Vendors', 'Non-Alcoholic Drinks'],
    eligibleItemsDescription: 'Valid dollar-for-dollar on any food or drink transaction across the entire venue.',
    stations: ['All Venue Bars', 'Food Truck Row', 'VIP Lounge'],
    badgeColor: '#8b5cf6',
    isActive: true,
  },
];

export const purchaseTickets = async (params: {
  eventId: string; tierId: string; quantity: number;
  holderName: string; holderEmail: string;
  physicalRequested?: boolean; customPackagingRequested?: boolean;
  shippingAddress?: any; promoCode?: string;
  selectedPackages?: any[];
}): Promise<{ url: string }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/events/${params.eventId}/tickets/purchase`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Failed to initiate purchase'); }
  return res.json();
};

export const redeemTicketPackage = async (params: {
  ticketId: string;
  packageId: string;
  units?: number;
  itemName: string;
  stationName: string;
  staffName?: string;
  notes?: string;
  overrideCooldown?: boolean;
}): Promise<{ success: boolean; package?: any; redemption?: any; reason?: string; cooldownActive?: boolean; remainingSeconds?: number }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/tickets/${params.ticketId}/redeem-package`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    return { success: false, reason: d.reason || 'Server error redeeming package' };
  }
  return res.json();
};

export const addPackageToTicket = async (ticketId: string, packageAddon: any): Promise<{ success: boolean; package?: any }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/tickets/${ticketId}/add-package`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ packageAddon }),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Failed to add package');
  }
  return res.json();
};

export const fetchMyTickets = async (): Promise<any[]> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch('/api/tickets', { headers: { Authorization: `Bearer ${idToken}` } });
  if (!res.ok) return [];
  const d = await res.json();
  return d.tickets ?? [];
};

export const fetchTicket = async (ticketId: string): Promise<any> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/tickets/${ticketId}`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!res.ok) return null;
  return res.json();
};

export const validateTicket = async (ticketId: string): Promise<{ valid: boolean; holderName?: string; tierName?: string; reason?: string }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/tickets/${ticketId}/validate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    return { valid: false, reason: d.reason || 'Server error' };
  }
  return res.json();
};

export const fetchEventAttendees = async (eventId: string): Promise<any[]> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/events/${eventId}/attendees`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!res.ok) return [];
  const d = await res.json();
  return d.attendees ?? [];
};

export const printTicket = async (ticketId: string, printerId: string, printNodeApiKey?: string, copies = 1): Promise<{ success: boolean; printJobId?: number }> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/tickets/${ticketId}/print`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ printerId, printNodeApiKey, copies }),
  });
  if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Print failed'); }
  return res.json();
};

export const startKioskSession = async (eventId: string, deviceLabel?: string): Promise<string> => {
  const idToken = await getRequiredIdToken();
  const res = await fetch(`/api/events/${eventId}/kiosk/session`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceLabel }),
  });
  if (!res.ok) throw new Error('Failed to start kiosk session');
  const d = await res.json();
  return d.sessionId;
};

// ── Podcast RSS Settings ──────────────────────────────────────────────────────

export const savePodcastRssSettings = async (settings: Partial<PodcastRssSettings>): Promise<void> => {
  if (!auth.currentUser) return;
  try {
    await updateDoc(doc(db, 'users', auth.currentUser.uid), { podcastRss: settings });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `users/${auth.currentUser.uid}`);
  }
};

export const fetchPodcastRssSettings = async (uid?: string): Promise<PodcastRssSettings | null> => {
  const targetUid = uid ?? auth.currentUser?.uid;
  if (!targetUid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', targetUid));
    return (snap.data()?.podcastRss as PodcastRssSettings) ?? null;
  } catch {
    return null;
  }
};

export const syncImportedEpisodes = async (episodes: ImportedRssEpisode[]): Promise<void> => {
  if (!auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const colRef = collection(db, 'podcastImports', uid, 'episodes');
  // Write episodes in batches of 500 (Firestore limit)
  const chunks: ImportedRssEpisode[][] = [];
  for (let i = 0; i < episodes.length; i += 500) {
    chunks.push(episodes.slice(i, i + 500));
  }
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    chunk.forEach(ep => {
      const safeId = ep.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || `ep_${Date.now()}`;
      batch.set(doc(colRef, safeId), ep, { merge: true });
    });
    await batch.commit();
  }
  await updateDoc(doc(db, 'users', uid), {
    'podcastRss.lastSynced': Date.now(),
    'podcastRss.importedEpisodeCount': episodes.length,
  });
};

export const backfillMyAlbumArtistIds = async (): Promise<number> => {
  const uid = auth.currentUser?.uid;
  if (!uid) return 0;
  const snap = await getDocs(query(collection(db, 'albums'), where('ownerId', '==', uid)));
  let fixed = 0;
  for (const albumDoc of snap.docs) {
    const tracks: any[] = albumDoc.data().tracks ?? [];
    if (!tracks.some(t => !t.artistId)) continue;
    const updatedTracks = tracks.map(t => t.artistId ? t : { ...t, artistId: uid });
    await updateDoc(albumDoc.ref, { tracks: updatedTracks });
    fixed++;
  }
  return fixed;
};

export const fetchImportedEpisodes = async (uid: string): Promise<ImportedRssEpisode[]> => {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'podcastImports', uid, 'episodes'),
        orderBy('pubDate', 'desc'),
        limit(200)
      )
    );
    return snap.docs.map(d => d.data() as ImportedRssEpisode);
  } catch {
    return [];
  }
};

/* ═══════════════════════════════════════════════════════════════════════════
   ADVANCE THREAT PROTECTION & CHIEF SECURITY OFFICER (CSO) CLIENT HELPERS
   ═══════════════════════════════════════════════════════════════════════════ */

// The threat-protection API is platform-admin only (server: authMiddleware + requireVerifiedAdmin),
// so every call must carry the signed-in user's ID token.
const threatFetch = async (path: string, init: RequestInit = {}): Promise<Response> => {
  let token: string | null = null;
  try { token = (await auth.currentUser?.getIdToken()) || null; } catch { /* unauthenticated → server answers 401 */ }
  return fetch(`/api/security/threat-protection/${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
};

// No local fallbacks: these used to fall back to an in-browser CsoAgentService with seeded fake telemetry (and a
// dispatch fallback that reported emailSent:true without sending). A failed request now returns null / [] /
// ok:false and the admin UI shows the failure. Real data: the Security & IT Council (server-side).
export const fetchThreatStats = async (): Promise<SecurityPlatformStats | null> => {
  try {
    const res = await threatFetch('stats');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('[threat-protection] stats unavailable:', err);
    return null;
  }
};

export const fetchThreatEvents = async (): Promise<SecurityThreatEvent[]> => {
  try {
    const res = await threatFetch('events');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.events || [];
  } catch (err) {
    console.warn('[threat-protection] events unavailable:', err);
    return [];
  }
};

export const fetchThreatMapData = async (): Promise<SecurityGeoPing[]> => {
  try {
    const res = await threatFetch('map-data');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.pings || [];
  } catch {
    return [];
  }
};

export const fetchCsoAssessment = async (refresh: boolean = false): Promise<CsoAssessment | null> => {
  try {
    const res = await threatFetch(`assessment?refresh=${refresh}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.assessment || null;
  } catch (err) {
    console.warn('[threat-protection] assessment unavailable:', err);
    return null;
  }
};

export const simulateThreatAttack = async (isMalicious: boolean, targetUserUid?: string): Promise<SecurityThreatEvent | null> => {
  try {
    const res = await threatFetch('simulate-attack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isMalicious, targetUserUid })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.event || null;
  } catch {
    return null;
  }
};

export const dispatchThreatAlert = async (eventId?: string, email?: string): Promise<{ ok: boolean; emailSent?: boolean; chatDelivered?: boolean; emailError?: string; simulated?: boolean; error?: string }> => {
  try {
    const res = await threatFetch('dispatch-alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId, email })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, emailSent: false, chatDelivered: false, error: data?.error || `HTTP ${res.status}` };
    return data;
  } catch (err: any) {
    return { ok: false, emailSent: false, chatDelivered: false, error: String(err?.message || err) };
  }
};

export const warnUserThreat = async (uid: string, vector?: string, details?: string): Promise<UserThreatWarning | null> => {
  try {
    const res = await threatFetch('warn-user', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, vector, details })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.warning || null;
  } catch {
    return null;
  }
};

// ── Security & IT Council (platform admin) ───────────────────────────────────
/** Thin JSON helper for components/admin/SecurityCouncilPanel.tsx. Throws with the server's error text. */
export const securityCouncilApi = async <T = any>(path: string, init: RequestInit = {}): Promise<T> => {
  let token: string | null = null;
  try { token = (await auth.currentUser?.getIdToken()) || null; } catch { /* server answers 401 */ }
  const res = await fetch(`/api/security/council/${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any)?.error || `HTTP ${res.status}`);
  return data as T;
};
