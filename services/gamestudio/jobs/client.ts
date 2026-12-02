// Browser side of Studio jobs: list kinds, start a job, watch it live, stop it. Watching reads the
// Server-Sent Events stream with fetch (EventSource can't send the sign-in token).

import type { JobEvent, JobRecord } from './queue';
import type { InputSpec, JobRoom } from './kinds';

export interface JobKindInfo { id: string; title: string; blurb: string; room: JobRoom; gpu: boolean; inputs: (Omit<InputSpec, 'options'> & { options?: string[] })[] }
export type GetToken = () => Promise<string | null>;

const BASE = '/api/gamestudio/jobs';

async function call<T>(getToken: GetToken, url: string, init: RequestInit = {}, fetchImpl: typeof fetch = fetch): Promise<T> {
  const token = await getToken();
  if (!token) throw new Error('Sign in to run Studio jobs.');
  const r = await fetchImpl(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? (Array.isArray(j.errors) ? j.errors.join(' ') : `Request failed (${r.status})`)), { errors: j.errors as string[] | undefined, status: r.status });
  return j as T;
}

export const listJobKinds = (getToken: GetToken, f?: typeof fetch) => call<{ kinds: JobKindInfo[] }>(getToken, `${BASE}/kinds`, {}, f).then(r => r.kinds);
export const listJobs = (getToken: GetToken, f?: typeof fetch) => call<{ jobs: JobRecord[] }>(getToken, BASE, {}, f).then(r => r.jobs);
export const startJob = (getToken: GetToken, kind: string, inputs: Record<string, unknown>, f?: typeof fetch) =>
  call<{ job: JobRecord }>(getToken, BASE, { method: 'POST', body: JSON.stringify({ kind, inputs }) }, f).then(r => r.job);
export const cancelJob = (getToken: GetToken, id: string, f?: typeof fetch) => call<{ ok: true }>(getToken, `${BASE}/${id}/cancel`, { method: 'POST' }, f);

/** Pure: split an SSE byte stream into events. Exported for tests. */
export function parseSse(buffer: string): { events: JobEvent[]; rest: string } {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? '';
  const events: JobEvent[] = [];
  for (const b of blocks) {
    const data = b.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
    if (!data) continue;
    try { events.push(JSON.parse(data)); } catch { /* not ours */ }
  }
  return { events, rest };
}

/** Watch one job until it finishes or `stop()` is called. */
export function watchJob(getToken: GetToken, id: string, onEvent: (e: JobEvent) => void, fetchImpl: typeof fetch = fetch): { stop: () => void } {
  const ctl = new AbortController();
  (async () => {
    const token = await getToken();
    if (!token) return;
    const r = await fetchImpl(`${BASE}/${id}/events`, { headers: { Authorization: `Bearer ${token}` }, signal: ctl.signal });
    if (!r.ok || !r.body) return;
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const out = parseSse(buf + dec.decode(value, { stream: true }));
      buf = out.rest;
      out.events.forEach(onEvent);
    }
  })().catch(() => { /* stopped or offline */ });
  return { stop: () => ctl.abort() };
}

/** Pure: apply an event to a job record (the drawer keeps a live copy). */
export function applyJobEvent(j: JobRecord | undefined, e: JobEvent): JobRecord | undefined {
  if (e.type === 'snapshot') return e.job;
  if (!j || e.id !== j.id) return j;
  if (e.type === 'log') return { ...j, log: [...j.log.slice(-399), e.line] };
  if (e.type === 'progress') return { ...j, progress: e.progress };
  if (e.job) return { ...e.job, log: j.log.length > e.job.log.length ? j.log : e.job.log };
  return { ...j, status: e.status, exitCode: e.exitCode, error: e.error };
}
