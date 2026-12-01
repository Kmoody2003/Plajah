import { buildRoadGraph, shortestPath, type GEdge, type RoadGraph, type RoadInput } from '../sim/network';

// Satnav for free roam: a road graph of every drivable road (country roads, town and city streets, the scenic roads, the highways, the drives into the
// venues and the airfield), the fastest route to a waypoint, and turn-by-turn guidance along it: the next manoeuvre and the distance to it, spoken prompts
// at sensible distances ("In 400 metres, turn left onto Mill Road", "Turn left now"), and a reroute when the driver leaves the route. Pure logic; the HUD,
// the map line and the voice are in gpsUi.ts.

export type Turn = 'depart' | 'straight' | 'slight-left' | 'left' | 'sharp-left' | 'slight-right' | 'right' | 'sharp-right' | 'uturn' | 'arrive';
export interface Manoeuvre { turn: Turn; at: number; road: string | null; x: number; z: number }      // at: metres along the route
export interface Route { pts: { x: number; z: number }[]; cum: number[]; length: number; seconds: number; steps: Manoeuvre[]; dest: { x: number; z: number; name: string } }
export interface Guidance { step: Manoeuvre | null; next: Manoeuvre | null; toStep: number; remaining: number; eta: number; offRoute: boolean; along: number; arrived: boolean }

/** the angle between two headings, signed (+ left: the game's frame turns left as the heading grows) */
function turnAngle(a: { x: number; z: number }, b: { x: number; z: number }): number {
  const ha = Math.atan2(a.x, a.z), hb = Math.atan2(b.x, b.z);
  let d = hb - ha; return Math.atan2(Math.sin(d), Math.cos(d));
}
export function classify(angle: number): Turn {
  const a = Math.abs(angle) * 180 / Math.PI, left = angle > 0;
  if (a < 22) return 'straight';
  if (a < 55) return left ? 'slight-left' : 'slight-right';
  if (a < 125) return left ? 'left' : 'right';
  if (a < 165) return left ? 'sharp-left' : 'sharp-right';
  return 'uturn';
}
export const TURN_TEXT: Record<Turn, string> = {
  depart: 'Head out', straight: 'Continue', 'slight-left': 'Bear left', left: 'Turn left', 'sharp-left': 'Turn sharp left', 'slight-right': 'Bear right', right: 'Turn right', 'sharp-right': 'Turn sharp right', uturn: 'Make a U-turn', arrive: 'Arrive',
};

export class Satnav {
  readonly graph: RoadGraph;
  private names = new Map<string, string | null>();
  constructor(roads: (RoadInput & { name?: string | null })[]) {
    for (const r of roads) this.names.set(r.id, r.name ?? null);
    this.graph = buildRoadGraph(roads);
  }
  private name(e: GEdge): string | null { return this.names.get(e.road) ?? null; }

