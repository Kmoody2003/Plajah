# Health Connect and live workout metrics: scope

Date: 2026-12-04. Read-only scoping. No code was changed.

Goal: read heart rate, calories, steps and other metrics during guided exercise, and keep them for that user. Consumers: Vigor (8.8), the Health and Wellness fitness section, and a planned virtual personal trainer (private per-account sessions, adults first, owner-only health records).

How claims are marked:
- **[Doc]** read on an official Google, Android or Samsung page during this scoping.
- **[Search]** seen only in search summaries or third-party sources. Check before relying on it.
- **[Unverified]** from general knowledge or inference. Not checked.

## Short answer

1. Nothing exists yet for Health Connect, Google Fit, HealthKit or heart rate sensors.
2. Health Connect is a store of records that other apps write. It is the right tool for history, post-class summaries and saving workouts. It is not a dependable live sensor feed.
3. Live heart rate needs one of: a Bluetooth LE heart rate sensor (strap, or a watch that broadcasts), or our own Wear OS app using Health Services.
4. Health Connect is on Android mobile devices only, so a TV cannot read it. For TV workouts the phone holds the sensor and sends readings to the TV.
5. Recommended order: private session records, then Bluetooth live heart rate, then Health Connect, then TV relay, then trainer, then Wear OS.

## 1. What is in the repo

### Nothing found for
Health Connect, Google Fit, HealthKit, Wear OS, Health Services, a Capacitor health or BLE plugin, or heart rate over Web Bluetooth. `package.json` lists no such dependency. No `android.permission.health.*`, `BODY_SENSORS`, `ACTIVITY_RECOGNITION` or `BLUETOOTH_*` permission is in the source manifest. There is no Wear module. (Search was over tracked source; generated bundles and course content were set aside.)

### Related things that do exist

| Item | Where | Relevance |
|---|---|---|
| "Connect Fitness Tracker" placeholder, disabled button, "coming soon" text naming Apple Health, Google Fit, Garmin, Fitbit | `components/PlajahHealthFitnessView.tsx` (about line 1040) | The UI slot for this feature. The Google Fit wording is out of date. |
| Workout log | same file, `WorkoutTracker`, key `plajahFitnessLog_<uid>` | **localStorage only**, last 90 days, sets and reps. Not synced. |
| Vigor channel | `services/vigor/`, `components/tv/VigorPlayer.tsx`, `docs/vigor/vigor-channel.md` | Draws classes from the clock. `onAir: false`. "Log a class into the tracker" is listed as not built. |
| Web Bluetooth precedent (weight scale) | `services/scaleClient.ts` | Same pattern would serve heart rate. Its header says it is untested on hardware. |
| `heartRate` fields | `types/clinic.ts`, `services/clinicService.ts`, `components/clinic/*` | Clinical vitals with sample values. Keep fitness data separate from these. |
| `userHealth/{uid}` | `firestore.rules` about line 1743, `services/healthMonitor.ts` | **Name trap.** This is app crash and experience telemetry and **admins can read it**. Do not put body data here. |
| TV pairing and receiver | `services/tv/tvReceiverService.ts`, `components/tv/TvPairClaimView.tsx`, `users/{uid}/event_devices`, `tv_pairings/{code}` | Reusable base for phone-to-TV. |
| Child account model | `isChildAccount()` in `firestore.rules` about line 92; `birthYear` is private | Usable for blocking children. It does not prove someone is an adult. |
| Privacy policy | `public/policies/privacy.html` (effective 2026-10-08) | A text search found **no section on health, fitness or sensor data**. |

Health data rules: none. No health, workout or fitness collection has a rule. Owner-only precedent: `users/{userId}/event_devices` uses `allow read, write: if isOwner(userId)`.

Uncommitted work by others in the tree: `components/PlajahHealthFitnessView.tsx` is modified and `services/health/wgerCredits.ts` is new. Build on top of that, not over it.

