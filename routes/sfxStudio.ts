/**
 * routes/sfxStudio.ts — Plajah Sound FX Studio backend router (`/api/sfx`).
 *
 * Endpoints:
 *   GET    /api/sfx/engines                — Live availability of Local Procedural, KERA Clone, Local GPU SFX, Cloud SFX & user BYOK connectors
 *   GET    /api/sfx/library/search         — Federated Open-Source SFX search (Wikimedia Commons CC0/PD/CC-BY, Internet Archive PD/CC0, Openverse CC0, optional BYOK Freesound)
 *   GET    /api/sfx/library/proxy          — SSRF-allowlisted CORS-clean audio stream proxy for auditioning & KERA cloning
 *   POST   /api/sfx/connectors/:provider   — Save encrypted BYOK key (`elevenlabs` | `freesound`) via AES-256-GCM genVault
 *   DELETE /api/sfx/connectors/:provider   — Revoke BYOK key cleanly
 *   POST   /api/sfx/generate               — Generate neural SFX via Local GPU sidecar, user BYOK ElevenLabs, or consent-gated Plajah Cloud (HTTP 428 without `cloudConsent: true`)
 *
 * Security & policy contracts (FABULA_SOUND_DESIGN_SPEC.md + GEMINI_WORKSTREAM.md):
 *   - Never return secrets in responses, logs, or URLs.
 *   - Never silently fall back from BYOK to Plajah-paid keys.
 *   - Cloud calls require explicit `cloudConsent: true` (428 otherwise).
 *   - Proxy strictly enforces `isAllowedOpenAudioUrl()` allowlist and 25 MB cap.
 */

import { Router, type Request, type Response, type RequestHandler } from 'express';
import {
  listLinked,
  memoryVaultStore,
  readKey,
  revokeKey,
  saveKey,
  type VaultStore,
} from '../services/fabula/genVault';
import { isAllowedOpenAudioUrl } from '../services/sfx/openLibrarySources';
import { createAiGeneratedRights, createOpenPublicDomainRights } from '../services/sfx/rights';
import { inferUcsCategory } from '../services/sfx/ucsTaxonomy';
import type { SfxLibraryAsset, UcsCategoryId } from '../services/sfx/types';

type FetchFn = typeof fetch;

export interface SfxStudioRouterDeps {
  authenticate?: RequestHandler;
  limiter?: RequestHandler;
  callerUid?: (req: Request) => Promise<string | null>;
  vaultStore?: VaultStore;
  fetchImpl?: FetchFn;
  localSfxUrl?: string;
  env?: Record<string, string | undefined>;
}

const VALID_BYOK_PROVIDERS = new Set(['elevenlabs', 'freesound']);
const MAX_PROXY_BYTES = 25 * 1024 * 1024;

