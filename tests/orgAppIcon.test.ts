import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOrgManifest, injectOrgHead, orgIdFromPath, shortNameFor, cleanThemeColor, installRouteFor } from '../services/orgAppIcon';

const icon = { icon192: 'https://cdn.example/a192.png', icon512: 'https://cdn.example/a512.png', maskable512: 'https://cdn.example/m512.png', apple180: 'https://cdn.example/a180.png', themeColor: '#123ABC', updatedAt: 1 };

test('the org manifest is its own install: own id + scope, org icons, opens the org page', () => {
  const m = buildOrgManifest({ id: 'abc123XYZ', name: 'Grace Fellowship Church', appIcon: icon });
  assert.equal(m.id, '/org/abc123XYZ');
  assert.equal(m.scope, '/org/abc123XYZ');
  assert.equal(m.start_url, '/org/abc123XYZ?source=pwa');
  assert.equal(m.display, 'standalone');
  assert.equal(m.theme_color, '#123abc');
  assert.deepEqual(m.icons.map(i => i.purpose), ['any', 'any', 'maskable']);
});

test('no custom icon yet falls back to the Plajah icon so install still works', () => {
  const m = buildOrgManifest({ id: 'abc123XYZ', name: 'Grace' });
  assert.ok(m.icons[0].src.startsWith('/plajah-app-icon'));
});

test('icon URLs must be https: no javascript:, no quotes', () => {
  const m = buildOrgManifest({ id: 'abc123XYZ', appIcon: { icon192: 'javascript:alert(1)', icon512: 'https://x/"y.png' } as any });
  assert.ok(m.icons.every(i => i.src.startsWith('/plajah-app-icon')));
});

test('label: admin short name, else the org name cut at a word', () => {
  assert.equal(shortNameFor({ name: 'Grace Fellowship Church' }), 'Grace');
  assert.equal(shortNameFor({ name: 'New Hope Detroit' }), 'New Hope');
  assert.equal(shortNameFor({ name: 'Bethel' }), 'Bethel');
  assert.equal(shortNameFor({ name: 'Grace Fellowship Church', appIcon: { shortName: 'GFC' } }), 'GFC');
});

test('org address parsing', () => {
  assert.equal(orgIdFromPath('/org/abc123XYZ'), 'abc123XYZ');
  assert.equal(orgIdFromPath('/org/abc123XYZ/'), 'abc123XYZ');
  assert.equal(orgIdFromPath('/org/a b'), null);
  assert.equal(orgIdFromPath('/org/abc/extra'), null);
  assert.equal(orgIdFromPath('/profile/abc123'), null);
});

test('head injection swaps manifest, iOS icon and title, and escapes the name', () => {
  const shell = '<html><head><title>Plajah</title><link rel="manifest" href="/manifest.json"><link rel="apple-touch-icon" href="/x.png"><meta name="theme-color" content="#000"></head><body></body></html>';
  const out = injectOrgHead(shell, { id: 'abc123XYZ', name: 'St. <Mark>\'s & Co', appIcon: icon });
  assert.ok(!out.includes('/manifest.json'));
  assert.ok(out.includes('/api/org-app/abc123XYZ/manifest.webmanifest'));
  assert.ok(out.includes('href="https://cdn.example/a180.png"'));
  assert.ok(out.includes('<title>St. &lt;Mark&gt;\'s &amp; Co</title>'));
  assert.equal((out.match(/rel="manifest"/g) || []).length, 1);
  assert.equal((out.match(/<title>/g) || []).length, 1);
});

test('colour and device routing', () => {
  assert.equal(cleanThemeColor('#ABCDEF'), '#abcdef');
  assert.equal(cleanThemeColor('red'), undefined);
  assert.equal(installRouteFor({ androidApp: true, windowsApp: false, ios: false, canPrompt: true }), 'android-app');
  assert.equal(installRouteFor({ androidApp: false, windowsApp: true, ios: false, canPrompt: false }), 'windows-app');
  assert.equal(installRouteFor({ androidApp: false, windowsApp: false, ios: true, canPrompt: false }), 'ios-share');
  assert.equal(installRouteFor({ androidApp: false, windowsApp: false, ios: false, canPrompt: true }), 'browser-prompt');
  assert.equal(installRouteFor({ androidApp: false, windowsApp: false, ios: false, canPrompt: false }), 'browser-menu');
});
