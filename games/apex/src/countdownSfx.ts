// The race countdown's tones, synthesised on the game's own audio graph (its SFX bus: the SFX volume and mute apply). No files to fetch.
//  - each number (3, 2, 1): a short rounded mid tone (A5 sine with a soft octave triangle) over a low thump, like start lights arming
//  - GO: a brighter two-voice tone an octave up (A6 + E7), held longer, with the same thump: the release

/** one tone: `ctx` the game's AudioContext, `dest` its SFX bus */
export function playCountdownTone(ctx: AudioContext, dest: AudioNode, kind: 'count' | 'go'): void {
  if (ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.005;
  const go = kind === 'go';
  const len = go ? 0.62 : 0.2;
  const out = ctx.createGain();
  out.gain.value = go ? 0.5 : 0.42;
  out.connect(dest);

  // the tone: quick attack, exponential tail (never a click at either end)
  const voice = (freq: number, type: OscillatorType, level: number, dur: number): void => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.008);
    g.gain.setValueAtTime(level, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  };
  if (go) {
    voice(1760, 'sine', 0.55, len);           // A6
    voice(2637, 'sine', 0.22, len * 0.9);     // E7: the fifth on top, brighter
    voice(880, 'triangle', 0.14, len * 0.8);  // A5 body
  } else {
    voice(880, 'sine', 0.6, len);             // A5
    voice(1760, 'triangle', 0.12, len * 0.8); // soft octave edge
  }

  // the thump: a falling low sine, short
  const k = ctx.createOscillator(), kg = ctx.createGain();
  k.type = 'sine';
  k.frequency.setValueAtTime(go ? 150 : 120, t);
  k.frequency.exponentialRampToValueAtTime(48, t + 0.12);
  kg.gain.setValueAtTime(0.0001, t);
  kg.gain.exponentialRampToValueAtTime(go ? 0.5 : 0.38, t + 0.006);
  kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  k.connect(kg).connect(out);
  k.start(t);
  k.stop(t + 0.2);
  setTimeout(() => out.disconnect(), (len + 0.3) * 1000);
}
