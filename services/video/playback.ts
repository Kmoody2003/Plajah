// services/video/playback.ts — ONE place that turns a video record into playable URLs, whichever host
// carries it. New code should call resolvePlayback() instead of building stream.mux.com URLs by hand
// (≈146 hand-built Mux URLs across 72 files today; they move here over time).
//
// Precedence: Bunny (bunnyVideoId + bunnyCdnHost) → Mux (muxPlaybackId) → plain url/videoUrl.
// Bunny records ALSO carry url = HLS playlist and thumbnailUrl, so players that only know `url`
// keep working before they adopt this resolver.

import { ownCopy } from './ownCopy';
import { bunnyHlsUrl, bunnyPreviewUrl, bunnyThumbnailUrl, isBunnyGuid } from '../bunnyStream/core';

export type VideoProvider = 'bunny' | 'mux' | 'direct';

export interface HostedVideoFields {
  bunnyVideoId?: string | null;
  bunnyCdnHost?: string | null;
  muxPlaybackId?: string | null;
  url?: string | null;
  videoUrl?: string | null;
  thumbnailUrl?: string | null;
  thumbnail?: string | null;
  coverImageUrl?: string | null;
}

export interface ResolvedPlayback {
  provider: VideoProvider;
  /** HLS playlist when the host has one; otherwise the direct file URL. */
  src: string;
  isHls: boolean;
  poster?: string;
  /** Animated hover preview where the host makes one. */
  preview?: string;
}

const MUX_ID = /^[A-Za-z0-9]{10,80}$/;
const BUNNY_HOST = /^[a-z0-9.-]+$/i;

export function resolvePlayback(v: HostedVideoFields | null | undefined): ResolvedPlayback | null {
  if (!v) return null;
  const ownPoster = v.thumbnailUrl || v.thumbnail || v.coverImageUrl || undefined;
  const b = bunnyOf(v);
  if (b) {
    return {
      provider: 'bunny', isHls: true,
      src: bunnyHlsUrl(b.host, b.guid),
      poster: ownPoster || bunnyThumbnailUrl(b.host, b.guid),
      preview: bunnyPreviewUrl(b.host, b.guid),
    };
  }
  if (v.muxPlaybackId && MUX_ID.test(v.muxPlaybackId)) {
    return {
      provider: 'mux', isHls: true,
      src: `https://stream.mux.com/${v.muxPlaybackId}.m3u8`,
      poster: ownPoster || `https://image.mux.com/${v.muxPlaybackId}/thumbnail.jpg?width=1280&time=5`,
      preview: `https://image.mux.com/${v.muxPlaybackId}/animated.webp?width=320`,
    };
  }
  const direct = v.url || v.videoUrl;
  if (direct) return { provider: 'direct', src: direct, isHls: /\.m3u8(\?|$)/i.test(direct), poster: ownPoster };
  return null;
}

function bunnyOf(v: HostedVideoFields | null | undefined): { host: string; guid: string } | null {
  if (!v) return null;
  // Mux is no longer used: a film we hold plays from our own copy, whatever its record still says.
  if (!isBunnyGuid(v.bunnyVideoId) || !v.bunnyCdnHost || !BUNNY_HOST.test(v.bunnyCdnHost)) return ownCopy.video(v);
  return { host: v.bunnyCdnHost, guid: v.bunnyVideoId };
}

/** Bunny HLS playlist when the video has a Bunny copy, else ''. For players that keep their own Mux path as fallback. */
export function bunnyStreamUrl(v: HostedVideoFields | null | undefined): string {
  const b = bunnyOf(v);
  return b ? bunnyHlsUrl(b.host, b.guid) : '';
}

/**
 * Drop-in for the old `v.muxPlaybackId ? stream.mux.com/<id>.m3u8 : v.url` pattern.
 * Bunny first, then Mux, then the doc's own url/videoUrl. Returns '' when nothing plays.
 */
export function hostedStreamUrl(v: HostedVideoFields | null | undefined): string {
  return resolvePlayback(v)?.src || '';
}

/**
 * Drop-in for `image.mux.com/<id>/thumbnail.*?<query>`: Bunny's thumbnail for Bunny videos,
 * otherwise the Mux still with the caller's size/time query, otherwise `fallback`.
 * Bunny wins over Mux so a migrated video keeps its poster if Mux stops serving.
 */
export function hostedThumbUrl(
  v: HostedVideoFields | null | undefined,
  muxQuery = 'width=640&time=5',
  fallback?: string | null,
  ext: 'jpg' | 'png' | 'webp' = 'jpg',
): string | undefined {
  const b = bunnyOf(v);
  if (b) return bunnyThumbnailUrl(b.host, b.guid);
  if (v?.muxPlaybackId && MUX_ID.test(v.muxPlaybackId)) return `https://image.mux.com/${v.muxPlaybackId}/thumbnail.${ext}?${muxQuery}`;
  return fallback || undefined;
}

/** Animated hover loop: Bunny preview.webp, else Mux animated.webp with the caller's query. */
export function hostedAnimatedUrl(v: HostedVideoFields | null | undefined, muxQuery = 'width=320'): string | undefined {
  const b = bunnyOf(v);
  if (b) return bunnyPreviewUrl(b.host, b.guid);
  if (v?.muxPlaybackId && MUX_ID.test(v.muxPlaybackId)) return `https://image.mux.com/${v.muxPlaybackId}/animated.webp?${muxQuery}`;
  return undefined;
}

/** Fields for a locker film in the PRIVATE library: its id only. No address is stored, because the only
 *  working one is a signed link the owner asks the server for at play time (hooks/useLockerPlayback). */
export function lockerDocFields(guid: string) {
  return { privateVideoId: guid, videoHost: 'bunny' as const, url: '', muxUploadId: null };
}

/** Every Bunny video a locker doc points at: finished (private or shared library) or still uploading. */
export function lockerGuids(d: { privateVideoId?: unknown; bunnyVideoId?: unknown; muxUploadId?: unknown }): string[] {
  const upload = typeof d.muxUploadId === 'string' && d.muxUploadId.startsWith('bunny:') ? d.muxUploadId.slice(6) : null;
  return [...new Set([d.privateVideoId, d.bunnyVideoId, upload].filter(isBunnyGuid))];
}

/** What a player needs, from the live locker doc plus the signed link (private films only). */
export function lockerPlaybackPatch(d: Record<string, any>, signedUrl?: string | null): Record<string, any> {
  if (d.privateVideoId) return { url: signedUrl || '', muxUploadId: null };
  return {
    url: d.url || '', muxUploadId: d.muxUploadId ?? null,
    ...(d.bunnyVideoId ? { bunnyVideoId: d.bunnyVideoId, bunnyCdnHost: d.bunnyCdnHost } : {}),
    ...(d.muxPlaybackId ? { muxPlaybackId: d.muxPlaybackId } : {}),
  };
}

/** Fields to write onto a video doc once a Bunny upload is ready (url/thumbnailUrl keep old players working). */
export function bunnyDocFields(guid: string, cdnHost: string) {
  return {
    bunnyVideoId: guid,
    bunnyCdnHost: cdnHost,
    videoHost: 'bunny' as const,
    url: bunnyHlsUrl(cdnHost, guid),
    thumbnailUrl: bunnyThumbnailUrl(cdnHost, guid),
  };
}
