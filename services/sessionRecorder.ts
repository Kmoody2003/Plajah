/**
 * sessionRecorder — generalized recording for the rtcCore backbone.
 *
 * Turns ANY real-time session into a content artifact: it composites every
 * participant's video into a grid on a canvas and mixes all audio through one
 * AudioContext, then records the result with MediaRecorder. Audio-only mode
 * (talk rooms / Spaces) skips the canvas and records the mixed audio alone — a
 * ready-to-publish podcast episode.
 *
 * It reads the live set of streams via a provider callback each frame, so
 * participants joining/leaving mid-recording are handled automatically (the same
 * reason the live engine records a canvas, not a raw track).
 *
 * This is the content flywheel: a call becomes a clip, a video room becomes a
 * highlight, a Space becomes a podcast — fed straight into uploadVideo.
 */

export interface SessionRecorderOptions {
  /** true = mix audio only (talk rooms → podcast). false = video grid + audio. */
  audioOnly?: boolean;
  fps?: number;
  /** Max canvas dimension (the grid is capped to this on the long edge). */
  maxSize?: number;
  /** Fired for every recorded chunk as it arrives — used to stream a durable
   *  on-device copy (crash/upload-failure safe) in parallel with the in-memory buffer. */
  onData?: (chunk: Blob) => void;
  /** Recording video bitrate (default 8 Mbps). The live broadcaster passes a lower, phone-aware rate,
   *  since its recording uploads live and competes with the broadcast for the same uplink. */
  videoBitsPerSecond?: number;
}

type StreamsProvider = () => MediaStream[];

export class SessionRecorder {
  private opts: Required<SessionRecorderOptions>;
  private provider: StreamsProvider | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private raf = 0;
  private audioCtx: AudioContext | null = null;
  private dest: MediaStreamAudioDestinationNode | null = null;
  private connected = new Map<string, MediaStreamAudioSourceNode>();
  private videoEls = new Map<string, HTMLVideoElement>();
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private locked = false; // single-source canvas aspect locked to the source
  private beginRecorder: (() => void) | null = null; // deferred start (after aspect lock)
  private program: MediaStream | null = null;          // canvas video + mixed audio (what's recorded)
  private programWaiters: Array<(s: MediaStream) => void> = [];
  recording = false;

  private onData: ((chunk: Blob) => void) | null;

  constructor(options: SessionRecorderOptions = {}) {
    this.opts = {
      audioOnly: options.audioOnly ?? false,
      fps: options.fps ?? 24,
      maxSize: options.maxSize ?? 1280,
      onData: options.onData ?? (() => {}),
      videoBitsPerSecond: options.videoBitsPerSecond ?? 8_000_000,
    };
    this.onData = options.onData ?? null;

  }

  /** How many seconds have been recorded so far. */
  get elapsedSec(): number { return this.startedAt ? Math.floor((Date.now() - this.startedAt) / 1000) : 0; }

