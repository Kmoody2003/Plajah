// Scene-driven exposure in photographic stops. No frame readback or extra render pass.
export class AdaptedExposure {
  private ev = 0;
  constructor(private readonly maxLift = 0.45) {}

  step(dt: number, interior: number, skyRatio: number, enabled: boolean, cut = false): number {
    if (!enabled) { this.ev = 0; return 1; }
    const shade = Math.max(0, Math.min(1, (1 - skyRatio) / 0.8));
    const target = Math.max(shade * 0.46, Math.min(1, interior)) * this.maxLift;
    const rate = target > this.ev ? 2.2 : 5.4;
    this.ev += (target - this.ev) * (cut ? 1 : -Math.expm1(-Math.max(0, dt) * rate));
    return 2 ** this.ev;
  }
}
