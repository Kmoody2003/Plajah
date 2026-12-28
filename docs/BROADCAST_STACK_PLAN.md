# Plajah Broadcast Stack: plan

Written 2026-12-26. Goal: a TV channel, a cable or FAST channel, an internet radio station or a licensed
over-the-air station can run its whole day from Plajah, on the desktop app, with the browser for control
and lighter work.

Based on a read of the current code. Items marked **[have]** exist today, **[part]** exist but need work,
**[new]** do not exist.

## 0. Where it stands (2026-12-26)

**Built, not released.** The playout server (`rust/plajah-playout`, all Rust) runs a channel from a folder:

- Two players follow the same frame-accurate rundown, one behind the other, and a watchdog replaces whichever
  fails. The players replace the watchdog. An item that crashes players is skipped, a missing or damaged file
  gives way to filler, and a damaged rundown is refused while the old one keeps playing.
- Sound follows the picture, crossfades with it, follows a changed sound output, and comes only from the
  player in front.
- A player that crashes leaves at once: Windows would otherwise hold its frozen picture on screen for up to 3 s.
  The watchdog is slower to end a player when no other one is ready.
- `asrun/<day>.jsonl` records what the engine really showed.
- `services/fast/playoutRundown.ts` turns a channel schedule into a rundown, and `tools/playout/feed.ts` keeps it
  up to date and lists every hole ahead in `alarms.json`. `tools/playout/vault.ts` points it at our film masters. Tested
  against the channel player frame for frame, and on Plajah Horror's real schedule with the real films.
- Films keep their whole picture, with bars where the shape differs. Stage still fills its output.

Stage outputs use the same engine and repair themselves the same way (`StagePlayoutWindow.cs`).

**File mover** (`files.rs` rules, `mover.rs`, `storage.rs`; 2026-12-27): with a `storage.json` in the channel folder
the server brings films in from a folder or share, https, or FTP before they air, reads every copy back and compares
fingerprints, carries on after any interruption, and says early what will not make it. Clearing exists but is off
unless `storage.json` says `"clear": true`; it only touches files it brought in itself, with the original seen in
storage a moment before. `feed.ts` writes `coming.json` (nine days ahead) and signed links for films in our object
storage (`"key"` in media.json; not yet tried against Backblaze itself). Not there yet: secure FTP (SFTP, FTPS).

**Ads to invoices** (`services/fast/adSales.ts` rules, `adMoney.ts` money, `routes/fastAds.ts` server, `tools/playout/ads.ts`
playout side, `components/broadcast/AdDesk.tsx` screen; 2026-12-27): an order says who, how many, when and at what price;
the spots find their own breaks. Rivals and one advertiser's own spots keep apart, some kinds air late only, nothing
moves in the last ten minutes. The as-run log is the proof, and a person can only speak for a time the server has no record of.
A spot that did not air gets one new place, up to 14 days after the order. Only what aired is billed, and each airing
once. Invoice and affidavit print; payments and corrections go into the same sealed double-entry books as the rest of
Plajah. The books record money; Plajah never holds it. Paying online goes through Plajah Billing to the station's own
Stripe account. Orders, invoices and payments are noted in the station's Plajah CRM.
Everything is kept server-side (`fastAds`, `fastAdInvoices`, `fastAdEntries`). The playout computer needs the channel
key in `PLAJAH_CHANNEL_KEY`. Viewers' own players show the same spots, but prove nothing. Try it without the internet:
`labs/control-room/ads-server.ts` and `ads.html`.
**Signing online with Tela Sign** (`services/fast/adPapers.ts`, `components/broadcast/AdSigning.tsx`, `createSignOffice` in
`routes/telaSign.ts`; 2026-12-27): the advertiser signs the order from an emailed link; somebody at the station signs the
affidavit from their own Plajah account or a link. The text is kept word for word, with who, when and a fingerprint anyone
can check. An order changed after signing says so. Voiding the invoice or stopping the order ends an open request.
`fastAdSigns` keeps which envelope belongs to what. The server needs `TELA_SIGN_SECRET` and `RESEND_API_KEY`. No notary.
Not there yet: spots sold by audience size, combined orders over several stations, commission for salespeople.

