// Spoken voice for the campaign: the Narrator (the tale's teller) and Haru. Lines live in narration.ts; the
// recorded clips sit in public/games/era-clash/3d/assets/voice/<id>.mp3 with voice.json listing the ones that
// exist. A line without a clip still shows its subtitle for as long as it would take to say, so the story reads
// the same before every clip is recorded. There is no device speech fallback: system voices change from
// machine to machine (the Opus rule).
import { LINES, NARRATOR, type Line } from './narration';

const BASE = '/games/era-clash/3d/assets/voice/';

export class Voice {
  private have = new Set<string>();
  private bufs = new Map<string, Promise<AudioBuffer | null>>();
  private listed: Promise<void>;
  private queue: { line: Line; resolve: () => void; prio: number }[] = [];
  private cur: { src: AudioBufferSourceNode | null; timer: number; line: Line; prio: number; resolve: () => void } | null = null;
  private said = new Set<string>();
  private sub: HTMLDivElement;
  private bus: GainNode;
  /** Called with 1 while someone speaks, 0 after: the music ducks under the voice. */
  onSpeaking: ((on: boolean) => void) | null = null;
  /** When each line last began to sound (performance.now), for scenes that measure their pacing. */
  readonly startedAt = new Map<string, number>();
  subtitles = true;
  private lastBark = 0;
  /** true from the moment a line is taken off the queue (even while its clip loads) until it ends */
  private busy = false;
  private gen = 0;

  constructor(private actx: AudioContext, out: AudioNode) {
    this.bus = actx.createGain(); this.bus.gain.value = 1.15; this.bus.connect(out);
    this.sub = document.createElement('div'); this.sub.id = 'sub';
    document.body.appendChild(this.sub);
    this.listed = fetch(BASE + 'voice.json').then((r) => (r.ok ? r.json() : { lines: [] })).then((m: { lines?: string[] }) => { for (const id of m.lines ?? []) this.have.add(id); }).catch(() => {});
  }
  get speaking() { return this.busy; }
  hasClip(id: string) { return this.have.has(id); }
  private load(id: string) {
    if (!this.have.has(id)) return Promise.resolve(null);
    let p = this.bufs.get(id);
    if (!p) { p = fetch(BASE + id + '.mp3').then((r) => r.arrayBuffer()).then((b) => this.actx.decodeAudioData(b)).catch(() => null); this.bufs.set(id, p); }
    return p;
  }
  /** Warm the clips a scene is about to need. */
  preload(ids: string[]) { for (const id of ids) void this.load(id); }
  /** A clip's length in seconds once decoded (null when the line has none), for scenes timed to their lines. */
  async clipSec(id: string): Promise<number | null> {
    // voice.json may still be in flight when a scene asks
    await this.listed;
    return (await this.load(id))?.duration ?? null;
  }

  /**
   * Say a line. `once`: never again this run. Priority: 2 story (queued, never cut), 1 guidance (queued behind
   * story; dropped if a story line is waiting), 0 a combat bark (dropped when anything else is speaking, and at
   * most one every 9 s).
   */
  say(id: string, o: { once?: boolean; prio?: 0 | 1 | 2 } = {}): Promise<void> {
    const line = LINES[id]; if (!line) return Promise.resolve();
    const prio = o.prio ?? (line.who === 'Haru' && line.bark ? 0 : 2);
    if (o.once && this.said.has(id)) return Promise.resolve();
    if (prio === 0) {
      const now = performance.now();
      if (this.busy || this.queue.length || now - this.lastBark < 9000) return Promise.resolve();
      this.lastBark = now;
    }
    if (prio === 1 && this.queue.some((q) => q.prio === 2)) return Promise.resolve();
    this.said.add(id);
    return new Promise((resolve) => { this.queue.push({ line, resolve, prio }); if (!this.busy) void this.next(); });
  }
  /** Stop everything (the story card's Skip, leaving a scene). */
  hush() {
    for (const q of this.queue) q.resolve();
    this.queue.length = 0;
    this.gen++; this.busy = false;
    if (this.cur) { try { this.cur.src?.stop(); } catch { /* */ } clearTimeout(this.cur.timer); const r = this.cur.resolve; this.cur = null; r(); }
    this.showSub(null); this.onSpeaking?.(false);
  }
  private async next() {
    if (this.busy) return;   // one voice at a time: never start a line while another is loading or playing
    const q = this.queue.shift();
    if (!q) { this.cur = null; this.showSub(null); this.onSpeaking?.(false); return; }
    this.busy = true;
    const gen = this.gen;
    const buf = await this.load(q.line.id);
    if (gen !== this.gen) { q.resolve(); return; }   // hushed while the clip loaded
    if (this.actx.state === 'suspended') void this.actx.resume();
    this.startedAt.set(q.line.id, performance.now());
    this.onSpeaking?.(true);
    this.showSub(q.line);
    const done = () => { if (this.cur?.line !== q.line) return; clearTimeout(this.cur.timer); this.cur = null; q.resolve(); window.setTimeout(() => { this.busy = false; if (gen === this.gen) void this.next(); }, 260); };
    let src: AudioBufferSourceNode | null = null;
    let ms = Math.max(1800, q.line.text.split(/\s+/).length * 330 + 600);
    if (buf) {
      src = this.actx.createBufferSource(); src.buffer = buf; src.connect(this.bus); src.start();
      src.onended = done; ms = buf.duration * 1000 + 1500;   // a safety net if onended never comes
    }
    this.cur = { src, timer: window.setTimeout(done, ms), line: q.line, prio: q.prio, resolve: q.resolve };
  }
  private showSub(l: Line | null) {
    if (!l || !this.subtitles) { this.sub.classList.remove('on'); return; }
    this.sub.innerHTML = `<b class="${l.who === 'Haru' ? 'h' : 'n'}">${l.who === 'Haru' ? 'HARU' : NARRATOR.name.toUpperCase()}</b>${l.text}`;
    this.sub.classList.add('on');
  }
}
