import test from 'node:test';
import assert from 'node:assert/strict';
import type { Photo, PhotoAlbum } from '../types';
import {
  buildDateScrubberEntries,
  buildPlaceGroups,
  daysRemainingInTrash,
  effectivePhotoDate,
  filterLibraryPhotos,
  formatDayHeading,
  groupPhotosByTimeline,
  makePhotoId,
  privacyToFields,
  RECENTLY_DELETED_TTL_MS,
  resolvePhotoPrivacy,
  splitActiveAndDeleted,
} from '../services/photos/photoLibrary';
import { parseExifDateMs } from '../services/exifService';

const NOW = new Date(2026, 11, 8, 18, 0, 0).getTime(); // Tue Dec 8, 2026 6:00 PM

const mkPhoto = (overrides: Partial<Photo> & { id: string }): Photo => ({
  url: `https://example.com/${overrides.id}.jpg`,
  ownerId: 'u1',
  timestamp: NOW,
  isPublic: false,
  ...overrides,
});

test('makePhotoId generates unique IDs even in tight synchronous batches', () => {
  const ids = new Set<string>();
  for (let i = 0; i < 500; i++) ids.add(makePhotoId('photo'));
  assert.equal(ids.size, 500);
  assert.ok([...ids][0].startsWith('photo_'));
  assert.ok(makePhotoId('album').startsWith('album_'));
});

test('parseExifDateMs and effectivePhotoDate prefer EXIF takenAt over upload timestamp', () => {
  const parsed = parseExifDateMs('2025:07:04 19:30:15');
  assert.ok(parsed !== undefined);
  const d = new Date(parsed!);
  assert.equal(d.getFullYear(), 2025);
  assert.equal(d.getMonth(), 6);
  assert.equal(d.getDate(), 4);

  const p = mkPhoto({ id: 'p1', timestamp: NOW, takenAt: parsed });
  assert.equal(effectivePhotoDate(p), parsed);
  assert.equal(effectivePhotoDate(mkPhoto({ id: 'p2', timestamp: NOW - 5000 })), NOW - 5000);
});

test('privacy helpers keep legacy isPublic synchronized with granular privacy', () => {
  assert.equal(resolvePhotoPrivacy({ isPublic: true }), 'PUBLIC');
  assert.equal(resolvePhotoPrivacy({ isPublic: false }), 'PRIVATE');
  assert.equal(resolvePhotoPrivacy({ isPublic: false, privacy: 'FRIENDS' }), 'FRIENDS');
  assert.equal(resolvePhotoPrivacy({ isPublic: false, privacy: 'ALBUM_MEMBERS' }), 'ALBUM_MEMBERS');

  assert.deepEqual(privacyToFields('PUBLIC'), { privacy: 'PUBLIC', isPublic: true });
  assert.deepEqual(privacyToFields('FRIENDS'), { privacy: 'FRIENDS', isPublic: false });
  assert.deepEqual(privacyToFields('PRIVATE'), { privacy: 'PRIVATE', isPublic: false });
});

test('Recently Deleted splits active, restorable (<30d), and expired (>=30d) photos', () => {
  const active = mkPhoto({ id: 'a1', timestamp: NOW - 1000 });
  const trashed5d = mkPhoto({ id: 't1', deletedAt: NOW - 5 * 86400000 });
  const expired31d = mkPhoto({ id: 'e1', deletedAt: NOW - (RECENTLY_DELETED_TTL_MS + 86400000) });

  const split = splitActiveAndDeleted([active, trashed5d, expired31d], NOW);
  assert.deepEqual(split.active.map(p => p.id), ['a1']);
  assert.deepEqual(split.deleted.map(p => p.id), ['t1']);
  assert.deepEqual(split.expired.map(p => p.id), ['e1']);
  assert.equal(daysRemainingInTrash(trashed5d, NOW), 25);
});

test('groupPhotosByTimeline groups by Days, Months, Years, and All with place summaries & scrubber', () => {
  const today = mkPhoto({ id: 'today', takenAt: new Date(2026, 11, 8, 15, 0).getTime(), placeLabel: 'Belle Isle, Detroit' });
  const yesterday = mkPhoto({ id: 'yest', takenAt: new Date(2026, 11, 7, 12, 0).getTime(), placeLabel: 'Eastern Market' });
  const nov = mkPhoto({ id: 'nov', takenAt: new Date(2026, 10, 26, 14, 0).getTime(), placeLabel: 'Southfield' });
  const lastYear = mkPhoto({ id: 'y2025', takenAt: new Date(2025, 6, 12, 10, 0).getTime() });

  const byDays = groupPhotosByTimeline([lastYear, nov, today, yesterday], 'days', NOW);
  assert.equal(byDays.length, 4);
  assert.equal(byDays[0].label, 'Today');
  assert.match(byDays[0].placeSummary, /Belle Isle, Detroit/);
  assert.equal(byDays[1].label, 'Yesterday');
  assert.equal(formatDayHeading(today.takenAt!, NOW), 'Today');

  const byMonths = groupPhotosByTimeline([lastYear, nov, today, yesterday], 'months', NOW);
  assert.equal(byMonths.length, 3);
  assert.equal(byMonths[0].label, 'December 2026');
  assert.equal(byMonths[0].photos.length, 2);

  const byYears = groupPhotosByTimeline([lastYear, nov, today, yesterday], 'years', NOW);
  assert.equal(byYears.length, 2);
  assert.equal(byYears[0].label, '2026');
  assert.equal(byYears[1].label, '2025');

  const scrubber = buildDateScrubberEntries(byDays, NOW);
  assert.deepEqual(scrubber.map(s => s.label), ['Dec', 'Nov', '2025']);
});

test('filterLibraryPhotos handles Favorites, Videos, Albums, Deleted, and text/EXIF/place search', () => {
  const photos: Photo[] = [
    mkPhoto({ id: 'p1', title: 'Sunset River', placeLabel: 'Belle Isle', favorites: ['u1'], exif: { camera: 'Pixel 9 Pro' } }),
    mkPhoto({ id: 'p2', title: 'Clip', mediaType: 'VIDEO', durationSec: 24 }),
    mkPhoto({ id: 'p3', title: 'Trashed Shot', deletedAt: NOW - 1000 }),
  ];
  const album: PhotoAlbum = {
    id: 'alb1',
    ownerId: 'u1',
    title: 'Detroit',
    photoIds: ['p1'],
    isPublic: false,
    timestamp: NOW,
  };

  assert.deepEqual(filterLibraryPhotos(photos, { bucket: 'all', uid: 'u1', now: NOW }).map(p => p.id), ['p1', 'p2']);
  assert.deepEqual(filterLibraryPhotos(photos, { bucket: 'favorites', uid: 'u1', now: NOW }).map(p => p.id), ['p1']);
  assert.deepEqual(filterLibraryPhotos(photos, { bucket: 'videos', uid: 'u1', now: NOW }).map(p => p.id), ['p2']);
  assert.deepEqual(filterLibraryPhotos(photos, { bucket: 'deleted', uid: 'u1', now: NOW }).map(p => p.id), ['p3']);
  assert.deepEqual(filterLibraryPhotos(photos, { bucket: 'all', album, uid: 'u1', now: NOW }).map(p => p.id), ['p1']);
  assert.deepEqual(filterLibraryPhotos(photos, { bucket: 'all', query: 'pixel belle', uid: 'u1', now: NOW }).map(p => p.id), ['p1']);

  const places = buildPlaceGroups(photos.slice(0, 2));
  assert.equal(places.length, 1);
  assert.equal(places[0].place, 'Belle Isle');
});
