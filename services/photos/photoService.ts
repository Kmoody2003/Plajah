/**
 * Plajah Photos P1 cloud persistence service (Firebase Firestore + Firebase Storage).
 * Keeps Photos P1 operations modular instead of bloating backendService.ts.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  arrayUnion,
  arrayRemove,
  increment,
} from 'firebase/firestore';
import { ref, deleteObject } from 'firebase/storage';
import { db, storage, auth } from '../firebase';
import { uploadFile, uploadImageWithDerivatives } from '../backendService';
import type { Photo, PhotoAlbum, PhotoPrivacy } from '../../types';
import type { PhotoEditRecipe } from '../photoEditingService';
import {
  makePhotoId,
  privacyToFields,
  resolvePhotoPrivacy,
} from './photoLibrary';

export interface UploadPhotoOpts {
  keepLocation?: boolean;
  onProgress?: (percent: number) => void;
}

const stripUndefined = <T extends Record<string, any>>(obj: T): T => {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
};

const storagePathFromUrl = (url: string): string | null => {
  try {
    const match = url.match(/\/o\/([^?]+)/);
    if (!match) return null;
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
};

/** Delete Firebase Storage derivatives (display, thumb, original) for a photo. Ignores already-deleted objects. */
export async function deletePhotoStorageFiles(
  photo: Pick<Photo, 'url' | 'thumbUrl' | 'originalUrl'> | null | undefined,
): Promise<void> {
  if (!photo) return;
  const paths = new Set<string>();
  for (const u of [photo.url, photo.thumbUrl, photo.originalUrl]) {
    if (!u || !u.includes('firebasestorage.googleapis.com')) continue;
    const p = storagePathFromUrl(u);
    if (p) paths.add(p);
  }
  await Promise.all(
    [...paths].map(async (storagePath) => {
      try {
        await deleteObject(ref(storage, storagePath));
      } catch (err: any) {
        if (err?.code !== 'storage/object-not-found') {
          console.warn('[photoService] storage delete failed:', storagePath, err?.message || err);
        }
      }
    }),
  );
}

/** Upload a photo or video with collision-free ID, EXIF capture date + camera info, opt-in GPS, and live progress. */
export async function uploadLibraryPhoto(
  file: File,
  metadata: Partial<Photo> = {},
  opts: UploadPhotoOpts = {},
): Promise<Photo | undefined> {
  if (!auth.currentUser) return undefined;
  const uid = auth.currentUser.uid;
  const id = makePhotoId('photo');
  const isVideo = file.type.startsWith('video/');

  let parsedExif: import('../exifService').ExifData | null = null;
  if (!isVideo) {
    try {
      const { parseExifFromFile } = await import('../exifService');
      parsedExif = await parseExifFromFile(file);
    } catch {
      /* best-effort EXIF extraction */
    }
  }

  let durationSec = metadata.durationSec;
  if (isVideo && durationSec === undefined && typeof document !== 'undefined') {
    durationSec = await readVideoDurationSec(file).catch(() => undefined);
  }

  const basePath = `users/${uid}/photos/${id}`;
  const img = isVideo
    ? null
    : await uploadImageWithDerivatives(basePath, file, opts.onProgress);
  const url = img
    ? img.display
    : await uploadFile(basePath, file, opts.onProgress);

  const privacy = resolvePhotoPrivacy(metadata);
  const { isPublic } = privacyToFields(privacy);
  const now = Date.now();
  const validLastMod =
    typeof file.lastModified === 'number' &&
    file.lastModified > 946684800000 &&
    file.lastModified <= now + 86400000
      ? file.lastModified
      : undefined;
  const takenAt = metadata.takenAt ?? parsedExif?.takenAtMs ?? validLastMod ?? now;

  const exifMeta = parsedExif
    ? stripUndefined({
        camera: parsedExif.camera,
        lens: parsedExif.lens,
        focalLength: parsedExif.focalLength,
        aperture: parsedExif.aperture,
        shutter: parsedExif.shutter,
        iso: parsedExif.iso,
        dimensions: parsedExif.dimensions,
        dateTaken: parsedExif.dateTaken,
      })
    : undefined;

  const newPhoto: Photo = stripUndefined({
    id,
    url,
    thumbUrl: img?.thumb,
    originalUrl: img && img.original !== url ? img.original : undefined,
    width: img?.width,
    height: img?.height,
    ownerId: uid,
    timestamp: now,
    takenAt,
    privacy,
    isPublic,
    isGalleryEligible: metadata.isGalleryEligible ?? false,
    mediaType: isVideo ? 'VIDEO' : 'PHOTO',
    durationSec,
    fileSize: file.size || undefined,
    title: metadata.title || '',
    description: metadata.description || '',
    placeLabel: metadata.placeLabel,
    gps: opts.keepLocation && parsedExif?.gps ? parsedExif.gps : metadata.gps,
    exif: exifMeta && Object.keys(exifMeta).length ? exifMeta : undefined,
    tags: metadata.tags,
    likesCount: 0,
    favorites: [],
  }) as Photo;

  await setDoc(doc(db, 'photos', id), newPhoto);
  return newPhoto;
}

function readVideoDurationSec(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    const objUrl = URL.createObjectURL(file);
    const done = (val?: number) => {
      URL.revokeObjectURL(objUrl);
      resolve(val);
    };
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? Math.round(video.duration) : undefined);
    video.onerror = () => done(undefined);
    video.src = objUrl;
  });
}

