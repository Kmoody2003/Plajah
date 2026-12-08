/**
 * Pure domain logic for Plajah Photos P1:
 *  - Collision-free photo IDs
 *  - Effective capture date (EXIF takenAt -> upload timestamp)
 *  - Timeline grouping (Years / Months / Days / All) + Date Scrubber anchors
 *  - Granular privacy mapping synchronized with legacy `isPublic`
 *  - 30-day Recently Deleted lifecycle helpers
 *  - Library filtering & text/date/place/EXIF search
 */
import type { Photo, PhotoAlbum, PhotoPrivacy } from '../../types';

export type TimelineZoom = 'years' | 'months' | 'days' | 'all';
export type LibraryBucket =
  | 'all'
  | 'favorites'
  | 'videos'
  | 'recent'
  | 'places'
  | 'deleted'
  | 'shared';

export const RECENTLY_DELETED_DAYS = 30;
export const RECENTLY_DELETED_TTL_MS = RECENTLY_DELETED_DAYS * 24 * 60 * 60 * 1000;
export const RECENTLY_ADDED_TTL_MS = 14 * 24 * 60 * 60 * 1000;

let idSeq = 0;

/** Generate a collision-free photo ID even when uploading many files in the same millisecond. */
export function makePhotoId(prefix: 'photo' | 'album' = 'photo'): string {
  idSeq = (idSeq + 1) % 1679616;
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${idSeq.toString(36)}_${rand}`;
}

/** Prefer EXIF capture date (`takenAt`), falling back to upload `timestamp`. */
export function effectivePhotoDate(photo: Pick<Photo, 'takenAt' | 'timestamp'>): number {
  if (typeof photo.takenAt === 'number' && Number.isFinite(photo.takenAt) && photo.takenAt > 0) {
    return photo.takenAt;
  }
  return typeof photo.timestamp === 'number' && Number.isFinite(photo.timestamp) ? photo.timestamp : 0;
}

/** Resolve granular privacy while staying 100% compatible with legacy `isPublic`. */
export function resolvePhotoPrivacy(photo: Pick<Photo, 'privacy' | 'isPublic'>): PhotoPrivacy {
  if (
    photo.privacy === 'PRIVATE' ||
    photo.privacy === 'FRIENDS' ||
    photo.privacy === 'ALBUM_MEMBERS' ||
    photo.privacy === 'PUBLIC'
  ) {
    return photo.privacy;
  }
  return photo.isPublic ? 'PUBLIC' : 'PRIVATE';
}

export function privacyToFields(privacy: PhotoPrivacy): { privacy: PhotoPrivacy; isPublic: boolean } {
  return { privacy, isPublic: privacy === 'PUBLIC' };
}

export const PHOTO_PRIVACY_LABELS: Record<PhotoPrivacy, { short: string; detail: string }> = {
  PRIVATE: { short: 'Private', detail: 'Only me' },
  FRIENDS: { short: 'Friends', detail: 'Friends' },
  ALBUM_MEMBERS: { short: 'Album', detail: 'Album members' },
  PUBLIC: { short: 'Public', detail: 'Public on my profile' },
};

/** True when a photo is currently in Recently Deleted. */
export function isDeletedPhoto(photo: Pick<Photo, 'deletedAt'>): boolean {
  return typeof photo.deletedAt === 'number' && Number.isFinite(photo.deletedAt) && photo.deletedAt > 0;
}

/** Remaining whole days (0..30) before a soft-deleted photo expires. */
export function daysRemainingInTrash(photo: Pick<Photo, 'deletedAt'>, now = Date.now()): number {
  if (!isDeletedPhoto(photo)) return RECENTLY_DELETED_DAYS;
  const elapsed = Math.max(0, now - (photo.deletedAt as number));
  const left = Math.ceil((RECENTLY_DELETED_TTL_MS - elapsed) / (24 * 60 * 60 * 1000));
  return Math.max(0, Math.min(RECENTLY_DELETED_DAYS, left));
}

export function splitActiveAndDeleted(
  photos: Photo[],
  now = Date.now(),
): { active: Photo[]; deleted: Photo[]; expired: Photo[] } {
  const active: Photo[] = [];
  const deleted: Photo[] = [];
  const expired: Photo[] = [];
  for (const p of photos) {
    if (!isDeletedPhoto(p)) {
      active.push(p);
    } else if (now - (p.deletedAt as number) >= RECENTLY_DELETED_TTL_MS) {
      expired.push(p);
    } else {
      deleted.push(p);
    }
  }
  active.sort((a, b) => effectivePhotoDate(b) - effectivePhotoDate(a));
  deleted.sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  return { active, deleted, expired };
}

export interface TimelineSection {
  key: string;
  label: string;
  placeSummary: string;
  dateMs: number;
  year: number;
  monthIndex: number;
  photos: Photo[];
}

export interface ScrubberEntry {
  key: string;
  sectionKey: string;
  label: string;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function summarizePlaces(photos: Photo[]): string {
  const counts = new Map<string, number>();
  for (const p of photos) {
    const label = p.placeLabel?.trim();
    if (label) counts.set(label, (counts.get(label) || 0) + 1);
  }
  if (counts.size === 0) return '';
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k);
  return top.join(' · ');
}

export function formatDayHeading(ms: number, now = Date.now()): string {
  const dayStart = startOfLocalDay(ms);
  const todayStart = startOfLocalDay(now);
  const diffDays = Math.round((todayStart - dayStart) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  const d = new Date(ms);
  const nowYear = new Date(now).getFullYear();
  if (d.getFullYear() === nowYear) {
    return `${DAYS_LONG[d.getDay()]}, ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
  }
  return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function groupPhotosByTimeline(
  photos: Photo[],
  zoom: TimelineZoom,
  now = Date.now(),
): TimelineSection[] {
  if (photos.length === 0) return [];
  const sorted = [...photos].sort((a, b) => effectivePhotoDate(b) - effectivePhotoDate(a));

  if (zoom === 'all') {
    const newest = effectivePhotoDate(sorted[0]);
    const d = new Date(newest);
    return [
      {
        key: 'all',
        label: 'All photos',
        placeSummary: `${sorted.length} ${sorted.length === 1 ? 'item' : 'items'}`,
        dateMs: newest,
        year: d.getFullYear(),
        monthIndex: d.getMonth(),
        photos: sorted,
      },
    ];
  }

  const buckets = new Map<string, { label: string; dateMs: number; year: number; monthIndex: number; photos: Photo[] }>();

  for (const p of sorted) {
    const ms = effectivePhotoDate(p);
    const d = new Date(ms);
    const yr = d.getFullYear();
    const mo = d.getMonth();
    const dy = d.getDate();

    let key: string;
    let label: string;
    if (zoom === 'years') {
      key = `y-${yr}`;
      label = String(yr);
    } else if (zoom === 'months') {
      key = `m-${yr}-${String(mo + 1).padStart(2, '0')}`;
      label = `${MONTHS_LONG[mo]} ${yr}`;
    } else {
      key = `d-${yr}-${String(mo + 1).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
      label = formatDayHeading(ms, now);
    }

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { label, dateMs: ms, year: yr, monthIndex: mo, photos: [] };
      buckets.set(key, bucket);
    }
    bucket.photos.push(p);
  }

  return [...buckets.entries()].map(([key, b]) => {
    const place = summarizePlaces(b.photos);
    const countStr = `${b.photos.length} ${b.photos.length === 1 ? 'item' : 'items'}`;
    return {
      key,
      label: b.label,
      placeSummary: place ? `${place} · ${countStr}` : countStr,
      dateMs: b.dateMs,
      year: b.year,
      monthIndex: b.monthIndex,
      photos: b.photos,
    };
  });
}

/** Build compact right-rail date scrubber jump points (current year shows months; older years show year). */
export function buildDateScrubberEntries(sections: TimelineSection[], now = Date.now()): ScrubberEntry[] {
  const currentYear = new Date(now).getFullYear();
  const seen = new Set<string>();
  const out: ScrubberEntry[] = [];
  for (const s of sections) {
    const label = s.year === currentYear ? MONTHS_SHORT[s.monthIndex] : String(s.year);
    const key = s.year === currentYear ? `${s.year}-${s.monthIndex}` : `${s.year}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, sectionKey: s.key, label });
    if (out.length >= 12) break;
  }
  return out;
}

