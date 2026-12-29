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

## Run it

Lab: `museion-lab` in `.claude/launch.json`, then `http://127.0.0.1:3421/museion-lab.html#hub`. Its data is in memory.
Tests: `npx tsx --test tests/museionProjects.test.ts` and `npx tsx --test tests/museionIntegrity.test.ts`.

Compute, the formula library and the simulations are described in `COMPUTE.md`.

## Not built

- Building your own exhibits, and scheduled events.
- Writers' and athletes' records are not connected to the public proof.