function stripHtml(s: string): string {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyOpenLicense(raw: string): { licenseType: 'CC0' | 'PD' | 'CC-BY' | null; version: string } {
  const s = String(raw || '').toLowerCase();
  if (s.includes('cc0') || s.includes('cc-zero') || s.includes('zero/1.0')) {
    return { licenseType: 'CC0', version: '1.0' };
  }
  if (s.includes('public domain') || s.includes('publicdomain') || s.includes('pd-') || s.includes('pdm') || s.includes('nasa') || s.includes('usgov')) {
    return { licenseType: 'PD', version: 'Public Domain' };
  }
  if (s.includes('cc-by') || s.includes('cc by') || s.includes('/by/')) {
    if (s.includes('nc') || s.includes('nd')) return { licenseType: null, version: raw };
    return { licenseType: 'CC-BY', version: s.includes('4.0') ? '4.0' : '3.0' };
  }
  return { licenseType: null, version: raw };
}

async function searchWikimediaAudio(
  query: string,
  limit: number,
  cc0Only: boolean,
  fetchFn: FetchFn,
): Promise<SfxLibraryAsset[]> {
  const searchTerm = `${query} filetype:audio`;
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*` +
    `&generator=search&gsrnamespace=6&gsrlimit=${Math.min(25, limit)}` +
    `&gsrsearch=${encodeURIComponent(searchTerm)}` +
    `&prop=imageinfo&iiprop=url|mime|duration|extmetadata`;

  const res = await fetchFn(url, {
    headers: { 'User-Agent': 'PlajahSoundStudio/1.0 (https://plajah.com)' },
  });
  if (!res.ok) return [];
  const data: any = await res.json();
  const pages = Object.values(data?.query?.pages || {}) as any[];
  const out: SfxLibraryAsset[] = [];

  for (const page of pages) {
    const info = page?.imageinfo?.[0];
    if (!info?.url || !String(info.mime || '').startsWith('audio/')) continue;
    const ext = info.extmetadata || {};
    const licRaw = `${ext.LicenseShortName?.value || ''} ${ext.LicenseUrl?.value || ''}`;
    const { licenseType, version } = classifyOpenLicense(licRaw);
    if (!licenseType) continue;
    if (cc0Only && licenseType === 'CC-BY') continue;

    const rawTitle = String(page.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    const desc = stripHtml(ext.ImageDescription?.value || rawTitle).slice(0, 220);
    const creator = stripHtml(ext.Artist?.value || 'Wikimedia Commons Contributor').slice(0, 80);
    const { category, subcategory } = inferUcsCategory(`${rawTitle} ${desc}`);
    const fileExt = (String(info.url).split('.').pop() || 'ogg').toLowerCase();
    const format = (['wav', 'mp3', 'ogg', 'flac', 'aiff', 'm4a'].includes(fileExt) ? fileExt : 'ogg') as SfxLibraryAsset['format'];

    out.push({
      id: `wm_${page.pageid}`,
      title: rawTitle,
      description: desc || rawTitle,
      category,
      subcategory,
      tags: Array.from(new Set(['wikimedia', category.toLowerCase(), ...rawTitle.toLowerCase().split(/\W+/).filter((w) => w.length > 2).slice(0, 6)])),
      durationSec: Math.round(Math.max(0.2, Number(info.duration) || 3.0) * 100) / 100,
      sampleRate: 44100,
      channels: 2,
      format,
      previewUrl: info.url,
      downloadUrl: info.url,
      rights: createOpenPublicDomainRights({
        provider: 'wikimedia',
        sourceAssetId: String(page.title || page.pageid),
        sourceUrl: info.descriptionurl || `https://commons.wikimedia.org/?curid=${page.pageid}`,
        creator,
        licenseType,
        licenseVersion: version,
        licenseSnapshotUrl: ext.LicenseUrl?.value,
      }),
    });
  }
  return out;
}

async function searchInternetArchiveAudio(
  query: string,
  limit: number,
  fetchFn: FetchFn,
): Promise<SfxLibraryAsset[]> {
  const q = `(${query}) AND mediatype:audio AND (licenseurl:*publicdomain* OR licenseurl:*zero*)`;
  const url =
    `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}` +
    `&fl[]=identifier&fl[]=title&fl[]=description&fl[]=creator&fl[]=licenseurl` +
    `&rows=${Math.min(20, limit)}&page=1&output=json`;

  const res = await fetchFn(url, { headers: { 'User-Agent': 'PlajahSoundStudio/1.0' } });
  if (!res.ok) return [];
  const data: any = await res.json();
  const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
  const out: SfxLibraryAsset[] = [];

  for (const doc of docs) {
    const id = String(doc.identifier || '').trim();
    if (!id) continue;
    const licUrl = String(doc.licenseurl || '');
    const { licenseType, version } = classifyOpenLicense(licUrl);
    if (!licenseType || licenseType === 'CC-BY') continue;

    const title = String(doc.title || id).slice(0, 120);
    const desc = stripHtml(Array.isArray(doc.description) ? doc.description[0] : doc.description || title).slice(0, 220);
    const creator = String(Array.isArray(doc.creator) ? doc.creator[0] : doc.creator || 'Internet Archive Contributor').slice(0, 80);
    const { category, subcategory } = inferUcsCategory(`${title} ${desc}`);
    // Internet Archive serves primary MP3/OGG via /download/<identifier>/<identifier>.mp3 or metadata lookup
    const previewUrl = `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(id)}.mp3`;

    out.push({
      id: `ia_${id}`,
      title,
      description: desc || title,
      category,
      subcategory,
      tags: Array.from(new Set(['archive.org', category.toLowerCase(), ...title.toLowerCase().split(/\W+/).filter((w) => w.length > 2).slice(0, 6)])),
      durationSec: 5.0,
      sampleRate: 44100,
      channels: 2,
      format: 'mp3',
      previewUrl,
      downloadUrl: previewUrl,
      rights: createOpenPublicDomainRights({
        provider: 'internet-archive',
        sourceAssetId: id,
        sourceUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
        creator,
        licenseType,
        licenseVersion: version,
        licenseSnapshotUrl: licUrl || undefined,
      }),
    });
  }
  return out;
}

