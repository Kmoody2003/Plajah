// Playkit live, on a page of its own: a small animated "game" with sound, the dock, and ?load=ms of pretend game work a frame. Nothing here reaches Reello:
// labs/playnet/liveRelay.ts stands in for the relay (realtime lab, :4341/live-lab.html?as=alice).
import '../../../playkit/live/gameSoundNow';
import { LiveDock } from '../../../playkit/live/dock';
(globalThis as { __plajahLabRelay?: string }).__plajahLabRelay = 'ws://127.0.0.1:4351';
if (window.parent === window) {      // the outer page plays the part of Plajah: it answers the game's request for a stream
  const f = document.createElement('iframe'); f.src = location.href; f.allow = 'microphone; camera; display-capture; autoplay; fullscreen'; f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'; document.body.append(f);
  addEventListener('message', e => { if (e.data?.type === 'plajah.live.start') f.contentWindow!.postMessage({ type: 'plajah.live.start.reply', id: e.data.id, streamId: 'lab' }, location.origin); if (e.data?.type === 'plajah.live.end') (window as unknown as { ended: number }).ended = Date.now(); });
}
import { GameVoiceSession } from '../../../services/gamerNet/gameVoiceCore';
import { RealtimeClient } from '../../../services/realtime/client';
const cv = document.getElementById('c') as HTMLCanvasElement, g = cv.getContext('2d')!, load = Number(new URLSearchParams(location.search).get('load')) || 0;
let ctx: AudioContext | null = null;
// ?room=1&as=bob: also joins the lab's online world, so camera, voice and consent can be tried between two tabs
const q = new URLSearchParams(location.search), as = q.get('as') || 'alice', getToken = async (): Promise<string> => `tok-${as}`;
let voice: GameVoiceSession | null = null, rt: RealtimeClient | null = null;
if (q.get('room') && window.parent !== window) { rt = new RealtimeClient({ apiBase: '', getToken, game: 'apex-world', onEvent: () => undefined }); void rt.joinShard({ region: 'lab' }).then(id => rt!.connect(id)).then(() => rt!.setReady(true)); }
const dock = new LiveDock({ canvas: cv, gameId: 'live-lab', gameName: 'Live lab', getToken, voice: () => voice, nameOf: u => u, openVoice: async () => rt?.matchId ? voice ??= new GameVoiceSession({ apiBase: '', getToken, scope: `rt_${rt.matchId}`, onChange: () => dock.voiceChanged() }) : null });
const bar = document.createElement('div'); bar.style.cssText = 'position:fixed;left:16px;bottom:16px;display:flex;gap:8px'; bar.append(dock.camBtn, dock.liveBtn); document.body.append(bar);
const loop = (): void => { requestAnimationFrame(loop); const t = Date.now(), e = performance.now() + load; g.fillStyle = '#123'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#ff8c00'; g.fillRect(200 + 400 * Math.sin(t / 500), 300, 160, 90); g.fillStyle = '#fff'; g.font = '700 60px monospace'; g.fillText(String(t % 1e6), 60, 90); while (performance.now() < e); };
if (window.parent !== window) loop(); else bar.remove();
Object.assign(window, { dock, voice: () => voice, rt, beep: async () => { ctx = new AudioContext(); const o = ctx.createOscillator(), v = ctx.createGain(); v.gain.value = 0.2; o.frequency.value = 440; o.connect(v).connect(ctx.destination); o.start(); await ctx.resume(); return ctx.state; } });
