// services/gamestudio/desktopLlmVibeAdapter.ts
//
// Zero-cloud-cost VibeLlmAdapter backed by Plajah Desktop's local Vulkan LLM (NativeLlmService
// via WebView2 LOCAL_LLM_REQUEST / LOCAL_LLM_RESULT in windows-native/Plajah.WinUI/MainWindow.xaml.cs).
// Strictly parses and sanitizes output into typed VibeToolCall[]; safely falls back to [] (which lets
// AriaVibeDirector run its instant deterministic procedural engine) in regular browsers or on error.

import type { VibeLlmAdapter, VibeToolCall } from './ariaVibeDirector';
import { createModeBehavior } from './behaviorSandbox';
import { BEHAVIOR_MODES, PATH_KINDS, PATH_SURFACES, WEATHER_KINDS, type Vec3 } from './schema';

const VALID_TOOLS = new Set(['set_physics', 'set_look', 'add_rule', 'put_behavior', 'remove_behavior', 'produce_asset', 'draw_path']);

const SYSTEM_PROMPT = [
  'You are Aria, Plajah Game Studio Vibe Director for player-created multiplayer arenas.',
  'Reply ONLY with a compact JSON array of tool calls (no prose). Allowed tools:',
  '1) {"tool":"set_physics","physics":{"gravity":-1.62,"timeScale":1,"playerSpeedMult":1.5,"jumpMult":2,"bounciness":0.8}}',
  '2) {"tool":"set_look","look":{"preset":"parlor-atelier-3d","weather":"neon-mist","exposure":1.15,"fogDensity":0.35,"sunElevation":-10}}',
  '3) {"tool":"produce_asset","prompt":"Fable stone tower","pos":[0,0,-8]}',
  '4) {"tool":"draw_path","kind":"track","points":[[20,0,0],[0,0,20],[-20,0,0],[0,0,-20]],"closed":true,"width":10,"surface":"asphalt"}',
  '5) {"tool":"add_rule","rule":{"id":"r1","enabled":true,"when":{"event":"levelStart"},"if":[],"do":[{"action":"spawnWave","count":5,"who":"raider"}]}}',
  '6) {"tool":"put_behavior","mode":"king-of-the-hill"|"floor-is-lava"|"tag"|"jump-pad-chaos"|"coin-rush","targetScore":50,"radius":6}',
].join('\n');

const isVec3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n));

