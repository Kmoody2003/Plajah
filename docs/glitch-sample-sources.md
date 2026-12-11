# Glitch / dubstep / DnB sample sources: what we may ship

Checked 2026-12-11. Product rule: audio bundled in the app or on our CDN (preset library users
play and re-export) must be **CC0-1.0, public domain, or our own recordings/renders**. CC-BY and
everything else needs owner sign-off, and "royalty-free for your music" packs cannot ship.
This is research, not legal advice. "Unverified" means the source's own page could not be fetched.

## 1. Summary

**SAFE (whole source is CC0/PD, verified on the source page)**
- Kenney.nl audio packs (CC0). Sci-fi, Impact, Digital, Interface/UI sounds: useful glitch FX.
- VSCO 2 Community Edition (Versilian): repo license CC0-1.0. Orchestral + percussion.

**SAFE WITH CONDITIONS (only the CC0/PD files of a mixed source; check every file)**
- Freesound: CC0 files only (filter `license:"Creative Commons 0"`). CC-BY/CC-BY-NC/Sampling+ files: no.
- OpenGameArt: CC0 submissions only; licence is per submission (site pages 403 to our fetcher; per-pack check required).
- Wikimedia Commons: PD/CC0-tagged files only (Commons also hosts CC-BY/CC-BY-SA).
- Free Music Archive: CC0 tracks only (per-track licence; FMA notes PD info is not authoritative).
- NASA audio: US-government works are generally not copyrighted, but no endorsement implication,
  and third-party/marked items excluded. Treat as PD per file after checking the credit line.
- Musical Artifacts: per-artifact licences; only ones marked CC0/public domain (filter unverified).
- Hydrogen drumkits: per-kit `<license>` in drumkit.xml; only CC0 kits. Most are GPL/CC-BY/NC.
- itch.io: only packs whose asset licence reads "Creative Commons Zero v1.0" (e.g. breadmachine
  "Drumbrute Impact samples #1", Bret Bernhoft "Looping Beats"). Many itch packs say "royalty free, no redistribution".
- Internet Archive "public domain": IA does not verify rights. Only usable after we independently
  establish PD (e.g. US recording published before 1923+95-year rule, or a US-gov work).

**NOT BY OUR RULE (permissive but not CC0; needs owner OK + credits)**
- Salamander Grand Piano (CC-BY 3.0), Salamander Drumkit (CC-BY-SA 3.0), DrumGizmo kits
  (e.g. DRSKit CC-BY 4.0), CC-BY files on Freesound/OGA/Commons/FMA.
- Sonatina Symphonic Orchestra: CC Sampling Plus 1.0 (retired licence, has an advertising restriction). Avoid.

**NOT SAFE (licence forbids redistributing the files as a library/product)**
- Sonniss GDC bundles, 99Sounds, Pixabay audio, Zapsplat, freeSFX, BBC Sound Effects (RemArc),
  Bedroom Producers Blog freebies (each pack has its own EULA; typically same clause),
  Splice / Looperman / Cymatics / most "free sample packs", SampleSwap (no licence found; unverified).
- The Amen break and other classic funk/soul breaks: copyrighted recordings (see table). Never ship.

## 2. Per-source tables

Legend: Redist = may we ship the files inside a commercial product/library. All rows checked 2026-12-11.

### SAFE

| Field | Kenney.nl audio | VSCO 2 CE (Versilian) |
|---|---|---|
| URL | https://kenney.nl/assets/category:Audio, https://kenney.nl/support | https://github.com/sgossner/VSCO-2-CE |
| Licence | CC0-1.0. Support page: "all game assets on the asset pages are public domain licensed (CC0)"; pack page (Impact Sounds) shows "CC0 License" | CC0-1.0 (GitHub licence field) |
| Redist | Yes (CC0). "free to use them, even in commercial projects" | Yes (CC0) |
| Attribution | "Attribution is not required"; don't use the Kenney logo | Not required (credit as courtesy) |
| Per-file variation | Check each pack page / bundled License.txt at import | None found |
| Relevance | Sci-fi Sounds, Impact Sounds, Digital Audio, Interface/UI Audio: blips, zaps, impacts for glitch FX; Voiceover packs for vocal chops | Orchestral hits, percussion folders (timpani, toms, bass drum, cymbals), strings for DnB pads/stabs |

