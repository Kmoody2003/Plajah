// Standalone Vite config for Plajah XR (Apex VR).
// - Dev server runs on strict port 4350.
// - Production output writes ONLY to public/games/apex/vr/ (never public/games/apex/play/).
// - Aliases all three.js imports to three-xr (0.188.0) and blocks iwer in production builds.
import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const MIME = {
  '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.js': 'application/javascript',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.json': 'application/json',
};

function mountStaticDir(prefix, rootDir) {
  const absRoot = path.resolve(rootDir);
  return {
    name: `xr-mount-${prefix}`,
    configureServer(server) {
      server.middlewares.use(prefix, (req, res, next) => {
        const raw = (req.url || '/').split('?')[0];
        let rel = '';
        try {
          rel = decodeURIComponent(raw).replace(/^\/+/, '');
        } catch {
          next();
          return;
        }
        const full = path.resolve(absRoot, rel);
        if (
          (full !== absRoot && !full.startsWith(absRoot + path.sep)) ||
          !fs.existsSync(full) ||
          fs.statSync(full).isDirectory()
        ) {
          next();
          return;
        }
        const ext = path.extname(full).toLowerCase();
        res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=600');
        fs.createReadStream(full).pipe(res);
      });
    },
  };
}

function cleanViteAssetsOnly(targetOutDir) {
  return {
    name: 'xr-clean-vite-assets-only',
    buildStart() {
      const assetsDir = path.join(targetOutDir, 'assets');
      if (fs.existsSync(assetsDir)) {
        fs.rmSync(assetsDir, { recursive: true, force: true });
      }
      const htmlPath = path.join(targetOutDir, 'vr.html');
      if (fs.existsSync(htmlPath)) {
        fs.rmSync(htmlPath, { force: true });
      }
    },
  };
}

const here = path.dirname(
  new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
);
const repoRoot = path.resolve(here, '../..');
const threeXrRoot = path.resolve(repoRoot, 'node_modules/three-xr');
const outDir = path.resolve(repoRoot, 'public/games/apex/vr');
const forbiddenPlayDir = path.resolve(repoRoot, 'public/games/apex/play');

if (
  path.resolve(outDir) === path.resolve(forbiddenPlayDir) ||
  path.resolve(outDir).startsWith(path.resolve(forbiddenPlayDir) + path.sep)
) {
  throw new Error('vite.xr.config.mjs must never write to public/games/apex/play/');
}

function redirectRootToVr() {
  return {
    name: 'xr-root-redirect',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || '/';
        const qIndex = rawUrl.indexOf('?');
        const pathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
        const query = qIndex >= 0 ? rawUrl.slice(qIndex) : '';
        if (pathname === '/' || pathname === '/index.html') {
          res.statusCode = 302;
          res.setHeader('Location', `/vr.html${query}`);
          res.end();
          return;
        }
        next();
      });
    },
  };
}

function xrIsolationGuard(isBuild) {
  const forbiddenThreeDir = path
    .resolve(repoRoot, 'node_modules/three')
    .replace(/\\/g, '/')
    .toLowerCase();
  const emulateModulePath = path
    .resolve(repoRoot, 'playkit/xr/emulate.ts')
    .replace(/\\/g, '/')
    .toLowerCase();
  const VIRTUAL_EMULATE_STUB = '\0plajah-xr-emulate-prod-stub';

  return {
    name: 'xr-isolation-guard',
    enforce: 'pre',
    resolveId(id, importer) {
      if (isBuild) {
        if (id === 'iwer' || id.startsWith('iwer/')) {
          throw new Error(
            `Production XR build must not import "${id}" (development emulator only).`,
          );
        }
        // Replace dev-only playkit/xr/emulate with a zero-dependency stub in production builds
        // so Rollup never resolves or bundles iwer.
        if (importer) {
          const resolved = path
            .resolve(path.dirname(importer.split('?')[0]), id)
            .replace(/\\/g, '/')
            .toLowerCase();
          if (
            resolved === emulateModulePath ||
            `${resolved}.ts` === emulateModulePath
          ) {
            return VIRTUAL_EMULATE_STUB;
          }
        }
      }
      return null;
    },
    load(id) {
      if (id === VIRTUAL_EMULATE_STUB) {
        return `
export function parseEmulatePreset() { return null; }
export async function maybeInstallXrEmulator() { return null; }
`;
      }
      const normalized = id.split('?')[0].replace(/\\/g, '/').toLowerCase();
      if (
        normalized === forbiddenThreeDir ||
        normalized.startsWith(`${forbiddenThreeDir}/`)
      ) {
        throw new Error(
          `XR bundle attempted to load repo three (0.184) instead of three-xr (0.188): ${id}`,
        );
      }
      if (isBuild && normalized.includes('/node_modules/iwer/')) {
        throw new Error(
          `Production XR build attempted to load iwer module: ${id}`,
        );
      }
      return null;
    },
  };
}

export default defineConfig(({ command }) => {
  const isBuild = command === 'build';

  return {
    plugins: [
      xrIsolationGuard(isBuild),
      redirectRootToVr(),
      mountStaticDir('/games/apex', path.resolve(repoRoot, 'public/games/apex')),
      mountStaticDir('/draco', path.resolve(repoRoot, 'public/draco')),
      ...(isBuild ? [cleanViteAssetsOnly(outDir)] : []),
    ],
    root: here,
    base: isBuild ? '/games/apex/vr/' : '/',
    // Never point publicDir at the repo-wide public/ tree (Vite 6 crawls it recursively on dev startup).
    // Stage 3 course packs and assets will be served via scoped middleware from public/games/apex/.
    publicDir: false,
    cacheDir: path.resolve(repoRoot, 'node_modules/.vite-apex-xr'),
    css: {
      postcss: {
        plugins: [],
      },
    },
    resolve: {
      alias: [
        {
          find: /^three\/webgpu$/,
          replacement: path.join(threeXrRoot, 'build/three.webgpu.js'),
        },
        {
          find: /^three\/tsl$/,
          replacement: path.join(threeXrRoot, 'build/three.tsl.js'),
        },
        {
          find: /^three\/addons\/(.*)$/,
          replacement: path.join(threeXrRoot, 'examples/jsm/$1'),
        },
        {
          find: /^three\/examples\/jsm\/(.*)$/,
          replacement: path.join(threeXrRoot, 'examples/jsm/$1'),
        },
        {
          find: /^three$/,
          replacement: path.join(threeXrRoot, 'build/three.module.js'),
        },
      ],
    },
    optimizeDeps: {
      entries: [path.resolve(here, 'vr.html')],
      exclude: ['three', 'three/webgpu', 'three/tsl'],
    },
    server: {
      host: '127.0.0.1',
      port: 4350,
      strictPort: true,
      fs: {
        allow: [repoRoot],
      },
    },
    build: {
      outDir,
      // Preserve baked course packs in public/games/apex/vr/courses/ across rebuilds
      emptyOutDir: false,
      target: 'es2022',
      chunkSizeWarningLimit: 4000,
      rollupOptions: {
        input: {
          vr: path.resolve(here, 'vr.html'),
        },
      },
    },
  };
});
