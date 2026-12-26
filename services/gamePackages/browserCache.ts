// Browser-first fast-load cache for Plajah 3D games (Apex and future titles).
// Populates the same CacheStorage buckets used by the Workbox service worker in vite.config.ts
// (`plajah-game-assets-v1` for binary/media assets, `plajah-game-data-v1` for region JSONs)
// so browser launches load locally from disk without waiting on multi-megabyte network transfers.

export const GAME_ASSET_CACHE = 'plajah-game-assets-v1';
export const GAME_DATA_CACHE = 'plajah-game-data-v1';

export interface BrowserGamePack {
  gameId: string;
  label: string;
  approxMb: number;
  urls: string[];
}

const APEX_GROUND_LAYERS = [
  'ground_grass_meadow',
  'ground_grass_dry',
  'ground_forest_floor',
  'ground_dirt_track',
  'ground_gravel_rally',
  'ground_sand',
  'ground_mud',
  'tex-shared-24-stone-rubble',
];

const APEX_GROUND_WEBPS: string[] = APEX_GROUND_LAYERS.flatMap((base) => {
  const col = base.startsWith('tex-shared') ? `${base}_base` : base;
  return [
    `/games/apex/tex/web/${col}_512.webp`,
    `/games/apex/tex/web/${base}_normal_512.webp`,
    `/games/apex/tex/web/${base}_roughness_512.webp`,
    `/games/apex/tex/web/${base}_ao_512.webp`,
  ];
});

const APEX_CORE_URLS: string[] = [
  // Compressed elevation + primary terrain imagery
  '/games/apex/region/height2.u16.dsgz',
  '/games/apex/region/height2.json',
  '/games/apex/region/region.json',
  '/games/apex/region/albedo_hi.jpg',
  '/games/apex/region/albedo.jpg',
  '/games/apex/region/landclass.png',
  '/games/apex/region/city_mask.png',
  // Core region & circuit definitions
  '/games/apex/region/city.json',
  '/games/apex/region/city_streets.json',
  '/games/apex/region/country_roads.json',
  '/games/apex/region/scenic_roads.json',
  '/games/apex/region/lumina_roads.json',
  '/games/apex/region/lumina_city.json',
  '/games/apex/region/course_aprons.json',
  '/games/apex/region/trench.json',
  '/games/apex/region/festival.json',
  '/games/apex/region/venues.json',
  '/games/apex/region/trails.json',
  '/games/apex/region/airfield.json',
  '/games/apex/region/port_district.json',
  '/games/apex/region/driveways.json',
  '/games/apex/region/parking_lots.json',
  '/games/apex/region/utilities.json',
  '/games/apex/region/utility_streets.json',
  '/games/apex/region/port_streets.json',
  '/games/apex/region/shoreline_highway.json',
  '/games/apex/region/industrial_circuit.json',
  '/games/apex/region/harbor_circuit.json',
  '/games/apex/region/civic_circuit.json',
  '/games/apex/region/farbank_streets.json',
  '/games/apex/region/user_streets.json',
  '/games/apex/region/user_map.json',
  '/games/apex/region/forest.json',
  '/games/apex/region/north_trees.json',
  '/games/apex/region/south_trees.json',
  '/games/apex/region/harbor.json',
  '/games/apex/region/city_curbs.json',
  '/games/apex/region/city_mask.json',
  '/games/apex/region/civic_riverfront.json',
  '/games/apex/region/district_roads.json',
  '/games/apex/region/district_edges.json',
  '/games/apex/region/district_sites.json',
  '/games/apex/region/track_roads.json',
  '/games/apex/region/landscape.json',
  '/games/apex/region/strait_trees.json',
  '/games/apex/region/belle_isle.json',
  '/games/apex/region/yards.json',
  '/games/apex/ironport/v4-manifest.json',
  '/games/apex/library/index.json',
  '/games/apex/sprites/manifest.json',
  // Basis GPU texture transcoder + hero road/sky textures + 512px WebP ground pack
  '/games/apex/basis/basis_transcoder.wasm',
  '/games/apex/basis/basis_transcoder.js',
  '/games/apex/tex/web/ground_asphalt_dry_1024.webp',
  '/games/apex/tex/web/ground_asphalt_dry_normal_1024.webp',
  '/games/apex/tex/web/ground_asphalt_dry_roughness_512.webp',
  '/games/apex/tex/web/ground_asphalt_dry_ao_512.webp',
  '/games/apex/tex/web/ground_concrete_sidewalk_512.webp',
  '/games/apex/tex/sky2_golden.jpg',
  '/games/apex/tex/sky2_clear.jpg',
  '/games/apex/tex/sky2_overcast.jpg',
  ...APEX_GROUND_WEBPS,
];

