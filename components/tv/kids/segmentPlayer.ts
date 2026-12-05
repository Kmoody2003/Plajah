// Plays a segment on one canvas: sets, puppets, counting objects, captions, songs and tap-to-answer choices.
// Every frame is a function of (beat, time in beat, answer state), so any moment can be shown with seek().
import { beatSeconds, segmentSeconds, type Beat, type Board, type Mood, type Segment, type Who } from '../../../services/kids/types';
import { canvas, ellipse, paperGrain, roundRect, vinyl, type Ctx } from './paintKit';
import { drawKith, LOOKS, REST_POSE, warmKith, type PuppetPose, type Viseme } from './kithPuppet';
import { butterfly, drawItem, drawSet, drum, flower } from './gardenSet';
import * as audio from './kidsAudio';
import { recordedLine } from '../../../services/kids/voice';
import { SongTrack, BedTrack } from './songTrack';
import { beatsAt, mouthAt, songPosition } from '../../../services/kids/songSync';
import { dance, leadFor } from '../../../services/kids/choreo';
import { moveFocus, remoteAction, startFocus } from '../../../services/kids/remote';
import type { KidsEvent } from '../../../services/kids/sessionStats';

const W = 1920, H = 1080;
const FONT = "Outfit, 'Trebuchet MS', system-ui, sans-serif";
const CAST: Who[] = ['chora', 'tutto', 'reello'];
const HOME: Record<Who, { x: number; s: number }> = { chora: { x: 330, s: 1.28 }, tutto: { x: 960, s: 1.34 }, reello: { x: 1590, s: 1.28 } };
const FLOOR = 962;

function visemeAt(text: string, t: number): Viseme {
  const letters = text.toLowerCase().replace(/[^a-z ]/g, '');
  const ch = letters[Math.floor(t * 13)];
  if (ch === undefined) return 'rest';
  if ('a'.includes(ch)) return 'A';
  if ('eiy'.includes(ch)) return 'E';
  if ('ouw'.includes(ch)) return 'O';
  if ('mbp'.includes(ch)) return 'M';
  if ('fv'.includes(ch)) return 'F';
  return ch === ' ' ? 'M' : 'E';
}

export class SegmentPlayer {
  index = 0;
  private t = 0;           // seconds into the beat
  private clock = 0;       // free-running, for idle motion
  private ctx: Ctx;
  private grain: CanvasPattern;
  private playing = false;
  private voiced = true;
  private speaking = false;
  private solved = false;
  private wrong = new Set<number>();
  private focus = 0;       // the choice the remote is on
  private solvedAt = 0;
  private fired = new Set<string>();
  private last = 0;
  private raf = 0;
  private buttons: { x: number; y: number; r: number; i: number; w: number }[] = [];
  private tries = 0;
  private unsent = 0;      // seconds watched not yet reported
  private track = new SongTrack();
  private bed = new BedTrack();
  /** hears what was watched and answered; the show works the same with nobody listening */
  onEvent: (e: KidsEvent) => void = () => {};

  constructor(private view: HTMLCanvasElement, readonly segment: Segment) {
    view.width = W; view.height = H;
    this.ctx = view.getContext('2d')!;
    warmKith();
    const g = paperGrain();
    this.grain = this.ctx.createPattern(g, 'repeat')!;
    view.addEventListener('pointerdown', this.tap);
    this.draw();
  }

  get beat(): Beat { return this.segment.beats[this.index]; }
  get duration() { return segmentSeconds(this.segment); }
  private get night() { return this.segment.dayPart === 'bedtime'; }

