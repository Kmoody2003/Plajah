// services/drive/sendEngine.ts — the fast upload engine behind Plajah Send.
//
// Why it is fast:
//   • one shared pool of parallel uploads across every part of every file (8 at once on a
//     computer, 4 on a phone), so a fast line is filled and small files don't wait behind big ones;
//   • signed links are fetched ahead in batches and re-signed on expiry, so workers never stall;
//   • each part retries with backoff, waits for the network to come back when offline, and
//     the finished parts are remembered so a reload picks up where it left off;
//   • progress is measured in bytes as they leave (XHR upload events), giving live speed + time left.
// Pure apart from the injected `put` / `sign` / `store` — tests drive it with fakes.

export interface SendPlanFile {
  fileId: string;
  size: number;
  mode: 'single' | 'multipart';
  partSize?: number;
  parts?: number;
}

export interface SignedPart { partNumber: number; url: string; headers?: Record<string, string> }

export interface SendStats {
  sentBytes: number;
  totalBytes: number;
  /** Smoothed upload speed, bytes per second. */
  bytesPerSec: number;
  /** Seconds left at the current speed (null until there is a speed). */
  etaSec: number | null;
  filesDone: number;
  filesTotal: number;
  /** Uploads in flight right now. */
  active: number;
  /** True while waiting for the network to come back. */
  waitingForNetwork: boolean;
}

export interface SendEngineDeps {
  /** PUT one body; report bytes as they go; resolve with the ETag ('' for single uploads is fine). */
  put: (part: SignedPart, body: Blob, onBytes: (loaded: number) => void, signal: AbortSignal) => Promise<string>;
  /** Signed links for parts of one file (single files: part 1). */
  sign: (fileId: string, partNumbers: number[]) => Promise<SignedPart[]>;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Resolves when the device is back online (browser `online` event). */
  waitOnline?: (signal: AbortSignal) => Promise<void>;
  isOnline?: () => boolean;
}

export interface SendRunOptions {
  files: SendPlanFile[];
  bodies: Blob[];
  /** Already-finished parts from a previous run: fileId → partNumber → etag. */
  done?: Record<string, Record<number, string>>;
  concurrency?: number;
  /** Prefetched links (begin response): fileId → part. */
  presigned?: Record<string, SignedPart>;
  onStats?: (s: SendStats) => void;
  /** Called after every finished part, for resume bookkeeping. */
  onPartDone?: (fileId: string, partNumber: number, etag: string) => void;
  signal?: AbortSignal;
  maxRetries?: number;
}

export const SIGN_BATCH = 100;
/** A link this close to expiry is re-signed before use (links last 15–60 min). */
const RETRY_BACKOFF_MS = [1000, 2000, 4000, 8000, 15000, 30000];

export class SendAbortError extends Error { constructor() { super('Send cancelled.'); } }

export function defaultConcurrency(nav?: { userAgent?: string; hardwareConcurrency?: number; connection?: { saveData?: boolean } }): number {
  if (!nav) return 8;
  if (nav.connection?.saveData) return 2;
  if (/Android|iPhone|iPad|Mobile/i.test(nav.userAgent || '')) return 4;
  return 8;
}

interface Job { file: SendPlanFile; idx: number; partNumber: number; start: number; end: number }

export function buildJobs(files: SendPlanFile[], done: Record<string, Record<number, string>> = {}): Job[] {
  const jobs: Job[] = [];
  files.forEach((file, idx) => {
    const fin = done[file.fileId] || {};
    if (file.mode === 'single') {
      if (!fin[1]) jobs.push({ file, idx, partNumber: 1, start: 0, end: file.size });
      return;
    }
    const partSize = file.partSize || file.size;
    const parts = file.parts || Math.ceil(file.size / partSize);
    for (let n = 1; n <= parts; n++) {
      if (fin[n]) continue;
      const start = (n - 1) * partSize;
      jobs.push({ file, idx, partNumber: n, start, end: Math.min(file.size, start + partSize) });
    }
  });
  return jobs;
}

/** Exponential-ish moving average of speed over roughly the last few seconds. */
export class SpeedMeter {
  private last: { t: number; bytes: number } | null = null;
  rate = 0;
  constructor(private halfLifeMs = 3000) {}
  sample(t: number, bytes: number): number {
    if (!this.last) { this.last = { t, bytes }; return this.rate; }
    const dt = t - this.last.t;
    if (dt < 250) return this.rate;
    const inst = Math.max(0, bytes - this.last.bytes) / (dt / 1000);
    const a = 1 - Math.pow(0.5, dt / this.halfLifeMs);
    this.rate = this.rate === 0 ? inst : this.rate + a * (inst - this.rate);
    this.last = { t, bytes };
    return this.rate;
  }
}

