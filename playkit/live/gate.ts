// The automatic noise gate for game voice and streams: learns the room's own noise and opens only for speech, so nobody sets a slider.
// `makeGate` has no imports and no outside names: its source also runs on the audio thread (mic.ts), where a slow game frame cannot make it click.

export interface GateCore { process(input: Float32Array, output: Float32Array): void; readonly open: boolean; readonly noiseDb: number; readonly levelDb: number }

export function makeGate(sampleRate: number): GateCore {
  const LOOK = Math.round(sampleRate * 0.004);                // the sound waits 4 ms, so the gate is open before the first consonant arrives
  const delay = new Float32Array(LOOK); let at = 0;
  let noise = -62, level = -90, gain = 0, hold = 0, open = false, loud = 0, quietest = 0, busiest = 0, window = 0;
  const up = 1 - Math.exp(-1 / (sampleRate * 0.0012)), down = 1 - Math.exp(-1 / (sampleRate * 0.09));
  return {
    get open() { return open; }, get noiseDb() { return noise; }, get levelDb() { return level; },
    process(input, output) {
      const n = input.length, dt = n / sampleRate;
      let sum = 0; for (let i = 0; i < n; i++) sum += input[i] * input[i];
      const db = 10 * Math.log10(sum / n + 1e-12);
      level = db > level ? db : Math.max(db, level - 60 * dt);
      // The room's noise is the quietest 100 ms of each 1.5 s: speech always has gaps, a fan does not.
      loud += (sum / n - loud) * Math.min(1, dt / 0.1);
      const smooth = 10 * Math.log10(loud + 1e-12);
      quietest = window === 0 ? smooth : Math.min(quietest, smooth); busiest = window === 0 ? smooth : Math.max(busiest, smooth); window += dt;
      if (window >= 1.5) {
        // Steady sound is the room; sound that rises and falls is somebody talking, however long they go on, and teaches it nothing.
        const to = Math.max(-80, Math.min(-32, quietest)); if (to < noise) noise += (to - noise) * 0.7; else if (busiest - quietest < 3) noise += (to - noise) * 0.35;
        window = 0;
      }
      const opens = Math.max(-54, noise + 11), closes = opens - 5;
      if (db > opens) { open = true; hold = 0.28; }
      else if (db > closes && open) hold = Math.max(hold, 0.12);
      else if (open) { hold -= dt; if (hold <= 0) open = false; }
      const to = open ? 1 : 0, k = open ? up : down;
      for (let i = 0; i < n; i++) { const late = delay[at]; delay[at] = input[i]; at = (at + 1) % LOOK; gain += (to - gain) * k; output[i] = late * (gain < 1e-4 ? 0 : gain); }
    },
  };
}
