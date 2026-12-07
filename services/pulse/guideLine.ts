// Pulse 8.3's line in the channel list: this hour's programme, its lead DJ and the journey they
// designed (djCouncil.ts), straight from the clock, so the guide says where the set is going.

import { planSet } from './schedule';

export function pulseGuideLine(nowMs: number): string {
  const set = planSet(Math.floor(nowMs / 3_600_000) * 3_600_000);
  return `${set.title} · DJ ${set.booth.lead.name}: ${set.booth.journey.name}`;
}
