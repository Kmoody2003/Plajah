# Account deletion plan

Status: **approved and built, switched off, 29 December 2026.** Choices: 14 days, message text deleted, Museion names sealed. It has only run against a fake store, never real data. The "What happens today" section stays true until it is switched on.

## What is built

| Part | Where |
|---|---|
| The rule for every kind of record | `services/accountDeletion/records.ts` |
| The job | `services/accountDeletion/job.ts` |
| Real databases, files, plans and mail | `services/accountDeletion/live.ts` |
| Ask, cancel, staff tools, timer | `routes/accountDeletion.ts`, mounted in `server.ts` |
| Page and reminder | `components/DeleteAccountPage.tsx`, `DeleteAccountFlow.tsx`, a banner in `App.tsx` |
| Tests | `tests/accountDeletion*.test.ts` |

## Before it can be switched on

Every kind of record has a rule now, so **`ACCOUNT_DELETION_LIVE=1` is the only main switch.** Do not set it before the steps below are done. A new kind of record without a rule fails `tests/accountDeletionRecords.test.ts`; one marked REVIEW keeps deletion off.

1. **Search indexes: created 2026-12-29.** `npx tsx scripts/accountDeletionIndexes.ts --check` says which are ready; `--apply` creates any that are missing. On the operations database the job stops for staff without them. The main database would still answer, but by reading whole collections, which is slower and costs more.
2. **Count: done 2026-12-30 on the owner's own account**, read-only, from a computer. It would delete about 4,400 records and 59,698 error reports. It found eight kinds with no rule and several rules that searched a field the live records do not have; all are fixed, with tests that use the live field names. Staff can repeat it with `POST /api/account/deletion/staff/count` and `{ "uid": "..." }`.
   **Two more indexes are needed first**, for `errorReports` (about 80,000 records). `--apply` creates them. Without them each page of 40 reads the whole collection.
3. **Real run on that account:** set `ACCOUNT_DELETION_TEST_UIDS` to its id.
4. **Schedule the timer:** `POST /api/cron/account-deletion` with the `x-cron-key` header, every 15 minutes.
5. **Museion private code.** Not built. The names stay as they are; showing a code instead means changing the Museion routes.
6. **Then** change the policies and the other wrong wording listed at the end.

Known limits: A club whose only admin leaves has nobody running it. Likes on posts inside a club stay in that post's list. An account with Plajah staff access is stopped until another owner removes that access. Bluesky sign-ins are ended at Bluesky too. Google and the other social connections are deleted from Plajah but not also revoked at the provider. Replies to someone else's invitation hold only a typed name and contact, with no account, so the job cannot find them; the host can remove them. During the 14 days a file opens for anyone who already has its direct link. Charges that fall due in the 14 days are skipped, not collected later.

## What happens today

The button on `/delete-account` disconnects Facebook, Instagram, X and LinkedIn, then removes the Firebase sign-in. No server code removes anything else.

- **Everything stays**: profile, posts, messages, uploads, Museion records, and saved Gmail connections.
- **Paid plans keep charging.** Nothing tells Stripe, and the person can no longer sign in to cancel.
- **People who already used the button** were told their data would go within 30 days. It is still here.
- **The channel number is not retired**, as the note in `services/backendService.ts` says.

## Where a person's data lives

| Place | What is there | How it is found |
|---|---|---|
| Main database (`plajah-prod`) | About 260 kinds of record: profile, posts, music, videos, chats, clubs, classes, Museion | Many owner fields: `ownerId`, `authorId`, `uid`, `userId`, `creatorId`, `hostId`, `senderId` and more |
| Under `users/{uid}` | About 60 lists: health sessions, journal, calendar, Gmail connections, watch history | By account. Deleting the profile does **not** delete these lists |
| Back-office database (`plajah-ops`) | About 160 kinds: church and business records, orders, worksheets, trash, game saves | `ownerUid`, `uid`, `authorUid`, `studentUid`, but most belong to an organisation |
| Clinic database (`plajah-phi`) | Encrypted patient records, staff membership, audit log | By clinic. Its rules forbid deleting them |
| Firebase file storage | `users/`, `posts/`, `personal/`, `fabula/`, `public-shows/`, `sanctuaries/`, `taleoAnalysis/` by account. Albums, videos, books, chat and recordings by item | Folder name, or the owner stamp on the file |
| Backblaze and Bunny | Drive files, shared project media, meeting recordings, films | `driveAccounts`, project and room ids, `hostedVideos.ownerUid` |
| Stripe | Customer, plans, payment history | `plajahPlusSubscriptions.subscriberId`, plus creator, publication and store plans |
| Other networks | Copies of public posts on the fediverse, Bluesky and Threads | We can ask for removal, not force it |
| Channel and phone numbers | The channel number registry. No phone line numbers assigned to a person were found in the server code | By account |

