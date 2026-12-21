// games/apex/src/foliage/flags.ts
//
// URL switches for the Neon foliage upgrades. Both default OFF: with neither flag the forest is exactly the
// pre-flag EzTreeField + photographic card ring.
//   ?neonfoliage=1    near/mid 3D trees use all four Neon hero variants with their own bark/spray textures and
//                     Neon materials (pivot wind, baked crown AO, thickness SSS, rain wetness)
//   ?impostorRing=1   the far ring beyond the 3D hand-over radius draws Neon's 8x8 hemi-octahedral impostors
//                     (impostorRing.ts) instead of the photographic sprite cards, out to ?impostorRingR= metres

function param(name: string): string | null {
  try {
    return typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(name);
  } catch {
    return null;
  }
}

export function neonFoliageEnabled(): boolean {
  return param('neonfoliage') === '1';
}

export function impostorRingEnabled(): boolean {
  return param('impostorRing') === '1';
}

/** Outer radius of the impostor ring (metres); the photographic cards take over beyond it. */
export function impostorRingRadius(): number {
  const r = Number(param('impostorRingR'));
  return Number.isFinite(r) && r >= 300 ? Math.min(r, 2400) : 640;
}