  /** the fastest route from a point to a point (both snapped to the nearest road), or null when either is too far from a road or they are not connected */
  route(from: { x: number; z: number }, to: { x: number; z: number; name: string }): Route | null {
    const a = this.graph.nearestEdge(from.x, from.z, 400), b = this.graph.nearestEdge(to.x, to.z, 1500);
    if (!a || !b) return null;
    let best: { path: number[]; cost: number; s: number; t: number } | null = null;
    for (const s of [a.edge.a, a.edge.b]) for (const t of [b.edge.a, b.edge.b]) {
      const p = s === t ? [] : shortestPath(this.graph, s, t);
      if (!p) continue;
      // getting onto the route and off it is driven along the start and end streets, at their own speeds
      const onStart = (s === a.edge.a ? a.s : a.edge.len - a.s) / a.edge.speed, offEnd = (t === b.edge.a ? b.s : b.edge.len - b.s) / b.edge.speed;
      const cost = p.reduce((c, ei) => c + this.graph.edges[ei].len / this.graph.edges[ei].speed, 0) + onStart + offEnd;
      if (!best || cost < best.cost) best = { path: p, cost, s, t };
    }
    if (!best) return null;
    // the line: from the car to the first node, along the edges, to the destination
    const pts: { x: number; z: number }[] = [{ x: from.x, z: from.z }];
    const steps: Manoeuvre[] = [{ turn: 'depart', at: 0, road: this.name(a.edge), x: from.x, z: from.z }];
    let secs = 0;
    const startNode = this.graph.nodes[best.s];
    pts.push({ x: startNode.x, z: startNode.z });
    const edges = best.path.map((ei) => this.graph.edges[ei]);
    edges.forEach((e) => { for (let k = 1; k < e.pts.length; k++) pts.push({ x: e.pts[k][0], z: e.pts[k][1] }); secs += e.len / e.speed; });
    // the last street: from the final node along the destination's road to the point on it nearest the destination (so its turn is announced)
    const be = b.edge, endNode = this.graph.nodes[best.t], tail: { x: number; z: number }[] = [];
    {
      const P = be.pts, sAt = b.s;
      if (best.t === be.a) { for (let k = 0; k < P.length && be.cum[k] < sAt; k++) tail.push({ x: P[k][0], z: P[k][1] }); }
      else { for (let k = P.length - 1; k >= 0 && be.cum[k] > sAt; k--) tail.push({ x: P[k][0], z: P[k][1] }); }
      if (!tail.length || Math.hypot(tail[0].x - endNode.x, tail[0].z - endNode.z) > 1) tail.unshift({ x: endNode.x, z: endNode.z });
    }
    for (const q of tail.slice(1)) pts.push(q);
    pts.push({ x: to.x, z: to.z });
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    // manoeuvres at the nodes where the way turns or the road changes; first, off the starting street onto the route
    let along = Math.hypot(startNode.x - from.x, startNode.z - from.z);
    if (edges.length && edges[0].road !== a.edge.road) {
      const f = edges[0], t = classify(turnAngle({ x: startNode.x - from.x, z: startNode.z - from.z }, { x: f.pts[1][0] - f.pts[0][0], z: f.pts[1][1] - f.pts[0][1] }));
      steps.push({ turn: t, at: along, road: this.name(f), x: startNode.x, z: startNode.z });
    }
    for (let k = 0; k < edges.length - 1; k++) {
      const e = edges[k], f = edges[k + 1];
      along += e.len;
      const ea = e.pts[e.pts.length - 2], eb = e.pts[e.pts.length - 1], fa = f.pts[0], fb = f.pts[Math.min(1, f.pts.length - 1)];
      const ang = turnAngle({ x: eb[0] - ea[0], z: eb[1] - ea[1] }, { x: fb[0] - fa[0], z: fb[1] - fa[1] });
      const turn = classify(ang), roadE = this.name(e), roadF = this.name(f);
      const junction = this.graph.nodes[e.b].out.filter((oi) => this.graph.edges[oi].twin !== e.id).length > 1;
      if (turn !== 'straight' && (junction || roadF !== roadE)) steps.push({ turn, at: along, road: roadF, x: fa[0], z: fa[1] });   // a junction, or a corner onto another road
      else if (turn === 'straight' && roadF && roadF !== roadE && junction) steps.push({ turn: 'straight', at: along, road: roadF, x: fa[0], z: fa[1] });
    }
    // the turn onto the destination's road
    if (be.road !== (edges.length ? edges[edges.length - 1].road : a.edge.road)) {
      const nxt = tail.length > 1 ? tail[1] : { x: to.x, z: to.z };
      const lastE = edges[edges.length - 1], inDir = lastE ? { x: lastE.pts[lastE.pts.length - 1][0] - lastE.pts[lastE.pts.length - 2][0], z: lastE.pts[lastE.pts.length - 1][1] - lastE.pts[lastE.pts.length - 2][1] } : { x: endNode.x - from.x, z: endNode.z - from.z };
      const t = classify(turnAngle(inDir, { x: nxt.x - tail[0].x, z: nxt.z - tail[0].z }));
      if (t !== 'straight' || this.name(be)) steps.push({ turn: t, at: along + (lastE ? lastE.len : 0), road: this.name(be), x: endNode.x, z: endNode.z });
    }
    steps.push({ turn: 'arrive', at: cum[cum.length - 1], road: to.name, x: to.x, z: to.z });
    return { pts, cum, length: cum[cum.length - 1], seconds: secs + Math.hypot(this.graph.nodes[best.t].x - to.x, this.graph.nodes[best.t].z - to.z) / 10, steps, dest: { x: to.x, z: to.z, name: to.name } };
  }
}