## How it will work

1. **Ask.** The person signs in again and sees what goes, what stays, and what blocks it. The server saves the request.
2. **Wait 14 days.** The profile and public work are hidden. Paid plans are set not to renew, including plans other people pay to this creator. Signing in shows one button: *Keep my account*. That puts everything back.
3. **Delete.** A scheduled job works through a fixed list in small steps. It can stop and carry on. A failed step is tried again, and staff are told if it keeps failing. The sign-in goes last.
4. **Finish.** The person gets an email. We keep a receipt with a code, dates and counts for each kind of data, with no name or email. The request is only marked finished when a second check finds nothing left.

Blocked until sorted out: being the only owner of an organisation or clinic, or the only lead of a Museion project. The person hands it over or closes it first. Child accounts go through the parent or school.

## What happens to each kind of data

| Kind | Result |
|---|---|
| Profile, settings, health, journal, history, drafts, saved connections, private files | Deleted |
| Own posts, comments, uploads, playlists | Deleted |
| Game chat, parties, tournaments, a station's alert contacts, co-hosts on invitations | The person is taken out of each shared record. Tournament results stay, under "Deleted account" |
| Plajah ID | Closed. The number and its sealed history stay on the server and still hold the old account id, not a name |
| Personal Drive: files, folders, shares, sends | Deleted. An organisation's Drive stays with the organisation |
| Replies and likes from other networks on their posts | Deleted with the post |
| Messages in other people's chats | Text and files deleted. The chat shows "Deleted message" |
| Work made with others: co-written songs, shared documents, club history | Stays for the others, with the credit |
| Things people bought | The buyer keeps their copy, with the credit |
| Museion projects, reviews and credit | **Never deleted.** The name stays, or a private code replaces it if the person asks |
| Records an organisation owns: donations, grades, attendance, clinic files | Stay with the organisation, which is responsible for them |
| Payments, tax, orders, payouts | Kept for the legal period, cut down to what the law needs |
| Safety reports, bans, copyright notices, signed agreements, audit logs | Kept for the legal period, closed to everyone but the staff who need them |
| Channel number | Retired, never given to anyone else |

**Museion names.** Each project's chain of fingerprints covers the name that was written at the time. Changing a stored name would break the proof for the whole project. So the private code will replace the name everywhere Museion shows or exports it, while the sealed original stays on the server, readable by no one through the site. The page must say this plainly.

## How we stop it missing something

- **One list covers every kind of record.** Each has a rule: delete, remove the name, keep (with the reason and period), or not personal. A test fails if the database rules or server code mention a kind of record that is not on the list, so new features cannot be forgotten.
- **A failed read stops the job.** The usual server helper treats a failed search as "nothing found". The job will use the strict version, or it could report success with data still there.
- **Files are only deleted if they are provably that person's**, using the check the media trash already has.
- **Off by default.** First it only counts what it would delete. Real deletion needs a server switch that you turn on.

## Tests, all against a fake store

Cancel restores everything. The job survives a crash half way. A failed read never counts as finished. Another person's data is never touched. Museion proofs still check out afterwards. Buyers keep what they bought. The channel number stays retired. Kept records match the exception list. Running it twice is safe.

## Building it

1. The list of every kind of record, with its test, and the count-only mode.
2. Request, waiting period, cancel, and the new page.
3. The job for databases, files, plans and outside services, with the receipt.
4. A count-only run on a test account, then a real run on that test account, each with your go-ahead.
5. Then change the page and policies to promise it.

People who already used the old button need a separate count first. Deleting their data needs your approval once you have seen the numbers.

## Your decisions

1. **Waiting period:** 14 days (suggested) or 30. Fourteen leaves time to finish within the 30 days the policy promises.
2. **Messages in other people's chats:** delete the text (suggested) or keep it without the name.
3. **Museion name kept sealed on the server, never shown:** suggested. The alternative is new fingerprints for every project the person touched, which weakens the proof.
4. **For a lawyer:** how long to keep payments, safety and copyright records, and the rules for school and clinic records.

## Other places with wrong wording

Not changed, because they are outside this page:

- `components/UserDashboard.tsx` line 1466: "Removes your profile and content."
- `components/HelpCenter.tsx` line 543: says uploads, profile and purchase history are removed.
- `components/PrivacyConsentBanner.tsx` lines 50, 64 and 66.
- `public/policies/data-deletion.html` and `privacy.html`. These are published policy, so you should approve the new text. The Terms were not checked.

Also to confirm: how long database backups keep deleted data, and that someone reads privacy@plajah.com.