  play() {
    audio.unlockAudio();
    if (this.playing) return;
    this.playing = true; this.last = performance.now();
    this.enter();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
      this.step(dt); this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  pause() { this.playing = false; cancelAnimationFrame(this.raf); audio.hush(); this.track.pause(); this.bed.pause(); this.report(); }

  private report() {
    if (this.unsent <= 0) return;
    const s = this.segment;
    this.onEvent({ type: 'watched', id: s.id, title: s.title, age: s.age, goal: s.goal, seconds: this.unsent });
    this.unsent = 0;
  }
  setVoice(on: boolean) { this.voiced = on; if (!on) { audio.hush(); this.speaking = false; } }
  /** the TV's mute: voices, songs, beds and effects together */
  setMuted(muted: boolean) { this.setVoice(!muted); this.track.setMuted(muted); this.bed.setMuted(muted); audio.setMuted(muted); }
  dispose() { this.pause(); this.view.removeEventListener('pointerdown', this.tap); }

  /** show a given moment without playing (also used for review stills) */
  seek(index: number, seconds = 0, answered = false) {
    this.index = Math.max(0, Math.min(this.segment.beats.length - 1, index));
    this.t = seconds; this.clock = index * 3 + seconds; this.solved = answered; this.solvedAt = Math.max(0, seconds - 1);
    this.wrong.clear(); this.fired.clear(); this.resetFocus();
    this.track.unload();
    const b = this.beat;
    if (b.k === 'song') this.track.load(this.index, b);
    if (this.playing) this.enter();
    this.draw();
  }

  private enter() {
    const b = this.beat;
    this.solved = false; this.wrong.clear(); this.fired.clear(); this.speaking = false; this.resetFocus(); this.tries = 0;
    if (b.k === 'song') { this.bed.pause(); this.track.load(this.index, b); this.track.play(this.t); }
    // no music under speech for toddlers: it competes with the words they are learning
    else if (b.k === 'say' && this.segment.age === 'toddler' && !this.night) { this.track.unload(); this.bed.pause(); }
    else {
      this.track.unload();
      this.bed.play(this.night ? 'bedtime' : b.k === 'ask' ? 'thinking' : this.segment.age === 'toddler' ? 'toddler' : 'play', b.k === 'say' || b.k === 'ask' ? 0.12 : 0.28);
    }
    if ((b.k === 'say' || b.k === 'ask' || b.k === 'move') && this.voiced) {
      this.speak(b.k === 'move' ? 'tutto' : b.who, b.text);
    }
    this.preloadAhead();
    if (b.k === 'say' && b.sound === 'pop') audio.pop(b.board?.type === 'count' ? b.board.shown : 2);
    if (b.k === 'say' && b.sound === 'drum' && !(b.board?.type === 'count' && b.board.shown > 0 && !b.board.pop)) audio.thump();
  }

  /** the lines of this beat and the next few */
  private preloadAhead() {
    for (const b of this.segment.beats.slice(this.index, this.index + 5)) {
      if (b.k === 'say') audio.preload(b.who, b.text);
      if (b.k === 'move') audio.preload('tutto', b.text);
      if (b.k === 'ask') for (const t of [b.text, b.praise, b.retry]) audio.preload(b.who, t);
    }
  }

  private speak(who: Who, text: string) {
    this.speaking = true;
    audio.say(who, text, () => { this.speaking = false; });
  }

  private next() {
    const b = this.beat;
    if (b.k === 'ask') this.onEvent({ type: 'answer', record: { segment: this.segment.id, question: b.text, tries: this.tries, correct: this.solved } });
    if (this.index >= this.segment.beats.length - 1) { this.pause(); this.onEvent({ type: 'finished', id: this.segment.id }); return; }
    this.index++; this.t = 0; this.enter();
  }

  private step(dt: number) {
    this.clock += dt; this.unsent += dt;
    if (this.unsent >= 5) this.report();
    const b = this.beat;
    if (b.k === 'song' && this.track.recorded) {
      // the picture follows the recording, never the other way round
      const at = this.track.time(dt);
      if (at !== null) { this.t = at; if (this.track.over) this.next(); return; }
      this.t = 0;          // the file would not play: sing it on the synth from the top
    } else this.t += dt;
    if (b.k === 'song') this.sing(b);
    if (b.k === 'say' && b.sound === 'drum' && b.board?.type === 'count' && !b.board.pop) {
      // play back the beats already on show
      for (let i = 0; i < b.board.shown; i++) this.once(`d${i}`, this.t > 1.4 + i * 0.36, () => audio.thump());
    }
    if (b.k === 'ask') {
      if (this.solved) { const u = this.t - this.solvedAt; if (u > 3 && (!this.speaking || u > 9)) this.next(); return; }
      // nobody answered: carry on kindly; the show never waits forever
      if (this.t > b.dur && (!this.speaking || this.t > b.dur + 4)) this.next();
      return;
    }
    const len = b.k === 'song' ? this.track.timing(b).seconds : beatSeconds(b);
    if (this.t >= len && (!this.speaking || this.t > len + 4)) this.next();
  }

  private once(key: string, when: boolean, fn: () => void) { if (when && !this.fired.has(key)) { this.fired.add(key); fn(); } }

  private sing(b: Extract<Beat, { k: 'song' }>) {
    const spb = 60 / b.bpm;
    let at = 0.6;
    b.lines.forEach((line, l) => line.words.forEach((_, w) => {
      this.once(`n${l}.${w}`, this.t >= at, () => {
        audio.mallet(line.notes[w] + (this.night ? 0 : 12), 0, this.night ? 0.2 : 0.4);
        if (!this.night && w % 2 === 0) audio.bass(w < 4 ? 0 : line.notes[w] >= 5 ? 5 : 7, 0, spb * 1.8);
      });
      at += line.beats[w] * spb;
    }));
  }

  private tap = (e: PointerEvent) => {
    audio.unlockAudio();
    const b = this.beat;
    if (b.k !== 'ask' || this.solved) return;
    const r = this.view.getBoundingClientRect();
    const k = Math.min(r.width / W, r.height / H);
    const x = (e.clientX - r.left - (r.width - W * k) / 2) / k, y = (e.clientY - r.top - (r.height - H * k) / 2) / k;
    const hit = this.buttons.find((bt) => Math.abs(bt.x - x) < bt.w / 2 && Math.abs(bt.y - y) < bt.r);
    if (hit) this.choose(hit.i);
  };

  private resetFocus() {
    const b = this.segment.beats[this.index];
    this.focus = b.k === 'ask' ? startFocus(b.choices.length) : 0;
  }

  /** answer the question on screen with choice i (tap or remote) */
  private choose(i: number) {
    const b = this.beat;
    if (b.k !== 'ask' || this.solved || this.wrong.has(i)) return;
    this.tries++;
    if (i === b.answer) {
      this.solved = true; this.solvedAt = this.t; this.focus = i; audio.chime();
      if (this.voiced) this.speak(b.who, b.praise);
    } else {
      this.wrong.add(i); this.focus = startFocus(b.choices.length, this.wrong); audio.tryAgain();
      // a second try deserves time to think
      this.t = Math.min(this.t, Math.max(0, b.dur - 8));
      if (this.voiced) this.speak(b.who, b.retry);
    }
    if (!this.playing) this.draw();
  }

  /**
   * A remote or keyboard press. Returns true when the show used it; false leaves it to the host, so outside a
   * question the arrows stay free for the TV's own guide and menus.
   */
  handleKey(key: string): boolean {
    const action = remoteAction(key), b = this.beat;
    if (!action || action === 'playpause' || b.k !== 'ask' || this.solved) return false;
    audio.unlockAudio();
    if (action === 'ok') this.choose(this.focus);
    else {
      const next = moveFocus(this.focus, action === 'left' ? -1 : 1, b.choices.length, this.wrong);
      if (next !== this.focus) { this.focus = next; audio.mallet(12 + next * 2, 0, 0.16); }
      if (!this.playing) this.draw();
    }
    return true;
  }

  // ── drawing ────────────────────────────────────────────────────────────────
  private pose(who: Who, b: Beat): PuppetPose {
    const t = this.clock + CAST.indexOf(who) * 1.7;
    const p: PuppetPose = { ...REST_POSE };
    p.blink = t % 3.9 < 0.13 ? 1 : 0;
    p.headTilt = Math.sin(t * 0.9) * 0.035;
    p.squash = 1 + Math.sin(t * 2.1) * 0.008;
    p.wag = Math.sin(t * 1.6) * 0.09;
    p.wing = Math.sin(t * 2.4) * 0.1;
    if (b.k === 'say' || b.k === 'ask') {
      const mine = b.who === who;
      const mood: Mood = b.k === 'ask' ? (this.solved ? 'happy' : mine ? 'happy' : 'think') : b.mood ?? 'calm';
      p.mood = b.feel?.[who] ?? (mine ? mood : mood === 'wow' ? 'happy' : 'calm');
      p.lookX = mine ? 0 : Math.sign(HOME[b.who].x - HOME[who].x);
      if (mine) {
        // the mouth runs for as long as the recording does, and by letter count when there is none
        const guess = b.text.length / 13;
        const spoken = recordedLine(b.who, b.text)?.seconds ?? guess;
        if (this.t < spoken) { p.mouth = visemeAt(b.text, (this.t * guess) / spoken); p.headTilt += Math.sin(this.t * 7) * 0.02; }
        p.armR = who === 'reello' ? 0.15 : 2.0 + Math.sin(this.t * 3.2) * 0.18;
        if (p.armR > 0.5) p.armL = 0.55;
        if (b.k === 'say' && b.hop) { p.hop = Math.max(0, Math.sin(Math.min(1, this.t * 2) * Math.PI)) * 26; }
      }
      if (b.k === 'ask' && this.solved) {
        const u = this.t - this.solvedAt;
        p.hop = Math.abs(Math.sin(u * 6)) * 34 * Math.max(0, 1 - u / 2.4); p.armL = p.armR = 2.5; p.mood = 'happy';
      }
    } else if (b.k === 'song') {
      const take = this.track.timing(b), at = songPosition(take, this.t);
      const lead = leadFor(at.line, take.lines.length), singer = lead === null || lead === who;
      Object.assign(p, dance(who, beatsAt(take, this.t, this.track.bpm(b)), this.night, this.segment.age === 'toddler'));
      p.mood = this.night ? 'calm' : 'happy';
      p.mouth = singer ? mouthAt(take, this.t) : 'rest';
      // the others turn to whoever has the line
      p.lookX = lead && !singer ? Math.sign(HOME[lead].x - HOME[who].x) : 0;
    } else if (b.k === 'move') {
      p.mood = 'happy';
      const u = this.t;
      if (b.style === 'stretch') { const k = (Math.sin(u * 1.5 - 1.2) + 1) / 2; p.armL = p.armR = 0.7 + k * 2.2; p.squash = 1 + k * 0.07; }
      if (b.style === 'hop') { p.hop = Math.abs(Math.sin(u * 3.6)) * 90; p.armL = p.armR = 1.1; p.squash = p.hop < 8 ? 0.9 : 1.04; }
      if (b.style === 'wiggle') { p.headTilt = Math.sin(u * 7) * 0.16; p.wag = Math.sin(u * 7) * 0.45; p.wing = Math.sin(u * 11) * 0.45; p.armL = 1.2 + Math.sin(u * 7) * 0.7; p.armR = 1.2 - Math.sin(u * 7) * 0.7; }
      if (b.style === 'breathe') { const k = (1 - Math.cos((u / 8) * Math.PI * 2)) / 2; p.squash = 0.97 + k * 0.09; p.mood = 'calm'; p.blink = 1; p.armL = p.armR = 0.6 + k * 0.7; }
    } else {
      p.mood = 'happy';
      if (who !== 'reello') { p.armR = 2.5 + Math.sin(this.clock * 6) * 0.3; p.armL = 0.6; }
    }
    return p;
  }

  private text(s: string, x: number, y: number, size: number, fill: string, align: CanvasTextAlign = 'center', weight = 800) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = fill;
    c.fillText(s, x, y);
  }