async function searchOpenverseAudio(
  query: string,
  limit: number,
  cc0Only: boolean,
  fetchFn: FetchFn,
): Promise<SfxLibraryAsset[]> {
  const licenses = cc0Only ? 'cc0,pdm' : 'cc0,pdm,by';
  const url =
    `https://api.openverse.org/v1/audio/?q=${encodeURIComponent(query)}` +
    `&license=${encodeURIComponent(licenses)}&page_size=${Math.min(20, limit)}`;

  const res = await fetchFn(url, { headers: { 'User-Agent': 'PlajahSoundStudio/1.0' } });
  if (!res.ok) return [];
  const data: any = await res.json();
  const items = Array.isArray(data?.results) ? data.results : [];
  const out: SfxLibraryAsset[] = [];

  for (const item of items) {
    const audioUrl = String(item.url || '');
    if (!audioUrl || !isAllowedOpenAudioUrl(audioUrl)) continue;
    const licRaw = String(item.license || '');
    const licenseType: 'CC0' | 'PD' | 'CC-BY' =
      licRaw === 'cc0' ? 'CC0' : licRaw === 'pdm' ? 'PD' : 'CC-BY';
    if (cc0Only && licenseType === 'CC-BY') continue;

    const title = String(item.title || 'Openverse Audio').slice(0, 120);
    const { category, subcategory } = inferUcsCategory(title);
    out.push({
      id: `ov_${item.id}`,
      title,
      description: String(item.category || title),
      category,
      subcategory,
      tags: Array.from(new Set(['openverse', category.toLowerCase(), ...(Array.isArray(item.tags) ? item.tags.map((t: any) => String(t.name || '').toLowerCase()).filter(Boolean) : [])])).slice(0, 8),
      durationSec: Math.round(Math.max(0.2, (Number(item.duration) || 3000) / 1000) * 100) / 100,
      sampleRate: 44100,
      channels: 2,
      format: 'mp3',
      previewUrl: audioUrl,
      downloadUrl: audioUrl,
      rights: createOpenPublicDomainRights({
        provider: 'openverse',
        sourceAssetId: String(item.id),
        sourceUrl: String(item.foreign_landing_url || audioUrl),
        creator: String(item.creator || 'Openverse Creator'),
        licenseType,
        licenseVersion: String(item.license_version || '1.0'),
        licenseSnapshotUrl: String(item.license_url || ''),
      }),
    });
  }
  return out;
}

