// telaShareModes.test.ts — Viewer/Editor share modes for Tela and what a viewer may send back.
// Run with: npx tsx --test tests/telaShareModes.test.ts

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  addResponse, canReadAllResponses, cleanResponse, decodeSignature, effectiveMode, encodeSignature, pendingResponses,
  readTelaShareLink, telaShareLink, RESPONSE_LIMITS, TELA_DEFAULT_SHARE_ROLE, type TelaResponseSheet,
} from '../services/tela/share/shareModes';

describe('modes', () => {
  test('viewer is the default share role', () => assert.equal(TELA_DEFAULT_SHARE_ROLE, 'viewer'));
  test('only owner and editors get the editor, and only when they ask', () => {
    assert.equal(effectiveMode('owner', 'edit'), 'edit');
    assert.equal(effectiveMode('editor', 'edit'), 'edit');
    assert.equal(effectiveMode('editor', 'view'), 'view');
    assert.equal(effectiveMode('editor', null), 'view');
    assert.equal(effectiveMode('viewer', 'edit'), 'view');
    assert.equal(effectiveMode('commenter', 'edit'), 'view');
    assert.equal(effectiveMode('', 'edit'), 'view');
  });
  test('links round-trip and refuse bad ids', () => {
    const url = telaShareLink('https://plajah.com/', 'tela_123', 'edit');
    assert.equal(url, 'https://plajah.com/?view=tela&doc=tela_123&mode=edit');
    assert.deepEqual(readTelaShareLink(new URL(url).search), { localId: 'tela_123', mode: 'edit' });
    assert.deepEqual(readTelaShareLink('?view=tela&doc=abc'), { localId: 'abc', mode: 'view' });
    assert.deepEqual(readTelaShareLink('?view=tela&doc=abc&mode=admin'), { localId: 'abc', mode: 'view' });
    assert.equal(readTelaShareLink('?view=tela&doc=a/b'), null);
    assert.equal(readTelaShareLink('?view=sign&doc=abc'), null);
  });
  test('only owner and editors read everyone’s responses', () => {
    assert.ok(canReadAllResponses('owner') && canReadAllResponses('editor'));
    assert.ok(!canReadAllResponses('viewer') && !canReadAllResponses('commenter'));
  });
});

describe('responses', () => {
  const good = { id: 'resp_1', formDeviceId: 'dev_form', baseDeviceId: 'dev_base', values: { f_name: 'Ada', f_blank: '', f_sig: encodeSignature({ kind: 'signature', method: 'typed', data: 'Ada L', name: 'Ada', at: 1 }) } };

  test('a clean response keeps filled values and stamps the server time', () => {
    const r = cleanResponse(good, 5000);
    assert.ok(r.ok);
    if (r.ok) {
      assert.deepEqual(Object.keys(r.response.values).sort(), ['f_name', 'f_sig']);
      assert.equal(r.response.submittedAt, 5000);
    }
  });
  test('refuses empty, oversized and malformed input', () => {
    assert.equal(cleanResponse({ ...good, values: {} }).ok, false);
    assert.equal(cleanResponse({ ...good, id: '../x' }).ok, false);
    assert.equal(cleanResponse({ ...good, values: { 'a b': 'x' } }).ok, false);
    assert.equal(cleanResponse({ ...good, values: { f: 'x'.repeat(RESPONSE_LIMITS.valueChars + 1) } }).ok, false);
    assert.equal(cleanResponse(null).ok, false);
    assert.equal(cleanResponse({ ...good, values: ['x'] }).ok, false);
  });
  test('signatures encode and decode; plain text is not a signature', () => {
    const v = encodeSignature({ kind: 'initials', method: 'drawn', data: 'M1 1 L2 2', name: 'A', at: 9 });
    assert.deepEqual(decodeSignature(v), { kind: 'initials', method: 'drawn', data: 'M1 1 L2 2', name: 'A', at: 9 });
    assert.equal(decodeSignature('Ada'), null);
    assert.equal(decodeSignature('{"x":1}'), null);
  });
  test('sheets add, replace by id, cap per person, and keep folded responses fixed', () => {
    const r = cleanResponse(good, 10);
    assert.ok(r.ok);
    if (!r.ok) return;
    const a = addResponse(null, 'u1', 'Ada', r.response, 10);
    assert.ok(a.ok);
    if (!a.ok) return;
    const again = addResponse(a.sheet, 'u1', 'Ada', { ...r.response, values: { f_name: 'Ada B' } }, 11);
    assert.ok(again.ok && again.sheet.responses.length === 1 && again.sheet.responses[0].values.f_name === 'Ada B');
    const folded: TelaResponseSheet = { ...a.sheet, folded: ['resp_1'] };
    assert.equal(addResponse(folded, 'u1', 'Ada', r.response).ok, false);
    let sheet: TelaResponseSheet | null = null;
    for (let i = 0; i < RESPONSE_LIMITS.perPerson; i++) {
      const n = addResponse(sheet, 'u1', 'Ada', { ...r.response, id: `r${i}` });
      assert.ok(n.ok);
      if (n.ok) sheet = n.sheet;
    }
    assert.equal(addResponse(sheet, 'u1', 'Ada', { ...r.response, id: 'one_more' }).ok, false);
  });
  test('pending lists unfolded responses across people, oldest first', () => {
    const resp = (id: string, at: number) => ({ id, formDeviceId: 'f', baseDeviceId: 'b', values: { x: '1' }, submittedAt: at });
    const sheets: TelaResponseSheet[] = [
      { uid: 'u1', name: 'A', responses: [resp('a1', 30), resp('a2', 10)], folded: ['a2'], updatedAt: 0 },
      { uid: 'u2', name: 'B', responses: [resp('b1', 20)], folded: [], updatedAt: 0 },
    ];
    assert.deepEqual(pendingResponses(sheets).map((r) => `${r.uid}:${r.id}`), ['u2:b1', 'u1:a1']);
  });
});
