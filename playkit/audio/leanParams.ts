/**
 * Stops a game telling the sound engine the same thing every frame.
 *
 * Games glide dozens of volumes and filters with setTargetAtTime once a frame. Each call crosses to the audio thread and adds an
 * event there, whether or not the target changed: on a Quest 3S that was 6.5% of Apex's main thread (2026-12-28). A glide toward the
 * same target at the same speed is the same curve carried on, so repeating it is dropped and nothing sounds different.
 *
 * Any other way of setting the parameter forgets what was sent, so the next glide always goes through.
 */
type Params = Pick<typeof AudioParam, 'prototype'>;
interface Sent { target: number; tau: number; at: number }

/** `tolerance`: share of the target a new one may differ by and still count as the same (0.001 is under 0.01 dB) */
export function installLeanAudioParams(param: Params | undefined = typeof AudioParam === 'undefined' ? undefined : AudioParam, tolerance = 0.001): { sent: number; dropped: number } {
  const stats = { sent: 0, dropped: 0 };
  const proto = param?.prototype as (AudioParam & { __lean?: typeof stats }) | undefined;
  if (!proto) return stats;
  if (proto.__lean) return proto.__lean;
  Object.defineProperty(proto, '__lean', { value: stats });
  const last = new WeakMap<AudioParam, Sent>();
  const glide = proto.setTargetAtTime;
  proto.setTargetAtTime = function (this: AudioParam, target: number, at: number, tau: number): AudioParam {
    const p = last.get(this);
    if (p && p.tau === tau && at >= p.at && (p.target === target || (target !== 0 && Math.abs(target - p.target) <= Math.abs(p.target) * tolerance))) { stats.dropped++; return this; }
    const r = glide.call(this, target, at, tau);
    if (p) { p.target = target; p.tau = tau; p.at = at; } else last.set(this, { target, tau, at });
    stats.sent++;
    return r;
  };
  for (const name of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setValueCurveAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime'] as const) {
    const was = (proto as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>)[name];
    if (was) (proto as unknown as Record<string, unknown>)[name] = function (this: AudioParam, ...a: unknown[]) { last.delete(this); return was.apply(this, a); };
  }
  const value = Object.getOwnPropertyDescriptor(proto, 'value');
  if (value?.set && value.configurable) Object.defineProperty(proto, 'value', { ...value, set(this: AudioParam, v: number) { last.delete(this); value.set!.call(this, v); } });
  return stats;
}