### Android project
- Capacitor 8.3, app id `com.plajah.app`, project in `android/`, version code 121.
- minSdk 26, compileSdk and targetSdk 36, AGP 8.13.0, Kotlin 2.1.0, Java 21. This meets the stated `connect-client` 1.1.0+ requirement (compileSdk 36, AGP 8.9.1+). **[Doc]**
- Native Kotlin plugins already exist in `android/app/src/main/kotlin/com/plajah/app/` (camera, audio, speech, files, telecom and more), registered with `registerPlugin(...)` in `MainActivity.kt`. A health plugin follows an established pattern.
- The same APK runs on phones, tablets, Android TV and Fire TV.
- Default build is a **live-site shell** loading `https://plajah.com` (`capacitor.config.ts`). Consequences:
  - Web changes ship without an APK. Native plugin changes need a new APK, so the web code must detect whether the plugin exists.
  - The native bridge is injected into the remote origin. A health plugin would be callable by any script running in that page. This needs a security review: check origin and top frame, require an explicit in-app consent state natively, and confirm that ad scripts and downloaded game bundles cannot reach it. **[Unverified]** how far Capacitor exposes plugins to frames.
- An opt-in native Compose shell (`NativeActivity`) exists. Phase 1 can leave it out.
- An iOS Capacitor app exists. HealthKit would be a separate later plugin.

## 2. Platform facts

### Availability and versions
- Android 14 (API 34) and up: Health Connect is part of the system. **[Doc]**
- Android 13 and lower: the user installs the Health Connect app. The SDK supports API 26+, but the app works only on API 28+. So our API 26 and 27 users cannot use it. **[Doc]**
- Android mobile devices only; Wear OS uses Health Services instead. **[Search]** Android TV and Fire TV: treat as not available. **[Unverified]**
- Google Fit APIs are being wound down, supported to the end of 2026. **[Search]** Do not build on Google Fit.

### Permissions
Each data type has its own permission, all declared in the manifest and granted by the user at runtime; the user can revoke at any time. **[Doc]**

Suggested minimum set:

| Need | Permission (`android.permission.health.` prefix) |
|---|---|
| Heart rate | `READ_HEART_RATE` |
| Calories | `READ_ACTIVE_CALORIES_BURNED`, `READ_TOTAL_CALORIES_BURNED` |
| Steps | `READ_STEPS` |
| Workouts | `READ_EXERCISE`, `WRITE_EXERCISE` |
| Later, only if a feature uses it | `READ_RESTING_HEART_RATE`, `READ_WEIGHT`, `READ_DISTANCE`, `WRITE_HEART_RATE` (to save strap data), `WRITE_ACTIVE_CALORIES_BURNED` |

Leave out unless there is a real feature: blood pressure, glucose, oxygen saturation, sleep, cycle tracking. Play requires minimum scope, and vitals and reproductive data get heavier review. **[Doc]**

Also required in the manifest **[Doc]**:
- An activity handling `androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE` (Android 13 and lower), plus an `activity-alias` for `VIEW_PERMISSION_USAGE` with category `HEALTH_PERMISSIONS` (14+). It shows the same privacy policy as the Play listing.
- `<queries><package android:name="com.google.android.apps.healthdata"/></queries>`.
- Optional onboarding activity for users who connect from inside Health Connect.

### Reading limits
- Foreground reads are normal. Background reads need `READ_HEALTH_DATA_IN_BACKGROUND`, a separate grant, and a feature-availability check. **[Doc]**
- Other apps' data: by default only 30 days before the first grant. Older needs `READ_HEALTH_DATA_HISTORY`. **[Doc]** We do not need it.
- Rate limits exist; use `aggregate()` for totals and for steps to avoid double counting. **[Doc]**
- On-device step counting exists on Android 14 with SDK extension 20+. From June 2026 those steps carry a device-specific package name, so do not filter on `android` alone. **[Doc]**

We should not request background or history access in the first release. Reading when the user reopens the app is enough.

