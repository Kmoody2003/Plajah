// "Who's watching?" — shown before the show. Works with a remote (left, right, OK) or a tap.
import { ellipse, roundRect } from './paintKit';
import { drawSet } from './gardenSet';
import { drawKith, REST_POSE } from './kithPuppet';
import { moveFocus, remoteAction } from '../../../services/kids/remote';
import type { Viewer } from '../../../services/kids/sessionStats';

const W = 1920, H = 1080;
const FONT = "Outfit, 'Trebuchet MS', system-ui, sans-serif";
const TINTS = ['#d63592', '#f06f1f', '#7a2fb8', '#2f8f6a', '#5a6b8c'];

export class ViewerPicker {
  private focus = 0;
  private done = false;

  constructor(private view: HTMLCanvasElement, private viewers: Viewer[], private onPick: (v: Viewer) => void) {
    view.width = W; view.height = H;
    view.addEventListener('pointerdown', this.tap);
    this.draw();
  }

  private x(i: number) { return W / 2 + (i - (this.viewers.length - 1) / 2) * 360; }

  private pick(i: number) {
    if (this.done) return;
    this.done = true;
    this.view.removeEventListener('pointerdown', this.tap);
    this.onPick(this.viewers[i]);
  }

  private tap = (e: PointerEvent) => {
    const r = this.view.getBoundingClientRect(), k = Math.min(r.width / W, r.height / H);
    const x = (e.clientX - r.left - (r.width - W * k) / 2) / k, y = (e.clientY - r.top - (r.height - H * k) / 2) / k;
    const i = this.viewers.findIndex((_, n) => Math.hypot(this.x(n) - x, 520 - y) < 170);
    if (i >= 0) this.pick(i);
  };

  handleKey(key: string): boolean {
    const a = remoteAction(key);
    if (this.done || !a || a === 'playpause') return false;
    if (a === 'ok') this.pick(this.focus);
    else { this.focus = moveFocus(this.focus, a === 'left' ? -1 : 1, this.viewers.length, new Set()); this.draw(); }
    return true;
  }

  draw() {
    const c = this.view.getContext('2d')!;
    drawSet(c, 'title');
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = 'rgba(255,251,244,0.96)'; c.fill(roundRect(560, 90, 800, 170, 60));
    c.fillStyle = '#5c1a86'; c.font = `800 84px ${FONT}`; c.fillText("Who's watching?", W / 2, 178);
    this.viewers.forEach((v, i) => {
      const on = i === this.focus, r = on ? 168 : 146;
      c.fillStyle = '#fffaf2'; c.fill(ellipse(this.x(i), 520, r, r));
      c.lineWidth = 14; c.strokeStyle = TINTS[i % TINTS.length]; c.stroke(ellipse(this.x(i), 520, r - 8, r - 8));
      if (on) { c.lineWidth = 16; c.strokeStyle = '#3a1d55'; c.stroke(ellipse(this.x(i), 520, r + 18, r + 18)); c.lineWidth = 9; c.strokeStyle = '#ffd23f'; c.stroke(ellipse(this.x(i), 520, r + 18, r + 18)); }
      c.fillStyle = TINTS[i % TINTS.length]; c.font = `800 ${v.kind === 'child' ? 120 : 44}px ${FONT}`;
      c.fillText(v.kind === 'child' ? v.name.charAt(0) : v.kind === 'together' ? 'All of us' : 'Just watch', this.x(i), 524);
      if (v.kind === 'child') { c.font = `800 52px ${FONT}`; c.fillStyle = 'rgba(255,251,244,0.96)'; c.fill(roundRect(this.x(i) - 110, 712, 220, 78, 39)); c.fillStyle = '#2f1747'; c.fillText(v.name, this.x(i), 753); }
    });
    drawKith(c, 'tutto', 200, 1040, 1.05, { ...REST_POSE, armR: 2.2, armL: 0.6 });
    c.font = `600 40px ${FONT}`; c.fillStyle = '#fff'; c.fillText('◀ ▶ then OK, or tap', W / 2, 920);
  }
}
