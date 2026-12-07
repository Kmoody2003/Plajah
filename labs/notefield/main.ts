// NoteField lab: plays the VJ council's show for real Pulse songs against a clock, with no audio.
//   npx vite --config notefield-lab.vite.config.mjs  ->  http://127.0.0.1:3322/
// Keys: → / ← next / previous section · N next song · L low-power show · F cycle form (override) · Space pause
// Query: ?song=<index in this hour's set>&beat=<start beat>

import { planSet } from '../../services/pulse/schedule';
import { generatePulseTrack, type PulseTrack } from '../../services/pulse/trackGenerator';
import { buildPulsePalette } from '../../services/pulse/flashGovernor';
import { cueAt, designShow, type VjCue, type VjShow } from '../../services/pulse/vjCouncil';
import { NoteFieldRenderer } from '../../services/visual/notefield/renderer';
import { packFrame, type NoteFieldFrame } from '../../services/visual/notefield/score';
import { noteFieldFromPulse } from '../../services/visual/notefield/fromPulse';
import { FRAG_SRC, SCENE_INDEX, VERT_SRC } from '../pulse/shaders';
import { LibraryRenderer, loadLibrary, workFor, type LibraryWork } from '../../services/visual/notefield/library';
import { scoreSpectrum, type ScoreSpectrum } from '../../services/visual/notefield/scoreSpectrum';

const q = new URLSearchParams(location.search);
const root = document.getElementById('root')!;
root.innerHTML = `
  <canvas id="c" style="position:fixed;inset:0;width:100%;height:100%"></canvas>
  <div id="hud" style="position:fixed;left:20px;bottom:18px;right:20px;color:#fff;font:12px system-ui;text-shadow:0 1px 3px #000;pointer-events:none"></div>`;
const canvas = document.getElementById('c') as HTMLCanvasElement;
const hud = document.getElementById('hud')!;
const gl2 = canvas.getContext('webgl2', { antialias: false, alpha: false });
const gl = (gl2 ?? canvas.getContext('webgl', { antialias: false, alpha: false })!) as WebGLRenderingContext;
let lib: { renderer: LibraryRenderer; bySet: Map<string, LibraryWork[]> } | null = null;
let spec: ScoreSpectrum | undefined;
let libWork = '';
if (gl2) void loadLibrary().then((l) => { lib = { renderer: new LibraryRenderer(gl2, l.kit), bySet: l.bySet }; });
const field = new NoteFieldRenderer(gl);

// The lab's Pulse scenes, for 'pulse-scene' cues.
const pulse = (() => {
  const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const p = gl.createProgram()!;
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT_SRC)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG_SRC)); gl.linkProgram(p);
  const buf = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(p, 'p');
  const u = (n: string) => gl.getUniformLocation(p, n);
  return (w: number, h: number, t: number, beat: number, energy: number, scene: number, pal: ReturnType<typeof buildPulsePalette>) => {
    gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(u('res'), w, h); gl.uniform1f(u('time'), t); gl.uniform1f(u('beat'), beat); gl.uniform1f(u('energy'), energy);
    gl.uniform1f(u('kickM'), Math.exp(-(beat % 1) * 6)); gl.uniform1f(u('kickL'), 0.05); gl.uniform1f(u('drop'), energy > 0.85 ? 1 : 0);
    gl.uniform1f(u('riser'), 0); gl.uniform1f(u('uniqueAmt'), 0); gl.uniform1f(u('variant'), 0.3);
    gl.uniform1f(u('sceneA'), scene); gl.uniform1f(u('sceneB'), scene); gl.uniform1f(u('sceneMix'), 1);
    gl.uniform3fv(u('colA'), pal.primary); gl.uniform3fv(u('colB'), pal.secondary); gl.uniform3fv(u('colDeep'), pal.deep); gl.uniform3fv(u('colU'), pal.uniqueAccent);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
})();

const set = planSet(Date.now());
let songIdx = Math.min(set.tracks.length - 1, Number(q.get('song') ?? 0));
let lowPower = q.get('low') === '1';
let formOverride: 0 | 1 | 2 | null = null;
let paused = false;
let track: PulseTrack, show: VjShow, pal: ReturnType<typeof buildPulsePalette>;
let beat = Number(q.get('beat') ?? 0);
const DEVICE = 12345;

function load(i: number) {
  songIdx = (i + set.tracks.length) % set.tracks.length;
  const plan = set.tracks[songIdx];
  const t0 = performance.now();
  track = generatePulseTrack(plan, { deviceSeed: DEVICE, enableUniqueSection: true });
  const ms = performance.now() - t0;
  show = designShow(track, { role: plan.role, lowPower, library: !!gl2 });
  pal = buildPulsePalette(DEVICE, track.seed, { keyPc: track.keyPc, isVyra: track.isVyraSet, styleHueBias: track.style.hueBias });
  (window as any).__nf = { track, show, plan, composeMs: ms };
}
load(songIdx);