/** Safely extract and sanitize typed VibeToolCalls from raw LLM text (supports fenced ```json blocks). */
export function parseVibeToolCallsJson(raw: string): VibeToolCall[] {
  if (!raw || typeof raw !== 'string') return [];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : raw).trim();
  const start = body.indexOf('[');
  const end = body.lastIndexOf(']');
  if (start < 0 || end <= start) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(body.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const out: VibeToolCall[] = [];
  for (const item of parsed.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, any>;
    if (!VALID_TOOLS.has(rec.tool)) continue;

    switch (rec.tool) {
      case 'set_physics':
        if (rec.physics && typeof rec.physics === 'object') {
          out.push({ tool: 'set_physics', physics: rec.physics });
        }
        break;
      case 'set_look':
        if (rec.look && typeof rec.look === 'object') {
          const look = { ...rec.look };
          if (look.weather !== undefined && !WEATHER_KINDS.includes(look.weather)) delete look.weather;
          out.push({ tool: 'set_look', look });
        }
        break;
      case 'produce_asset':
        if (typeof rec.prompt === 'string' && rec.prompt.trim()) {
          out.push({
            tool: 'produce_asset',
            prompt: rec.prompt.trim().slice(0, 240),
            ...(isVec3(rec.pos) ? { pos: rec.pos } : {}),
          });
        }
        break;
      case 'draw_path':
        if (PATH_KINDS.includes(rec.kind) && Array.isArray(rec.points) && rec.points.length >= 2 && rec.points.every(isVec3)) {
          out.push({
            tool: 'draw_path',
            kind: rec.kind,
            points: rec.points,
            closed: Boolean(rec.closed) && rec.points.length >= 3,
            ...(typeof rec.width === 'number' && Number.isFinite(rec.width) ? { width: rec.width } : {}),
            ...(PATH_SURFACES.includes(rec.surface) ? { surface: rec.surface } : {}),
            ...(typeof rec.name === 'string' ? { name: rec.name.slice(0, 48) } : {}),
          });
        }
        break;
      case 'add_rule':
        if (rec.rule && typeof rec.rule === 'object' && rec.rule.when && Array.isArray(rec.rule.do)) {
          out.push({
            tool: 'add_rule',
            rule: {
              id: typeof rec.rule.id === 'string' ? rec.rule.id : '',
              enabled: rec.rule.enabled !== false,
              when: rec.rule.when,
              if: Array.isArray(rec.rule.if) ? rec.rule.if : [],
              do: rec.rule.do,
            },
          });
        }
        break;
      case 'put_behavior': {
        const mode = rec.behavior?.mode ?? rec.mode;
        if (BEHAVIOR_MODES.includes(mode) && mode !== 'custom-pipeline') {
          const targetScore = typeof (rec.behavior?.params?.targetScore ?? rec.targetScore) === 'number'
            ? Number(rec.behavior?.params?.targetScore ?? rec.targetScore)
            : undefined;
          const radius = typeof (rec.behavior?.params?.radius ?? rec.radius) === 'number'
            ? Number(rec.behavior?.params?.radius ?? rec.radius)
            : undefined;
          const center = isVec3(rec.behavior?.params?.center ?? rec.center)
            ? (rec.behavior?.params?.center ?? rec.center)
            : undefined;
          out.push({
            tool: 'put_behavior',
            behavior: createModeBehavior(mode, { center, targetScore, radius }),
          });
        }
        break;
      }
      case 'remove_behavior':
        if (typeof rec.behaviorId === 'string' && rec.behaviorId.trim()) {
          out.push({ tool: 'remove_behavior', behaviorId: rec.behaviorId.trim().slice(0, 64) });
        }
        break;
    }
  }
  return out;
}

export interface DesktopWebViewLike {
  postMessage(msg: unknown): void;
  addEventListener(type: 'message', fn: (ev: { data?: any }) => void): void;
  removeEventListener(type: 'message', fn: (ev: { data?: any }) => void): void;
}

export function createDesktopLlmVibeAdapter(opts: {
  webview?: DesktopWebViewLike | null;
  timeoutMs?: number;
} = {}): VibeLlmAdapter {
  let seq = 0;
  const timeoutMs = opts.timeoutMs ?? 8000;

  return {
    async plan({ prompt, contextSummary }): Promise<VibeToolCall[]> {
      const wv: DesktopWebViewLike | null =
        opts.webview !== undefined
          ? opts.webview
          : (typeof window !== 'undefined' ? ((window as any).chrome?.webview ?? null) : null);
      if (!wv?.postMessage || !wv.addEventListener) return [];

      const requestId = `vibe_llm_${Date.now().toString(36)}_${(++seq).toString(36)}`;
      return new Promise<VibeToolCall[]>((resolve) => {
        const timer = setTimeout(() => {
          wv.removeEventListener('message', onMsg);
          resolve([]);
        }, timeoutMs);

        const onMsg = (ev: { data?: any }) => {
          const d = ev?.data;
          if (!d || d.type !== 'LOCAL_LLM_RESULT') return;
          const payload = d.payload ?? d;
          if (payload.requestId !== requestId) return;
          clearTimeout(timer);
          wv.removeEventListener('message', onMsg);
          if (!payload.success || typeof payload.text !== 'string') {
            resolve([]);
            return;
          }
          resolve(parseVibeToolCallsJson(payload.text));
        };

        wv.addEventListener('message', onMsg);
        wv.postMessage({
          type: 'LOCAL_LLM_REQUEST',
          requestId,
          systemPrompt: SYSTEM_PROMPT,
          prompt: `Context: ${contextSummary}\nCreator request: ${prompt}`,
          maxTokens: 384,
          temperature: 0.2,
        });
      });
    },
  };
}
