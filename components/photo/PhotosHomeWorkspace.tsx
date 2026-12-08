/**
 * PhotosHomeWorkspace — Unified Plajah Photos P1 Home (Mobile + Desktop, Dark + Light).
 * Implements Claude's approved 8-board Photos design:
 *  - Desktop: 248px side rail + search/zoom/Select/Upload top bar + day-grouped grid + right date scrubber
 *  - Phone: Library header + backup progress banner + 3-col edge-to-edge timeline + date scrubber + Upload FAB + 4-tab bottom bar
 *  - Bulk select: long-press + pointer-drag across tiles, Select day, Share/Download(ZIP)/Album/Privacy/Favorite/Delete
 *  - Full-screen viewer (PhotosFullViewer) + non-destructive PhotoEditPanel persistence
 *  - 30-day Recently Deleted with Restore & permanent delete (cleans up Firebase Storage derivatives)
 *  - Working Albums (open, rename, privacy, add/remove, delete, View as Gallery, Make a Show)
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, Suspense, lazy } from 'react';
import {
  Aperture,
  Check,
  ChevronLeft,
  Cloud,
  CloudUpload,
  Download,
  Edit3,
  FolderOpen,
  FolderPlus,
  Globe,
  Grid,
  Heart,
  Image as ImageIcon,
  Images,
  Loader2,
  Lock,
  MapPin,
  MoreHorizontal,
  Play,
  Plus,
  QrCode,
  Repeat,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import type { Photo, PhotoAlbum, PhotoGallery, PhotoPrivacy, UserProfile } from '../../types';
import { gridSrc } from '../../services/imageDerivatives';
import { convertImageBlob, isHeicFile } from '../../services/crossover/imageConvert';
import { adjustmentToCssFilter, PHOTO_IMPORT_SOURCES, PHOTOGRAPHER_PRO_FEATURES } from '../../services/photoEditingService';
import { galleryFromAlbum, fetchUserGalleries, deleteGallery } from '../../services/galleryService';
import { auth } from '../../services/firebase';
import {
  PHOTO_PRIVACY_LABELS,
  buildDateScrubberEntries,
  buildPlaceGroups,
  daysRemainingInTrash,
  downloadPhotosBundle,
  filterLibraryPhotos,
  formatBytes,
  formatDurationSec,
  groupPhotosByTimeline,
  isFavoritedBy,
  privacyToFields,
  resolvePhotoPrivacy,
  sharePhotos,
  splitActiveAndDeleted,
  type LibraryBucket,
  type TimelineZoom,
} from '../../services/photos/photoLibrary';
import {
  addPhotosToLibraryAlbum,
  createLibraryAlbum,
  deleteLibraryAlbum,
  fetchLibraryPhotos,
  fetchUserPhotoAlbums,
  movePhotosToTrash,
  permanentlyDeletePhotos,
  removePhotosFromLibraryAlbum,
  restorePhotosFromTrash,
  savePhotoEditRecipe,
  setPhotosFavorited,
  updateLibraryAlbum,
  updatePhotoDetails,
  updatePhotosPrivacy,
  uploadLibraryPhoto,
} from '../../services/photos/photoService';
import PhotoEditPanel from '../PhotoEditPanel';
import PhotosFullViewer from './PhotosFullViewer';
import { ImageConverter } from './ImageConverter';
import type { ShowSourcePhoto } from './ThemedShowStudio';

const ThemedShowStudio = lazy(() => import('./ThemedShowStudio'));
const toShowSource = (p: Photo): ShowSourcePhoto => ({
  id: p.id,
  url: p.url,
  title: p.title,
  caption: p.description,
  takenAt: p.takenAt ?? p.timestamp,
});

const ALBUM_DOT_COLORS = ['#c9925c', '#d6b3d1', '#4f7da3', '#7fa36b', '#e5927a', '#D0BCFF'];
const RIGHTS_SESSION_KEY = 'plajah_photos_rights_confirmed_v1';

type MobileTab = 'library' | 'albums' | 'shared' | 'search';
type ExtraView = null | 'shows' | 'import' | 'pro';

export interface PhotosHomeWorkspaceProps {
  /** Signed-in user profile when embedded in Profile → Photos tab. Optional when launched from GlobalPhotosView. */
  profile?: UserProfile;
  onUpdateProfile?: (updated: UserProfile) => void;
  /** Initial photos when supplied by parent (if omitted, fetched for auth.currentUser). */
  initialPhotos?: Photo[];
  /** Compact mode hides full-viewport outer min-height when embedded inside profile tab. */
  embedded?: boolean;
  /** Optional hook to jump straight to Plajah Forge / Made tab. */
  onOpenMade?: () => void;
}