const ERA_CLASH_3D_CORE_URLS: string[] = [
  // Prologue Cutscene paintings (0.95 MB total)
  ...['mountain', 'petals', 'harbour', 'duel', 'docks', 'raid', 'burning', 'rain'].map((n) => `/games/era-clash/3d/loading/${n}.webp`),
  // Voice manifest + Prologue & 3D Opening narration clips
  '/games/era-clash/3d/assets/voice/voice.json',
  ...['n-intro-0', 'n-intro-1', 'n-ch1-0', 'n-ch1-1', 'n-open-castle', 'n-open-letter', 'n-open-hawk', 'n-open-coast', 'n-open-ships', 'n-open-boat']
    .map((id) => `/games/era-clash/3d/assets/voice/${id}.mp3`),
  // Adaptive score manifest + narration & exploration cues
  '/games/era-clash/audio/manifest.json',
  '/games/era-clash/audio/music-3d-narration.mp3',
  '/games/era-clash/audio/music-3d-explore.mp3',
  // Sky HDRI + Basis KTX2 transcoder + locomotion base rig
  '/games/era-clash/3d/assets/hdri/qwantani_sunset-2k.hdr',
  '/games/ravencrest/basis/basis_transcoder.wasm',
  '/games/ravencrest/basis/basis_transcoder.js',
  '/models/halloween/base_rigs/Soldier.glb',
  // Packed 1K WebP + meshopt character twins for Stage 1 & Opening (~26 MB vs ~180 MB raw)
  ...['samurai_v3', 'chen', 'roland', 'peasant', 'monk', 'knight', 'raider', 'fisherman']
    .map((n) => `/games/era-clash/3d/assets/characters/${n}.web.glb`),
  // GPU-compressed KTX2 surface maps used in Chapter I
  ...['roof_slates_02', 'stone_tiles_02', 'road_damaged', 'asphalt_02'].flatMap((id) => [
    `/games/ravencrest/assets/polyhaven/textures/${id}/diff_1k.ktx2`,
    `/games/ravencrest/assets/polyhaven/textures/${id}/nor_gl_1k.ktx2`,
    `/games/ravencrest/assets/polyhaven/textures/${id}/ard_1k.ktx2`,
  ]),
];

export const BROWSER_GAME_PACKS: Record<string, BrowserGamePack> = {
  'apex-elohim': {
    gameId: 'apex-elohim',
    label: 'Apex Core World Pack',
    approxMb: 28,
    urls: APEX_CORE_URLS,
  },
  'era-clash-3d': {
    gameId: 'era-clash-3d',
    label: 'Era Clash 3D Core Pack',
    approxMb: 46,
    urls: ERA_CLASH_3D_CORE_URLS,
  },
};

export interface BrowserGameCacheStatus {
  supported: boolean;
  available: boolean;
  cachedCount: number;
  totalCount: number;
  approxMb: number;
  ready: boolean;
}

export interface BrowserCacheProgress {
  done: number;
  total: number;
  pct: number;
  failed: number;
}

export function hasBrowserCacheSupport(): boolean {
  return typeof window !== 'undefined' && 'caches' in window && typeof window.caches?.open === 'function';
}

function cacheNameFor(url: string): string {
  return url.endsWith('.json') ? GAME_DATA_CACHE : GAME_ASSET_CACHE;
}

