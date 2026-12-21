// Who races against the player: the rival field for a circuit race. Each rival drives its own car's real physics spec (the same stock spec the garage
// sells it with: power, weight, grip, brakes, top speed), and its 3D body is that car. The field is built around the player's car: mostly cars of its
// class, centred a little above it, so a few rivals out-spec the player's car and one or two are slower.
import type { CarSpec } from './manufacturers';
import { CAR_BY_ID, stockSpec } from './garage/catalog';
import { RACE_OPPONENT_SCAN_IDS } from './scancar';
import { pickField } from './raceFieldPick';

const OFFROAD = new Set(['rally', 'buggy', 'truck', 'suv']);

/** the rival car ids for `count` grid slots, front to back (the player starts behind them), none more than `maxAbove` PI past the player's car
 *  (the rival level sets it). Deterministic for a given player PI and `seed`. With a seed the field is drawn at random from a band of cars around
 *  the player's (closer in PI = likelier), so every race brings a different line-up until class racing exists; `avoid` (last race's field) are
 *  drawn less often. Without a seed: the nearest cars, as before. */
export function raceFieldIds(count: number, playerPi: number, maxAbove = 999, seed?: number, avoid: readonly string[] = []): string[] {
  // circuit races are on tarmac: rally and off-road builds sit them out
  const all = RACE_OPPONENT_SCAN_IDS.filter((id) => CAR_BY_ID[id] && !OFFROAD.has(CAR_BY_ID[id].archetype));
  const capped = all.filter((id) => CAR_BY_ID[id].pi <= playerPi + maxAbove);
  const pool = capped.length >= Math.min(count, 4) ? capped : all;
  if (!pool.length || count <= 0) return [];
  // nearest to a point a little above the player's car: the field has cars that out-spec it, and some it can beat
  return pickField(pool.map((id) => ({ id, pi: CAR_BY_ID[id].pi })), count, playerPi, seed, avoid);
}

const specCache = new Map<string, CarSpec>();
/** the stock physics spec a rival drives with */
export function rivalSpec(id: string): CarSpec | null {
  const def = CAR_BY_ID[id];
  if (!def) return null;
  let s = specCache.get(id);
  if (!s) { s = stockSpec(def); specCache.set(id, s); }
  return s;
}
