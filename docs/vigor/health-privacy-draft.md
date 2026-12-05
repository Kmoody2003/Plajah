# Health features: privacy section and medical disclaimer

Status: **wording approved by the owner 2026-12-04; not legally reviewed, not published.** The section is in `public/policies/privacy.html` (effective date 2026-12-04), uncommitted and not deployed.
The in-app wording lives in `services/health/healthCopy.ts`; keep the two in step.

## Decisions this is written to (owner, 2026-12-04)
- First live source: a Bluetooth chest strap or a watch that broadcasts heart rate.
- Adults only, by self-declared birth date. No birth data means no health features.
- Health data may reach an AI provider only after a separate, revocable opt-in. Nothing is sent today.

## Choices made during the build that you can change
- Readings stay on the device until the person presses **Save**.
- A saved session keeps a heart rate trace (one point per five seconds), not only the summary.
- Turning health features off keeps saved records until the person deletes them.

## Section to add to `public/policies/privacy.html` (suggested: before "Deleting Your Data")

```html
  <h2>Health and Fitness Data</h2>
  <p>Health features are optional, are available only to adults, and are off until you turn them on. We ask for your date of birth to check that you are an adult; it is kept private on your account.</p>
  <ul>
    <li><strong>What we collect:</strong> if you connect a heart rate sensor, the readings it sends while it is connected. If you save a session: its date and time, the class or workout, the sensor&rsquo;s name, average and peak heart rate, time in each heart rate zone, a heart rate trace of about one point every five seconds, and any exercises, sets and weights you log. If you set one, your maximum heart rate. We also record when you agreed and to which version of this wording.</li>
    <li><strong>When it leaves your device:</strong> only when you save. If you are offline, a saved session waits on your device until it can be sent. An unfinished session is also kept on your device so it is not lost.</li>
    <li><strong>What we use it for:</strong> to show you your heart rate, zones and history. We do not use it for advertising or recommendations, do not sell it, do not share it with data brokers, insurers, lenders or employers, and do not send it to analytics.</li>
    <li><strong>AI providers:</strong> we do not send your health data to any AI model provider. If a future feature would, it will ask for a separate permission first, which you can withdraw.</li>
    <li><strong>Who can see it:</strong> your records are private to your account. Other users, parents or guardians, organizations and in-app administrators cannot read them. They are stored with our cloud provider (Google Firebase); a small number of Plajah operators with direct database access could technically reach them.</li>
    <li><strong>Shared screens:</strong> numbers shown on a screen can be seen by others near it. You can show a zone colour instead of a number, or hide it.</li>
    <li><strong>Your controls:</strong> in the Health and Wellness section you can see every saved session, export them, delete one or all of them, and turn health features off.</li>
    <li><strong>Retention:</strong> saved sessions are kept until you delete them or your account is deleted. Backups may hold copies for a limited time.</li>
    <li><strong>Security:</strong> data is encrypted in transit and at rest by our cloud provider, and access rules limit each record to its owner.</li>
  </ul>
  <p>Plajah is not a medical device and is not a medical record service. See the notice shown when you turn health features on.</p>
```

Also change the effective date when this is published.

## Medical disclaimer (as shown in the app)

> Plajah is not a medical device. It does not diagnose, treat, cure or prevent any condition. Heart rate and zones are general fitness guidance and can be wrong. Talk to a doctor before starting or changing exercise, especially if you are pregnant, have a heart, lung or blood pressure condition, or take medicine that affects heart rate. Stop and get medical help if you feel chest pain, faint, dizzy or unusually short of breath.

## Consent points (as shown above the agreement box)
See `CONSENT_POINTS` in `services/health/healthCopy.ts`.

## Before the features are switched on (`HEALTH_RELEASED` in `services/health/healthPreview.ts`)
1. Wording approved and `CONSENT_VERSION` set to `2026-12-04` (done). Still needed: a legal review (US state consumer health laws such as
   Washington My Health My Data, the FTC Health Breach Notification Rule, GDPR special-category consent).
2. Publish the privacy section (added to the file; goes live with the next deploy that includes it). **Check each claim against how the project is run**, especially "operators with direct
   database access", backups, and encryption.
3. Account deletion: the app has no automated deletion flow (`services/backendService.ts`, retireChannelNumber note).
   Whoever deletes an account by hand must also delete `users/{uid}/health_sessions` and `users/{uid}/health_profile`;
   deleting the user document does **not** delete them. Add this to the written deletion steps.
4. Deploy the Firestore rules, after `node scripts/probeRuleset.mjs` accepts the minified file.
5. Test with real hardware (list below).
6. New APK, and update the Play **Health apps declaration** and location/Bluetooth permission answers.

## Not tested on any real device
- No chest strap, watch or phone was used. Web Bluetooth and the Android plugin have only run against stand-ins.
- The Android plugin compiles; it has never run. Permission prompts, the sensor list, reconnecting and
  screen-stays-on are unverified.
- Desktop Chrome/Edge with a real sensor, the Windows shell (WebView2), Android 11 and lower, and TVs are unverified.
- A full 30 minute class has not been run end to end with a sensor.
- The real Firestore round trip (rules are not deployed) and the signed-in fitness section and Live TV+ placement
  have not been seen running. The lab uses an in-memory account.
