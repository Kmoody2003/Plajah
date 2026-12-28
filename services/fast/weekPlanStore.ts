// Where a channel's rules, draft and history of airings live: users/{uid}/prefs/weekPlan, readable by the owner only.
// The schedule itself is public; what a station paid for a film, and what it plans next month, are not.
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { Video } from '../../types';
import { exactDurationSec } from '../mediaTimebase';
import { hostedStreamUrl } from '../video/playback';
import type { PlannerMemory, PlannerStore } from '../../components/broadcast/WeekPlanner';
import type { Film } from './weekPlan';

/** Kept as text: it is read as a whole, and the database neither indexes nor counts its insides. */
const MOST = 900_000;
export function weekPlanStore(uid: string): PlannerStore {
  const ref = doc(db, 'users', uid, 'prefs', 'weekPlan'); const here = `plajah.weekPlan.${uid}`; let loaded = false;
  return {
    load: async () => {
      const s = await getDoc(ref); loaded = true; const far = s.exists() ? (JSON.parse(s.data().plan || 'null') as PlannerMemory | null) : null;
      // A draft too big for the database is still on this computer.
      try { const near = JSON.parse(localStorage.getItem(here) || 'null'); if (near && far && near.at > (s.data()?.at || 0)) return { ...far, draft: near.draft }; } catch { /* no copy here */ }
      return far;
    },
    save: async (m) => {
      if (!loaded) throw new Error('The plan was never read, so it is not written over.');
      const plan = JSON.stringify(m), at = Date.now();
      if (new TextEncoder().encode(plan).length <= MOST) { await setDoc(ref, { plan, at }); localStorage.removeItem(here); return; }
      localStorage.setItem(here, JSON.stringify({ draft: m.draft, at })); await setDoc(ref, { plan: JSON.stringify({ ...m, draft: undefined }), at: at - 1 });
    },
  };
}

const KIND: Record<string, string> = { MUSIC_VIDEO: 'music video', TV_EPISODE: 'series', TRAILER: 'trailer', SHORT_FILM: 'short', DOCUMENTARY: 'documentary' };
/** The channel's videos as the planner knows them. What can only play inside somebody else's page cannot air. */
export function filmsFrom(videos: Video[]): Film[] {
  return videos.flatMap((v) => {
    const url = hostedStreamUrl(v as any); if (!url) return []; const sec = Math.round(exactDurationSec(v as any));
    const tags = [v.genre, v.category && KIND[v.category], ...(v.tags ?? []).slice(0, 4)].filter((t): t is string => !!t).map((t) => t.toLowerCase());
    return [{ id: v.id, title: v.title || 'Untitled', sec: sec > 1 ? sec : 1800, url, thumb: v.thumbnailUrl || v.coverImageUrl, tags: [...new Set(tags)], replay: !!(v as any).isLiveRecording, ...(sec > 1 ? {} : { unsure: true }) }];
  });
}
