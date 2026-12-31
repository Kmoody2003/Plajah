// Camera, party tiles and one-press streaming for any game, without a UI framework.
//   const dock = new LiveDock({ canvas, gameId: 'apex', gameName: 'Apex Elohim', getToken, voice: () => session.voice, openVoice });
//   bar.append(dock.camBtn, dock.liveBtn);            // the game places the two buttons; the panel and tiles place themselves
//   dock.voiceChanged();                              // from the voice session's onChange
import { startMuxRelay, type MuxRelayHandle, type MuxRelayStatus } from '../../services/liveMuxRelay';
import type { GameVoiceSession } from '../../services/gamerNet/gameVoiceCore';
import { askHost } from './host';
import { LAYOUTS, QUALITIES, SOUNDS, type LayoutId, type QualityId, type SoundId } from './layouts';
import { avPrefs, MicChannel } from './mic';
import { canCompose, LiveProgram, warmEncoder } from './program';

export interface LiveDockOpts {
  /** The game's picture; leave out when `pick` chooses a window instead. */
  canvas?: HTMLCanvasElement;
  /** Another program's window: asks which one, from the press itself (browsers require that). */
  pick?(): Promise<{ picture: MediaStreamTrack; sound: MediaStreamTrack | null } | null>;
  /** This page makes the Reello stream itself (no Plajah page around it). */
  host?: { start(title: string): Promise<string>; end(): void };
  gameId: string; gameName: string; getToken(): Promise<string | null>;
  /** The game's voice session, if it has one now. */
  voice?(): GameVoiceSession | null;
  /** Makes the voice session (without joining) so the camera can join it; null when the player is in no room. */
  openVoice?(): Promise<GameVoiceSession | null>;
  nameOf?(uid: string): string;
}
interface Setup { layout: LayoutId; sound: SoundId; quality: QualityId; told?: boolean; seen?: boolean }
const KEY = 'plajah.live.setup.v1';
const load = (): Setup => { const d: Setup = { layout: 'corner', sound: 'balanced', quality: 'auto' }; try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return { layout: s.layout in LAYOUTS ? s.layout : d.layout, sound: s.sound in SOUNDS ? s.sound : d.sound, quality: s.quality in QUALITIES ? s.quality : d.quality, told: !!s.told, seen: !!s.seen }; } catch { return d; } };
const CSS = `.pjl-b{display:inline-flex;align-items:center;gap:6px;min-height:30px;padding:6px 12px;border-radius:999px;background:rgba(16,4,28,.8);border:1px solid rgba(255,255,255,.18);color:#f3ebff;backdrop-filter:blur(12px);font:700 11px Outfit,system-ui,sans-serif;letter-spacing:.08em;cursor:pointer;pointer-events:auto}
.pjl-b:focus-visible,.pjl-p button:focus-visible{outline:2px solid #00DAF3;outline-offset:2px}.pjl-b[data-on="1"]{border-color:#00f5a0;color:#00f5a0}.pjl-b[data-live="1"]{background:#D40055;border-color:#ff7aa8;color:#fff}
.pjl-t{position:fixed;right:16px;top:112px;z-index:34;display:flex;flex-direction:column;gap:8px;pointer-events:none}.pjl-t div{position:relative;width:168px;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background:#12031f;border:2px solid rgba(255,255,255,.16)}.pjl-t div[data-talk="1"]{border-color:#00f5a0}
.pjl-t video{width:100%;height:100%;object-fit:cover}.pjl-t span{position:absolute;left:6px;bottom:5px;padding:2px 7px;border-radius:999px;background:rgba(0,0,0,.62);color:#fff;font:600 11px Inter,system-ui,sans-serif}
.pjl-p{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:60;width:380px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:auto;box-sizing:border-box;padding:18px;border-radius:20px;background:rgba(18,4,31,.97);border:1px solid rgba(255,255,255,.16);box-shadow:0 24px 70px rgba(0,0,0,.6);color:#f3ebff;font:500 13px/1.45 Inter,system-ui,sans-serif}
.pjl-p h3{margin:0 0 4px;font:800 18px Outfit,system-ui,sans-serif}.pjl-p p{margin:0 0 10px;color:#cdbde4}.pjl-p label{display:block;margin:10px 0 5px;font-weight:700;font-size:12px}.pjl-p .r{display:flex;flex-wrap:wrap;gap:6px}.pjl-p button{min-height:34px;padding:6px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#f3ebff;font:600 12px Inter,system-ui,sans-serif;cursor:pointer}
.pjl-p button[aria-pressed="true"]{border-color:#00DAF3;background:rgba(0,218,243,.16)}.pjl-p .go{flex:1;background:#D40055;border-color:#ff7aa8;font:800 14px Outfit,system-ui,sans-serif}.pjl-p input[type=text]{width:100%;box-sizing:border-box;min-height:36px;padding:6px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(0,0,0,.35);color:#fff;font:500 13px Inter,system-ui,sans-serif}`;
const el = <K extends keyof HTMLElementTagNameMap>(k: K, text = '', cls = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(k); if (text) e.textContent = text; if (cls) e.className = cls; return e; };

