# Plajah Devices — Roadmap Note

**Status:** Parked. Scoped Dec 2026, not built.
**Target:** Late 2027 – 2028 roadmap.
**Full scope:** [`plajah-devices-scope.html`](./plajah-devices-scope.html) (also published as a private artifact: https://claude.ai/artifact/SoEwFizbJMmdymUyEFk8d5)

## What it is
Device management and remote help for Plajah Business, Elevate (orgs) and Academia customers. It is aimed at small businesses and orgs with no IT staff. Plajah manages its own surfaces (kiosks, POS, signage, check-in, AV booth, classroom devices) and integrates with Intune, Google Admin, Jamf and Android Enterprise for OS-level control instead of becoming a full MDM.

## Two experiences, one engine
- **Screens (Easy):** QR pairing, role templates, one dashboard, four actions (Restart, Change what's showing, Lock, Get help), self-healing, plain alerts, consent-first View screen.
- **Device Studio (Advanced):** bulk enrollment, policies, groups and sites, automation rules, take control and unattended kiosk access, staged updates, granular roles, integrations, Compliance pack.

## Differentiators
Devices that know the business's content, "Ask Plajah" troubleshooting, Plajah or local partners as the IT person, impact-aware alerts, run-of-show mode, shared role recipes, visible trust and consent.

## Existing code to build on when revisited
- `components/KioskMode.tsx`, `components/StoreKioskMode.tsx`
- `components/elevate/chms/AttendanceKiosk.tsx`
- `components/DisplayModeLauncher.tsx` (signage)
- `hooks/useRtcSession.ts` (WebRTC screen share)
- Native shells: `windows/`, `windows-native/`, `android/`, `tizen/`, `roku/`

## Before building
Re-check platform limits (especially iOS supervision), student privacy law (FERPA, COPPA, state laws), and the security review for remote access.
