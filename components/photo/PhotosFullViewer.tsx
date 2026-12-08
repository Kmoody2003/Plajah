/**
 * PhotosFullViewer — Full-screen photo & video viewer for Plajah Photos P1.
 * Matches Claude's approved PhoneViewer + DesktopViewer boards:
 *  - Swipe left/right on touch, ArrowLeft/ArrowRight/Escape/I/F on desktop
 *  - Pinch-to-zoom (two-finger pointer tracking), double-tap / double-click zoom, wheel zoom, drag pan
 *  - Bottom filmstrip with orange active ring
 *  - Desktop 360px Info panel + Mobile Info bottom sheet (caption, privacy dropdown, EXIF, location, albums)
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Globe,
  Heart,
  Info,
  Lock,
  MapPin,
  Plus,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
  FolderOpen,
  Check,
} from 'lucide-react';
import type { Photo, PhotoAlbum, PhotoPrivacy } from '../../types';
import { fetchExif, type ExifData } from '../../services/exifService';
import { adjustmentToCssFilter } from '../../services/photoEditingService';
import {
  PHOTO_PRIVACY_LABELS,
  downloadPhotosBundle,
  effectivePhotoDate,
  formatBytes,
  formatCaptureTimestamp,
  isFavoritedBy,
  resolvePhotoPrivacy,
  sharePhotos,
} from '../../services/photos/photoLibrary';
import { gridSrc } from '../../services/imageDerivatives';

interface PhotosFullViewerProps {
  photos: Photo[];
  initialIndex: number;
  albums: PhotoAlbum[];
  currentUid?: string;
  isTrashMode?: boolean;
  onClose: () => void;
  onFavorite: (photo: Photo) => void;
  onDelete: (photo: Photo) => void;
  onRestore?: (photo: Photo) => void;
  onPermanentDelete?: (photo: Photo) => void;
  onEdit: (photo: Photo) => void;
  onChangePrivacy: (photo: Photo, privacy: PhotoPrivacy) => void;
  onUpdateDetails: (photo: Photo, updates: Partial<Pick<Photo, 'title' | 'description' | 'placeLabel'>>) => void;
  onAddToAlbum: (albumId: string, photoId: string) => void;
  onRemoveFromAlbum: (albumId: string, photoId: string) => void;
  onCreateAlbumWithPhoto: (title: string, photoId: string) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

const PhotosFullViewer: React.FC<PhotosFullViewerProps> = ({
  photos,
  initialIndex,
  albums,
  currentUid,
  isTrashMode = false,
  onClose,
  onFavorite,
  onDelete,
  onRestore,
  onPermanentDelete,
  onEdit,
  onChangePrivacy,
  onUpdateDetails,
  onAddToAlbum,
  onRemoveFromAlbum,
  onCreateAlbumWithPhoto,
}) => {
  const [index, setIndex] = useState(() => Math.max(0, Math.min(initialIndex, photos.length - 1)));
  const [infoOpen, setInfoOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1180);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [swipeDx, setSwipeDx] = useState(0);
  const [showZoomHint, setShowZoomHint] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [remoteExif, setRemoteExif] = useState<ExifData | null>(null);
  const [albumPickerOpen, setAlbumPickerOpen] = useState(false);
  const [quickAlbumName, setQuickAlbumName] = useState('');

  // Inline editable info fields
  const photo = photos[index];
  const [draftTitle, setDraftTitle] = useState(photo?.title || '');
  const [draftDesc, setDraftDesc] = useState(photo?.description || '');
  const [draftPlace, setDraftPlace] = useState(photo?.placeLabel || '');

  // Keep index valid when photos list shrinks (e.g. after delete)
  useEffect(() => {
    if (photos.length === 0) {
      onClose();
      return;
    }
    if (index >= photos.length) setIndex(photos.length - 1);
  }, [photos.length, index, onClose]);

  useEffect(() => {
    if (!photo) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSwipeDx(0);
    setDraftTitle(photo.title || '');
    setDraftDesc(photo.description || '');
    setDraftPlace(photo.placeLabel || '');
    setAlbumPickerOpen(false);
    setRemoteExif(null);

    if (photo.mediaType !== 'VIDEO' && !photo.exif?.camera) {
      let alive = true;
      fetchExif(photo.originalUrl || photo.url).then((ex) => {
        if (alive && ex) setRemoteExif(ex);
      });
      return () => { alive = false; };
    }
  }, [photo?.id]);

  useEffect(() => {
    const t = setTimeout(() => setShowZoomHint(false), 3200);
    return () => clearTimeout(t);
  }, []);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2400);
  };

  const goPrev = () => setIndex((i) => (i > 0 ? i - 1 : i));
  const goNext = () => setIndex((i) => (i < photos.length - 1 ? i + 1 : i));

  // Keyboard navigation on desktop
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        if (zoom > 1) { setZoom(1); setPan({ x: 0, y: 0 }); }
        else onClose();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key.toLowerCase() === 'i') {
        setInfoOpen((v) => !v);
      } else if (e.key.toLowerCase() === 'f' && photo && !isTrashMode) {
        onFavorite(photo);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom, photos.length, photo, isTrashMode]);

  // Multi-touch pinch + pan + swipe gesture state
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    startDist: number;
    startZoom: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    lastTapAt: number;
    dragging: boolean;
  }>({
    startDist: 0,
    startZoom: 1,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    lastTapAt: 0,
    dragging: false,
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, video, a, input, select')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gestureRef.current.startDist = Math.hypot(b.x - a.x, b.y - a.y);
      gestureRef.current.startZoom = zoom;
      gestureRef.current.dragging = false;
    } else if (pointers.current.size === 1) {
      const now = Date.now();
      if (now - gestureRef.current.lastTapAt < 290) {
        // Double-tap / double-click zoom toggle
        gestureRef.current.lastTapAt = 0;
        if (zoom > 1.05) {
          setZoom(1);
          setPan({ x: 0, y: 0 });
        } else {
          setZoom(2.5);
        }
        return;
      }
      gestureRef.current.lastTapAt = now;
      gestureRef.current.startX = e.clientX;
      gestureRef.current.startY = e.clientY;
      gestureRef.current.startPanX = pan.x;
      gestureRef.current.startPanY = pan.y;
      gestureRef.current.dragging = true;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (gestureRef.current.startDist > 0) {
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, gestureRef.current.startZoom * (dist / gestureRef.current.startDist)));
        setZoom(nextZoom);
        if (nextZoom <= 1.02) setPan({ x: 0, y: 0 });
      }
    } else if (pointers.current.size === 1 && gestureRef.current.dragging) {
      const dx = e.clientX - gestureRef.current.startX;
      const dy = e.clientY - gestureRef.current.startY;
      if (zoom > 1.02) {
        const limit = 320 * zoom;
        setPan({
          x: Math.max(-limit, Math.min(limit, gestureRef.current.startPanX + dx)),
          y: Math.max(-limit, Math.min(limit, gestureRef.current.startPanY + dy)),
        });
      } else if (Math.abs(dx) > Math.abs(dy) * 0.8) {
        setSwipeDx(dx);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (gestureRef.current.dragging && zoom <= 1.02) {
      if (swipeDx <= -64 && index < photos.length - 1) goNext();
      else if (swipeDx >= 64 && index > 0) goPrev();
      setSwipeDx(0);
    }
    if (pointers.current.size < 2) gestureRef.current.startDist = 0;
    if (pointers.current.size === 0) gestureRef.current.dragging = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (photo?.mediaType === 'VIDEO') return;
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
    setZoom(next);
    if (next <= 1.02) setPan({ x: 0, y: 0 });
  };

  const containingAlbums = useMemo(
    () => (photo ? albums.filter((a) => (a.photoIds || []).includes(photo.id)) : []),
    [albums, photo],
  );
  const availableAlbums = useMemo(
    () => (photo ? albums.filter((a) => !(a.photoIds || []).includes(photo.id)) : []),
    [albums, photo],
  );

  if (!photo) return null;

  const privacy = resolvePhotoPrivacy(photo);
  const favorited = isFavoritedBy(photo, currentUid);
  const exif = photo.exif || remoteExif || undefined;
  const captureDate = new Date(effectivePhotoDate(photo));
  const settingsLine = [exif?.aperture, exif?.shutter, exif?.iso].filter(Boolean).join(' · ');
  const cameraLine = [exif?.camera, exif?.focalLength].filter(Boolean).join(' · ');
  const sizeLine = [
    photo.width && photo.height ? `${photo.width} × ${photo.height}` : exif?.dimensions,
    photo.fileSize ? formatBytes(photo.fileSize) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const recipeFilter = photo.editRecipe?.adjustments
    ? adjustmentToCssFilter(photo.editRecipe.adjustments)
    : undefined;
  const recipeRotation = photo.editRecipe?.adjustments?.rotation || 0;

  const commitDetails = () => {
    const nextTitle = draftTitle.trim();
    const nextDesc = draftDesc.trim();
    const nextPlace = draftPlace.trim();
    if (
      nextTitle !== (photo.title || '') ||
      nextDesc !== (photo.description || '') ||
      nextPlace !== (photo.placeLabel || '')
    ) {
      onUpdateDetails(photo, {
        title: nextTitle,
        description: nextDesc,
        placeLabel: nextPlace || undefined,
      });
      flash('Saved details');
    }
  };

  const handleShare = async () => {
    const res = await sharePhotos([photo]);
    if (res === 'copied') flash('Link copied to clipboard');
    else if (res === 'shared') flash('Shared');
  };

  const handleDownload = async () => {
    flash('Preparing download…');
    await downloadPhotosBundle([photo]);
  };

  const privacyIcon =
    privacy === 'PUBLIC' ? <Globe size={13} /> : privacy === 'FRIENDS' || privacy === 'ALBUM_MEMBERS' ? <Users size={13} /> : <Lock size={13} />;

  // Filmstrip window around active photo (up to 15 items centered on current)
  const stripStart = Math.max(0, Math.min(index - 7, Math.max(0, photos.length - 15)));
  const stripItems = photos.slice(stripStart, stripStart + 15);

  const infoContent = (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
            Info
          </div>
          <input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={commitDetails}
            placeholder="Untitled photo"
            className="mt-1 w-full bg-transparent font-bold text-[20px] leading-tight outline-none border-b border-transparent focus:border-[var(--pj-orange)] pb-0.5"
            style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)', color: 'var(--pj-text)' }}
          />
          <textarea
            value={draftDesc}
            onChange={(e) => setDraftDesc(e.target.value)}
            onBlur={commitDetails}
            rows={2}
            placeholder="Add a caption…"
            className="mt-1.5 w-full resize-none bg-transparent text-[13px] outline-none placeholder:opacity-60"
            style={{ color: 'var(--pj-text-muted)' }}
          />
        </div>
        <button
          type="button"
          onClick={() => setInfoOpen(false)}
          aria-label="Close info panel"
          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 hover:bg-black/10 dark:hover:bg-white/10"
          style={{ color: 'var(--pj-text-muted)' }}
        >
          <X size={18} />
        </button>
      </div>

      {/* Privacy selector */}
      {!isTrashMode && (
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold" style={{ color: 'var(--pj-text)' }}>
            Who can see this
          </span>
          <select
            value={privacy}
            onChange={(e) => onChangePrivacy(photo, e.target.value as PhotoPrivacy)}
            className="h-[42px] px-4 rounded-full text-[14px] font-medium outline-none cursor-pointer"
            style={{
              background: 'var(--pj-glass-2)',
              border: '1px solid var(--pj-border-strong)',
              color: 'var(--pj-text)',
            }}
          >
            <option value="PRIVATE">Only me</option>
            <option value="FRIENDS">Friends</option>
            <option value="ALBUM_MEMBERS">Album members</option>
            <option value="PUBLIC">Public on my profile</option>
          </select>
        </label>
      )}

      {/* EXIF & technical facts */}
      <dl className="grid grid-cols-[92px_1fr] gap-y-2.5 text-[13px] m-0">
        <dt style={{ color: 'var(--pj-text-muted)' }}>Taken</dt>
        <dd className="m-0 font-medium" style={{ color: 'var(--pj-text)' }}>
          {captureDate.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
          {' · '}
          {captureDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
        </dd>
        {cameraLine && (
          <>
            <dt style={{ color: 'var(--pj-text-muted)' }}>Camera</dt>
            <dd className="m-0 font-medium" style={{ color: 'var(--pj-text)' }}>{cameraLine}</dd>
          </>
        )}
        {settingsLine && (
          <>
            <dt style={{ color: 'var(--pj-text-muted)' }}>Settings</dt>
            <dd className="m-0 font-medium" style={{ color: 'var(--pj-text)' }}>{settingsLine}</dd>
          </>
        )}
        {sizeLine && (
          <>
            <dt style={{ color: 'var(--pj-text-muted)' }}>Size</dt>
            <dd className="m-0 font-medium" style={{ color: 'var(--pj-text)' }}>{sizeLine}</dd>
          </>
        )}
        <dt style={{ color: 'var(--pj-text-muted)' }}>Library</dt>
        <dd className="m-0 font-medium" style={{ color: 'var(--pj-text)' }}>
          {photo.originalUrl ? 'Cloud library · original kept' : 'Cloud library'}
          {photo.editRecipe ? ' · edited' : ''}
        </dd>
      </dl>

      {/* Location card */}
      <div
        className="rounded-2xl p-3.5 flex flex-col gap-2"
        style={{
          background: 'var(--pj-glass-2)',
          border: '1px solid var(--pj-border)',
        }}
      >
        <div className="flex items-center gap-2 text-[12px] font-semibold" style={{ color: 'var(--pj-text)' }}>
          <MapPin size={14} style={{ color: '#D40055' }} />
          <input
            value={draftPlace}
            onChange={(e) => setDraftPlace(e.target.value)}
            onBlur={commitDetails}
            placeholder="Add a place (e.g. Belle Isle, Detroit)"
            className="flex-1 bg-transparent outline-none text-[13px] font-semibold"
            style={{ color: 'var(--pj-text)' }}
          />
        </div>
        {photo.gps && (
          <div className="text-[11px] font-mono" style={{ color: 'var(--pj-text-muted)' }}>
            {photo.gps.lat.toFixed(4)}°, {photo.gps.lng.toFixed(4)}° · location hidden when shared
          </div>
        )}
        {!photo.gps && (
          <div className="text-[11px]" style={{ color: 'var(--pj-text-muted)' }}>
            Location stays private and is stripped when shared
          </div>
        )}
      </div>

      {/* Albums membership */}
      {!isTrashMode && (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold" style={{ color: 'var(--pj-text)' }}>
            In albums
          </span>
          <div className="flex flex-wrap gap-1.5">
            {containingAlbums.map((alb) => (
              <span
                key={alb.id}
                className="inline-flex items-center gap-1.5 h-[30px] px-3 rounded-full text-[12px] font-semibold"
                style={{ background: 'var(--pj-purple-soft)', color: 'var(--pj-text)' }}
              >
                <FolderOpen size={12} />
                {alb.title}
                <button
                  type="button"
                  onClick={() => onRemoveFromAlbum(alb.id, photo.id)}
                  aria-label={`Remove from ${alb.title}`}
                  className="opacity-70 hover:opacity-100"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setAlbumPickerOpen((v) => !v)}
              className="inline-flex items-center gap-1 h-[30px] px-3 rounded-full text-[12px] font-semibold border border-dashed"
              style={{ borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
            >
              <Plus size={12} /> Add to album
            </button>
          </div>

          {albumPickerOpen && (
            <div
              className="mt-1 p-2.5 rounded-2xl flex flex-col gap-2"
              style={{ background: 'var(--pj-glass-2)', border: '1px solid var(--pj-border)' }}
            >
              {availableAlbums.map((alb) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => {
                    onAddToAlbum(alb.id, photo.id);
                    setAlbumPickerOpen(false);
                    flash(`Added to ${alb.title}`);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-[13px] font-medium flex items-center justify-between hover:bg-black/10 dark:hover:bg-white/10"
                  style={{ color: 'var(--pj-text)' }}
                >
                  <span className="truncate">{alb.title}</span>
                  <span className="text-[11px]" style={{ color: 'var(--pj-text-muted)' }}>
                    {alb.photoIds.length}
                  </span>
                </button>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!quickAlbumName.trim()) return;
                  onCreateAlbumWithPhoto(quickAlbumName.trim(), photo.id);
                  setQuickAlbumName('');
                  setAlbumPickerOpen(false);
                  flash('Created album');
                }}
                className="flex gap-1.5 pt-1"
              >
                <input
                  value={quickAlbumName}
                  onChange={(e) => setQuickAlbumName(e.target.value)}
                  placeholder="New album name…"
                  className="flex-1 h-9 px-3 rounded-full text-[12px] outline-none"
                  style={{
                    background: 'var(--pj-glass-1)',
                    border: '1px solid var(--pj-border)',
                    color: 'var(--pj-text)',
                  }}
                />
                <button
                  type="submit"
                  className="h-9 px-3 rounded-full text-[12px] font-bold text-white"
                  style={{ background: 'var(--pj-grad-brand)' }}
                >
                  <Check size={14} />
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[240] flex overflow-hidden select-none"
      style={{ background: '#0B0A0D', color: '#fff', fontFamily: 'var(--font-body, Inter, sans-serif)' }}
      role="dialog"
      aria-modal="true"
      aria-label={photo.title || 'Photo viewer'}
    >
      {/* Main dark viewing stage */}
      <main className="relative flex-1 min-w-0 flex flex-col bg-[#0B0A0D]">
        {/* Top bar */}
        <header
          className="relative z-20 flex items-center gap-2.5 px-3 lg:px-5 h-16 lg:h-[68px] shrink-0"
          style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,0.78), transparent)' }}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to library"
            className="w-11 h-11 rounded-full flex items-center justify-center bg-white/10 hover:bg-white/20 text-white transition"
          >
            <ChevronLeft size={20} />
          </button>

          <div className="flex-1 lg:flex-none min-w-0 flex flex-col items-center lg:items-start text-center lg:text-left">
            <span
              className="text-[15px] lg:text-[16px] font-semibold truncate max-w-[220px] lg:max-w-[340px] text-white"
              style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}
            >
              {photo.title || formatCaptureTimestamp(photo)}
            </span>
            <span className="text-[12px] text-white/65 truncate max-w-[220px] lg:max-w-[340px]">
              {photo.placeLabel || `${index + 1} of ${photos.length} · ${formatCaptureTimestamp(photo)}`}
            </span>
          </div>

          <div className="hidden lg:flex flex-1" />

          {/* Desktop toolbar actions */}
          <div className="hidden lg:flex items-center gap-2">
            {!isTrashMode ? (
              <>
                <button
                  type="button"
                  onClick={handleShare}
                  className="h-[42px] px-3.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition"
                >
                  <Share2 size={16} /> Share
                </button>
                <button
                  type="button"
                  onClick={() => onFavorite(photo)}
                  className="h-[42px] px-3.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] text-[13px] font-semibold inline-flex items-center gap-2 transition"
                  style={{ color: favorited ? '#FF8C00' : '#fff' }}
                >
                  <Heart size={16} fill={favorited ? '#FF8C00' : 'none'} /> Favorite
                </button>
                {photo.mediaType !== 'VIDEO' && (
                  <button
                    type="button"
                    onClick={() => onEdit(photo)}
                    className="h-[42px] px-3.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition"
                  >
                    <SlidersHorizontal size={16} /> Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownload}
                  className="h-[42px] px-3.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition"
                >
                  <Download size={16} /> Download
                </button>
                <button
                  type="button"
                  onClick={() => setInfoOpen((v) => !v)}
                  className={`h-[42px] px-3.5 rounded-full border text-[13px] font-semibold inline-flex items-center gap-2 transition ${
                    infoOpen ? 'border-[#FF8C00] bg-[#FF8C00]/20 text-white' : 'border-white/15 bg-white/[0.06] hover:bg-white/[0.14] text-white'
                  }`}
                >
                  <Info size={16} /> Info
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(photo)}
                  className="h-[42px] px-3.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-red-500/25 hover:border-red-400/50 text-white text-[13px] font-semibold inline-flex items-center gap-2 transition"
                >
                  <Trash2 size={16} /> Delete
                </button>
              </>
            ) : (
              <>
                {onRestore && (
                  <button
                    type="button"
                    onClick={() => onRestore(photo)}
                    className="h-[42px] px-4 rounded-full text-white text-[13px] font-bold inline-flex items-center gap-2"
                    style={{ background: 'var(--pj-grad-brand)' }}
                  >
                    <RotateCcw size={16} /> Restore
                  </button>
                )}
                {onPermanentDelete && (
                  <button
                    type="button"
                    onClick={() => onPermanentDelete(photo)}
                    className="h-[42px] px-4 rounded-full bg-red-600 hover:bg-red-500 text-white text-[13px] font-semibold inline-flex items-center gap-2"
                  >
                    <Trash2 size={16} /> Delete permanently
                  </button>
                )}
              </>
            )}
          </div>

          {/* Mobile info button in top right */}
          <button
            type="button"
            onClick={() => setInfoOpen((v) => !v)}
            aria-label="Photo info"
            className="lg:hidden w-11 h-11 rounded-full flex items-center justify-center bg-white/10 text-white"
          >
            <Info size={19} />
          </button>
        </header>

        {/* Privacy pill */}
        <div className="pointer-events-none absolute left-1/2 top-[70px] lg:top-[76px] -translate-x-1/2 z-20">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-[12px] font-semibold text-white/95">
            {privacyIcon}
            <span>
              {isTrashMode ? 'Recently Deleted' : `${PHOTO_PRIVACY_LABELS[privacy].short} · ${PHOTO_PRIVACY_LABELS[privacy].detail}`}
            </span>
          </div>
        </div>

        {/* Media canvas with pinch / double-tap / wheel zoom + swipe */}
        <div
          className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden touch-none px-2 lg:px-20 py-4"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
        >
          {photo.mediaType === 'VIDEO' ? (
            <video
              key={photo.id}
              src={photo.url}
              controls
              playsInline
              className="max-h-full max-w-full rounded-lg shadow-2xl"
            />
          ) : (
            <img
              key={photo.id}
              src={photo.url}
              alt={photo.title || 'Photo'}
              draggable={false}
              className="max-h-full max-w-full object-contain rounded-lg shadow-2xl transition-transform duration-150 ease-out"
              style={{
                transform: `translate3d(${pan.x + swipeDx}px, ${pan.y}px, 0) scale(${zoom}) rotate(${recipeRotation}deg)`,
                filter: recipeFilter,
                cursor: zoom > 1.02 ? 'grab' : 'zoom-in',
              }}
            />
          )}

          {/* Prev / Next arrows on desktop */}
          {index > 0 && (
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous photo"
              className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full border border-white/15 bg-black/50 hover:bg-black/75 text-white items-center justify-center transition"
            >
              <ChevronLeft size={20} />
            </button>
          )}
          {index < photos.length - 1 && (
            <button
              type="button"
              onClick={goNext}
              aria-label="Next photo"
              className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full border border-white/15 bg-black/50 hover:bg-black/75 text-white items-center justify-center transition"
            >
              <ChevronRight size={20} />
            </button>
          )}

          {/* Subtle zoom hint / reset pill */}
          {photo.mediaType !== 'VIDEO' && (zoom > 1.05 ? (
            <button
              type="button"
              onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
              className="absolute right-4 bottom-4 px-3 py-1.5 rounded-full bg-black/65 border border-white/15 text-[12px] font-semibold text-white"
            >
              {Math.round(zoom * 100)}% · Reset
            </button>
          ) : showZoomHint ? (
            <div className="pointer-events-none absolute right-4 bottom-4 px-3 py-1 rounded-full bg-black/55 text-[11px] text-white/80">
              Pinch or double-tap to zoom
            </div>
          ) : null)}
        </div>

        {/* Filmstrip */}
        {photos.length > 1 && (
          <div className="shrink-0 h-16 lg:h-[72px] flex items-center justify-center gap-1.5 px-3 overflow-x-auto no-scrollbar">
            {stripItems.map((item, offset) => {
              const realIdx = stripStart + offset;
              const active = realIdx === index;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setIndex(realIdx)}
                  aria-label={`View photo ${realIdx + 1}`}
                  className="shrink-0 h-11 rounded-md overflow-hidden transition-all"
                  style={{
                    width: active ? 52 : 34,
                    outline: active ? '2px solid #FF8C00' : 'none',
                    outlineOffset: 2,
                    opacity: active ? 1 : 0.65,
                  }}
                >
                  <img
                    src={gridSrc(item)}
                    alt=""
                    className="w-full h-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* Mobile bottom glass action dock */}
        <nav
          aria-label="Photo actions"
          className="lg:hidden mx-3 mb-4 h-[78px] shrink-0 rounded-[24px] bg-[#14101A]/90 backdrop-blur-xl border border-white/10 grid grid-cols-5 items-center"
        >
          {!isTrashMode ? (
            <>
              <button
                type="button"
                onClick={handleShare}
                className="flex flex-col items-center justify-center gap-1.5 min-h-[56px] text-white text-[11px] font-semibold"
              >
                <Share2 size={20} /> Share
              </button>
              <button
                type="button"
                onClick={() => onFavorite(photo)}
                className="flex flex-col items-center justify-center gap-1.5 min-h-[56px] text-[11px] font-semibold"
                style={{ color: favorited ? '#FF8C00' : '#fff' }}
              >
                <Heart size={20} fill={favorited ? '#FF8C00' : 'none'} /> Favorite
              </button>
              <button
                type="button"
                onClick={() => (photo.mediaType === 'VIDEO' ? handleDownload() : onEdit(photo))}
                className="flex flex-col items-center justify-center gap-1.5 min-h-[56px] text-white text-[11px] font-semibold"
              >
                {photo.mediaType === 'VIDEO' ? <Download size={20} /> : <SlidersHorizontal size={20} />}
                {photo.mediaType === 'VIDEO' ? 'Save' : 'Edit'}
              </button>
              <button
                type="button"
                onClick={() => setInfoOpen((v) => !v)}
                className="flex flex-col items-center justify-center gap-1.5 min-h-[56px] text-[11px] font-semibold"
                style={{ color: infoOpen ? '#FF8C00' : '#fff' }}
              >
                <Info size={20} /> Info
              </button>
              <button
                type="button"
                onClick={() => onDelete(photo)}
                className="flex flex-col items-center justify-center gap-1.5 min-h-[56px] text-white hover:text-red-400 text-[11px] font-semibold"
              >
                <Trash2 size={20} /> Delete
              </button>
            </>
          ) : (
            <>
              <div />
              {onRestore && (
                <button
                  type="button"
                  onClick={() => onRestore(photo)}
                  className="col-span-2 flex flex-col items-center justify-center gap-1.5 min-h-[56px] text-[#06D6A0] text-[11px] font-bold"
                >
                  <RotateCcw size={20} /> Restore
                </button>
              )}
              {onPermanentDelete && (
                <button
                  type="button"
                  onClick={() => onPermanentDelete(photo)}
                  className="col-span-2 flex flex-col items-center justify-center gap-1.5 min-h-[56px] text-red-400 text-[11px] font-bold"
                >
                  <Trash2 size={20} /> Delete forever
                </button>
              )}
            </>
          )}
        </nav>

        {/* Subtle toast */}
        {toast && (
          <div className="pointer-events-none absolute left-1/2 bottom-28 lg:bottom-24 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-black/85 border border-white/15 text-[13px] font-semibold text-white shadow-2xl">
            {toast}
          </div>
        )}
      </main>

      {/* Desktop right-side Info Panel (theme-reactive!) */}
      {infoOpen && (
        <aside
          className="hidden lg:flex w-[360px] shrink-0 flex-col p-6 overflow-y-auto border-l"
          style={{
            background: 'var(--bg-color, #111015)',
            borderColor: 'var(--pj-border)',
            color: 'var(--pj-text)',
          }}
        >
          {infoContent}
        </aside>
      )}

      {/* Mobile Info bottom sheet */}
      {infoOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 flex items-end bg-black/60 backdrop-blur-sm"
          onClick={() => setInfoOpen(false)}
        >
          <div
            className="w-full max-h-[82vh] overflow-y-auto rounded-t-[28px] p-6 shadow-2xl"
            style={{
              background: 'var(--bg-color, #14101A)',
              borderTop: '1px solid var(--pj-border-strong)',
              color: 'var(--pj-text)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full mx-auto mb-4 opacity-30" style={{ background: 'var(--pj-text)' }} />
            {infoContent}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
};

export default PhotosFullViewer;
