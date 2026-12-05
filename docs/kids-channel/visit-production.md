# Visit pieces: what has been made

2026-12-04. The voice lines and songs are wired into the visits. Nothing here has been approved by ear in this record.

## Voices (Seed Audio, Magnific)

Open a recording at `https://www.magnific.com/app/creation/<id>`.

| Character | Recordings | Credits |
|---|---|---|
| Tutto | UPuE3fQwny, YM7wBwcWeC, SyECiCgUb8, SyECiuOUb8, MB94vVODCm | 3,852 |
| Chora | iGxrTi73uK, iGxrVRJ3uK, mEnzKaBhJQ | 2,151 |
| Reello | huYnxSzvqL, huYnxUnvqL | 1,746 |

169 lines, 7,749 credits. Prompts: `visit-voice-prompts.md`.

Suno uploads used for word timings (`https://suno.com/song/<id>`): Tutto a0175737-d016-404f-adda-bd3b3b37488e,
Chora 8ffddc74-371e-4e50-9cf8-5964bde40568, Reello c05514c9-f458-4d50-ae11-faf2311319fd.

Working files (temporary): `D:\plajah-tmp\kids\visit`.

## Songs (Suno, two takes each)

Prompts and lyrics: `visit-song-prompts.md`. Chosen takes are listed below.

| Song | Take A | Take B |
|---|---|---|
| visit-t-hello | https://suno.com/song/49c327e2-da1c-4760-b538-66b0ea37b330 | https://suno.com/song/0deac420-359c-4827-ab86-af9e38151b7e |
| visit-t-move | https://suno.com/song/27bbc3d0-8f5d-4d87-b2db-bea18dd01a03 | https://suno.com/song/981446ba-6260-4608-af00-c51876f8a3d1 |
| visit-t-pretend | https://suno.com/song/21318b5d-aa75-498c-a4d8-c94178665696 | https://suno.com/song/1c824ddf-9176-4f46-9444-add26c4e1719 |
| visit-t-calm | https://suno.com/song/a8e4cba7-3264-4f74-90e9-0a8ccae86339 | https://suno.com/song/12d2da00-6232-4272-a91e-94ffbb21245b |
| visit-t-bye | https://suno.com/song/d6183357-103d-4ecd-bfd7-0f7ff95fed8c | https://suno.com/song/2f7fd509-4446-475d-9abf-c2bbbaf4bebf |
| visit-p-hello | https://suno.com/song/7c8ffba9-602d-4ca1-a821-166dfa36a4e1 | https://suno.com/song/0b144401-a213-447b-a554-13c29e1626cf |
| visit-p-move | https://suno.com/song/6df28f18-f049-44f7-8c9c-fbb4affd3910 | https://suno.com/song/2ea01e3d-eb75-40b2-8c19-80fa9f4192ed |
| visit-p-shadows | https://suno.com/song/25f32bb4-dca9-4fa1-a5c6-36b4b3eaa3c7 | https://suno.com/song/f4020cdd-e2df-4f2f-95ff-d7949bdae786 |
| visit-p-stopgo | https://suno.com/song/6431248e-eb53-404b-befe-c8f32ba25a4f | https://suno.com/song/3548486d-cb2e-4ad8-b9b5-b5f211aa2a12 |
| visit-p-bye | https://suno.com/song/add3d3bc-1edd-4620-8011-d32ca17cc20f | https://suno.com/song/8d0b46b5-ad6d-4fc8-a042-427dd8c1c9d2 |
| visit-k-hello | https://suno.com/song/d01e64a7-3d46-4836-9af3-c5d1a8f6eec1 | https://suno.com/song/c35e41c7-0d20-4045-864c-ec659b446dbc |
| visit-k-move | https://suno.com/song/ae8844d0-b5f4-4e08-a74f-758fc0bfdb7a | https://suno.com/song/a1e9a1cf-bbe9-434f-a69f-132dec983339 |
| visit-k-bye | https://suno.com/song/f32e7a9c-c83e-4c61-95a9-280e2fb9192a | https://suno.com/song/2bc394f7-0528-4ad7-b81e-3d19fe3f0771 |

## Cut lines

All 169 lines are cut from Suno word timings into `D:\plajah-tmp\kids\visit\cut` (temporary), with `manifest.json`.
Suno's transcripts of the recordings follow the scripts; names come back as "Tuto", "Cora", "Relo". Not checked by ear.

The lines are in Plajah storage (`kids/voice/v1/visit-*.mp3`), listed in `services/kids/voiceLinesVisits.ts`, and
play in the visits. All load in the kids lab and fit their beats. Not tried in Live TV+.

Listen for:
- `visit-reello-2-14` "A cat, a bat, a hat.": Reello said "a bat" twice; the repeat was cut out.
- `visit-tutto-2-08` "Breathe in. Breathe out.": long, probably the slow breathing itself.

## Chosen takes

Chosen 2026-12-04 from Suno's own listening transcripts (not by ear): t-hello A, t-move A, t-pretend B, t-calm A,
t-bye A, p-hello A, p-move A, p-shadows B, p-stopgo B, p-bye A, k-hello B, k-move B, k-bye A. 13 download credits.
Files: `public/kids/songs/visit-*.mp3`; timings in `services/kids/songTimings.ts`.

Known:
- `visit-p-move` sings "farm" for "farms" (both takes do).
- Visit songs stop 3.5 s after the last word and fade over the final 1.5 s (set in `songTimings.ts`; the files are whole).
- `visit-t-hello` has a 10 s intro before singing starts.
- A shorter reprise beat replays the whole recording.