  start(provider: StreamsProvider): boolean {
    if (this.recording) return true;
    this.provider = provider;
    try {
      // Pin the mixing graph to 48 kHz so the recording keeps full-fidelity audio (a default
      // context can open at a lower device rate and bake in the loss).
      const AC = (window.AudioContext || (window as any).webkitAudioContext);
      try { this.audioCtx = new AC({ sampleRate: 48000 }); } catch { this.audioCtx = new AC(); }
      this.dest = this.audioCtx.createMediaStreamDestination();
      this.reconcileAudio();

      if (this.opts.audioOnly) {
        const mixed = new MediaStream(this.dest.stream.getAudioTracks());
        this.setProgram(mixed);
        const mime = this.pickMime();
        this.recorder = new MediaRecorder(mixed, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 256_000 });
        this.chunks = [];
        this.recorder.ondataavailable = e => { if (e.data.size > 0) { this.chunks.push(e.data); this.onData?.(e.data); } };
        this.recorder.start(1000);
      } else {
        // Portrait default (the live streamer is portrait). drawGrid re-locks to the real
        // source aspect on the first ready frame — but ONLY before MediaRecorder starts.
        this.canvas = document.createElement('canvas');
        this.canvas.width = 720; this.canvas.height = 1280;
        // Paint at the recording's frame rate, not the display's (60–120 Hz on modern phones):
        // drawing a 720p frame every refresh while capturing 30 fps was pure heat and made the
        // broadcaster's camera lag on Android. (-2 ms slack so a 60 Hz display still hits 60 fps.)
        // Running schedule (next += interval) so the rate doesn't round down to a refresh multiple.
        let next = 0;
        const interval = 1000 / Math.max(1, this.opts.fps);
        const draw = (t: number) => {
          this.raf = requestAnimationFrame(draw);
          if (t + 1 < next) return;
          next = t - next > interval ? t + interval : next + interval;
          this.drawGrid();
        };
        this.raf = requestAnimationFrame(draw);
        // Deferred: capture the canvas + start MediaRecorder ONLY once the canvas is locked
        // to the source's real aspect. Starting before that (then resizing the canvas)
        // squished every recording — the muxer's dimensions are fixed at start().
        this.beginRecorder = () => {
          if (this.recorder || !this.canvas || !this.dest) return;
          const canvasStream = this.canvas.captureStream(this.opts.fps);
          const mixed = new MediaStream([...canvasStream.getVideoTracks(), ...this.dest.stream.getAudioTracks()]);
          this.setProgram(mixed);
          const mime = this.pickMime();
          this.recorder = new MediaRecorder(mixed, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 256_000, videoBitsPerSecond: this.opts.videoBitsPerSecond });
          this.chunks = [];
          this.recorder.ondataavailable = e => { if (e.data.size > 0) { this.chunks.push(e.data); this.onData?.(e.data); } };
          this.recorder.start(1000);
        };
      }
      this.startedAt = Date.now();
      this.recording = true;
      return true;
    } catch (e) {
      console.warn('[recorder] start failed', e);
      this.cleanup();
      return false;
    }
  }

  async stop(): Promise<Blob | null> {
    if (!this.recorder || !this.recording) { this.cleanup(); return null; }
    const type = this.recorder.mimeType || (this.opts.audioOnly ? 'audio/webm' : 'video/webm');
    const blob: Blob = await new Promise(resolve => {
      this.recorder!.onstop = () => resolve(new Blob(this.chunks, { type }));
      try { this.recorder!.stop(); } catch { resolve(new Blob(this.chunks, { type })); }
    });
    this.cleanup();
    return blob.size > 0 ? blob : null;
  }

  /** The PROGRAM — the exact composed picture + mixed audio being recorded (host + guests on
   *  stage). Resolves once the canvas has locked its aspect. The live Mux relay encodes this. */
  programStream(): Promise<MediaStream> {
    if (this.program) return Promise.resolve(this.program);
    return new Promise(res => this.programWaiters.push(res));
  }

  // ── internals ──────────────────────────────────────────────────────────────
  private setProgram(s: MediaStream) {
    this.program = s;
    const w = this.programWaiters; this.programWaiters = [];
    w.forEach(fn => fn(s));
  }

  private pickMime(): string {
    const candidates = this.opts.audioOnly
      ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
      : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    return candidates.find(m => (window as any).MediaRecorder?.isTypeSupported?.(m)) || '';
  }

  /** Connect any newly-present audio tracks into the mix (idempotent). */
  private reconcileAudio() {
    if (!this.audioCtx || !this.dest || !this.provider) return;
    // Keyed by TRACK, not stream: a source node binds to the track present when it was created, so
    // a hot-swapped track on the same stream (live audio mixer / voice FX via publishExternalAudio)
    // was never recorded. Tracks that left (swapped out / guest gone) are disconnected.
    const live = new Set<string>();
    for (const s of this.provider()) {
      for (const t of s?.getAudioTracks() || []) {
        if (t.readyState !== 'live') continue;
        live.add(t.id);
        if (this.connected.has(t.id)) continue;
        try {
          const src = this.audioCtx.createMediaStreamSource(new MediaStream([t]));
          src.connect(this.dest);
          this.connected.set(t.id, src);
        } catch { /* no audio */ }
      }
    }
    for (const [id, src] of this.connected) {
      if (!live.has(id)) { try { src.disconnect(); } catch { /* */ } this.connected.delete(id); }
    }
  }

  /** Draw all participant videos into a responsive grid. */
  private drawGrid() {
    const canvas = this.canvas;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !this.provider) return;
    this.reconcileAudio(); // also picks up late audio joiners

    const streams = this.provider().filter(s => s && s.getVideoTracks().length > 0);
    // Maintain a hidden <video> per stream so we can sample frames.
    const liveIds = new Set(streams.map(s => s.id));
    for (const [id, el] of this.videoEls) {
      if (!liveIds.has(id)) { el.srcObject = null; this.videoEls.delete(id); }
    }
    for (const s of streams) {
      if (!this.videoEls.has(s.id)) {
        const v = document.createElement('video');
        v.autoplay = true; v.muted = true; (v as any).playsInline = true;
        v.srcObject = s; v.play().catch(() => {});
        this.videoEls.set(s.id, v);
      }
    }

    const els = [...this.videoEls.values()].filter(v => v.videoWidth > 0);

    // Single source (the broadcast case: the composited/graded canvas): record it at
    // its NATIVE aspect, uncropped — the old grid cover-cropped a portrait composite
    // into a 16:9 cell, cutting off the PiP corner (looked like "only the rear feed").
    if (els.length === 1) {
      const v = els[0];
      // Wait for REAL decoded frames before locking the canvas aspect — early metadata can
      // report a transient aspect (Android raw-camera race), which recorded squished video.
      if (v.readyState < 2) return;
      const ar = v.videoWidth / v.videoHeight;
      const car = canvas.width / canvas.height;
      // Lock the canvas to the source aspect — but ONLY before MediaRecorder has started.
      // Resizing the canvas after the recorder is running re-writes the muxer dimensions =
      // squished output. Once recording, the size is frozen and we letterbox instead.
      if (!this.recorder && (!this.locked || Math.abs(ar - car) / car > 0.12)) {
        let w: number, h: number;
        if (ar >= 1) { w = this.opts.maxSize; h = Math.round(w / ar); }
        else { h = this.opts.maxSize; w = Math.round(h * ar); }
        canvas.width = w; canvas.height = h; this.locked = true;
      }
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      const car2 = canvas.width / canvas.height; // recompute — a re-lock may have resized
      let dw = canvas.width, dh = canvas.height;
      if (ar > car2) { dw = canvas.width; dh = dw / ar; } else { dh = canvas.height; dw = dh * ar; }
      try { ctx.drawImage(v, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh); } catch { /* not ready */ }
      // First real frame is drawn at the locked aspect → NOW safe to start the recorder.
      if (this.beginRecorder) { this.beginRecorder(); this.beginRecorder = null; }
      return;
    }

    const n = Math.max(1, els.length);
    // A portrait program (the live streamer locked to a phone camera) lays guests out the way
    // TikTok/IG multi-guest does: 2 = stacked halves, 3–4 = 2×2, 5–6 = 2×3. Landscape = square-ish grid.
    const portrait = canvas.height > canvas.width;
    const cols = portrait ? (n <= 2 ? 1 : n <= 6 ? 2 : 3) : Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    // Size the canvas to a 16:9-ish grid capped at maxSize on the long edge.
    const targetW = this.opts.maxSize;
    const targetH = Math.round((targetW / cols) * rows * (9 / 16)) || Math.round(targetW * 9 / 16);
    if (!this.recorder && (canvas.width !== targetW || canvas.height !== targetH)) { canvas.width = targetW; canvas.height = targetH; }

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const cw = canvas.width / cols;
    const ch = canvas.height / rows;
    els.forEach((v, i) => {
      const cx = (i % cols) * cw;
      const cy = Math.floor(i / cols) * ch;
      // object-fit: cover within the cell
      const vr = v.videoWidth / v.videoHeight;
      const cr = cw / ch;
      let dw = cw, dh = ch, dx = cx, dy = cy;
      if (vr > cr) { dh = ch; dw = ch * vr; dx = cx - (dw - cw) / 2; }
      else { dw = cw; dh = cw / vr; dy = cy - (dh - ch) / 2; }
      try { ctx.drawImage(v, dx, dy, dw, dh); } catch { /* not ready */ }
    });
    // Grid is sized + drawn → safe to start the recorder (deferred from start()).
    if (els.length && this.beginRecorder) { this.beginRecorder(); this.beginRecorder = null; }
  }

  private cleanup() {
    this.recording = false;
    this.locked = false;
    this.beginRecorder = null;
    cancelAnimationFrame(this.raf);
    this.connected.forEach(src => { try { src.disconnect(); } catch {} });
    this.connected.clear();
    this.videoEls.forEach(v => { v.srcObject = null; });
    this.videoEls.clear();
    this.audioCtx?.close().catch(() => {});
    this.audioCtx = null; this.dest = null; this.canvas = null; this.program = null; this.programWaiters = [];
    this.recorder = null; this.provider = null;
  }
}
