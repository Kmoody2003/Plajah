// Plays one page's recording the way the book's speech engine would: word highlights, a cancel and a "finished".
import type { PageReading } from '../../../services/kids/storyVoice';

export interface Reading { cancel(): void; done: Promise<void> }

export function playReading(take: PageReading, element: HTMLAudioElement, onWord: ((i: number) => void) | undefined, fallback: () => Reading): Reading {
  let finish!: () => void;
  const done = new Promise<void>((r) => { finish = r; });
  let over = false, last = -1, timer = 0;
  let other: Reading | null = null;
  const stop = () => { over = true; clearInterval(timer); element.onended = element.onerror = null; };
  const end = () => { if (over) return; stop(); finish(); };
  // the recording would not play: let the device read the page instead
  const failed = () => { if (over) return; stop(); other = fallback(); void other.done.then(finish, finish); };
  element.onended = end;
  element.onerror = failed;
  if (element.currentTime) element.currentTime = 0;
  timer = window.setInterval(() => {
    const ms = element.currentTime * 1000;
    let i = last;
    while (i + 1 < take.wordsAt.length && take.wordsAt[i + 1] <= ms) i++;
    if (i > last) { last = i; onWord?.(i); }
  }, 80);
  void element.play().catch(failed);
  return { cancel: () => { if (other) other.cancel(); else if (!over) { element.pause(); end(); } }, done };
}
