/**
 * Callers in Stage: their sound follows Program. A caller is heard in the mix only while a live layer shows them, or while
 * their voice was put on air on purpose. Everything else (cueing, preview, tiles) is silent.
 */
import { callerRoom } from '../callers/callerRoom';
import { watchProductionFeeds, type ProductionFeed } from '../productionFeeds';
import { amboAudio } from './amboAudioEngine';
import type { LiveStack } from './showModel';

/** The live inputs a stack is showing. */
export function liveInputsOnAir(stack: LiveStack): string[] {
  const ids = new Set<string>();
  for (const l of Object.values(stack)) { const c = l?.content as { kind?: string; inputId?: string } | undefined; if (c?.kind === 'LIVE' && c.inputId) ids.add(c.inputId); }
  return [...ids];
}

export class StageCallers {
  private nodes = new Map<string, { stream: MediaStream; src: MediaStreamAudioSourceNode; gain: GainNode }>();
  private onAir: string[] = []; private off: Array<() => void>;
  constructor() { this.off = [watchProductionFeeds(f => this.feeds(f)), callerRoom.subscribe(() => this.apply())]; }
  private feeds(all: ProductionFeed[]) {
    const want = new Map(all.filter(f => f.kind === 'caller').map(f => [f.id, f.stream]));
    for (const [id, n] of this.nodes) if (want.get(id) !== n.stream) { n.src.disconnect(); n.gain.disconnect(); this.nodes.delete(id); }
    if (!want.size) { callerRoom.setReturn(null); return; }
    const ctx = amboAudio.ensure(), into = amboAudio.callerInput(); if (!ctx || !into) return;
    callerRoom.setReturn(amboAudio.callerReturnTrack());
    for (const [id, stream] of want) if (!this.nodes.has(id) && stream.getAudioTracks().length) { const src = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())), gain = ctx.createGain(); gain.gain.value = 0; src.connect(gain); gain.connect(into); this.nodes.set(id, { stream, src, gain }); }
    this.apply();
  }
  private apply() {
    const held = new Set(callerRoom.getState().callers.filter(c => c.voice).map(c => c.feedId));
    for (const [id, n] of this.nodes) n.gain.gain.setTargetAtTime(this.onAir.includes(id) || held.has(id) ? 1 : 0, n.gain.context.currentTime, 0.01);
  }
  /** Tell the room and the mix what Program shows now. */
  program(ids: string[]) { this.onAir = ids; this.apply(); callerRoom.setProgram('stage', ids); }
  dispose() { this.off.forEach(f => f()); this.nodes.forEach(n => { n.src.disconnect(); n.gain.disconnect(); }); this.nodes.clear(); callerRoom.setReturn(null); callerRoom.deskGone('stage'); }
}
