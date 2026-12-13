// aceMusicFlash — ACE Music v1 Flash on the user's OWN machine.
//
// Flash (ACE-Music/ACE-Music-V1-Flash, released 2026-12-11) ships as its own app: `acemusic` runs a
// local HTTP service at http://127.0.0.1:23765 (the next free port up to 23784 when busy) with no
// login. It is NOT the ACE-Step 1.5 `/release_task` protocol (aceStepProtocol.ts): a song is a
// session — POST /api/sessions, poll /api/sessions/{id}/events?since=N, then GET …/wav.
//
// Chora talks to it straight from the browser, like localAceStep.ts: nothing is uploaded, no
// platform compute. Plajah does not redistribute the weights here — the user installs ACE's own
// app — so the Community License's distribution terms (§3) don't apply to this path. The GUI
// attribution it asks for ("ACE Music" linked to acemusic.ai on the create screen) is shown by the
// modal. Commercial use of outputs is allowed (§4.1); the licence's AUP forbids imitating a real,
// identifiable singer without consent.

import { normalizeLocalEngineUrl } from './localAceStep';

export const ACE_FLASH_DEFAULT_URL = 'http://127.0.0.1:23765';
export const ACE_FLASH_PORTS = Array.from({ length: 20 }, (_, i) => 23765 + i);
export const ACE_FLASH_ATTRIBUTION_URL = 'https://acemusic.ai';
export const ACE_FLASH_INSTALL_URL = 'https://github.com/ACE-Music/ACE-Music-V1-Flash';
export const ACE_FLASH_MAX_SECONDS = 600;
const KEY = 'plajah:aceFlashUrl';

// ── Getting ACE Music ────────────────────────────────────────────────
// Plajah never hosts the program or its weights. When someone wants Flash we
// send them to the official GitHub release; ACE's own setup then fetches the
// model weights (~13 GB) from Hugging Face. So we redistribute nothing.
const RELEASES_API = 'https://api.github.com/repos/ACE-Music/ACE-Music-V1-Flash/releases/latest';
const RELEASE_DOWNLOADS = 'https://github.com/ACE-Music/ACE-Music-V1-Flash/releases/download/';
export const ACE_FLASH_RELEASES_URL = 'https://github.com/ACE-Music/ACE-Music-V1-Flash/releases/latest';

export type FlashPlatform = 'windows' | 'mac' | 'linux' | 'other';
export type FlashInstaller = { platform: FlashPlatform; url: string; name?: string; version?: string; bytes?: number; sha256?: string };

export function flashPlatform(nav: { userAgent?: string; platform?: string } = typeof navigator === 'undefined' ? {} : navigator): FlashPlatform {
  const s = `${nav.platform || ''} ${nav.userAgent || ''}`;
  if (/iphone|ipad|android/i.test(s)) return 'other';
  if (/win/i.test(s)) return 'windows';
  if (/mac/i.test(s)) return 'mac';
  if (/linux|x11/i.test(s)) return 'linux';
  return 'other';
}

/** The one-line install from ACE's README (installs the program and its models). */
export function flashInstallCommand(p: FlashPlatform): string | null {
  if (p === 'windows') return 'irm https://github.com/ACE-Music/ACE-Music-V1-Flash/releases/latest/download/install.ps1 | iex';
  if (p === 'mac' || p === 'linux') return 'curl -fsSL https://github.com/ACE-Music/ACE-Music-V1-Flash/releases/latest/download/install.sh | sh';
  return null;
}

const INSTALLER_PATTERNS: Record<FlashPlatform, RegExp | null> = {
  windows: /_x64-setup\.exe$/i, mac: /aarch64\.dmg$/i, linux: /\.AppImage$/i, other: null,
};

/** Picks this platform's installer from a GitHub release (pure; only official download URLs). */
export function pickFlashInstaller(release: any, p: FlashPlatform): FlashInstaller | null {
  const re = INSTALLER_PATTERNS[p];
  if (!re || !Array.isArray(release?.assets)) return null;
  const a = release.assets.find((x: any) => re.test(String(x?.name || '')) && String(x?.browser_download_url || '').startsWith(RELEASE_DOWNLOADS));
  if (!a) return null;
  const digest = /^sha256:([0-9a-f]{64})$/i.exec(String(a.digest || ''))?.[1];
  return {
    platform: p, url: a.browser_download_url, name: a.name, bytes: Number(a.size) || undefined, sha256: digest,
    version: typeof release.tag_name === 'string' ? release.tag_name.replace(/^v/, '') : undefined,
  };
}

