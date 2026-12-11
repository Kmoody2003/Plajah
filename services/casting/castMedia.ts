/**
 * castMedia — what to hand a cast target, and which on-page element is playing it.
 *
 * Every cast path needs one of two things:
 *   • a URL the TV can fetch itself (Google Cast, a Plajah TV receiver), or
 *   • the <audio>/<video> element that is playing right now (AirPlay, Remote Playback),
 *     because those route the element's own stream to the TV.
 *
 * The player used to hand the hub `track.audioUrl || track.fileUrl`, neither of which exists
 * (tracks keep their stream in `url`), so Google Cast was sent the web page URL and played
 * nothing. Here the URL comes from the media props first and the live element's currentSrc
 * second, and it is made absolute, because a TV cannot resolve "/media/x.mp3".
 */

export interface CastMediaInput {
  title: string;
  artist?: string;
  albumTitle?: string;
  imageUrl?: string;
  contentUrl?: string;
  mediaType?: 'audio' | 'video';
}

export interface ResolvedCastMedia {
  url: string;
  contentType: string;
  title: string;
  artist?: string;
  album?: string;
  imageUrl?: string;
  mediaType: 'audio' | 'video';
  startTime: number;
  live: boolean;
}

/** A URL a device on the LAN or the internet can fetch (not blob:, data:, or the page itself). */
export function isFetchableUrl(u?: string | null): u is string {
  if (!u) return false;
  if (/^(blob|data|mediastream|about):/i.test(u)) return false;
  try {
    const abs = new URL(u, window.location.href);
    if (!/^https?:$/.test(abs.protocol)) return false;
    // The page URL itself is not media (the old fallback cast the web page).
    if (abs.href.split('#')[0] === window.location.href.split('#')[0]) return false;
    return true;
  } catch { return false; }
}

export function absoluteUrl(u: string): string {
  try { return new URL(u, window.location.href).href; } catch { return u; }
}

export function guessContentType(url: string, mediaType: 'audio' | 'video'): string {
  const path = (() => { try { return new URL(url, window.location.href).pathname.toLowerCase(); } catch { return url.toLowerCase(); } })();
  if (path.endsWith('.m3u8') || /stream\.mux\.com/.test(url)) return 'application/x-mpegurl';
  if (path.endsWith('.mpd')) return 'application/dash+xml';
  if (path.endsWith('.mp4') || path.endsWith('.m4v')) return 'video/mp4';
  if (path.endsWith('.webm')) return mediaType === 'audio' ? 'audio/webm' : 'video/webm';
  if (path.endsWith('.mov')) return 'video/mp4';
  if (path.endsWith('.flac')) return 'audio/flac';
  if (path.endsWith('.m4a') || path.endsWith('.aac')) return 'audio/mp4';
  if (path.endsWith('.ogg') || path.endsWith('.opus')) return 'audio/ogg';
  if (path.endsWith('.wav')) return 'audio/wav';
  if (path.endsWith('.mp3')) return 'audio/mpeg';
  return mediaType === 'video' ? 'video/mp4' : 'audio/mpeg';
}

/**
 * The media element that is playing (or last loaded) on this page. Prefers a playing <video>
 * when the content is video, then any playing element, then the global player's audio element.
 */
export function findPlayingMediaElement(prefer: 'audio' | 'video' = 'audio'): HTMLMediaElement | null {
  if (typeof document === 'undefined') return null;
  const all = Array.from(document.querySelectorAll('video, audio')) as HTMLMediaElement[];
  const global = document.getElementById('__plajah_audio__') as HTMLMediaElement | null;
  if (global && !all.includes(global)) all.push(global);
  const hasSrc = (m: HTMLMediaElement) => !!(m.currentSrc || m.src || (m as any).srcObject);
  const playing = all.filter(m => !m.paused && hasSrc(m));
  const pick =
    playing.find(m => m.tagName.toLowerCase() === prefer) ||
    playing[0] ||
    (prefer === 'video' ? all.find(m => m.tagName === 'VIDEO' && hasSrc(m)) : null) ||
    (global && hasSrc(global) ? global : null) ||
    all.find(hasSrc) ||
    null;
  return pick;
}

/** Resolve what to cast. Returns null when nothing castable is loaded. */
export function resolveCastMedia(media: CastMediaInput): ResolvedCastMedia | null {
  const mediaType = media.mediaType || 'audio';
  const el = findPlayingMediaElement(mediaType);
  let url: string | null = isFetchableUrl(media.contentUrl) ? absoluteUrl(media.contentUrl) : null;
  if (!url && el && isFetchableUrl(el.currentSrc || el.src)) url = absoluteUrl(el.currentSrc || el.src);
  if (!url) return null;
  const duration = el?.duration;
  const live = duration === Infinity;
  return {
    url,
    contentType: guessContentType(url, mediaType),
    title: media.title || 'Plajah',
    artist: media.artist,
    album: media.albumTitle,
    imageUrl: media.imageUrl && isFetchableUrl(media.imageUrl) ? absoluteUrl(media.imageUrl) : undefined,
    mediaType,
    startTime: el && Number.isFinite(el.currentTime) ? el.currentTime : 0,
    live,
  };
}

// ── Browser abilities ─────────────────────────────────────────────────────────

/** Safari (macOS / iOS / iPadOS): the AirPlay picker on a media element. */
export function supportsAirPlay(): boolean {
  return typeof window !== 'undefined' && 'WebKitPlaybackTargetAvailabilityEvent' in window;
}

/**
 * W3C Remote Playback (Chrome on Android → Cast / nearby TVs; Safari → AirPlay). On Safari it is
 * the same AirPlay sheet, so the hub shows only the AirPlay entry there.
 */
export function supportsRemotePlayback(): boolean {
  if (typeof window === 'undefined' || supportsAirPlay()) return false;
  return typeof HTMLMediaElement !== 'undefined' && 'remote' in HTMLMediaElement.prototype;
}

/** Chromium only: the Cast sender SDK defines window.chrome. */
export function isChromiumBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /Chrome|CriOS|Edg\//.test(ua) && !/Firefox|FxiOS/.test(ua) && !/iPhone|iPad|iPod/.test(ua);
}
