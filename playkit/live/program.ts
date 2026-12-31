// One stream picture and one stream sound from a game (or any window), its player's camera and microphone, and the party members who agreed to be heard.
// The picture is built in a worker (composeWorker.ts) and encoded by the browser's own encoder process, on the graphics card where it can.
import { StreamGovernor } from './governor';
import { tapGameSound } from './gameSound';
import { LAYOUTS, QUALITIES, SOUNDS, type LayoutId, type QualityId, type SoundId } from './layouts';
import type { MicChannel } from './mic';

let warm: Promise<void> | null = null;
/** The browser needs seconds to start its video encoder the first time. Do it while the player is still choosing (or counting down), so going live is instant. */
export function warmEncoder(): Promise<void> {
  return warm ??= new Promise<void>(done => {
    try {
      const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = 640; c.height = 360;
      const mime = ['video/webm;codecs=h264,opus', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)), s = c.captureStream(15), r = new MediaRecorder(s, { mimeType: mime }), t = setInterval(() => { g.fillStyle = `hsl(${performance.now() % 360} 50% 50%)`; g.fillRect(0, 0, 640, 360); }, 66);
      const end = (): void => { clearInterval(t); clearTimeout(limit); if (r.state !== 'inactive') r.stop(); s.getTracks().forEach(x => x.stop()); done(); }, limit = setTimeout(end, 8000);
      r.ondataavailable = e => { if (e.data.size > 200) end(); }; r.start(200);
    } catch { done(); }
  });
}

export interface ProgramOpts {
  /** The game's canvas, or a captured window's video track. */
  picture: HTMLCanvasElement | MediaStreamTrack;
  /** Sound that came with a captured window; leave out for a Playkit game (gameSound.ts hears it). */
  windowSound?: MediaStreamTrack | null;
  layout: LayoutId; sound: SoundId; quality: QualityId;
  /** Lengths of recent game frames (ms) from before the stream, so the governor knows what normal is. */
  baseline?: number[];
}
interface Kit { MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: ReadableStream<VideoFrame> }; MediaStreamTrackGenerator?: new (o: { kind: 'video' }) => MediaStreamTrack & { writable: WritableStream<VideoFrame> } }
const kit = (): Kit => globalThis as unknown as Kit;
export const canCompose = (): boolean => !!kit().MediaStreamTrackProcessor && !!kit().MediaStreamTrackGenerator && typeof Worker !== 'undefined';
const db = (v: number): number => Math.pow(10, v / 20);

export class LiveProgram {
  readonly stream = new MediaStream();
  readonly governor: StreamGovernor;
  stats = { fps: 0, dropped: 0 };
  onEnded: (() => void) | null = null;
  private worker: Worker | null = null; private src: MediaStreamTrack; private camCopy: MediaStreamTrack | null = null; private ownSrc = false; private canvasFps = 30;
  private ctx = new AudioContext({ latencyHint: 'playback' }); private out = this.ctx.createMediaStreamDestination(); private game = this.ctx.createGain(); private micIn: MediaStreamAudioSourceNode | null = null;
  private people = new Map<string, MediaStreamAudioSourceNode>(); private bus: DynamicsCompressorNode; private untap: (() => void) | null = null; private raf = 0; private stopped = false;