**Delivery to TV platforms** (`cue.rs`, `ts.rs`, `cc.rs`, `loud.rs`, `measure.rs`, `tape.rs`, `pack.rs`, screen `Delivery.tsx`;
2026-12-28): 6 s pieces in several sizes, SCTE-35 break messages on the exact picture, CEA-608 captions, loudness to
a target (a film is lifted 12 dB at most), a programme guide beside it. Killing the packer twice and an encoder once in
two minutes left no gap and no decoding error. Not tried: a real delivery address, Apple's, Samsung's or Amazon's checks.
Samsung's and Amazon's own papers come only from them.

**A second machine** (`pair.rs`): the spare takes over after 8 s of silence and never hands back by itself. Tried with two
servers on one computer, not on two.

**Radio** (`src/radio/`, `components/broadcast/RadioRoom.tsx`; 2026-12-28): clocks, rotation and separation, segues, carts,
voice tracks, processing, streams, silence and emergency list, now-playing, reports. Not tried: a real microphone, live
inputs, a real Icecast server, an RDS encoder, a long run. Not there: phone callers, MP3 streams, SHOUTcast.

**Skimmer** (`src/skim/`, `SkimmerRoom.tsx`) and **phone alerts** (`src/bell.rs`, `services/playout/watchCore.ts`,
`routes/fastWatch.ts`, `OnCall.tsx`; 2026-12-28): see section 7. Not tried: real carrier feeds; real push, text and email.

**Lists, series, templates** (2026-12-28): see sections 2 and 7.

**Needed before anyone relies on it:** the 72-hour run (step 2), starting with Windows, watch folders and full checks
of new files (step 3), SDI and NDI outputs, a try with two real computers, and a computer of its own. The RTX A4000 PC is not that
computer: it only runs a video wall from Stage, and is where the Stage outputs get tested.

**Known gaps**

- Mux is no longer used and refuses all 166 cinema films. The 14 on Plajah Horror have our own streaming copy (13
  uploaded 2026-12-26 with `scripts/video/uploadFilmVault.mts`, masters also on Backblaze); the site plays them once
  this code is released. The other 153 are still to upload from `D:/plajah-media/films` (about 170 GB).
- Many screens still build Mux addresses by hand instead of asking `services/video/playback.ts`.
- Ad breaks have no files yet: Plajah's spots are drawn by the app, so on the server a break plays the filler.
- The public stream (`services/fastChannelHls.ts`) runs its own loop and does not match the guide. Replace it with
  the server's output instead of repairing it.
- Viewers who are not members have members-only programs removed from their list, which moves everything after
  them. Their channel then differs from the guide and from the server.

## 1. The one big change

Today a Plajah channel has no program output. Each viewer's device works out the schedule and plays files
itself. That is cheap and scales well, but nothing can be handed to a transmitter, a cable headend or
another platform, and no record can prove what aired.

The broadcast stack adds a **playout server**: one place that produces the program, second by second.
Channels that do not need it stay exactly as they are.

```
 Plajah Drive ─┐                 ┌──────────── Playout server (Windows, own process) ───────────┐
 FTP / SFTP  ──┼─► Intake check ─►│ Rundown ─► Player A/B ─► Graphics ─► Audio chain ─► Program  │─► SDI / NDI / SRT / screen
 Live inputs ──┘   and convert    │    ▲            (shared engine)                      │       │─► Livewire ─► Plajah viewers
                                  │    └── operator, automation, backup              as-run log   │─► stream / transmitter (radio)
                                  └──────────────────────────────────────────────────────────────┘
```

Rules it is built on:

- **TV and radio share one core.** The rundown, clock, logging, intake and backup are the same; radio
  leaves out the picture and adds its own screens.
- **It is a separate program from the app window.** Closing, updating or crashing the app must not take
  a channel off air.
- **Time is counted in frames and audio samples**, never in whole seconds as the schedule is now.
- **The player is the one built for Stage** (`rust/plajah-playout`): it opens files ahead, holds the
  output's refresh and counts every picture. Broadcast adds frame-accurate in and out points, audio, and
  a fixed output clock (59.94, 50, 25, 29.97) in place of a monitor's.

## 2. TV playout

