// Ready-made stream pictures. All numbers are shares of the picture, so one table serves every size.
export type LayoutId = 'corner' | 'game' | 'face' | 'side';
export interface Box { x: number; y: number; w: number; h: number; round?: number }
export interface Layout { name: string; hint: string; game: Box; cam: Box | null }
export const LAYOUTS: Record<LayoutId, Layout> = {
  corner: { name: 'Game + me', hint: 'Your camera sits in the corner', game: { x: 0, y: 0, w: 1, h: 1 }, cam: { x: 0.775, y: 0.03, w: 0.205, h: 0.205, round: 0.08 } },
  game: { name: 'Game only', hint: 'Full picture, no camera', game: { x: 0, y: 0, w: 1, h: 1 }, cam: null },
  side: { name: 'Side by side', hint: 'Bigger camera beside the game', game: { x: 0, y: 0.14, w: 0.72, h: 0.72 }, cam: { x: 0.735, y: 0.14, w: 0.25, h: 0.72, round: 0.05 } },
  face: { name: 'Just me', hint: 'Camera full screen, game small', game: { x: 0.72, y: 0.69, w: 0.265, h: 0.265, round: 0.05 }, cam: { x: 0, y: 0, w: 1, h: 1 } },
};
export type SoundId = 'balanced' | 'voice' | 'game';
/** How far the game's sound steps back while the player talks (dB). */
export const SOUNDS: Record<SoundId, { name: string; duckDb: number; gameDb: number }> = {
  balanced: { name: 'Balanced', duckDb: 6, gameDb: -3 }, voice: { name: 'Voice first', duckDb: 12, gameDb: -6 }, game: { name: 'Game first', duckDb: 0, gameDb: 0 },
};
export type QualityId = 'auto' | 'light' | 'sharp';
export const QUALITIES: Record<QualityId, { name: string; w: number; h: number; bps: number }> = {
  auto: { name: 'Auto (720p)', w: 1280, h: 720, bps: 4_000_000 }, light: { name: 'Light (540p)', w: 960, h: 540, bps: 2_200_000 }, sharp: { name: 'Sharp (1080p)', w: 1920, h: 1080, bps: 7_000_000 },
};
/** Where to cut a picture of w×h so it fills a box of the given shape. */
export function cover(w: number, h: number, bw: number, bh: number): [number, number, number, number] {
  const k = Math.max(bw / w, bh / h), cw = bw / k, ch = bh / k;
  return [(w - cw) / 2, (h - ch) / 2, cw, ch];
}
