// The recorded character voices, served from Plajah's storage so they never grow the app. Only one fixed set of
// numbers was recorded, so the channels air that set; a line with no recording falls back to the device's speech engine.
import type { Who } from './types';
import { VOICE_LINES } from './voiceLines';
import { PHONICS_LINES } from './voiceLinesPhonics';
import { VISIT_LINES } from './voiceLinesVisits';

/** the seed the dialogue was recorded from */
export const DIALOGUE_SEED = 1;

const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';
// a download token for these children's-show lines only: it makes them playable without signing in or a rules change
const TOKEN = 'e835c612-ba83-4631-9c1b-7212d8f5e9c9';
export const voiceUrl = (id: string) => `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(`kids/voice/v1/${id}.mp3`)}?alt=media&token=${TOKEN}`;

export function recordedLine(who: Who, text: string): { url: string; seconds: number } | null {
  const hit = VOICE_LINES[`${who}|${text}`] ?? PHONICS_LINES[`${who}|${text}`] ?? VISIT_LINES[`${who}|${text}`];
  return hit ? { url: voiceUrl(hit[0]), seconds: hit[1] } : null;
}