| Piece | State | What to do |
|---|---|---|
| Schedule and grid | [have] `PlayoutScheduler`, `FastChannelManager` | Keep as the planning view. It feeds a rundown. |
| Rundown (the live list) | [part] | Built 12-27: `components/broadcast/ControlRoom.tsx` on the server's control link (`src/link.rs`): on air, next, hold, skip, insert, fill a hole, take out, undo, back to the schedule. Runs in `labs/control-room` on the channel's own PC. Missing: a place in the app, pairing another device, people's roles, moving items by dragging. |
| Live feed out | [part] | Built 12-27, not released: two encoders in step, one sender three seconds behind them, and a line of its own for every place (`src/{encode,feed,out,send,wrap,rtmp,tls}.rs`). Plajah TV through Livewire with a channel key (`routes/fastLiveFeed.ts`), viewers fall back to the schedule by themselves (`services/fast/liveFeed.ts`), panel in the control room. Not tried: the real live origin, YouTube, Twitch or Facebook, NVENC, days on end. Missing: more than one picture size, adverts in the feed (filler for now), captions, SCTE-35, a second machine. |
| Players | [part] Stage engine | Add in/out points, sound, fixed output clock. |
| Secondary events | [new] | Bug, lower third, snipe, squeeze-back and voice-over attached to a program item, timed from its start or end. |
| Graphics | [have] `cgPlayout.ts`, six keyed slots | Wire to the rundown; today it reaches TV Studio and Stage, not channels. |
| Ad breaks | [part] `breakPlan.ts`, tested | Make it the only source, so every viewer sees the same spots. `adMarkersSeconds` is saved but unused. |
| Ad signals (SCTE-35) | [new] | Send with the stream and read from incoming feeds. |
| As-run log | [part] | Today's is a forecast. Write what the engine actually showed, then reconcile it with the ad orders. |
| Captions | [part] codecs exist | Carry CEA-608/708 through; caption live with Crossover; refuse or flag programs that must have them. |
| Loudness | [part] measures only | Correct on intake, and guard the output (ATSC A/85 or EBU R128 by region). |
| Rights windows | [new] | Block an item outside its dates or territory, when scheduled and again at air. |
| Live and remote inputs | [part] | Scheduled live slots have no address today. Give them a source, a standby slate and a return time. |
| Backup | [new] | A second machine follows the same rundown and takes over. Loss of a source falls to a chosen filler, never black. |
| SDI output | [new] | Through a Blackmagic card, with reference lock. Needed for most over-the-air chains. |

### Faults to fix first, whatever else happens

All four are fixed in the code (2026-12-26), not yet released. The channel page's player and the guide were tried in a browser with a real schedule;
the Live TV page itself was not.

1. The server guide ignores weekly slots and uses a different midnight and time zone, so guide and screen
   can disagree (`server.ts:7349`, `fastChannelEpg.ts:30`).
2. The app shows "pre-empted" without switching the picture.
3. Two viewers can see different spots in the same break.
4. The as-run view should say it is a forecast until it is real.

### The scheduler: what is missing (asked 2026-12-27)

**All ten items are built (1, 2, 3, 4, 7, 8, 10 on 2026-12-27; 5, 6, 9 on 2026-12-28), not released.** `components/broadcast/WeekPlanner.tsx` (the week),
`services/fast/weekPlan.ts` (timing, rules, filling), `services/fast/weekPlanStore.ts` (rules, draft and history, owner only).
It is the "Week" view on the channel page; the old list stays as "Day list". Tried on a copy of the horror channel, not yet
signed in on a real one. Apps older than this ignore single-date plans and play the usual week.

Series (`services/fast/series.ts`, `SeriesSheet.tsx`): the next episode follows from what aired; a repeat is marked as one,
so it never moves the series on. The marks travel in the slots (`planSeries`, `planRun`). A series cannot be published as
"every week", because that would air the same episodes for ever; the screen says so. Templates and copies
(`ReuseSheet.tsx`) keep each show's length, so nothing after it moves, and take the next episodes.

Today it is one long list per day (`PlayoutScheduler`), a loop that starts at midnight, with a list for each weekday.

1. **A week you can see**: seven days side by side, to scale, drag a show to another day. Holes and overruns stand out.
2. **Rules that fill it**: dayparts, how soon a film may return, no two alike in a row, rights dates and runs left.
   It proposes, a person approves. The file mover already looks nine days ahead along the same schedule.
