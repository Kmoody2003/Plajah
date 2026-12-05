// What the trainer screens need from the outside world. The lab swaps this for a made-up one.
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../backendService';
import { reportContent, type ReportReason } from '../contentSafetyService';
import type { PublicTrainer, TrainerDraft, TrainerProfile } from './profile';

export type MyTrainer = {
  profile: Omit<TrainerProfile, 'identity'> & { identity: { status: TrainerProfile['identity']['status']; checkedName?: string; note?: string } };
  missing: string[];
};

export interface TrainerApi {
  watchSignedIn(cb: (signedIn: boolean) => void): () => void;
  list(): Promise<PublicTrainer[]>;
  mine(): Promise<MyTrainer>;
  save(body: { draft: TrainerDraft; agree?: boolean; publish?: boolean }): Promise<MyTrainer>;
  startCheck(): Promise<{ url: string }>;
  erase(): Promise<void>;
  report(trainer: PublicTrainer, reason: ReportReason): Promise<{ duplicate: boolean }>;
}

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`/api/trainers${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error && res.status !== 404 ? data.error : 'Trainer profiles are not open yet.');
  return data as T;
}

export const trainerApi: TrainerApi = {
  watchSignedIn: cb => onAuthStateChanged(auth, u => cb(!!u && !u.isAnonymous)),
  list: async () => (await call<{ trainers: PublicTrainer[] }>('/')).trainers,
  mine: () => call<MyTrainer>('/me'),
  save: body => call<MyTrainer>('/me', 'PUT', body),
  startCheck: () => call<{ url: string }>('/me/identity', 'POST'),
  erase: async () => { await call('/me', 'DELETE'); },
  report: (t, reason) => reportContent({
    contentId: `trainer-${t.uid}`, contentType: 'profile', reason, authorId: t.uid, snapshot: `${t.displayName}: ${t.headline}`,
  }),
};
