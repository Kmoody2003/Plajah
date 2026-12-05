// A user's own health records: gate, consent, save, list, export, delete. Storage is behind HealthBackend so the
// lab and tests run without Firebase (healthFirestore.ts is the real one). A finished or half-finished class is
// kept on the device until it reaches the account, so a dropped network loses nothing.
import { ageStatus, ageYears, estimatedMaxHr, parseBirthDate, type HealthSession, type RecorderState } from './healthCore';
import { CONSENT_VERSION } from './healthCopy';

export interface Consent { version: string; grantedAt: number; maxHr?: number }

export interface HealthBackend {
  profile(): Promise<{ pub: Record<string, any>; priv: Record<string, any> }>;
  /** Writes private/profile.dateOfBirth. Rules refuse to change one that is already there. */
  declareBirthDate(ms: number): Promise<void>;
  getConsent(): Promise<Consent | null>;
  setConsent(c: Consent): Promise<void>;
  deleteConsent(): Promise<void>;
  putSession(s: HealthSession): Promise<void>;
  listSessions(): Promise<HealthSession[]>;
  deleteSession(id: string): Promise<void>;
}

export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type GateState =
  | { state: 'child' | 'underage' | 'needs-birthdate' | 'unavailable' }
  | { state: 'needs-consent' | 'ready'; maxHr: number; maxHrIsOwn: boolean };

export function createHealthStore(uid: string, backend: HealthBackend, local: KeyValue, now: () => number = Date.now) {
  const PENDING = `plajahHealthPending_${uid}`;
  const DRAFT = `plajahHealthDraft_${uid}`;
  const read = <T,>(key: string, fallback: T): T => {
    try { const v = local.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; }
  };
  const write = (key: string, value: unknown) => {
    try { local.setItem(key, JSON.stringify(value)); } catch { /* a full or blocked store only costs the offline copy */ }
  };
  const pending = () => read<HealthSession[]>(PENDING, []);
  const setPending = (list: HealthSession[]) => (list.length ? write(PENDING, list) : local.removeItem(PENDING));

  // the dock and the records list show the same account, so each hears what the other changed
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((l) => l());

  async function gate(): Promise<GateState> {
    try {
      const { pub, priv } = await backend.profile();
      const age = ageStatus(pub, priv, now());
      if (age !== 'adult') return { state: age === 'unknown' ? 'needs-birthdate' : age };
      const consent = await backend.getConsent();
      const estimate = estimatedMaxHr(ageYears(pub, priv, now()) ?? 30);
      return {
        state: consent?.version === CONSENT_VERSION ? 'ready' : 'needs-consent',
        maxHr: consent?.maxHr ?? estimate,
        maxHrIsOwn: consent?.maxHr != null,
      };
    } catch {
      return { state: 'unavailable' };
    }
  }

  async function flushPending(): Promise<number> {
    for (const s of pending()) {
      try { await backend.putSession(s); } catch { break; }
      setPending(pending().filter((p) => p.id !== s.id));
    }
    return pending().length;
  }

  return {
    gate,
    flushPending,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    pendingCount: () => pending().length,

    async declareBirthDate(value: string): Promise<GateState> {
      const ms = parseBirthDate(value, now());
      if (ms === null) throw new Error('Enter your date of birth as a real date.');
      await backend.declareBirthDate(ms);
      changed();
      return gate();
    },

    async grantConsent(): Promise<void> {
      const kept = (await backend.getConsent())?.maxHr;
      await backend.setConsent({ version: CONSENT_VERSION, grantedAt: now(), ...(kept ? { maxHr: kept } : {}) });
      changed();
    },

    async setMaxHr(maxHr: number): Promise<void> {
      const consent = await backend.getConsent();
      if (!consent || !(maxHr >= 100 && maxHr <= 230)) throw new Error('Enter a maximum heart rate between 100 and 230.');
      await backend.setConsent({ ...consent, maxHr: Math.round(maxHr) });
      changed();
    },

    /** Turns health features off. Saved records stay until the user deletes them. */
    async withdrawConsent(): Promise<void> {
      await backend.deleteConsent();
      local.removeItem(PENDING);
      local.removeItem(DRAFT);
      changed();
    },

    /** 'synced' when it reached the account, 'on-device' when it is waiting here to be retried. */
    async save(session: HealthSession): Promise<'synced' | 'on-device'> {
      setPending([...pending().filter((p) => p.id !== session.id), session]);
      local.removeItem(DRAFT);
      await flushPending();
      changed();
      return pending().some((p) => p.id === session.id) ? 'on-device' : 'synced';
    },

    async list(): Promise<HealthSession[]> {
      const byId = new Map<string, HealthSession>();
      for (const s of await backend.listSessions()) byId.set(s.id, s);
      for (const s of pending()) byId.set(s.id, s);
      return [...byId.values()].sort((a, b) => b.startedAt - a.startedAt);
    },

    async remove(id: string): Promise<void> {
      await backend.deleteSession(id);
      setPending(pending().filter((p) => p.id !== id));
      changed();
    },

    /** Every record, then the consent record and the copies on this device. */
    async deleteEverything(): Promise<void> {
      for (const s of await backend.listSessions()) await backend.deleteSession(s.id);
      await backend.deleteConsent();
      local.removeItem(PENDING);
      local.removeItem(DRAFT);
      changed();
    },

    async exportJson(): Promise<string> {
      return JSON.stringify({ exportedAt: new Date(now()).toISOString(), consent: await backend.getConsent(), sessions: await this.list() }, null, 2);
    },

    keepDraft: (r: RecorderState) => write(DRAFT, r),
    readDraft: () => read<RecorderState | null>(DRAFT, null),
    discardDraft: () => local.removeItem(DRAFT),
  };
}

export type HealthStore = ReturnType<typeof createHealthStore>;

/** In-memory account for the lab and tests. Nothing leaves the page. */
export function memoryBackend(seed: { pub?: Record<string, any>; priv?: Record<string, any> } = {}) {
  const data = { pub: seed.pub ?? {}, priv: { ...(seed.priv ?? {}) }, consent: null as Consent | null, sessions: new Map<string, HealthSession>(), offline: false };
  const online = () => { if (data.offline) throw new Error('offline'); };
  const backend: HealthBackend = {
    async profile() { online(); return { pub: data.pub, priv: data.priv }; },
    async declareBirthDate(ms) { online(); if (data.priv.dateOfBirth != null) throw new Error('already set'); data.priv.dateOfBirth = ms; },
    async getConsent() { online(); return data.consent; },
    async setConsent(c) { online(); data.consent = c; },
    async deleteConsent() { online(); data.consent = null; },
    async putSession(s) { online(); data.sessions.set(s.id, structuredClone(s)); },
    async listSessions() { online(); return [...data.sessions.values()].map((s) => structuredClone(s)); },
    async deleteSession(id) { online(); data.sessions.delete(id); },
  };
  return { backend, data };
}