3. **Exact time**: every start to the second, what is short or over, and filler chosen to fit.
4. **Real dates**: a holiday or a special changes one day, not every Friday from then on.
5. **Series and episodes**: "next episode" follows by itself, reruns know which one they repeat.
6. **Templates**: save a day or a block and use it again.
7. **Advert breaks as places to sell**: length, how many spots, two rivals never in one break.
8. **Draft, compare, approve**: plan next month without touching tonight, see what changed, undo.
9. **Lists from other systems** in and out (section 7).
10. The look and the ease of the control room, and use on a phone.

## 3. Radio

| Piece | State | What to do |
|---|---|---|
| Station scheduler | [have] radio mode of `PlayoutScheduler` | Feed the shared rundown. |
| Hour clocks and rotation | [new] | Clock templates; artist, title and tempo separation; categories; day parts. |
| Segues | [part] Pulse crossfades | Per-song intro, outro and hook marks, set automatically and adjustable by ear. |
| Cart wall | [part] podcast `soundboard.ts`, `mixEngine.ts` | Station-wide carts, hot keys, sound that mixes over songs. Stingers pause the song today. |
| Live assist | [part] DJ mode decks | Auto, assist and live modes on one rundown; mic with automatic ducking. |
| Voice tracking | [new] | Record a break against the end of one song and the start of the next, from home, in the browser. |
| On-air processing | [new] | Leveling, multiband, limiter on the Rust audio engine. Leave final FM processing to the station's own unit. |
| Silence detection | [new] | Alert, then play the emergency list, then switch to the backup. |
| Outputs | [new] | Icecast-compatible streams, HLS, sound card or ASIO, and AES67 network audio for studios. |
| Now-playing data | [new] | RDS text to the station's encoder, stream titles, and Plajah's own cards. |
| Reports | [new] | SoundExchange and performing-rights reports from the real as-run log. |
| Station ID | [new] | A legal ID near the top of every hour, locked in the clock. |

Known gap: choosing an audio output in the app reports success but does nothing
(`MainWindow.xaml.cs:1273`), and the native audio output is written but not connected. Both come first.

## 4. Files: Drive, FTP and conversion

**One intake path for everything.** A file arrives from Drive, FTP, SFTP, SMB, WebDAV [have], a watch folder
[part] or an upload, then:

1. **Check** [new]: opens, length matches, no black or frozen stretch, no silence, loudness, captions, rate and
   size, rights dates.
2. **Fix or convert**, only if needed.
3. **Copy to the playout disk** and confirm the copy. Air never plays from a network drive.
4. **Show it in the rundown**: ready, converting, missing, failed. A missing file for tonight is a loud alarm today.

Conversion runs in two lanes:

- **Instant**: size, frame rate, interlacing, colour and loudness are converted by the graphics card as the
  file plays. Before relying on it, the app measures that this PC can do it with room to spare.
- **Deep**: a slower, better pass in the background (motion-based frame-rate conversion, cleanup, upscaling).
  When it finishes, it replaces the instant version for the next airing.

The same instant lane converts **live signals**, so a 1080p30 SRT feed can enter a 1080i59.94 channel.

## 5. Multiviewer, graphics and replay

- **Multiviewer** [part]: `AmboHorizontalMultiview` gains program, next, backup, incoming feeds, sound meters
  and alarms, on its own display.
- **Replay** [new]: treat as a new native build. Today "Instant Replay" is a badge with no video behind it.
  Record every camera continuously to disk in a form that plays while it records, mark in and out from the
  sports score and clock [have], play at 25 to 100 percent speed, and build highlight reels that go into the
  rundown. The score log can mark the plays by itself.
- **Presentation templates from Playkit**: use the game renderer as a live graphics engine. First set: 3D opens
  and transitions, virtual sets, data-driven maps and scoreboards, and weather. The templates take the same
  fields as today's slide library and fall back to a still or flat version on weaker machines. This needs an
  assessment first: I have only listed those modules, not tested them for this use.

## 6. The Plajah part

Things a normal playout server does not do:

- **Rundown that repairs itself.** When live runs long, Aria offers three ways to get back on time, each shown
  before it is taken.
- **Proof of air for artists.** Every play in the as-run log links to the track or film, so royalties and
  splits come from what truly aired.
- **One show, many channels.** A church, school or city runs one master and lets each location replace its own
  breaks, ID and graphics.
- **Audience in the rundown.** Votes and requests [part, `voteSchedule.ts`] fill the slots the programmer opens
  to them, inside separation and rights rules.
