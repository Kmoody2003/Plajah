import { SPECIES } from './species';
import type { Catch } from './fishingGame';
import type { Habitat } from './species';

// The life layer's Journal, fishing pages: what you have discovered, every species caught (how many, the biggest, where), and the record book.
// Kept as plain JSON so it can sit in localStorage now and sync to the player's cloud save later.

export interface SpeciesRecord { count: number; bestKg: number; bestCm: number; first: number; habitats: Habitat[] }
export interface JournalData { v: 1; discovered: string[]; species: Record<string, SpeciesRecord>; total: number; credits: number; spots: Habitat[] }
export interface JournalStore { load(): string | null; save(s: string): void }

export class Journal {
  data: JournalData;
  constructor(private store: JournalStore) {
    let d: JournalData | null = null;
    try { const raw = store.load(); if (raw) d = JSON.parse(raw) as JournalData; } catch { d = null; }
    this.data = d && d.v === 1 ? d : { v: 1, discovered: [], species: {}, total: 0, credits: 0, spots: [] };
  }
  private save(): void { try { this.store.save(JSON.stringify(this.data)); } catch { /* storage full or blocked */ } }

  /** true the first time something is found */
  discover(key: string): boolean {
    if (this.data.discovered.includes(key)) return false;
    this.data.discovered.push(key); this.save(); return true;
  }
  isDiscovered(key: string): boolean { return this.data.discovered.includes(key); }
  /** true the first time you fish a kind of water */
  visit(h: Habitat): boolean {
    if (this.data.spots.includes(h)) return false;
    this.data.spots.push(h); this.save(); return true;
  }

  /** log a catch: returns whether it is a new species and whether it beats your record */
  log(c: Catch): { newSpecies: boolean; record: boolean } {
    const r = this.data.species[c.species];
    const newSpecies = !r;
    const record = !!r && c.kg > r.bestKg;
    const rec = r ?? { count: 0, bestKg: 0, bestCm: 0, first: c.at, habitats: [] };
    rec.count++; if (c.kg > rec.bestKg) { rec.bestKg = c.kg; rec.bestCm = c.cm; }
    if (!rec.habitats.includes(c.habitat)) rec.habitats.push(c.habitat);
    this.data.species[c.species] = rec;
    this.data.total++; this.data.credits += c.credits;
    this.save();
    return { newSpecies, record };
  }

  /** the species pages in order, with the ones not caught yet as unknowns */
  pages(): { id: string; name: string; caught: SpeciesRecord | null; note: string }[] {
    return SPECIES.map((s) => { const r = this.data.species[s.id] ?? null; return { id: s.id, name: r ? s.name : '???', caught: r, note: r ? s.note : 'Not caught yet.' }; });
  }
  get caughtSpecies(): number { return Object.keys(this.data.species).length; }
}
