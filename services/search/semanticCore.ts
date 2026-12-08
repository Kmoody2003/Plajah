// Universal search, the parts that need no model: what goes in the index from each public catalog,
// and how a query's meaning score and its word matches combine into one ranking.
// The server (services/search/semanticIndex.ts) embeds `text` with bge-small and calls rank().

export type SearchType = 'MUSIC' | 'PODCAST' | 'BOOK' | 'MOVIE' | 'TV' | 'VIDEO' | 'ARTICLE' | 'GAME' | 'WORLD' | 'APP' | 'ORG';

export interface SearchDoc {
  /** `${type}:${id}` */
  key: string;
  type: SearchType;
  id: string;
  title: string;
  subtitle?: string;
  thumbnail?: string;
  /** What the meaning is read from: title first, then the descriptive fields. */
  text: string;
}

export interface SearchHit {
  type: SearchType;
  id: string;
  title: string;
  subtitle?: string;
  thumbnail?: string;
  /** 0..1, higher is closer. */
  score: number;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown) => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()).map(x => (x as string).trim()) : []);
/** Long descriptions add noise and cost; the opening says what a thing is. */
const clip = (s: string, n = 400) => (s.length > n ? s.slice(0, n) : s);
const join = (...parts: Array<string | string[]>) => parts.flat().map(str).filter(Boolean).join('. ');

export function albumSearchType(a: Record<string, any>): SearchType {
  const sub = str(a.subType).toUpperCase();
  if (a.type === 'BOOK' || ['NOVEL', 'GRAPHIC_NOVEL'].includes(sub)) return 'BOOK';
  if (sub === 'PODCAST') return 'PODCAST';
  if (['MOVIE', 'SHORT FILM', 'SHORT_FILM'].includes(sub)) return 'MOVIE';
  if (['TV_SERIES', 'TV SERIES'].includes(sub)) return 'TV';
  return 'MUSIC';
}

/** Same gates as the public shelves (backendService.fetchAllPublicAlbums). */
export function albumIsPublic(a: Record<string, any>, now = Date.now()): boolean {
  if (a.isPrivate || a.isDraft) return false;
  if (a.visibility === 'unlisted' || a.unlisted === true || a.isUnlisted === true) return false;
  if (a.isScheduled && a.releaseDate && a.releaseDate > now) return false;
  return true;
}

const doc = (type: SearchType, id: string, title: string, subtitle: string | undefined, thumbnail: string | undefined, text: string): SearchDoc | null => {
  if (!id || !title) return null;
  return { key: `${type}:${id}`, type, id, title, subtitle: subtitle || undefined, thumbnail: thumbnail || undefined, text: clip(text, 600) };
};

export type CatalogName = 'albums' | 'videos' | 'articles' | 'games' | 'worlds' | 'web_apps' | 'organizations';

