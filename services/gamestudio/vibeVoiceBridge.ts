// services/gamestudio/vibeVoiceBridge.ts
//
// Connects Game Studio Vibe / Multiplayer Co-Build rooms directly into Plajah's unified
// Game Voice LiveKit SFU (routes/gamerTogether.ts -> POST /api/gamer/chat/voice { scope: "rt_<matchId>" }).
// Zero separate voice backend: uses the exact same auth, child-safety, and block rules as all Plajah games.

export interface LiveKitRoomLike {
  connect(url: string, token: string): Promise<void>;
  disconnect(): Promise<void> | void;
  localParticipant: {
    setMicrophoneEnabled(enabled: boolean): Promise<unknown>;
  };
}

export interface VibeVoiceState {
  connected: boolean;
  connecting: boolean;
  muted: boolean;
  scope: string;
  roomName: string;
  error: string | null;
}

export interface VibeVoiceBridgeOpts {
  apiBase?: string;
  getToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  roomFactory?: () => Promise<LiveKitRoomLike>;
  onStateChange?: (state: VibeVoiceState) => void;
}

/** Matches routes/gamerTogether.ts realtime voice scope (`rt_<matchId>`). */
export function voiceScopeForMatch(matchId: string): string {
  const clean = matchId.trim();
  return clean ? `rt_${clean}` : '';
}

export class VibeVoiceBridge {
  private room: LiveKitRoomLike | null = null;
  private state: VibeVoiceState = {
    connected: false,
    connecting: false,
    muted: false,
    scope: '',
    roomName: '',
    error: null,
  };

  constructor(private opts: VibeVoiceBridgeOpts) {}

  get snapshot(): VibeVoiceState {
    return { ...this.state };
  }

  private emit(patch: Partial<VibeVoiceState>): void {
    this.state = { ...this.state, ...patch };
    this.opts.onStateChange?.(this.snapshot);
  }

  private async defaultRoomFactory(): Promise<LiveKitRoomLike> {
    const lk = await import('livekit-client');
    return new lk.Room({ adaptiveStream: true, dynacast: true }) as unknown as LiveKitRoomLike;
  }

  async join(matchId: string): Promise<{ ok: boolean; error?: string }> {
    const scope = voiceScopeForMatch(matchId);
    if (!scope) return { ok: false, error: 'Join a live co-build room first to enable voice.' };

    await this.leave();
    this.emit({ connecting: true, scope, error: null });

    try {
      const idToken = await this.opts.getToken();
      if (!idToken) {
        const error = 'Sign in to join Plajah Game Voice.';
        this.emit({ connecting: false, connected: false, error });
        return { ok: false, error };
      }

      const fetchFn = this.opts.fetchImpl ?? fetch;
      const res = await fetchFn(`${this.opts.apiBase ?? ''}/api/gamer/chat/voice`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ scope }),
      });
      const json = await res.json().catch(() => ({} as any));
      if (!res.ok || !json?.url || !json?.token) {
        const error = String(json?.error || (res.status === 503 ? 'LiveKit Game Voice is not configured on this server yet.' : `Voice unavailable (HTTP ${res.status})`));
        this.emit({ connecting: false, connected: false, error });
        return { ok: false, error };
      }

      const room = await (this.opts.roomFactory ?? (() => this.defaultRoomFactory()))();
      await room.connect(String(json.url), String(json.token));
      await room.localParticipant.setMicrophoneEnabled(true);
      this.room = room;
      this.emit({
        connected: true,
        connecting: false,
        muted: false,
        scope,
        roomName: String(json.room || scope),
        error: null,
      });
      return { ok: true };
    } catch (e: any) {
      const error = String(e?.message || e || 'Failed to connect voice.');
      this.emit({ connecting: false, connected: false, error });
      return { ok: false, error };
    }
  }

  async setMuted(muted: boolean): Promise<void> {
    if (!this.room || !this.state.connected) return;
    await this.room.localParticipant.setMicrophoneEnabled(!muted);
    this.emit({ muted });
  }

  async leave(): Promise<void> {
    if (this.room) {
      try { await this.room.disconnect(); } catch { /* ignore */ }
      this.room = null;
    }
    this.emit({ connected: false, connecting: false, muted: false, roomName: '' });
  }
}
