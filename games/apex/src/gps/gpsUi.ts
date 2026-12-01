import { Guide, Prompter, Satnav, TURN_TEXT, distanceShort, type Guidance, type Route, type Turn } from './gps';

// The satnav in the car (free roam): N opens the destination search (every named place on the map: towns, venues, trailheads, the airfield, festival
// sites, landmarks) or a waypoint is set by clicking the world map (M). While a route is set, a panel at the top shows the next turn as an arrow, the
// distance to it and the road it turns onto, the turn after it, and the distance and time left; Aria reads the prompts aloud (on this device: the
// browser's speech engine, choosing an Aria voice where the system has one) and the route is recalculated when the driver leaves it.

export interface Place { name: string; x: number; z: number; kind: string }

/** the on-device voice: Aria where the system has her (Windows' "Microsoft Aria" voices), otherwise the best English female voice it has */
export class AriaDeviceVoice {
  enabled = true;
  private voice: SpeechSynthesisVoice | null = null;
  constructor(private readonly onSpeaking?: (on: boolean) => void) {
    if (typeof speechSynthesis === 'undefined') { this.enabled = false; return; }
    const pick = (): void => {
      const vs = speechSynthesis.getVoices(), en = vs.filter((v) => /^en/i.test(v.lang));
      const pref = [/aria/i, /jenny/i, /michelle|sara|emma|ava/i, /zira/i, /samantha/i, /google us english/i, /female/i];
      this.voice = pref.map((re) => en.find((v) => re.test(v.name))).find(Boolean) ?? en[0] ?? null;
    };
    pick(); speechSynthesis.addEventListener?.('voiceschanged', pick);
  }
  get name(): string { return this.voice?.name ?? 'device voice'; }
  say(text: string): void {
    if (!this.enabled || typeof speechSynthesis === 'undefined') return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (this.voice) u.voice = this.voice;
      u.rate = 1.03; u.pitch = 1.02; u.volume = 1;
      u.onstart = () => this.onSpeaking?.(true); u.onend = () => this.onSpeaking?.(false); u.onerror = () => this.onSpeaking?.(false);
      speechSynthesis.speak(u);
    } catch { /* no speech engine */ }
  }
}

const ARROW: Record<Turn, string> = {
  depart: 'M24 44V10M14 20l10-10 10 10', straight: 'M24 44V10M14 20l10-10 10 10', arrive: 'M24 6a9 9 0 1 1 0 18a9 9 0 1 1 0-18M24 24v20',
  'slight-left': 'M30 44V26L16 12M16 24V12h12', left: 'M32 44V26a8 8 0 0 0-8-8H10M18 10l-8 8 8 8', 'sharp-left': 'M32 44V18L14 36M14 24v12h12',
  'slight-right': 'M18 44V26L32 12M32 24V12H20', right: 'M16 44V26a8 8 0 0 1 8-8h14M30 10l8 8-8 8', 'sharp-right': 'M16 44V18l18 18M34 24v12H22',
  uturn: 'M30 44V18a8 8 0 0 0-16 0v12M8 24l6 8 6-8',
};
const svg = (t: Turn, size: number): string => `<svg width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path d="${ARROW[t]}"/></svg>`;