  constructor(private o: ProgramOpts) {
    const q = QUALITIES[o.quality]; this.governor = new StreamGovernor(StreamGovernor.typical(o.baseline ?? []), 30);
    this.ownSrc = o.picture instanceof HTMLCanvasElement;
    this.src = o.picture instanceof HTMLCanvasElement ? o.picture.captureStream(30).getVideoTracks()[0] : o.picture;
    this.src.addEventListener('ended', () => this.onEnded?.());
    if (canCompose()) {
      const P = kit().MediaStreamTrackProcessor!, G = kit().MediaStreamTrackGenerator!, gen = new G({ kind: 'video' }), game = new P({ track: this.src, maxBufferSize: 1 }).readable;
      this.worker = new Worker(new URL('./composeWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = e => { if (e.data?.t === 'stats') this.stats = { fps: e.data.sent, dropped: e.data.dropped }; };
      this.worker.postMessage({ t: 'start', game, out: gen.writable, w: q.w, h: q.h, fps: 30, layout: LAYOUTS[o.layout] }, [game, gen.writable] as unknown as Transferable[]);
      this.stream.addTrack(gen);
    } else this.stream.addTrack(this.src);                        // no frame tools in this browser: the game alone, without the camera

    this.bus = this.ctx.createDynamicsCompressor(); this.bus.threshold.value = -8; this.bus.ratio.value = 12; this.bus.attack.value = 0.003; this.bus.release.value = 0.2;
    this.bus.connect(this.out); this.game.connect(this.bus); this.setSound(o.sound);
    if (o.windowSound) this.ctx.createMediaStreamSource(new MediaStream([o.windowSound])).connect(this.game);
    else if (this.ownSrc) this.untap = tapGameSound(this.ctx, this.game);
    const quiet = this.ctx.createConstantSource(); quiet.offset.value = 0; quiet.connect(this.bus); quiet.start();   // a sound track that is never empty: some players stop without one
    void this.ctx.resume().catch(() => undefined);
    this.stream.addTrack(this.out.stream.getAudioTracks()[0]);

    if (this.ownSrc) {                                            // a game in this page: its frames come first
      let last = performance.now();
      const watch = (now: number): void => { if (this.stopped) return; this.raf = requestAnimationFrame(watch); if (this.governor.frame(now - last)) this.pace(); last = now; };
      this.raf = requestAnimationFrame(watch);
    }
  }
  private pace(): void { this.worker?.postMessage({ t: 'set', fps: this.governor.fps }); void (this.src as MediaStreamTrack).applyConstraints?.({ frameRate: this.governor.fps }).catch(() => undefined); }
  get videoBitsPerSecond(): number { return QUALITIES[this.o.quality].bps; }
  get hasCameraLayouts(): boolean { return !!this.worker; }

  setLayout(id: LayoutId): void { this.o.layout = id; this.worker?.postMessage({ t: 'set', layout: LAYOUTS[id] }); }
  setSound(id: SoundId): void { this.o.sound = id; this.duck(false); }
  setCamera(track: MediaStreamTrack | null): void {
    this.camCopy?.stop(); this.camCopy = null;
    if (!this.worker) return;
    if (!track) { this.worker.postMessage({ t: 'cam', cam: null }); return; }
    this.camCopy = track.clone();
    const cam = new (kit().MediaStreamTrackProcessor!)({ track: this.camCopy, maxBufferSize: 1 }).readable;
    this.worker.postMessage({ t: 'cam', cam }, [cam] as unknown as Transferable[]);
  }
  setMic(mic: MicChannel | null): void {
    this.micIn?.disconnect(); this.micIn = null;
    if (mic) { this.micIn = this.ctx.createMediaStreamSource(new MediaStream([mic.track])); this.micIn.connect(this.bus); }
  }
  /** The game steps back while the player talks. */
  duck(talking: boolean): void { const s = SOUNDS[this.o.sound]; this.game.gain.setTargetAtTime(db(s.gameDb - (talking ? s.duckDb : 0)), this.ctx.currentTime, talking ? 0.04 : 0.35); }
  /** Exactly these voices are on the stream; anyone left out is off it at once. */
  setVoices(voices: Map<string, MediaStreamTrack>): void {
    for (const [id, n] of this.people) if (!voices.has(id)) { n.disconnect(); this.people.delete(id); }
    for (const [id, t] of voices) if (!this.people.has(id)) { const n = this.ctx.createMediaStreamSource(new MediaStream([t])); n.connect(this.bus); this.people.set(id, n); }
  }
  stop(): void {
    if (this.stopped) return; this.stopped = true; cancelAnimationFrame(this.raf); this.untap?.(); this.setVoices(new Map()); this.camCopy?.stop();
    this.worker?.postMessage({ t: 'stop' }); if (this.ownSrc) this.src.stop();
    for (const t of this.stream.getTracks()) t.stop();
    void this.ctx.close().catch(() => undefined);
  }
}