### SAFE WITH CONDITIONS (mixed licences)

| Source | URL | Licence model | Redist | Attribution | Per-file variation / how to filter | Relevance |
|---|---|---|---|---|---|---|
| Freesound | https://freesound.org/help/faq/ | Uploader picks CC0, CC-BY or CC-BY-NC; old sounds may be Sampling+. CC0: you "can even sell the sound" | CC0 files only | CC0 none; CC-BY yes (not our rule) | Per sound. Web: licence facet in search. API: `filter=license:"Creative Commons 0"` (values: `Attribution`, `Attribution NonCommercial`, `Creative Commons 0`). ToS/FAQ silent on whether licence changes affect past downloads, so snapshot at download | Huge: breaks played by uploaders, one-shots, foley, field recordings, vocals, synth, glitch |
| OpenGameArt | https://opengameart.org | Per submission: CC0, CC-BY, CC-BY-SA, GPL, OGA-BY | CC0 only | CC0 none | Site returned 403 (unverified directly). CC0 collections exist ("CC0 Sound Effects", "CC0 Sounds Library", "CC0 Chiptune FX"). One pack labelled CC0 adds resale limits; reject any CC0 page with extra restrictions | Chiptune/8-bit FX, impacts, sci-fi |
| Wikimedia Commons | https://commons.wikimedia.org/wiki/Commons:Licensing | Per file; accepts CC0, PD, CC-BY, CC-BY-SA; NC-only "not accepted" | PD/CC0 files only | CC0/PD none | Per file copyright tag on description page; PD must hold in US and source country | Field recordings, historic PD recordings, spoken word |
| Free Music Archive | https://freemusicarchive.org/License_Guide | Per track: six CC licences + CC0; CC0 "can only be applied by the right's holder" | CC0 tracks only | CC0 none | Per track; PD info flagged non-authoritative | Full tracks; stems for chopping rare |
| NASA | https://www.nasa.gov/nasa-brand-center/images-and-media/ | Media "generally are not subject to copyright in the United States" | Yes for NASA-made audio | Credit NASA requested | Exclude items marked with a third-party copyright holder; must not imply NASA endorsement; identifiable astronaut voices: avoid commercial-use likeness issues | Launch rumble, radio chatter, sonifications: great glitch/FX texture |
| Musical Artifacts | https://musical-artifacts.com | Per artifact (CC-BY, CC-BY-SA, PD, etc.) | CC0/PD only | per artifact | Site 403 to fetcher; licence filter unverified | Soundfonts, SFZ, drum kits |
| Hydrogen drumkits | https://hydrogen-music.org/documentation/manual/manual_en_chunked/ch20.html | Per kit (`<license>` in drumkit.xml). Manual: most are GPL; also CC-BY-NC, CC-BY-SA | CC0 kits only | per kit | Manual: if licence missing, "do not assume" it is open; Debian found "undefined license" kits derived from non-free libraries | Acoustic + electronic kits |
| itch.io asset packs | https://itch.io/game-assets/tag-drums | Per pack | Only packs with "Creative Commons Zero v1.0 Universal" licence | none for CC0 | Read each pack's licence field and description; ignore "royalty free" wording | Analog drum one-shots, loops |
| Internet Archive | https://help.archive.org/help/rights/ | Uploader-supplied; IA "does not make guarantees as to the copyright status" | Only after our own PD determination | n/a | Treat IA labels as hints only | Pre-1923 78s (US PD since 2022), gov recordings |

### NOT BY OUR RULE (needs owner OK)

| Source | URL | Licence | Redist | Attribution | Relevance |
|---|---|---|---|---|---|
| Salamander Grand Piano | https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html | "Creative Commons Attribution 3.0" | Yes with credit | Required | Piano stabs |
| Salamander Drumkit | https://github.com/endolith/Salamander-Drumkit | CC-BY-SA 3.0 (per repo/sfzinstruments; author site not fetched) | Share-alike applies to derived sample libraries, so our library would inherit SA | Required | Acoustic kit for breaks |
| DrumGizmo kits | https://drumgizmo.org/wiki/doku.php?id=kits:drskit | DRSKit: "Creative Commons Attribution 4.0 International License"; other kits per page (unverified) | Yes with credit | Required, incl. performer credit | Multi-mic acoustic kits |
| Sonatina Symphonic Orchestra | https://sfzinstruments.github.io/orchestra/sso | "CC Sampling Plus 1.0" (retired by CC) | Unclear, avoid | Required | Orchestral |