/** Looks up the newest official installer; falls back to the releases page. */
export async function findFlashInstaller(p: FlashPlatform = flashPlatform(), fetchImpl: typeof fetch = fetch): Promise<FlashInstaller> {
  try {
    const r = await fetchImpl(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(6000) });
    if (r.ok) { const hit = pickFlashInstaller(await r.json(), p); if (hit) return hit; }
  } catch { /* offline or rate limited */ }
  return { platform: p, url: ACE_FLASH_RELEASES_URL };
}
const MAX_AUDIO_BYTES = 250_000_000; // 10 min of 48 kHz stereo 16-bit WAV is ~115 MB

export type FlashReadiness = 'ready' | 'warming' | 'cold' | 'failed' | 'unknown';
export interface FlashStatus { url: string; version: string; readiness: FlashReadiness; busy: boolean; precision?: string; device?: string }

export interface FlashRequest {
  caption: string;
  lyrics?: string;
  /** Seconds. Omit to let the model decide. */
  duration?: number;
  /** Negative / omitted = the service draws one and reports it. */
  seed?: number;
  bpm?: number;
  /** "A minor", "B♭ major". */
  keyscale?: string;
  /** Beats per bar. */
  timesignature?: number;
  /** Write an ABC score first (lets the song follow a plan; costs a little time). */
  abc?: boolean;
}