export class LiveDock {
  readonly camBtn = el('button', '📷 CAMERA', 'pjl-b'); readonly liveBtn = el('button', '⦿ STREAM', 'pjl-b');
  program: LiveProgram | null = null; status: MuxRelayStatus | 'starting' = 'off';
  private setup = load(); private tiles = el('div', '', 'pjl-t'); private panel: HTMLElement | null = null; private relay: MuxRelayHandle | null = null; private streamId = ''; private since = 0; private clock = 0;
  private ownMic: MicChannel | null = null; private ownCam: MediaStreamTrack | null = null; private frames: number[] = []; private raf = 0; private busy = false; private title = ''; private picked: { picture: MediaStreamTrack; sound: MediaStreamTrack | null } | null = null;

  constructor(private o: LiveDockOpts) {
    if (!document.getElementById('pjl-css')) { const s = el('style'); s.id = 'pjl-css'; s.textContent = CSS; document.head.append(s); }
    this.camBtn.type = this.liveBtn.type = 'button';
    this.camBtn.title = 'Turn your camera on for this room. Your microphone stays muted.'; this.liveBtn.title = 'Stream this game to Reello. Right-click for the setup.';
    this.camBtn.onclick = () => void this.camera(); this.liveBtn.onclick = () => { if (this.relay) this.open(); else void this.press(); };
    this.liveBtn.oncontextmenu = e => { e.preventDefault(); this.open(); };
    document.body.append(this.tiles);
    let last = performance.now(); const tick = (n: number): void => { this.raf = requestAnimationFrame(tick); if (!this.program && n - last < 1000) { this.frames.push(n - last); if (this.frames.length > 180) this.frames.shift(); } last = n; }; this.raf = requestAnimationFrame(tick);
    addEventListener('pagehide', this.leaving);
  }
  private leaving = (): void => { if (this.relay) this.end(); };

  // ---- the camera ----
  private async camera(): Promise<void> {
    if (this.busy) return; this.busy = true;
    try {
      let v = this.o.voice?.() ?? null;
      if (v?.state.camera) { await v.setCamera(false); return; }
      if (!this.setup.told && !await this.say('Turn on your camera?', `Players in your room will see you. Your microphone starts muted, and an automatic gate keeps room noise out when you unmute. After this, one press turns the camera on.`, 'Turn on camera')) return;
      this.keep({ told: true });
      v ??= await this.o.openVoice?.() ?? null;
      if (!v) { this.note('Join an online room first. Then your camera has someone to talk to.'); return; }
      await v.setCamera(true);
      if (v.state.error && !v.state.camera) this.note(v.state.error);
    } finally { this.busy = false; this.voiceChanged(); }
  }
  /** Call when the voice session changes: tiles, buttons and the stream follow. */
  voiceChanged(): void {
    const v = this.o.voice?.() ?? null, on = !!v?.state.camera;
    this.camBtn.dataset.on = on ? '1' : '0'; this.camBtn.textContent = on ? '📷 CAMERA ON' : '📷 CAMERA'; this.camBtn.setAttribute('aria-pressed', String(on));
    const want = new Map<string, MediaStreamTrack>(); if (on && v?.cameraTrack) want.set('me', v.cameraTrack); for (const id of v?.state.cameras ?? []) { const t = v!.cameraOf(id); if (t) want.set(id, t); }
    for (const d of Array.from(this.tiles.children) as HTMLElement[]) if (!want.has(d.dataset.id!) || (d as any)._t !== want.get(d.dataset.id!)) d.remove();
    for (const [id, t] of want) {
      let d = Array.from(this.tiles.children).find(c => (c as HTMLElement).dataset.id === id) as HTMLElement | undefined;
      if (!d) { d = el('div'); d.dataset.id = id; (d as any)._t = t; const vid = el('video'); vid.muted = true; vid.autoplay = true; vid.playsInline = true; vid.srcObject = new MediaStream([t]); if (id === 'me') vid.style.transform = 'scaleX(-1)'; d.append(vid, el('span')); this.tiles.append(d); void vid.play().catch(() => undefined); }
      d.querySelector('span')!.textContent = id === 'me' ? (v!.state.muted ? 'You · muted' : 'You') : this.o.nameOf?.(id) ?? 'Player';
      d.dataset.talk = v!.state.speaking.includes(id) ? '1' : '0';
    }
    if (this.program) this.feed();
  }