/** One Firestore row → one index entry, or null when it should not be findable. */
export function toSearchDoc(catalog: CatalogName, id: string, d: Record<string, any>, now = Date.now()): SearchDoc | null {
  switch (catalog) {
    case 'albums': {
      if (!albumIsPublic(d, now)) return null;
      const tracks = Array.isArray(d.tracks) ? d.tracks.slice(0, 12).map((t: any) => str(t?.title)).filter(Boolean) : [];
      return doc(albumSearchType(d), id, str(d.title), str(d.artist) || str(d.genre), str(d.coverImage) || str(d.coverUrl),
        join(d.title, d.artist, d.genre, list(d.tags), clip(str(d.description)), tracks));
    }
    case 'videos': {
      if (d.isPrivate || d.isDraft || d.visibility === 'unlisted') return null;
      if (d.releaseDate && typeof d.releaseDate === 'number' && d.releaseDate > now) return null;
      const cat = str(d.category).toUpperCase();
      return doc(cat === 'MOVIE' ? 'MOVIE' : cat === 'TV_EPISODE' ? 'TV' : 'VIDEO', id, str(d.title), str(d.artist) || str(d.genre), str(d.thumbnailUrl),
        join(d.title, d.artist, d.genre, list(d.tags), clip(str(d.description))));
    }
    case 'articles':
      if (d.isPublic !== true) return null;
      return doc('ARTICLE', id, str(d.title), str(d.authorName), str(d.coverImage), join(d.title, d.subtitle, d.category, list(d.tags), clip(str(d.excerpt) || str(d.summary))));
    case 'games':
      if (d.isPrivate || d.isDraft) return null;
      return doc('GAME', id, str(d.title), 'Game', str(d.thumbnailUrl), join(d.title, d.genre, list(d.tags), clip(str(d.description))));
    case 'worlds':
      if (d.status !== 'PUBLISHED') return null;
      return doc('WORLD', id, str(d.name), str(d.worldType), str(d.coverImage), join(d.name, d.worldType, clip(str(d.description))));
    case 'web_apps':
      if (d.isGlobalArchive !== true) return null;
      return doc('APP', id, str(d.title), str(d.category), str(d.thumbnailUrl), join(d.title, d.category, clip(str(d.description))));
    case 'organizations': {
      if (d.isPublic !== true) return null;
      const where = [str(d.city), str(d.state)].filter(Boolean).join(', ');
      const kind = str(d.orgType).replace(/_/g, ' ').toLowerCase();
      return doc('ORG', id, str(d.name), [kind, where].filter(Boolean).join(' · '), str(d.logoUrl) || str(d.avatarUrl),
        join(d.name, kind, str(d.denomination), where, clip(str(d.mission) || str(d.description) || str(d.tagline))));
    }
  }
}

/** Word match on the title and text, 0..1: whole-title match > title starts with > contains > all words somewhere. */
export function wordScore(d: Pick<SearchDoc, 'title' | 'text'>, query: string): number {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return 0;
  const title = d.title.toLowerCase();
  if (title === q) return 1;
  if (title.startsWith(q)) return 0.8;
  if (title.includes(q)) return 0.65;
  const text = d.text.toLowerCase();
  if (text.includes(q)) return 0.45;
  const words = q.split(' ').filter(w => w.length > 1);
  return words.length > 1 && words.every(w => text.includes(w)) ? 0.35 : 0;
}

export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/**
 * bge cosine scores for unrelated text sit around 0.40–0.55 and for close meaning 0.60+, so meaning
 * is mapped from that band onto 0..1. A word match adds on top, so an exact title still wins.
 */
export const MEANING_FLOOR = 0.52;
export const MEANING_FULL = 0.78;

export function blend(cosine: number | null, words: number): number {
  const meaning = cosine == null ? 0 : Math.max(0, Math.min(1, (cosine - MEANING_FLOOR) / (MEANING_FULL - MEANING_FLOOR)));
  return Math.min(1, meaning * 0.75 + words * 0.5);
}

/**
 * Rank the index for one query. `queryVec` is null while the model is still loading: then it is a
 * word search. Weak tail results are cut relative to the best one, and no type takes more than
 * `perType` places so a big catalog (songs) never buries the rest.
 */
export function rank(docs: SearchDoc[], vectors: Map<string, Float32Array>, query: string, queryVec: Float32Array | null, opts: { limit?: number; perType?: number; types?: SearchType[] } = {}): SearchHit[] {
  const limit = opts.limit ?? 24;
  const perType = opts.perType ?? 6;
  const allow = opts.types?.length ? new Set(opts.types) : null;
  const scored: SearchHit[] = [];
  for (const d of docs) {
    if (allow && !allow.has(d.type)) continue;
    const v = queryVec ? vectors.get(d.key) : undefined;
    const s = blend(v && queryVec ? dot(queryVec, v) : null, wordScore(d, query));
    if (s > 0.12) scored.push({ type: d.type, id: d.id, title: d.title, subtitle: d.subtitle, thumbnail: d.thumbnail, score: Math.round(s * 1000) / 1000 });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0]?.score ?? 0;
  const counts = new Map<SearchType, number>();
  const out: SearchHit[] = [];
  for (const h of scored) {
    if (h.score < top * 0.45) break;
    const c = counts.get(h.type) || 0;
    if (c >= perType) continue;
    counts.set(h.type, c + 1);
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}

/** Cheap change check, so a refresh only re-embeds entries whose text changed. */
export function textHash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
