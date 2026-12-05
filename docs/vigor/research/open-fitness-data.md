# Open fitness data for 8.8 Vigor and Health & Wellness

Checked 2026-12-04. This is research, not legal advice. No dataset was downloaded.

How to read the "Checked" column:

- **Read**: the licence or terms page itself was fetched and says this.
- **Search**: only a search result summary or a third party says this. Treat as unverified.
- **Unverified**: could not be established.

Page reads went through a fetch tool that summarises pages. Before relying on any licence commercially, have a person open the page and save a dated copy.

## 0. Act on this first

1. **The Health & Wellness fitness tab already shows wger content with no attribution.** `components/PlajahHealthFitnessView.tsx` (lines 115-146 and 474-499) displays wger names, descriptions (cut to 200 characters) and the first image. It reads no `license` or `license_author` field and shows no credit or licence link. The CC BY and CC BY-SA licences on that content require both.
2. **wger's images are not all clean.** In one page of 40 image records (ids from offset 360, of 402), 7 were flagged `is_ai_generated`, 2 were credited to `yuhonas/free-exercise-db` (a set of unknown origin, see 1.2), 1 was credited to `gemini`, and 12 had no author. Filter before display.
3. **free-exercise-db images should not be used.** Its maintainer says he does not know where they came from.
4. **FM 7-22 is not entirely government-owned.** It reproduces third-party material by permission, including Pose Method running drills (copyright 2020 Pose Method Publishing).
5. **Vigor has no recorded push-up or plank**, and no openly licensed, commercial-safe set found here clearly fills that gap. Recording your own trainer is the clean route.

## 1. What the app has now

| Item | State |
|---|---|
| Exercise library | 15 hand-written moves in `services/vigor/exercises.ts` (name, 3 cues, safety line, muscles, anatomy mesh match). Not yet reviewed by a certified trainer. No equipment moves beyond a chair. |
| Programming | `services/vigor/schedule.ts`: Foundations 2x8, Build 3x10, Strong 3x12, with holds and rests. No cited source. |
| Motion | 2 recorded clips in `services/vigor/mocapClips.json` (CMU 86_08 squat, CMU 14_14 jumping jack); 13 moves code-driven. Credit shown on screen. |
| Local mocap | 425 CMU FBX takes at `D:\Plajah Models\mocap\cmu-fbx\animations` (a subset of the 2,548 its README describes). Includes unused 14_06, 49_02, 69_70, 69_71, 86_01, 86_02. |
| Other CMU use | `public/motion/*.bvh` (martial arts), Kaiju dances, Era Clash. Rights note in `public/motion/RIGHTS.md`. |
| Health & Wellness | Live wger API calls; workout log (sets, reps, weight) in localStorage only; MedlinePlus search. |
| Not present | MET values or calorie estimates, activity-guideline targets, progression logic, task-specific programmes. |
| Doc defect | `docs/vigor/vigor-channel.md` line 32 shows the mocap path as `cmu-fbxnimations`; a control character replaced `\a`. The real path is `cmu-fbx\animations`. |

## 2. Exercise databases

