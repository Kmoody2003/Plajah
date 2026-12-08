# Firestore Rules Architecture & Permanent Deployment Solution

## Why Firestore Rules Used to Block Production Deploys

Firebase enforces **three** independent caps per Firestore database:
1. **Source limit**: `256 KiB` raw text uploaded to `POST /rulesets`.
2. **Compiled executable limit**: `256,000` compiled bytes at release time (`PATCH /releases/cloud.firestore/<db>`). When exceeded, `firebase-tools` reports a misleading `HTTP 409 Requested entity already exists`.
3. **Per-scope function complexity limit**: roughly `~500` functions declared inside a single lexical scope (`match /databases/{database}/documents`), which fails with `HTTP 400 Ruleset is too complex to compile`.

Additionally, `firebase-tools deploy --only firestore` coupled all databases + composite indexes into one brittle step and failed with `409` on retries after a transient `503` even when the release had already landed.

## The Permanent Fix (3 Layers)

### 1. Next-Gen Semantically Verified Rule Compaction (`scripts/compactRules.mjs`)
The readable source files (`firestore.rules`, `firestore.ops.rules`) stay clean and untouched. Every build generates `.min` artifacts via `scripts/minifyRules.mjs` + `scripts/compactRules.mjs`:
- **Match tree folding**: prunes dead pure-deny leaf blocks (`allow ...: if false` where no outer recursive wildcard allows anything), nests duplicate top-level subcollection matches (e.g. `/users/{uid}/*`, `/albums/{id}/*`, `/organizations/{id}/*`) into their parent block, and collapses identical sibling leaf collections into one wildcard match guarded by `col in [...]`.
- **AST idiom helpers**: collapses ~1,700+ repeated map/field/type checks (`resource.data.k == uid/val`, `request.resource.data.k == resource.data.k`, `affectedKeys().hasOnly/hasAny`, `.get(k, v)`, optional/required field type & length checks) into ~25 pure parameterized helpers.
- **Scope splitting & sinking**: sinks single-match source functions inside the match block that uses them, and lifts generated pure helpers (no `database` / DB-dependent calls) into `service cloud.firestore` scope — eliminating the ~500 functions-per-scope compiler wall.
- **Method collapsing & dense naming**: collapses `create, update, delete` → `write` and `get, list` → `read`, assigns dense 1–2 char function names (`[a-zA-Z]`), and lexically reuses 1-char scoped names for wildcards and parameters.
- **Hard mathematical guard**: `expandRules()` + `allowSet()` re-expands every compacted build and refuses to write `.min` unless every `(canonicalPath, atomicMethod, canonicalCondition)` grant matches the source identically.

Measured impact on `plajah-prod` (2026-12-07):
- Compiled executable size: `248,209 / 256,000` (`97.0%`, `7,791` bytes free) → **`209,209 / 256,000` (`81.7%`, `46,791` bytes free — 6× headroom)**.
- `plajah-ops`: `105,554` → **`94,654 / 256,000` (`37.0%`, `161,346` bytes free)**.
- Firebase compile time: `~18.8s` → **`~6.4s`**.

### 2. Bulletproof Direct REST Deployer & Exact Headroom Probe (`scripts/deployRules.mjs`, `scripts/probeRuleset.mjs`, `scripts/verifyLiveRules.mjs`)
- `npm run rules:check`: builds all `.min` files, runs grant-for-grant verification, cleans up orphaned `zzprobe-*` releases, and probes **exact compiled bytes, % used, and bytes remaining** for every Firestore database declared in `firebase.json` (warning above `88%`).
- `npm run rules:deploy`: deploys Storage and every Firestore database independently via Firebase Rules REST API (`POST /rulesets` + `PATCH /releases/...`) with exponential 503 backoff, idempotent skip if unchanged, live read-back recovery after 503/409, and byte-for-byte read-back proof.
- GitHub Actions (`deploy_rules` in `.github/workflows/firebase-hosting-deploy.yml`) runs Storage rules, Firestore rules (`deployRules.mjs`), `testOpsRules.mjs`, `verifyLiveRules.mjs --all`, and `firebase-tools deploy --only firestore:indexes` as decoupled steps.

### 3. Unlimited Multi-Database Scaling (`services/opsCollections.ts`)
Firebase allows up to **100 Firestore databases per project**, each with its own independent `256,000`-byte ruleset:
- **New collections that do not need `get()` on `users`/`posts`/`chat_rooms` should go in `plajah-ops` (`firestore.ops.rules` + `OPS_COLLECTIONS` in `services/opsCollections.ts`)**, which has >160 KB of free compiled headroom.
- **Server-only collections** (accessed only via `server.ts` / `firebaseAdminRest.ts`) need **no** `match` block in `firestore.rules` at all — Firestore denies unmatched paths by default.
- If `plajah-ops` ever approaches `88%`, add a 3rd database (e.g. `plajah-studio`) in GCP, add one entry to `firebase.json`, and register its collections in `EXTRA_DATABASE_COLLECTIONS` inside `services/opsCollections.ts` — client `dbFor()`, server `dbIdFor()`, `opsMirror.ts`, `migrateOpsCollections.mjs`, `deployRules.mjs`, `probeRuleset.mjs`, `verifyLiveRules.mjs`, and CI all handle it automatically.
