// TV remote rules for the choice screens. Key names are the ones browsers send and the Android / Fire TV shell
// forwards (MainActivity maps the D-pad to arrows and the centre button to Enter).
export type RemoteAction = 'left' | 'right' | 'ok' | 'playpause';

export function remoteAction(key: string): RemoteAction | null {
  if (key === 'ArrowLeft') return 'left';
  if (key === 'ArrowRight') return 'right';
  if (key === 'Enter' || key === ' ') return 'ok';
  if (key === 'MediaPlayPause') return 'playpause';
  return null;
}

/** the next choice in a direction, skipping ones already tried; stays put at either end (no wrap-around) */
export function moveFocus(focus: number, dir: -1 | 1, count: number, tried: ReadonlySet<number>): number {
  for (let i = focus + dir; i >= 0 && i < count; i += dir) if (!tried.has(i)) return i;
  return focus;
}

/** where the ring starts: the middle, or the nearest choice not yet tried */
export function startFocus(count: number, tried: ReadonlySet<number> = new Set()): number {
  const mid = Math.floor((count - 1) / 2);
  for (let d = 0; d < count; d++) for (const i of [mid - d, mid + d]) if (i >= 0 && i < count && !tried.has(i)) return i;
  return mid;
}
