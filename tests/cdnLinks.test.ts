import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cdnConfigFromEnv, signCdnUrl, contentDisposition } from '../services/drive/cdnLinks';

test('CDN is off until both the host and token key are set', () => {
  assert.equal(cdnConfigFromEnv({}), null);
  assert.equal(cdnConfigFromEnv({ DRIVE_CDN_HOST: 'x.b-cdn.net' }), null);
  assert.deepEqual(cdnConfigFromEnv({ DRIVE_CDN_HOST: 'https://x.b-cdn.net/', DRIVE_CDN_TOKEN_KEY: ' k ' }), { host: 'x.b-cdn.net', tokenKey: 'k' });
});

test('Bunny token: base64url sha256 of key + path + expires', () => {
  const url = new URL(signCdnUrl({ host: 'x.b-cdn.net', tokenKey: 'secret' }, 'transfers/7d/tr_abcdefgh/f_abcdefgh', 1_800_000_000_000));
  assert.equal(url.host, 'x.b-cdn.net');
  assert.equal(url.pathname, '/transfers/7d/tr_abcdefgh/f_abcdefgh');
  assert.equal(url.searchParams.get('expires'), '1800000000');
  const want = createHash('sha256').update('secret/transfers/7d/tr_abcdefgh/f_abcdefgh1800000000').digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  assert.equal(url.searchParams.get('token'), want);
  assert.ok(!/[+/=]/.test(url.searchParams.get('token')!));
});

test('stored Content-Disposition keeps the name, is header-safe, and handles any language', () => {
  assert.equal(contentDisposition('mix.wav'), `attachment; filename="mix.wav"; filename*=UTF-8''mix.wav`);
  const d = contentDisposition('Sermón "final" (v2).mov');
  assert.ok(/^[\x20-\x7e]+$/.test(d), 'ASCII only, so a browser can send it');
  assert.ok(d.includes(`filename*=UTF-8''Serm%C3%B3n%20_final_%20%28v2%29.mov`));
  assert.ok(!contentDisposition('a\r\nSet-Cookie: x').includes('\n'));
});
