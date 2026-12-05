/**
 * storiesMix — how FAST channels are mixed into the stories row at the top of Plajah Social.
 *
 * Stories are the familiar part; channels ride along so people discover them without hunting
 * through the Live Hub. One channel after every `every` story bubbles, leftovers trail at the end
 * (so a brand-new member with no follows still sees a full row of channels).
 */

export type StoriesRowItem<S, C> = { kind: 'story'; item: S } | { kind: 'channel'; item: C };

export function interleaveChannels<S, C>(
  stories: readonly S[],
  channels: readonly C[],
  every = 2,
  maxChannels = 8,
): StoriesRowItem<S, C>[] {
  const step = Math.max(1, Math.floor(every));
  const chans = channels.slice(0, Math.max(0, maxChannels));
  const out: StoriesRowItem<S, C>[] = [];
  let c = 0;
  stories.forEach((s, i) => {
    out.push({ kind: 'story', item: s });
    if ((i + 1) % step === 0 && c < chans.length) out.push({ kind: 'channel', item: chans[c++] });
  });
  while (c < chans.length) out.push({ kind: 'channel', item: chans[c++] });
  return out;
}

/** Rotate a list by a per-day offset so the same few channels don't always lead the row. */
export function dailyRotate<T>(list: readonly T[], now = Date.now()): T[] {
  if (list.length < 2) return list.slice();
  const day = Math.floor(now / 86_400_000);
  const k = day % list.length;
  return [...list.slice(k), ...list.slice(0, k)];
}
