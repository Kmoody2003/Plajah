// playkit/platform/bridge.ts
//
// Unified Plajah Platform Bridge for ALL games (first-party & creator).
// Matches `services/iframeGameBridge.ts` and `packages/first-party-games/docs/shared-primitives.md`:
//   - XP crediting (with unique eventIds and daily cap awareness)
//   - Achievement unlocks (prefixed per gameId)
//   - Cloud save envelope (versioned JSON payload)
//   - Party / Session roster event hooks

import type { DesktopGpuCapabilities, UpscalerKind } from '../core/engine';
import { bytesToBase64 } from '../render/nativeSceneSync';

export interface PlajahAchievementDef {
  trigger: string;
  title: string;
  description?: string;
  pointsBonus?: number;
}

export interface PlajahBridgeEvent {
  type: 'plajah.xp' | 'plajah.achievement' | 'plajah.save' | 'plajah.session';
  eventId: string;
  gameId: string;
  mode: string;
  [key: string]: unknown;
}

export interface PlajahBridgeTransport {
  post(payload: PlajahBridgeEvent): void;
}

export interface PlajahCloudSaveEnvelope<T = Record<string, unknown>> {
  schemaVersion: 1;
  gameId: string;
  savedAt: number;
  data: T;
}

export class PlajahPlatformBridge {
  readonly gameId: string;
  readonly mode: string;
  private seq = 0;
  private unlocked = new Set<string>();
  private defs = new Map<string, PlajahAchievementDef>();
  private transport: PlajahBridgeTransport;
  private onToast?: (def: PlajahAchievementDef) => void;
  readonly emitted: PlajahBridgeEvent[] = [];

  constructor(opts: {
    gameId: string;
    mode?: string;
    achievements?: PlajahAchievementDef[];
    transport?: PlajahBridgeTransport;
    onToast?: (def: PlajahAchievementDef) => void;
  }) {
    this.gameId = opts.gameId;
    this.mode = opts.mode ?? 'solo';
    this.onToast = opts.onToast;
    for (const a of opts.achievements ?? []) this.defs.set(a.trigger, a);

    this.transport = opts.transport ?? {
      post: (payload) => {
        if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
          window.parent.postMessage(payload, '*');
        }
      },
    };
  }

  private nextId(kind: string): string {
    this.seq += 1;
    return `${this.gameId}:${kind}:${Date.now()}:${this.seq}`;
  }

  private emit(ev: PlajahBridgeEvent): void {
    this.emitted.push(ev);
    this.transport.post(ev);
  }

  creditXp(xp: number, level = 1): void {
    const clean = Math.floor(xp);
    if (clean <= 0) return;
    this.emit({
      type: 'plajah.xp',
      eventId: this.nextId('xp'),
      gameId: this.gameId,
      mode: this.mode,
      xp: clean,
      level,
    });
  }

  unlockAchievement(trigger: string): boolean {
    if (this.unlocked.has(trigger)) return false;
    this.unlocked.add(trigger);
    const def = this.defs.get(trigger) ?? { trigger, title: trigger };
    this.onToast?.(def);
    this.emit({
      type: 'plajah.achievement',
      eventId: this.nextId(trigger),
      gameId: this.gameId,
      mode: this.mode,
      trigger,
    });
    return true;
  }

  isUnlocked(trigger: string): boolean {
    return this.unlocked.has(trigger);
  }

  emitSave<T extends Record<string, unknown>>(data: T): PlajahCloudSaveEnvelope<T> {
    const envelope: PlajahCloudSaveEnvelope<T> = {
      schemaVersion: 1,
      gameId: this.gameId,
      savedAt: Date.now(),
      data,
    };
    this.emit({
      type: 'plajah.save',
      eventId: this.nextId('save'),
      gameId: this.gameId,
      mode: this.mode,
      envelope,
    });
    return envelope;
  }

  emitSessionEvent(action: 'create' | 'join' | 'ready' | 'settle', detail: Record<string, unknown> = {}): void {
    this.emit({
      type: 'plajah.session',
      eventId: this.nextId(`session-${action}`),
      gameId: this.gameId,
      mode: this.mode,
      action,
      ...detail,
    });
  }
}

export interface NativePlaykitStatus {
  installed: boolean;
  executable?: string | null;
  running: boolean;
  gameId?: string;
  upscalerDir?: string;
  gpu?: DesktopGpuCapabilities | null;
}

/**
 * WebView2 <-> WinUI 3 bridge for Desktop Ultra Phase A0/A1 (NativePlaykitHost.cs).
 * Safe no-op in regular browsers so games degrade seamlessly to WebGPU.
 */
export class PlaykitDesktopUltraBridge {
  static isWinUiDesktop(): boolean {
    return typeof window !== 'undefined' && Boolean((window as any).chrome?.webview?.postMessage);
  }

  private static postRaw(msg: Record<string, unknown>): boolean {
    const wv = typeof window !== 'undefined' ? (window as any).chrome?.webview : null;
    if (!wv?.postMessage) return false;
    wv.postMessage(msg);
    return true;
  }

  static queryStatus(timeoutMs = 1500): Promise<NativePlaykitStatus> {
    if (!PlaykitDesktopUltraBridge.isWinUiDesktop()) {
      return Promise.resolve({ installed: false, running: false, gpu: null });
    }
    return new Promise((resolve) => {
      const wv = (window as any).chrome.webview;
      const timer = setTimeout(() => {
        wv.removeEventListener?.('message', onMsg);
        resolve({ installed: false, running: false, gpu: null });
      }, timeoutMs);
      const onMsg = (ev: any) => {
        const d = ev?.data;
        if (d?.type !== 'PLAYKIT_NATIVE_STATUS_RESULT') return;
        clearTimeout(timer);
        wv.removeEventListener?.('message', onMsg);
        resolve(d.payload as NativePlaykitStatus);
      };
      wv.addEventListener?.('message', onMsg);
      PlaykitDesktopUltraBridge.postRaw({ type: 'PLAYKIT_NATIVE_STATUS' });
    });
  }

  static launch(opts: { gameId: string; packageDir: string; width: number; height: number; upscaler?: UpscalerKind }): boolean {
    return PlaykitDesktopUltraBridge.postRaw({ type: 'PLAYKIT_NATIVE_LAUNCH', ...opts });
  }

  static resize(width: number, height: number): boolean {
    return PlaykitDesktopUltraBridge.postRaw({ type: 'PLAYKIT_NATIVE_RESIZE', width, height });
  }

  static forwardLiveOp(op: unknown): boolean {
    return PlaykitDesktopUltraBridge.postRaw({ type: 'PLAYKIT_NATIVE_OP', op });
  }

  /** Phase A2: push a binary PKS2 scene-sync frame packet into NativePlaykitHost. */
  static pushSceneSyncPacket(packet: Uint8Array): boolean {
    return PlaykitDesktopUltraBridge.postRaw({
      type: 'PLAYKIT_NATIVE_SCENE_SYNC',
      packetBase64: bytesToBase64(packet),
      byteLength: packet.byteLength,
    });
  }

  static stop(): boolean {
    return PlaykitDesktopUltraBridge.postRaw({ type: 'PLAYKIT_NATIVE_STOP' });
  }
}
