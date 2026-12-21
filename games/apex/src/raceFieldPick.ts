// The pure part of raceField.ts (no game imports, so tests can load it): which of the eligible cars line up, and in what order.

/** `cars`: the eligible rivals with their PI. Nearest to a point a little above the player's car, so the field has cars that out-spec it and some it
 *  can beat. Without a seed: the nearest cars (the old fixed field). With a seed: drawn at random from a band around the player's car (closer in PI =
 *  likelier), last race's cars (`avoid`) at a third the weight, so every race brings a different line-up. Front to back; repeats fill a short pool. */
export function pickField(cars: readonly { id: string; pi: number }[], count: number, playerPi: number, seed?: number, avoid: readonly string[] = []): string[] {
  if (!cars.length || count <= 0) return [];
  const pi = new Map(cars.map((c) => [c.id, c.pi]));
  const centre = playerPi + 25;
  const near = cars.map((c) => c.id).sort((a, b) => Math.abs(pi.get(a)! - centre) - Math.abs(pi.get(b)! - centre) || a.localeCompare(b));
  const n = Math.min(count, near.length);
  let picked: string[];
  if (seed === undefined) picked = near.slice(0, n);
  else {
    // a band about twice the field (at least 8 cars), weighted by closeness, drawn without replacement
    const rnd = mulberry32(seed), avoidSet = new Set(avoid);
    const band = near.slice(0, Math.min(near.length, Math.max(8, n * 2)));
    const w = band.map((id) => (1 / (1 + Math.abs(pi.get(id)! - centre) / 80)) * (avoidSet.has(id) ? 0.33 : 1));
    picked = [];
    while (picked.length < n) {
      let total = 0; for (const x of w) total += x;
      let r = rnd() * total, k = 0;
      while (k < w.length - 1 && (r -= w[k]) > 0) k++;
      picked.push(band[k]); band.splice(k, 1); w.splice(k, 1);
    }
  }
  // grid order: quicker cars ahead, but swapped in pairs so the best driver (slot 0) is not always in the best car
  picked.sort((a, b) => pi.get(b)! - pi.get(a)! || a.localeCompare(b));
  for (let i = 1; i + 1 < picked.length; i += 2) [picked[i], picked[i + 1]] = [picked[i + 1], picked[i]];
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(picked[i % picked.length]);
  return out;
}

function mulberry32(a: number): () => number {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