  private ink(day: string, dark: string) { return this.night ? dark : day; }

  private panel(x: number, y: number, w: number, h: number, r = 38) {
    const c = this.ctx;
    c.save(); c.shadowColor = 'rgba(40,16,70,0.28)'; c.shadowBlur = 30; c.shadowOffsetY = 12;
    c.fillStyle = this.ink('rgba(255,251,244,0.96)', 'rgba(20,16,48,0.82)'); c.fill(roundRect(x, y, w, h, r)); c.restore();
  }

  private wrap(s: string, size: number, max: number): string[] {
    this.ctx.font = `800 ${size}px ${FONT}`;
    const lines: string[] = [''];
    for (const w of s.split(' ')) {
      const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${w}` : w;
      if (this.ctx.measureText(next).width > max && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = next;
    }
    return lines;
  }

  /** whatever is on show above the cast */
  private board(bd: Board | undefined, singing: boolean) {
    if (!bd) return;
    const c = this.ctx;
    if (bd.type === 'count') {
      const gap = Math.min(168, 1500 / bd.total), x0 = W / 2 - ((bd.total - 1) * gap) / 2;
      const y = singing ? 480 : bd.thing === 'butterfly' ? 300 : bd.thing === 'star' ? 300 : 410;
      for (let i = 0; i < bd.total; i++) {
        const grow = i < bd.shown ? (bd.pop && i === bd.shown - 1 ? Math.min(1, this.t * 2.4) : 1) : 0;
        const x = x0 + i * gap, yy = y + (bd.thing === 'butterfly' ? (i % 2 ? 56 : -20) : 0);
        const added = bd.addedFrom !== undefined && i >= bd.addedFrom;
        if (bd.thing === 'star') {
          c.save(); c.globalAlpha = grow ? 1 : 0.22;
          drawItem(c, { kind: 'star', color: 'yellow' }, x, yy, 0.82 * (grow ? 0.7 + grow * 0.3 : 1), this.clock, i); c.restore();
        } else [flower, butterfly, drum][['flower', 'butterfly', 'drum'].indexOf(bd.thing)](c, x, yy, i, grow, this.clock, added && !!bd.pop && grow > 0);
        if (grow >= 1) this.numberTag(x, y + (bd.thing === 'butterfly' ? 132 : bd.thing === 'star' ? 104 : 44), i + 1, added);
      }
    } else if (bd.type === 'row') {
      const gap = 330, x0 = W / 2 - ((bd.items.length - 1) * gap) / 2, y = singing ? 440 : 300;
      bd.items.forEach((item, i) => {
        const lit = bd.lit === i;
        if (lit) { c.fillStyle = 'rgba(255,255,255,0.8)'; c.fill(ellipse(x0 + i * gap, y, 138 + Math.sin(this.clock * 4) * 6, 138)); }
        c.save(); c.globalAlpha = bd.lit === undefined || lit ? 1 : 0.35;
        drawItem(c, item, x0 + i * gap, y, singing ? 0.85 : lit ? 1.35 : 1.15, this.clock, i); c.restore();
      });
    } else if (bd.item.kind === 'painting') {
      drawItem(c, bd.item, W / 2, singing ? 450 : 300, 1.5, this.clock);
    } else {
      const y = singing ? 450 : 250;
      drawItem(c, bd.item, W / 2, y, singing ? 1 : 1.6 * Math.min(1, 0.75 + this.t), this.clock);
      if (bd.label && !singing) {
        this.panel(W / 2 - 170, 410, 340, 92, 46);
        this.text(bd.label, W / 2, 459, 60, this.ink('#3a1d55', '#f6e9ff'));
      }
    }
  }

  private numberTag(x: number, y: number, n: number, added: boolean) {
    const c = this.ctx;
    c.fillStyle = added ? '#7a2fb8' : this.ink('rgba(255,251,244,0.95)', 'rgba(20,16,48,0.85)'); c.fill(ellipse(x, y, 32, 32));
    this.text(String(n), x, y + 2, 40, added ? '#fff' : this.ink('#3a1d55', '#f6e9ff'));
  }

  private ask(b: Extract<Beat, { k: 'ask' }>) {
    this.panel(380, 40, 1130, 130);
    this.text(this.solved ? b.praise : b.text, 945, 107, 46, '#3a1d55');
    const words = b.choices.some((ch) => 'word' in ch);
    const gap = words ? 400 : 250;
    this.buttons = b.choices.map((_, i) => ({ x: W / 2 + (i - (b.choices.length - 1) / 2) * gap, y: 936, r: 92, i, w: words ? 350 : 184 }));
    for (const bt of this.buttons) {
      const choice = b.choices[bt.i];
      const right = this.solved && bt.i === b.answer, off = this.wrong.has(bt.i) || (this.solved && !right);
      const c = this.ctx;
      c.save(); c.globalAlpha = off ? 0.35 : 1;
      const focused = !this.solved && bt.i === this.focus;
      const s = right ? 1.14 : focused ? 1.14 : 1 + Math.sin(this.clock * 2.4 + bt.x) * 0.02;
      c.translate(bt.x, bt.y); c.scale(s, s);
      c.shadowColor = 'rgba(40,16,70,0.35)'; c.shadowBlur = 24; c.shadowOffsetY = 10;
      const shape = (grow: number) => (words ? roundRect(-bt.w / 2 - grow, -bt.r + 12 - grow, bt.w + grow * 2, bt.r * 2 - 24 + grow * 2, 60 + grow) : ellipse(0, 0, bt.r + grow, bt.r + grow));
      c.fillStyle = right ? '#38a169' : '#fffaf2'; c.fill(shape(0)); c.shadowColor = 'transparent';
      c.lineWidth = 9; c.strokeStyle = LOOKS[b.who].tag; c.stroke(shape(-6));
      if (focused) {
        // a thick two-tone ring reads from across a room, on any background
        c.lineWidth = 12; c.strokeStyle = '#3a1d55'; c.stroke(shape(13));
        c.lineWidth = 7; c.strokeStyle = '#ffd23f'; c.stroke(shape(13));
      }
      if ('word' in choice) this.text(choice.word, 0, 2, 62, right ? '#fff' : '#3a1d55');
      else if ('item' in choice) drawItem(c, choice.item, 0, 0, 0.78, this.clock);
      else {
        this.text(String(choice.n), 0, -8, 82, right ? '#fff' : '#3a1d55');
        // dots under the numeral, for children who count before they read numbers
        for (let d = 0; d < choice.n; d++) { c.fillStyle = right ? '#fff' : LOOKS[b.who].tag; c.fill(ellipse((d - (choice.n - 1) / 2) * 19, 50, 7, 7)); }
      }
      c.restore();
    }
    if (!this.solved) {
      const c = this.ctx;
      const hx = words ? 1700 : 340, hy = words ? 110 : 937;
      c.fillStyle = 'rgba(30,18,56,0.72)'; c.fill(roundRect(hx - 175, hy - 37, 350, 72, 36));
      this.text('◀ ▶ then OK, or tap', hx, hy, 30, '#fff', 'center', 600);
      const left = Math.max(0, 1 - this.t / b.dur);
      this.ctx.fillStyle = 'rgba(255,255,255,0.5)'; this.ctx.fill(roundRect(760, 1046, 400, 14, 7));
      this.ctx.fillStyle = '#fff'; this.ctx.fill(roundRect(760, 1046, Math.max(14, 400 * left), 14, 7));
    }
  }

  private caption(who: Who | null, s: string) {
    const lines = this.wrap(s, 48, 1360);
    const h = 40 + lines.length * 56, y = H - h - 26;
    this.panel(230, y, 1460, h, 34);
    if (who) {
      this.ctx.fillStyle = LOOKS[who].tag; this.ctx.fill(roundRect(262, y - 32, 210, 58, 29));
      this.text(LOOKS[who].name, 367, y - 2, 34, '#fff');
    }
    lines.forEach((l, i) => this.text(l, W / 2, y + 48 + i * 56, 48, this.ink('#2f1747', '#f1e6ff')));
  }

  private lyrics(b: Extract<Beat, { k: 'song' }>) {
    const take = this.track.timing(b), s = songPosition(take, this.t), c = this.ctx;
    this.panel(260, 70, 1400, 220, 46);
    [s.line, s.line + 1].forEach((li, row) => {
      const line = take.lines[li]?.map((w) => w[0]);
      if (!line) return;
      let size = row ? 46 : 70;
      c.font = `800 ${size}px ${FONT}`;
      const wide = c.measureText(line.join(' ')).width;
      if (wide > 1320) size = Math.floor((size * 1320) / wide);
      c.font = `800 ${size}px ${FONT}`;
      const words = line.map((w, i) => (w.endsWith('-') ? w.slice(0, -1) : i === line.length - 1 ? w : `${w} `));
      const widths = words.map((w) => c.measureText(w).width);
      let x = W / 2 - widths.reduce((a, v) => a + v, 0) / 2;
      const y = row ? 240 : 150;
      words.forEach((w, i) => {
        const on = !row && i === s.word && s.singing, past = !row && i <= s.word && !on;
        this.text(w, x, y, size, on ? this.ink('#d81b6a', '#ffd27a') : past ? this.ink('#7a2fb8', '#c9a8ff') : row ? this.ink('rgba(58,29,85,0.45)', 'rgba(241,230,255,0.4)') : this.ink('#3a1d55', '#f1e6ff'), 'left');
        if (on) { c.fillStyle = '#ff9a2c'; c.fill(ellipse(x + c.measureText(w.trim()).width / 2, y - 58 - Math.abs(Math.sin(this.t * 7)) * 14, 15, 15)); }
        x += widths[i];
      });
    });
  }

  draw() {
    const c = this.ctx, b = this.beat;
    drawSet(c, b.scene);
    if (b.k === 'say' || b.k === 'song' || b.k === 'ask') this.board(b.board, b.k === 'song');
    const bigTitle = b.k === 'title';
    for (const who of CAST) {
      const h = HOME[who];
      const speaker = (b.k === 'say' || b.k === 'ask') && b.who === who;
      const scale = h.s * (speaker ? 1.06 : 1) * (bigTitle ? 0.94 : b.k === 'move' ? 1.05 : b.k === 'say' ? 0.92 : b.k === 'ask' ? 0.66 : 1);
      const x = b.k === 'say' || b.k === 'ask' ? h.x + (who === 'chora' ? -60 : who === 'reello' ? 60 : 0) : h.x;
      drawKith(c, who, x, b.k === 'title' || b.k === 'song' || b.k === 'move' ? FLOOR : b.k === 'ask' ? 812 : FLOOR - 32, scale, this.pose(who, b));
    }
    // bedtime: the whole picture sinks toward deep blue, then captions sit on top
    if (this.night) { c.save(); c.globalCompositeOperation = 'multiply'; c.fillStyle = 'rgba(96,84,156,0.55)'; c.fillRect(0, 0, W, H); c.restore(); }
    if (b.k === 'title') {
      this.panel(420, 84, 1080, 270, 60);
      this.text(b.title, W / 2, 186, 100, this.ink('#5c1a86', '#f4e4ff'));
      this.text(b.sub, W / 2, 286, 46, this.ink('#c2306a', '#ffd9a0'), 'center', 600);
    } else if (b.k === 'song') this.lyrics(b);
    else if (b.k === 'move') { this.panel(360, 80, 1200, 150); this.text(b.text, W / 2, 158, 60, this.ink('#3a1d55', '#f1e6ff')); }
    else if (b.k === 'ask') this.ask(b);
    else {
      this.caption(b.who, b.text);
      if (b.grownup) {
        c.font = `600 34px ${FONT}`;
        const text = `Grown-up: ${b.grownup}`, w = c.measureText(text).width + 60;
        c.fillStyle = 'rgba(30,18,56,0.82)'; c.fill(roundRect(W - w - 30, 28, w, 66, 33));
        this.text(text, W - w / 2 - 30, 62, 34, '#ffe9bd', 'center', 600);
      }
    }
    if (b.k === 'title' && b.fade) { c.fillStyle = `rgba(0,0,0,${Math.min(0.94, Math.max(0, (this.t - 3) / (b.dur - 3)))})`; c.fillRect(0, 0, W, H); }
    // paper grain over the whole frame
    c.save(); c.globalCompositeOperation = 'overlay'; c.globalAlpha = 0.2; c.fillStyle = this.grain; c.fillRect(0, 0, W, H); c.restore();
  }

  /** a painted line-up of the cast, for judging the characters up close */
  static castSheet(): HTMLCanvasElement {
    const [cv, c] = canvas(W, 760);
    c.fillStyle = '#fbf3e6'; c.fillRect(0, 0, W, 760);
    vinyl(c, roundRect(40, 40, W - 80, 680, 48), { x: 40, y: 40, w: W - 80, h: 680 }, ['#fffaf2', '#f6e8d8'], { seed: 'sheet', shade: 0.06 });
    CAST.forEach((who, i) => {
      drawKith(c, who, 360 + i * 600, 630, 1.62, { ...REST_POSE, mood: 'happy', armL: who === 'tutto' ? 2.2 : 0.15, armR: who === 'tutto' ? 0.5 : 0.15 });
      c.font = `800 52px ${FONT}`; c.textAlign = 'center'; c.fillStyle = LOOKS[who].tag; c.fillText(LOOKS[who].name, 360 + i * 600, 696);
    });
    return cv;
  }
}
