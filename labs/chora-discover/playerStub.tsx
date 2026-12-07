// Lab stand-in for GlobalPlayerContext: records what would play so the lab can show it.
export const played: Array<{ title: string; artist: string; album: string; tracks: number; native: number }> = [];
const listeners = new Set<() => void>();
export const onPlayed = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
const playTrack = (track: any, album: any) => {
  const tracks = album?.tracks || [];
  played.unshift({ title: track?.title, artist: track?.artist, album: album?.title, tracks: tracks.length, native: tracks.filter((t: any) => !String(t.id).startsWith('audius_')).length });
  (window as any).__lastPlayed = { album, track };
  listeners.forEach(f => f());
};
const api = { playTrack, currentTrack: null, isPlaying: false, pause() {}, resume() {}, theme: 'dark' };
export const useGlobalPlayerState = () => api;
export const useGlobalPlayer = () => api;
export const GlobalPlayerProvider = ({ children }: any) => children;
