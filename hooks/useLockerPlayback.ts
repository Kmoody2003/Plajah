import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc } from 'firebase/firestore';
import { onSnapshot } from '../services/safeSnapshot';
import { db, fetchLockerPlayUrl } from '../services/backendService';
import { lockerPlaybackPatch } from '../services/video/playback';

/**
 * Live playback fields for a film in the viewer's private locker; null for anything else.
 * Follows personal_videos (a locker film has no `videos` doc), so "Processing" ends by itself, and fetches the
 * signed link a private film needs. `refresh` gets a new link when one has expired; false = just tried, give up.
 */
export function useLockerPlayback(item: { id?: string; isPersonalMedia?: boolean } | null | undefined) {
  const id = item?.isPersonalMedia ? item.id || '' : '';
  const [live, setLive] = useState<{ id: string; data: Record<string, any> } | null>(null);
  const [signed, setSigned] = useState<{ guid: string; url: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const lastRefresh = useRef(0);

  useEffect(() => {
    if (!id) return;
    const unsub = onSnapshot(doc(db, 'personal_videos', id), snap => {
      if (snap.exists()) setLive({ id, data: snap.data() as Record<string, any> });
    });
    return () => unsub();
  }, [id]);

  const data = live && live.id === id ? live.data : null;
  const guid: string = data?.privateVideoId || '';
  useEffect(() => {
    if (!guid) return;
    let on = true;
    fetchLockerPlayUrl(guid).then(url => { if (on && url) setSigned({ guid, url }); }).catch(() => {});
    return () => { on = false; };
  }, [guid, attempt]);

  const signedUrl = signed && signed.guid === guid ? signed.url : '';
  const patch = useMemo(() => (id && data ? lockerPlaybackPatch(data, signedUrl) : null), [id, data, signedUrl]);
  const refresh = useCallback((): boolean => {
    if (!guid || Date.now() - lastRefresh.current < 60_000) return false;
    lastRefresh.current = Date.now();
    setAttempt(n => n + 1);
    return true;
  }, [guid]);
  return { patch, refresh };
}
