import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildForgeCatalog,
  estimateForgeCredits,
  filterForgeModels,
  resolveDefaultForgeModel,
} from '../services/forge/forgeCatalog';

test('buildForgeCatalog unites Local AI packages (0 cr) and Cloud engines cleanly', () => {
  const models = buildForgeCatalog({
    installedLocalIds: { flux3_klein: true, supir_detail: true, kokoro_82m: true },
  });

  const locals = models.filter((m) => m.runtime === 'local');
  const clouds = models.filter((m) => m.runtime === 'cloud');
  assert.ok(locals.length >= 8, 'should expose local diffusion/upscale/video/voice models');
  assert.ok(clouds.length >= 12, 'should expose cloud image/upscale/video/voice engines');

  for (const l of locals) {
    assert.equal(l.creditsPerUnit, 0);
    assert.equal(l.allowed, true);
  }

  const flux3 = models.find((m) => m.id === 'local:flux3_klein');
  assert.ok(flux3 && flux3.installed === true);

  const cloudUpscale = models.find((m) => m.id === 'cloud:creative-upscale');
  assert.ok(cloudUpscale && cloudUpscale.modality === 'upscale' && cloudUpscale.creditsPerUnit === 12);
});

test('resolveDefaultForgeModel prefers installed Local GPU when online, else Cloud', () => {
  const models = buildForgeCatalog({ installedLocalIds: { flux3_klein: true, supir_detail: true } });

  const imgOnline = resolveDefaultForgeModel(models, true, 'image');
  assert.equal(imgOnline?.id, 'local:flux3_klein');

  const imgOffline = resolveDefaultForgeModel(models, false, 'image');
  assert.equal(imgOffline?.runtime, 'cloud');
  assert.equal(imgOffline?.backendId, 'pro-image');

  const upOnline = resolveDefaultForgeModel(models, true, 'upscale');
  assert.equal(upOnline?.id, 'local:supir_detail');

  const upOffline = resolveDefaultForgeModel(models, false, 'upscale');
  assert.equal(upOffline?.id, 'cloud:creative-upscale');
});

test('estimateForgeCredits charges 0 for local models and accurate credits for cloud runs', () => {
  const models = buildForgeCatalog({ installedLocalIds: { flux3_klein: true } });
  const local = models.find((m) => m.id === 'local:flux3_klein')!;
  const proImg = models.find((m) => m.id === 'cloud:pro-image')!;
  const motion = models.find((m) => m.id === 'cloud:motion')!;
  const voice = models.find((m) => m.id === 'cloud:voice')!;

  assert.equal(estimateForgeCredits(local, { count: 4 }), 0);
  assert.equal(estimateForgeCredits(proImg, { count: 4 }), 40);
  assert.equal(estimateForgeCredits(motion, { seconds: 6, resolution: '1080p' }), 150);
  assert.equal(estimateForgeCredits(voice, { textLength: 1800 }), 18);
});

test('filterForgeModels filters cleanly by runtime and modality', () => {
  const models = buildForgeCatalog();
  const localVideos = filterForgeModels(models, { runtime: 'local', modality: 'video' });
  assert.ok(localVideos.length >= 2);
  assert.ok(localVideos.every((m) => m.runtime === 'local' && m.modality === 'video'));
});
