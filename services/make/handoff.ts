// services/make/handoff.ts — "Start a project from this" (Photos › Made): hand a Make result to Tela or Fabula.
// Fabula: the same studio:handoff + OPEN_FABULA seam Pixels, Melos Beats and Plajah 3D use (a new production
// with the result in its bin and on V1). Tela: a one-shot sessionStorage note; Tela opens a new doc and
// places the result on it.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { studioKey } from '../fabula/fabulaSync';
import { putBytes as mediaPutBytes } from '../fabula/mediaStore';
import type { MakeOutput } from './types';

const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
const TELA_KEY = 'plajah:make-handoff-tela';

export interface TelaHandoff { url: string; mime: string; title: string }

const extOf = (mime: string) => mime.includes('mp4') ? 'mp4' : mime.includes('webm') ? 'webm' : mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : mime.includes('svg') ? 'svg' : 'png';

/** New Fabula production holding the result (bin "Made" + V1), then opens Fabula on it. */
export async function startFabulaProject(o: MakeOutput, title: string): Promise<string> {
  const blob = await (await fetch(o.url)).blob();
  const mime = blob.type || o.mime;
  const isVideo = mime.startsWith('video');
  const seconds = isVideo ? (o.seconds ?? 6) : 5;
  const name = (title || 'Plajah Make').slice(0, 80);
  const assetId = rid(), prodId = rid(), editId = rid(), now = Date.now();
  await mediaPutBytes(`studio:blob:${assetId}`, blob);
  const asset = {
    id: assetId, name: `${name}.${extOf(mime)}`, type: isVideo ? 'video' : 'image', duration: seconds,
    width: o.width, height: o.height, bin: 'Made', tags: ['plajah-make'], offline: true, aiGenerated: true,
  };
  const clip = { id: rid(), trackId: 'v1', start: 0, duration: seconds, kind: 'media', assetId, label: name, srcIn: 0 };
  const prod = {
    id: prodId, title: name, type: 'film', description: 'Started from Plajah Make',
    themes: '', world: '', cast: [], mediaPool: [asset],
    defaults: { style: '', aspect: '16:9', service: 'kling', stillTarget: 'mj_magnific', format: { preset: 'hd1080', label: 'HD 1080p', w: 1920, h: 1080, fps: 24, drop: false } },
    acts: [1, 2, 3].map((n) => ({ id: rid(), number: n, title: `ACT ${['I', 'II', 'III'][n - 1]}`, scenes: [] })),
    edits: [{ id: editId, title: name, timeline: { clips: [clip], trackSettings: {} }, updatedAt: now }],
    worldCats: {}, design: {}, createdAt: now, updatedAt: now,
  };
  await idbSet(studioKey(`studio:prod:${prodId}`), prod);
  const index = ((await idbGet(studioKey('studio:index'))) as { list?: { id: string }[] } | undefined) || {};
  await idbSet(studioKey('studio:index'), { list: [{ id: prodId, title: name, type: 'film', updated: now, sceneCount: 0 }, ...(index.list || []).filter((x) => x.id !== prodId)] });
  await idbSet(studioKey('studio:handoff'), { prodId, editId });
  window.dispatchEvent(new CustomEvent('OPEN_FABULA'));
  return prodId;
}

/** Opens Tela on a new document with the result placed on it. */
export function startTelaProject(o: MakeOutput, title: string) {
  try { sessionStorage.setItem(TELA_KEY, JSON.stringify({ url: o.url, mime: o.mime, title } satisfies TelaHandoff)); } catch { /* storage blocked */ }
  window.dispatchEvent(new CustomEvent('plajah:openTela', { detail: {} }));
  // Tela already open: it takes the note now. Not open yet: it takes it on load.
  window.dispatchEvent(new CustomEvent(TELA_HANDOFF_EVENT));
}

export const TELA_HANDOFF_EVENT = 'plajah:make-handoff-tela';

/** Tela calls this once on load; returns the pending result (and clears it). */
export function takeTelaHandoff(): TelaHandoff | null {
  try {
    const raw = sessionStorage.getItem(TELA_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(TELA_KEY);
    const h = JSON.parse(raw);
    return h && typeof h.url === 'string' && typeof h.mime === 'string' ? { url: h.url, mime: h.mime, title: String(h.title || '') } : null;
  } catch { return null; }
}