const abortable = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(new SendAbortError());
  const t = setTimeout(() => { signal.removeEventListener('abort', on); resolve(); }, ms);
  const on = () => { clearTimeout(t); reject(new SendAbortError()); };
  signal.addEventListener('abort', on, { once: true });
});

/**
 * Upload every remaining part. Resolves with the ETags per multipart file
 * (fileId → [{partNumber, etag}] sorted), ready for the complete call.
 */
export async function runSend(opts: SendRunOptions, deps: SendEngineDeps): Promise<Record<string, Array<{ partNumber: number; etag: string }>>> {
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? abortable;
  const isOnline = deps.isOnline ?? (() => true);
  const signal = opts.signal ?? new AbortController().signal;
  const maxRetries = opts.maxRetries ?? RETRY_BACKOFF_MS.length;
  const done: Record<string, Record<number, string>> = {};
  for (const f of opts.files) done[f.fileId] = { ...(opts.done?.[f.fileId] || {}) };

  const jobs = buildJobs(opts.files, done);
  const totalBytes = opts.files.reduce((t, f) => t + f.size, 0);
  let doneBytes = totalBytes - jobs.reduce((t, j) => t + (j.end - j.start), 0);
  const inflight = new Map<Job, number>();
  const remainingParts = new Map<string, number>();
  for (const j of jobs) remainingParts.set(j.file.fileId, (remainingParts.get(j.file.fileId) || 0) + 1);
  let filesDone = opts.files.length - remainingParts.size;
  let waitingForNetwork = false;
  const meter = new SpeedMeter();

  // Link cache: fileId → partNumber → link; batches signed once, shared by workers.
  const links = new Map<string, Map<number, SignedPart>>();
  const pending = new Map<string, Promise<void>>();
  for (const [fileId, p] of Object.entries(opts.presigned || {})) {
    links.set(fileId, new Map([[p.partNumber, p]]));
  }
  async function linkFor(job: Job): Promise<SignedPart> {
    const id = job.file.fileId;
    const have = links.get(id)?.get(job.partNumber);
    if (have) return have;
    const batchStart = Math.floor((job.partNumber - 1) / SIGN_BATCH) * SIGN_BATCH + 1;
    const key = `${id}:${batchStart}`;
    if (!pending.has(key)) {
      const parts = job.file.mode === 'single' ? 1 : (job.file.parts || 1);
      const want: number[] = [];
      for (let n = batchStart; n < batchStart + SIGN_BATCH && n <= parts; n++) if (!done[id][n]) want.push(n);
      if (!want.includes(job.partNumber)) want.push(job.partNumber);
      pending.set(key, deps.sign(id, want).then(signed => {
        const m = links.get(id) ?? new Map<number, SignedPart>();
        for (const s of signed) m.set(s.partNumber, s);
        links.set(id, m);
      }).finally(() => pending.delete(key)));
    }
    await pending.get(key);
    const got = links.get(id)?.get(job.partNumber);
    if (!got) throw new Error('Storage did not sign this part.');
    return got;
  }
  const dropLink = (job: Job) => links.get(job.file.fileId)?.delete(job.partNumber);

  const emit = () => {
    const sent = doneBytes + [...inflight.values()].reduce((a, b) => a + b, 0);
    const rate = meter.sample(now(), sent);
    opts.onStats?.({
      sentBytes: Math.min(totalBytes, sent), totalBytes, bytesPerSec: rate,
      etaSec: rate > 0 ? Math.max(0, (totalBytes - sent) / rate) : null,
      filesDone, filesTotal: opts.files.length, active: inflight.size, waitingForNetwork,
    });
  };

  async function runJob(job: Job) {
    const body = opts.bodies[job.idx].slice(job.start, job.end);
    for (let attempt = 0; ; attempt++) {
      if (signal.aborted) throw new SendAbortError();
      if (!isOnline() && deps.waitOnline) {
        waitingForNetwork = true; emit();
        await deps.waitOnline(signal);
        waitingForNetwork = false;
      }
      inflight.set(job, 0);
      try {
        const link = await linkFor(job);
        if (signal.aborted) throw new SendAbortError();
        const etag = await deps.put(link, body, loaded => { inflight.set(job, loaded); emit(); }, signal);
        if (job.file.mode === 'multipart' && !etag) throw new Error('Storage did not return an ETag.');
        inflight.delete(job);
        done[job.file.fileId][job.partNumber] = etag || 'single';
        doneBytes += job.end - job.start;
        const left = (remainingParts.get(job.file.fileId) || 1) - 1;
        remainingParts.set(job.file.fileId, left);
        if (left === 0) filesDone++;
        opts.onPartDone?.(job.file.fileId, job.partNumber, etag || 'single');
        emit();
        return;
      } catch (e: any) {
        inflight.delete(job);
        if (signal.aborted || e instanceof SendAbortError) throw new SendAbortError();
        // An expired or refused link is re-signed on the next try.
        dropLink(job);
        if (attempt >= maxRetries) throw new Error(`Upload stopped after ${attempt + 1} tries: ${e?.message || e}`);
        emit();
        await sleep(RETRY_BACKOFF_MS[Math.min(attempt, RETRY_BACKOFF_MS.length - 1)], signal);
      }
    }
  }

  // Shared pool: N workers pull the next job until none are left.
  let next = 0;
  let failure: unknown = null;
  const worker = async () => {
    while (!failure && next < jobs.length) {
      const job = jobs[next++];
      try { await runJob(job); } catch (e) { failure = failure ?? e; }
    }
  };
  emit();
  const n = Math.max(1, Math.min(opts.concurrency ?? 8, jobs.length || 1));
  await Promise.all(Array.from({ length: n }, worker));
  if (failure) throw failure;
  emit();

  const out: Record<string, Array<{ partNumber: number; etag: string }>> = {};
  for (const f of opts.files) {
    if (f.mode !== 'multipart') continue;
    out[f.fileId] = Object.entries(done[f.fileId]).map(([n, etag]) => ({ partNumber: Number(n), etag })).sort((a, b) => a.partNumber - b.partNumber);
  }
  return out;
}