- **Radio you can see.** The visualizers, lyrics and now-playing looks make a TV version of any radio station
  with no extra crew.
- **Service to channel.** A Stage service or concert becomes a scheduled program, with chapters and captions,
  when it ends.

### One Plajah studio (Kenne, 2026-12-27)

What makes a Plajah station different is that everything it needs to make and play is already here. One rule for all
of it: **whatever is made anywhere in Plajah can go on air without being exported, and whatever goes on air shows up
in the log like any other item.**

| Idea | Built from | What it takes |
|---|---|---|
| Record a spot, promo or voice track inside the control room | Podcast recorder, Chora's DAW | "Send to station": finished sound at the right loudness, with title, advertiser and end date, straight into Instant sounds or the break it was made for. A quick recorder for one voice over a bed; the full DAW one press away. |
| Play a Chora project on air, for a first listen in an interview | Chora's DAW as a live source | The host can solo the vocal, drop the drums, stop and talk. A finished mixdown runs in step behind it and takes over if the project stutters, so it can never cause silence. The artist gives permission per play; previews are marked in the log and never kept in the public archive unless the artist agrees. |
| Clips and video in a talk show | Stage's native player | The same player with radio's faces: a clip list with cue, start and end marks, loop and level. Sound goes to air, the picture to the studio screen, the web stream and the TV version of the show. |
| DJ decks into the station | DJ decks app, its stream output, Livewire | The station sees the decks as a live source: "DJ ready", a level check, then it hands over on the beat and takes back at the end. Track names from the decks go into the log and the royalty report. If the DJ drops out, the station carries on from its own list. |

Before any live source goes on air: a level check, a delay with a dump button when people talk live, and something
ready underneath it. Order: send to station, clips, decks, then live projects.

## 7. Coming from another system, watching the air, and calling somebody

### Bringing in lists from PlayBox and other systems [part]

**Built 2026-12-28, not released** (`services/fast/listFile.ts`, `ListSheet.tsx`, `aired.ts`, `AsRun.tsx`): BXF, CSV and other
tables, plain text, XML, JSON and M3U in; BXF, CSV and M3U out; what really aired as CSV from the control room. Names nobody
knows are asked once and remembered. Our BXF is read back by our own reader only: it has not been checked against the
official schema or another system. Still open: a PlayBox sample, as-run as BXF, Excel files (save as CSV first), music logs.


- One importer turns any outside list into our rundown and shows what it understood, and what it did not, before
  anything goes to air. File names are matched to the library by name and length; whatever is not found is listed.
- **BXF** (SMPTE ST 2021) first: it is the open XML standard for schedules and as-run between traffic, automation
  and playout. It covers sending our as-run log back to a traffic system too.
- Then plain spreadsheets (CSV, with columns the user points at once) and M3U. These cover most systems that can
  export at all.
- **PlayBox AirBox and others with their own format**: no public description was found (searched 2026-12-27), so
  this needs a sample list from a real station before it can be promised.
- Radio: music logs from the scheduling programs stations already use, also from samples.

### The skimmer: recording what people really receive [built 2026-12-28, not tried on a real carrier]

A recorder of its own, in Rust, best on another machine than the playout server, so a fault there cannot hide
itself. It records small video or sound all day from up to three places:

1. **Our own output**, straight from the server.
2. **The return feed from each carrier**: their web stream, a tuner for over the air, or a capture card on a cable
   or satellite box. Boxes that protect their picture (HDCP) cannot be recorded; then use the carrier's own
   monitoring feed or a tuner. Get each carrier's agreement to record.
3. **Radio**: an FM or DAB tuner, or the public stream.

What it does with them:

- Lines each one up with our output by sound and picture, and so knows how far behind it is.
- Alarms on black, silence, a frozen picture, the wrong programme, and lost captions.
- For every advert, keeps a clip and stills **from the carrier's side** next to the as-run line. That is the proof
  on the affidavit, and it catches a carrier covering our advert with its own.
- Keeps everything for a set number of days, and proof of adverts for as long as the station's lawyer says.

### Alerts to the operator's phone [built 2026-12-28, not released]

- The server already detects: a hole coming up, a film missing, broken or late, a player restarted, no sound, no
  touch with the control room. The skimmer adds what went wrong after us.
