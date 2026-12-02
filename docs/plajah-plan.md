# Plajah Plan — design spec

Status: draft, 2026-11-29. Nothing built yet.
Formal name **Plajah Plan**; in-app it is just **Plan** (same rule as Verse, Stage, Cinema).

## 1. What it is

One planner for the whole platform. A person's own to-dos, a church's Easter, a film shoot, a grant
deadline and a class unit all live in the same system, so "what do I have to do today?" has one answer
no matter which Plajah tool the work came from.

It is platform-level: every account has a personal Plan. Orgs and departments get shared Plans on
top, following the org permission model.

### Three promises

| Promise | What it means in practice |
|---|---|
| **Easy** | Adding a task takes one line of typing. No setup before the first task. Every screen works with no training. |
| **Gorgeous** | Each project has a color and a cover. Cards show faces, not IDs. Generous type and spacing. Same quality in light and dark. |
| **Fun** | Finishing things feels good: a satisfying check, a chime, a moment when a milestone lands. Teams can cheer each other. Nothing ever guilts or nags. |

## 2. The frustrations we remove

What people say about Asana, Trello, Monday, ClickUp, Jira, Notion, Planning Center and to-do apps,
and what Plan does instead. Each line here is a design rule; a feature that breaks one doesn't ship.

| # | Frustration | What Plan does instead |
|---|---|---|
| 1 | **Setup before value.** Workflows, fields, and boards to configure before the first task. | Type a task and it exists. Structure appears only when you ask for it (a project, a template). |
| 2 | **Tasks live apart from the work.** Copying links between the task app, the doc, the chat and the drive. | Tasks sit inside the tools where the work happens and open the work in one click (source links, "+ Plan" everywhere). |
| 3 | **The graveyard.** Boards fill with stale tasks nobody updates; the app stops reflecting reality. | Tasks complete themselves from real platform events (§3). A weekly tidy from Aria offers to close, move, or drop stale items with one tap. |
| 4 | **Status-update busywork.** Leaders chase people; people write updates nobody reads. | Progress comes from what actually happened. Leaders see it live; the weekly wrap writes itself. |
| 5 | **Notification flood.** Every comment and change pings you. | One daily digest by default. Instant alerts only for urgent items and things waiting on you. |
| 6 | **Meetings produce action items that die.** | Huddle and Aria meeting action items arrive as suggested tasks, already assigned. |
| 7 | **Too heavy or too light.** To-do apps can't run an event; Jira is too much for a volunteer. | One system with progressive depth: a checkbox for a volunteer, a timeline with dependencies for the leader, same data. |
| 8 | **Per-seat pricing shuts out helpers.** Nonprofits can't pay for every volunteer. | Everyone already has a Plajah account; volunteers and guests are never a seat. |
| 9 | **Dates ignore real life.** Due dates are set without knowing who's on vacation or what else is that week. | Dates and assignments are checked against Calendar, Elevate availability, and current load. |
| 10 | **Overdue guilt.** A red wall of overdue items makes people avoid the app. | Overdue items are offered a fresh date, not shamed. No streaks to break. Snooze is a swipe. |
| 11 | **Re-typing the same plan every year.** | Any finished project becomes a template; dates shift to the new anchor date. |
| 12 | **Mobile is an afterthought.** | Today, Board, and Calendar are designed for the phone first; swipe to finish or snooze. |
| 13 | **AI bolted on.** Generic suggestions that don't know your people or your history. | Aria plans with your real people, roles, calendar, past events, and budget, and always asks before changing anything. |
| 14 | **Lock-in.** Hard to get data in or out. | Import from Trello, Asana, Planning Center, Google Tasks, CSV. Export everything any time. |
| 15 | **Joyless.** It feels like a chore, so people stop opening it. | The fun layer (§7). Finishing things feels good. |

## 3. Only on Plajah

Things a standalone project tool cannot do, because it doesn't have the work, the people, the money,
the media, or the audience. Plajah has all of them in one account.

### Work that proves itself done
Tasks connected to a Plajah action finish on their own, with the proof attached:
- "Publish the Easter promo" completes when the video goes live on Reello.
- "Get the contract signed" completes when the Tela Sign envelope is signed.
- "Send final cut to the pastor" completes when the Drive send is delivered and opened.
- "Submit the grant" completes when Grants + Aria records the submission.
- "Go live Sunday 10am" completes when the Livewire stream starts.
No other tool can do this without fragile third-party automations, because the events happen inside
Plajah.