// ── Resume bookkeeping (localStorage in the browser; any Storage-like in tests) ──────────────

export interface ResumeRecord {
  transferId: string;
  shareExpiresAt: number;
  savedAt: number;
  /** name|size|lastModified per file, in order — the same picks resume the same send. */
  sig: string[];
  /** Hash of title/message/days/password/maxDownloads so a changed form starts fresh. */
  optsKey: string;
  files: SendPlanFile[];
  done: Record<string, Record<number, string>>;
}

export const RESUME_KEY = 'plajah.send.resume.v1';
/** Links and multipart uploads stay valid long after this, but a day-old half-send is stale. */
export const RESUME_MAX_AGE_MS = 24 * 3600_000;

export const fileSig = (f: { name: string; size: number; lastModified?: number }) => `${f.name}|${f.size}|${f.lastModified ?? 0}`;

type KV = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

export function loadResume(store: KV | null, sig: string[], optsKey: string, now: number): ResumeRecord | null {
  if (!store) return null;
  try {
    const r = JSON.parse(store.getItem(RESUME_KEY) || 'null') as ResumeRecord | null;
    if (!r || r.optsKey !== optsKey || r.sig.length !== sig.length || r.sig.some((s, i) => s !== sig[i])) return null;
    if (now - r.savedAt > RESUME_MAX_AGE_MS || now > r.shareExpiresAt) return null;
    return r;
  } catch { return null; }
}

export function saveResume(store: KV | null, r: ResumeRecord | null) {
  if (!store) return;
  try { r ? store.setItem(RESUME_KEY, JSON.stringify(r)) : store.removeItem(RESUME_KEY); } catch { /* storage full or blocked: resume is a bonus */ }
}

export function formatRate(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '—';
  const mbps = (bps * 8) / 1e6;
  if (mbps >= 1000) return `${(mbps / 1000).toFixed(1)} Gbps`;
  return `${mbps >= 100 ? Math.round(mbps) : mbps.toFixed(1)} Mbps`;
}

export function formatEta(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return 'working out time left…';
  if (sec < 5) return 'almost done';
  if (sec < 60) return `${Math.round(sec)} s left`;
  if (sec < 3600) return `${Math.round(sec / 60)} min left`;
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return `${h} h ${m} min left`;
}