export class SatnavUi {
  route: Route | null = null;
  private guide: Guide | null = null;
  private prompter = new Prompter();
  private panel: HTMLElement;
  private picker: HTMLElement;
  private offSince = 0; private lastReroute = 0;
  readonly voice: AriaDeviceVoice;
  constructor(readonly nav: Satnav, readonly places: () => Place[], readonly playerPos: () => { x: number; z: number } | null, onSpeaking?: (on: boolean) => void) {
    this.voice = new AriaDeviceVoice(onSpeaking);
    try { this.voice.enabled = localStorage.getItem('apex.gps.voice') !== '0'; } catch { /* storage blocked */ }
    this.panel = document.createElement('div');
    this.panel.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);display:none;align-items:center;gap:14px;padding:10px 18px 10px 12px;border-radius:22px;background:linear-gradient(180deg,rgba(28,0,40,.86),rgba(14,0,22,.86));border:1px solid rgba(255,45,154,.45);box-shadow:0 12px 34px rgba(0,0,0,.45);color:#fff;font-family:Outfit,sans-serif;pointer-events:none;z-index:31;min-width:330px';
    document.body.appendChild(this.panel);
    this.picker = document.createElement('div');
    this.picker.style.cssText = 'position:fixed;left:50%;top:12%;transform:translateX(-50%);width:440px;max-height:72vh;display:none;flex-direction:column;padding:18px 20px;border-radius:26px;background:rgba(20,0,30,.9);backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 60px rgba(0,0,0,.55);color:#fff;font-family:Inter,sans-serif;z-index:40';
    document.body.appendChild(this.picker);
  }
  get open(): boolean { return this.picker.style.display !== 'none'; }

  /** the destination search */
  openPicker(onClose?: () => void): void {
    const all = this.places();
    this.picker.innerHTML = `<div style="font:600 10px Outfit;letter-spacing:.28em;color:#ff7ab8">SATNAV</div><div style="font:800 22px Outfit;margin:2px 0 10px">Where to?</div>
      <input id="gpsQ" placeholder="Search towns, venues, trails, the airfield…" style="height:40px;border-radius:14px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;padding:0 14px;font:500 14px Inter;outline:none"/>
      <div id="gpsList" style="margin-top:10px;overflow:auto;flex:1"></div>
      <div style="display:flex;gap:8px;margin-top:10px;align-items:center;font:500 11px Inter;color:rgba(255,255,255,.6)"><span style="flex:1">Or open the map (M) and click anywhere for a waypoint.</span>
      <button id="gpsVoice" style="height:30px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:#fff;font:600 10px Outfit;letter-spacing:.12em;cursor:pointer">VOICE ${this.voice.enabled ? 'ON' : 'OFF'}</button>
      ${this.route ? '<button id="gpsClear" style="height:30px;padding:0 12px;border-radius:999px;border:1px solid #ff2d9a;background:rgba(255,45,154,.18);color:#fff;font:600 10px Outfit;letter-spacing:.12em;cursor:pointer">CLEAR ROUTE</button>' : ''}</div>`;
    this.picker.style.display = 'flex';
    const q = this.picker.querySelector('#gpsQ') as HTMLInputElement, list = this.picker.querySelector('#gpsList') as HTMLElement;
    const me = this.playerPos();
    const render = (): void => {
      const t = q.value.trim().toLowerCase();
      const items = all.filter((p) => !t || p.name.toLowerCase().includes(t) || p.kind.toLowerCase().includes(t))
        .map((p) => ({ p, d: me ? Math.hypot(p.x - me.x, p.z - me.z) : 0 })).sort((a, b) => a.d - b.d).slice(0, 60);
      list.innerHTML = items.map(({ p, d }, i) => `<button data-i="${i}" style="display:flex;width:100%;align-items:center;gap:10px;text-align:left;margin:3px 0;padding:8px 12px;border-radius:14px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:#fff;cursor:pointer"><span style="flex:1;font:600 13px Outfit">${p.name}</span><span style="font:500 10px Inter;color:#ff7ab8;text-transform:uppercase;letter-spacing:.1em">${p.kind}</span><span style="font:500 11px Inter;color:rgba(255,255,255,.55);min-width:52px;text-align:right">${me ? distanceShort(d) : ''}</span></button>`).join('') || '<div style="font:400 12px Inter;color:rgba(255,255,255,.6);padding:8px">No match.</div>';
      list.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { b.onclick = () => { const it = items[+b.dataset.i!]; this.close(onClose); this.setDestination(it.p.x, it.p.z, it.p.name); }; });
    };
    q.oninput = render; render();
    q.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') this.close(onClose); if (e.key === 'Enter') (list.querySelector('button') as HTMLButtonElement | null)?.click(); };
    setTimeout(() => q.focus(), 0);
    (this.picker.querySelector('#gpsVoice') as HTMLElement).onclick = () => { this.voice.enabled = !this.voice.enabled; try { localStorage.setItem('apex.gps.voice', this.voice.enabled ? '1' : '0'); } catch { /* blocked */ } this.openPicker(onClose); };
    const clear = this.picker.querySelector('#gpsClear') as HTMLElement | null; if (clear) clear.onclick = () => { this.clear(); this.close(onClose); };
  }
  close(onClose?: () => void): void { this.picker.style.display = 'none'; onClose?.(); }

  setDestination(x: number, z: number, name: string): boolean {
    const me = this.playerPos(); if (!me) return false;
    const r = this.nav.route(me, { x, z, name });
    if (!r) { this.voice.say('No route found. Try a point closer to a road.'); return false; }
    this.route = r; this.guide = new Guide(r); this.prompter.reset();
    const first = r.steps[1];
    this.voice.say(`Route to ${name}, ${distanceShort(r.length).replace('mi', 'miles').replace('ft', 'feet')}. ${first && first.turn !== 'arrive' ? `${TURN_TEXT[first.turn]}${first.road ? ` onto ${first.road}` : ''} ahead.` : 'Follow the road.'}`);
    return true;
  }
  clear(): void { this.route = null; this.guide = null; this.panel.style.display = 'none'; }

  /** each frame while driving in free roam */
  update(dt: number, x: number, z: number, speed: number, visible: boolean): Guidance | null {
    if (!this.guide || !this.route) { this.panel.style.display = 'none'; return null; }
    const g = this.guide.update(x, z, dt, speed);
    if (g.offRoute && performance.now() - this.lastReroute > 6000) {
      this.lastReroute = performance.now();
      const d = this.route.dest, r = this.nav.route({ x, z }, d);
      if (r) { this.route = r; this.guide = new Guide(r); this.prompter.reset(); this.voice.say('Recalculating.'); }
    }
    const line = this.prompter.check(g, speed);
    if (line) this.voice.say(line);
    if (g.arrived) { setTimeout(() => this.clear(), 4000); }
    this.offSince = g.offRoute ? this.offSince + dt : 0;
    if (!visible) { this.panel.style.display = 'none'; return g; }
    const s = g.step, n = g.next, mins = Math.max(1, Math.round(g.eta / 60));
    this.panel.style.display = 'flex';
    this.panel.innerHTML = s
      ? `<div style="width:58px;height:58px;border-radius:16px;background:#ff2d9a;display:flex;align-items:center;justify-content:center;box-shadow:0 0 18px rgba(255,45,154,.5)">${svg(s.turn, 44)}</div>
        <div style="flex:1"><div style="font:800 26px Outfit;line-height:1">${distanceShort(g.toStep)}</div><div style="font:600 13px Outfit;color:rgba(255,255,255,.88);margin-top:3px">${s.turn === 'arrive' ? `Arrive · ${this.route.dest.name}` : `${TURN_TEXT[s.turn]}${s.road ? ` onto ${s.road}` : ''}`}</div>
        <div style="font:500 11px Inter;color:rgba(255,255,255,.55);margin-top:2px">${distanceShort(g.remaining)} · ${mins} min${n && n.at - s.at < 400 && n.turn !== 'arrive' ? ` · then ${TURN_TEXT[n.turn].toLowerCase()}` : ''}${g.offRoute ? ' · <span style="color:#ffb36a">off route</span>' : ''}</div></div>`
      : '';
    return g;
  }
}