addEventListener('keydown', (e) => {
  const cues = show.cues;
  const cur = cues.indexOf(cueAt(show, beat));
  if (e.key === 'ArrowRight') beat = cues[Math.min(cues.length - 1, cur + 1)].startBeat;
  else if (e.key === 'ArrowLeft') beat = cues[Math.max(0, cur - 1)].startBeat;
  else if (e.key === 'n' || e.key === 'N') { load(songIdx + 1); beat = 0; }
  else if (e.key === 'l' || e.key === 'L') { lowPower = !lowPower; show = designShow(track, { role: set.tracks[songIdx].role, lowPower, library: !!gl2 }); }
  else if (e.key === 'f' || e.key === 'F') formOverride = formOverride === null ? 0 : formOverride === 2 ? null : ((formOverride + 1) as 0 | 1 | 2);
  else if (e.key === ' ') paused = !paused;
});

let frame: NoteFieldFrame | undefined;
let last = performance.now();
let cueNow: VjCue | null = null, cuePrev: VjCue | null = null, mix = 1;

function draw(c: VjCue, w: number, h: number, t: number, energy: number) {
  if (c.source === 'pulse-scene' && c.scene) return pulse(w, h, t, beat, energy, SCENE_INDEX[c.scene], pal);
  if (c.source === 'library' && c.library && lib) {
    const work = workFor(lib.bySet, c.library.set, c.library.pick);
    if (work) {
      spec = scoreSpectrum(noteFieldFromPulse(track), beat, spec);
      libWork = `${work.name} (${work.set})`;
      if (lib.renderer.draw(work, spec, { width: w, height: h, timeSec: t, fade: 1 })) return;
    }
  }
  frame = packFrame(noteFieldFromPulse(track), beat, lowPower ? 'low' : 'high', frame);
  field.draw(frame, {
    width: w, height: h, timeSec: t, beat,
    colA: pal.primary, colB: pal.secondary, colDeep: pal.deep, colU: pal.uniqueAccent,
    lumaCap: 0.7, unique: frame.sectionKind === 5 ? 1 : 0, fade: 1,
    look: formOverride === null ? c.look : { ...c.look, form: formOverride },
  });
}

function tick(now: number) {
  requestAnimationFrame(tick);
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now;
  if (!paused) beat += dt * track.bpm / 60;
  if (beat >= track.bars * 4) { load(songIdx + 1); beat = 0; }
  const scale = Math.min(1.25, devicePixelRatio || 1) * 0.78;
  const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
  const cue = cueAt(show, beat);
  if (cue !== cueNow) { cuePrev = cueNow; cueNow = cue; mix = cue.arrive === 'cut' || !cuePrev ? 1 : 0; }
  mix = Math.min(1, mix + dt * (track.bpm / 60) / 1.5);
  const sec = track.sections.find((s) => beat >= s.startBar * 4 && beat < (s.startBar + s.bars) * 4) ?? track.sections[0];
  const energy = sec.energyStart;
  if (mix >= 1 || !cuePrev) { gl.disable(gl.BLEND); draw(cueNow!, w, h, now / 1000, energy); }
  else {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ZERO); gl.blendColor(0, 0, 0, 1 - mix); draw(cuePrev, w, h, now / 1000, energy);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE); gl.blendColor(0, 0, 0, mix); draw(cueNow!, w, h, now / 1000, energy);
    gl.disable(gl.BLEND);
  }
  const plan = set.tracks[songIdx];
  hud.innerHTML = `
    <div style="opacity:.5;letter-spacing:.15em;font-size:10px">NOTEFIELD LAB · ${set.title} · DJ ${set.booth.lead.name} (${set.booth.lead.title}) · ${set.booth.journey.name}</div>
    <div style="opacity:.45;font-style:italic">${set.booth.liner}</div>
    <div style="font-size:15px;margin-top:6px">${track.title} · ${track.style.name} · ${plan.role ?? ''} · energy ${plan.targetEnergy.toFixed(2)}</div>
    <div style="opacity:.6">Show: ${show.vj.name} (${show.vj.title}) with ${show.artist.name} (${show.artist.title}) — “${show.statement}”</div>
    <div style="margin-top:4px">${sec.isUnique ? 'only yours' : sec.section} · ${cueNow!.source}${cueNow!.scene ? ' / ' + cueNow!.scene : ''}${cueNow!.source === 'library' ? ' / ' + libWork : ''} · form ${(formOverride ?? cueNow!.look.form)} · ${cueNow!.arrive}${lowPower ? ' · LOW POWER' : ''}</div>
    <div style="opacity:.7">${cueNow!.intent}</div>
    <div style="opacity:.45;margin-top:4px">${track.review ? `Review ${track.review.total} by ${track.review.by ?? '—'}: ${track.review.notes.map((n) => n.says).join('; ') || 'no notes'}${track.review.revisions.length ? ' · ' + track.review.revisions.map((r) => `${r.what} (${r.kept ? 'kept' : 'not kept'})`).join(', ') : ''}` : ''}</div>
    <div style="opacity:.35">beat ${beat.toFixed(1)} / ${track.bars * 4} · ← → sections · N next song · L low power · F form · Space pause</div>`;
}
requestAnimationFrame(tick);