### NOT SAFE (licence blocks shipping the files)

| Source | URL | Key clause (quoted) | Notes |
|---|---|---|---|
| Sonniss GDC bundle | https://sonniss.com/gdc-bundle-license/ | "may not distribute, publish, sub-license or otherwise supply the sound effects as sound effects" | Explicitly includes "sample pack, asset pack"; re-designed sounds stay licensed material |
| 99Sounds | https://99sounds.org/license/ | "do not have the right to sell or redistribute (even for free) the audio files" | Also bans noise/sleep apps |
| Pixabay audio | https://pixabay.com/service/terms/ | No "Standalone" distribution; no use to "replicate a similar or competing service" | Bulk copying also barred |
| Zapsplat | https://www.zapsplat.com/license-agreement | Bars redistribution "in any form (e.g., sound libraries, file sharing, apps" | Page 403 to fetcher; clause via search snippet of official page. Free tier needs credit. Its CC0-tagged items: Zapsplat site terms still apply, avoid |
| freeSFX | https://www.freesfx.co.uk/Page/4/End-User-License-Agreement | Sounds "are not to be distributed as 'standalone' Sounds" | Credit mandatory |
| BBC Sound Effects (RemArc) | https://sound-effects.bbcrewind.co.uk/licensing | Personal, educational or research use only (secondary sources) | Licence page not fetchable: unverified, but commercial use needs paid licence |
| Bedroom Producers Blog | https://bedroomproducersblog.com/free-samples/ | No licence on hub page; each pack has its own EULA | Unverified per pack; treat as not safe |
| SampleSwap | https://sampleswap.org/ | No sample licence found; site notes some items "copyrighted" | Unverified; not safe |
| Splice / Looperman / Cymatics freebies | vendor sites | Standard "royalty-free in your music, no redistribution as samples" | Not fetched individually; not safe by default |
| Amen break / classic breaks | https://en.wikipedia.org/wiki/Amen_break, https://www.copyright.gov/music-modernization/pre1972-soundrecordings/ | Composition owned by Richard L. Spencer (d. 2020, estate); the 1969 recording is protected federally under the 2018 Classics Protection and Access Act until 2067 for 1957-1972 recordings | Older articles claiming pre-1972 recordings lack federal protection are out of date. Same for Funky Drummer, Think, Apache, etc. Re-played/re-programmed patterns are the safe route (rhythm itself is generally not protected, recordings are) |

## 3. Recommendation

1. **Render our own first.** Everything a glitch/dubstep/DnB library needs can come from our engines,
   which we own outright and can regenerate at any rate/bit depth:
   - Drums and breaks: MEKA recorded kits, played as new break patterns (our own "amen-style" grooves
     programmed and re-recorded, never sliced from records).
   - Bass: BAJO (reese, wobble, neuro, sub) and VOLTA (leads, stabs, FM growls).
   - Vocals: VOX voice engine for chops, formant shouts, choirs.
   - Glitch/FX: KLASMA itself (stutters, bit-crush, granular smears rendered to one-shots).
2. **Third-party only where we cannot render it**: real foley, field recordings, space/radio
   textures, acoustic room tones. Pull from Kenney, Freesound CC0, NASA, Commons PD, VSCO 2 CE.
3. **Do not ship CC-BY** without an explicit owner decision; if approved, it needs a credits screen
   and per-file attribution, and CC-BY-SA (Salamander Drumkit) would make our library share-alike.
4. **Never ship** anything from the NOT SAFE list, including "transformed" versions (Sonniss says
   re-designed sounds remain licensed material).

## 4. Per-file licence manifest

