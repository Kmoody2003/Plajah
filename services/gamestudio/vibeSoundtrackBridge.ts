// services/gamestudio/vibeSoundtrackBridge.ts
//
// Wave 2 Live Adaptive Soundtrack Bridge (`look.musicPrompt` -> Web Audio / Chora-Pulse handoff).
// Steers procedural genre-accurate arena audio in real time as creators type prompts like
// "synthwave boss beat", "chill garden lofi", "cyberpunk dnb 172 bpm", or "dark fantasy choir".
// Zero network cost, zero external samples required, clean stop/dispose lifecycle.

export type VibeMusicGenre =
  | 'synthwave'
  | 'dnb'
  | 'dark-fantasy'
  | 'lofi-garden'
  | 'house-drift'
  | 'ambient-void'
  | 'boss-industrial';

export interface VibeSoundtrackSpec {
  prompt: string;
  genre: VibeMusicGenre;
  label: string;
  bpm: number;
  rootMidi: number;
  scale: readonly number[];
  progression: readonly number[];
  energy: number;
  cutoffHz: number;
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  kickPattern: readonly number[];
  hatPattern: readonly number[];
}

const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  pentatonicMinor: [0, 3, 5, 7, 10],
} as const;

const GENRE_DEFAULTS: Record<VibeMusicGenre, Omit<VibeSoundtrackSpec, 'prompt' | 'label'>> = {
  synthwave: {
    genre: 'synthwave',
    bpm: 122,
    rootMidi: 45, // A2
    scale: SCALES.minor,
    progression: [0, 5, 3, 4],
    energy: 0.78,
    cutoffHz: 1850,
    leadWave: 'sawtooth',
    bassWave: 'sawtooth',
    kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    hatPattern: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0],
  },
  dnb: {
    genre: 'dnb',
    bpm: 172,
    rootMidi: 41, // F2
    scale: SCALES.dorian,
    progression: [0, 0, 5, 3],
    energy: 0.94,
    cutoffHz: 2400,
    leadWave: 'square',
    bassWave: 'sawtooth',
    kickPattern: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
    hatPattern: [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1],
  },
  'dark-fantasy': {
    genre: 'dark-fantasy',
    bpm: 112,
    rootMidi: 50, // D3
    scale: SCALES.phrygian,
    progression: [0, 1, 5, 4],
    energy: 0.65,
    cutoffHz: 1350,
    leadWave: 'triangle',
    bassWave: 'triangle',
    kickPattern: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0],
    hatPattern: [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0],
  },
  'lofi-garden': {
    genre: 'lofi-garden',
    bpm: 92,
    rootMidi: 48, // C3
    scale: SCALES.major,
    progression: [0, 5, 3, 4],
    energy: 0.42,
    cutoffHz: 980,
    leadWave: 'sine',
    bassWave: 'triangle',
    kickPattern: [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0],
    hatPattern: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
  },
  'house-drift': {
    genre: 'house-drift',
    bpm: 134,
    rootMidi: 48, // C3
    scale: SCALES.dorian,
    progression: [0, 3, 5, 4],
    energy: 0.86,
    cutoffHz: 2150,
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    hatPattern: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
  },
  'ambient-void': {
    genre: 'ambient-void',
    bpm: 78,
    rootMidi: 43, // G2
    scale: SCALES.pentatonicMinor,
    progression: [0, 2, 3, 1],
    energy: 0.28,
    cutoffHz: 720,
    leadWave: 'sine',
    bassWave: 'sine',
    kickPattern: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    hatPattern: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0],
  },
  'boss-industrial': {
    genre: 'boss-industrial',
    bpm: 144,
    rootMidi: 40, // E2
    scale: SCALES.phrygian,
    progression: [0, 1, 0, 3],
    energy: 0.96,
    cutoffHz: 2600,
    leadWave: 'sawtooth',
    bassWave: 'square',
    kickPattern: [1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1],
    hatPattern: [1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1],
  },
};

const GENRE_TITLES: Record<VibeMusicGenre, string> = {
  synthwave: 'Synthwave',
  dnb: 'DnB',
  'dark-fantasy': 'Dark Fantasy',
  'lofi-garden': 'Garden Lofi',
  'house-drift': 'Drift House',
  'ambient-void': 'Lunar Ambient',
  'boss-industrial': 'Boss Rush',
};

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const midiToHz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** Deterministically parse a natural-language soundtrack prompt into a playable musical spec. */
export function parseMusicVibe(prompt: string): VibeSoundtrackSpec {
  const clean = (prompt || '').trim();
  const t = clean.toLowerCase();

  let genre: VibeMusicGenre = 'synthwave';
  if (/\b(dnb|drum\s*(?:and|&|n)\s*bass|jungle|liquid)\b/.test(t)) genre = 'dnb';
  else if (/\b(boss|industrial|metal|lava|hardcore|intense|combat|battle)\b/.test(t)) genre = 'boss-industrial';
  else if (/\b(house|drift|eurobeat|kart|racing|techno|club|edm|funk)\b/.test(t)) genre = 'house-drift';
  else if (/\b(lofi|lo-fi|chill|garden|cozy|sunny|storybook|jazz|relaxed)\b/.test(t)) genre = 'lofi-garden';
  else if (/\b(fable|fantasy|choir|orchestral|tavern|medieval|shrine|sanctum)\b/.test(t)) genre = 'dark-fantasy';
  else if (/\b(ambient|lunar|space|void|zero[- ]?g|ethereal|dreamy)\b/.test(t)) genre = 'ambient-void';
  else if (/\b(synthwave|cyberpunk|neon|retrowave|outrun|vaporwave)\b/.test(t)) genre = 'synthwave';

  const base = GENRE_DEFAULTS[genre];
  const bpmMatch = t.match(/\b(\d{2,3})\s*bpm\b/);
  let bpm = bpmMatch ? clamp(Number(bpmMatch[1]), 68, 178) : base.bpm;
  if (!bpmMatch) {
    if (/\b(fast|turbo|hyper|rush)\b/.test(t)) bpm = clamp(bpm + 12, 68, 178);
    else if (/\b(slow|calm|chill|floaty)\b/.test(t)) bpm = clamp(bpm - 14, 68, 178);
  }

  let energy = base.energy;
  if (/\b(hype|intense|boss|hard|heavy|turbo)\b/.test(t)) energy = Math.min(1, energy + 0.12);
  else if (/\b(soft|calm|chill|ambient|quiet)\b/.test(t)) energy = Math.max(0.2, energy - 0.18);

  return {
    ...base,
    prompt: clean || GENRE_TITLES[genre],
    bpm,
    energy,
    label: `${GENRE_TITLES[genre]} · ${bpm} BPM`,
  };
}