  // ---- the stream ----
  /** One press: the first time shows the setup; from then on it goes live after a short count that can be stopped. */
  private async press(): Promise<void> {
    if (!this.setup.seen) { this.open(); return; }
    if (this.relay || this.busy || !await this.pickWindow()) return;
    const ok = this.count(); this.ready();
    if (await ok) await this.go(); else this.dropOwn();
  }
  private async pickWindow(): Promise<boolean> {
    if (!this.o.pick) return true;
    this.dropPicked(); this.busy = true;
    try { this.picked = await this.o.pick(); } catch { this.picked = null; } finally { this.busy = false; }
    return !!this.picked;
  }
  private dropPicked(): void { this.picked?.picture.stop(); this.picked?.sound?.stop(); this.picked = null; }
  /** Everything slow starts now, while the player watches the count: the encoder, the microphone and the camera. */
  private opening: { mic?: Promise<MicChannel | null>; cam?: Promise<MediaStreamTrack | null> } = {};
  private ready(): void { void warmEncoder(); this.opening.mic ??= this.micForStream(); if (LAYOUTS[this.setup.layout].cam && canCompose()) this.opening.cam ??= this.camForStream(); }
  private count(): Promise<boolean> {
    return new Promise(done => {
      let n = 3; const p = this.sheet(), t = el('h3'), b = el('button', 'Cancel'); const show = (): void => { t.textContent = `Live on Reello in ${n}…`; }; show(); p.append(t, el('p', 'Everyone on Plajah will be able to watch.'), b);
      const end = (ok: boolean): void => { clearInterval(k); this.close(); done(ok); }; b.onclick = () => end(false); b.focus(); const k = setInterval(() => { if (!this.panel) { clearInterval(k); done(false); return; } if (--n <= 0) end(true); else show(); }, 1000);
    });
  }
  async go(title = this.title): Promise<void> {
    if (this.relay || this.busy) return; this.busy = true; this.set('starting');
    try {
      const name = title.trim() || `${this.o.gameName} live`, source = this.picked?.picture ?? this.o.canvas; if (!source || (this.picked && source instanceof MediaStreamTrack && source.readyState === 'ended')) { this.dropOwn(); this.set('off'); this.note('That window was closed. Pick it again.'); return; }
      const r = this.o.host ? { streamId: await this.o.host.start(name), error: undefined } : await askHost<{ streamId?: string; error?: string }>('plajah.live.start', { gameId: this.o.gameId, title: name });
      if (!r?.streamId) { this.dropOwn(); this.set('off'); this.note(r?.error ?? 'Open this game inside Plajah to stream it. A game in its own tab has no Reello account to stream to.'); return; }
      this.streamId = r.streamId;
      const p = this.program = new LiveProgram({ picture: source, windowSound: this.picked?.sound, layout: this.setup.layout, sound: this.setup.sound, quality: this.setup.quality, baseline: this.frames });
      p.onEnded = () => this.end(); this.feed();
      // The game goes out at once. A camera can take seconds to open: it and the microphone join the picture when they are ready.
      const mine = (): void => { if (this.program === p) this.feed(); else if (!this.program) this.dropOwn(); };
      this.ready(); void this.opening.mic!.then(mine); void this.opening.cam?.then(mine);
      this.since = Date.now(); this.clock = window.setInterval(() => this.paint(), 1000);
      this.relay = startMuxRelay({ streamId: r.streamId, program: () => this.program ? Promise.resolve(this.program.stream) : null, getToken: this.o.getToken, videoBitsPerSecond: p.videoBitsPerSecond, fps: 30, preferHardware: true, sliceMs: 200,
        onStatus: (s, d) => { if (s !== 'ended' && s !== 'off') this.set(s); if (s === 'unavailable' || s === 'denied') { this.note(d || 'The stream could not start.'); this.end(); } } });
    } catch (e) { this.end(); this.note(e instanceof Error ? e.message : 'The stream could not start.'); } finally { this.busy = false; }
  }
  end(): void {
    const id = this.streamId; this.streamId = ''; const r = this.relay; this.relay = null; r?.end(); clearInterval(this.clock); this.program?.stop(); this.program = null; this.dropOwn(); this.set('off'); this.close();
    if (id && this.o.host) this.o.host.end(); else if (id && window.parent !== window) window.parent.postMessage({ type: 'plajah.live.end', id: 'end', streamId: id }, location.origin);
  }
  private async camForStream(): Promise<MediaStreamTrack | null> {
    const v = this.o.voice?.(); if (v?.cameraTrack) return v.cameraTrack;
    try { const id = avPrefs().cam, s = await navigator.mediaDevices.getUserMedia({ video: { ...(id ? { deviceId: { ideal: id } } : {}), width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }); return this.ownCam = s.getVideoTracks()[0]; } catch { this.note('No camera: streaming the game without it.'); return null; }
  }
  private async micForStream(): Promise<MicChannel | null> { const v = this.o.voice?.(); if (v?.mic) return v.mic; try { return this.ownMic = await MicChannel.open(); } catch { this.note('No microphone: streaming the game’s sound only.'); return null; } }
  private dropOwn(): void {
    const o = this.opening; this.opening = {}; this.dropPicked(); this.ownMic?.close(); this.ownMic = null; this.ownCam?.stop(); this.ownCam = null;
    // still opening when the player changed their mind: close them as they arrive (never the ones the voice room is using)
    void o.mic?.then(m => { if (!m || m === this.o.voice?.()?.mic) return; if (this.ownMic === m) this.ownMic = null; m.close(); });
    void o.cam?.then(c => { if (!c || c === this.o.voice?.()?.cameraTrack) return; if (this.ownCam === c) this.ownCam = null; c.stop(); });
  }
  /** Keep the stream on the microphone, camera and voices in use now. */
  private feedKey = '';
  private feed(): void {
    const p = this.program; if (!p) return; const v = this.o.voice?.() ?? null, mic = v?.mic ?? this.ownMic, cam = v?.cameraTrack ?? this.ownCam, voices = v?.voicesForStream() ?? new Map<string, MediaStreamTrack>();
    if (mic) mic.onSpeaking = on => p.duck(on);
    const key = `${mic?.track.id}|${cam?.id}`; if (key !== this.feedKey) { this.feedKey = key; p.setMic(mic ?? null); p.setCamera(cam ?? null); }
    p.setVoices(voices);
  }
  private set(s: LiveDock['status']): void { this.status = s; if (s === 'off') this.feedKey = ''; this.paint(); }
  private paint(): void {
    const t = Math.floor((Date.now() - this.since) / 1000), live = this.status === 'live';
    this.liveBtn.dataset.live = this.status === 'off' ? '0' : '1';
    this.liveBtn.textContent = live ? `● LIVE ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : this.status === 'off' ? '⦿ STREAM' : this.status === 'reconnecting' ? '● RECONNECTING' : '● STARTING…';
  }

  // ---- the setup sheet ----
  private keep(p: Partial<Setup>): void { Object.assign(this.setup, p); try { localStorage.setItem(KEY, JSON.stringify(this.setup)); } catch { /* private window */ } }
  private sheet(): HTMLElement { this.close(); const p = el('div', '', 'pjl-p'); p.setAttribute('role', 'dialog'); for (const k of ['keydown', 'keyup', 'pointerdown', 'wheel']) p.addEventListener(k, e => { e.stopPropagation(); if ((e as KeyboardEvent).key === 'Escape' && k === 'keydown') this.close(); }); document.body.append(p); return this.panel = p; }
  close(): void { this.panel?.remove(); this.panel = null; }
  private note(text: string): void { const p = this.sheet(), b = el('button', 'OK'); p.append(el('p', text), b); b.onclick = () => this.close(); b.focus(); }
  private say(head: string, text: string, yes: string): Promise<boolean> { return new Promise(done => { const p = this.sheet(), r = el('div', '', 'r'), y = el('button', yes, 'go'), n = el('button', 'Not now'); r.append(y, n); p.append(el('h3', head), el('p', text), r); y.onclick = () => { this.close(); done(true); }; n.onclick = () => { this.close(); done(false); }; y.focus(); const w = setInterval(() => { if (this.panel !== p) { clearInterval(w); done(false); } }, 300); }); }
  open(): void {
    if (!this.relay) void warmEncoder();
    const p = this.sheet(), live = !!this.relay, v = this.o.voice?.() ?? null;
    p.append(el('h3', live ? 'You are live on Reello' : 'Stream to Reello'), el('p', live ? `${this.program?.stats.fps ?? 0} pictures a second. The game always comes first: the stream slows down before the game does.` : 'Everyone on Plajah will be able to watch. Your choices are remembered, so next time is one press.'));
    const pick = <T extends string>(name: string, all: Record<T, { name: string; hint?: string }>, now: T, set: (id: T) => void): void => {
      const row = el('div', '', 'r'); p.append(el('label', name), row);
      for (const id of Object.keys(all) as T[]) { const b = el('button', all[id].name); b.title = all[id].hint ?? ''; b.setAttribute('aria-pressed', String(id === now)); b.onclick = () => { for (const c of Array.from(row.children)) c.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-pressed', 'true'); set(id); }; row.append(b); }
    };
    let name: HTMLInputElement | null = null;
    if (!live) { name = el('input'); name.type = 'text'; name.maxLength = 90; name.value = this.title; name.placeholder = `${this.o.gameName} live`; name.setAttribute('aria-label', 'Stream title'); p.append(el('label', 'Title'), name); }
    if (canCompose()) pick('Picture', LAYOUTS, this.setup.layout, id => { this.keep({ layout: id }); this.program?.setLayout(id); if (this.program && LAYOUTS[id].cam && !this.ownCam && !v?.cameraTrack) void this.camForStream().then(() => this.feed()); });
    else p.append(el('p', 'This browser can stream the game but not add your camera. Chrome, Edge and the Plajah app can.'));
    pick('Sound', SOUNDS, this.setup.sound, id => { this.keep({ sound: id }); this.program?.setSound(id); });
    if (!live) pick('Quality', QUALITIES, this.setup.quality, id => this.keep({ quality: id }));
    if (v?.state.status === 'on') { const l = el('label'), c = el('input'); c.type = 'checkbox'; c.checked = !!v.state.streamOk; c.onchange = () => v.setStreamOk(c.checked); l.append(c, ' Players here may put my voice on their streams'); p.append(l); }
    const mic = v?.mic ?? this.ownMic; if (live && mic) { const l = el('label'), c = el('input'); c.type = 'checkbox'; c.checked = mic.muted; c.onchange = () => { if (v?.mic === mic) v.setMuted(c.checked); else mic.setMuted(c.checked); }; l.append(c, ' Mute my microphone'); p.append(l); }
    const r = el('div', '', 'r'), go = el('button', live ? 'End stream' : 'Go live', 'go'), no = el('button', live ? 'Close' : 'Cancel'); r.style.marginTop = '16px'; r.append(go, no); p.append(r);
    no.onclick = () => this.close(); go.onclick = () => { if (live) { this.end(); return; } this.title = name?.value ?? ''; this.keep({ seen: true }); this.close(); void this.pickWindow().then(ok => { if (ok) void this.go(); }); }; go.focus();
  }
  dispose(): void { this.end(); cancelAnimationFrame(this.raf); removeEventListener('pagehide', this.leaving); this.tiles.remove(); this.camBtn.remove(); this.liveBtn.remove(); }
}
