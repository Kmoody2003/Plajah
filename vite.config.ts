import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { watchIgnored } from './vite.watch-ignore.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// The boot splash shows the app version. One source of truth: the Windows package manifest (so the
// splash always matches the installed MSIX), overridable with PJ_VERSION, plus the git short sha.
function pjBootVersion(): string {
  try {
    if (process.env.PJ_VERSION) return process.env.PJ_VERSION;
    const m = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'windows-native/Plajah.WinUI/Package.appxmanifest'), 'utf8');
    const v = /<Identity[^>]*\sVersion="(\d+\.\d+\.\d+)(?:\.\d+)?"/.exec(m)?.[1];
    let sha = '';
    try { sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* not a git checkout */ }
    return v ? `${v}${sha ? ` · ${sha}` : ''}` : (sha || 'dev');
  } catch { return 'dev'; }
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      // Isolate the main app from standalone previews with different dependency graphs.
      cacheDir: 'node_modules/.vite-plajah',
      server: {
        // Honor a PORT assigned by the harness (autoPort) so a second dev server
        // can run alongside one already holding 3000; defaults to 3000 otherwise.
        port: Number(process.env.PORT) || 3000,
        host: '0.0.0.0',
        hmr: false,
        // Don't watch non-source trees (see vite.watch-ignore.mjs — a full-root watch leaked ~120k handles).
        watch: { ignored: [watchIgnored] },
      },
      plugins: [
        { name: 'pj-boot-version', transformIndexHtml: (html: string) => html.replace('__PJ_VERSION__', pjBootVersion()) },
        {
          // pdf.js decoders (JPEG 2000 / colour wasm), standard fonts, CMaps and ICC profiles → dist/pdfjs.
          // services/pdfjsAssets.ts points every PDF open here; without them scanned PDFs draw blank white.
          // Same-origin and inside dist, so the web build and the desktop app's offline wwwroot both carry them.
          name: 'pj-pdfjs-assets',
          apply: 'build',
          writeBundle(options) {
            const outDir = options.dir || path.resolve(__dirname, 'dist');
            const src = path.resolve(__dirname, 'node_modules/pdfjs-dist');
            for (const sub of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
              const from = path.join(src, sub);
              if (fs.existsSync(from)) fs.cpSync(from, path.join(outDir, 'pdfjs', sub), { recursive: true });
              else this.warn(`pdfjs-dist/${sub} missing — scanned PDFs will draw blank`);
            }
          },
        },
        {
          name: 'pj-dev-proxy',
          configureServer(server) {
            server.middlewares.use('/api/proxy', async (req, res, next) => {
              try {
                const reqUrl = new URL(req.url || '', 'http://localhost');
                const target = reqUrl.searchParams.get('url');
                if (!target || !/^https?:\/\//i.test(target)) {
                  res.statusCode = 400;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: 'Valid http/https url parameter required' }));
                  return;
                }
                const upstream = await fetch(target, {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (compatible; Plajah/1.0)',
                    'Accept': '*/*',
                  },
                  redirect: 'follow',
                });
                res.statusCode = upstream.status;
                const ct = upstream.headers.get('content-type');
                const cl = upstream.headers.get('content-length');
                if (ct) res.setHeader('Content-Type', ct);
                if (cl) res.setHeader('Content-Length', cl);
                res.setHeader('Access-Control-Allow-Origin', '*');
                const buf = Buffer.from(await upstream.arrayBuffer());
                res.end(buf);
              } catch (err: any) {
                if (!res.headersSent) {
                  res.statusCode = 502;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: err?.message || 'Proxy fetch failed' }));
                } else {
                  next();
                }
              }
            });
          },
        },
        react(), 
        tailwindcss(),
        VitePWA({
          // 'prompt' (NOT autoUpdate). autoUpdate force-reloads the whole page the
          // instant any new deploy lands — interrupting video/audio/games/uploads
          // mid-session, which reads as the platform "randomly reloading". It also
          // bypassed the careful update logic in index.tsx. In 'prompt' mode the new
          // version is fetched and WAITS; index.tsx applies it only on a clean load
          // (page <6s old + nothing playing) or the next time the app is opened
          // fresh — so updates are invisible and never reload an active session.
          registerType: 'prompt',
          // Never run a service worker in dev. Otherwise a Workbox SW shadows the
          // Vite dev server — it answers /assets/* from its precache (CacheFirst),
          // so you edit source and the browser keeps serving the last prod build.
          devOptions: { enabled: false },
          includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
          manifest: {
            name: "Plajah",
            short_name: "Plajah",
            theme_color: "#020202",
            background_color: "#020202",
            display: "standalone",
            orientation: "portrait",
            start_url: "/",
            icons: [
              {
                src: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Circle-icons-dev.svg/192px-Circle-icons-dev.svg.png",
                sizes: "192x192",
                type: "image/png",
                purpose: "any maskable"
              },
              {
                src: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Circle-icons-dev.svg/512px-Circle-icons-dev.svg.png",
                sizes: "512x512",
                type: "image/png"
              }
            ]
          },
          workbox: {
            // 8 MiB, not 5. The main bundle is ~5.25 MB and this is a HARD failure, not a
            // warning: when an asset exceeds it, vite-plugin-pwa aborts the build with an
            // empty "error during build: Error:" that names no file and no cause.
            //
            // The old 5 MiB ceiling left ~0.1% of headroom, so the bundle crossed it on an
            // ordinary commit and every master deploy failed from 18e962c onward. It was
            // invisible locally because an uncommitted working tree happened to land 5 KB
            // UNDER the line while the committed tree landed 2.7 KB over — the build passed
            // on disk and failed in CI on the same commit.
            //
            // Raising it preserves the original intent (precache the app shell). It does not
            // remove the underlying issue: the main chunk is large and growing, and wants
            // real code-splitting rather than a higher ceiling each time it grows.
            maximumFileSizeToCacheInBytes: 64 * 1024 * 1024,
            cleanupOutdatedCaches: true,
            navigateFallback: null,
            // Keep the optional Basic Pitch model + TensorFlow.js OUT of the install
            // precache so they only download when a user actually taps "Enhance with
            // AI". They're cached on first real fetch by the runtime rules below.
            globIgnores: [
              '**/register_all_kernels-*.js',
              '**/basicPitchBackend-*.js',
              'models/basic-pitch/**',
              '**/models/basic-pitch/**',
              'models/onnx-community/**',
              '**/models/onnx-community/**',
              'ort/**',
              '**/ort/**',
              '**/*.onnx',
              // Verovio (~8 MB) + ONNX Runtime wasm (~27 MB) are lazy, optional features —
              // keep them OUT of the install precache (they exceed the size limit and would
              // bloat every install). Cached on first real use by the runtime rule below.
              '**/verovio-*.js',
              '**/ort-*.wasm',
              '**/ort-*.mjs',
              '**/ort.bundle*.js',
              '**/on_device_generation_showcase.html',
              '**/full_graphic_novel_production_reader.html',
              // Ravencrest ships often and is big: precaching it pinned players to the old game until
              // they accepted the site update prompt. It loads from the network (HTTP cache) instead.
              'games/**',
              // Themed-show photo plates + loops (~70 MB) load only when a show uses them.
              'slideshow/**',
              // 500-odd single-effect wasms, about 15 MB in all; each loads when first added to a rack.
              'airwindows/**',
            ],
            runtimeCaching: [
              {
                // Preserve bundled edition files after first access so all chapters
                // remain readable offline, alongside the section-level IndexedDB cache.
                urlPattern: ({ url }: { url: URL }) => url.pathname.startsWith('/sacred/'),
                handler: 'StaleWhileRevalidate' as const,
                options: { cacheName: 'plajah-sacred-editions', expiration: { maxEntries: 160, maxAgeSeconds: 60 * 60 * 24 * 365 } },
              },
              {
                // Lazy ML/engraving assets (tfjs, Basic Pitch, Verovio, ONNX Runtime, Whisper): cache on first use.
                urlPattern: ({ url }: { url: URL }) =>
                  url.pathname.startsWith('/models/') ||
                  url.pathname.startsWith('/ort/') ||
                  /register_all_kernels-|basicPitchBackend-|verovio-|ort-|ort\.bundle/.test(url.pathname),
                handler: 'CacheFirst' as const,
                options: { cacheName: 'plajah-ml', expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 365 } },
              },
              {
                // Game entry HTML (/games/**/*.html and /games/**/ directory routes like /games/era-clash/3d/play/):
                // ALWAYS fetch fresh from network first for both top-level documents and embedded iframes so mobile
                // browsers never get stuck serving an older cached game version or deleted hashed JS chunks.
                urlPattern: ({ request, url }: { request: Request; url: URL }) =>
                  (request.destination === 'document' || request.destination === 'iframe' || request.mode === 'navigate') &&
                  url.pathname.startsWith('/games/') &&
                  (url.pathname.endsWith('.html') || url.pathname.endsWith('/')),
                handler: 'NetworkFirst' as const,
                options: {
                  cacheName: 'plajah-game-html-v2',
                  networkTimeoutSeconds: 8,
                  expiration: { maxEntries: 16, maxAgeSeconds: 60 * 30 }
                }
              },
              {
                // HTML documents: always hit network first. Falls back to cache only when offline.
                // Combined with no-cache HTTP headers this guarantees users see new deploys.
                urlPattern: ({ request }: { request: Request }) => request.destination === 'document',
                handler: 'NetworkFirst' as const,
                options: {
                  cacheName: 'plajah-html',
                  networkTimeoutSeconds: 8,
                  expiration: { maxEntries: 5, maxAgeSeconds: 60 * 60 * 24 }
                }
              },
              {
                // Hashed JS/CSS: content hash changes on every deploy so CacheFirst is safe.
                // Server also sends immutable headers for these.
                urlPattern: ({ request, url }: { request: Request; url: URL }) =>
                  (request.destination === 'script' || request.destination === 'style') &&
                  url.pathname.startsWith('/assets/'),
                handler: 'CacheFirst' as const,
                options: {
                  cacheName: 'plajah-assets',
                  expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 }
                }
              },
              {
                // Hashed game JS/CSS/WASM bundles (/games/*/play/assets/*-<hash>.*): immutable per deploy.
                // Game HTML stays NetworkFirst above so players always receive new game deploys immediately.
                urlPattern: ({ url }: { url: URL }) =>
                  /^\/games\/.+\/play\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/.test(url.pathname),
                handler: 'CacheFirst' as const,
                options: {
                  cacheName: 'plajah-game-bundles',
                  expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 90 }
                }
              },
              {
                // Browser-first game asset cache (models, textures, heightmaps, WASM decoders): instant local
                // reload on repeat visits while quietly refreshing updated art in the background. Shared with
                // services/gamePackages/browserCache.ts ("Fast-load browser cache").
                urlPattern: ({ url }: { url: URL }) =>
                  url.pathname.startsWith('/games/') &&
                  /\.(?:glb|gltf|bin|ktx2|webp|jpe?g|png|svg|u16|f32|dsgz|wasm|vrm|bvh|hdr)$/i.test(url.pathname),
                handler: 'StaleWhileRevalidate' as const,
                options: {
                  cacheName: 'plajah-game-assets-v1',
                  expiration: { maxEntries: 900, maxAgeSeconds: 60 * 60 * 24 * 30 }
                }
              },
              {
                // Game region/manifest JSONs: instant local read on repeat boot + background refresh.
                urlPattern: ({ url }: { url: URL }) =>
                  url.pathname.startsWith('/games/') && url.pathname.endsWith('.json'),
                handler: 'StaleWhileRevalidate' as const,
                options: {
                  cacheName: 'plajah-game-data-v1',
                  expiration: { maxEntries: 160, maxAgeSeconds: 60 * 60 * 24 * 14 }
                }
              },
              {
                urlPattern: ({ url }: { url: URL }) =>
                  url.origin === 'https://fonts.googleapis.com' ||
                  url.origin === 'https://fonts.gstatic.com',
                handler: 'CacheFirst' as const,
                options: { cacheName: 'plajah-fonts', expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 } }
              }
            ]
          }
        })
      ],
      define: {
        // App version for in-app display (launcher header). Same source as the boot splash.
        __PJ_VERSION__: JSON.stringify(pjBootVersion()),
        // SECURITY: never inject real keys here — anything defined is baked into the
        // public bundle. A Gemini key shipped this way was reported leaked and revoked
        // by Google (2026-08-28). Browser code must call the server proxies instead.
        'process.env.API_KEY': JSON.stringify(''),
        'process.env.GEMINI_API_KEY': JSON.stringify('')
      },
      // Module workers (e.g. the Melos composer council) code-split their imports; Vite's default
      // 'iife' worker output can't, and fails the whole production build.
      worker: { format: 'es' },
      build: {
        // AudioWorklet processors must stay REAL FILES. Small assets are inlined as data: URLs
        // by default, which changes addModule()'s behaviour between dev (a served URL) and prod
        // (an opaque-origin data: URL) — the exact dev/prod divergence that makes worklet bugs
        // only appear in production. Melos Beats' clock is ~1.5KB, well under the inline limit,
        // so it has to be excluded explicitly.
        assetsInlineLimit: (filePath: string) => (filePath.endsWith('.worklet.js') ? false : undefined),
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
          // jsmediatags' package.json `browser` field points to dist/jsmediatags.js
          // which doesn't exist (only dist/jsmediatags.min.js ships) — alias the bare
          // import to the real file so Vite can resolve it in the browser.
          'jsmediatags': path.resolve(__dirname, 'node_modules/jsmediatags/dist/jsmediatags.min.js'),
        },
        // Force a single @firebase/app instance. Without this, Vite can
        // pre-bundle firebase/app-check into a separate chunk carrying its own
        // @firebase/app copy, so App Check registers into a different component
        // container than initializeApp() used → "Component app-check has not
        // been registered yet".
        // Force a single @firebase/app instance (App Check) AND a single
        // TensorFlow.js instance. Without the tfjs dedupe, Vite pre-bundles
        // @tensorflow/tfjs and @spotify/basic-pitch's tfjs separately, so two
        // copies register their WebGL kernels ("kernel already registered")
        // and a GraphModel from one copy operates on tensors from the other →
        // unstable / hanging inference.
        dedupe: [
          'react', 'react-dom',
          'firebase', '@firebase/app', '@firebase/app-check',
          '@tensorflow/tfjs', '@tensorflow/tfjs-core',
          '@tensorflow/tfjs-backend-webgl', '@tensorflow/tfjs-backend-cpu',
        ],
      },
      optimizeDeps: {
        // Standalone HTML previews have their own Vite configurations.
        entries: ['index.html'],
        // Pre-bundle App Check alongside the other firebase modules so they
        // share one optimized firebase/app dependency. Pre-bundle tfjs +
        // basic-pitch together so they share ONE tfjs instance.
        include: [
          'react',
          'react-dom',
          'react-dom/client',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
          'motion/react',
          'lucide-react',
          'three',
          'firebase/app',
          'firebase/app-check',
          'firebase/auth',
          'firebase/firestore',
          'firebase/storage',
          '@tensorflow/tfjs',
          '@spotify/basic-pitch',
        ],
        // Verovio ships an embedded-WASM ESM module; let Vite serve it as-is instead of
        // pre-bundling. onnxruntime-web (on-device Demucs) ships wasm/worker assets that must
        // not be pre-bundled either.
        // @ffmpeg/ffmpeg finds its worker relative to its own file, which pre-bundling breaks.
        exclude: ['verovio', 'onnxruntime-web', '@ffmpeg/ffmpeg', '@ffmpeg/util'],
      },
    };
});
