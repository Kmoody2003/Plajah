// Era Clash online bridge. The game is a static page in an iframe with no Plajah sign-in of its own, so the frame does the signed-in
// work for it: TURN credentials (/api/rtc/ice), and the realtime room (quick match, private room codes, the relay used for WebRTC
// signalling and as the input path when a direct link fails, and the agreed result). The fight itself runs peer to peer with rollback
// inside the game; nothing here touches game state.
//
// game → frame: {type:'plajah.eraNet', id, op, a}   ops: ice | quick | leaveQueue | private | join | connect | ready | relay | state | leave
// frame → game: {type:'plajah.eraNetReply', id, ok, v | error}  and  {type:'plajah.eraNetEvent', e}  (RtEvent, plus seat on 'lobby')
import { auth } from '../../services/firebase';
import { RealtimeClient, type RtEvent } from '../../services/realtime/client';

const getToken = async (): Promise<string | null> => (auth.currentUser ? auth.currentUser.getIdToken() : null);

export function attachEraClashNet(target: () => Window | null | undefined): { handle: (d: any) => boolean; dispose: () => void } {
  let rt: RealtimeClient | null = null;
  const post = (m: unknown): void => { try { target()?.postMessage(m, window.location.origin); } catch { /* frame gone */ } };
  const client = (): RealtimeClient => {
    if (!rt) rt = new RealtimeClient({ apiBase: '', getToken, game: 'era-clash', binary: false, onEvent: (e: RtEvent) => post({ type: 'plajah.eraNetEvent', e, seat: rt?.seat ?? -1 }) });
    return rt;
  };
  async function run(op: string, a: any): Promise<unknown> {
    switch (op) {
      case 'ice': {
        const token = await getToken();
        if (!token) return { iceServers: [], signedIn: false };
        const r = await fetch('/api/rtc/ice', { headers: { authorization: `Bearer ${token}` } });
        const j = r.ok ? await r.json() : { iceServers: [] };
        return { iceServers: Array.isArray(j.iceServers) ? j.iceServers : [], signedIn: true };
      }
      case 'enabled': return { enabled: await RealtimeClient.enabled(''), signedIn: !!auth.currentUser };
      case 'quick': { const c = client(); const id = await c.quickMatch(); await c.connect(id); return { matchId: id, seat: c.seat }; }
      case 'leaveQueue': await rt?.leaveQueue(); return null;
      case 'private': { const c = client(); const r = await c.createPrivate(); await c.connect(r.matchId); return { code: r.code, matchId: r.matchId }; }
      case 'join': { const c = client(); const id = await c.joinCode(String(a?.code ?? '')); await c.connect(id); return { matchId: id }; }
      case 'ready': rt?.setReady(!!a?.ready); return null;
      case 'relay': if (typeof a?.d === 'string') rt?.relay(a.d); return null;
      case 'state': rt?.sendState({ w: Number(a?.w) }); return null;
      case 'leave': rt?.leave(); rt = null; return null;
      default: throw new Error('Unknown op');
    }
  }
  return {
    handle(d: any): boolean {
      if (d?.type !== 'plajah.eraNet' || typeof d.op !== 'string') return false;
      run(d.op, d.a).then((v) => post({ type: 'plajah.eraNetReply', id: d.id, ok: true, v }), (err: any) => post({ type: 'plajah.eraNetReply', id: d.id, ok: false, error: String(err?.message ?? err) }));
      return true;
    },
    dispose(): void { rt?.leave(); rt = null; },
  };
}
