// useHlsAttach — play an .m3u8 source in a <video>/<audio> element.
//
// Plajah Files previews server files the browser can't decode (MPEG-2, MXF, AVI, WMA…) as a live HLS stream
// the Windows app transcodes while it reads the file off the server. WebView2 has no native HLS, so hls.js
// drives the element. Returns the `src` to put on the element: undefined while hls.js owns it.

import { useEffect, type MutableRefObject } from 'react';
import Hls from 'hls.js';

export function isHlsUrl(src: string | undefined): boolean {
  return !!src && (/\.m3u8(\?|$)/i.test(src) || /[?&]f=index\.m3u8/i.test(src));
}

export function useHlsAttach(
  mediaRef: MutableRefObject<HTMLVideoElement | HTMLAudioElement | null>,
  src: string | undefined,
): string | undefined {
  const hls = isHlsUrl(src);
  useEffect(() => {
    const el = mediaRef.current;
    if (!hls || !src || !el) return;
    if (el.canPlayType('application/vnd.apple.mpegurl')) {
      el.src = src;
      return;
    }
    if (!Hls.isSupported()) return;
    const player = new Hls({
      // A live "event" playlist that grows as the server file is read: start at the beginning, not the live edge.
      startPosition: 0,
      liveDurationInfinity: true,
      lowLatencyMode: false,
      maxBufferLength: 30,
    });
    player.loadSource(src);
    player.attachMedia(el);
    player.on(Hls.Events.MANIFEST_PARSED, () => {
      void el.play().catch(() => { /* autoplay can be refused; the transport still works */ });
    });
    player.on(Hls.Events.ERROR, (_e, data) => {
      if (!data.fatal) return;
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) player.startLoad();
      else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) player.recoverMediaError();
      else player.destroy();
    });
    return () => player.destroy();
  }, [hls, src, mediaRef]);
  return hls ? undefined : src;
}
