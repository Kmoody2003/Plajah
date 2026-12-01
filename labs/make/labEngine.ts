// Lab engine: real cloud executor (real /api/gen-cloud router, fake providers) + in-browser "This PC" fakes.
// Music is a real synthesized pad in the room's key so the Chora drop can be heard.
import { withParts } from '../../services/make/parts';
import { genCloud, failed } from '../../services/genCloud/client';
import { cloudExecutor } from '../../services/make/executors';
import type { MakeHistory } from '../../services/make/history';
import type { Executors, StepOutput } from '../../services/make/runner';
import { NO_LOCAL, type LocalCaps, type MakeContext, type MakeStep } from '../../services/make/types';
import type { MakeEngine } from '../../components/make/engine';

export const PC_CAPS: LocalCaps = { ...NO_LOCAL, image: true, edit: true, music: true, planner: false, asr: false };

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const esc = (s: string) => s.replace(/[<&>"]/g, '').slice(0, 46);
let hueSeed = 0;

function dims(aspect?: string): [number, number] {
  switch (aspect) {
    case '9:16': return [432, 768];
    case '1:1': return [640, 640];
    case '3:4': case '4:5': return [576, 720];
    default: return [768, 432];
  }
}

export function svgCard(prompt: string, aspect: string | undefined, tag: string, ref?: string): string {
  const [w, h] = dims(aspect);
  const hue = (hueSeed++ * 53) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><radialGradient id="g" cx="${0.3 + Math.random() * 0.5}" cy="${0.25 + Math.random() * 0.4}" r="0.95">` +
    `<stop offset="0" stop-color="hsl(${hue},75%,66%)"/><stop offset="0.42" stop-color="hsl(${(hue + 190) % 360},40%,24%)"/><stop offset="1" stop-color="#050409"/></radialGradient></defs>` +
    `<rect width="${w}" height="${h}" fill="url(#g)"/>` +
    (ref ? `<image href="${ref}" x="${w - 132}" y="16" width="116" height="66" opacity="0.9" preserveAspectRatio="xMidYMid slice"/>` : '') +
    `<text x="22" y="${h - 48}" font-family="sans-serif" font-size="19" fill="white">${esc(prompt)}</text>` +
    `<text x="22" y="${h - 22}" font-family="sans-serif" font-size="14" fill="rgba(255,255,255,.75)">${tag}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const NOTE: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

/** A real pad: the key's triad, slow attack, a little detune. Returns a WAV blob URL. */
export async function synthPad(ctx: MakeContext, variant: number): Promise<string> {
  const [rootName = 'C', quality = 'major'] = (ctx.key ?? 'C major').split(/\s+/);
  const root = 48 + (NOTE[rootName] ?? 0) + 12 * (variant === 1 ? 1 : 0);
  const third = /min/i.test(quality) ? 3 : 4;
  const bpm = ctx.bpm ?? 90;
  const secs = Math.min(8, ((ctx.bars ?? 8) * 4 * 60) / bpm / 2);
  const rate = 22050;
  const off = new OfflineAudioContext(2, Math.ceil(secs * rate), rate);
  const master = off.createGain(); master.gain.value = 0.18; master.connect(off.destination);
  const lp = off.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = variant === 2 ? 2400 : 900; lp.connect(master);
  for (const semi of [0, third, 7, 12]) {
    for (const det of [-6, 6]) {
      const o = off.createOscillator(); o.type = variant === 1 ? 'triangle' : 'sawtooth';
      o.frequency.value = 440 * 2 ** ((root + semi - 69) / 12); o.detune.value = det;
      const g = off.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.25, secs * 0.35); g.gain.linearRampToValueAtTime(0, secs);
      o.connect(g).connect(lp); o.start(); o.stop(secs);
    }
  }
  const buf = await off.startRendering();
  return URL.createObjectURL(wav(buf));
}

function wav(b: AudioBuffer): Blob {
  const ch = b.numberOfChannels, len = b.length * ch * 2 + 44, view = new DataView(new ArrayBuffer(len));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); view.setUint32(4, len - 8, true); str(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, ch, true); view.setUint32(24, b.sampleRate, true); view.setUint32(28, b.sampleRate * ch * 2, true);
  view.setUint16(32, ch * 2, true); view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, b.length * ch * 2, true);
  let o = 44;
  for (let i = 0; i < b.length; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, b.getChannelData(c)[i])); view.setInt16(o, v * 0x7fff, true); o += 2; }
  return new Blob([view], { type: 'audio/wav' });
}

const labLocal: Executors['local'] = async (step: MakeStep, input, ctx) => {
  const n = step.count ?? 1;
  if (step.kind === 'music') {
    const outs: StepOutput[] = [];
    for (let i = 0; i < n; i++) outs.push({ url: await synthPad(ctx, i), mime: 'audio/wav' });
    return outs;
  }
  if (step.kind === 'image' || step.kind === 'edit') {
    await wait(500 + 350 * n);
    const tag = step.kind === 'edit' ? `${step.label} · This PC (lab)` : 'Spark Image · This PC (lab)';
    return Array.from({ length: n }, () => ({ url: svgCard(step.prompt || step.label, step.aspect, tag, input?.url ?? ctx.refImageUrl), mime: 'image/svg+xml' }));
  }
  throw new Error(`The lab PC can't make ${step.kind}.`);
};

export function labEngine(caps: LocalCaps, history: MakeHistory): MakeEngine {
  let id = 0;
  return {
    caps: async () => caps,
    planner: async () => undefined,
    executors: {
      local: withParts(labLocal), cloud: cloudExecutor,
      // Lab stand-in for uploadForCloud: a storage-shaped URL the real router accepts (fake providers never fetch it).
      upload: async () => `https://firebasestorage.googleapis.com/v0/b/lab/o/make%2F${Date.now()}.png?alt=media`,
    },
    history,
    balance: async () => { const r = await genCloud.balance(); return failed(r) ? null : r.available; },
    newId: () => `lab${Date.now().toString(36)}${++id}`,
  };
}
