export interface MapLandmark {
  name: string;
  x: number;
  z: number;
  kind?: 'city' | 'industrial' | 'nature' | 'water' | 'festival' | 'track' | 'town' | 'airport';
}
export interface MapRoadLayer {
  points: { x: number; z: number }[];
  kind: 'highway' | 'paved' | 'dirt' | 'rail' | 'runway';
}
export interface MapOpponent {
  x: number;
  z: number;
  isLeader?: boolean;
}
export interface HudTelemetry {
  speed: number; rpm: number; redline: number; gear: number; gears: number; shift: boolean;
  x: number; z: number; yaw: number; throttle: number; brake: number;
  rain: number; wetness: number; hydro: number; drift: boolean; collision: boolean; assist: boolean;
  lapHtml: string; mode: string; touch: boolean;
  opponents?: MapOpponent[];
}
type Route = { x: number; z: number }[];
const TAU = Math.PI * 2;
const clamp = (n: number): number => Math.max(0, Math.min(1, n));
/** the speedometer's units: mph unless the player chose metric (localStorage apex.units = 'metric'); read at most every 2 s */
let unitsCache: { at: number; metric: boolean } | null = null;
function speedUnitsMetric(): boolean {
  const now = Date.now();
  if (!unitsCache || now - unitsCache.at > 2000) { let m = false; try { m = localStorage.getItem('apex.units') === 'metric'; } catch { /* storage blocked */ } unitsCache = { at: now, metric: m }; }
  return unitsCache.metric;
}

const LANDMARK_COLOR: Record<NonNullable<MapLandmark['kind']>, string> = {
  city: '#ffd166',
  industrial: '#ff9650',
  nature: '#7be396',
  water: '#68dbe4',
  festival: '#ff6fb1',
  track: '#f4f6ee',
  town: '#ffe29a',
  airport: '#74f2ff',
};

