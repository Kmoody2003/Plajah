import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSubsplashUrl, cleanGivingLinks, cashAppGiveUrl, hasGivingLinks } from '../services/givingLinks';
import { mapMethod, detectSource, detectKind } from '../services/chmsFormats';

test('Subsplash link: accepts pasted forms, keeps only https subsplash hosts', () => {
  assert.equal(cleanSubsplashUrl('subsplash.com/u/-ABC123/give'), 'https://subsplash.com/u/-ABC123/give');
  assert.equal(cleanSubsplashUrl('http://subsplash.com/u/-ABC/give'), 'https://subsplash.com/u/-ABC/give');
  assert.equal(cleanSubsplashUrl('https://subspla.sh/abc'), 'https://subspla.sh/abc');
  assert.equal(cleanSubsplashUrl('https://evil.com/subsplash.com'), undefined);
  assert.equal(cleanSubsplashUrl('https://subsplash.com.evil.com/x'), undefined);
  assert.equal(cleanSubsplashUrl('javascript:alert(1)'), undefined);
  assert.equal(cleanSubsplashUrl(''), undefined);
});

test('giving links object: cleans Cash App tag, drops empties', () => {
  assert.deepEqual(cleanGivingLinks({ subsplash: 'subsplash.com/u/-A/give', cashApp: 'cash.app/$GraceChurch' }), { subsplash: 'https://subsplash.com/u/-A/give', cashApp: '$GraceChurch' });
  assert.deepEqual(cleanGivingLinks({ cashApp: 'GraceChurch' }), { cashApp: '$GraceChurch' });
  assert.equal(cleanGivingLinks({ subsplash: 'nope', cashApp: '$' }), undefined);
  assert.equal(hasGivingLinks({ givingLinks: { cashApp: '$X1' } }), true);
  assert.equal(hasGivingLinks({}), false);
});

test('Cash App give link prefills the amount', () => {
  assert.equal(cashAppGiveUrl('$GraceChurch'), 'https://cash.app/$GraceChurch');
  assert.equal(cashAppGiveUrl('$GraceChurch', 25), 'https://cash.app/$GraceChurch/25');
  assert.equal(cashAppGiveUrl('$GraceChurch', 0), 'https://cash.app/$GraceChurch');
});

test('payment method: Cash App and text gifts are ONLINE, not cash', () => {
  assert.equal(mapMethod('Cash App'), 'ONLINE');
  assert.equal(mapMethod('Text'), 'ONLINE');
  assert.equal(mapMethod('Subsplash'), 'ONLINE');
  assert.equal(mapMethod('Cash'), 'CASH');
  assert.equal(mapMethod('Check'), 'CHECK');
});

test('a Cash App statement is detected as Cash App contributions', () => {
  const headers = ['Transaction ID', 'Date', 'Transaction Type', 'Currency', 'Amount', 'Fee', 'Net Amount', 'Asset Type', 'Asset Price', 'Asset Amount', 'Status', 'Notes', 'Name of sender/receiver', 'Account'];
  assert.equal(detectSource(headers).source, 'cashapp');
  assert.equal(detectKind(headers).kind, 'contributions');
});

test('a people file is still a people file after the new gift columns', () => {
  const headers = ['First Name', 'Last Name', 'Email', 'Mobile Phone', 'Address', 'City', 'State', 'Zip', 'Member Status', 'Birth Date'];
  assert.equal(detectKind(headers).kind, 'people');
});