### Docs that know where they are (living status)
A Tela doc carries its own stage while people work on it, and every task linked to it follows along.
For a print job the stages are **Drafting → In review → Approved → Sent to printer → Printing →
Printed → Delivered**:
- **Print from Tela to a real printer** (the Tela print stack): the doc moves to *Printing*, then
  *Printed* when the job finishes.
- **Email it to a print shop** from Tela: the doc moves to *Sent to printer · Copy Corner (email)*.
  A reply on that thread ("ready for pickup") moves it on.
- **Print partner API**: the partner gets the live Tela doc (edits after approval need re-approval),
  and its order status (received, printing, shipped, delivered) feeds the same stages, with the
  order link as proof.
- In the doc itself, a status strip shows the stage, who's waiting on whom, and the linked tasks.
- The linked Plan task shows the same stage, and finishes itself at the stage it was set to
  (for example "Delivered").

Built in phase 1: the shared signal (`services/plan/signals.ts`, `emitPlanSignal`), stage pipelines
(print, publish, sign, send), and tasks that show progress and finish at `doneWhen`. Phase 3 wires Tela
print, Tela email, and print partners to send those signals, and adds a server path so signals land
while Plan is closed.

### From plan to live to follow-up
A Sunday or an event is one continuous project: prep tasks → the Stage run-of-show is the live
checklist during the service → afterward, Event Intelligence turns the recording into follow-up tasks
(clip the sermon, post the recap, thank the volunteers), already drafted and assigned.

### The people graph
Assign by role ("whoever leads Youth this month"), not just by name. Plan knows departments, roles,
volunteer availability, and skills from Elevate People, and respects the org permission model
without extra setup. When nobody in the org can do something, post it to Plajah creators as paid
work (an editor, a designer), paid directly to that person.

### Money inside the plan
Projects can carry a budget tied to Tela Books. Tasks can carry a cost and need finance approval
under the finance department's rules. Payment on completion goes straight to the person or vendor
(no held money). A project can open a public "Sponsor this" goal so the community can fund it.

### Plans the community can join
An org can publish part of a project: "Help us get ready for Easter" with tasks members can claim,
shown on the org page and feed. Sign-ups land as tasks with the person attached. Volunteer hours from
finished tasks roll into Elevate impact reports.

### Media and creative work in place
Review the actual cut, image, or song on the task: Fabula timelines, render queues, Tela designs, and
Game Studio builds show live progress on their tasks, and approvals happen on the media itself.

### Learn the task while doing it
First time running sound or writing a press release? The task offers a short lesson from Plajah's
schools (Conservatory, Journalism School, Business School) right on the card.

### A record you can trust
With Plajah ID, finished work has a verifiable history of who did what and when. Grant reports and
board reports are drafted from completed tasks, with the proof links attached.

### Aria with the whole picture
Aria sees the sermon series in Verse, the events calendar, last year's Easter project, the budget,
and who's tired. A plan from Aria is realistic because it starts from the org's real history.

### Seasons that fit the community
The church year, school calendar, and holidays are built in: "Plan Advent" knows when Advent starts
this year and lays the work out backward from it.

## 4. The building blocks

| Object | What it is | Examples |
|---|---|---|
| **Space** | Who owns the work. Personal, org, or department. | "My Plan", "Great Faith", "Great Faith · Youth" |
| **Project** | A goal with an end. Has a color, cover, optional due date, and milestones. | "Easter 2027", "Revelation II shoot", "Kresge grant" |
| **Task** | One thing to do. The core object. | "Order 400 programs" |
| **Milestone** | A moment that matters inside a project. Tasks roll up to it. | "Rehearsal done", "Grant submitted" |
| **Checklist** | Small steps inside a task. Not separate tasks. | "Proof · Approve · Print" |
| **Template** | A ready-made project with tasks, timing, and roles. | "Easter Sunday", "VBS week", "Short film" |

A task has: title, notes, owner, helpers, due date (with optional time), start date, status,
priority, checklist, attachments, links, and a **source** (where it came from).

### Status

Four statuses, renamable per project: **Up next → Doing → Waiting → Done**. "Waiting" exists because
church and nonprofit work is full of waiting on someone else.

### Source links

Every task can point back to where it came from and opens there in one click:
meeting notes (Aria meetings, Huddles), a Stage run-of-show, a Fabula edit, a Tela doc or sheet,
a ticket, a grant in Grants + Aria, an event, a Teacher Hub class, a chat message, a Drive file.

