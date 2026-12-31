# Live Callers for Stage and TV Studio

Built 2026-12-30 on the shared LiveKit SFU (`services/meetings/livekitServer.ts`) and production feed catalog (`services/productionFeeds.ts`).

## How it works

1. **Production side (`CallerDesk`)**: Inside both **Stage** (`AmboTabbedLibrary` → **Live Inputs** tab) and the **Video Switcher** (`TVStudio` → **Live Inputs** tab), a producer picks one of the pages they run (their own profile, an organization they can manage, or a club they admin) and joins the call room.
2. **Open the line**: Pressing **Open the line** publishes `callerLines/{kind}_{id}` via `POST /api/caller-line/:kind/:id/open` with a 30 s heartbeat (auto-closes after 90 s if abandoned).
3. **Caller discovery (`CallInButton`)**: Visitor headers on user profiles (`UserProfileView`), organizations (`ElevateGateway`), and clubs (`ClubDetailView`) poll `GET /api/caller-line/:kind/:id` and show **Call in live** only while the line is open.
4. **Cue / Take paradigm**: Every caller becomes a `caller` feed in `productionFeeds.ts` (with an automatic name card when voice-only).
   - **Off-air / Cued**: Callers are visible in tiles and Preview, but their audio is **strictly silent** on Program (double-gated by `DeskRules` in `callerRoom.ts` and by `StageCallers` / `TVStudioEngine.onlyOnAir`).
   - **Take**: Putting a caller on Program (or turning on **Voice on air** for a phone-style guest) opens their audio and marks them `ON AIR`.
   - **Mix-minus return**: Both Stage (`amboAudio.callerReturnTrack()`) and TV Studio (`TVStudioEngine.callerReturnTrack()`) send program audio **without** callers back as the `show` track so callers hear the show without echo.
5. **Private chat & SFU-enforced Solo**:
   - Written chat between producers and callers (broadcast or to one caller) stays strictly off-air.
   - **Talk to all callers** sends the producer's mic to callers only (never Program).
   - **Solo** opens a 1:1 private audio talk with one off-air caller. LiveKit `setTrackSubscriptionPermissions` enforces on the SFU that only that producer and caller receive each other's tracks, and `DeskRules` ensures Solo and On-Air never overlap (taking a caller live immediately ends Solo; live callers cannot be pulled into Solo).

## Safety & access rules

- Server-signed LiveKit tokens write `{ role: 'producer' | 'caller', uid }` into JWT metadata; clients trust only signed metadata.
- Only page owners/org managers/club admins can open, close, join as producer, or remove callers.
- Child accounts (`isChild` / `accountType === 'CHILD'`), users without a profile, blocked users, and callers removed within the last 24 hours are refused at `/call`.
- Group chat feeds (`chat:*:group`) in `TVStudioEngine` also start muted so untaken calls never leak to Program.

## Code map

| Piece | File |
|---|---|
| HTTP API `/api/caller-line` | `routes/callerLine.ts` (mounted in `server.ts`) |
| Pure state machine (Program / Voice / Solo rules) | `services/callers/desk.ts` |
| Producer LiveKit room, SFU permissions, mix-minus & feeds | `services/callers/callerRoom.ts` |
| Caller LiveKit client & SFU permissions | `services/callers/callerClient.ts` |
| Stage audio follow-Program bridge | `services/ambo/callerAudio.ts`, `services/ambo/amboAudioEngine.ts` |
| Switcher follow-Program & mix-minus return | `services/tvStudioEngine.ts`, `components/TVStudio.tsx` |
| Producer desk UI (Stage + Switcher Live Inputs tab) | `components/callers/CallerDesk.tsx` |
| Visitor Call-in button & modal | `components/callers/CallIn.tsx` |
| Page entry points | `components/UserProfileView.tsx`, `components/elevate/ElevateGateway.tsx`, `components/ClubDetailView.tsx` |
| Unit tests | `tests/callerLine.test.ts` |