const PhotosHomeWorkspace: React.FC<PhotosHomeWorkspaceProps> = ({
  profile,
  onUpdateProfile,
  initialPhotos,
  embedded = false,
  onOpenMade,
}) => {
  const uid = profile?.uid || auth.currentUser?.uid || '';
  const displayName = profile?.displayName || auth.currentUser?.displayName || 'My';

  // Core data
  const [photos, setPhotos] = useState<Photo[]>(() => profile?.photos || initialPhotos || []);
  const [albums, setAlbums] = useState<PhotoAlbum[]>(() => profile?.photoAlbums || []);
  const [loadingData, setLoadingData] = useState(() => !profile?.photos && !initialPhotos);

  // Sync from profile prop when parent updates externally
  useEffect(() => {
    if (profile?.photos) setPhotos(profile.photos);
  }, [profile?.photos]);

  // Hydrate photos (if standalone) & always hydrate photo_albums from Firestore
  useEffect(() => {
    if (!uid) {
      setLoadingData(false);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const [fetchedAlbums, fetchedPhotos] = await Promise.all([
          fetchUserPhotoAlbums(uid),
          !profile?.photos ? fetchLibraryPhotos(uid) : Promise.resolve(null),
        ]);
        if (!alive) return;
        setAlbums(fetchedAlbums);
        if (fetchedPhotos) setPhotos(fetchedPhotos);
      } catch (err) {
        console.warn('[PhotosHome] hydration failed:', err);
      } finally {
        if (alive) setLoadingData(false);
      }
    })();
    return () => { alive = false; };
  }, [uid, !!profile?.photos]);

  const commitPhotos = useCallback(
    (updater: (prev: Photo[]) => Photo[]) => {
      setPhotos((prev) => {
        const next = updater(prev);
        if (profile && onUpdateProfile) onUpdateProfile({ ...profile, photos: next });
        return next;
      });
    },
    [profile, onUpdateProfile],
  );

  const commitAlbums = useCallback(
    (updater: (prev: PhotoAlbum[]) => PhotoAlbum[]) => {
      setAlbums((prev) => {
        const next = updater(prev);
        if (profile && onUpdateProfile) onUpdateProfile({ ...profile, photoAlbums: next });
        return next;
      });
    },
    [profile, onUpdateProfile],
  );

  // Navigation & view state
  const [bucket, setBucket] = useState<LibraryBucket>('all');
  const [mobileTab, setMobileTab] = useState<MobileTab>('library');
  const [activeAlbumId, setActiveAlbumId] = useState<string | null>(null);
  const [extraView, setExtraView] = useState<ExtraView>(null);
  const [zoom, setZoom] = useState<TimelineZoom>('days');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchChip, setSearchChip] = useState<'all' | 'photos' | 'videos' | 'favorites'>('all');
  const [activeScrubKey, setActiveScrubKey] = useState<string | null>(null);
  const [scrubBubble, setScrubBubble] = useState<string | null>(null);

  // Selection state (supports long-press + drag-select!)
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const dragSelectRef = useRef<{ active: boolean; mode: 'add' | 'remove'; timer: number | null; moved: boolean }>({
    active: false,
    mode: 'add',
    timer: null,
    moved: false,
  });

  // Viewer, editor, modals, tools
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [editingPhoto, setEditingPhoto] = useState<Photo | null>(null);
  const [showCreateAlbum, setShowCreateAlbum] = useState(false);
  const [newAlbumTitle, setNewAlbumTitle] = useState('');
  const [newAlbumPrivacy, setNewAlbumPrivacy] = useState<'PRIVATE' | 'FRIENDS' | 'PUBLIC'>('PRIVATE');
  const [showAddToAlbumModal, setShowAddToAlbumModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [renamingAlbum, setRenamingAlbum] = useState<PhotoAlbum | null>(null);
  const [renameAlbumText, setRenameAlbumText] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [converterOpen, setConverterOpen] = useState(false);
  const [showGalleries, setShowGalleries] = useState(false);
  const [myGalleries, setMyGalleries] = useState<PhotoGallery[]>([]);
  const [loadingGalleries, setLoadingGalleries] = useState(false);
  const [showSeed, setShowSeed] = useState<{ key: number; photos: Photo[] } | null>(null);

  // Upload state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(() => {
    try { return sessionStorage.getItem(RIGHTS_SESSION_KEY) === '1'; } catch { return false; }
  });
  const [keepLocationOnUpload, setKeepLocationOnUpload] = useState(false);
  const [uploadState, setUploadState] = useState<{ done: number; total: number; filePct: number } | null>(null);

  // Toast with optional Undo callback (for soft delete!)
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string, undo?: () => void) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ msg, undo });
    toastTimerRef.current = window.setTimeout(() => setToast(null), undo ? 5200 : 2800);
  }, []);

  // Section refs for date scrubber jumping
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  // Ctrl+K / Cmd+K focuses search bar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && selectionMode) {
        setSelectionMode(false);
        setSelectedIds(new Set());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectionMode]);

  // Derived photo sets & counts
  const { active: activePhotos, deleted: deletedPhotos } = useMemo(() => splitActiveAndDeleted(photos), [photos]);
  const activeAlbum = useMemo(
    () => (activeAlbumId ? albums.find((a) => a.id === activeAlbumId) || null : null),
    [albums, activeAlbumId],
  );

  const counts = useMemo(() => {
    const now = Date.now();
    return {
      all: activePhotos.length,
      favorites: activePhotos.filter((p) => isFavoritedBy(p, uid)).length,
      videos: activePhotos.filter((p) => p.mediaType === 'VIDEO').length,
      recent: activePhotos.filter((p) => now - p.timestamp <= 14 * 86400000).length,
      places: activePhotos.filter((p) => !!(p.placeLabel?.trim() || p.gps)).length,
      deleted: deletedPhotos.length,
    };
  }, [activePhotos, deletedPhotos, uid]);

  const totalUsedBytes = useMemo(
    () => photos.reduce((acc, p) => acc + (p.fileSize || 0), 0),
    [photos],
  );

  const effectiveQuery = useMemo(() => {
    const parts: string[] = [];
    if (searchQuery.trim()) parts.push(searchQuery.trim());
    if (mobileTab === 'search') {
      if (searchChip === 'videos') parts.push('video');
      else if (searchChip === 'photos') parts.push('photo');
    }
    return parts.join(' ');
  }, [searchQuery, mobileTab, searchChip]);

  const visiblePhotos = useMemo(() => {
    const baseBucket: LibraryBucket =
      mobileTab === 'search' && searchChip === 'favorites' ? 'favorites' : bucket;
    return filterLibraryPhotos(photos, {
      bucket: activeAlbum ? 'all' : baseBucket,
      album: activeAlbum,
      query: effectiveQuery,
      uid,
    });
  }, [photos, bucket, activeAlbum, effectiveQuery, uid, mobileTab, searchChip]);

  const sections = useMemo(
    () => groupPhotosByTimeline(visiblePhotos, bucket === 'deleted' ? 'all' : zoom),
    [visiblePhotos, zoom, bucket],
  );

  const scrubberEntries = useMemo(() => buildDateScrubberEntries(sections), [sections]);
  const placeGroups = useMemo(() => buildPlaceGroups(activePhotos), [activePhotos]);

  // Flat ordered index for PhotosFullViewer
  const flatVisiblePhotos = useMemo(() => sections.flatMap((s) => s.photos), [sections]);
  const photoIndexById = useMemo(() => {
    const map = new Map<string, number>();
    flatVisiblePhotos.forEach((p, idx) => map.set(p.id, idx));
    return map;
  }, [flatVisiblePhotos]);

  const selectedPhotoList = useMemo(
    () => flatVisiblePhotos.filter((p) => selectedIds.has(p.id)),
    [flatVisiblePhotos, selectedIds],
  );

  const jumpToSection = (sectionKey: string, label: string) => {
    setActiveScrubKey(sectionKey);
    setScrubBubble(label);
    sectionRefs.current[sectionKey]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => setScrubBubble((cur) => (cur === label ? null : cur)), 1100);
  };

  // ── Upload flow (HEIC auto-convert, EXIF takenAt, opt-in GPS, progress bar) ──
  const handleUploadClick = () => {
    if (!auth.currentUser) {
      showToast('Sign in to upload photos to your cloud library');
      return;
    }
    if (rightsConfirmed) {
      fileInputRef.current?.click();
    } else {
      setShowUploadModal(true);
    }
  };

  const uploadBatch = async (files: File[]) => {
    if (!files.length) return;
    setUploadState({ done: 0, total: files.length, filePct: 0 });
    const uploaded: Photo[] = [];
    for (let i = 0; i < files.length; i++) {
      let file = files[i];
      if (isHeicFile(file)) {
        try {
          const converted = await convertImageBlob(file, file.name, { target: 'jpg', quality: 0.92 });
          file = new File([converted.blob], converted.name, { type: 'image/jpeg', lastModified: file.lastModified });
        } catch (err) {
          console.warn('[PhotosHome] HEIC conversion failed, uploading original:', err);
        }
      }
      try {
        const created = await uploadLibraryPhoto(
          file,
          { privacy: 'PRIVATE', isPublic: false },
          {
            keepLocation: keepLocationOnUpload,
            onProgress: (pct) => setUploadState({ done: i, total: files.length, filePct: pct }),
          },
        );
        if (created) uploaded.push(created);
      } catch (err) {
        console.error('[PhotosHome] Upload failed for', file.name, err);
      }
      setUploadState({ done: i + 1, total: files.length, filePct: 100 });
    }
    if (uploaded.length) {
      commitPhotos((prev) => [...uploaded, ...prev]);
      if (activeAlbum) {
        const ids = uploaded.map((p) => p.id);
        await addPhotosToLibraryAlbum(activeAlbum.id, ids).catch(() => {});
        commitAlbums((prev) =>
          prev.map((a) => (a.id === activeAlbum.id ? { ...a, photoIds: [...new Set([...a.photoIds, ...ids])] } : a)),
        );
      }
      showToast(`Backed up ${uploaded.length} ${uploaded.length === 1 ? 'item' : 'items'} to your cloud library`);
    }
    setUploadState(null);
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    e.target.value = '';
    await uploadBatch(files);
  };

  // ── Mutations (Favorite, Privacy, Soft-delete, Restore, Permanent Delete, Edit Recipe, Albums) ──
  const handleToggleFavorite = async (target: Photo) => {
    if (!uid) return;
    const nextFav = !isFavoritedBy(target, uid);
    commitPhotos((prev) =>
      prev.map((p) => {
        if (p.id !== target.id) return p;
        const cur = Array.isArray(p.favorites) ? p.favorites : [];
        const favorites = nextFav ? [...new Set([...cur, uid])] : cur.filter((x) => x !== uid);
        return { ...p, favorites, likesCount: Math.max(0, (p.likesCount || 0) + (nextFav ? 1 : -1)) };
      }),
    );
    await setPhotosFavorited([target.id], nextFav).catch(() => {});
  };

  const handleBulkFavorite = async () => {
    if (!uid || selectedPhotoList.length === 0) return;
    const allFav = selectedPhotoList.every((p) => isFavoritedBy(p, uid));
    const nextFav = !allFav;
    const idSet = new Set(selectedPhotoList.map((p) => p.id));
    commitPhotos((prev) =>
      prev.map((p) => {
        if (!idSet.has(p.id)) return p;
        const cur = Array.isArray(p.favorites) ? p.favorites : [];
        const favorites = nextFav ? [...new Set([...cur, uid])] : cur.filter((x) => x !== uid);
        return { ...p, favorites };
      }),
    );
    await setPhotosFavorited([...idSet], nextFav).catch(() => {});
    showToast(nextFav ? `Favorited ${idSet.size} items` : `Removed ${idSet.size} from Favorites`);
  };

  const handleChangePrivacy = async (photoIds: string[], privacy: PhotoPrivacy) => {
    const fields = privacyToFields(privacy);
    const idSet = new Set(photoIds);
    commitPhotos((prev) => prev.map((p) => (idSet.has(p.id) ? { ...p, ...fields } : p)));
    await updatePhotosPrivacy(photoIds, privacy).catch(() => {});
    showToast(`Set ${photoIds.length === 1 ? 'photo' : `${photoIds.length} items`} to ${PHOTO_PRIVACY_LABELS[privacy].detail}`);
  };

  const handleSoftDelete = async (photoIds: string[]) => {
    if (photoIds.length === 0) return;
    const idSet = new Set(photoIds);
    const now = Date.now();
    commitPhotos((prev) =>
      prev.map((p) => (idSet.has(p.id) ? { ...p, deletedAt: now, isPublic: false, privacy: 'PRIVATE' } : p)),
    );
    setSelectedIds(new Set());
    setSelectionMode(false);
    await movePhotosToTrash(photoIds).catch(() => {});
    showToast(
      `Moved ${photoIds.length === 1 ? 'item' : `${photoIds.length} items`} to Recently Deleted (30 days)`,
      () => { void handleRestoreFromTrash(photoIds); },
    );
  };

  const handleRestoreFromTrash = async (photoIds: string[]) => {
    if (photoIds.length === 0) return;
    const idSet = new Set(photoIds);
    commitPhotos((prev) => prev.map((p) => (idSet.has(p.id) ? { ...p, deletedAt: null } : p)));
    setSelectedIds(new Set());
    setSelectionMode(false);
    await restorePhotosFromTrash(photoIds).catch(() => {});
    showToast(`Restored ${photoIds.length === 1 ? 'item' : `${photoIds.length} items`}`);
  };

  const handlePermanentDelete = async (photoIds: string[]) => {
    if (photoIds.length === 0) return;
    const targets = photos.filter((p) => photoIds.includes(p.id));
    const idSet = new Set(photoIds);
    commitPhotos((prev) => prev.filter((p) => !idSet.has(p.id)));
    // Also clean dangling references from user albums
    commitAlbums((prev) =>
      prev.map((a) => ({ ...a, photoIds: a.photoIds.filter((pid) => !idSet.has(pid)) })),
    );
    setSelectedIds(new Set());
    setSelectionMode(false);
    await permanentlyDeletePhotos(photoIds, targets).catch(() => {});
    showToast(`Permanently deleted ${photoIds.length === 1 ? 'item' : `${photoIds.length} items`} and freed storage`);
  };

  const handleUpdateDetails = async (
    target: Photo,
    updates: Partial<Pick<Photo, 'title' | 'description' | 'placeLabel'>>,
  ) => {
    commitPhotos((prev) => prev.map((p) => (p.id === target.id ? { ...p, ...updates } : p)));
    await updatePhotoDetails(target.id, updates).catch(() => {});
  };

  const handleSaveEditRecipe = async (target: Photo, recipe: import('../../services/photoEditingService').PhotoEditRecipe | null) => {
    commitPhotos((prev) => prev.map((p) => (p.id === target.id ? { ...p, editRecipe: recipe } : p)));
    await savePhotoEditRecipe(target.id, recipe).catch(() => {});
    showToast(recipe ? 'Saved non-destructive edits' : 'Reverted to original');
  };

  const handleCreateAlbum = async (titleInput?: string, initialPhotoIds?: string[]) => {
    const title = (titleInput ?? newAlbumTitle).trim();
    if (!title) return;
    const ids = initialPhotoIds ?? [...selectedIds];
    const created = await createLibraryAlbum({
      title,
      photoIds: ids,
      privacy: newAlbumPrivacy,
      isPublic: newAlbumPrivacy === 'PUBLIC',
    });
    if (created) {
      commitAlbums((prev) => [created, ...prev]);
      showToast(`Created album “${created.title}”`);
    }
    setNewAlbumTitle('');
    setShowCreateAlbum(false);
    setShowAddToAlbumModal(false);
    if (!initialPhotoIds) {
      setSelectedIds(new Set());
      setSelectionMode(false);
    }
  };

  const handleAddToAlbum = async (albumId: string, photoIds: string[]) => {
    if (!albumId || photoIds.length === 0) return;
    commitAlbums((prev) =>
      prev.map((a) =>
        a.id === albumId
          ? { ...a, photoIds: [...new Set([...a.photoIds, ...photoIds])], coverPhotoId: a.coverPhotoId || photoIds[0] }
          : a,
      ),
    );
    await addPhotosToLibraryAlbum(albumId, photoIds).catch(() => {});
    const alb = albums.find((a) => a.id === albumId);
    showToast(`Added ${photoIds.length} ${photoIds.length === 1 ? 'item' : 'items'} to ${alb?.title || 'album'}`);
    setShowAddToAlbumModal(false);
    setSelectedIds(new Set());
    setSelectionMode(false);
  };

  const handleRemoveFromAlbum = async (albumId: string, photoIds: string[]) => {
    const idSet = new Set(photoIds);
    commitAlbums((prev) =>
      prev.map((a) => (a.id === albumId ? { ...a, photoIds: a.photoIds.filter((id) => !idSet.has(id)) } : a)),
    );
    await removePhotosFromLibraryAlbum(albumId, photoIds).catch(() => {});
    showToast('Removed from album');
  };

  const handleRenameAlbum = async () => {
    if (!renamingAlbum || !renameAlbumText.trim()) return;
    const nextTitle = renameAlbumText.trim();
    commitAlbums((prev) => prev.map((a) => (a.id === renamingAlbum.id ? { ...a, title: nextTitle } : a)));
    await updateLibraryAlbum(renamingAlbum.id, { title: nextTitle }).catch(() => {});
    setRenamingAlbum(null);
    setRenameAlbumText('');
    showToast('Album renamed');
  };

  const handleDeleteAlbum = async (alb: PhotoAlbum) => {
    commitAlbums((prev) => prev.filter((a) => a.id !== alb.id));
    if (activeAlbumId === alb.id) setActiveAlbumId(null);
    await deleteLibraryAlbum(alb.id).catch(() => {});
    showToast(`Deleted album “${alb.title}” (photos kept in library)`);
  };

  // Existing Plajah Gallery & Show integrations preserved cleanly
  const openAsGallery = (title: string, list: Photo[]) => {
    if (!list.length) return;
    const gallery = galleryFromAlbum(
      { id: `preview_${Date.now()}`, title, ownerId: uid, photoIds: list.map((p) => p.id), curatorName: displayName },
      list,
    );
    window.dispatchEvent(new CustomEvent('plajah:openGallery', { detail: { gallery, photos: list } }));
  };

  const openGalleryEditor = (galleryId?: string) =>
    window.dispatchEvent(new CustomEvent('plajah:openGalleryEditor', { detail: { galleryId } }));

  const openMyGalleries = async () => {
    setShowGalleries(true);
    setLoadingGalleries(true);
    const list = uid ? await fetchUserGalleries(uid) : [];
    setMyGalleries(list);
    setLoadingGalleries(false);
  };

  const startShow = (list: Photo[]) => {
    setShowSeed({ key: Date.now(), photos: list.filter((p) => p.mediaType !== 'VIDEO') });
    setExtraView('shows');
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  // ── Touch long-press & pointer-drag selection handlers ──
  const toggleSelected = (photoId: string, forceMode?: 'add' | 'remove') => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const shouldAdd = forceMode ? forceMode === 'add' : !next.has(photoId);
      if (shouldAdd) next.add(photoId);
      else next.delete(photoId);
      return next;
    });
  };

  const handleTilePointerDown = (photoId: string, e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragSelectRef.current.moved = false;

    if (selectionMode) {
      const mode: 'add' | 'remove' = selectedIds.has(photoId) ? 'remove' : 'add';
      dragSelectRef.current.active = true;
      dragSelectRef.current.mode = mode;
      return;
    }

    // Long-press (~400ms) enters selection mode on touch/mouse
    if (dragSelectRef.current.timer) window.clearTimeout(dragSelectRef.current.timer);
    dragSelectRef.current.timer = window.setTimeout(() => {
      dragSelectRef.current.active = true;
      dragSelectRef.current.mode = 'add';
      setSelectionMode(true);
      setSelectedIds(new Set([photoId]));
      if (navigator.vibrate) navigator.vibrate(15);
    }, 380);
  };

  const handleGridPointerMove = (e: React.PointerEvent) => {
    if (!dragSelectRef.current.active) {
      if (dragSelectRef.current.timer) {
        dragSelectRef.current.moved = true;
        window.clearTimeout(dragSelectRef.current.timer);
        dragSelectRef.current.timer = null;
      }
      return;
    }
    dragSelectRef.current.moved = true;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-photo-id]');
    const pid = el?.dataset.photoId;
    if (pid) toggleSelected(pid, dragSelectRef.current.mode);
  };

  const stopDragSelect = () => {
    if (dragSelectRef.current.timer) {
      window.clearTimeout(dragSelectRef.current.timer);
      dragSelectRef.current.timer = null;
    }
    dragSelectRef.current.active = false;
  };

  const toggleSelectDay = (dayPhotos: Photo[]) => {
    const allIn = dayPhotos.every((p) => selectedIds.has(p.id));
    setSelectionMode(true);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of dayPhotos) {
        if (allIn) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectionMode(true);
    if (selectedIds.size === flatVisiblePhotos.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(flatVisiblePhotos.map((p) => p.id)));
  };

  const exitSelection = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  // Editing view takes over cleanly with persisted save + Revert
  if (editingPhoto) {
    return (
      <div className="min-w-0 overflow-hidden bg-[#08090b] rounded-2xl">
        <PhotoEditPanel
          photo={editingPhoto}
          variant="workflow"
          onClose={() => setEditingPhoto(null)}
          onApply={(recipe) => { void handleSaveEditRecipe(editingPhoto, recipe); }}
          onRevert={() => { void handleSaveEditRecipe(editingPhoto, null); }}
        />
      </div>
    );
  }

  // Storage meter calculation (50 GB default display quota)
  const quotaBytes = 50 * 1024 * 1024 * 1024;
  const usedPct = Math.max(totalUsedBytes > 0 ? 2 : 0, Math.min(100, Math.round((totalUsedBytes / quotaBytes) * 100)));
  const uploadPct = uploadState
    ? Math.min(100, Math.round(((uploadState.done + uploadState.filePct / 100) / Math.max(1, uploadState.total)) * 100))
    : 0;

  const selectBucket = (next: LibraryBucket) => {
    setExtraView(null);
    setActiveAlbumId(null);
    setBucket(next);
    setMobileTab(next === 'shared' ? 'shared' : 'library');
    exitSelection();
  };

  const openAlbum = (alb: PhotoAlbum) => {
    setExtraView(null);
    setActiveAlbumId(alb.id);
    setBucket('all');
    setMobileTab('library');
    exitSelection();
  };

  // Helper to render album 4-up cover
  const renderAlbumCover = (alb: PhotoAlbum) => {
    const covers = (alb.photoIds || [])
      .slice(0, 4)
      .map((pid) => activePhotos.find((p) => p.id === pid))
      .filter(Boolean) as Photo[];
    if (covers.length === 0) {
      return (
        <div className="w-full h-full flex items-center justify-center" style={{ background: 'var(--pj-glass-2)', color: 'var(--pj-text-faint)' }}>
          <ImageIcon size={32} />
        </div>
      );
    }
    if (covers.length === 1) {
      return <img src={gridSrc(covers[0])} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />;
    }
    return (
      <div className="grid grid-cols-2 grid-rows-2 w-full h-full gap-px bg-black/20">
        {covers.map((c) => (
          <img key={c.id} src={gridSrc(c)} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
        ))}
      </div>
    );
  };

  const headingTitle = activeAlbum
    ? activeAlbum.title
    : extraView === 'shows'
    ? 'Themed Shows'
    : extraView === 'import'
    ? 'Cloud Import'
    : extraView === 'pro'
    ? 'Pro Showcase'
    : bucket === 'favorites'
    ? 'Favorites'
    : bucket === 'videos'
    ? 'Videos'
    : bucket === 'recent'
    ? 'Recently added'
    : bucket === 'places'
    ? 'Places'
    : bucket === 'deleted'
    ? 'Recently deleted'
    : bucket === 'shared'
    ? 'Shared albums'
    : mobileTab === 'albums'
    ? 'Albums'
    : mobileTab === 'search'
    ? 'Find a photo'
    : 'Photos';

  const headingEyebrow = activeAlbum
    ? 'Album'
    : bucket === 'deleted'
    ? '30-day restore'
    : mobileTab === 'albums'
    ? 'Albums'
    : mobileTab === 'search'
    ? 'Search'
    : mobileTab === 'shared'
    ? 'Shared'
    : 'Library';

  return (
    <div
      className={`relative flex w-full min-w-0 rounded-2xl overflow-hidden ${embedded ? 'min-h-[680px]' : 'min-h-[calc(100dvh-5rem)]'}`}
      style={{
        background: 'var(--bg-color, #020202)',
        color: 'var(--pj-text)',
        fontFamily: 'var(--font-body, Inter, system-ui, sans-serif)',
        border: embedded ? '1px solid var(--pj-border)' : undefined,
      }}
      onPointerUp={stopDragSelect}
      onPointerCancel={stopDragSelect}
    >
      {/* Hidden camera-roll / file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*,.heic,.heif"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />

      {/* ═══════════════════ DESKTOP 248px SIDE RAIL (DesktopLibrary board) ═══════════════════ */}
      <aside
        className="hidden lg:flex w-[248px] shrink-0 flex-col gap-5 px-3.5 py-6 border-r"
        style={{
          borderColor: 'var(--pj-border)',
          background: 'var(--pj-glass-1)',
        }}
      >
        <div className="px-2.5 flex flex-col gap-0.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
            Plajah
          </span>
          <span
            className="text-[24px] font-bold leading-tight"
            style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)', color: 'var(--pj-text)' }}
          >
            Photos
          </span>
        </div>

        {/* Library group */}
        <nav aria-label="Library" className="flex flex-col gap-0.5">
          <span className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--pj-text-faint)' }}>
            Library
          </span>
          {[
            { id: 'all' as LibraryBucket, label: 'All photos', count: counts.all, icon: Grid },
            { id: 'favorites' as LibraryBucket, label: 'Favorites', count: counts.favorites, icon: Heart },
            { id: 'videos' as LibraryBucket, label: 'Videos', count: counts.videos, icon: Video },
            { id: 'recent' as LibraryBucket, label: 'Recently added', count: counts.recent, icon: Sparkles },
          ].map((item) => {
            const on = !activeAlbum && !extraView && bucket === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectBucket(item.id)}
                className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[14px] font-medium text-left transition"
                style={{
                  background: on ? 'rgba(255,140,0,0.16)' : 'transparent',
                  color: on ? 'var(--pj-text)' : 'var(--pj-text-2)',
                }}
              >
                <item.icon size={15} style={{ color: on ? 'var(--pj-accent-ink, #FF8C00)' : 'var(--pj-text-muted)' }} />
                <span className="flex-1 truncate">{item.label}</span>
                <span className="text-[12px] tabular-nums" style={{ color: 'var(--pj-text-faint)' }}>
                  {item.count}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Albums group */}
        <nav aria-label="Albums" className="flex flex-col gap-0.5 min-h-0">
          <div className="px-2.5 pb-1 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--pj-text-faint)' }}>
              Albums
            </span>
            <button
              type="button"
              onClick={() => setShowCreateAlbum(true)}
              aria-label="New album"
              className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
              style={{ color: 'var(--pj-text-muted)' }}
            >
              <Plus size={14} />
            </button>
          </div>
          {albums.length === 0 && (
            <button
              type="button"
              onClick={() => setShowCreateAlbum(true)}
              className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[13px] font-medium text-left transition"
              style={{ color: 'var(--pj-text-muted)' }}
            >
              <FolderPlus size={14} /> Create first album
            </button>
          )}
          <div className="flex flex-col gap-0.5 max-h-[210px] overflow-y-auto custom-scrollbar">
            {albums.map((alb, idx) => {
              const on = activeAlbum?.id === alb.id;
              return (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => openAlbum(alb)}
                  className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[14px] font-medium text-left transition"
                  style={{
                    background: on ? 'rgba(255,140,0,0.16)' : 'transparent',
                    color: on ? 'var(--pj-text)' : 'var(--pj-text-2)',
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: ALBUM_DOT_COLORS[idx % ALBUM_DOT_COLORS.length] }}
                  />
                  <span className="flex-1 truncate">{alb.title}</span>
                  <span className="text-[12px] tabular-nums" style={{ color: 'var(--pj-text-faint)' }}>
                    {alb.photoIds.length}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Discover / Utility group */}
        <nav aria-label="Discover" className="flex flex-col gap-0.5">
          <span className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--pj-text-faint)' }}>
            Organize
          </span>
          {[
            { id: 'shared' as LibraryBucket, label: 'Shared & Events', count: '', icon: Users },
            { id: 'places' as LibraryBucket, label: 'Places', count: counts.places || '', icon: MapPin },
            { id: 'deleted' as LibraryBucket, label: 'Recently deleted', count: counts.deleted || '', icon: Trash2 },
          ].map((item) => {
            const on = !activeAlbum && !extraView && bucket === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectBucket(item.id)}
                className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[14px] font-medium text-left transition"
                style={{
                  background: on ? 'rgba(255,140,0,0.16)' : 'transparent',
                  color: on ? 'var(--pj-text)' : 'var(--pj-text-2)',
                }}
              >
                <item.icon size={15} style={{ color: on ? 'var(--pj-accent-ink, #FF8C00)' : 'var(--pj-text-muted)' }} />
                <span className="flex-1 truncate">{item.label}</span>
                {item.count !== '' && (
                  <span className="text-[12px] tabular-nums" style={{ color: 'var(--pj-text-faint)' }}>
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
          {onOpenMade && (
            <button
              type="button"
              onClick={onOpenMade}
              className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[14px] font-medium text-left transition hover:bg-white/5"
              style={{ color: 'var(--pj-text-2)' }}
            >
              <Wand2 size={15} style={{ color: '#D40055' }} />
              <span className="flex-1 truncate">Made · Forge</span>
            </button>
          )}
        </nav>

        {/* Cloud library storage meter */}
        <div
          className="mt-auto p-3 rounded-2xl flex flex-col gap-2"
          style={{
            background: 'var(--pj-glass-2)',
            border: '1px solid var(--pj-border)',
          }}
        >
          <div className="flex justify-between text-[12px]">
            <span className="font-semibold" style={{ color: 'var(--pj-text)' }}>Cloud library</span>
            <span style={{ color: 'var(--pj-text-muted)' }}>
              {totalUsedBytes > 0 ? `${formatBytes(totalUsedBytes)} / 50 GB` : `${counts.all} items`}
            </span>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--pj-border)' }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${usedPct}%`, background: '#06D6A0' }} />
          </div>
          <span className="text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
            {uploadState
              ? `Backing up ${uploadState.done} of ${uploadState.total}…`
              : 'All photos backed up · private by default'}
          </span>
        </div>
      </aside>

      {/* ═══════════════════ MAIN COLUMN ═══════════════════ */}
      <main className="flex-1 min-w-0 flex flex-col relative">
        {/* DESKTOP TOP BAR (DesktopLibrary board) */}
        <div
          className="hidden lg:flex h-[74px] shrink-0 px-7 items-center gap-3 border-b"
          style={{ borderColor: 'var(--pj-border)' }}
        >
          <label
            className="flex-1 max-w-[520px] h-[42px] px-4 rounded-full flex items-center gap-2.5"
            style={{
              background: 'var(--pj-glass-2)',
              border: '1px solid var(--pj-border-strong)',
            }}
          >
            <Search size={16} style={{ color: 'var(--pj-text-muted)' }} />
            <span className="sr-only">Search photos</span>
            <input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search titles, places, cameras, dates…"
              className="flex-1 bg-transparent border-0 outline-none text-[14px]"
              style={{ color: 'var(--pj-text)' }}
            />
            {searchQuery ? (
              <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search" style={{ color: 'var(--pj-text-muted)' }}>
                <X size={15} />
              </button>
            ) : (
              <span
                className="text-[11px] px-1.5 py-0.5 rounded-md border"
                style={{ borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text-faint)' }}
              >
                Ctrl K
              </span>
            )}
          </label>

          <div className="flex-1" />

          {/* Years / Months / Days / All segmented zoom pill */}
          {!extraView && bucket !== 'deleted' && bucket !== 'shared' && (
            <div
              role="group"
              aria-label="Group by"
              className="flex p-1 rounded-full border"
              style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
            >
              {(
                [
                  ['years', 'Years'],
                  ['months', 'Months'],
                  ['days', 'Days'],
                  ['all', 'All'],
                ] as const
              ).map(([z, label]) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  className="h-8 px-3.5 rounded-full text-[13px] font-semibold transition"
                  style={{
                    background: zoom === z ? 'var(--pj-glass-4)' : 'transparent',
                    color: zoom === z ? 'var(--pj-text)' : 'var(--pj-text-muted)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* Select toggle */}
          {!extraView && bucket !== 'shared' && (
            <button
              type="button"
              onClick={() => (selectionMode ? exitSelection() : setSelectionMode(true))}
              className="h-[42px] px-4 rounded-full text-[14px] font-semibold border transition"
              style={{
                background: selectionMode ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-2)',
                borderColor: selectionMode ? 'rgba(255,140,0,0.55)' : 'var(--pj-border-strong)',
                color: 'var(--pj-text)',
              }}
            >
              {selectionMode ? `Done (${selectedIds.size})` : 'Select'}
            </button>
          )}

          {/* Tools overflow menu (Galleries, Shows, Convert, Import, Pro) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              aria-label="Photo tools"
              className="w-[42px] h-[42px] rounded-full border flex items-center justify-center transition"
              style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
            >
              <MoreHorizontal size={18} />
            </button>
            {toolsOpen && (
              <div
                className="absolute right-0 top-[50px] z-40 w-56 p-1.5 rounded-2xl border shadow-2xl flex flex-col gap-0.5"
                style={{
                  background: 'var(--bg-color, #14101A)',
                  borderColor: 'var(--pj-border-strong)',
                }}
              >
                <button
                  type="button"
                  onClick={() => { setToolsOpen(false); openAsGallery(`${displayName} Gallery`, activePhotos); }}
                  disabled={activePhotos.length === 0}
                  className="w-full h-10 px-3 rounded-xl text-left text-[13px] font-semibold flex items-center gap-2.5 hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-40"
                >
                  <Aperture size={15} /> View as Gallery
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsOpen(false); void openMyGalleries(); }}
                  className="w-full h-10 px-3 rounded-xl text-left text-[13px] font-semibold flex items-center gap-2.5 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Images size={15} /> My Galleries
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsOpen(false); openGalleryEditor(); }}
                  className="w-full h-10 px-3 rounded-xl text-left text-[13px] font-semibold flex items-center gap-2.5 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Plus size={15} /> Create Gallery
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsOpen(false); setExtraView('shows'); }}
                  className="w-full h-10 px-3 rounded-xl text-left text-[13px] font-semibold flex items-center gap-2.5 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Wand2 size={15} /> Themed Shows
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsOpen(false); setConverterOpen(true); }}
                  className="w-full h-10 px-3 rounded-xl text-left text-[13px] font-semibold flex items-center gap-2.5 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Repeat size={15} /> Convert HEIC / Batch
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsOpen(false); setExtraView('import'); }}
                  className="w-full h-10 px-3 rounded-xl text-left text-[13px] font-semibold flex items-center gap-2.5 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Cloud size={15} /> Cloud Import
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsOpen(false); setExtraView('pro'); }}
                  className="w-full h-10 px-3 rounded-xl text-left text-[13px] font-semibold flex items-center gap-2.5 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Sparkles size={15} /> Pro Showcase
                </button>
              </div>
            )}
          </div>

          {/* ONE primary gradient CTA */}
          {!selectionMode && (
            <button
              type="button"
              onClick={handleUploadClick}
              className="h-[42px] px-5 rounded-full border-0 text-white text-[14px] font-bold inline-flex items-center gap-2 transition hover:brightness-110 active:scale-[0.98]"
              style={{
                background: 'var(--pj-grad-brand)',
                boxShadow: 'var(--pj-glow-brand)',
              }}
            >
              <Upload size={16} /> Upload
            </button>
          )}
        </div>

        {/* PHONE HEADER (Main / PhoneSelect / PhoneAlbums / PhoneSearch boards) */}
        <header className="lg:hidden px-4 pt-5 pb-3 flex flex-col gap-3">
          {selectionMode ? (
            <>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={exitSelection}
                  className="h-10 px-4 rounded-full text-[13px] font-semibold border"
                  style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
                >
                  Cancel
                </button>
                <h1
                  className="m-0 flex-1 text-center text-[19px] font-bold"
                  style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}
                >
                  {selectedIds.size} selected
                </h1>
                <button
                  type="button"
                  onClick={selectAllVisible}
                  className="h-10 px-4 rounded-full text-[13px] font-semibold border"
                  style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
                >
                  {selectedIds.size === flatVisiblePhotos.length && flatVisiblePhotos.length > 0 ? 'Clear' : 'Select all'}
                </button>
              </div>
              <p className="m-0 text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
                Long-press a photo, then drag across to pick more.
              </p>
            </>
          ) : (
            <div className="flex items-end justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {(activeAlbum || extraView || (bucket !== 'all' && mobileTab === 'library')) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveAlbumId(null);
                      setExtraView(null);
                      setBucket('all');
                    }}
                    aria-label="Back"
                    className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 border"
                    style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                  >
                    <ChevronLeft size={18} />
                  </button>
                )}
                <div className="min-w-0">
                  <span
                    className="block text-[11px] font-bold uppercase tracking-[0.14em]"
                    style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}
                  >
                    {headingEyebrow}
                  </span>
                  <h1
                    className="m-0 text-[28px] font-bold leading-tight truncate"
                    style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}
                  >
                    {headingTitle}
                  </h1>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {mobileTab === 'albums' ? (
                  <button
                    type="button"
                    onClick={() => setShowCreateAlbum(true)}
                    className="h-9 px-3.5 rounded-full text-[13px] font-semibold border"
                    style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)' }}
                  >
                    New album
                  </button>
                ) : mobileTab === 'library' && !extraView ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectionMode(true)}
                      className="h-9 px-3.5 rounded-full text-[13px] font-semibold border"
                      style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)' }}
                    >
                      Select
                    </button>
                    <button
                      type="button"
                      onClick={() => setToolsOpen((v) => !v)}
                      aria-label="More tools"
                      className="w-9 h-9 rounded-full border flex items-center justify-center"
                      style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)' }}
                    >
                      <MoreHorizontal size={16} />
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          )}

          {/* Mobile tools inline drawer when toggled */}
          {toolsOpen && (
            <div
              className="lg:hidden p-2 rounded-2xl border grid grid-cols-2 gap-1.5"
              style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
            >
              <button type="button" onClick={() => { setToolsOpen(false); openAsGallery(`${displayName} Gallery`, activePhotos); }} className="h-10 px-3 rounded-xl text-[12px] font-semibold flex items-center gap-2 bg-black/5 dark:bg-white/5"><Aperture size={14} /> Gallery</button>
              <button type="button" onClick={() => { setToolsOpen(false); setExtraView('shows'); }} className="h-10 px-3 rounded-xl text-[12px] font-semibold flex items-center gap-2 bg-black/5 dark:bg-white/5"><Wand2 size={14} /> Shows</button>
              <button type="button" onClick={() => { setToolsOpen(false); setConverterOpen(true); }} className="h-10 px-3 rounded-xl text-[12px] font-semibold flex items-center gap-2 bg-black/5 dark:bg-white/5"><Repeat size={14} /> Convert</button>
              <button type="button" onClick={() => { setToolsOpen(false); setExtraView('import'); }} className="h-10 px-3 rounded-xl text-[12px] font-semibold flex items-center gap-2 bg-black/5 dark:bg-white/5"><Cloud size={14} /> Import</button>
            </div>
          )}

          {/* Live backup / upload banner (matches Main.dc.html) */}
          {uploadState && (
            <div
              className="flex items-center gap-2.5 px-3 py-2 rounded-[14px] text-[12px]"
              style={{
                background: 'rgba(6,214,160,0.12)',
                border: '1px solid rgba(6,214,160,0.28)',
                color: 'var(--pj-text)',
              }}
            >
              <CloudUpload size={16} style={{ color: '#06D6A0' }} className="shrink-0" />
              <span className="flex-1 truncate">
                Backing up {Math.min(uploadState.done + 1, uploadState.total)} of {uploadState.total} to your cloud library
              </span>
              <span className="font-bold tabular-nums" style={{ color: '#06D6A0' }}>
                {uploadPct}%
              </span>
            </div>
          )}
        </header>

        {/* Desktop upload progress bar */}
        {uploadState && (
          <div className="hidden lg:flex items-center gap-3 mx-7 mt-4 px-4 py-2.5 rounded-2xl text-[13px]" style={{ background: 'rgba(6,214,160,0.12)', border: '1px solid rgba(6,214,160,0.28)' }}>
            <CloudUpload size={17} style={{ color: '#06D6A0' }} />
            <span className="font-medium">
              Backing up {Math.min(uploadState.done + 1, uploadState.total)} of {uploadState.total} to your cloud library
            </span>
            <div className="flex-1 max-w-xs h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--pj-border)' }}>
              <div className="h-full rounded-full transition-all" style={{ width: `${uploadPct}%`, background: '#06D6A0' }} />
            </div>
            <span className="font-bold tabular-nums" style={{ color: '#06D6A0' }}>{uploadPct}%</span>
          </div>
        )}

        {/* ═══════════════════ VIEW BODY ═══════════════════ */}
        <div className="flex-1 min-h-0 flex relative">
          <div className="flex-1 min-w-0 overflow-y-auto custom-scrollbar pb-36 lg:pb-24">
            {/* Extra subviews (Shows / Import / Pro) */}
            {extraView === 'shows' && (
              <div className="p-4 lg:p-7">
                <div className="mb-4 hidden lg:flex items-center gap-3">
                  <button type="button" onClick={() => setExtraView(null)} className="h-9 px-3.5 rounded-full border text-[13px] font-semibold inline-flex items-center gap-1.5" style={{ borderColor: 'var(--pj-border-strong)' }}>
                    <ChevronLeft size={15} /> Back to Photos
                  </button>
                  <h2 className="m-0 text-[20px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>Themed Shows</h2>
                </div>
                <Suspense fallback={<div className="flex items-center gap-2 text-xs py-12" style={{ color: 'var(--pj-text-muted)' }}><Loader2 size={14} className="animate-spin" /> Opening Themed Shows…</div>}>
                  <ThemedShowStudio
                    key={showSeed?.key ?? 0}
                    owner={{ uid, handle: (profile as any)?.username || displayName }}
                    library={activePhotos.filter((p) => p.mediaType !== 'VIDEO').map(toShowSource)}
                    initial={showSeed?.photos.map(toShowSource)}
                  />
                </Suspense>
              </div>
            )}

            {extraView === 'import' && (
              <div className="p-4 lg:p-7 space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>Import</span>
                    <h2 className="m-0 text-[22px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>Cloud Import & Device Tools</h2>
                  </div>
                  <button type="button" onClick={() => setExtraView(null)} className="h-9 px-4 rounded-full border text-[13px] font-semibold" style={{ borderColor: 'var(--pj-border-strong)' }}>Back</button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {PHOTO_IMPORT_SOURCES.map((source) => (
                    <div key={source.id} className="p-6 rounded-3xl border" style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)' }}>
                      <Cloud size={24} className="mb-4" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }} />
                      <h3 className="text-[17px] font-bold mb-2">{source.label}</h3>
                      <p className="text-[13px] leading-relaxed mb-4" style={{ color: 'var(--pj-text-muted)' }}>{source.note}</p>
                      <span className="inline-flex h-8 px-3 items-center rounded-full text-[12px] font-semibold" style={{ background: 'var(--pj-glass-2)', color: 'var(--pj-text-muted)' }}>
                        Connector planned
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {extraView === 'pro' && (
              <div className="p-4 lg:p-7 space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>Pro Showcase</span>
                    <h2 className="m-0 text-[22px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>Portfolio Rooms & Develop</h2>
                  </div>
                  <button type="button" onClick={() => setExtraView(null)} className="h-9 px-4 rounded-full border text-[13px] font-semibold" style={{ borderColor: 'var(--pj-border-strong)' }}>Back</button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {PHOTOGRAPHER_PRO_FEATURES.map((f) => (
                    <div key={f} className="p-4 rounded-2xl border text-[13px]" style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)', color: 'var(--pj-text-2)' }}>
                      {f}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* PHONE ALBUMS TAB (PhoneAlbums board) */}
            {!extraView && mobileTab === 'albums' && (
              <div className="lg:hidden px-4 py-2 flex flex-col gap-5">
                {/* 4 Smart Album tiles */}
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { id: 'favorites' as LibraryBucket, label: 'Favorites', color: '#D40055', icon: Heart },
                    { id: 'videos' as LibraryBucket, label: 'Videos', color: '#6B0099', icon: Video },
                    { id: 'places' as LibraryBucket, label: 'Places', color: '#B35F00', icon: MapPin },
                    { id: 'deleted' as LibraryBucket, label: 'Deleted', color: 'var(--pj-text-muted)', icon: Trash2 },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => selectBucket(s.id)}
                      className="h-[72px] rounded-2xl border flex flex-col items-center justify-center gap-1.5 text-[12px] font-semibold"
                      style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)', color: 'var(--pj-text)' }}
                    >
                      <s.icon size={19} style={{ color: s.color }} />
                      <span>{s.label}</span>
                    </button>
                  ))}
                </div>

                {/* My Albums 2-col grid */}
                <section className="flex flex-col gap-2.5">
                  <div className="flex items-baseline justify-between">
                    <h2 className="m-0 text-[17px] font-semibold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                      My albums
                    </h2>
                    <span className="text-[12px] font-semibold" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
                      {albums.length} total
                    </span>
                  </div>
                  {albums.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowCreateAlbum(true)}
                      className="py-10 rounded-2xl border-2 border-dashed flex flex-col items-center gap-2 text-[13px] font-semibold"
                      style={{ borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text-muted)' }}
                    >
                      <FolderPlus size={24} /> Create your first album
                    </button>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {albums.map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => openAlbum(alb)}
                          className="flex flex-col gap-1.5 text-left"
                        >
                          <div className="aspect-[4/3] w-full rounded-[18px] overflow-hidden relative border" style={{ borderColor: 'var(--pj-border)' }}>
                            {renderAlbumCover(alb)}
                            <span className="absolute left-2 top-2 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-semibold backdrop-blur-sm">
                              {alb.isPublic ? 'Public' : alb.privacy === 'FRIENDS' ? 'Friends' : 'Private'}
                            </span>
                          </div>
                          <div className="text-[14px] font-semibold truncate">{alb.title}</div>
                          <div className="text-[12px] -mt-1" style={{ color: 'var(--pj-text-muted)' }}>
                            {alb.photoIds.length} {alb.photoIds.length === 1 ? 'item' : 'items'}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Shared with me / Event pools teaser */}
                <section className="flex flex-col gap-2.5">
                  <h2 className="m-0 text-[17px] font-semibold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                    Shared &amp; Event pools
                  </h2>
                  <button
                    type="button"
                    onClick={() => selectBucket('shared')}
                    className="flex items-center gap-3 p-3 rounded-[18px] border text-left"
                    style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                  >
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style={{ background: 'var(--pj-grad-brand)' }}>
                      <QrCode size={22} className="text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] font-semibold">Live Event Photo Pools</div>
                      <div className="text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
                        Shared event albums with QR invites
                      </div>
                    </div>
                  </button>
                </section>
              </div>
            )}

            {/* PHONE SEARCH TAB (PhoneSearch board) */}
            {!extraView && mobileTab === 'search' && (
              <div className="lg:hidden px-4 py-2 flex flex-col gap-4">
                <label
                  className="flex items-center gap-2.5 h-12 px-4 rounded-full border"
                  style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)' }}
                >
                  <Search size={17} style={{ color: 'var(--pj-text-muted)' }} />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Places, dates, cameras, captions…"
                    className="flex-1 bg-transparent border-0 outline-none text-[15px]"
                    style={{ color: 'var(--pj-text)' }}
                  />
                  {searchQuery && (
                    <span className="text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
                      {flatVisiblePhotos.length}
                    </span>
                  )}
                </label>

                <div className="flex gap-2 flex-wrap">
                  {(
                    [
                      ['all', 'All'],
                      ['photos', 'Photos'],
                      ['videos', 'Videos'],
                      ['favorites', 'Favorites'],
                    ] as const
                  ).map(([id, label]) => {
                    const on = searchChip === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSearchChip(id)}
                        className="h-[34px] px-3.5 rounded-full text-[13px] font-semibold border"
                        style={{
                          background: on ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-1)',
                          borderColor: on ? 'rgba(255,140,0,0.6)' : 'var(--pj-border)',
                          color: 'var(--pj-text)',
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {/* Places shortcuts when no active search text */}
                {!searchQuery.trim() && placeGroups.length > 0 && (
                  <section className="flex flex-col gap-2">
                    <h2 className="m-0 text-[17px] font-semibold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                      Places
                    </h2>
                    <div className="grid grid-cols-2 gap-2.5">
                      {placeGroups.slice(0, 4).map((pg) => (
                        <button
                          key={pg.place}
                          type="button"
                          onClick={() => setSearchQuery(pg.place)}
                          className="h-24 rounded-2xl overflow-hidden relative text-left"
                        >
                          <img src={gridSrc(pg.cover)} alt="" className="w-full h-full object-cover" loading="lazy" />
                          <div className="absolute inset-x-0 bottom-0 p-2.5" style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.8), transparent)' }}>
                            <div className="text-[13px] font-semibold text-white truncate">{pg.place}</div>
                            <div className="text-[11px] text-white/75">{pg.count} photos</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Matching results */}
                <div className="grid grid-cols-3 gap-0.5 -mx-4">
                  {flatVisiblePhotos.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setViewerIndex(idx)}
                      className="aspect-square relative overflow-hidden bg-black/20"
                    >
                      <img src={gridSrc(p)} alt={p.title || ''} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                    </button>
                  ))}
                </div>
                {flatVisiblePhotos.length === 0 && (
                  <p className="text-center py-10 text-[13px]" style={{ color: 'var(--pj-text-muted)' }}>
                    No photos match that search yet.
                  </p>
                )}
              </div>
            )}

            {/* SHARED / EVENT POOLS VIEW */}
            {!extraView && (bucket === 'shared' || mobileTab === 'shared') && (
              <div className="p-4 lg:p-7 space-y-5">
                <div className="hidden lg:block">
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>Shared</span>
                  <h2 className="m-0 text-[24px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>Shared Albums &amp; Event Pools</h2>
                </div>
                <div
                  className="p-6 rounded-3xl border flex flex-col sm:flex-row sm:items-center gap-5"
                  style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                >
                  <div className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0" style={{ background: 'var(--pj-grad-brand)' }}>
                    <QrCode size={26} className="text-white" />
                  </div>
                  <div className="flex-1">
                    <h3 className="m-0 text-[17px] font-bold">Live Event Photo Pools</h3>
                    <p className="mt-1 mb-0 text-[13px] leading-relaxed" style={{ color: 'var(--pj-text-muted)' }}>
                      Collect photos from everyone at an event with a single QR code or invite link. Shared albums with invited contributors build directly on your existing Plajah event pools.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {albums.filter((a) => a.isPublic || a.privacy === 'FRIENDS' || a.privacy === 'SHARED').map((alb) => (
                    <button
                      key={alb.id}
                      type="button"
                      onClick={() => openAlbum(alb)}
                      className="p-3 rounded-2xl border flex items-center gap-3 text-left hover:brightness-110 transition"
                      style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)' }}
                    >
                      <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0">{renderAlbumCover(alb)}</div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-semibold truncate">{alb.title}</div>
                        <div className="text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
                          {alb.photoIds.length} items · {alb.isPublic ? 'Public' : 'Shared'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TIMELINE LIBRARY / ALBUM / RECENTLY DELETED GRID */}
            {!extraView && bucket !== 'shared' && (mobileTab === 'library' || typeof window === 'undefined' || true) && (
              <div className={`${mobileTab !== 'library' ? 'hidden lg:block' : 'block'} px-0 lg:px-7 py-2 lg:py-5`}>
                {/* Active Album header banner */}
                {activeAlbum && (
                  <div
                    className="mx-4 lg:mx-0 mb-5 p-4 lg:p-5 rounded-3xl border flex flex-wrap items-center justify-between gap-3"
                    style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => setActiveAlbumId(null)}
                        className="hidden lg:flex w-9 h-9 rounded-full border items-center justify-center"
                        style={{ borderColor: 'var(--pj-border-strong)' }}
                        aria-label="Back to all photos"
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h2 className="m-0 text-[20px] font-bold truncate" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                            {activeAlbum.title}
                          </h2>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold" style={{ background: 'var(--pj-glass-3)', color: 'var(--pj-text-2)' }}>
                            {activeAlbum.isPublic ? 'Public' : 'Private'}
                          </span>
                        </div>
                        <p className="m-0 text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
                          {flatVisiblePhotos.length} {flatVisiblePhotos.length === 1 ? 'item' : 'items'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openAsGallery(activeAlbum.title, flatVisiblePhotos)}
                        disabled={flatVisiblePhotos.length === 0}
                        className="h-9 px-3.5 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                        style={{ borderColor: 'var(--pj-border-strong)' }}
                      >
                        <Play size={13} /> Gallery
                      </button>
                      <button
                        type="button"
                        onClick={() => startShow(flatVisiblePhotos)}
                        disabled={flatVisiblePhotos.length === 0}
                        className="h-9 px-3.5 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                        style={{ borderColor: 'var(--pj-border-strong)' }}
                      >
                        <Wand2 size={13} /> Show
                      </button>
                      <button
                        type="button"
                        onClick={() => { setRenamingAlbum(activeAlbum); setRenameAlbumText(activeAlbum.title); }}
                        className="h-9 px-3.5 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5"
                        style={{ borderColor: 'var(--pj-border-strong)' }}
                      >
                        <Edit3 size={13} /> Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAlbum(activeAlbum)}
                        className="h-9 px-3.5 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5 text-red-400"
                        style={{ borderColor: 'rgba(239,68,68,0.35)' }}
                      >
                        <Trash2 size={13} /> Delete album
                      </button>
                    </div>
                  </div>
                )}

                {/* Recently Deleted info banner */}
                {bucket === 'deleted' && (
                  <div
                    className="mx-4 lg:mx-0 mb-5 p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3"
                    style={{ background: 'rgba(239,68,68,0.08)', borderColor: 'rgba(239,68,68,0.25)' }}
                  >
                    <div>
                      <div className="text-[14px] font-bold">Recently Deleted</div>
                      <div className="text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
                        Items stay here for 30 days before permanent removal from your library and cloud storage.
                      </div>
                    </div>
                    {deletedPhotos.length > 0 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleRestoreFromTrash(deletedPhotos.map((p) => p.id))}
                          className="h-9 px-3.5 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5"
                          style={{ borderColor: 'var(--pj-border-strong)' }}
                        >
                          <RotateCcw size={13} /> Restore all
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Permanently delete all ${deletedPhotos.length} items? This frees storage and cannot be undone.`)) {
                              void handlePermanentDelete(deletedPhotos.map((p) => p.id));
                            }
                          }}
                          className="h-9 px-3.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-[12px] font-bold inline-flex items-center gap-1.5"
                        >
                          <Trash2 size={13} /> Empty trash
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Loading state */}
                {loadingData && (
                  <div className="py-24 flex items-center justify-center gap-2 text-[14px]" style={{ color: 'var(--pj-text-muted)' }}>
                    <Loader2 size={18} className="animate-spin" /> Loading your library…
                  </div>
                )}

                {/* Empty state */}
                {!loadingData && sections.length === 0 && (
                  <div className="mx-4 lg:mx-0 my-8 py-20 px-6 rounded-[28px] border-2 border-dashed text-center flex flex-col items-center gap-3" style={{ borderColor: 'var(--pj-border)' }}>
                    <div className="w-14 h-14 rounded-2xl flex items-center justify-center" style={{ background: 'var(--pj-glass-2)' }}>
                      {bucket === 'deleted' ? <Trash2 size={24} style={{ color: 'var(--pj-text-muted)' }} /> : bucket === 'favorites' ? <Heart size={24} style={{ color: '#D40055' }} /> : <ImageIcon size={24} style={{ color: 'var(--pj-text-muted)' }} />}
                    </div>
                    <h3 className="m-0 text-[18px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                      {bucket === 'deleted'
                        ? 'Recently Deleted is empty'
                        : bucket === 'favorites'
                        ? 'No favorites yet'
                        : searchQuery
                        ? `No matches for “${searchQuery}”`
                        : activeAlbum
                        ? 'This album has no photos yet'
                        : 'Your cloud photo library starts here'}
                    </h3>
                    <p className="m-0 max-w-sm text-[13px]" style={{ color: 'var(--pj-text-muted)' }}>
                      {bucket === 'deleted'
                        ? 'Deleted items stay restorable here for 30 days.'
                        : bucket === 'favorites'
                        ? 'Tap the heart on any photo in the viewer or bulk-select to collect favorites here.'
                        : 'Uploads start private (Only me), keep your original capture date from EXIF, and sync across phone and desktop.'}
                    </p>
                    {bucket !== 'deleted' && !searchQuery && (
                      <button
                        type="button"
                        onClick={handleUploadClick}
                        className="mt-2 h-11 px-6 rounded-full text-white text-[14px] font-bold inline-flex items-center gap-2"
                        style={{ background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)' }}
                      >
                        <Upload size={16} /> Upload photos
                      </button>
                    )}
                  </div>
                )}

                {/* Timeline sections */}
                {!loadingData && sections.length > 0 && (
                  <div
                    className="flex flex-col gap-5 lg:gap-6"
                    onPointerMove={handleGridPointerMove}
                  >
                    {sections.map((section) => {
                      const allDaySelected =
                        section.photos.length > 0 && section.photos.every((p) => selectedIds.has(p.id));
                      return (
                        <section
                          key={section.key}
                          ref={(el) => { sectionRefs.current[section.key] = el; }}
                          className="flex flex-col gap-2 lg:gap-2.5"
                        >
                          <div className="px-4 lg:px-0 flex items-baseline justify-between gap-3">
                            <div className="flex items-baseline gap-2.5 min-w-0">
                              <h2
                                className="m-0 text-[17px] lg:text-[20px] font-semibold truncate"
                                style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}
                              >
                                {section.label}
                              </h2>
                              <span className="text-[12px] lg:text-[13px] truncate" style={{ color: 'var(--pj-text-muted)' }}>
                                {section.placeSummary}
                              </span>
                            </div>

                            {selectionMode && (
                              <button
                                type="button"
                                onClick={() => toggleSelectDay(section.photos)}
                                className="shrink-0 text-[13px] font-semibold py-1"
                                style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}
                              >
                                {allDaySelected ? 'Deselect day' : 'Select day'}
                              </button>
                            )}
                          </div>

                          {/* 3-col edge-to-edge on phone, dense 5–7 col on desktop */}
                          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-[2px] lg:gap-1">
                            {section.photos.map((photo) => {
                              const picked = selectedIds.has(photo.id);
                              const fav = isFavoritedBy(photo, uid);
                              const priv = resolvePhotoPrivacy(photo);
                              const dur = formatDurationSec(photo.durationSec);
                              const cssFilter = photo.editRecipe?.adjustments
                                ? adjustmentToCssFilter(photo.editRecipe.adjustments)
                                : undefined;

                              return (
                                <div
                                  key={photo.id}
                                  data-photo-id={photo.id}
                                  role="button"
                                  tabIndex={0}
                                  onPointerDown={(e) => handleTilePointerDown(photo.id, e)}
                                  onClick={() => {
                                    if (dragSelectRef.current.moved) return;
                                    if (selectionMode) {
                                      toggleSelected(photo.id);
                                    } else {
                                      const idx = photoIndexById.get(photo.id);
                                      if (idx !== undefined) setViewerIndex(idx);
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      if (selectionMode) toggleSelected(photo.id);
                                      else {
                                        const idx = photoIndexById.get(photo.id);
                                        if (idx !== undefined) setViewerIndex(idx);
                                      }
                                    }
                                  }}
                                  className="group relative aspect-square lg:rounded-md overflow-hidden cursor-pointer select-none bg-black/20 transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-[#FF8C00]"
                                  style={{
                                    transform: picked ? 'scale(0.92)' : undefined,
                                    boxShadow: picked ? 'inset 0 0 0 3px #D40055' : undefined,
                                  }}
                                >
                                  <img
                                    src={gridSrc(photo)}
                                    alt={photo.title || ''}
                                    loading="lazy"
                                    decoding="async"
                                    draggable={false}
                                    className="w-full h-full object-cover"
                                    style={{ filter: cssFilter }}
                                  />

                                  {/* Desktop hover highlight ring & quick-select checkbox */}
                                  {!selectionMode && (
                                    <div className="hidden lg:block pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute inset-0 rounded-md" style={{ boxShadow: 'inset 0 0 0 3px #FF8C00', background: 'linear-gradient(to bottom, rgba(0,0,0,0.45), transparent 40%)' }}>
                                      <button
                                        type="button"
                                        aria-label="Select photo"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectionMode(true);
                                          setSelectedIds(new Set([photo.id]));
                                        }}
                                        className="pointer-events-auto absolute left-2 top-2 w-[22px] h-[22px] rounded-full border-2 border-white bg-black/35 hover:bg-[#D40055] transition"
                                      />
                                      <span className="absolute right-2 top-2 px-2 py-0.5 rounded-full bg-black/65 text-white text-[11px] font-semibold">
                                        {PHOTO_PRIVACY_LABELS[priv].short}
                                      </span>
                                    </div>
                                  )}

                                  {/* Selection mode check badge (PhoneSelect board) */}
                                  {selectionMode && (
                                    <span
                                      className="absolute right-1.5 top-1.5 w-6 h-6 rounded-full border-2 border-white shadow-md flex items-center justify-center transition"
                                      style={{ background: picked ? '#D40055' : 'rgba(0,0,0,0.3)' }}
                                    >
                                      {picked && <Check size={13} strokeWidth={3} className="text-white" />}
                                    </span>
                                  )}

                                  {/* Public badge when not in selection mode */}
                                  {!selectionMode && priv === 'PUBLIC' && bucket !== 'deleted' && (
                                    <span className="lg:group-hover:opacity-0 absolute left-1.5 top-1.5 px-1.5 py-0.5 rounded-full bg-black/55 text-white text-[10px] font-semibold">
                                      Public
                                    </span>
                                  )}

                                  {/* Trash countdown badge */}
                                  {bucket === 'deleted' && (
                                    <span className="absolute left-1.5 bottom-1.5 px-2 py-0.5 rounded-full bg-black/75 text-white text-[10px] font-semibold">
                                      {daysRemainingInTrash(photo)}d left
                                    </span>
                                  )}

                                  {/* Favorite heart indicator */}
                                  {fav && bucket !== 'deleted' && (
                                    <Heart
                                      size={14}
                                      fill="#fff"
                                      color="#fff"
                                      className="absolute left-1.5 bottom-1.5 drop-shadow"
                                    />
                                  )}

                                  {/* Video duration chip */}
                                  {photo.mediaType === 'VIDEO' && (
                                    <span className="absolute right-1.5 bottom-1 px-1.5 py-0.5 rounded bg-black/55 text-white text-[11px] font-semibold tabular-nums">
                                      {dur || 'Video'}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RIGHT-SIDE DATE SCRUBBER (DesktopLibrary + Main phone boards) */}
          {!extraView && bucket !== 'deleted' && bucket !== 'shared' && scrubberEntries.length > 1 && mobileTab === 'library' && (
            <nav
              aria-label="Jump to date"
              className="w-7 lg:w-16 shrink-0 py-4 lg:py-5 pr-1.5 lg:pr-4 flex flex-col items-end gap-2.5 lg:gap-3.5 select-none"
            >
              {scrubberEntries.map((entry, idx) => {
                const on = activeScrubKey ? activeScrubKey === entry.sectionKey : idx === 0;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => jumpToSection(entry.sectionKey, entry.label)}
                    className="text-[10px] lg:text-[12px] leading-none transition hover:opacity-100"
                    style={{
                      fontWeight: on ? 700 : 500,
                      color: on ? 'var(--pj-accent-ink, #FF8C00)' : 'var(--pj-text-faint)',
                    }}
                  >
                    {entry.label}
                  </button>
                );
              })}
            </nav>
          )}

          {/* Floating date pill when scrubbing */}
          {scrubBubble && (
            <div className="pointer-events-none absolute right-10 lg:right-20 top-6 z-20 px-3 py-1.5 rounded-full bg-[#14101A]/90 border border-white/15 text-white text-[12px] font-semibold shadow-xl">
              {scrubBubble}
            </div>
          )}
        </div>

        {/* ═══════════════════ PHONE FLOATING UPLOAD FAB (ONE primary CTA) ═══════════════════ */}
        {!selectionMode && !extraView && mobileTab === 'library' && bucket !== 'deleted' && (
          <button
            type="button"
            onClick={handleUploadClick}
            className="lg:hidden fixed right-4 bottom-[96px] z-30 h-[50px] px-5 rounded-full border-0 text-white text-[15px] font-bold inline-flex items-center gap-2 transition active:scale-95"
            style={{
              background: 'var(--pj-grad-brand)',
              boxShadow: 'var(--pj-glow-brand)',
            }}
          >
            <Plus size={18} strokeWidth={2.4} /> Upload
          </button>
        )}

        {/* ═══════════════════ BULK SELECT ACTION SHEET / BAR (PhoneSelect board) ═══════════════════ */}
        {selectionMode && selectedIds.size > 0 && (
          <div
            className="fixed lg:sticky left-3 right-3 bottom-4 lg:bottom-4 lg:mx-7 z-40 rounded-[24px] p-3.5 border shadow-2xl flex flex-col lg:flex-row lg:items-center gap-3 backdrop-blur-xl"
            style={{
              background: 'var(--bg-color, #14101A)',
              borderColor: 'var(--pj-border-strong)',
            }}
          >
            {bucket === 'deleted' ? (
              <div className="flex items-center justify-between gap-3 w-full">
                <span className="text-[14px] font-bold px-2">{selectedIds.size} selected</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRestoreFromTrash([...selectedIds])}
                    className="h-11 px-5 rounded-full text-white text-[13px] font-bold inline-flex items-center gap-2"
                    style={{ background: 'var(--pj-grad-brand)' }}
                  >
                    <RotateCcw size={15} /> Restore ({selectedIds.size})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Permanently delete ${selectedIds.size} items? This frees storage and cannot be undone.`)) {
                        void handlePermanentDelete([...selectedIds]);
                      }
                    }}
                    className="h-11 px-5 rounded-full bg-red-600 text-white text-[13px] font-bold inline-flex items-center gap-2"
                  >
                    <Trash2 size={15} /> Delete forever
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-5 lg:flex lg:items-center lg:gap-1.5 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      showToast(selectedPhotoList.length > 1 ? `Building ZIP (${selectedPhotoList.length} items)…` : 'Downloading…');
                      void downloadPhotosBundle(selectedPhotoList);
                    }}
                    className="flex flex-col lg:flex-row items-center justify-center gap-1 lg:gap-2 min-h-[50px] lg:min-h-0 lg:h-10 lg:px-3.5 rounded-full text-[11px] lg:text-[13px] font-semibold hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Download size={19} /> Download
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddToAlbumModal(true)}
                    className="flex flex-col lg:flex-row items-center justify-center gap-1 lg:gap-2 min-h-[50px] lg:min-h-0 lg:h-10 lg:px-3.5 rounded-full text-[11px] lg:text-[13px] font-semibold hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <FolderPlus size={19} /> Album
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPrivacyModal(true)}
                    className="flex flex-col lg:flex-row items-center justify-center gap-1 lg:gap-2 min-h-[50px] lg:min-h-0 lg:h-10 lg:px-3.5 rounded-full text-[11px] lg:text-[13px] font-semibold hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Lock size={19} /> Privacy
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBulkFavorite()}
                    className="flex flex-col lg:flex-row items-center justify-center gap-1 lg:gap-2 min-h-[50px] lg:min-h-0 lg:h-10 lg:px-3.5 rounded-full text-[11px] lg:text-[13px] font-semibold hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Heart size={19} /> Favorite
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSoftDelete([...selectedIds])}
                    className="flex flex-col lg:flex-row items-center justify-center gap-1 lg:gap-2 min-h-[50px] lg:min-h-0 lg:h-10 lg:px-3.5 rounded-full text-[11px] lg:text-[13px] font-semibold text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 size={19} /> Delete
                  </button>
                  {activeAlbum && (
                    <button
                      type="button"
                      onClick={() => {
                        void handleRemoveFromAlbum(activeAlbum.id, [...selectedIds]);
                        exitSelection();
                      }}
                      className="hidden lg:inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full text-[13px] font-semibold hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <X size={16} /> Remove from album
                    </button>
                  )}
                </div>

                {/* ONE primary gradient CTA in bulk select */}
                <button
                  type="button"
                  onClick={async () => {
                    const res = await sharePhotos(selectedPhotoList);
                    if (res === 'copied') showToast(`Copied ${selectedPhotoList.length} links`);
                    else if (res === 'shared') showToast('Shared');
                  }}
                  className="h-12 lg:h-11 px-6 rounded-full border-0 text-white text-[15px] lg:text-[14px] font-bold inline-flex items-center justify-center gap-2 shrink-0"
                  style={{ background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)' }}
                >
                  <Share2 size={16} /> Share {selectedIds.size} {selectedIds.size === 1 ? 'photo' : 'photos'}
                </button>
              </>
            )}
          </div>
        )}

        {/* ═══════════════════ PHONE 4-TAB BOTTOM DOCK (Main / PhoneAlbums boards) ═══════════════════ */}
        {!selectionMode && (
          <nav
            aria-label="Photos sections"
            className="lg:hidden fixed left-3 right-3 bottom-3.5 z-30 h-[66px] rounded-[24px] border shadow-2xl backdrop-blur-xl grid grid-cols-4 items-center"
            style={{
              background: 'var(--bg-color, rgba(18,14,22,0.92))',
              borderColor: 'var(--pj-border-strong)',
            }}
          >
            {(
              [
                { id: 'library' as MobileTab, label: 'Library', icon: Grid },
                { id: 'albums' as MobileTab, label: 'Albums', icon: FolderOpen },
                { id: 'shared' as MobileTab, label: 'Shared', icon: Users },
                { id: 'search' as MobileTab, label: 'Search', icon: Search },
              ] as const
            ).map((tab) => {
              const on = mobileTab === tab.id && !extraView;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setExtraView(null);
                    setMobileTab(tab.id);
                    if (tab.id === 'library' && bucket === 'shared') setBucket('all');
                    if (tab.id === 'shared') setBucket('shared');
                    if (tab.id !== 'library') setActiveAlbumId(null);
                  }}
                  className="flex flex-col items-center justify-center gap-1 text-[11px] font-semibold"
                  style={{ color: on ? 'var(--pj-text)' : 'var(--pj-text-muted)' }}
                >
                  <span
                    className="w-11 h-7 rounded-full flex items-center justify-center transition"
                    style={{ background: on ? 'rgba(255,140,0,0.18)' : 'transparent' }}
                  >
                    <tab.icon size={19} style={{ color: on ? 'var(--pj-accent-ink, #FF8C00)' : 'currentColor' }} />
                  </span>
                  {tab.label}
                </button>
              );
            })}
          </nav>
        )}

        {/* Toast with Undo */}
        {toast && (
          <div className="fixed left-1/2 bottom-24 lg:bottom-8 -translate-x-1/2 z-[250] px-4 py-2.5 rounded-full bg-[#14101A]/95 border border-white/15 text-white text-[13px] font-semibold shadow-2xl flex items-center gap-3">
            <span>{toast.msg}</span>
            {toast.undo && (
              <button
                type="button"
                onClick={() => {
                  const fn = toast.undo;
                  setToast(null);
                  fn?.();
                }}
                className="text-[#FF8C00] font-bold hover:underline"
              >
                Undo
              </button>
            )}
          </div>
        )}
      </main>

      {/* ═══════════════════ FULL-SCREEN VIEWER ═══════════════════ */}
      {viewerIndex !== null && flatVisiblePhotos.length > 0 && (
        <PhotosFullViewer
          photos={flatVisiblePhotos}
          initialIndex={viewerIndex}
          albums={albums}
          currentUid={uid}
          isTrashMode={bucket === 'deleted'}
          onClose={() => setViewerIndex(null)}
          onFavorite={(p) => { void handleToggleFavorite(p); }}
          onDelete={(p) => { void handleSoftDelete([p.id]); }}
          onRestore={(p) => { void handleRestoreFromTrash([p.id]); }}
          onPermanentDelete={(p) => {
            if (window.confirm('Permanently delete this item and remove it from cloud storage?')) {
              void handlePermanentDelete([p.id]);
            }
          }}
          onEdit={(p) => { setViewerIndex(null); setEditingPhoto(p); }}
          onChangePrivacy={(p, priv) => { void handleChangePrivacy([p.id], priv); }}
          onUpdateDetails={(p, upd) => { void handleUpdateDetails(p, upd); }}
          onAddToAlbum={(albId, pid) => { void handleAddToAlbum(albId, [pid]); }}
          onRemoveFromAlbum={(albId, pid) => { void handleRemoveFromAlbum(albId, [pid]); }}
          onCreateAlbumWithPhoto={(title, pid) => { void handleCreateAlbum(title, [pid]); }}
        />
      )}

      {/* ═══════════════════ UPLOAD RIGHTS + LOCATION OPT-IN MODAL ═══════════════════ */}
      {showUploadModal && (
        <div
          className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setShowUploadModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[28px] p-7 border shadow-2xl flex flex-col gap-5"
            style={{ background: 'var(--bg-color, #110E16)', borderColor: 'var(--pj-border-strong)' }}
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl flex items-center justify-center" style={{ background: 'rgba(255,140,0,0.14)' }}>
                <ShieldCheck size={22} style={{ color: '#FF8C00' }} />
              </div>
              <div>
                <h3 className="m-0 text-[18px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                  Upload to Cloud Library
                </h3>
                <p className="m-0 text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
                  Photos start private (Only me) · EXIF capture date preserved
                </p>
              </div>
            </div>

            <label className="flex items-start gap-3 cursor-pointer p-3 rounded-2xl border" style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)' }}>
              <input
                type="checkbox"
                checked={keepLocationOnUpload}
                onChange={(e) => setKeepLocationOnUpload(e.target.checked)}
                className="mt-1 accent-[#D40055]"
              />
              <span className="text-[12px] leading-relaxed" style={{ color: 'var(--pj-text-2)' }}>
                <strong>Keep private GPS location (opt-in)</strong> — lets you browse by Places in your own library. Coordinates are hidden when you share.
              </span>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={rightsConfirmed}
                onChange={(e) => setRightsConfirmed(e.target.checked)}
                className="mt-1 accent-[#FF8C00]"
              />
              <span className="text-[12px] leading-relaxed" style={{ color: 'var(--pj-text-muted)' }}>
                I confirm that I created or hold the necessary rights and permissions to upload and store these files on Plajah in compliance with Plajah&apos;s Terms of Service.
              </span>
            </label>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="flex-1 h-11 rounded-full border text-[13px] font-semibold"
                style={{ borderColor: 'var(--pj-border-strong)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!rightsConfirmed}
                onClick={() => {
                  try { sessionStorage.setItem(RIGHTS_SESSION_KEY, '1'); } catch {}
                  setShowUploadModal(false);
                  fileInputRef.current?.click();
                }}
                className="flex-1 h-11 rounded-full border-0 text-white text-[13px] font-bold disabled:opacity-40"
                style={{ background: 'var(--pj-grad-brand)' }}
              >
                Choose files
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════ CREATE ALBUM MODAL ═══════════════════ */}
      {showCreateAlbum && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={() => setShowCreateAlbum(false)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); void handleCreateAlbum(); }}
            className="w-full max-w-md rounded-[28px] p-7 border shadow-2xl flex flex-col gap-4"
            style={{ background: 'var(--bg-color, #110E16)', borderColor: 'var(--pj-border-strong)' }}
          >
            <h3 className="m-0 text-[20px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
              New album {selectedIds.size > 0 ? `(${selectedIds.size} selected)` : ''}
            </h3>
            <input
              autoFocus
              value={newAlbumTitle}
              onChange={(e) => setNewAlbumTitle(e.target.value)}
              placeholder="Album name (e.g. Summer on the Lake)"
              className="h-12 px-4 rounded-2xl border outline-none text-[14px]"
              style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
            />
            <select
              value={newAlbumPrivacy}
              onChange={(e) => setNewAlbumPrivacy(e.target.value as any)}
              className="h-11 px-4 rounded-full border outline-none text-[13px] font-medium"
              style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
            >
              <option value="PRIVATE">Private — only me</option>
              <option value="FRIENDS">Friends</option>
              <option value="PUBLIC">Public on profile</option>
            </select>
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={() => setShowCreateAlbum(false)} className="flex-1 h-11 rounded-full border text-[13px] font-semibold" style={{ borderColor: 'var(--pj-border-strong)' }}>
                Cancel
              </button>
              <button type="submit" disabled={!newAlbumTitle.trim()} className="flex-1 h-11 rounded-full text-white text-[13px] font-bold disabled:opacity-40" style={{ background: 'var(--pj-grad-brand)' }}>
                Create album
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ═══════════════════ ADD SELECTED TO ALBUM MODAL ═══════════════════ */}
      {showAddToAlbumModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={() => setShowAddToAlbumModal(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[28px] p-6 border shadow-2xl flex flex-col gap-4"
            style={{ background: 'var(--bg-color, #110E16)', borderColor: 'var(--pj-border-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-[18px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                Add {selectedIds.size} {selectedIds.size === 1 ? 'item' : 'items'} to album
              </h3>
              <button type="button" onClick={() => setShowAddToAlbumModal(false)}><X size={18} /></button>
            </div>
            <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto">
              {albums.map((alb) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => void handleAddToAlbum(alb.id, [...selectedIds])}
                  className="p-2.5 rounded-2xl border flex items-center gap-3 text-left hover:bg-black/10 dark:hover:bg-white/10"
                  style={{ borderColor: 'var(--pj-border)' }}
                >
                  <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0">{renderAlbumCover(alb)}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-semibold truncate">{alb.title}</div>
                    <div className="text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>{alb.photoIds.length} items</div>
                  </div>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => { setShowAddToAlbumModal(false); setShowCreateAlbum(true); }}
              className="h-11 rounded-full text-white text-[13px] font-bold inline-flex items-center justify-center gap-2"
              style={{ background: 'var(--pj-grad-brand)' }}
            >
              <FolderPlus size={16} /> New album with selection
            </button>
          </div>
        </div>
      )}

      {/* ═══════════════════ BULK PRIVACY PICKER MODAL ═══════════════════ */}
      {showPrivacyModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={() => setShowPrivacyModal(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[28px] p-6 border shadow-2xl flex flex-col gap-3"
            style={{ background: 'var(--bg-color, #110E16)', borderColor: 'var(--pj-border-strong)' }}
          >
            <h3 className="m-0 text-[18px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
              Who can see {selectedIds.size} {selectedIds.size === 1 ? 'photo' : 'photos'}?
            </h3>
            {(
              [
                { id: 'PRIVATE' as PhotoPrivacy, title: 'Only me', desc: 'Private in your cloud library', icon: Lock },
                { id: 'FRIENDS' as PhotoPrivacy, title: 'Friends', desc: 'Visible to mutual Plajah friends', icon: Users },
                { id: 'ALBUM_MEMBERS' as PhotoPrivacy, title: 'Album members', desc: 'People invited to shared albums', icon: FolderOpen },
                { id: 'PUBLIC' as PhotoPrivacy, title: 'Public on my profile', desc: 'Visible on your profile & Photos Explore', icon: Globe },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  void handleChangePrivacy([...selectedIds], opt.id);
                  setShowPrivacyModal(false);
                  exitSelection();
                }}
                className="p-3.5 rounded-2xl border flex items-center gap-3 text-left hover:bg-black/10 dark:hover:bg-white/10 transition"
                style={{ borderColor: 'var(--pj-border)' }}
              >
                <opt.icon size={18} style={{ color: 'var(--pj-accent-ink, #FF8C00)' }} />
                <div>
                  <div className="text-[14px] font-semibold">{opt.title}</div>
                  <div className="text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>{opt.desc}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ═══════════════════ RENAME ALBUM MODAL ═══════════════════ */}
      {renamingAlbum && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={() => setRenamingAlbum(null)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); void handleRenameAlbum(); }}
            className="w-full max-w-sm rounded-[28px] p-6 border shadow-2xl flex flex-col gap-4"
            style={{ background: 'var(--bg-color, #110E16)', borderColor: 'var(--pj-border-strong)' }}
          >
            <h3 className="m-0 text-[18px] font-bold">Rename album</h3>
            <input
              autoFocus
              value={renameAlbumText}
              onChange={(e) => setRenameAlbumText(e.target.value)}
              className="h-11 px-4 rounded-2xl border outline-none text-[14px]"
              style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setRenamingAlbum(null)} className="flex-1 h-10 rounded-full border text-[13px] font-semibold" style={{ borderColor: 'var(--pj-border-strong)' }}>Cancel</button>
              <button type="submit" className="flex-1 h-10 rounded-full text-white text-[13px] font-bold" style={{ background: 'var(--pj-grad-brand)' }}>Save</button>
            </div>
          </form>
        </div>
      )}

      {/* ═══════════════════ MY GALLERIES MODAL ═══════════════════ */}
      {showGalleries && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={() => setShowGalleries(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[82vh] overflow-y-auto rounded-[28px] p-6 border shadow-2xl flex flex-col gap-4"
            style={{ background: 'var(--bg-color, #110E16)', borderColor: 'var(--pj-border-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-[20px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                My Galleries
              </h3>
              <button type="button" onClick={() => setShowGalleries(false)}><X size={18} /></button>
            </div>
            {loadingGalleries ? (
              <div className="py-12 text-center text-[13px]" style={{ color: 'var(--pj-text-muted)' }}>Loading galleries…</div>
            ) : myGalleries.length === 0 ? (
              <div className="py-12 text-center flex flex-col items-center gap-3">
                <p className="m-0 text-[13px]" style={{ color: 'var(--pj-text-muted)' }}>No saved Plajah Galleries yet.</p>
                <button type="button" onClick={() => { setShowGalleries(false); openGalleryEditor(); }} className="h-10 px-5 rounded-full text-white text-[13px] font-bold" style={{ background: 'var(--pj-grad-brand)' }}>
                  Create Gallery
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {myGalleries.map((g) => (
                  <div key={g.id} className="p-3 rounded-2xl border flex items-center justify-between gap-3" style={{ borderColor: 'var(--pj-border)' }}>
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold truncate">{g.title}</div>
                      <div className="text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>{g.photoIds.length} photos</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => { setShowGalleries(false); window.dispatchEvent(new CustomEvent('plajah:openGallery', { detail: { gallery: g } })); }} className="h-8 px-3 rounded-full border text-[12px] font-semibold" style={{ borderColor: 'var(--pj-border-strong)' }}>Open</button>
                      <button type="button" onClick={() => { setShowGalleries(false); openGalleryEditor(g.id); }} className="h-8 px-3 rounded-full border text-[12px] font-semibold" style={{ borderColor: 'var(--pj-border-strong)' }}>Edit</button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteGallery(g.id);
                          setMyGalleries((gs) => gs.filter((x) => x.id !== g.id));
                        }}
                        className="h-8 px-2.5 rounded-full text-red-400 hover:bg-red-500/10"
                        aria-label="Delete gallery"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* HEIC / Format Image Converter */}
      <ImageConverter
        open={converterOpen}
        onClose={() => setConverterOpen(false)}
        onAddToPhotos={(files) => {
          setConverterOpen(false);
          void uploadBatch(files);
        }}
      />
    </div>
  );
};

export default PhotosHomeWorkspace;