## 5. Views

All views read the same tasks. Switching views never loses anything.

1. **Today** — the home screen. Everything assigned to you across every Space, sorted into
   *Overdue · Today · This week · Later*. A morning summary from Aria at the top. This is the screen
   people open every day, so it gets the most care.
2. **Board** — columns by status. Drag cards. Swimlanes by person or milestone.
3. **List** — dense, keyboard-first, sortable, bulk-edit.
4. **Calendar** — month and week. Drag a task to a day to reschedule. Shows Plajah Calendar events
   alongside so people see real availability.
5. **Timeline** — projects and milestones on a horizontal timeline with dependencies. Drag to move a
   whole chain. For leaders planning a season.
6. **Project home** — cover, progress ring, milestones, who's involved, files, recent activity.

Mobile gets Today, Board, and Calendar first. The phone layout is a stack of cards you swipe:
right = done, left = snooze to tomorrow.

## 6. Getting tasks in (capture)

Easy lives or dies here.

- **Quick add, one line**: `Order programs by Fri @Dana #easter !high` → title, due Friday, owner
  Dana, project Easter, high priority. Shown as chips while typing, so people learn it by seeing it.
- **Add from anywhere**: a global shortcut and a "+ Plan" action in every Plajah tool that turns
  the current thing into a task with its source link filled in.
- **From meetings**: after an Aria meeting or Huddle, action items show up as suggested tasks.
  One tap accepts them all.
- **From text**: paste a list, an email, or a run-of-show; Aria splits it into tasks.
- **Voice**: hold to speak on phone; it goes through the same parser.
- **Templates**: start a project from a template and pick the date; every task date lands relative
  to it ("3 weeks before Easter").

## 7. The fun layer

Rules first: everything here can be muted, nothing shames anyone, and it respects reduced motion.

- **The check**. Completing a task plays a short, soft animation and chime. The card lifts and
  settles into Done. Bigger tasks get a slightly bigger moment. This is the single most-used
  interaction, so it is built and tuned first.
- **Milestone landed**. When the last task under a milestone finishes, the project cover gets a
  brief celebration and everyone on the project sees "Rehearsal done 🎉" in their activity.
- **Momentum ring**. A weekly ring on Today that fills as you finish things. Resets on Monday. It
  is not a streak: missing a day loses nothing.
- **Cheers**. Teammates can tap a cheer on finished work (the Elevate crowd will use this). The
  person gets a light notification. Leaders can send a "thank you" note that shows on the person's
  profile.
- **Weekly wrap**. Friday card from Aria: what you and your team finished, which milestones landed,
  what's coming. Shareable as an image to the org feed if the user wants.
- **Seasons**. Optional themes for project covers and sounds tied to the church year and holidays
  (Advent, Lent, Easter, back-to-school). Fits the Elevate audience without being required.
- **Sound pack**. Small set of sounds, one setting to turn them all off.

What we never do: red badges counting up forever, "you broke your streak", leaderboards that rank
volunteers, or notifications that pile up.

## 8. Aria as the planner

- **Break it down**: "Plan our Easter egg hunt for 200 kids" → a project with milestones, tasks,
  suggested owners by role, dates working back from the event.
- **Morning brief**: the top of Today. Three things that matter most, anything slipping, who's
  waiting on you.
- **Slipping alerts**: when a milestone is at risk, Aria says so once, with a suggested fix
  (move a date, hand off a task). Never repeats it every day.
- **Balance**: shows when one volunteer has too much and suggests who could help, using Elevate
  People and Calendar availability.
- **Ask your plan**: "What's left before Sunday?" "What did the youth team finish this month?"

Aria suggests; a person always confirms before tasks are created, assigned, or moved.

## 9. Who sees what

- **Personal Space**: only you, unless you share a project.
- **Org Space**: org members per the org permission model. Department projects are visible and
  editable only by that department; org admins can see them. Finance-department projects follow
  finance rules (org admins see the project exists, not its contents, unless granted).
- **Project sharing**: invite anyone, including people outside the org, as Viewer or Editor.
  Same Viewer/Editor language as Tela share modes.
- **Guests**: volunteers without a full account can get a link to only their tasks.

## 10. Works with everything (integrations)

