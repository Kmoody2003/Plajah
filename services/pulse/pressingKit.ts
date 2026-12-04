// Pulse 8.3 — the Rust Pressing inside the phrase graph (docs/chora/pressing-rust-port.md).
//
// The modern mix's colour stages (seat saturation, multiband bass growl, drum crush) were Web Audio
// WaveShapers: a table lookup with linear interpolation and the browser's short oversampling
// filters, which is where the grainy "amp rack" fog came from. Here each one is a plajah-fx
// saturator (4× Kaiser oversampling + antiderivative anti-aliasing, analytic curve), driven so
// that it computes exactly the same transfer curve f(x) the old node did. The Rust devices run
// as AudioWorklets in the OfflineAudioContext; render() must await `ready()` first.
import { deviceByType, type FxNode } from '../melos/beats/fx/devices';
import type { SatType } from './mixChains';

/** plajah-fx saturator latency (samples) — the 4× oversampler round trip. */
export const RUST_SAT_LATENCY = 40;

const MODE: Record<Exclude<SatType, 'clean'>, number> = { tube: 1, tape: 2, diode: 3, fold: 4 };

export class PressingKit {
  private readonly nodes: FxNode[] = [];
  constructor(private readonly off: BaseAudioContext) {}

  /**
   * A pure shaper: output = curve(input), oversampled and anti-aliased, RUST_SAT_LATENCY late.
   * The saturator's own pre-gain (drive·24 dB, drive·9 for fold) and wet trim (−drive·9 dB) are
   * undone around it, so `drive` only selects the curve — as satCurve(type, drive) did.
   */
  shaper(type: SatType, drive: number): { input: AudioNode; output: AudioNode } {
    const off = this.off;
    const d = Math.max(0, Math.min(1, drive));
    if (type === 'clean') { const g = off.createGain(); return { input: g, output: this.delay(g) }; }
    const pre = off.createGain();
    pre.gain.value = Math.pow(10, (-d * (type === 'fold' ? 9 : 24)) / 20);
    const node = deviceByType('saturator')!.create(off);
    node.setParams({ drive: d, warmth: 0, mix: 1, output: d * 9, mode: MODE[type] });
    pre.connect(node.input);
    this.nodes.push(node);
    return { input: pre, output: node.output };
  }

  /** Any Pressing device by type (comp, exciter, imager…). */
  device(type: string, params: Record<string, number>): FxNode {
    const node = deviceByType(type)!.create(this.off);
    node.setParams(params);
    this.nodes.push(node);
    return node;
  }

  /** Delay a parallel dry leg by the shaper latency so it sums in phase with the wet leg. */
  delay(input: AudioNode, samples = RUST_SAT_LATENCY): AudioNode {
    const d = this.off.createDelay(0.05);
    d.delayTime.value = samples / this.off.sampleRate;
    input.connect(d);
    return d;
  }

  ready(): Promise<void> { return Promise.all(this.nodes.map((n) => n.ready?.())).then(() => undefined); }

  dispose(): void { for (const n of this.nodes) try { n.dispose(); } catch { /* */ } }
}