### Can Health Connect give live heart rate during a workout?
**Do not plan on it.**
- It returns records that a source app has already written. How fresh they are depends entirely on that source. **[Doc, for the API shape; the conclusion is our inference]**
- Samsung states that continuous Galaxy Watch heart rate is not sent to the phone immediately, and reaches Health Connect only after the phone app receives it. No delay figure is given. **[Doc, Samsung]**
- The workout guide describes the app that records the workout collecting sensor data itself and writing it in, at most every 15 minutes. **[Doc]**
- I found no official sentence saying "not for real time". Some sources may write often enough to be useful; that needs testing per device. **[Unverified]**

### Ways to get live heart rate

| Route | Works with | Cost to build | Notes |
|---|---|---|---|
| **Bluetooth LE Heart Rate Profile** (service `0x180D`, measurement `0x2A37`) **[Unverified ids]** | Chest straps and arm bands; some watches in broadcast mode | Low to medium | Best first step. About one reading a second on typical sensors. **[Unverified]** |
| **Wear OS app with Health Services** | Wear OS 3+ **[Doc]** | High: new Kotlin watch module, phone link, separate Play review | `ExerciseClient` gives rapid updates during an exercise our app owns; `MeasureClient` is only for short on-screen use, not workout tracking. **[Doc]** |
| Health Connect polling | Whatever writes to it | Low | Summaries, not live. |
| Apple Watch | iOS only | High: watchOS app | Does not act as a standard BLE heart rate sensor to Android. **[Unverified]** |

Watch broadcast support **[Search, community sources]**: Pixel Watch can broadcast on current software (model and setting dependent); Galaxy Watch has no built-in broadcast and needs a third-party watch app; some Garmin watches have a "Broadcast Heart Rate" setting. Test real devices and publish a tested-device list.

Web and app Bluetooth:
- Web Bluetooth is **not available in Android WebView**, so inside our app we need a native route. **[Search]**
- `@capacitor-community/bluetooth-le` has an 8.x line for Capacitor 8 with a heart rate example. **[Search]** A small own plugin is the alternative.
- Chrome on Android and desktop Chrome or Edge support Web Bluetooth; iPhone browsers do not. **[Unverified]** Windows shell (WebView2) support is also unverified.
- Android 12+ needs runtime `BLUETOOTH_SCAN` and `BLUETOOTH_CONNECT`. **[Search]** Android 11 and lower generally need location permission to scan. **[Unverified]**

### Keeping capture running with the screen off
- Android 14+ needs a typed foreground service and a Play Console declaration of the types. **[Doc]**
- `health` type: `FOREGROUND_SERVICE_HEALTH` plus a qualifying permission such as `READ_HEART_RATE` or `ACTIVITY_RECOGNITION`. `connectedDevice` type also fits a Bluetooth sensor (`BLUETOOTH_CONNECT` qualifies); the app already declares its permission for the smart-home hub. **[Doc]**
- Android 16 replaces `BODY_SENSORS` with granular health permissions such as `READ_HEART_RATE`. **[Doc]** We target 36, so use the new names.
- WebView JavaScript may be throttled in the background, so screen-off capture must buffer in native code. **[Unverified]** First release: keep the screen on during class.

### Google Play requirements
- Every app on Play must complete the **Health apps declaration**, including apps declaring no health features. **[Doc]** Ours was probably answered without health features; check and update it. **[Unverified]**
- Health Connect access is declared and justified per data type and reviewed. No review time is stated. **[Doc]** Start early.
- Approved uses include fitness, wellness and coaching. **[Doc]**
- Prohibited: advertising of any kind (including personalised), selling or passing to data brokers, credit, insurance, employment or lending decisions, apps solely targeting children, headless apps, high-risk uses. Sharing with third parties needs explicit informed consent. Human access to data is restricted. **[Doc]**
- Privacy policy: public URL, not a PDF, linked in Console and in the app, covering collection, use, sharing, retention, deletion and security. **[Doc]**
- Apps that are not medical devices need a disclaimer saying so (not a medical device; does not diagnose, treat, cure or prevent) and a reminder to consult a professional. **[Doc]**

