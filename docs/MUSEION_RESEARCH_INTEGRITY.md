# Museion research integrity and peer review

Two screens in Museion (`PlajahLabsView`, section "Research you can check").

- **Integrity Desk**: `components/museion/research/IntegrityDesk.tsx`. References, statistics, raw data, sealing a file.
- **Peer Review**: `components/museion/research/PeerReview.tsx`. Submissions, reviews, replications, questions, versions, records.

## Rules that must not change

1. Show evidence, never a verdict. Every data pattern lists honest reasons for it.
2. "Not found" is never "fake", and "could not check" is never "not found".
3. There is no single trust score.
4. An author sees a question first and has 7 days to answer before it is public.
5. An unsigned reviewer is never named. Once unsigned on a paper, their later reviews there stay unsigned.
6. Data tables are checked on the reader's device. Sealing sends the fingerprint, not the file.

## Where things live

| Part | File |
| --- | --- |
| Reference checks (Crossref, DataCite, doi.org; no keys) | `services/museion/refCheck.ts` |
| Statistics (p-values, GRIM) | `services/museion/statCheck.ts` |
| Data patterns | `services/museion/dataCheck.ts`, `dataCheck.worker.ts` |
| Random generator replays (numpy, Python, R) | `services/museion/generators.ts` |
| Linked history | `services/museion/ledger.ts` |
| Shared review rules | `services/museion/review.ts` |
| API, `/api/museion` | `routes/museion.ts` |

Collections: `museionPapers`, `museionCards`, `museionCredits`, `museionSeals`. Only the server reads and writes them, so they have no Firestore rules and clients are denied.

## Limits

- The generator check tries seeds 0 to 1000 and some well-known ones. It misses data that was sorted, filtered or adjusted, and data from other generators.
- Seal times rest on Plajah's own clock and records. No outside party confirms them.
- The list reads the latest 300 papers.
- The reference check confirms that a work exists and matches. It does not check that the work supports the claim.

## Run it

```
npx vite --config museion-lab.vite.config.mjs     # http://127.0.0.1:3421/museion-lab.html (#desk, #hub)
npx tsx --test tests/museionIntegrity.test.ts tests/museionReview.test.ts
npx tsc -p tsconfig.museion.json
```

## Not built

Papers in the social feed, reviewer matching by field, cross-discipline links, Aria summaries of papers, instrument import, long-running studies.
`lib/science/*` is an older, unused layer with no Firestore rules. Do not build on it.
