/**
 * A board lying on a table in front of the player: a square plane tilted back from its near edge and seen in perspective. This is the arithmetic only (CSS does the
 * drawing and the hit testing), so any tabletop game can lay its board into a space of any shape. Sizes are in CSS pixels; `tilt` is in degrees (0 faces the player).
 */
export interface TiltSpace { /** the space the board may fill */ width: number; height: number; /** board height over width, seen flat */ aspect: number; /** the board's front edge, as a share of its width */ edge: number; /** how far pieces stand above the far edge, as a share of the board's width */ stand: number }
export interface TiltFit { tilt: number; perspective: number; /** the eye's height, from the top of the space (negative: above it) */ eye: number; /** the board's width at its near edge */ size: number }

/** where a point `t` px up the board shows (from the top of the space), and how large things are there */
export function tiltPoint(f: TiltFit, near: number, t: number): { y: number; scale: number } {
  const a = f.tilt * Math.PI / 180, scale = f.perspective / (f.perspective + t * Math.sin(a));
  return { y: f.eye + (near - t * Math.cos(a) - f.eye) * scale, scale };
}
/** a finger needs bigger far squares than a mouse does: a narrow screen gets a gentler tilt */
export const tiltFor = (width: number): number => (width < 520 ? 26 : width < 760 ? 40 : 57);

export function fitTilt(s: TiltSpace, tilt = tiltFor(s.width)): TiltFit {
  const f: TiltFit = { tilt, perspective: Math.max(700, s.height * 2), eye: -s.height * 0.25, size: 0 };
  let lo = 0, hi = s.width;
  for (let i = 0; i < 24; i++) { f.size = (lo + hi) / 2; const far = tiltPoint(f, s.height - f.size * s.edge, f.size * s.aspect); if (far.y - f.size * s.stand * far.scale >= 0) lo = f.size; else hi = f.size; }
  f.size = Math.floor(lo); return f;
}

/** card tables lie a little less flat than boards do: a card has to be read, not only recognised */
export const tiltForCards = (width: number): number => (width < 520 ? 30 : width < 760 ? 40 : 50);
/** A table top across the whole width of its space: how long it is, from the near edge (`edge` px above the bottom) to where what stands on the far edge (`stand` px tall) just fits. */
export function fitPlane(s: { height: number; edge: number; stand: number }, tilt: number): { tilt: number; perspective: number; eye: number; length: number } {
  const f: TiltFit = { tilt, perspective: Math.max(700, s.height * 2), eye: -s.height * 0.25, size: 0 };
  let lo = 0, hi = s.height * 6;
  for (let i = 0; i < 24; i++) { const l = (lo + hi) / 2, far = tiltPoint(f, s.height - s.edge, l); if (far.y - s.stand * far.scale >= 0) lo = l; else hi = l; }
  return { tilt, perspective: f.perspective, eye: f.eye, length: Math.floor(lo) };
}