| Source | Licence | Commercial / redistribute | Duties | Size, format | Checked, and notes |
|---|---|---|---|---|---|
| [wger](https://github.com/wger-project/wger) data | Per entry: [CC BY-SA 3.0, CC BY 4.0, CC BY-SA 4.0, CC0, ODbL](https://wger.de/api/v2/license/?format=json) | Yes / yes, under each entry's terms | Credit author, link licence, state changes; ShareAlike on adapted text and images | [979 exercises](https://wger.de/api/v2/exerciseinfo/?format=json), [402 images](https://wger.de/api/v2/exerciseimage/?format=json), [176 videos](https://wger.de/api/v2/video/?format=json); REST JSON | **Read** (licences, API fields). App code is AGPL-3.0+, so call the API but do not copy code. wger.de terms of service page sits behind a bot check and was **not read**. Image provenance is mixed (section 0). Many older images are credited to Everkinetic. |
| [Everkinetic data](https://github.com/everkinetic/data) | CC BY-SA 4.0 (repo) | Yes / yes | Credit, ShareAlike | Illustrations plus `exercises.json`; count **unverified** | **Read** (repo page). Whether the licence covers the drawings separately is not spelled out. |
| [free-exercise-db](https://github.com/yuhonas/free-exercise-db) | [Unlicense](https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/LICENSE.md) on the repo | Claimed yes, **not reliable** | None stated | 800+ exercises, JSON plus photos | **Read**. Maintainer on [image origin](https://github.com/yuhonas/free-exercise-db/issues/2): no idea, use at own risk. In [issue 13](https://github.com/yuhonas/free-exercise-db/issues/13) users say some appear to come from ExRx.net (their claim, not proven). Text is inherited from exercises.json with no stated origin. A public-domain label cannot grant rights the publisher never had. |
| [wrkout/exercises.json](https://github.com/wrkout/exercises.json) | Unlicense on the repo | Claimed yes, **doubtful** | None stated | JSON plus images; repo count not stated | **Read**. Source of text and images not stated. Parent of free-exercise-db. The larger wrkout.xyz set (2,500+ exercises) has **unverified** terms. |
| [ExerciseDB](https://github.com/ExerciseDB/exercisedb-api) (AscendAPI) | Repo AGPL-3.0; hosted data under separate terms of use | Free V1 reported non-commercial (**Search**) | Attribution reported (**Search**) | Claims 11,000+ exercises, 15,000+ videos, 20,000+ images | Repo page **read**; the [terms](https://oss.exercisedb.dev/docs) text could **not** be read. Media ownership not stated. |
| [hasaneyldrm/exercises-dataset](https://github.com/hasaneyldrm/exercises-dataset) | MIT for code and text; media is (c) Gym visual | Media: no, without Gym visual permission | Gym visual terms | 1,324 exercises, GIFs, 6 languages | **Search**. Text origin unverified. |
| [MuscleWiki API](https://api.musclewiki.com/api-terms) | Proprietary API terms | Paid plans only; no competing dataset | Attribution disclosure; no AI training without permission | Video demonstrations | **Search**. Not open data. Caching rights unverified. |
| [API Ninjas](https://api-ninjas.com/terms) | Proprietary | Free tier non-commercial; paid commercial while subscribed | No redistribution of access | Size unverified | **Search**. Not open data. |

**What each would add.** wger adds breadth (equipment lifts, translations) that the 15 Vigor moves lack, and the app already calls it. None of these gives Vigor motion, and none replaces trainer review.

**ShareAlike in practice.** Keep wger text in its own fields with licence and author attached. If you edit or translate a BY-SA description, publish that edited text under BY-SA. Do not blend it into Plajah's own cue scripts. ODbL carries its own share-alike duty for derived databases.

## 3. Training knowledge

Facts and numbers (a set range, a weekly minute target) are generally not copyrightable; the wording, tables, figures and photos are. So a non-commercial paper can inform your own programming and be cited, but its text and graphics should not be copied. Confirm this reading with counsel.

### 3.1 Activity guidelines and MET values

| Source | Licence | Commercial / redistribute | Duties | Coverage, format | Checked, and notes |
|---|---|---|---|---|---|
| [Compendium of Physical Activities](https://pacompendium.com/) (Adult, Older Adult, Wheelchair) | Site permission statement; no formal licence | Yes: the site says they are free for commercial purposes. Redistribution not addressed in words | Cite; do not change MET values or combine activities with different MET levels | Web tables and PDF. [Older Adult](https://pacompendium.com/older-adult-compendium/): 99 coded activities on a 2.7 ml/kg/min baseline. Adult count unverified | **Read**. The [journal article](https://pmc.ncbi.nlm.nih.gov/articles/PMC10818145/) of the 2024 Adult update is CC BY-NC-ND, so take values from the website, not the article. Emailing the team for written confirmation is cheap. |
| [CDC activity guideline pages](https://www.cdc.gov/physical-activity-basics/guidelines/index.html) | [Mostly US public domain](https://www.cdc.gov/other/agencymaterials.html) | Yes / yes, with exceptions for contractor and third-party material | Credit CDC/HHS, no-endorsement disclaimer, substance unchanged, say it is free on CDC's site; no logos | Web | **Read**. |
| [Physical Activity Guidelines for Americans, 2nd ed.](https://odphp.health.gov/our-work/nutrition-physical-activity/physical-activity-guidelines) | US federal work | Expected yes | Cite; no endorsement | PDF; the hub also lists a 2027 supplement | Reuse statement itself **unverified** (policy page 404, PDF too large to fetch). Check third-party figures. |
| [WHO guidelines on activity and sedentary behaviour (2020)](https://www.ncbi.nlm.nih.gov/books/NBK566045/) | CC BY-NC-SA 3.0 IGO | **No** without [permission](https://www.who.int/about/policies/publishing/copyright) | Attribution, ShareAlike | PDF and web | WHO commercial-permission rule **read**; document licence line **Search**. Link and cite; use CDC or UK wording for on-screen text. |
| [UK CMO guidelines](https://www.gov.uk/government/publications/physical-activity-guidelines-uk-chief-medical-officers-report) | Presumed OGL v3 (GOV.UK default) | Presumed yes | OGL attribution | HTML; updated July 2026 | Licence line **unverified**. |
| [NHS website](https://www.nhs.uk/our-policies/terms-and-conditions/) | OGL v3 with NHS conditions | Yes; may not charge specifically for access to NHS content | Attribution, no endorsement; refresh rules for unchanged copies | Web, syndication | **Read**. Images, video and logos generally excluded. |

### 3.2 Strength and muscle-building programming

| Source | Licence | Commercial reuse of text/figures | What it gives | Checked |
|---|---|---|---|---|
| [Schoenfeld et al. 2021, repetition continuum](https://pmc.ncbi.nlm.nih.gov/articles/PMC7927075/) | CC BY | Yes, with attribution | Hypertrophy occurs across loads from about 30% 1RM; heavier loads favour 1RM strength | **Read** |
| [IUSCA hypertrophy position stand (2021)](https://doi.org/10.47206/ijsc.v1i1.81) | CC BY 4.0 | Yes, with attribution | Volume, frequency, load, rest guidance for athletes | **Search** (journal's licence policy) |
| [Currier et al. 2023, BJSM network meta-analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC10579494/) | CC BY-NC 4.0 | **No** | Multiset, higher-load work ranks top for strength | **Read**. Cite only. |
| [ACSM 2026 resistance training position stand](https://journals.lww.com/acsm-msse/fulltext/2026/04000/american_college_of_sports_medicine_position.21.aspx) | **Unverified** (page refused the fetch) | Assume no | Secondary summaries: about 10+ sets per muscle per week for hypertrophy; heavy loads and 2+ sessions for strength | **Search**. Read the paper before using numbers. |
| [OpenStax Anatomy & Physiology 2e](https://openstax.org/books/anatomy-and-physiology-2e/pages/preface) | CC BY-NC-SA | **No**; also bars generative AI use without permission | Anatomy | **Read** |

**Adds:** a cited basis for `LEVELS` and for a progression rule, which neither product has.

### 3.3 Task-specific and occupational

| Source | Status | Coverage | Checked, and notes |
|---|---|---|---|
| [US Army FM 7-22, Holistic Health and Fitness](https://home.army.mil/hood/5517/2115/1094/FM_7-22.pdf) | Approved for public release, distribution unlimited; US government work under [17 USC 105](https://www.law.cornell.edu/uscode/17/105.html), except third-party material | Periodised training, strength, running, recovery, sleep, nutrition | **Read** (text extracted). Acknowledgements list permissions from outside owners, including Pose Method running drills. "Public release" is not a copyright licence. Check the Source Notes per item; avoid Army insignia and any implied endorsement. Current change number unverified. |
| [ATP 7-22.02, Drills and Exercises](https://armypubs.army.mil/) | Public release (**Search**) | Illustrated drills; most useful for exercise descriptions | Copy refused the connection. Third-party notices **unverified**; check its acknowledgements before reusing text or pictures. |
| [NWCG Fitness and Work Capacity (PMS 304-2)](https://www.fs.usda.gov/t-d/pubs/htmlpubs/htm09512804/page06.htm) and [Work Capacity Test](https://www.fs.usda.gov/managing-land/fire/safety/wct) | US federal product, presumed public domain | Wildland firefighter conditioning and testing | **Unverified**: no notice read. 2009 edition. |
| [NIA exercise guide for older adults](https://www.nia.nih.gov/health/exercise-and-physical-activity) | Archived NIA pages say public domain unless marked otherwise | Endurance, strength, balance, flexibility; daily function | **Search** (archived snapshots); live policy page refused the fetch. Photos may differ. |
| [Growing Stronger (Tufts, hosted by CDC)](https://www.cdc.gov/physicalactivity/downloads/growing_stronger.pdf) | (c) 2002 Tufts; printed notice allows free copying with credit and **no content changes** | Older-adult strength progression | **Search**. Not public domain; commercial and adapted use unclear. |
| NFPA 1583, IAFF fitness material | Copyrighted | Firefighter fitness | **Search**. Do not copy without a licence. |
| NSCA tactical material | Assume copyrighted | Tactical strength and conditioning | **Unverified**. |

No openly licensed sport-by-sport conditioning library was found. Marine, Navy and Air Force manuals were not checked.

## 4. Motion capture

| Source | Licence | Commercial | Redistribution, duties | Exercise content, format | Checked |
|---|---|---|---|---|---|
| [CMU Graphics Lab](http://mocap.cs.cmu.edu/) | Own terms ([site](http://mocap.cs.cmu.edu/), [FAQ](http://mocap.cs.cmu.edu/faqs.php)) | Yes, in sold products | May copy, modify, redistribute; **no direct resale, even converted**; acknowledgement text with NSF EIA-0196217 | **Yes**, see list below. ASF/AMC, C3D; third-party BVH/FBX | **Read**. FBX mirror by RancidMilk via cgspeed: converter terms unverified. |
| [Zenodo gait and fitness set](https://zenodo.org/records/19720803) | CC BY 4.0 | Yes | Credit | **Yes**: squats, lunges, high knees, jumping jacks, walking, running; 21 people; optical C3D at 120 Hz plus video; about 1.1 GB | **Read**. No consent or ethics statement on the page: ask the authors before shipping. Markers need solving onto a skeleton. |
| [MM-Fit](https://mmfit.github.io/) | Zenodo [video+depth](https://zenodo.org/records/7607736) and [video](https://zenodo.org/records/7672767): CC BY 4.0 | Yes for those records | Credit | **Yes**: squats, push-ups, lunges, shoulder press, rows, sit-ups, tricep extension, curls, lateral raise, jumping jacks. Camera 2D/3D pose estimates; about 40 GB per record | **Read**. The licence of the pose and sensor files is **not stated** (the repo's [MIT](https://github.com/KDMStromback/mm-fit/blob/master/LICENCE.txt) text covers software). Single-camera estimates, not optical mocap. People on video; consent not stated. |
| [ACCAD / Ohio State](https://accad.osu.edu/research/motion-lab/mocap-system-and-data) | CC BY 3.0 | Yes | Credit | Exercise content **unverified** | **Read** (licence) |
| [100STYLE](https://zenodo.org/records/8127870) | CC BY 4.0 | Yes | Credit | **No exercises of note**: stylised locomotion. BVH | **Read** |
| [Mixamo](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) | Adobe terms | Reported yes when embedded in a product | No redistributing raw files; no AI training (reported) | Has some exercise animations (count unverified). FBX | Adobe page refused the fetch: **unverified**. Risk: web apps serve animation files to the browser. |
| [Fit3D](https://fit3d.imar.ro/legal) | IMAR non-commercial | **No** | No third-party sharing; no commercial training | Heavy fitness content | **Read** |
| [AMASS](https://amass.is.tue.mpg.de/license.html) | MPI non-commercial | **No** | No sharing; no commercial training | Aggregate set; some exercise | **Read** |
| [FLAG3D](https://andytang15.github.io/FLAG3D/License_FLAG3D.pdf) | Signed research agreement | **No** | No distribution | Fitness | **Search** |
| [REHAB24-6](https://zenodo.org/records/13305826) | CC BY-NC 4.0 | **No** | | Push-ups, lunges, squats | **Read** |
| [SFU](https://mocap.cs.sfu.ca/) | Research only | **No** commercial products or resale | | Mixed | **Read** |
| [LaFAN1](https://github.com/ubisoft/ubisoft-laforge-animation-dataset/blob/master/license.txt) | CC BY-NC-ND 4.0 | **No** | | Locomotion, actions | **Read** |
| [Bandai Namco](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset) | CC BY-NC 4.0 (the repo page; `docs/PLAJAH_MOTION_LAB_ACQUISITION_BRIEF.md` says NC-ND) | **No** | | Not fitness | **Read** |
| [Motion-X](https://motion-x-dataset.github.io/static/license/Motion-X%20License.pdf) | CC BY-NC-SA 4.0 | **No** | | Large mixed | **Search** |
| HumanML3D | Text reported MIT; motion drawn from AMASS and HumanAct12 | Treat as **no** | | Mixed | **Search** |
| [KIT](https://motion-database.humanoids.kit.edu/faq/), [HDM05](https://resources.mpi-inf.mpg.de/HDM05/) | Not stated / page refused | **Unverified** | | Mixed | Do not use without written terms |

Not checked: Human3.6M, NTU RGB+D, EC3D, Fitness-AQA, InfiniteRep.

### CMU takes worth baking

Descriptions from a [mirror of the CMU index](https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/cmu-mocap-index-text.txt). Descriptions do not show clip quality; each needs viewing.

| Take | Content | On D: now |
|---|---|---|
| 14_06 | jumping jacks, jog, squats, side twists, stretches | Yes |
| 86_02 | walk, squats, run, stretch, jumps, punches | Yes |
| 49_02 | jump up and down, hop on one foot | Yes |
| 69_70, 69_71 | walk, squat, pick up object, set down (daily function) | Yes |
| 13_29, 13_30 | jumping jacks, side twists, bend over, squats | No |
| 22_14 | alternating squats | No |
| 144_11 | left lunges | No |
| 144_30 to 144_32 | sun salutation (may contain plank and fold positions; unchecked) | No |

No CMU description pairs "push" with "up", or mentions sit-ups or yoga by name.

**Own capture** (a trainer under a signed release, using the repo's capture room or pose-from-video tools) covers push-up, plank, bird dog, bridge and the rest with no third-party licence.

## 5. Ranked list

### Use now

1. **CMU mocap.** Bake 14_06, 86_02, 49_02, 69_70; keep the on-screen credit; never offer the data as a product.
2. **CDC guideline content.** Weekly targets for adults, older adults and children, with credit and the no-endorsement line.
3. **Compendium MET values** from pacompendium.com: calorie estimates in the tracker and intensity labels on classes. Cite; keep values unaltered.
4. **Schoenfeld 2021 (CC BY)** as the cited basis for rep and load guidance; add the IUSCA stand after confirming its licence line.
5. **Own-written exercise text and own-recorded motion**, trainer reviewed.

### Use with conditions

6. **wger.** Fix attribution first. Store author and licence per item and per image; drop AI-generated, author-less and free-exercise-db-credited images; keep BY-SA text separate.
7. **Everkinetic illustrations**: credit plus ShareAlike.
8. **FM 7-22 / ATP 7-22.02**: write your own wording from the government-authored parts; exclude third-party items; no insignia.
9. **NIA, NWCG, NHS, UK CMO**: confirm each document's notice; take no photos or logos by default.
10. **Zenodo gait/fitness set (CC BY 4.0)**: ask about consent, then solve markers for squat and lunge.
11. **MM-Fit videos (CC BY 4.0)**: internal form reference or pose testing; get written terms for pose files before baking.
12. **ACCAD (CC BY 3.0)**: after checking it holds anything useful.
13. **Mixamo**: only after a person reads Adobe's terms and confirms web delivery is acceptable.
14. **Currier 2023, WHO, Growing Stronger, ACSM**: cite and link; do not reproduce.
15. **Paid APIs (MuscleWiki, API Ninjas)**: a commercial purchase, not open data.

### Do not use

16. free-exercise-db and wrkout/exercises.json images and verbatim text.
17. ExerciseDB free tier media; hasaneyldrm GIFs; any scraped GIF set.
18. Fit3D, AMASS, FLAG3D, REHAB24-6, SFU, LaFAN1, Bandai Namco, Motion-X, HumanML3D, UMONS-TAICHI.
19. KIT, HDM05 and the unchecked sets, until written terms exist.
20. NFPA and IAFF text; OpenStax text and figures.

## 6. Open questions

- wger.de terms of service (blocked to automated reading).
- Written confirmation from the Compendium team that in-app redistribution of the table is covered.
- Third-party notices in ATP 7-22.02.
- Consent terms for the two CC BY exercise sets.
- Certified trainer review, already listed as a pre-air requirement.
