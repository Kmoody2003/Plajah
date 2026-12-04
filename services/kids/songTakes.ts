// Draft music for the kids channels (2026-12-03). Both takes of every song are kept; one is picked at random each play.
// Not every take is saved yet. Files live at public/kids/songs/<id>.<take>.mp3 and public/kids/beds/<bed>.mp3.

import { SONG_TIMINGS } from './songTimings';

/** Suno clip ids, two takes per song */
export const SONG_TAKES: Record<string, readonly string[]> = {
  'toddler-hello': ['adbee1db-2df7-4a11-b53e-8523b52401f5', '2fe7d519-0ce8-4931-ac5b-6eb3ffca93f4'],
  'toddler-red': ['ead408fb-3841-43d9-9e24-ecdca98c471b', '69a01b78-612c-43de-a344-7721db91a169'],
  'toddler-blue': ['4c500689-feb6-4550-86b7-34f760e2e573', '32e77944-6d87-4d39-a8a0-515288be1cb8'],
  'toddler-yellow': ['c8637f49-a8c0-4e18-b9b5-393f234264d0', '66f8545e-a600-481a-a609-8e49d3421a45'],
  'toddler-bye': ['aa290d87-d080-419f-9e2c-aa812eb898ec', '5906faee-1359-41e3-9309-401ccc3c85b2'],
  'prek-parade': ['b69d95f3-1825-4d25-a994-afb874a8b90a', '016308f4-fb3e-43a1-b4b0-7d9073ef029d'],
  'prek-sides': ['9b0f583e-00d5-486c-bc99-53836b98fef7', '664c87dd-54e9-4edf-870a-608933cfed8f'],
  'prek-bye': ['49190df7-19bd-4126-a6bf-843fc1c59a13', '811ff258-1d09-4946-b581-1c60d74e87dc'],
  'prek-same-start': ['0e2e95ea-f807-4547-b759-480ae40332cb', 'ec7a98d1-8319-4cf9-b789-87601904ee72'],
  'prek-sharing': ['db1698d0-79e4-4303-afbc-191e9be1f90d', '68e4dfa2-dfab-45a4-bfbd-e43fb8d082c1'],
  'prek-kind-words': ['4ede7161-4f50-4673-a9cd-79613296e439', '304e3c3f-e37f-4546-8897-434b857a1e9c'],
  'k2-hello': ['1231f9ab-2a50-4de3-a97d-552aa2d12b19', '78169902-8252-4553-88f6-25bd1a6f152f'],
  'k2-count-on': ['ba7ecc3f-8604-4a15-b185-7b6acc0dcb92', '0ec04cae-aeda-4c58-a0a1-f7a2151ce103'],
  'k2-bye': ['eef07adb-7f6c-4ca9-a186-f4af4f4751f1', '7146b6cf-1a0c-4cc2-b8c4-e75fe1483a25'],
  'k2-at-family': ['0689d491-4a33-4291-a9cf-6042ef1c7d8e', '15ab53a0-527c-46d8-accb-843be0eb11e3'],
  'k2-calm': ['f0ac002a-679e-4146-b0f6-b02f83c774df', 'c3954a43-a10b-416c-ba1b-7819ecd1240f'],
  'night-lullaby': ['7f6154f3-334d-45d4-9bbb-8a4aba5ccd75', '55d6513c-2d8e-4ce6-a881-9209fcf0980b'],
  'night-stars': ['966183d9-35ea-4a1e-ae5f-d957c1309342', 'a034f03f-571e-4a9b-a28c-97a046995d5e'],
};

/** ElevenLabs instrumental beds (made through Magnific), for time with no lyrics */
export const BEDS = {
  play: 'WDJfPIbcXe',
  toddler: 'rgt3v9Nxtc',
  thinking: '79FcbYRJAL',
  bedtime: '79Fcbc2JAL',
} as const;

/** a take is usable once its file is saved and its words are timed */
export function pickTake(song: string, random: () => number = Math.random): { clip: string; file: string } | null {
  const takes = (SONG_TAKES[song] ?? []).map((clip, i) => ({ clip, file: `/kids/songs/${song}.${i + 1}.mp3` })).filter((t) => t.clip in SONG_TIMINGS);
  return takes[Math.min(takes.length - 1, Math.floor(random() * takes.length))] ?? null;
}
