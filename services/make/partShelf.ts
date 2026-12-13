// services/make/partShelf.ts — the organised view of saved parts: what is on the shelf, grouped
// Weapons → Cosmetics → Props and by family inside each, searchable. Pure apart from the local source.
// The app's source is the cloud (partStore.cloudShelf); the lab and tests use localShelf / memoryShelf.
import { getFamily } from '../../playkit/parts/registry';
import type { PartCategory, PartRecipe } from '../../playkit/parts/types';

export interface ShelfItem {
  /** `${family}-${hash12}`: the family is readable from the id, so the list needs no per-part fetch. */
  id: string;
  name: string;
  family: string;
  category: PartCategory;
  updatedAt: number;
  thumbUrl?: string;
  /** Present when the source has it to hand (local sources); the cloud loads it on open. */
  recipe?: PartRecipe;
  starred?: boolean;
}

export interface ShelfEntry { recipe: PartRecipe; name: string; glbUrl?: string; manifestUrl?: string }

export interface ShelfSource {
  /** Where the shelf lives, said in the UI ("Your account" / "This browser only"). */
  where: string;
  list(): Promise<ShelfItem[]>;
  load(id: string): Promise<ShelfEntry | null>;
}

export const CATEGORY_LABEL: Record<PartCategory, string> = { weapon: 'Weapons', cosmetic: 'Cosmetics', prop: 'Props', building: 'Buildings' };
const ORDER: PartCategory[] = ['weapon', 'cosmetic', 'prop', 'building'];

export function familyOfId(id: string): string { return id.includes('-') ? id.slice(0, id.lastIndexOf('-')) : id; }

/** A shelf item from a part id + name; unknown families are dropped (a part from a newer build of the app). */
export function shelfItem(id: string, name: string, updatedAt: number, extra: Partial<ShelfItem> = {}): ShelfItem | null {
  const fam = getFamily(familyOfId(id));
  return fam ? { id, name, family: fam.id, category: fam.category, updatedAt, ...extra } : null;
}

export interface ShelfQuery { text?: string; category?: PartCategory | 'all'; family?: string }
export interface ShelfGroup { category: PartCategory; label: string; count: number; families: { family: string; label: string; items: ShelfItem[] }[] }

/** Filter and group: categories in a fixed order, families in registry order, newest first inside a family. */
export function groupShelf(items: ShelfItem[], q: ShelfQuery = {}): ShelfGroup[] {
  const words = (q.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const hits = items.filter(i =>
    (!q.category || q.category === 'all' || i.category === q.category) &&
    (!q.family || i.family === q.family) &&
    words.every(w => i.name.toLowerCase().includes(w) || i.family.includes(w) || (getFamily(i.family)?.label.toLowerCase().includes(w) ?? false) || CATEGORY_LABEL[i.category].toLowerCase().includes(w)));
  return ORDER.map(category => {
    const inCat = hits.filter(i => i.category === category);
    const fams = [...new Set(inCat.map(i => i.family))]
      .sort((a, b) => familyRank(a) - familyRank(b))
      .map(f => ({ family: f, label: getFamily(f)!.label, items: inCat.filter(i => i.family === f).sort((x, y) => y.updatedAt - x.updatedAt) }));
    return { category, label: CATEGORY_LABEL[category], count: inCat.length, families: fams };
  }).filter(g => g.count > 0);
}

let rank: Map<string, number> | null = null;
function familyRank(id: string): number {
  if (!rank) { rank = new Map(); ['blade', 'haft', 'bow', 'focus', 'pauldron', 'clasp', 'chest', 'lantern'].forEach((f, i) => rank!.set(f, i)); }
  return rank.get(id) ?? 99;
}

/** Counts for the filter chips: per category and per family, over everything on the shelf. */
export function shelfCounts(items: ShelfItem[]) {
  const byCat: Record<string, number> = { all: items.length };
  const byFamily: Record<string, number> = {};
  for (const i of items) { byCat[i.category] = (byCat[i.category] ?? 0) + 1; byFamily[i.family] = (byFamily[i.family] ?? 0) + 1; }
  return { byCat, byFamily };
}

/** In-memory shelf (tests). */
export function memoryShelf(seed: (ShelfItem & { recipe: PartRecipe })[] = []): ShelfSource & { put(item: ShelfItem & { recipe: PartRecipe }): void } {
  const items = new Map(seed.map(s => [s.id, s]));
  return {
    where: 'This page only',
    async list() { return [...items.values()]; },
    async load(id) { const i = items.get(id); return i ? { recipe: i.recipe, name: i.name } : null; },
    put(item) { items.set(item.id, item); },
  };
}

/** Browser-local shelf for the parts lab: saved in localStorage, labelled as this browser only. */
export function localShelf(key = 'plajah.parts.shelf'): ShelfSource & { put(item: ShelfItem & { recipe: PartRecipe }): void } {
  const read = (): (ShelfItem & { recipe: PartRecipe })[] => { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  return {
    where: 'This browser only (lab)',
    async list() { return read(); },
    async load(id) { const i = read().find(x => x.id === id); return i ? { recipe: i.recipe, name: i.name } : null; },
    put(item) { const all = read().filter(x => x.id !== item.id); all.unshift(item); try { localStorage.setItem(key, JSON.stringify(all.slice(0, 500))); } catch { /* quota */ } },
  };
}
