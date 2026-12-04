// The storybooks read aloud (the Scarlet voices): one recording per page, served from Plajah's storage.
import { STORY_LINES } from './storyLines';
import type { StoryBookId } from './storyTime';

const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';
// a download token for these children's-book readings only: it makes them playable without signing in or a rules change
const TOKEN = 'e835c612-ba83-4631-9c1b-7212d8f5e9c9';

export interface PageReading {
  url: string;
  seconds: number;
  /** ms into the recording at which each word of the page starts */
  wordsAt: number[];
}

/** page counts from 1; null where nothing was recorded (Moon Blanket's title page) */
export function recordedPage(book: StoryBookId, page: number): PageReading | null {
  const hit = STORY_LINES[book][page];
  if (!hit) return null;
  const file = `kids/stories/v1/${book}-${String(page).padStart(2, '0')}.mp3`;
  return { url: `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(file)}?alt=media&token=${TOKEN}`, seconds: hit[0], wordsAt: hit[1] };
}
