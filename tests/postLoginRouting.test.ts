import { test } from 'node:test';
import assert from 'node:assert/strict';

import { resolvePostLoginDefaultView } from '../services/postLoginRouting';

test('new UX opens the signed-in profile on desktop after login', () => {
  assert.equal(
    resolvePostLoginDefaultView({ isTV: false, isMobileDevice: false, shellNextEnabled: true }),
    'USER_PROFILE'
  );
});

test('classic UX lands desktop users on Plajah Social after login', () => {
  assert.equal(
    resolvePostLoginDefaultView({ isTV: false, isMobileDevice: false, shellNextEnabled: false }),
    'FEED'
  );
});

test('mobile users land on Plajah Social after login', () => {
  assert.equal(
    resolvePostLoginDefaultView({ isTV: false, isMobileDevice: true, shellNextEnabled: true }),
    'FEED'
  );
});

test('TV keeps its lean-back home', () => {
  assert.equal(
    resolvePostLoginDefaultView({ isTV: true, isMobileDevice: false, shellNextEnabled: true }),
    'DASHBOARD'
  );
});