- Only what needs a person is sent. Repeats are grouped, "it fixed itself" goes to the log, not the phone.
- Three levels: *now* (off air or about to be), *today* (a hole tonight), *know* (morning summary).
- "I've got it" stops it for everybody else. No answer in five minutes: the next person on the list.
- Plajah notification first; text message for *now*, since that arrives without the app.
- **A dead machine cannot report itself.** The server checks in with Plajah every 30 seconds, and Plajah raises the
  alarm when it stops hearing from it.
- Tapping an alert opens that item in the control room, with the fix ready. Changing what is on air from a phone
  needs pairing and a confirmation.

### What wears stations out, and what does that job for them

| The pain | What the server does | State |
|---|---|---|
| Chasing files that never arrived | Brings them in days ahead, proves each copy, says early what will not make it | built, on trial |
| Finding a broken file on air | Opens every coming file beforehand; later also black, silence, loudness and captions | [part] |
| Making the day time out to the second | Fills the grid from rules, and chooses filler that fits each hole | hole filling built, grid [new] |
| Live runs long, and the evening has to be redone | Shows three ways back to time, each with what it moves | effects shown today, choices [new] |
| Matching what aired against the ad orders | Compares by itself, books the make-good, writes the affidavit and the invoice | built, on trial |
| Typing the same list into two systems | Reads and writes the lists other systems use | [new] |
| Being woken for nothing | Repairs what it can, and only calls for what needs a person | repair built, alerts [new] |
| One wrong click on air | Says what a button will do, waits three seconds, and takes it back | built |

**Expected of any station system and still missing**, in the order they block a sale:

1. Outputs other than a screen: NDI and SRT, then SDI locked to the station's reference.
2. A second machine that takes over.
3. Live inputs on the rundown, with a delay and a dump button for live talk.
4. Timed graphics on the rundown: logo, "coming up next", ratings, lower thirds.
5. Captions carried through and checked, loudness held to the local rule, ad-break markers (SCTE-35).
6. Roles: who may look, who may plan, who may touch what is on air. Every change signed with a name.
7. Several channels on one screen, and one rundown shared by several stations with local breaks.

## 8. What Plajah should not claim

- **Emergency alerts.** US stations must use certified alert equipment. Plajah should connect to it and give way
  to it, never replace it.
- **Transmitters.** Transmitter control and final FM processing stay with the station's own gear.
- **Compliance.** The logs, IDs, captions and loudness tools help a station comply. The licence holder stays
  responsible, and rules differ by country, so these need a review by a broadcast lawyer before we sell on them.
- **"Livewire"** is also the name of a well-known studio audio network from Telos Axia. Keep our name internal,
  or change it before selling to radio stations.

## 9. Order of work

Each step is useful by itself and is proven before the next.

1. **Truth**: fix the four faults in section 2, and the audio output fault.
2. **One channel, one output**: playout process, frame-accurate rundown, players with sound, filler on failure,
   real as-run log. Out to a screen and to NDI. *Done when a test channel runs 72 hours with no black, no
   silence and a log that matches a recording.*
3. **Intake**: checks, playout disk, Drive and FTP watch folders, instant conversion.
4. **Radio**: clocks, separation, segues, carts, streams, silence detection. *Done when one station runs a week
   unattended.*
5. **Operator tools**: phone alerts, list import, skimmer, secondary events, graphics, multiviewer, live inputs, voice tracking.
6. **Money and carriage**: SCTE-35, loudness guard, captions, ad reconciliation, outside platforms.
7. **On-air grade**: SDI with reference, AES67, backup machine, alert equipment hand-over. *Done when a real
   station runs it beside its current system for a month.*
8. **Replay**, **deep conversion** and **3D templates** can run alongside from step 3, because they depend only
   on the player.

**In the browser**: planning, rundown control, voice tracking, carts, multiviewer over the network and
internet-only channels. **Desktop only**: SDI, AES67, ASIO, unattended 24-hour air and backup.
Browsers can be paused by the computer, so they should never be the only thing keeping a station on air.

## 10. Decisions for Kenne

1. First customer to build for: a church or community TV channel, or a radio station. This plan assumes TV first,
   because the player already exists.
2. Whether playout can also run on a rented Windows server, so a station has no PC to look after.
3. Which SDI card to buy for testing in step 7.
4. A sample playlist exported from PlayBox, or whichever system the first station uses now.
