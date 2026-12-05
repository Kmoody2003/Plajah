// Plajah's virtual singers. Vesper Hale (proposed name) is the first: she graces 8.9 Blue Lantern
// through the day. She has two voices from the same woman: "smoke" (low, breathy chest voice, for
// ballads and the late hours) and "day" (lighter and brighter, for swing and the daytime stops).
//
// A voice is a short prompt clip we own plus the singing style the lyric setter writes for. Prompt
// clips are original (made for Plajah), never a copy of a real singer.

import { SMOKY_CONTRALTO, type SingerStyle } from './lyricSetter';

export type VoiceId = 'vesper-smoke' | 'vesper-day';

export interface SingerVoice {
  id: VoiceId;
  label: string;
  /** Prompt clip folder for scripts/singer/soulx_sing.py (prompt.wav + prompt.json). */
  promptDir: string;
  style: SingerStyle;
  /** Mix colour for the vocal chain (scripts/singer/mix_vocal.py --smoke). */
  smoke: number;
}

export interface VirtualSinger {
  id: 'vesper';
  name: string;
  /** Not yet canon: her story and place in the Legend of Elohim come from Kenne. */
  bio: string;
  voices: Record<VoiceId, SingerVoice>;
}

/** The lighter voice: same woman, up a few steps, sitting on the beat a little more. */
export const DAY_CONTRALTO: SingerStyle = { range: [53, 70], centre: 62, layBack: 0.07, anticipate: 0.3, blues: true, scoop: 0.25, fall: 0.2 };

export const VESPER: VirtualSinger = {
  id: 'vesper',
  name: 'Vesper Hale',
  bio: 'Plajah’s first virtual singer, the voice of Blue Lantern 8.9. (Story to come.)',
  voices: {
    'vesper-smoke': { id: 'vesper-smoke', label: 'Vesper · smoke', promptDir: 'D:/plajah-tmp/singer/voice-smoky-2', style: SMOKY_CONTRALTO, smoke: 1 },
    'vesper-day': { id: 'vesper-day', label: 'Vesper · day', promptDir: 'D:/plajah-tmp/singer/voice-smoky', style: DAY_CONTRALTO, smoke: 0.35 },
  },
};

/** Which of her voices fits a stop and an hour (UTC hour of the broadcast clock). */
export function voiceFor(styleId: string, form: string, hourUtc: number): VoiceId {
  const late = hourUtc >= 2 && hourUtc < 10; // 20:00–04:00 US Central: the late set
  if (form === 'ballad' || styleId === 'after-hours' || styleId === 'cool' || late) return 'vesper-smoke';
  return 'vesper-day';
}
