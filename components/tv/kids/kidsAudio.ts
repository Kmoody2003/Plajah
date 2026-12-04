// Code-made music and effects, plus the character voices: recordings, with the device's speech engine as the fallback.
// The songs are original and instrumental: nothing here sings the words, the screen highlights them.
import { spoken } from '../../../services/kids/pronounce';
import type { Who } from '../../../services/kids/types';
import { recordedLine } from '../../../services/kids/voice';

let ac: AudioContext | null = null;
let bus: GainNode | null = null;

let silenced = false;
export function setMuted(muted: boolean) { silenced = muted; if (bus) bus.gain.value = muted ? 0 : 0.55; }
export function unlockAudio() {
  if (!ac) {
    ac = new AudioContext();
    bus = ac.createGain(); bus.gain.value = silenced ? 0 : 0.55;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
    bus.connect(comp); comp.connect(ac.destination);
  }
  void ac.resume();
}

function tone(freq: number, at: number, dur: number, gain: number, type: OscillatorType = 'sine') {
  if (!ac || !bus) return;
  const t = ac.currentTime + at;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05);
}

const hz = (semi: number) => 261.63 * Math.pow(2, semi / 12);
/** marimba-like: fundamental plus a short bright partial */
export function mallet(semi: number, at = 0, gain = 0.4) { tone(hz(semi), at, 0.7, gain); tone(hz(semi) * 3.93, at, 0.09, gain * 0.2); }
export function bass(semi: number, at: number, dur: number) { tone(hz(semi - 24), at, dur, 0.28, 'triangle'); }
export function chime() { [0, 4, 7, 12].forEach((n, i) => mallet(n + 12, i * 0.09, 0.28)); }
export function tryAgain() { mallet(4, 0, 0.22); mallet(2, 0.18, 0.22); }
export function thump() { tone(120, 0, 0.22, 0.7); tone(62, 0, 0.3, 0.6); tone(900, 0, 0.03, 0.12, 'triangle'); }
export function pop(step: number) { mallet([0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17][step] ?? 12, 0, 0.34); }

const VOICE: Record<Who, { pitch: number; rate: number; nth: number }> = {
  tutto: { pitch: 1.5, rate: 0.98, nth: 0 },
  chora: { pitch: 1.05, rate: 0.9, nth: 1 },
  reello: { pitch: 1.32, rate: 1.04, nth: 2 },
};

let voice: HTMLAudioElement | null = null;
function stopVoice() {
  if (voice) { voice.onended = voice.onerror = null; voice.pause(); voice = null; }
  const synth = window.speechSynthesis;
  synth?.cancel();
}

const loaded = new Map<string, HTMLAudioElement>();
function clip(url: string) {
  let a = loaded.get(url);
  if (!a || a.error) {
    a = new Audio(); a.preload = 'auto'; a.src = url;
    loaded.set(url, a);
    // only what is coming up is worth holding
    if (loaded.size > 24) loaded.delete(loaded.keys().next().value!);
  }
  return a;
}
/** fetches a line's recording ahead of time, so it starts the moment it is wanted */
export function preload(who: Who, text: string) {
  const take = recordedLine(who, text);
  if (take) clip(take.url);
}

/** says a line, replacing whatever was being said; done is only called for a line that was not replaced */
export function say(who: Who | null, text: string, done: () => void) {
  stopVoice();
  const take = recordedLine(who ?? 'tutto', text);
  if (!take) { speak(who, text, done); return; }
  const a = clip(take.url);
  if (a.currentTime) a.currentTime = 0;
  voice = a;
  let failed = false;
  const fallBack = () => { if (failed || voice !== a) return; failed = true; voice = null; speak(who, text, done); };
  a.onended = () => { if (voice === a) { voice = null; done(); } };
  a.onerror = fallBack;
  void a.play().catch(fallBack);
}

function speak(who: Who | null, text: string, done: () => void) {
  const synth = window.speechSynthesis;
  if (!synth) { done(); return; }
  const u = new SpeechSynthesisUtterance(spoken(text));
  const all = synth.getVoices().filter((v) => v.lang.startsWith('en'));
  const natural = all.filter((v) => /natural|online/i.test(v.name));
  const pool = natural.length >= 3 ? natural : all;
  const v = VOICE[who ?? 'tutto'];
  if (pool.length) u.voice = pool[v.nth % pool.length];
  u.pitch = v.pitch; u.rate = v.rate;
  // a cancelled utterance still reports an end; that must not count for the line that replaced it
  const turn = ++utterance;
  u.onend = u.onerror = () => { if (turn === utterance) done(); };
  synth.speak(u);
}
let utterance = 0;
export function hush() { utterance++; stopVoice(); }