export interface VibeSoundtrackEngineOptions {
  volume?: number;
  onChoraSteer?: (spec: VibeSoundtrackSpec) => void;
}

/**
 * Lightweight zero-sample Web Audio procedural soundtrack engine for Vibe Mode arenas.
 * Safely no-ops in headless/Node environments while still updating `currentSpec` and `onChoraSteer`.
 */
export class VibeSoundtrackEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private enabled = false;
  private volume: number;
  private spec: VibeSoundtrackSpec = parseMusicVibe('neon synthwave');
  private readonly onChoraSteer?: (spec: VibeSoundtrackSpec) => void;

  constructor(opts: VibeSoundtrackEngineOptions = {}) {
    this.volume = clamp(opts.volume ?? 0.22, 0, 1);
    this.onChoraSteer = opts.onChoraSteer;
  }

  get currentSpec(): VibeSoundtrackSpec {
    return this.spec;
  }

  get isPlaying(): boolean {
    return this.enabled;
  }

  /** Steer the live soundtrack to a new vibe prompt (immediately updates BPM, scale, groove). */
  steer(prompt: string): VibeSoundtrackSpec {
    const next = parseMusicVibe(prompt);
    const bpmChanged = next.bpm !== this.spec.bpm;
    this.spec = next;
    this.onChoraSteer?.(next);
    if (this.enabled && bpmChanged) {
      this.restartScheduler();
    }
    return next;
  }

  setVolume(vol: number): void {
    this.volume = clamp(vol, 0, 1);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  setEnabled(on: boolean): boolean {
    this.enabled = on;
    if (!on) {
      this.stopScheduler();
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      }
      return false;
    }
    if (typeof window === 'undefined') return true;
    const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx!.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx!.destination);
    }
    if (this.ctx!.state === 'suspended') {
      void this.ctx!.resume().catch(() => {});
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
    this.restartScheduler();
    return true;
  }

  private stopScheduler(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private restartScheduler(): void {
    this.stopScheduler();
    if (!this.enabled || !this.ctx) return;
    const stepMs = Math.max(60, Math.round((60_000 / this.spec.bpm) / 4));
    this.timer = setInterval(() => this.triggerStep(), stepMs);
  }

  private triggerStep(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const s = this.spec;
    const step16 = this.step % 16;
    const bar = Math.floor(this.step / 16) % s.progression.length;
    const degree = s.progression[bar];
    const scaleNote = (deg: number, octave = 0) => {
      const idx = ((deg % s.scale.length) + s.scale.length) % s.scale.length;
      const octShift = Math.floor(deg / s.scale.length) + octave;
      return midiToHz(s.rootMidi + s.scale[idx] + octShift * 12);
    };

    // 1. Kick drum
    if (s.kickPattern[step16]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(135, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
      gain.gain.setValueAtTime(0.62 * s.energy, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.15);
    }

    // 2. Crisp hat / pulse click
    if (s.hatPattern[step16]) {
      const osc = this.ctx.createOscillator();
      const hp = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(5200 + (step16 % 3) * 480, now);
      hp.type = 'highpass';
      hp.frequency.value = 4600;
      gain.gain.setValueAtTime(0.08 * s.energy, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);
      osc.connect(hp);
      hp.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.05);
    }

    // 3. Sub-bass on quarter-note pulses (or 8th-note pump for high energy)
    const bassHit = step16 % 4 === 0 || (s.energy > 0.72 && step16 % 2 === 0);
    if (bassHit) {
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = s.bassWave;
      osc.frequency.setValueAtTime(scaleNote(degree, 0), now);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(s.cutoffHz * 0.45, now);
      lp.frequency.exponentialRampToValueAtTime(220, now + 0.16);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.19);
    }

    // 4. Melodic arpeggio / pad motif
    const arpHit = s.energy > 0.65 ? step16 % 2 === 0 : step16 % 4 === 0;
    if (arpHit) {
      const arpOffsets = [0, 2, 4, 2, 5, 4, 2, 1];
      const deg = degree + arpOffsets[(step16 >> 1) % arpOffsets.length];
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = s.leadWave;
      osc.frequency.setValueAtTime(scaleNote(deg, 2), now);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(s.cutoffHz, now);
      lp.frequency.exponentialRampToValueAtTime(420, now + 0.24);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.28);
    }

    this.step = (this.step + 1) % 64;
  }

  dispose(): void {
    this.enabled = false;
    this.stopScheduler();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
  }
}
