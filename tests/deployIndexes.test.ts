import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildListIndexesUrl,
  extractCollectionGroup,
  normalizeIndexFields,
  indexSignature,
  parseIndexesJson,
  diffIndexes,
} from '../scripts/deployIndexes.mjs';

test('buildListIndexesUrl omits pageSize (Firestore Admin v1 rejects non-zero pageSize)', () => {
  const url1 = buildListIndexesUrl('plajah-prod');
  assert.ok(!url1.includes('pageSize'), 'must not include pageSize');
  assert.ok(url1.endsWith('/databases/plajah-prod/collectionGroups/-/indexes'));
  const url2 = buildListIndexesUrl('plajah-ops', 'tok+1');
  assert.ok(url2.includes('?pageToken=tok%2B1'));
  assert.ok(!url2.includes('pageSize'));
});

test('extractCollectionGroup parses Firestore Admin REST index names', () => {
  const cg = extractCollectionGroup(
    'projects/gen-lang-client-0665118474/databases/plajah-prod/collectionGroups/circle_posts/indexes/CICAgNjQpoIK'
  );
  assert.equal(cg, 'circle_posts');
});

test('normalizeIndexFields strips trailing __name__ added automatically by Firestore', () => {
  const live = [
    { fieldPath: 'ownerId', order: 'ASCENDING' },
    { fieldPath: 'timestamp', order: 'DESCENDING' },
    { fieldPath: '__name__', order: 'DESCENDING' },
  ];
  const desired = [
    { fieldPath: 'ownerId', order: 'ASCENDING' },
    { fieldPath: 'timestamp', order: 'DESCENDING' },
  ];
  assert.equal(
    indexSignature('videos', 'COLLECTION', live),
    indexSignature('videos', 'COLLECTION', desired)
  );
  assert.equal(normalizeIndexFields(live).length, 2);
});

test('diffIndexes matches existing indexes (with __name__) and returns only missing ones', () => {
  const desired = [
    {
      collectionGroup: 'videos',
      queryScope: 'COLLECTION',
      fields: [
        { fieldPath: 'isPrivate', order: 'ASCENDING' },
        { fieldPath: 'playCount', order: 'DESCENDING' },
      ],
    },
    {
      collectionGroup: 'circle_posts',
      queryScope: 'COLLECTION',
      fields: [
        { fieldPath: 'audienceUids', arrayConfig: 'CONTAINS' },
        { fieldPath: 'timestamp', order: 'DESCENDING' },
      ],
    },
  ];
  const live = [
    {
      name: 'projects/p/databases/plajah-prod/collectionGroups/videos/indexes/abc',
      queryScope: 'COLLECTION',
      state: 'READY',
      fields: [
        { fieldPath: 'isPrivate', order: 'ASCENDING' },
        { fieldPath: 'playCount', order: 'DESCENDING' },
        { fieldPath: '__name__', order: 'DESCENDING' },
      ],
    },
  ];

  const { toCreate, alreadyPresent } = diffIndexes(desired, live);
  assert.equal(alreadyPresent.length, 1);
  assert.equal(toCreate.length, 1);
  assert.equal(toCreate[0].collectionGroup, 'circle_posts');
});

test('both production firestore.indexes.json and firestore.ops.indexes.json parse cleanly', () => {
  const prod = parseIndexesJson(fs.readFileSync('firestore.indexes.json', 'utf8'), 'firestore.indexes.json');
  const ops = parseIndexesJson(fs.readFileSync('firestore.ops.indexes.json', 'utf8'), 'firestore.ops.indexes.json');
  assert.ok(prod.indexes.length >= 50);
  assert.ok(ops.indexes.length >= 15);
});
