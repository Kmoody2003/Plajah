// The real backend service, except that this page can change its own copy of the schedule.
export * from '../../services/backendService?real';
import { fetchFastChannelSchedule as get } from '../../services/backendService?real';
// ?clip=<path>: every film is this file, for when the real ones cannot be reached.
const clip = new URLSearchParams(location.search).get('clip');
const stand = (s: any) => (clip ? JSON.parse(JSON.stringify(s).replace(/https:\/\/stream\.mux\.com\/[^"]+\.m3u8/g, `/film.mp4?${clip}`)) : s);
let mine: any = null; const subs = new Set<(s: any) => void>();
export const fetchFastChannelSchedule = async (id: string) => mine ?? (mine = stand(await get(id)));
export const watchFastChannelSchedule = (id: string, cb: (s: any) => void) => { subs.add(cb); fetchFastChannelSchedule(id).then((s) => subs.has(cb) && cb(s)); return () => { subs.delete(cb); }; };
(window as any).lab = { change: (p: any) => { mine = { ...mine, ...p }; subs.forEach((f) => f(mine)); }, get: () => mine };