What this means for us (our reading, **[Unverified]** as policy interpretation):
- Health data must be walled off from the ad platform, recommendations, analytics events and game telemetry.
- Sending readings to an AI model provider for the trainer is a third-party transfer. Needs its own opt-in, or keep coaching rules on-device or on our server.
- The app has child accounts and kids channels. It is not solely for children, but expect questions. Hide all health features from child accounts and enforce that server-side.
- Outside Play: US state consumer health laws (for example Washington My Health My Data), the FTC Health Breach Notification Rule, and GDPR special-category consent likely apply. Get a legal review. **[Unverified]**
- Clinic and telehealth features exist. Do not mix Health Connect data into them; the policy restricts HIPAA-covered use. **[Doc for the restriction]**

## 3. Exercise on the TV, sensor on the phone or watch

```
sensor (strap or broadcasting watch) --BLE--> phone app --> TV
                                                  |
                                                  +--> private session record
```

- The TV cannot read the phone's Health Connect store.
- **Join**: same account, the phone picks the TV from `event_devices`; or scan the existing pairing code. The phone knows the channel and clock, and Vigor classes are clock-driven, so readings can be matched to class segments.
- **Live relay options**:
  1. Firestore, owner-only document updated every 3 to 5 seconds. Simple, reuses the mesh, costs writes, about 1 to 3 s delay. **[Unverified]**
  2. Direct local network link. Faster and keeps data off the server, more work.
  - Start with option 1 under the user's own path. Do not send heart rate through `tv_pairings/{code}`: any signed-in user who knows a code can read that document.
- **Shared screen privacy**: others in the room see the TV. Off by default; show a zone colour rather than a number as an option; one tap to hide; never on a TV signed in to someone else without a second confirmation.
- **Without live data**: after class the phone reads Health Connect for the class time window. Data may arrive late, so retry on later app opens and show "still syncing".
- **TV with its own Bluetooth**: a strap might pair directly with an Android TV. Hardware varies. **[Unverified]** Not a first-release target.
- Non-Android TVs (Tizen and others) can still act as the display for the relay.

## 4. Data design (proposal)

- `users/{uid}/health_sessions/{sessionId}`: source (`vigor`, `fitness`, `trainer`, `manual`), class id, start and end, sensor source, summary (average and max heart rate, minutes per zone, calories with `measured` or `estimated` label, steps), and a downsampled series (about one point per 5 s, roughly 360 points for 30 minutes). Do not write one document per reading.
- `users/{uid}/health_profile/{doc}`: consent record with version and time, optional age band and weight, chosen max heart rate.
- Rules: owner only. **No admin read**, unlike `userHealth`. The service account and console can still read, so say that honestly in the policy and limit access.
- Rules budget: `firestore.rules` is close to the compiled size cap (see `scripts/compactRules.mjs`, `scripts/probeRuleset.mjs`). One compact recursive owner rule, or server-only writes through the API with default deny. Probe before shipping.
- Adults first: server check that the account is not a child and has an adult birth year, before writing consent. Unknown age means no health features.
- User controls: connect, disconnect, see everything stored, export, delete one session, delete all. Account deletion must include these subcollections (verify that it does).
- Keep a local copy during class and sync after, so a dropped network loses nothing.
- Never store GPS routes for this feature.
- Calories without a source: estimate from activity MET values and weight, always labelled estimate. `open-fitness-data.md` in this folder covers the MET source.

## 5. Phased plan

Sizes are rough, for one focused developer session stream. **[Unverified]**

### Phase 0: decisions and paperwork (small; start first, long lead time)
- Fix the data type list and the purpose text for each.
- Add the health section to the privacy policy; write in-app consent and the medical disclaimer.
- Update the Play Health apps declaration. Legal review.
- Gather test hardware: one chest strap, a Pixel Watch, a Galaxy Watch, an Android 14+ phone, an Android 13 phone, a real TV.
- Done when: policy live, wording approved, adult rule decided.