Every third-party audio file that ships gets one entry in `audio-licenses.json` (one manifest per
library, checked into the repo next to the audio). Own renders get an entry too, with
`license_id: "LicenseRef-Plajah-Owned"` and `source_name` = engine name, so the check covers every file.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Plajah shipped audio licence manifest",
  "type": "object",
  "required": ["version", "entries"],
  "properties": {
    "version": { "const": 1 },
    "entries": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["path", "sha256", "source_name", "source_url", "license_id",
                     "license_url", "license_text_sha256", "retrieved_at", "retrieved_by",
                     "evidence", "modifications"],
        "properties": {
          "path":               { "type": "string", "description": "Path of the shipped file, relative to library root" },
          "sha256":             { "type": "string", "pattern": "^[a-f0-9]{64}$", "description": "Hash of the shipped (post-processing) file" },
          "original_sha256":    { "type": "string", "pattern": "^[a-f0-9]{64}$", "description": "Hash of the file as downloaded" },
          "source_name":        { "type": "string", "examples": ["Freesound", "Kenney", "NASA", "MEKA"] },
          "source_url":         { "type": "string", "format": "uri", "description": "Page of the specific item" },
          "original_file_id":   { "type": "string", "description": "e.g. Freesound sound id, Commons file title" },
          "author":             { "type": "string" },
          "license_id":         { "type": "string", "description": "SPDX id or LicenseRef-*", "examples": ["CC0-1.0", "PDDL-1.0", "LicenseRef-US-Gov-PD", "LicenseRef-Plajah-Owned"] },
          "license_url":        { "type": "string", "format": "uri" },
          "license_text_sha256":{ "type": "string", "pattern": "^[a-f0-9]{64}$", "description": "Hash of the stored licence text snapshot" },
          "license_as_of":      { "type": "string", "format": "date-time", "description": "Licence shown at download time (kept even if author changes it later)" },
          "retrieved_at":       { "type": "string", "format": "date-time" },
          "retrieved_by":       { "type": "string", "description": "Person or tool id" },
          "evidence": {
            "type": "object",
            "required": ["page_snapshot"],
            "properties": {
              "page_snapshot":  { "type": "string", "description": "Repo path of saved HTML/PDF/screenshot of the item page showing the licence" },
              "api_response":   { "type": "string", "description": "Repo path of saved API JSON (e.g. Freesound sound instance)" },
              "archive_url":    { "type": "string", "format": "uri", "description": "Optional web.archive.org capture" }
            }
          },
          "modifications":      { "type": "array", "items": { "type": "string" }, "examples": [["trimmed", "normalized -1 dBFS", "resampled 48k"]] },
          "notes":              { "type": "string" }
        }
      }
    }
  }
}
```

**Rules**
1. **Allow-list.** CI refuses the build if any shipped audio file (wav/flac/ogg/mp3/opus/aif under the
   library and CDN upload dirs) lacks a manifest entry, or the entry's `license_id` is not in
   `CC0-1.0`, `PDDL-1.0`, `LicenseRef-US-Gov-PD`, `LicenseRef-PD-Expired` (with a written PD
   determination in `notes`), or `LicenseRef-Plajah-Owned`. CC-BY etc. fail unless an owner-signed
   exception file lists the exact `sha256`.
2. **Hash match.** CI recomputes `sha256` of each shipped file and fails on mismatch (catches swaps).
3. **Evidence required.** `evidence.page_snapshot` must exist in the repo; `license_text_sha256`
   must match a stored licence text under `licenses/`.
4. **Verify at import.** The import tool fetches the live licence at download time (Freesound:
   API `license` field; Kenney/itch: pack page), refuses non-allow-listed licences, and records
   `license_as_of`. Freesound authors can change a sound's licence later; that does not undo a CC0
   grant already received, so we keep the download-time licence and evidence, never "refresh" it.
5. **Reject CC0-plus-restrictions.** Any page that says CC0 but adds "no resale/no redistribution"
   is treated as not CC0.
6. **No NASA endorsement / likeness.** NASA entries must have a `notes` line confirming no third-party
   credit on the item and no identifiable astronaut voice used as a featured vocal.
7. **Ship a NOTICE.** Generate `THIRD_PARTY_AUDIO.txt` from the manifest (courtesy credits even for CC0).