/** The POST /api/sessions body. Pure: only fields the person set are sent, so the model plans the rest. */
export function buildFlashSessionBody(req: FlashRequest): Record<string, unknown> {
  const caption = req.caption.trim();
  if (!caption) throw new Error('Describe the song first — style, instruments, mood, voice.');
  const body: Record<string, unknown> = { caption: caption.slice(0, 2000), streaming: false };
  const lyrics = req.lyrics?.trim();
  if (lyrics) body.lyrics = lyrics.slice(0, 8000);
  if (req.duration != null && Number.isFinite(req.duration)) body.duration = Math.min(ACE_FLASH_MAX_SECONDS, Math.max(1, Math.round(req.duration)));
  if (req.seed != null && Number.isFinite(req.seed) && req.seed >= 0) body.seed = Math.floor(req.seed);
  if (req.bpm != null && Number.isFinite(req.bpm) && req.bpm >= 30 && req.bpm <= 300) body.bpm = Math.round(req.bpm);
  const key = req.keyscale?.trim();
  if (key) body.keyscale = key.replace(/b(?=\s)/, '♭').replace(/#(?=\s)/, '♯');
  if (req.timesignature != null && Number.isInteger(req.timesignature) && req.timesignature >= 1 && req.timesignature <= 12) body.timesignature = req.timesignature;
  if (req.abc) body.abc = true;
  return body;
}

export function getAceFlashUrl(): string {
  try { return normalizeLocalEngineUrl(localStorage.getItem(KEY) || '') || ACE_FLASH_DEFAULT_URL; } catch { return ACE_FLASH_DEFAULT_URL; }
}
export function setAceFlashUrl(raw: string): string {
  const url = normalizeLocalEngineUrl(raw);
  if (!url) throw new Error('Use the address of ACE Music on this computer or your local network, like http://127.0.0.1:23765.');
  try { localStorage.setItem(KEY, url); } catch { /* convenience only */ }
  return url;
}

function readiness(v: unknown): FlashReadiness {
  return v === 'ready' || v === 'warming' || v === 'cold' || v === 'failed' ? v : 'unknown';
}

/** Is ACE Music answering at this address? Checks /api/identity says it's acemusic — a port can be
 *  held by something else. Short timeout: asked whenever the modal opens. */
export async function probeAceFlash(baseUrl: string, fetchImpl: typeof fetch = fetch, timeoutMs = 1200): Promise<FlashStatus | null> {
  try {
    const id = await fetchImpl(new URL('/api/identity', baseUrl), { signal: AbortSignal.timeout(timeoutMs) });
    if (!id.ok) return null;
    const who = await id.json();
    if (who?.service !== 'acemusic') return null;
    let info: any = {};
    try { const r = await fetchImpl(new URL('/api/info', baseUrl), { signal: AbortSignal.timeout(timeoutMs) }); if (r.ok) info = await r.json(); } catch { /* identity alone is enough */ }
    return {
      url: new URL(baseUrl).origin, version: String(who.version || ''), readiness: readiness(info.readiness), busy: !!info.busy,
      precision: typeof info.flash_precision === 'string' ? info.flash_precision : undefined,
      device: typeof info.audio_device === 'string' ? info.audio_device : undefined,
    };
  } catch { return null; }
}

/** Find ACE Music: the saved address first, then its port range on this computer (the service
 *  moves up a port when 23765 is taken). */
export async function findAceFlash(fetchImpl: typeof fetch = fetch): Promise<FlashStatus | null> {
  const saved = getAceFlashUrl();
  const first = await probeAceFlash(saved, fetchImpl);
  if (first) return first;
  const tries = ACE_FLASH_PORTS.map(p => `http://127.0.0.1:${p}`).filter(u => u !== saved);
  const found = await Promise.all(tries.map(u => probeAceFlash(u, fetchImpl, 800)));
  const hit = found.find(Boolean) || null;
  if (hit) { try { localStorage.setItem(KEY, hit.url); } catch { /* ignore */ } }
  return hit;
}

/** Ask a cold service to load its models (it was started for a profile but hasn't loaded yet). */
export async function wakeAceFlash(baseUrl: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await fetchImpl(new URL('/api/model/wake', baseUrl), { method: 'POST' }).catch(() => undefined);
}

export interface FlashTake { sessionId: string; audio: Blob; seconds: number; seed?: number; metadata?: Record<string, unknown> }
type Progress = (text: string, fraction?: number) => void;

const DONE = new Set(['complete', 'stopped', 'failed', 'paused']);

/** One pass over an events reply. Pure, so the polling loop is testable. */
export function readFlashEvents(reply: any, since: number): { since: number; status: string; error?: string; seconds?: number; seed?: number; metadata?: Record<string, unknown>; stage?: string } {
  const events: any[] = Array.isArray(reply?.events) ? reply.events : [];
  let next = since, error: string | undefined, seconds: number | undefined, seed: number | undefined, metadata: Record<string, unknown> | undefined, stage: string | undefined;
  for (const e of events) {
    if (typeof e?.seq === 'number' && e.seq + 1 > next) next = e.seq + 1;
    switch (e?.event) {
      case 'error': error = typeof e.message === 'string' ? e.message : 'ACE Music reported an error'; break;
      case 'audio': if (Number.isFinite(e.end) && Number.isFinite(e.sample_rate) && e.sample_rate > 0) seconds = e.end / e.sample_rate; stage = 'audio'; break;
      case 'metadata': if (e && typeof e === 'object') { metadata = { ...e }; if (Number.isFinite(e.seed)) seed = e.seed; } break;
      case 'lm_progress': case 'abc': case 'dit': case 'decoder': stage = e.event; break;
      case 'fork': if (Number.isFinite(e.seed)) seed = e.seed; break;
    }
  }
  return { since: next, status: typeof reply?.status === 'string' ? reply.status : 'running', error, seconds, seed, metadata, stage };
}

const STAGE_TEXT: Record<string, string> = {
  lm_progress: 'Planning the song…', abc: 'Writing the score…', dit: 'Rendering the music…', decoder: 'Decoding audio…', audio: 'Rendering the music…',
};

async function call(f: typeof fetch, baseUrl: string, route: string, init?: RequestInit): Promise<any> {
  let res: Response;
  try { res = await f(new URL(route, baseUrl), init); }
  catch {
    if (init?.signal?.aborted) throw new Error('Cancelled');
    throw new Error(`Couldn't reach ACE Music at ${baseUrl}. Check it is running (acemusic service start).`);
  }
  if (res.status === 503) throw new Error('ACE Music is still loading its models — try again in a moment.');
  if (!res.ok) {
    let msg = ''; try { msg = (await res.json())?.error || ''; } catch { /* no body */ }
    throw new Error(msg ? `ACE Music: ${String(msg).slice(0, 200)}` : `ACE Music refused the request (HTTP ${res.status}).`);
  }
  return res.json();
}

async function follow(f: typeof fetch, baseUrl: string, sessionId: string, opts: { signal?: AbortSignal; progress?: Progress; pollMs?: number; duration?: number }): Promise<FlashTake> {
  let since = 0, seconds = 0, seed: number | undefined, metadata: Record<string, unknown> | undefined;
  for (;;) {
    const r = readFlashEvents(await call(f, baseUrl, `/api/sessions/${sessionId}/events?since=${since}`, { signal: opts.signal }), since);
    since = r.since; if (r.seconds) seconds = r.seconds; if (r.seed != null) seed = r.seed; if (r.metadata) metadata = r.metadata;
    if (r.error && r.status === 'failed') throw new Error(`ACE Music: ${r.error.slice(0, 200)}`);
    if (r.stage) opts.progress?.(STAGE_TEXT[r.stage] || 'Generating…', opts.duration && seconds ? Math.min(0.99, seconds / opts.duration) : undefined);
    if (r.status === 'failed') throw new Error('ACE Music could not finish this song — see its log.');
    if (DONE.has(r.status)) break;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, opts.pollMs ?? 700);
      opts.signal?.addEventListener('abort', () => { clearTimeout(t); reject(new Error('Cancelled')); }, { once: true });
    });
  }
  opts.progress?.('Receiving the audio…', 1);
  let res: Response;
  try { res = await f(new URL(`/api/sessions/${sessionId}/wav`, baseUrl), { signal: opts.signal }); }
  catch { throw new Error('ACE Music finished but the audio could not be fetched.'); }
  if (!res.ok) throw new Error(`ACE Music didn't return the audio (HTTP ${res.status}).`);
  const audio = await res.blob();
  if (!audio.size) throw new Error('ACE Music returned an empty file.');
  if (audio.size > MAX_AUDIO_BYTES) throw new Error('The generated file is larger than expected — not importing it.');
  return { sessionId, audio: audio.type ? audio : new Blob([audio], { type: 'audio/wav' }), seconds, seed, metadata };
}