export function getBrowserGamePack(gameId: string): BrowserGamePack | null {
  return BROWSER_GAME_PACKS[gameId] ?? null;
}

export async function getBrowserGameCacheStatus(gameId: string): Promise<BrowserGameCacheStatus> {
  const pack = getBrowserGamePack(gameId);
  const supported = hasBrowserCacheSupport();
  if (!pack) {
    return { supported, available: false, cachedCount: 0, totalCount: 0, approxMb: 0, ready: false };
  }
  if (!supported) {
    return { supported: false, available: true, cachedCount: 0, totalCount: pack.urls.length, approxMb: pack.approxMb, ready: false };
  }
  try {
    const [assetCache, dataCache] = await Promise.all([
      window.caches.open(GAME_ASSET_CACHE),
      window.caches.open(GAME_DATA_CACHE),
    ]);
    let cachedCount = 0;
    await Promise.all(
      pack.urls.map(async (u) => {
        const c = cacheNameFor(u) === GAME_DATA_CACHE ? dataCache : assetCache;
        const hit = await c.match(u);
        if (hit) cachedCount++;
      }),
    );
    return {
      supported: true,
      available: true,
      cachedCount,
      totalCount: pack.urls.length,
      approxMb: pack.approxMb,
      ready: cachedCount >= Math.max(1, pack.urls.length - 2),
    };
  } catch {
    return { supported: false, available: true, cachedCount: 0, totalCount: pack.urls.length, approxMb: pack.approxMb, ready: false };
  }
}

export async function installBrowserGameCache(
  gameId: string,
  onProgress?: (p: BrowserCacheProgress) => void,
  signal?: AbortSignal,
): Promise<BrowserGameCacheStatus> {
  const pack = getBrowserGamePack(gameId);
  if (!pack || !hasBrowserCacheSupport()) {
    return getBrowserGameCacheStatus(gameId);
  }
  // Ask the browser nicely for persistent storage so the fast-load cache survives idle sweeps.
  try { await navigator.storage?.persist?.(); } catch { /* optional */ }

  const [assetCache, dataCache] = await Promise.all([
    window.caches.open(GAME_ASSET_CACHE),
    window.caches.open(GAME_DATA_CACHE),
  ]);

  const total = pack.urls.length;
  let done = 0;
  let failed = 0;
  let cursor = 0;
  const emit = () => onProgress?.({ done, total, pct: Math.round((done / Math.max(1, total)) * 100), failed });
  emit();

  const worker = async (): Promise<void> => {
    while (cursor < total) {
      if (signal?.aborted) return;
      const u = pack.urls[cursor++];
      const targetCache = cacheNameFor(u) === GAME_DATA_CACHE ? dataCache : assetCache;
      try {
        const existing = await targetCache.match(u);
        if (!existing) {
          const res = await fetch(u, { signal });
          const ct = res.headers.get('content-type') ?? '';
          if (res.ok && !ct.includes('text/html')) {
            await targetCache.put(u, res);
          } else {
            failed++;
          }
        }
      } catch {
        failed++;
      } finally {
        done++;
        emit();
      }
    }
  };

  const concurrency = 6;
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
  return getBrowserGameCacheStatus(gameId);
}

export async function clearBrowserGameCache(gameId: string): Promise<BrowserGameCacheStatus> {
  const pack = getBrowserGamePack(gameId);
  if (!pack || !hasBrowserCacheSupport()) {
    return getBrowserGameCacheStatus(gameId);
  }
  try {
    const [assetCache, dataCache] = await Promise.all([
      window.caches.open(GAME_ASSET_CACHE),
      window.caches.open(GAME_DATA_CACHE),
    ]);
    await Promise.all(
      pack.urls.map((u) => (cacheNameFor(u) === GAME_DATA_CACHE ? dataCache : assetCache).delete(u)),
    );
  } catch { /* ignore */ }
  return getBrowserGameCacheStatus(gameId);
}
