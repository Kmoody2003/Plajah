// Music lab (dev only: http://127.0.0.1:4340/music-lab.html). Drives the game's own MusicDirector with the fight faked
// by sliders, and draws what it is doing: fixed score or live layers, the layer gains, the phrase map and the jumps.
import { MusicDirector, NEUTRAL, DEAD_ZONE, type MusicState } from './music';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const STATES: MusicState[] = ['explore', 'combat', 'boss', 'shrine', 'narration'];
const SLOTS = ['fixed', 'bed', 'lead', 'drive', 'drums'] as const;
const SLOT_LABEL: Record<typeof SLOTS[number], string> = { fixed: 'Fixed score', bed: 'Bed', lead: 'Lead', drive: 'Drive', drums: 'Taiko' };

interface Sec { name: string; t0: number; t1: number; energy: number }
// the director's internals, read for display only
interface PlayingView {
  cue: string; state: MusicState; sections: Sec[]; mixW: number; t0: number; offset0: number;
  fixed: { g: GainNode }; layers: Partial<Record<string, { g: GainNode }>>;
}
interface DirView { playing: PlayingView[]; intensity: number; targetI: number; pos(p: PlayingView, t: number): number }

let ac: AudioContext | null = null;
let dir: MusicDirector | null = null;
let state: MusicState = 'explore';

const log = (html: string, jump = false) => {
  const el = $('log'), t = ac ? ac.currentTime.toFixed(1).padStart(6) : '';
  const line = document.createElement('div'); if (jump) line.className = 'j';
  line.innerHTML = `${t}s  ${html}`; el.prepend(line);
  while (el.childElementCount > 60) el.lastElementChild!.remove();
};

// state buttons
for (const s of STATES) {
  const b = document.createElement('button'); b.textContent = s[0].toUpperCase() + s.slice(1); b.dataset.s = s;
  b.onclick = () => { state = s; for (const x of Array.from($('states').children)) (x as HTMLElement).classList.toggle('on', (x as HTMLElement).dataset.s === s); if (dir) log(`state → <b>${s}</b>`); };
  if (s === state) b.classList.add('on');
  $('states').appendChild(b);
}

// meters
for (const k of SLOTS) {
  const m = document.createElement('div'); m.className = `meter${k === 'fixed' ? ' fx' : ''}`; m.id = `m-${k}`;
  m.innerHTML = `<div class="tube"><div class="unity" style="bottom:${100 / 1.4}%"></div><div class="fill"></div></div><b>${SLOT_LABEL[k]}</b><span>0.00</span>`;
  $('meters').appendChild(m);
}

const foes = $<HTMLInputElement>('foes'), hp = $<HTMLInputElement>('hp'), tens = $<HTMLInputElement>('tens'), direct = $<HTMLInputElement>('direct');
foes.oninput = () => { $('foesV').textContent = foes.value; };
hp.oninput = () => { $('hpV').textContent = `${hp.value}%`; };
tens.oninput = () => { $('tensV').textContent = (+tens.value / 100).toFixed(2); };
direct.onchange = () => { tens.disabled = !direct.checked; };

$('start').onclick = async () => {
  ac = new AudioContext({ latencyHint: 'playback' });
  await ac.resume();
  dir = new MusicDirector(ac, ac.destination);
  await dir.go(state);
  void dir.warm();
  $('startCard').style.display = 'none';
  log(`started on <b>${state}</b>`);
  requestAnimationFrame(frame);
};

