// Nibbles visibility rules: personal space only, confirmed couples or two "It's complicated"
// people, 1:1 DMs only, never org/production/classroom chats, and on only when both agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nibblesAvailable, nibblesPairing, bothConsented, nibblesConsents,
} from '../services/intimateGating';

const adult = Date.now() - 30 * 365.25 * 24 * 3600 * 1000;
const person = (uid: string, extra: Record<string, unknown> = {}) =>
  ({ uid, accountType: 'FAN', dateOfBirth: adult, intimateEnrolled: true, ...extra }) as any;
const dm = (extra: Record<string, unknown> = {}) =>
  ({ id: 'r1', type: 'PRIVATE', participants: ['a', 'b'], updatedAt: 0, ...extra }) as any;

const coupleA = person('a', { relationshipStatus: 'MARRIED', relationshipPartnerUid: 'b' });
const coupleB = person('b', { relationshipStatus: 'MARRIED', relationshipPartnerUid: 'a' });
const compA = person('a', { relationshipStatus: 'COMPLICATED' });
const compB = person('b', { relationshipStatus: 'COMPLICATED' });

test('confirmed couple sees Nibbles in their personal DM', () => {
  assert.equal(nibblesPairing(coupleA, coupleB), 'COUPLE');
  assert.equal(nibblesAvailable(dm(), coupleA, coupleB, { personaKey: 'personal' }), true);
});

test('one-sided partner link is not enough', () => {
  const b = person('b', { relationshipStatus: 'DATING', relationshipPartnerUid: null });
  assert.equal(nibblesAvailable(dm(), coupleA, b), false);
});

test('two "It\'s complicated" people can use it with each other', () => {
  assert.equal(nibblesPairing(compA, compB), 'COMPLICATED');
  assert.equal(nibblesAvailable(dm(), compA, compB), true);
});

test('"It\'s complicated" with someone who is single or partnered: hidden', () => {
  assert.equal(nibblesAvailable(dm(), compA, person('b', { relationshipStatus: 'SINGLE' })), false);
  assert.equal(nibblesAvailable(dm(), compA, coupleB), false);
});

test('single people never see it', () => {
  assert.equal(nibblesAvailable(dm(), person('a'), person('b')), false);
});

test('hidden outside the personal space', () => {
  for (const personaKey of ['elevate', 'business', 'academic', 'creative']) {
    assert.equal(nibblesAvailable(dm(), coupleA, coupleB, { personaKey }), false, personaKey);
  }
  assert.equal(nibblesAvailable(dm(), coupleA, coupleB, { surfaceAllowsNibbles: false }), false);
});

test('hidden in org / production / classroom / group chats', () => {
  assert.equal(nibblesAvailable(dm({ workspaceType: 'ORGANIZATION' }), coupleA, coupleB), false);
  assert.equal(nibblesAvailable(dm({ orgId: 'o1' }), coupleA, coupleB), false);
  assert.equal(nibblesAvailable(dm({ productionId: 'p1' }), coupleA, coupleB), false);
  assert.equal(nibblesAvailable(dm({ type: 'GROUP' }), coupleA, coupleB), false);
  assert.equal(nibblesAvailable(dm({ participants: ['a', 'b', 'c'] }), coupleA, coupleB), false);
});

test('never for organization, business, student or teacher accounts', () => {
  for (const accountType of ['ORGANIZATION', 'PARTNER', 'BRAND', 'STUDENT', 'TEACHER']) {
    const a = person('a', { accountType, relationshipStatus: 'COMPLICATED' });
    assert.equal(nibblesAvailable(dm(), a, compB), false, accountType);
  }
});

test('both people must say yes', () => {
  assert.equal(bothConsented(dm({ nibblesConsent: { a: true } })), false);
  assert.equal(bothConsented(dm({ nibblesConsent: { a: true, b: true } })), true);
  assert.deepEqual(nibblesConsents(dm()), []);
});
