import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { figureFar } from '../src/avatar/playerAvatar';

test('from behind the car the fine parts go, and exactly those come back', () => {
  const root = new THREE.Group(), add = (name: string, visible = true): THREE.Object3D => { const o = new THREE.Object3D(); o.name = name; o.visible = visible; root.add(o); return o; };
  const body = add('Body'), h1 = add('hair:shell:1'), h2 = add('hair:shell:2'), h12 = add('hair:shell:12'), beard = add('beard:7'), eye = add('EyeLeft'), suit = add('garment:raceSuit'), off = add('watch', false);
  const st = { av: { root } }; const seen = (): string => [body, h1, h2, h12, beard, eye, suit, off].map((o) => +o.visible).join('');
  figureFar(st, false); assert.equal(seen(), '11111110');
  figureFar(st, true); figureFar(st, true); assert.equal(seen(), '11000010');
  figureFar(st, false); assert.equal(seen(), '11111110');
});
