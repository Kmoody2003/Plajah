// playkit/render/sunWidth.ts: the numbers of shadows that soften with distance, shared by softSun.ts (three.js) and world/pjworld/shaders.ts

/** the sun's width in radians */
export const SUN_WIDTH = 0.0093;
/** metres: the widest blur, and how far round a point to look for what shades it */
export const SOFT_REACH = 0.5;
export const SOFT_LOOKS = 6, SOFT_TAPS = 8;