export function isFavoritedBy(photo: Pick<Photo, 'favorites'>, uid?: string): boolean {
  if (!uid) return false;
  return Array.isArray(photo.favorites) && photo.favorites.includes(uid);
}

export function filterLibraryPhotos(
  photos: Photo[],
  opts: {
    bucket: LibraryBucket;
    album?: PhotoAlbum | null;
    query?: string;
    uid?: string;
    now?: number;
  },
): Photo[] {
  const now = opts.now ?? Date.now();
  const { active, deleted } = splitActiveAndDeleted(photos, now);
  let list: Photo[];

  if (opts.album) {
    const idSet = new Set(opts.album.photoIds || []);
    list = active.filter(p => idSet.has(p.id));
  } else if (opts.bucket === 'deleted') {
    list = deleted;
  } else if (opts.bucket === 'favorites') {
    list = active.filter(p => isFavoritedBy(p, opts.uid));
  } else if (opts.bucket === 'videos') {
    list = active.filter(p => p.mediaType === 'VIDEO');
  } else if (opts.bucket === 'recent') {
    list = active.filter(p => now - p.timestamp <= RECENTLY_ADDED_TTL_MS);
  } else if (opts.bucket === 'places') {
    list = active.filter(p => !!(p.placeLabel?.trim() || p.gps));
  } else {
    list = active;
  }

  const q = (opts.query || '').trim().toLowerCase();
  if (!q) return list;

  return list.filter(p => {
    const d = new Date(effectivePhotoDate(p));
    const dateText = `${MONTHS_LONG[d.getMonth()]} ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`.toLowerCase();
    const haystack = [
      p.title || '',
      p.description || '',
      p.placeLabel || '',
      ...(p.tags || []),
      p.exif?.camera || '',
      p.exif?.lens || '',
      p.mediaType === 'VIDEO' ? 'video' : 'photo',
      resolvePhotoPrivacy(p),
      dateText,
    ]
      .join(' ')
      .toLowerCase();
    return q.split(/\s+/).every(tok => haystack.includes(tok));
  });
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDurationSec(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatCaptureTimestamp(photo: Pick<Photo, 'takenAt' | 'timestamp'>, now = Date.now()): string {
  const ms = effectivePhotoDate(photo);
  const d = new Date(ms);
  const day = formatDayHeading(ms, now);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${day} · ${time}`;
}

/** Extract place groups from a list of active photos for the Search / Places view. */
export function buildPlaceGroups(photos: Photo[]): Array<{ place: string; count: number; cover: Photo }> {
  const map = new Map<string, { count: number; cover: Photo }>();
  for (const p of photos) {
    const label = p.placeLabel?.trim() || (p.gps ? `${p.gps.lat.toFixed(2)}°, ${p.gps.lng.toFixed(2)}°` : '');
    if (!label) continue;
    const prev = map.get(label);
    if (!prev) map.set(label, { count: 1, cover: p });
    else prev.count += 1;
  }
  return [...map.entries()]
    .map(([place, v]) => ({ place, count: v.count, cover: v.cover }))
    .sort((a, b) => b.count - a.count);
}

/** Download one photo directly, or bundle multiple photos into a ZIP via fflate. */
export async function downloadPhotosBundle(photos: Photo[], archiveName = 'plajah-photos.zip'): Promise<void> {
  if (photos.length === 0) return;

  const triggerSave = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  if (photos.length === 1) {
    const p = photos[0];
    const src = p.originalUrl || p.url;
    try {
      const res = await fetch(src);
      const blob = await res.blob();
      const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || (p.mediaType === 'VIDEO' ? 'mp4' : 'jpg');
      const base = (p.title || p.id).replace(/[^a-z0-9_\-. ]/gi, '_').slice(0, 60);
      triggerSave(blob, `${base}.${ext}`);
      return;
    } catch {
      window.open(src, '_blank', 'noopener');
      return;
    }
  }

  const { zipSync } = await import('fflate');
  const entries: Record<string, Uint8Array> = {};
  const used = new Set<string>();

  await Promise.all(
    photos.map(async (p, idx) => {
      try {
        const res = await fetch(p.originalUrl || p.url);
        if (!res.ok) return;
        const buf = new Uint8Array(await res.arrayBuffer());
        const ct = res.headers.get('content-type') || '';
        const ext = ct.split('/')[1]?.split(';')[0]?.replace('jpeg', 'jpg') || (p.mediaType === 'VIDEO' ? 'mp4' : 'jpg');
        const stem = (p.title || `photo_${idx + 1}`).replace(/[^a-z0-9_\- ]/gi, '_').trim().slice(0, 48) || `photo_${idx + 1}`;
        let name = `${stem}.${ext}`;
        let n = 2;
        while (used.has(name)) {
          name = `${stem}_${n++}.${ext}`;
        }
        used.add(name);
        entries[name] = buf;
      } catch {
        /* skip failed file so the rest of the bundle still downloads */
      }
    }),
  );

  if (Object.keys(entries).length === 0) return;
  const zipped = zipSync(entries, { level: 0 });
  triggerSave(new Blob([zipped], { type: 'application/zip' }), archiveName);
}

/** Share one or more photos via native Web Share API (files if supported, else links), falling back to clipboard. */
export async function sharePhotos(photos: Photo[]): Promise<'shared' | 'copied' | 'cancelled'> {
  if (photos.length === 0) return 'cancelled';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://plajah.com';
  const urls = photos.map(p => p.url);
  const title = photos.length === 1 ? (photos[0].title || 'Photo on Plajah') : `${photos.length} photos from Plajah`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      // Try sharing files directly on mobile / Capacitor when <= 6 items and supported
      if (photos.length <= 6 && typeof navigator.canShare === 'function') {
        const fetched = await Promise.all(
          photos.map(async (p, i) => {
            try {
              const res = await fetch(p.url);
              const blob = await res.blob();
              const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
              return new File([blob], `${(p.title || `photo_${i + 1}`).replace(/[^a-z0-9_\-]/gi, '_')}.${ext}`, {
                type: blob.type || 'image/jpeg',
              });
            } catch {
              return null;
            }
          }),
        );
        const files = fetched.filter(Boolean) as File[];
        if (files.length && navigator.canShare({ files })) {
          await navigator.share({ title, files });
          return 'shared';
        }
      }
      await navigator.share({ title, text: title, url: urls[0] || origin });
      return 'shared';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'cancelled';
    }
  }

  try {
    await navigator.clipboard?.writeText(urls.join('\n'));
    return 'copied';
  } catch {
    return 'cancelled';
  }
}
