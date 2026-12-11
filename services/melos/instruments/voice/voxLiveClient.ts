// Page side of the VOX live voice: loads the worklet into an AudioContext, sends notes and settings,
// and keeps the lead singer's latest body state for the diagram.

import workletUrl from './voxLive.worklet.ts?worker&url';
import type { LiveFrame, LiveOrnament, LiveStyle } from './liveVoice';
import type { LiveMsg, LiveSinger } from './voxLive.worklet';
import type { Vowel } from './engine';

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

export class VoxLive {
  readonly node: AudioWorkletNode;
  /** the lead singer's body, updated ~40 times a second while anything sounds */
  frame: LiveFrame | null = null;
  sounding = false;

  private constructor(ctx: AudioContext, dest: AudioNode) {
    this.node = new AudioWorkletNode(ctx, 'vox-live', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    this.node.connect(dest);
    this.node.port.onmessage = (e: MessageEvent<{ type: 'body'; sounding: boolean; frame: LiveFrame }>) => {
      if (e.data.type === 'body') { this.frame = e.data.frame; this.sounding = e.data.sounding; }
    };
  }

  static async create(ctx: AudioContext, dest: AudioNode): Promise<VoxLive> {
    let p = loaded.get(ctx);
    if (!p) { p = ctx.audioWorklet.addModule(workletUrl); loaded.set(ctx, p); }
    await p;
    return new VoxLive(ctx, dest);
  }

  private send(m: LiveMsg) { this.node.port.postMessage(m); }
  configure(singers: LiveSinger[], ornament: LiveOrnament, style: LiveStyle) {
    this.send({ type: 'config', singers, ornament, style, gain: 1 / Math.sqrt(Math.max(1, singers.length)) });
  }
  setStyle(ornament: LiveOrnament, style: LiveStyle) { this.send({ type: 'style', ornament, style }); }
  noteOn(cents: number, vel: number, vowel: Vowel) { this.send({ type: 'on', cents, vel, vowel }); }
  noteOff() { this.send({ type: 'off' }); }
  setVowel(vowel: Vowel) { this.send({ type: 'vowel', vowel }); }
  dispose() { this.send({ type: 'panic' }); this.node.disconnect(); }
}