### Phase 1: private session records, no sensors (small to medium)
- Data model, rules, rules tests, adult gate, delete and export.
- "Log this class" in Vigor; move `plajahFitnessLog_*` to synced records with a one-time import.
- Done when: a class logged on a TV or phone appears on the user's other devices and nobody else can read it.

### Phase 2: live heart rate over Bluetooth (medium)
- One `HeartRateSource` interface: Web Bluetooth in browsers, native BLE in the Android app, plus a fake source for tests.
- Live bpm and zones in the fitness section and Vigor on phone and desktop; screen stays on; handle disconnects.
- Zones are guidance only; no alarms that imply medical monitoring.
- Done when: a strap works through a full 30 minute class in the APK and in desktop Chrome.

### Phase 3: Health Connect (medium, plus Play review wait)
- Own Kotlin `PlajahHealthPlugin` (`connect-client`, latest stable): `isAvailable`, `requestPermissions`, `getGranted`, `readWorkoutWindow`, `writeExerciseSession`, `openSettings`.
- Rationale activity, onboarding alias, queries entry; hidden on TV and below API 28.
- Bridge security review (section 1).
- Post-class read of heart rate, calories and steps; write the exercise session; replace the placeholder card.
- Dedupe by `clientRecordId`; handle revoked permission.
- Third-party Capacitor health plugins exist (`@capgo/capacitor-health`, `@capawesome-team/capacitor-health`, the latter partly paid). **[Search]** Own plugin preferred for control of permissions and data flow.
- Done when: Play approves the data types and a real Galaxy and Pixel summary appears after a class.

### Phase 4: phone sensor, TV screen (medium)
- Join flow on the existing pairing and device mesh, relay, privacy toggle, stop on class end.
- Done when: phone with strap drives the TV overlay for a whole class, and disconnect clears it.

### Phase 5: virtual personal trainer (large)
- Private per-account sessions, adults only; coaching from stored summaries and live zones.
- Conservative safety rules, stop button, no diagnosis.
- Separate opt-in before any health data reaches a model provider. Certified trainer review.

### Phase 6: later
- Wear OS companion with Health Services (watch users without a strap).
- Foreground service for screen-off capture.
- iOS HealthKit plugin and watchOS.

## 6. Open decisions for the owner
1. Is a chest strap or broadcasting watch acceptable for the first live release? If most users must work from a Galaxy Watch alone, the Wear OS app moves up.
2. Minimum age: 18, and how it is established for existing accounts with no birth year.
3. Keep the raw heart rate series, or only summaries?
4. Should readings ever leave the phone before the user saves the session?
5. May a model provider ever receive health data?
6. Free feature or paid tier? (Health data itself must never be used for ads or sold.)

## 7. Not checked
- No device testing of any kind.
- Latest stable `connect-client` version (the getting-started sample shows an alpha; the workout guide cites 1.1.0).
- The current Play Console state for this app.
- Full text of the Play policy pages (summaries were read through a fetch tool); the Health Connect declare-access page returned 404.
- Meta Quest, Fire tablet and Fire TV behaviour.
- Existing account deletion coverage of user subcollections.

## Sources
- https://developer.android.com/health-and-fitness/guides/health-connect/develop/get-started
- https://developer.android.com/health-and-fitness/health-connect/read-data
- https://developer.android.com/health-and-fitness/health-connect/data-types
- https://developer.android.com/health-and-fitness/health-connect/experiences/workouts
- https://developer.android.com/health-and-fitness/health-services
- https://developer.android.com/develop/background-work/services/fgs/service-types
- https://support.google.com/googleplay/android-developer/answer/12991134
- https://support.google.com/googleplay/android-developer/answer/9888170
- https://support.google.com/googleplay/android-developer/answer/14738291
- https://support.google.com/googleplay/android-developer/answer/16679511
- https://developer.samsung.com/health/blog/en/accessing-samsung-health-data-through-health-connect
- Search only: https://github.com/capacitor-community/bluetooth-le , https://caniuse.com/web-bluetooth , https://gadgetsandwearables.com/2025/10/11/google-pixel-watch-2-heart-rate-broadcasting/