/** Generate one song and return the WAV. */
export async function runAceFlash(req: FlashRequest, opts: { baseUrl?: string; signal?: AbortSignal; progress?: Progress; pollMs?: number; fetchImpl?: typeof fetch } = {}): Promise<FlashTake> {
  const baseUrl = opts.baseUrl || getAceFlashUrl();
  const f = opts.fetchImpl || fetch;
  opts.progress?.('Sending to ACE Music…');
  const created = await call(f, baseUrl, '/api/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(buildFlashSessionBody(req)), signal: opts.signal });
  const id = flashSessionId(created);
  if (created.status === 'queued') opts.progress?.('Waiting for ACE Music to finish another song…');
  try { return await follow(f, baseUrl, id, { ...opts, duration: req.duration }); }
  catch (e) { if (opts.signal?.aborted) void stopAceFlash(id, baseUrl, f); throw e; }
}

/** Keep the first `atSeconds` of a take and generate the rest again — a new session; the original stays. */
export async function retakeAceFlash(sessionId: string, atSeconds: number, opts: { seed?: number; baseUrl?: string; signal?: AbortSignal; progress?: Progress; pollMs?: number; fetchImpl?: typeof fetch; duration?: number } = {}): Promise<FlashTake> {
  if (!/^[0-9a-f]{8,64}$/i.test(sessionId)) throw new Error('Unknown take');
  const baseUrl = opts.baseUrl || getAceFlashUrl();
  const f = opts.fetchImpl || fetch;
  const body: Record<string, unknown> = { seconds: Math.max(0, atSeconds) };
  if (opts.seed != null && opts.seed >= 0) body.seed = Math.floor(opts.seed);
  opts.progress?.(`Retaking from ${atSeconds.toFixed(1)} s…`);
  const created = await call(f, baseUrl, `/api/sessions/${sessionId}/retake`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: opts.signal });
  const id = flashSessionId(created);
  try { return await follow(f, baseUrl, id, opts); }
  catch (e) { if (opts.signal?.aborted) void stopAceFlash(id, baseUrl, f); throw e; }
}

export async function stopAceFlash(sessionId: string, baseUrl = getAceFlashUrl(), fetchImpl: typeof fetch = fetch): Promise<void> {
  if (!/^[0-9a-f]{8,64}$/i.test(sessionId)) return;
  await fetchImpl(new URL(`/api/sessions/${sessionId}/stop`, baseUrl), { method: 'POST' }).catch(() => undefined);
}

export function flashSessionId(reply: any): string {
  const id = reply?.id;
  if (typeof id !== 'string' || !/^[0-9a-f]{8,64}$/i.test(id)) throw new Error('ACE Music did not return a song ID');
  return id;
}
