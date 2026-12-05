import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLaunch, appForRelease, openFrontRow, readSocialReturn, markSocialReturn, clearSocialReturn, LAUNCH_APPS, type LaunchApp } from '../services/social/launch';
import { experienceView } from '../src/lib/launchTarget';

// node has no sessionStorage/window: give launch.ts small stand-ins.
const store = new Map<string, string>();
(globalThis as any).sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};
(globalThis as any).window = new EventTarget();
(globalThis as any).CustomEvent ??= class extends Event { detail: unknown; constructor(n: string, o?: { detail?: unknown }) { super(n); this.detail = o?.detail; } };

test('every app home and maker slug maps to a real view', () => {
  for (const app of Object.keys(LAUNCH_APPS) as LaunchApp[]) {
    assert.ok(experienceView(LAUNCH_APPS[app].slug), `${app} home`);
    assert.ok(experienceView(LAUNCH_APPS[app].createSlug), `${app} create`);
  }
  assert.equal(experienceView('games'), 'GAMES');
  assert.equal(experienceView('chora'), 'MUSIC');
  assert.equal(experienceView('reello'), 'VIDEOS');
  assert.equal(experienceView('cinema'), 'MOVIES_TV');
  assert.equal(experienceView('lorea'), 'BOOKS');
  assert.equal(experienceView('chora_studio'), 'MELOS');
  assert.equal(experienceView('lorea_studio'), 'BOOK_STUDIO');
});

test('home launches open the app by slug', () => {
  assert.deepEqual(resolveLaunch({ app: 'cinema' }), { kind: 'experience', slug: 'cinema' });
});

test('item launches use each app\'s own deep link', () => {
  assert.deepEqual(resolveLaunch({ app: 'chora', id: 'a1' }), { kind: 'navigate', target: 'PLAYER', params: { albumId: 'a1' } });
  assert.deepEqual(resolveLaunch({ app: 'reello', id: 'v1' }), { kind: 'navigate', target: 'RELLO', params: { videoId: 'v1' } });
  assert.deepEqual(resolveLaunch({ app: 'cinema', id: 'm1' }), { kind: 'event', name: 'plajah:open-movie', detail: { id: 'm1' } });
  assert.deepEqual(resolveLaunch({ app: 'lorea', id: 'b1' }), { kind: 'event', name: 'plajah:open-book', detail: { id: 'b1' } });
});

test('create goes to each maker; Reello opens its upload studio over the Reello feed', () => {
  assert.deepEqual(resolveLaunch({ app: 'chora', intent: 'create' }), { kind: 'experience', slug: 'chora_studio' });
  assert.deepEqual(resolveLaunch({ app: 'lorea', intent: 'create' }), { kind: 'experience', slug: 'lorea_studio' });
  assert.deepEqual(resolveLaunch({ app: 'reello', intent: 'create' }), { kind: 'event', name: 'reello:open-uploader', detail: {}, thenSlug: 'reello' });
  // create wins over id
  assert.equal(resolveLaunch({ app: 'chora', id: 'x', intent: 'create' }).kind, 'experience');
});

test('the way back is remembered for 30 minutes, then forgotten', () => {
  clearSocialReturn();
  assert.equal(readSocialReturn(), null);
  markSocialReturn('chora');
  const r = readSocialReturn();
  assert.equal(r?.app, 'chora');
  assert.equal(readSocialReturn(r!.at + 29 * 60_000)?.app, 'chora');
  assert.equal(readSocialReturn(r!.at + 31 * 60_000), null);
  clearSocialReturn();
  assert.equal(readSocialReturn(), null);
});

test('releases open in the app that owns their type', () => {
  assert.equal(appForRelease('MUSIC'), 'chora');
  assert.equal(appForRelease('VIDEO'), 'cinema');
  assert.equal(appForRelease('BOOK'), 'lorea');
  assert.equal(appForRelease('GAME'), 'games');
  assert.equal(appForRelease(undefined), 'chora');
});

test('Front Row opens the site home and remembers the way back', () => {
  clearSocialReturn();
  let nav: any = null;
  const on = (e: Event) => { nav = (e as CustomEvent).detail; };
  window.addEventListener('NAVIGATE', on);
  openFrontRow();
  window.removeEventListener('NAVIGATE', on);
  assert.deepEqual(nav, { target: 'DASHBOARD', params: undefined });
  assert.equal(readSocialReturn()?.app, 'front');
  clearSocialReturn();
});

test('a garbled marker reads as no trip', () => {
  store.set('plajah.social.return', '{"app":"nope","at":1}');
  assert.equal(readSocialReturn(), null);
  store.set('plajah.social.return', 'not json');
  assert.equal(readSocialReturn(), null);
});
