# Museion front page, projects, live data and public proof

Companion to `MUSEION_RESEARCH_INTEGRITY.md` (Integrity Desk and Peer Review).

## What it is

- **Front page** (`components/museion/home/`): rotating pioneers with their writings, a studio for each of the 16 fields, a question that crosses fields, the museum, and ways to take part.
- **Research** (`components/museion/workspace/`): projects with a plan, tasks, lab log, live data, figures, team and record. Also requests for help, and a profile of what you offer.
- **Writings** (`data/museion/pioneerWritings.ts`): Project Gutenberg books open in the Lorea reader. Internet Archive scans open in a viewer.

## Rules that must not change

- The plan can be fixed before any data arrives. Changing it later adds a version and never replaces one.
- The server sets the time a batch arrived. Late readings are counted and shown.
- A figure keeps its recipe and its batch range, so anyone who can see the project can make it again.
- An instrument key is shown once. Only its hash is stored.
- Only fingerprints leave Plajah for the public timestamp. Never names, readings or titles.
- The record proves when something was recorded and that it has not changed. It does not prove the work is right. Keep that sentence on the screen.
- Pioneer books use the id `museion-<gutenberg id>`. With `gutenberg-<id>`, the reader falls back to a Jane Austen theme, quotes included.

## Public proof (`services/ledger/publicProof.ts`)

Record hashes queue, close into a Merkle tree about once an hour, and the root goes to the free OpenTimestamps calendars, which put it in Bitcoin. No token, wallet or fee per record. Any ledger can join by adding `queue(hash)` to its own commit. Only Museion does so today.

Outside production `noCalendars` is used, so labs and tests never write to the public record.

## Sending data from an instrument

`POST /api/museion/ingest/<source id>` with the header `X-Museion-Key`. The project page shows the exact command for each source. Public feeds: USGS river gauges and NOAA coast stations.

## Bringing in a project from OSF

OSF Projects become read-only on 19 February 2027. `services/museion/osf.ts` reads one in the browser; `components/museion/workspace/ImportOsf.tsx` shows it.

- **OSF refuses web pages that have no key.** Public projects are read through `routes/museionOsf.ts`, which accepts a short list of OSF addresses and nothing else. With the person's own key, the browser talks to OSF directly and the key never reaches Plajah.
- **OSF allows about 100 requests an hour without a key, for our whole server.** Set `OSF_TOKEN` (from an OSF account that owns nothing) to raise it. Without it, one keyless import stops at 60 requests and asks for a key.
- The full copy is stored in pieces (`museionImports`), each fingerprinted in the project's record. Only the team can read it. Outsiders see the people OSF put in the citation.
- For a public project, the server asks OSF itself for the title and people, so a browser cannot leave someone out.
- OSF's dates are always shown as OSF's. An OSF registration is never shown as a plan fixed here.
- Not tried yet: a private project or a very large one with a real key, and copying files into a real Plajah Drive.

## Research home, notebook, writing and sharing

- The address is `/?view=museion`. **`?view=research` is an older admin page**, so don't use it. `services/museion/open.ts` opens a project, tab, invite or reviewer link, and brings people back to their project from Tutto, Plan and the studios.
- **Notebook** (`Notebook.tsx`): a signature is the fingerprint of the page's words only. Pictures and layout are not covered.
- **Write** (`Write.tsx`): one reference list per project. The picture check runs in a worker and misses copies that were resized or tilted.
- **Share** (`Share.tsx`, `ReviewerView.tsx`): the reviewer secret sits after `#`, so it is not sent when the page loads. Only its hash is stored. Known names, emails and ORCID iDs are hidden; free text can still identify someone.
- **Zenodo** (`services/museion/zenodo.ts`): makes a draft only. The key goes from the browser to Zenodo and is not kept.
- **Prism** (`services/museion/{prism,tex,refs,zipRead}.ts`): reads the archive on the device. Not tried on a real OpenAI export.
- **Statistics** (`services/stats/`): expected answers in `tests/fixtures/stats-r.json` came from R.
- Chat, calls and shared documents need real accounts, so the lab only shows the sign-in message.

## Tools for a subject in Tutto

- The sets, their tools and the guess live in `services/tela/toolSets.ts`. The row, the full list and the windows are in `components/tela/tools/`.
- Calm first. The row shows one set at a time and never cuts a tool in half. The rest is under More.
- The guess runs on the device and says why. It only shows a set by itself when it is sure and the person has used that set before.
- Citations are text runs that carry their source keys, so numbers and the list can be redone at any time (`services/tela/citations.ts`).
- A reviewer match gives reasons in words, never a score, and leaves out co-authors and project teammates.

## Run it

Lab: `museion-lab` in `.claude/launch.json`, then `http://127.0.0.1:3421/museion-lab.html#hub`. Its data is in memory.
Tests: `npx tsx --test tests/museionProjects.test.ts`, `npx tsx --test tests/museionOsf.test.ts`, the same for `museionLab`, `museionOut`, `museionImageCheck`, `museionPrism`, `stats` and `statsGuide`, and `npx tsx --test tests/museionIntegrity.test.ts`.

Compute, the formula library and the simulations are described in `COMPUTE.md`.

## Not built

- What is still missing against each rival is listed at the top of `docs/museion/RIVALS_PLAN.md`.
- Building your own exhibits, and scheduled events.
- Writers' and athletes' records are not connected to the public proof.
