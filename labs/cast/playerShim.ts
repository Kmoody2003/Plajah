// Cast lab: the player context, reduced to pause() on the page's <audio>.
export const useOptionalGlobalPlayerState = () => ({
  isPlaying: true,
  pause: () => { (document.getElementById('lab-audio') as HTMLAudioElement | null)?.pause(); (window as any).__castLab.paused = true; },
});