let last = 0, lastCue = '', lastSec = '', lastMode = -1, lastOff = 0, builtFor = '';
function frame(now: number) {
  requestAnimationFrame(frame);
  if (!dir || !ac) return;
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60; last = now;
  const v = dir as unknown as DirView;
  if (direct.checked) {
    v.targetI = +tens.value / 100;
    dir.want(state, dt);
  } else {
    dir.tension(+foes.value, +hp.value / 100, dt);
    dir.want(state, dt);
  }
  const p = v.playing[v.playing.length - 1];
  if (!p) return;
  const t = ac.currentTime, x = v.pos(p, t);

  // tension bar
  const n = NEUTRAL[p.state];
  $('zone').style.left = `${Math.max(0, n - DEAD_ZONE) * 100}%`;
  $('zone').style.width = `${(Math.min(1, n + DEAD_ZONE) - Math.max(0, n - DEAD_ZONE)) * 100}%`;
  $('needle').style.left = `calc(${v.intensity * 100}% - 1px)`;
  $('target').style.left = `${v.targetI * 100}%`;
  $('tensRead').textContent = `tension ${v.intensity.toFixed(2)} · normal ${n.toFixed(2)}`;
  if (!direct.checked) { tens.value = String(Math.round(v.targetI * 100)); $('tensV').textContent = v.targetI.toFixed(2); }

  const hasLayers = Object.keys(p.layers).length > 0;
  const mode = hasLayers ? p.mixW : 0;
  const m = $('mode');
  m.textContent = !hasLayers ? 'Fixed score (this cue has no layers)' : mode ? 'Live layers' : 'Fixed score, as written';
  m.className = `mode ${mode ? 'live' : 'fixed'}`;
  if (mode !== lastMode && hasLayers) { if (lastMode !== -1) log(mode ? 'tension left the normal band → <b>live layers</b>' : 'back in the normal band → <b>fixed score</b>', !!mode); lastMode = mode; }

  // meters (gain 0…1.4)
  for (const k of SLOTS) {
    const g = k === 'fixed' ? p.fixed.g.gain.value : p.layers[k]?.g.gain.value ?? 0;
    const el = $(`m-${k}`);
    (el.querySelector('.fill') as HTMLElement).style.height = `${Math.min(1, g / 1.4) * 100}%`;
    (el.querySelector('span') as HTMLElement).textContent = (k !== 'fixed' && !p.layers[k]) ? '—' : g.toFixed(2);
  }

  // cue + phrase map
  if (p.cue !== lastCue) { log(`cue <b>${p.cue}</b>${p.sections.length ? ` · ${p.sections.length} phrases` : ''}`); lastCue = p.cue; lastOff = 0; }
  $('cueName').textContent = p.cue;
  if (builtFor !== p.cue) {
    builtFor = p.cue;
    const tl = $('timeline'); tl.innerHTML = '';
    if (!p.sections.length) tl.innerHTML = '<span class="muted">No phrase map for this cue: it loops its fixed file.</span>';
    for (const s of p.sections) {
      const d = document.createElement('div'); d.className = 'sec'; d.style.flex = String(s.t1 - s.t0);
      const hue = 210 - s.energy * 200; // blue (calm) → magenta/red (peak)
      d.style.background = `hsla(${hue}, 70%, ${28 + s.energy * 18}%, 0.85)`;
      d.title = `${s.name} · energy ${s.energy.toFixed(2)}`;
      d.innerHTML = `<div class="play" style="display:none"></div><span class="nm">${s.name}</span>`;
      tl.appendChild(d);
    }
  }
  const i = p.sections.findIndex((s) => x >= s.t0 && x < s.t1);
  Array.from($('timeline').children).forEach((el, j) => {
    const cur = j === i; (el as HTMLElement).classList.toggle('cur', cur);
    const pl = el.querySelector('.play') as HTMLElement | null;
    if (pl) { pl.style.display = cur ? 'block' : 'none'; if (cur) { const s = p.sections[j]; pl.style.left = `${((x - s.t0) / (s.t1 - s.t0)) * 100}%`; } }
  });
  const name = i >= 0 ? p.sections[i].name : (p.sections.length ? 'intro' : '');
  $('secName').textContent = name ? `${name}${i >= 0 ? ` · energy ${p.sections[i].energy.toFixed(2)}` : ''}` : '';
  if (p.offset0 !== lastOff && t >= p.t0 && p.sections.length) {
    const to = p.sections.find((s) => Math.abs(s.t0 - p.offset0) < 0.01);
    if (to && lastOff) log(`phrase jump → <b>${to.name}</b> (energy ${to.energy.toFixed(2)}, tension ${v.intensity.toFixed(2)})`, true);
    lastOff = p.offset0;
  } else if (name && name !== lastSec && i >= 0) { lastSec = name; }
}