async function searchFreesoundByok(
  query: string,
  limit: number,
  apiKey: string,
  fetchFn: FetchFn,
): Promise<SfxLibraryAsset[]> {
  const url =
    `https://freesound.org/apiv2/search/text/?query=${encodeURIComponent(query)}` +
    `&filter=${encodeURIComponent('license:"Creative Commons 0"')}` +
    `&fields=id,name,description,username,duration,previews,url,tags` +
    `&page_size=${Math.min(20, limit)}`;

  const res = await fetchFn(url, {
    headers: { Authorization: `Token ${apiKey}` },
  });
  if (!res.ok) return [];
  const data: any = await res.json();
  const items = Array.isArray(data?.results) ? data.results : [];
  const out: SfxLibraryAsset[] = [];

  for (const item of items) {
    const preview = item?.previews?.['preview-hq-mp3'] || item?.previews?.['preview-lq-mp3'];
    if (!preview) continue;
    const title = String(item.name || `Freesound ${item.id}`).slice(0, 120);
    const { category, subcategory } = inferUcsCategory(`${title} ${item.description || ''}`);
    out.push({
      id: `fs_${item.id}`,
      title,
      description: String(item.description || title).slice(0, 220),
      category,
      subcategory,
      tags: Array.isArray(item.tags) ? item.tags.slice(0, 8) : [category.toLowerCase()],
      durationSec: Math.round(Math.max(0.1, Number(item.duration) || 2.0) * 100) / 100,
      sampleRate: 44100,
      channels: 2,
      format: 'mp3',
      previewUrl: preview,
      downloadUrl: preview,
      rights: createOpenPublicDomainRights({
        provider: 'freesound',
        sourceAssetId: String(item.id),
        sourceUrl: String(item.url || `https://freesound.org/s/${item.id}/`),
        creator: String(item.username || 'Freesound User'),
        licenseType: 'CC0',
        licenseVersion: '1.0',
      }),
    });
  }
  return out;
}