| Plajah tool | How it connects |
|---|---|
| Calendar | Due dates show on the calendar; meetings show on Plan's calendar. |
| Huddles / Aria meetings | Action items become suggested tasks. Standup view for a project. |
| Chat | "Make this a task" on any message. Task comments can post to a channel. |
| Drive / Files | Attach files; files open in place. |
| Tela | Embed a live task list in a doc; turn a sheet's rows into tasks. |
| Stage / Event Production | A run-of-show produces the prep checklist. |
| Fabula / Film Production | Shoot schedule and post tasks. |
| Grants + Aria | Each grant becomes a project with its deadlines. |
| Teacher Hub | Unit plans and grading as tasks; students get their own Today. |
| Tickets board | Escalate a ticket into a task, keep the link. |
| Elevate People | Assign by person or by role ("whoever leads Youth"). |
| Notifications | One daily digest by default; instant only for things marked urgent. |

## 11. Offline and sync

Plan follows the "sync everywhere" rule: all work is cloud-saved. It also has to work offline in the
Windows app (MSIX must work offline). Tasks are stored locally first and synced; edits made offline
merge by field, with last-writer-wins per field and a visible history.

## 12. Data model (first cut)

Main Firestore database, top-level collections so "everything assigned to me" is one query.

- `planSpaces/{spaceId}` — `kind: personal | org | department`, `ownerUid` or `orgId` + `deptId`, name, color.
- `planProjects/{projectId}` — `spaceId`, name, color, cover, dueAt, status, milestone list, member uids + roles, templateId.
- `planTasks/{taskId}` — `spaceId`, `projectId`, `milestoneId`, title, notes, `ownerUid`, `helperUids`, `dueAt`, `startAt`, `status`, `priority`, `checklist[]`, `source { kind, id, url }`, `order` (fractional index for drag), `doneAt`, `doneBy`, `cheers` count.
- `planTasks/{taskId}/comments/{id}` and `/history/{id}` — comments and an add-only change history.
- `planActivity/{id}` — feed events (milestone landed, cheers, completions) for project home and weekly wrap.
- `planTemplates/{id}` — first-party and org templates; tasks with relative dates (`offsetDays` from an anchor date).

Server routes in `routes/plan.ts`; client service in `services/plan/`. Writes that touch org access go
through the server, as with `routes/elevateAccess.ts`.

Indexes: `(ownerUid, status, dueAt)`, `(helperUids array-contains, status, dueAt)`, `(projectId, status, order)`.

## 13. Templates at launch

Elevate first, because churches and nonprofits are the paying wedge:
Easter Sunday · Christmas services · VBS week · Sermon series · Church event · Volunteer onboarding ·
Grant application · Fundraiser · Capital campaign.

Then creators and everyone else: Short film · Podcast season · Album release · Product launch ·
Semester / unit plan · Moving house · Wedding.

## 14. Rollout

| Phase | Ships | Done when |
|---|---|---|
| **1 · Personal** | Personal Space, tasks, projects, quick add, Today, List, Board, the check animation, offline. | One person can run their week in Plan and enjoys it. |
| **2 · Teams** | Org and department Spaces, sharing, assignees, comments, cheers, Calendar view, daily digest. | A church staff runs Easter planning in Plan. |
| **3 · Connected** | "+ Plan" in every tool, meeting action items, Chat, Drive, Tela embeds, templates, Tela living status (print, email to printer, print partner API). | Tasks arrive from other tools without retyping. |
| **4 · Aria + Timeline** | Break-it-down, morning brief, slipping alerts, balance, Timeline with dependencies, weekly wrap, seasons. | A leader plans a full season from one prompt and adjusts on the timeline. |

_Status 2026-11-29: phases 1 and 2 done (daily digest rides the 15-minute email cron; assignment alerts go to the bell). Phase 3 first slice done: + Plan from Chat and meeting recaps, Tela status strip + print stages, server work signals + print-partner endpoint, templates. Still open in phase 3: Drive attachments, Tela task-list embeds, Stage run-of-show → checklist, Grants/Teacher Hub/Tickets hooks, sending a Tela doc to a print shop by email, and a real print partner. Space ids: `u_<uid>`, `o:<orgId>`, `d:<orgId>:<deptId>` (services/plan/spaces.ts)._

## 15. Open questions for Kenne

1. Name: keep **Plan**, or something with more personality?
2. Pricing: personal Plan free for everyone; are org Spaces part of the org plan, or a Plajah+ feature?
3. Where it sits in navigation: its own sidebar entry, or inside the Tela workspace?
4. Should students (Teacher Hub) get Plan in phase 2, or wait?
5. Do we import from Trello, Asana, Planning Center, and Google Tasks at launch?
