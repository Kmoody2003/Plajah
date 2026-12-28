/**
 * attachLiveHls — play a Mux LIVE stream (Reello Live audience leg) into an existing <video>, so the
 * viewer keeps its lens overlay / emote layer / tap handlers bound to the same element it used for
 * the P2P stream. hls.js with low-latency tuning; native HLS on Safari/iOS.
 *
 * `source` is a Mux playback id, or a full https HLS URL (Plajah's own origin via Bunny).
 * Returns a detach function. `onFatal` fires when playback can't continue (caller falls back to P2P).
 */
export function liveHlsUrl(source: string): string {
  return /^https?:\/\//.test(source) ? source : `https://stream.mux.com/${source}.m3u8`;
}

export function attachLiveHls(video: HTMLVideoElement, source: string, onFatal?: () => void): () => void {
  const url = liveHlsUrl(source);
  // Plajah's own origin (Livewire → Bunny) serves standard 2 s fMP4 segments, NOT Mux LL-HLS. Sitting
  // 2 segments (~4 s) behind the edge with LL tuning stalled on every slow mobile segment = choppy.
  // Give the CDN path a real buffer: ~3 segments behind, catch up only past ~8.
  const ownOrigin = /^https?:\/\//.test(source);
  let hls: any = null;
  let disposed = false;
  video.srcObject = null;
  const play = () => video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });

  (async () => {
    try {
      const { default: Hls } = await import('hls.js');
      if (disposed) return;
      if (Hls.isSupported()) {
        hls = new Hls(ownOrigin ? {
          lowLatencyMode: false,
          liveSyncDurationCount: 3,          // ~6 s behind the edge: room to ride out a slow mobile segment
          liveMaxLatencyDurationCount: 8,    // catch up (gently) only if we drift past ~16 s
          maxLiveSyncPlaybackRate: 1.1,
          maxBufferLength: 20,
          backBufferLength: 10,              // phones: keep memory low
          capLevelToPlayerSize: true,
          manifestLoadingMaxRetry: 10,
          levelLoadingMaxRetry: 10,
          fragLoadingMaxRetry: 8,
          manifestLoadingRetryDelay: 1000,
        } : {
          lowLatencyMode: true,
          liveSyncDurationCount: 2,          // sit ~2 segments behind the live edge
          liveMaxLatencyDurationCount: 6,    // catch up if we drift further than that
          maxLiveSyncPlaybackRate: 1.2,
          backBufferLength: 30,
          manifestLoadingMaxRetry: 8,
          levelLoadingMaxRetry: 8,
        });
        hls.loadSource(url);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, play);
        let recovered = 0;
        // A healthy stretch resets the recovery budget, so a long live survives several bad patches
        // on a phone network instead of giving up after the 4th blip of the whole session.
        hls.on(Hls.Events.FRAG_BUFFERED, () => { recovered = 0; });
        hls.on(Hls.Events.ERROR, (_: any, data: any) => {
          if (!data?.fatal) return;
          if (recovered++ < 4) {
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) { setTimeout(() => hls?.startLoad(), 1500); return; }
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); return; }
          }
          onFatal?.();
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        // Native HLS (iOS): surface load failures too, so the caller can fall back and retry later.
        video.addEventListener('error', () => { if (!disposed) onFatal?.(); }, { once: true });
        video.src = url;
        play();
      } else {
        onFatal?.();
      }
    } catch { onFatal?.(); }
  })();

  return () => {
    disposed = true;
    try { hls?.destroy(); } catch { /* */ }
    hls = null;
    if (video.src) { video.removeAttribute('src'); video.load(); }
  };
}
