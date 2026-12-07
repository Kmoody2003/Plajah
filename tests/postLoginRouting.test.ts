import { test } from 'node:test';
import assert from 'node:assert/strict';

import { resolvePostLoginDefaultView } from '../services/postLoginRouting';

test('desktop users land on Plajah Social after login (new and classic UX)', () => {
  assert.equal(resolvePostLoginDefaultView({ isTV: false, isMobileDevice: false, shellNextEnabled: true }), 'FEED');
  assert.equal(resolvePostLoginDefaultView({ isTV: false, isMobileDevice: false, shellNextEnabled: false }), 'FEED');
});

test('mobile users land on Plajah Social after login', () => {
  assert.equal(resolvePostLoginDefaultView({ isTV: false, isMobileDevice: true, shellNextEnabled: true }), 'FEED');
});

test('TV keeps its lean-back home', () => {
  assert.equal(resolvePostLoginDefaultView({ isTV: true, isMobileDevice: false, shellNextEnabled: false }), 'DASHBOARD');
});
