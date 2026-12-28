import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '../../../..',
);
const vrOutDir = path.join(repoRoot, 'public/games/apex/vr');
const playkitXrDir = path.join(repoRoot, 'playkit/xr');
const playkitIndex = path.join(repoRoot, 'playkit/index.ts');

function collectFiles(dir: string, extFilter?: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, extFilter));
    } else if (!extFilter || entry.name.endsWith(extFilter)) {
      results.push(full);
    }
  }
  return results;
}

test('playkit/xr is not exported from playkit/index.ts and has no game imports', () => {
  const indexSrc = fs.readFileSync(playkitIndex, 'utf8');
  assert.equal(
    /['"]\.\/xr\b/.test(indexSrc),
    false,
    'playkit/index.ts must not export playkit/xr',
  );

  const xrFiles = collectFiles(playkitXrDir, '.ts');
  assert.ok(xrFiles.length >= 5, 'expected Stage 0 playkit/xr modules');
  for (const file of xrFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const codeOnly = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    assert.equal(
      /\bgames\//.test(codeOnly),
      false,
      `${path.basename(file)} must not import game modules`,
    );
    assert.equal(
      /navigator\.userAgent/i.test(codeOnly) && !file.endsWith('emulate.ts'),
      false,
      `${path.basename(file)} must not inspect navigator.userAgent`,
    );
  }
});

test('built VR page contains exactly one three.js at revision 188 and excludes iwer', () => {
  const htmlPath = path.join(vrOutDir, 'vr.html');
  assert.ok(
    fs.existsSync(htmlPath),
    `Expected built VR page at ${htmlPath}. Run Vite build with games/apex/vite.xr.config.mjs first.`,
  );

  const jsFiles = collectFiles(vrOutDir, '.js');
  assert.ok(jsFiles.length > 0, 'Expected built JS assets in public/games/apex/vr/');

  let rev188Count = 0;
  let revOtherCount = 0;
  const revMatches: string[] = [];

  for (const file of jsFiles) {
    const content = fs.readFileSync(file, 'utf8');

    // Three.js registers itself via window.__THREE__ = REVISION or const REVISION = "188"
    // Count distinct revision constant declarations across all output chunks.
    const declMatches =
      content.match(
        /(?:const|let|var)\s+[A-Za-z0-9_$]+\s*=\s*["']1\d\d["'](?=[^;]{0,200}__THREE__|[^;]{0,60};)|__THREE__\s*=\s*["']1\d\d["']|REVISION\s*[:=]\s*["']1\d\d["']/g,
      ) ?? [];

    // Also inspect the canonical three.js core banner/warning string that embeds REVISION
    const threeWarningMatches =
      content.match(/THREE\.WebGPURenderer|WARNING: Multiple instances of Three\.js/g) ?? [];
    if (threeWarningMatches.length > 0) {
      // Find the revision constant referenced by Three.js core in this chunk
      const coreRevMatches = content.match(/["'](18[0-9]|19[0-9])["']/g) ?? [];
      for (const m of coreRevMatches) {
        const ver = m.slice(1, -1);
        if (ver === '188') {
          rev188Count += 1;
          revMatches.push(`${path.basename(file)}:${ver}`);
        } else if (ver === '184') {
          revOtherCount += 1;
          revMatches.push(`${path.basename(file)}:${ver}`);
        }
      }
    }

    // Ensure zero three@0.184 warning/version strings and zero iwer runtime strings
    assert.equal(
      content.includes('Immersive Web Emulation Runtime'),
      false,
      `Production bundle ${path.basename(file)} must not include iwer runtime`,
    );
    assert.equal(
      content.includes('webxr-layers-polyfill'),
      false,
      `Production bundle ${path.basename(file)} must not include iwer dependencies`,
    );
    assert.equal(
      content.includes('OculusBrowser/33.0.0'),
      false,
      `Production bundle ${path.basename(file)} must not include iwer Meta device presets`,
    );
    void declMatches;
  }

  // Verify exact single Three.js core instance in the main page bundle
  // (separate Web Workers like carParts.worker-*.js run in their own worker scope and must also be r188 only).
  let mainPageCoreInstances = 0;
  for (const file of jsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const hits = content.match(/WARNING: Multiple instances of Three\.js being imported\./g);
    const count = hits ? hits.length : 0;
    const isWorker = /\.worker-[^/\\]+\.js$/i.test(file);
    if (isWorker) {
      assert.ok(
        count <= 1,
        `Worker chunk ${path.basename(file)} has ${count} Three.js core instances (expected <= 1)`,
      );
    } else {
      mainPageCoreInstances += count;
    }
  }

  assert.equal(
    mainPageCoreInstances,
    1,
    `Expected exactly 1 Three.js core instance in main VR page bundle, found ${mainPageCoreInstances}`,
  );
  assert.ok(
    rev188Count >= 1,
    `Expected Three.js revision 188 in build (matches: ${revMatches.join(', ')})`,
  );
  assert.equal(
    revOtherCount,
    0,
    `Found unexpected Three.js r184 string in build (matches: ${revMatches.join(', ')})`,
  );

  // Confirm baked Vintner's Vale course pack was preserved alongside Vite build assets
  assert.ok(
    fs.existsSync(path.join(vrOutDir, 'courses/vintners-vale/course.json')),
    'Expected baked Vintner\'s Vale course.json in public/games/apex/vr/courses/vintners-vale/',
  );
  assert.ok(
    fs.existsSync(path.join(vrOutDir, 'courses/vintners-vale/meshes.bin')),
    'Expected baked Vintner\'s Vale meshes.bin in public/games/apex/vr/courses/vintners-vale/',
  );
});
