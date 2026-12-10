// Full-size ground textures from their WebP twin (scripts/games/apexTexWeb.mjs writes tex/web/<stem>_2048.webp,
// the same 2048 pixels at about a fifth of the PNG's bytes). Any other URL loads as given. If the twin is
// missing, the PNG is loaded into the same texture, so callers never see the difference.
import * as THREE from 'three';

const GROUND_PNG = /^(.*\/games\/apex\/tex\/)(ground_[a-z0-9_]+)\.png$/;

export function loadTexTwin(loader: THREE.TextureLoader, url: string): THREE.Texture {
  const m = GROUND_PNG.exec(url);
  if (!m) return loader.load(url);
  const tex: THREE.Texture = loader.load(`${m[1]}web/${m[2]}_2048.webp`, undefined, undefined, () => {
    loader.load(url, (png) => { tex.image = png.image; tex.needsUpdate = true; });
  });
  return tex;
}