/** Fetch all user photos (active + recently deleted so the trash tab works seamlessly). */
export async function fetchLibraryPhotos(uid: string): Promise<Photo[]> {
  try {
    const q = query(collection(db, 'photos'), where('ownerId', '==', uid), orderBy('timestamp', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...(d.data() as Photo) }));
  } catch {
    const q = query(collection(db, 'photos'), where('ownerId', '==', uid));
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...(d.data() as Photo) }))
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }
}

export async function fetchUserPhotoAlbums(uid: string): Promise<PhotoAlbum[]> {
  const q = query(collection(db, 'photo_albums'), where('ownerId', '==', uid));
  const snap = await getDocs(q);
  return snap.docs
    .map(d => ({ id: d.id, ...(d.data() as PhotoAlbum) }))
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

export async function createLibraryAlbum(album: Partial<PhotoAlbum>): Promise<PhotoAlbum | undefined> {
  if (!auth.currentUser) return undefined;
  const id = makePhotoId('album');
  const privacy = album.privacy || (album.isPublic ? 'PUBLIC' : 'PRIVATE');
  const newAlbum: PhotoAlbum = stripUndefined({
    id,
    ownerId: auth.currentUser.uid,
    title: (album.title || 'Untitled Album').trim() || 'Untitled Album',
    description: album.description || '',
    photoIds: album.photoIds || [],
    isPublic: privacy === 'PUBLIC',
    privacy,
    coverPhotoId: album.coverPhotoId || album.photoIds?.[0],
    timestamp: Date.now(),
    order: album.order || [],
  }) as PhotoAlbum;
  await setDoc(doc(db, 'photo_albums', id), newAlbum);
  return newAlbum;
}

export async function updateLibraryAlbum(albumId: string, updates: Partial<PhotoAlbum>): Promise<void> {
  const payload: Record<string, unknown> = { ...updates };
  if (updates.privacy !== undefined) payload.isPublic = updates.privacy === 'PUBLIC';
  await updateDoc(doc(db, 'photo_albums', albumId), stripUndefined(payload));
}

export async function deleteLibraryAlbum(albumId: string): Promise<void> {
  await deleteDoc(doc(db, 'photo_albums', albumId));
}

export async function addPhotosToLibraryAlbum(albumId: string, photoIds: string[]): Promise<void> {
  if (!albumId || photoIds.length === 0) return;
  await updateDoc(doc(db, 'photo_albums', albumId), {
    photoIds: arrayUnion(...photoIds),
  });
}

export async function removePhotosFromLibraryAlbum(albumId: string, photoIds: string[]): Promise<void> {
  if (!albumId || photoIds.length === 0) return;
  await updateDoc(doc(db, 'photo_albums', albumId), {
    photoIds: arrayRemove(...photoIds),
  });
}

/** Soft-delete photos into 30-day Recently Deleted. Immediately revokes public visibility. */
export async function movePhotosToTrash(photoIds: string[]): Promise<number> {
  const deletedAt = Date.now();
  await Promise.all(
    photoIds.map(id =>
      updateDoc(doc(db, 'photos', id), {
        deletedAt,
        isPublic: false,
        privacy: 'PRIVATE',
      }),
    ),
  );
  return deletedAt;
}

export async function restorePhotosFromTrash(photoIds: string[]): Promise<void> {
  await Promise.all(
    photoIds.map(id => updateDoc(doc(db, 'photos', id), { deletedAt: null })),
  );
}

/** Permanently remove photo documents AND their Firebase Storage files (display / thumb / original). */
export async function permanentlyDeletePhotos(photoIds: string[], knownPhotos: Photo[] = []): Promise<void> {
  const byId = new Map(knownPhotos.map(p => [p.id, p]));
  await Promise.all(
    photoIds.map(async (id) => {
      let target: Pick<Photo, 'url' | 'thumbUrl' | 'originalUrl'> | undefined = byId.get(id);
      if (!target) {
        const snap = await getDoc(doc(db, 'photos', id));
        if (snap.exists()) target = snap.data() as Photo;
      }
      await deleteDoc(doc(db, 'photos', id));
      await deletePhotoStorageFiles(target);
    }),
  );
}

export async function updatePhotosPrivacy(photoIds: string[], privacy: PhotoPrivacy): Promise<void> {
  const fields = privacyToFields(privacy);
  await Promise.all(
    photoIds.map(id => updateDoc(doc(db, 'photos', id), fields)),
  );
}

export async function setPhotosFavorited(photoIds: string[], favorite: boolean): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || photoIds.length === 0) return;
  await Promise.all(
    photoIds.map(id =>
      updateDoc(doc(db, 'photos', id), {
        favorites: favorite ? arrayUnion(uid) : arrayRemove(uid),
        likesCount: increment(favorite ? 1 : -1),
      }),
    ),
  );
}

export async function updatePhotoDetails(
  photoId: string,
  updates: Partial<Pick<Photo, 'title' | 'description' | 'placeLabel' | 'privacy' | 'isPublic' | 'tags' | 'editRecipe'>>,
): Promise<void> {
  const payload: Record<string, unknown> = { ...updates };
  if (updates.privacy !== undefined) payload.isPublic = updates.privacy === 'PUBLIC';
  await updateDoc(doc(db, 'photos', photoId), stripUndefined(payload));
}

export async function savePhotoEditRecipe(photoId: string, recipe: PhotoEditRecipe | null): Promise<void> {
  await updateDoc(doc(db, 'photos', photoId), { editRecipe: recipe });
}
