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
  'visit-t-hello': ['49c327e2-da1c-4760-b538-66b0ea37b330', '0deac420-359c-4827-ab86-af9e38151b7e'],
  'visit-t-move': ['27bbc3d0-8f5d-4d87-b2db-bea18dd01a03', '981446ba-6260-4608-af00-c51876f8a3d1'],
  'visit-t-pretend': ['21318b5d-aa75-498c-a4d8-c94178665696', '1c824ddf-9176-4f46-9444-add26c4e1719'],
  'visit-t-calm': ['a8e4cba7-3264-4f74-90e9-0a8ccae86339', '12d2da00-6232-4272-a91e-94ffbb21245b'],
  'visit-t-bye': ['d6183357-103d-4ecd-bfd7-0f7ff95fed8c', '2f7fd509-4446-475d-9abf-c2bbbaf4bebf'],
  'visit-p-hello': ['7c8ffba9-602d-4ca1-a821-166dfa36a4e1', '0b144401-a213-447b-a554-13c29e1626cf'],
  'visit-p-move': ['6df28f18-f049-44f7-8c9c-fbb4affd3910', '2ea01e3d-eb75-40b2-8c19-80fa9f4192ed'],
  'visit-p-shadows': ['25f32bb4-dca9-4fa1-a5c6-36b4b3eaa3c7', 'f4020cdd-e2df-4f2f-95ff-d7949bdae786'],
  'visit-p-stopgo': ['6431248e-eb53-404b-befe-c8f32ba25a4f', '3548486d-cb2e-4ad8-b9b5-b5f211aa2a12'],
  'visit-p-bye': ['add3d3bc-1edd-4620-8011-d32ca17cc20f', '8d0b46b5-ad6d-4fc8-a042-427dd8c1c9d2'],
  'visit-k-hello': ['d01e64a7-3d46-4836-9af3-c5d1a8f6eec1', 'c35e41c7-0d20-4045-864c-ec659b446dbc'],
  'visit-k-move': ['ae8844d0-b5f4-4e08-a74f-758fc0bfdb7a', 'a1e9a1cf-bbe9-434f-a69f-132dec983339'],
  'visit-k-bye': ['f32e7a9c-c83e-4c61-95a9-280e2fb9192a', '2bc394f7-0528-4ad7-b81e-3d19fe3f0771'],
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
