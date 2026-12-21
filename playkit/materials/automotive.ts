// Pigmented metallic base carries the broad, coloured reflection. Keep the
// dielectric top highlight narrower and weaker, even under a live probe.
export const metallicEnamel = {
  metalness: .59, roughness: .315, clearcoat: .38, clearcoatRoughness: .175,
  specularIntensity: .65,
} as const;
export const enamelProbe = {clearcoat:.43,clearcoatRoughness:.17} as const;