/** Fixed DOM and two small canvases; telemetry never rebuilds the HUD every frame. */
export class RacingHud {
  private map: HTMLCanvasElement;
  private dial: HTMLCanvasElement;
  private status: HTMLElement;
  private lap: HTMLElement;
  private hint: HTMLElement;
  private route: Route = [];
  private roads: { points: Route; kind: MapRoadLayer['kind']; minX: number; minZ: number; maxX: number; maxZ: number }[] = [];
  private routeName = '';
  /** the satnav's route in free roam (magenta) and its destination */
  private gps: Route = [];
  private gpsDest: { x: number; z: number } | null = null;
  setGpsRoute(route: Route, dest: { x: number; z: number } | null): void { this.gps = route; this.gpsDest = dest; }
  private envImg: HTMLImageElement | HTMLCanvasElement | null = null;
  private envBounds: { ox: number; oz: number; w: number; h: number } | null = null;
  private landmarks: MapLandmark[] = [];
  private time = 0;
  /** seconds between redraws. A headset shows the instruments about nine times a second: drawing them more often is work nobody sees */
  every = 1 / 30;
  private turn = false;
  private sampleFrames = 0;
  private sampleStart = performance.now();
  /** what the controls are, when they are not the keyboard's (null: they are) */
  controls: (() => string | null) | null = null;
  constructor(readonly root: HTMLElement) {
    root.className = 'race-hud';
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;display:none;z-index:12;color:#f2f6f8';
    root.innerHTML = `<section class="race-map"><div class="race-eyebrow">APEX <span>LIVE</span></div><canvas class="race-map-canvas" width="420" height="420" aria-label="Heading-up route minimap"></canvas><div class="race-location"></div></section><div class="race-lap"></div><div class="race-status" role="status"></div><section class="race-instruments"><canvas width="680" height="520" aria-label="Speedometer, tachometer, gear and pedal gauges"></canvas></section><div class="race-hint"></div>`;
    this.map = root.querySelector('.race-map-canvas')!;
    this.dial = root.querySelector('.race-instruments canvas')!;
    this.status = root.querySelector('.race-status')!;
    this.lap = root.querySelector('.race-lap')!;
    this.hint = root.querySelector('.race-hint')!;
  }
  configureEnvironment(albedoOrCanvas: string | HTMLCanvasElement, bounds: { ox: number; oz: number; w: number; h: number }, landmarks: MapLandmark[]): void {
    this.envBounds = bounds;
    this.landmarks = landmarks;
    if (typeof albedoOrCanvas !== 'string') {
      this.envImg = albedoOrCanvas;
      return;
    }
    if (!this.envImg) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = albedoOrCanvas;
      img.onload = () => { this.envImg = img; };
    }
  }
  configure(name: string, route: Route, roads: (Route | MapRoadLayer)[]): void {
    this.routeName = name; this.route = route;
    this.roads = roads
      .map((entry) => (Array.isArray(entry) ? { points: entry, kind: 'paved' as const } : entry))
      .filter((r) => r.points.length > 1)
      .map((r) => ({
        points: r.points,
        kind: r.kind,
        minX: Math.min(...r.points.map((p) => p.x)),
        minZ: Math.min(...r.points.map((p) => p.z)),
        maxX: Math.max(...r.points.map((p) => p.x)),
        maxZ: Math.max(...r.points.map((p) => p.z)),
      }));
    this.root.querySelector('.race-location')!.textContent = name;
    this.time = 0;
  }
  /** one more road on the minimap (a hidden road found mid-drive) */
  addRoad(r: MapRoadLayer): void {
    if (r.points.length < 2) return;
    this.roads.push({ points: r.points, kind: r.kind, minX: Math.min(...r.points.map((p) => p.x)), minZ: Math.min(...r.points.map((p) => p.z)), maxX: Math.max(...r.points.map((p) => p.x)), maxZ: Math.max(...r.points.map((p) => p.z)) });
  }
  /** the speedometer cluster: hidden while the player is on foot or flying */
  setInstruments(on: boolean): void {
    const el = this.root.querySelector<HTMLElement>('.race-instruments');
    if (el && (el.style.display === 'none') === on) el.style.display = on ? '' : 'none';
  }
  update(dt: number, data: HudTelemetry): void {
    this.sampleFrames++;
    const now = performance.now();
    if (now - this.sampleStart >= 1000) {
      this.root.dataset.frameRate = (this.sampleFrames * 1000 / (now - this.sampleStart)).toFixed(1);
      this.sampleFrames = 0; this.sampleStart = now;
    }
    this.time += dt;
    // Keep GPU time for the road: instruments redraw at 30 Hz, including on 120 Hz displays.
    if (this.time < this.every) return;
    this.time %= this.every;
    this.root.classList.toggle('race-touch', data.touch);
    // the map is the dear one (the whole road network, twice over): on a slow machine it takes turns with the dial, so neither lands on every frame
    if (dt < 1 / 45 || (this.turn = !this.turn)) this.drawMap(data);
    if (dt < 1 / 45 || !this.turn) this.drawDial(data);
    const alert = data.collision ? 'CONTACT' : data.hydro > 0.3 ? 'AQUAPLANING · EASE THROTTLE' : data.drift ? 'TRACTION LIMIT' : data.assist ? 'BRAKE ASSIST' : data.wetness > 0.2 ? 'WET SURFACE' : '';
    if (this.status.textContent !== alert) this.status.textContent = alert;                  // (setting the same words again still counts as a change to whoever watches the page: the headset's panels)
    this.status.dataset.severity = data.hydro > 0.3 || data.collision ? 'warning' : 'info';
    const lapHtml = data.lapHtml || `<span class="race-eyebrow">${this.routeName ? 'ON COURSE' : 'FREE ROAM'}</span>`;
    if (this.lap.innerHTML !== lapHtml) this.lap.innerHTML = lapHtml;
    const hint = data.touch ? '' : this.controls?.() ?? data.mode + '  ·  C CAMERA  ·  P REPLAY  ·  ESC EXIT'; if (this.hint.textContent !== hint) this.hint.textContent = hint;
  }
  private drawMap(data: HudTelemetry): void {
    const c = this.map.getContext('2d')!, size = 210, cx = 105, cy = 128;
    c.setTransform(2, 0, 0, 2, 0, 0); c.clearRect(0, 0, size, size);
    c.fillStyle = 'rgba(7,15,24,.92)'; c.fillRect(0, 0, size, size);
    const range = 260 + Math.min(340, Math.abs(data.speed) * 5.2), scale = 180 / range;
    const sn = Math.sin(data.yaw), cs = Math.cos(data.yaw);
    // heading up: ahead (sin yaw, cos yaw) is up the map and the driver's right, (-cos yaw, sin yaw), is to the right (the map was drawn mirrored:
    // a turn to the right showed as a road going off to the left)
    const project = (p: { x: number; z: number }): [number, number] => { const x = p.x - data.x, z = p.z - data.z; return [cx + (-x * cs + z * sn) * scale, cy - (x * sn + z * cs) * scale]; };
    const line = (route: Route, color: string, width: number): void => {
      if (!route.length) return;
      c.beginPath(); let pen = false;
      // the maths of project(), written out: a pair per point was 7 MB of garbage a second at 30 Hz
      // points under 2 px from the last one drawn are left out (the ends stay): the road net is far finer than the map
      let lx = 1e9, ly = 1e9; const end = route.length - 1;
      for (let i = 0; i <= end; i++) { const dx = route[i].x - data.x, dz = route[i].z - data.z, x = cx + (-dx * cs + dz * sn) * scale, y = cy - (dx * sn + dz * cs) * scale; if (Math.abs(x - cx) > 450 || Math.abs(y - cy) > 450) { pen = false; continue; } if (pen && i < end && Math.abs(x - lx) + Math.abs(y - ly) < 2) continue; if (pen) c.lineTo(x, y); else c.moveTo(x, y); pen = true; lx = x; ly = y; }
      c.strokeStyle = color; c.lineWidth = width; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke();
    };
    c.save(); c.beginPath(); c.rect(5, 5, 200, 200); c.clip();

    // 1. Live heading-up procedural topographic/biome map backdrop (replaces stale satellite albedo!)
    const env = this.envImg;
    if (env && this.envBounds) {
      const isCanvas = env instanceof HTMLCanvasElement;
      const ready = isCanvas || (env.complete && env.naturalWidth > 0);
      if (ready) {
        const b = this.envBounds;
        const iw = isCanvas ? env.width : env.naturalWidth;
        const ih = isCanvas ? env.height : env.naturalHeight;
        const worldMinX = b.ox - b.w * 0.5, worldMinZ = b.oz - b.h * 0.5;
        const cropWorld = range * 2.4;
        const sx = ((data.x - cropWorld * 0.5 - worldMinX) / b.w) * iw;
        const sy = ((data.z - cropWorld * 0.5 - worldMinZ) / b.h) * ih;
        const sw = (cropWorld / b.w) * iw;
        const sh = (cropWorld / b.h) * ih;
        const drawPx = cropWorld * scale;
        c.save();
        c.translate(cx, cy);
        c.scale(-1, -1);                                                          // the same heading-up, unmirrored view as project()
        c.rotate(data.yaw);
        c.globalAlpha = isCanvas ? 0.90 : 0.62;
        c.drawImage(env, sx, sy, sw, sh, -drawPx * 0.5, -drawPx * 0.5, drawPx, drawPx);
        c.restore();
        c.fillStyle = isCanvas ? 'rgba(6,13,22,0.18)' : 'rgba(7,16,26,0.42)';
        c.fillRect(5, 5, 200, 200);
      }
    }

    // 2. Full live vector road, rural dirt, rail & airport runway network
    for (const road of this.roads) {
      if (road.maxX < data.x - range * 1.6 || road.minX > data.x + range * 1.6 || road.maxZ < data.z - range * 1.6 || road.minZ > data.z + range * 1.6) continue;
      if (road.kind === 'runway') {
        line(road.points, 'rgba(230,242,250,0.92)', 5.2);
      } else if (road.kind === 'rail') {
        c.save(); c.setLineDash([4, 4]); line(road.points, 'rgba(92,214,232,0.58)', 1.5); c.restore();
      } else if (road.kind === 'dirt') {
        c.save(); c.setLineDash([5, 3]); line(road.points, 'rgba(202,164,116,0.72)', 2.0); c.restore();
      } else if (road.kind === 'highway') {
        line(road.points, 'rgba(18,22,28,0.85)', 5.2);
        line(road.points, 'rgba(244,186,74,0.92)', 3.0);
      } else {
        line(road.points, 'rgba(15,22,30,0.72)', 4.0);
        line(road.points, 'rgba(186,208,224,0.82)', 2.3);
      }
    }

    // 3. Active race circuit / route ribbon with dark casing + cyan glow
    line(this.route, 'rgba(7,14,22,0.9)', 8.2);
    line(this.route, '#68dbe4', 3.6);
    // the satnav route (free roam): magenta, with a pin at the destination (held at the map's edge when it is further away)
    if (this.gps.length > 1) {
      line(this.gps, 'rgba(16,0,24,0.9)', 8.2);
      line(this.gps, '#ff2d9a', 3.8);
    }
    if (this.gpsDest) {
      let [dx, dy] = project(this.gpsDest);
      dx = Math.max(10, Math.min(200, dx)); dy = Math.max(14, Math.min(200, dy));
      c.fillStyle = '#ff2d9a'; c.beginPath(); c.moveTo(dx, dy); c.lineTo(dx - 6, dy - 10); c.arc(dx, dy - 13, 7, Math.PI * 0.8, Math.PI * 0.2); c.closePath(); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(dx, dy - 13, 2.6, 0, Math.PI * 2); c.fill();
    }

    // 4. Start / Finish checkered gate marker
    const start = this.route[0];
    if (start) {
      const [sx, sy] = project(start);
      if (sx > 6 && sx < 204 && sy > 6 && sy < 204) {
        c.fillStyle = '#0e1620'; c.fillRect(sx - 5, sy - 5, 10, 10);
        c.fillStyle = '#f8fafc'; c.fillRect(sx - 4, sy - 4, 4, 4); c.fillRect(sx, sy, 4, 4);
      }
    }

    // 5. Nearby environmental & circuit landmarks (with compact pills & colored pins)
    if (this.landmarks.length) {
      let drawnLabels = 0;
      const placed: [number, number][] = [];
      for (let i = 0; i < this.landmarks.length; i++) {
        const lm = this.landmarks[i];
        const dist = Math.hypot(lm.x - data.x, lm.z - data.z);
        if (dist > range * 1.55) continue;
        const [lx, ly] = project(lm);
        if (lx < 14 || lx > 196 || ly < 16 || ly > 192) continue;
        const col = LANDMARK_COLOR[lm.kind ?? 'city'];
        c.fillStyle = '#071019';
        c.beginPath(); c.arc(lx, ly, 4.2, 0, TAU); c.fill();
        c.fillStyle = col;
        c.beginPath(); c.arc(lx, ly, 2.7, 0, TAU); c.fill();
        if (drawnLabels < 4 && !placed.some(([px, py]) => Math.hypot(px - lx, py - ly) < 38)) {
          placed.push([lx, ly]);
          drawnLabels++;
          c.font = '700 8.5px Inter,sans-serif';
          const tw = Math.min(82, c.measureText(lm.name).width + 8);
          const bx = Math.max(8, Math.min(200 - tw, lx - tw * 0.5));
          const by = ly - 15 < 10 ? ly + 6 : ly - 15;
          c.fillStyle = 'rgba(7,15,24,0.82)';
          c.fillRect(bx, by, tw, 11);
          c.fillStyle = col;
          c.fillRect(bx, by, 2, 11);
          c.fillStyle = '#edf3f7';
          c.textAlign = 'left';
          c.textBaseline = 'top';
          c.fillText(lm.name.slice(0, 15), bx + 4, by + 1.5);
        }
      }
    }

    // 6. Live opponent racer pips
    if (data.opponents && data.opponents.length) {
      for (const opp of data.opponents) {
        const [ox, oy] = project(opp);
        if (ox < 8 || ox > 202 || oy < 8 || oy > 202) continue;
        c.fillStyle = '#09121a';
        c.beginPath(); c.arc(ox, oy, opp.isLeader ? 4.6 : 3.6, 0, TAU); c.fill();
        c.fillStyle = opp.isLeader ? '#ffd166' : '#ff6b4a';
        c.beginPath(); c.arc(ox, oy, opp.isLeader ? 3.2 : 2.3, 0, TAU); c.fill();
      }
    }
    c.restore();

    // Subtle crisp map frame border
    c.strokeStyle = 'rgba(130,210,230,0.28)';
    c.lineWidth = 1;
    c.strokeRect(5.5, 5.5, 199, 199);

    // Player chevron arrow
    c.fillStyle = '#fff'; c.strokeStyle = '#102430'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(cx, cy - 9); c.lineTo(cx + 6, cy + 7); c.lineTo(cx, cy + 3); c.lineTo(cx - 6, cy + 7); c.closePath(); c.fill(); c.stroke();
    const north = project({ x: data.x, z: data.z - 100 });
    const angle = Math.atan2(north[1] - cy, north[0] - cx);
    c.fillStyle = '#d0dbe1'; c.font = '700 10px Inter,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.fillText('N', cx + Math.cos(angle) * 78, 100 + Math.sin(angle) * 78);
    c.font = '10px JetBrains Mono,monospace'; c.textAlign = 'left'; c.fillText(`${Math.round(range)} m`, 10, 199);
    c.strokeStyle = '#9dabb5'; c.lineWidth = 1; c.beginPath(); c.moveTo(156, 193); c.lineTo(198, 193); c.stroke();
  }
  private drawDial(data: HudTelemetry): void {
    const c = this.dial.getContext('2d')!;
    c.setTransform(2, 0, 0, 2, 0, 0); c.clearRect(0, 0, 340, 260);
    const x = 205, y = 140, radius = 93, start = Math.PI * 0.75, sweep = Math.PI * 1.5;
    c.fillStyle = 'rgba(8,15,23,.78)'; c.beginPath(); c.arc(x, y, 112, 0, TAU); c.fill();
    const arc = (r: number, from: number, to: number, color: string, width: number): void => { c.beginPath(); c.arc(x, y, r, from, to); c.strokeStyle = color; c.lineWidth = width; c.stroke(); };
    arc(radius + 11, start, start + sweep, 'rgba(194,210,222,.18)', 6);
    arc(radius + 11, start, start + sweep * clamp(data.rpm / data.redline), data.rpm > data.redline * 0.9 ? '#ff654f' : '#6edce7', 6);
    arc(radius + 11, start + sweep * 0.9, start + sweep, '#f35b49', 2);
    // mph by default (the satnav speaks miles; localStorage apex.units = 'metric' for km/h): a 200 mph dial, or the 320 km/h one
    const metric = speedUnitsMetric(), top = metric ? 320 : 200, majorEvery = metric ? 40 : 20;
    for (let speed = 0; speed <= top; speed += 10) {
      const angle = start + sweep * speed / top, major = speed % majorEvery === 0;
      c.strokeStyle = major ? '#d4dfe6' : '#6c7b88'; c.lineWidth = major ? 1.7 : 1;
      c.beginPath(); c.moveTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius); c.lineTo(x + Math.cos(angle) * (radius - (major ? 10 : 5)), y + Math.sin(angle) * (radius - (major ? 10 : 5))); c.stroke();
      if (major) { c.fillStyle = '#c0cdd6'; c.font = '10px JetBrains Mono,monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(speed), x + Math.cos(angle) * 72, y + Math.sin(angle) * 72); }
    }
    const speed = Math.abs(data.speed) * (metric ? 3.6 : 2.23694), angle = start + sweep * clamp(speed / top);
    c.strokeStyle = '#ff8650'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x - Math.cos(angle) * 13, y - Math.sin(angle) * 13); c.lineTo(x + Math.cos(angle) * 84, y + Math.sin(angle) * 84); c.stroke();
    c.fillStyle = '#f4f7fa'; c.beginPath(); c.arc(x, y, 4, 0, TAU); c.fill();
    c.fillStyle = '#fff'; c.font = '700 42px Outfit,sans-serif'; c.textAlign = 'center'; c.fillText(String(Math.round(speed)).padStart(3, '0'), x, y + 31);
    c.fillStyle = '#a4b5c2'; c.font = '10px Inter,sans-serif'; c.fillText(metric ? 'KM/H' : 'MPH', x, y + 57);
    c.font = '10px JetBrains Mono,monospace'; c.fillText(`${Math.round(data.rpm)} RPM`, x, 244);
    for (let i = 0; i < 10; i++) { c.fillStyle = data.rpm / data.redline > 0.45 + i * 0.052 ? (i > 7 ? '#ff6652' : i > 4 ? '#f9cb67' : '#70e3bb') : '#25333c'; c.fillRect(141 + i * 13, 10, 9, 4); }
    c.fillStyle = 'rgba(8,15,23,.9)'; c.fillRect(14, 105, 64, 76);
    c.fillStyle = '#9caebd'; c.font = '9px Inter,sans-serif'; c.fillText('GEAR', 46, 116);
    c.fillStyle = data.shift ? '#ffbf6b' : '#fff'; c.font = '700 44px Outfit,sans-serif'; c.fillText(data.gear < 0 ? 'R' : data.gear === 0 ? 'N' : String(data.gear), 46, 153);
    // Sequential transmission ladder, driven by the actual selected gear.
    const count = Math.max(1, data.gears);
    for (let i = 1; i <= count; i++) { const gx = 20 + (i - 1) * 12; c.fillStyle = data.gear === i ? '#69dce5' : '#51616d'; c.fillRect(gx, 190, 9, data.gear === i ? 16 : 8); c.font = '8px JetBrains Mono,monospace'; c.fillText(String(i), gx + 4, 216); }
    for (const [offset, amount, color, label] of [[0, data.throttle, '#6fdcb0', 'T'], [1, data.brake, '#f47766', 'B']] as const) {
      c.fillStyle = '#24323c'; c.fillRect(17 + offset * 15, 35, 7, 48); c.fillStyle = color; c.fillRect(17 + offset * 15, 83 - clamp(amount) * 48, 7, clamp(amount) * 48); c.font = '8px Inter,sans-serif'; c.fillText(label, 20 + offset * 15, 94);
    }
  }
}