/** follows the car along a route: where it is on it, the next manoeuvre, off-route */
export class Guide {
  private idx = 0; private offT = 0;
  constructor(readonly route: Route) {}
  update(x: number, z: number, dt: number, speed: number): Guidance {
    const R = this.route, P = R.pts;
    // nearest segment, searching ahead of the last one (and a little behind)
    let best = 1e18, bi = this.idx, bt = 0;
    for (let i = Math.max(0, this.idx - 6); i < Math.min(P.length - 1, this.idx + 60); i++) {
      const a = P[i], b = P[i + 1], tx = b.x - a.x, tz = b.z - a.z, L2 = tx * tx + tz * tz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * tx + (z - a.z) * tz) / L2)), d = (a.x + tx * t - x) ** 2 + (a.z + tz * t - z) ** 2;
      if (d < best) { best = d; bi = i; bt = t; }
    }
    this.idx = bi;
    const along = R.cum[bi] + (R.cum[bi + 1] - R.cum[bi]) * bt, dist = Math.sqrt(best);
    this.offT = dist > 40 ? this.offT + dt : 0;
    const k = R.steps.findIndex((s) => s.at > along + 3);
    const step = k >= 0 ? R.steps[k] : null, next = k >= 0 && k + 1 < R.steps.length ? R.steps[k + 1] : null;
    const remaining = Math.max(0, R.length - along), arrived = remaining < 25 && dist < 30;
    return { step, next, toStep: step ? step.at - along : 0, remaining, eta: remaining / Math.max(8, speed, R.length / Math.max(1, R.seconds)), offRoute: this.offT > 2.5, along, arrived };
  }
}

/** what to say, and when: a far prompt (about 800 m, or 30 s out on a fast road), a near one (about 250 m) and a "now" (a few seconds out) per manoeuvre */
export class Prompter {
  private said = new Set<string>();
  /** the line to speak now, if any */
  check(g: Guidance, speed: number, metric = false): string | null {
    if (g.arrived) return this.once('arrive', 'You have arrived at your destination.');
    const s = g.step; if (!s) return null;
    const key = `${s.at.toFixed(0)}`, d = g.toStep, v = Math.max(8, speed);
    const what = s.turn === 'arrive' ? `your destination is ahead` : `${TURN_TEXT[s.turn].toLowerCase()}${s.road ? ` onto ${s.road}` : ''}`;
    const then = g.next && g.next.at - s.at < 150 && s.turn !== 'arrive' ? `, then ${TURN_TEXT[g.next.turn].toLowerCase()}` : '';
    if (d < Math.max(35, v * 3.2)) return this.once(key + 'n', s.turn === 'arrive' ? 'Your destination is ahead.' : `${TURN_TEXT[s.turn]}${s.road ? ` onto ${s.road}` : ''} now${then}.`);
    if (d < Math.max(250, v * 10) && d > Math.max(80, v * 5)) return this.once(key + 'm', `In ${distanceWords(d, metric)}, ${what}${then}.`);
    if (d < Math.max(800, v * 30) && d > Math.max(500, v * 16)) return this.once(key + 'f', `In ${distanceWords(d, metric)}, ${what}.`);
    return null;
  }
  reset(): void { this.said.clear(); }
  private once(key: string, line: string): string | null { if (this.said.has(key)) return null; this.said.add(key); return line; }
}

export function distanceWords(m: number, metric = false): string {
  if (metric) return m >= 1000 ? `${Math.round(m / 100) / 10} kilometres` : `${Math.max(50, Math.round(m / 50) * 50)} metres`;
  const mi = m / 1609.34;
  if (mi < 0.17) return `${Math.max(100, Math.round(m * 3.281 / 100) * 100)} feet`;
  if (mi < 0.35) return 'a quarter mile';
  if (mi < 0.62) return 'half a mile';
  if (mi < 0.88) return 'three quarters of a mile';
  return `${Math.round(mi * 10) / 10} miles`;
}
export function distanceShort(m: number, metric = false): string {
  if (!metric) { const mi = m / 1609.34; return mi >= 0.1 ? `${mi.toFixed(1)} mi` : `${Math.round(m * 3.281 / 50) * 50} ft`; }
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
}
