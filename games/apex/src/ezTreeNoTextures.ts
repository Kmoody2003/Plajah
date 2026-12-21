// games/apex/src/ezTreeNoTextures.ts
//
// Stands in for @dgreenheck/ez-tree's `src/lib/textures.js` in Apex builds (games/apex/vite.config.mjs, plugin `apex-ez-tree-lean`).
//
// Apex uses ez-tree only to grow branch and leaf *geometry*: EzTreeField (ezforest.ts) copies the meshes' geometry and draws it with
// its own bark scans and leaf textures from public/games/apex/tex. The library's prebuilt file inlines its 20 bark/leaf images as base64
// (about 4 MB of JavaScript, 3 MB gzipped) and decodes all of them the moment it is imported. With this stub that download, parse
// and decode are gone; the materials ez-tree makes for its own throwaway meshes get empty textures instead.

import * as THREE from 'three';

export function getBarkTexture(_barkType: string, _fileType: string, scale: { x: number; y: number } = { x: 1, y: 1 }): THREE.Texture {
  const t = new THREE.Texture();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(scale.x, 1 / scale.y);
  return t;
}

export function getLeafTexture(_leafType: string): THREE.Texture {
  return new THREE.Texture();
}