export function createSfxStudioRouter(deps: SfxStudioRouterDeps = {}): Router {
  const router = Router();
  const fetchFn: FetchFn = deps.fetchImpl ?? fetch;
  const vault: VaultStore = deps.vaultStore ?? memoryVaultStore();
  const localSfxUrl = (deps.localSfxUrl ?? process.env.PLAJAH_LOCAL_SFX_URL ?? 'http://127.0.0.1:51126').replace(/\/$/, '');
  const env = deps.env ?? process.env;

  const resolveUid = async (req: Request): Promise<string | null> => {
    if (deps.callerUid) return deps.callerUid(req);
    const u = (req as any).user?.uid || (req as any).uid;
    return typeof u === 'string' && u ? u : null;
  };

  if (deps.limiter) router.use(deps.limiter);

  // ── 1. Engine & Connector Status ────────────────────────────────────────────
  router.get('/engines', async (req: Request, res: Response) => {
    const uid = await resolveUid(req).catch(() => null);
    let linked: { provider: string; hint: string; linkedAt: number }[] = [];
    if (uid) {
      linked = await listLinked(vault, uid).catch(() => []);
    }

    let localGpuOnline = false;
    let localGpuModels: string[] = [];
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 900);
      const r = await fetchFn(`${localSfxUrl}/health`, { signal: ctrl.signal });
      clearTimeout(timer);
      if (r.ok) {
        const j: any = await r.json().catch(() => ({}));
        localGpuOnline = j?.ok === true || j?.status === 'ok';
        if (Array.isArray(j?.models)) localGpuModels = j.models;
      }
    } catch {
      /* offline */
    }

    const cloudConfigured = !!(env.ELEVENLABS_API_KEY || env.FAL_KEY);

    res.json({
      engines: {
        procedural: { ready: true, credits: 0, label: 'Plajah 14-Engine Physical DSP + Code Sandbox' },
        keraClone: { ready: true, credits: 0, label: 'KERA Acoustic DNA Cloner & Resynthesizer' },
        localGpu: {
          ready: localGpuOnline,
          credits: 0,
          endpoint: localSfxUrl,
          models: localGpuModels,
          supportedModels: ['tangoflux_sfx', 'mmaudio_v2', 'stable_audio_open'],
        },
        plajahCloud: {
          ready: cloudConfigured,
          requiresConsent: true,
          engines: [
            { id: 'sfx', name: 'Sound FX', credits: 8 },
            { id: 'sfx-cinema', name: 'Cinema Sound FX', credits: 14 },
          ],
        },
      },
      connectors: {
        elevenlabs: linked.find((l) => l.provider === 'elevenlabs') ?? null,
        freesound: linked.find((l) => l.provider === 'freesound') ?? null,
      },
    });
  });

  // ── 2. Federated Open-Source SFX Library Search ─────────────────────────────
  router.get('/library/search', async (req: Request, res: Response) => {
    const query = String(req.query.q || '').trim();
    if (!query || query.length > 200) {
      return res.status(400).json({ error: 'Provide a search query (1–200 characters).' });
    }
    const category = String(req.query.category || 'ALL').toUpperCase() as UcsCategoryId | 'ALL';
    const cc0Only = req.query.cc0Only === '1' || req.query.cc0Only === 'true';
    const limit = Math.max(4, Math.min(40, Number(req.query.limit) || 18));
    const reqSources = String(req.query.sources || 'wikimedia,internet-archive,openverse')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const uid = await resolveUid(req).catch(() => null);
    const warnings: string[] = [];
    const tasks: Array<Promise<SfxLibraryAsset[]>> = [];
    const sourcesQueried: string[] = [];

    if (reqSources.includes('wikimedia')) {
      sourcesQueried.push('wikimedia');
      tasks.push(
        searchWikimediaAudio(query, limit, cc0Only, fetchFn).catch((e) => {
          warnings.push(`Wikimedia unavailable: ${e?.message || 'network error'}`);
          return [];
        }),
      );
    }
    if (reqSources.includes('internet-archive')) {
      sourcesQueried.push('internet-archive');
      tasks.push(
        searchInternetArchiveAudio(query, limit, fetchFn).catch((e) => {
          warnings.push(`Internet Archive unavailable: ${e?.message || 'network error'}`);
          return [];
        }),
      );
    }
    if (reqSources.includes('openverse')) {
      sourcesQueried.push('openverse');
      tasks.push(
        searchOpenverseAudio(query, limit, cc0Only, fetchFn).catch((e) => {
          warnings.push(`Openverse unavailable: ${e?.message || 'network error'}`);
          return [];
        }),
      );
    }
    if (reqSources.includes('freesound')) {
      const fsKey = uid ? await readKey(vault, uid, 'freesound').catch(() => null) : null;
      if (fsKey) {
        sourcesQueried.push('freesound');
        tasks.push(
          searchFreesoundByok(query, limit, fsKey, fetchFn).catch((e) => {
            warnings.push(`Freesound unavailable: ${e?.message || 'network error'}`);
            return [];
          }),
        );
      } else {
        warnings.push('Freesound requires linking your personal Freesound API token in Connectors.');
      }
    }

    const pages = await Promise.all(tasks);
    let combined = pages.flat();
    if (category !== 'ALL') {
      const exact = combined.filter((a) => a.category === category);
      if (exact.length > 0) combined = exact;
    }

    res.json({
      query,
      sourcesQueried,
      results: combined.slice(0, limit * 2),
      warnings,
    });
  });

  // ── 3. SSRF-Safe Open Audio Proxy ───────────────────────────────────────────
  router.get('/library/proxy', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || !isAllowedOpenAudioUrl(rawUrl)) {
      return res.status(400).json({ error: 'Audio URL is not on the verified open-source media allowlist.' });
    }
    try {
      const upstream = await fetchFn(rawUrl, {
        headers: { 'User-Agent': 'PlajahSoundStudio/1.0 (https://plajah.com)' },
      });
      if (!upstream.ok) {
        return res.status(502).json({ error: `Upstream audio host returned ${upstream.status}.` });
      }
      const lenHeader = Number(upstream.headers.get('content-length') || 0);
      if (lenHeader > MAX_PROXY_BYTES) {
        return res.status(413).json({ error: 'Remote audio file exceeds 25 MB proxy limit.' });
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength > MAX_PROXY_BYTES) {
        return res.status(413).json({ error: 'Remote audio file exceeds 25 MB proxy limit.' });
      }
      const ct = upstream.headers.get('content-type') || 'audio/mpeg';
      res.setHeader('Content-Type', ct.startsWith('audio/') || ct === 'application/ogg' ? ct : 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(buf);
    } catch (err: any) {
      res.status(502).json({ error: `Proxy fetch failed: ${err?.message || 'network error'}` });
    }
  });

  // ── 4. Encrypted BYOK Connectors (ElevenLabs / Freesound) ───────────────────
  const authGuard: RequestHandler = deps.authenticate ?? ((_req, _res, next) => next());

  router.post('/connectors/:provider', authGuard, async (req: Request, res: Response) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!VALID_BYOK_PROVIDERS.has(provider)) {
      return res.status(400).json({ error: 'Unsupported connector. Allowed: elevenlabs, freesound.' });
    }
    const uid = await resolveUid(req);
    if (!uid) return res.status(401).json({ error: 'Sign in to link a personal API key.' });
    const apiKey = String(req.body?.apiKey || '').trim();
    if (apiKey.length < 8 || apiKey.length > 256) {
      return res.status(400).json({ error: 'Provide a valid API key.' });
    }
    try {
      const rec = await saveKey(vault, uid, provider, apiKey);
      res.json({ ok: true, provider: rec.provider, hint: rec.hint, linkedAt: rec.linkedAt });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Could not encrypt connector key.' });
    }
  });

  router.delete('/connectors/:provider', authGuard, async (req: Request, res: Response) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!VALID_BYOK_PROVIDERS.has(provider)) {
      return res.status(400).json({ error: 'Unsupported connector.' });
    }
    const uid = await resolveUid(req);
    if (!uid) return res.status(401).json({ error: 'Sign in first.' });
    const removed = await revokeKey(vault, uid, provider);
    res.json({ ok: true, removed });
  });

  // ── 5. Neural SFX Generation (Local GPU | BYOK ElevenLabs | Consent-Gated Cloud) ─
  router.post('/generate', authGuard, async (req: Request, res: Response) => {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt || prompt.length > 1000) {
      return res.status(400).json({ error: 'Provide a prompt (1–1000 characters).' });
    }
    const runtime = String(req.body?.runtime || 'local-gpu') as 'local-gpu' | 'byok-elevenlabs' | 'plajah-cloud';
    const durationSec = Math.max(0.5, Math.min(22, Number(req.body?.durationSec) || 4));
    const modelId = String(req.body?.modelId || 'tangoflux_sfx');
    const promptInfluence = Math.max(0, Math.min(1, Number(req.body?.promptInfluence ?? 0.35)));
    const sourceAudioBase64 = typeof req.body?.sourceAudioBase64 === 'string' ? req.body.sourceAudioBase64 : undefined;

    // Path A: On-Device Local GPU SFX Runtime (FREE · 0 credits · no cloud traffic)
    if (runtime === 'local-gpu') {
      try {
        const r = await fetchFn(`${localSfxUrl}/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt,
            model_id: modelId,
            duration_sec: durationSec,
            source_audio_base64: sourceAudioBase64,
          }),
        });
        if (!r.ok) {
          const text = await r.text().catch(() => '');
          return res.status(503).json({
            error: `Local GPU SFX engine returned ${r.status}: ${text.slice(0, 200)}`,
            code: 'LOCAL_SFX_OFFLINE',
          });
        }
        const j: any = await r.json();
        return res.json({
          ok: true,
          audioBase64: j.audio_base64,
          mime: j.mime || 'audio/wav',
          durationSec: j.duration_sec || durationSec,
          rights: createAiGeneratedRights({ provider: 'local-ai', engineId: modelId }),
          generation: {
            runtime: 'local-gpu',
            engineId: modelId,
            modelName: j.model_name || modelId,
            prompt,
            durationSec: j.duration_sec || durationSec,
            payer: 'free-local',
            creditsCharged: 0,
            generatedAt: new Date().toISOString(),
          },
        });
      } catch (err: any) {
        return res.status(503).json({
          error: `Local GPU SFX engine (${localSfxUrl}) is offline. Start engines/plajah-sfx/sfx_runtime.py or use the instant Physical DSP / KERA Clone engine.`,
          code: 'LOCAL_SFX_OFFLINE',
          detail: err?.message,
        });
      }
    }

    // Cloud consent gate for ALL remote generation (house rule 4: 428 without explicit consent)
    if (req.body?.cloudConsent !== true) {
      return res.status(428).json({
        error: 'Cloud SFX generation requires explicit user consent (`cloudConsent: true`).',
        code: 'CLOUD_CONSENT_REQUIRED',
      });
    }

    // Path B: User BYOK ElevenLabs Sound Effects v2 (never silently falls back to Plajah keys!)
    if (runtime === 'byok-elevenlabs') {
      const uid = await resolveUid(req);
      if (!uid) return res.status(401).json({ error: 'Sign in to use your linked ElevenLabs key.' });
      const userKey = await readKey(vault, uid, 'elevenlabs').catch(() => null);
      if (!userKey) {
        return res.status(400).json({
          error: 'No ElevenLabs API key linked to your account. Link a restricted key in Connectors first.',
          code: 'BYOK_KEY_MISSING',
        });
      }
      try {
        const up = await fetchFn('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', {
          method: 'POST',
          headers: { 'xi-api-key': userKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: prompt,
            duration_seconds: durationSec,
            prompt_influence: promptInfluence,
          }),
        });
        if (!up.ok) {
          const msg = await up.text().catch(() => '');
          return res.status(502).json({ error: `ElevenLabs SFX returned ${up.status}: ${msg.slice(0, 200)}` });
        }
        const bytes = Buffer.from(await up.arrayBuffer());
        const requestId = up.headers.get('request-id') || `el_${Date.now().toString(36)}`;
        return res.json({
          ok: true,
          audioBase64: bytes.toString('base64'),
          mime: 'audio/mpeg',
          durationSec,
          rights: createAiGeneratedRights({ provider: 'elevenlabs-byok', engineId: 'elevenlabs-sfx-v2', requestId }),
          generation: {
            runtime: 'byok',
            engineId: 'elevenlabs-sfx-v2',
            modelName: 'ElevenLabs Sound Effects v2 (BYOK)',
            prompt,
            durationSec,
            payer: 'user-api-key',
            requestId,
            generatedAt: new Date().toISOString(),
          },
        });
      } catch (err: any) {
        return res.status(502).json({ error: `ElevenLabs SFX request failed: ${err?.message || 'network error'}` });
      }
    }

    // Path C: Plajah Cloud SFX (uses server ElevenLabs or fal.ai key only with explicit consent)
    if (runtime === 'plajah-cloud') {
      const serverKey = env.ELEVENLABS_API_KEY;
      if (!serverKey) {
        return res.status(503).json({
          error: 'Plajah Cloud SFX lane is not configured on this server. Use Local GPU, BYOK ElevenLabs, or Instant Procedural/KERA Clone.',
          code: 'CLOUD_SFX_UNCONFIGURED',
        });
      }
      try {
        const up = await fetchFn('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', {
          method: 'POST',
          headers: { 'xi-api-key': serverKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: prompt,
            duration_seconds: durationSec,
            prompt_influence: promptInfluence,
          }),
        });
        if (!up.ok) {
          const msg = await up.text().catch(() => '');
          return res.status(502).json({ error: `Cloud SFX provider returned ${up.status}: ${msg.slice(0, 200)}` });
        }
        const bytes = Buffer.from(await up.arrayBuffer());
        const requestId = up.headers.get('request-id') || `pj_${Date.now().toString(36)}`;
        return res.json({
          ok: true,
          audioBase64: bytes.toString('base64'),
          mime: 'audio/mpeg',
          durationSec,
          rights: createAiGeneratedRights({ provider: 'plajah-cloud', engineId: 'sfx', requestId }),
          generation: {
            runtime: 'plajah-cloud',
            engineId: 'sfx',
            modelName: 'Plajah Cloud Sound FX',
            prompt,
            durationSec,
            payer: 'plajah-credits',
            creditsCharged: 8,
            requestId,
            generatedAt: new Date().toISOString(),
          },
        });
      } catch (err: any) {
        return res.status(502).json({ error: `Plajah Cloud SFX failed: ${err?.message || 'network error'}` });
      }
    }

    return res.status(400).json({ error: `Unknown runtime "${runtime}".` });
  });

  return router;
}
