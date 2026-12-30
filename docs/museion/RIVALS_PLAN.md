# Matching the deeper tools, and making it a joy

Written 29 December 2026, updated 30 December.

## Where it stands

Built, but not live yet and not tried by a real lab:

| Step | Built | Still missing |
|---|---|---|
| 1. Leaving OSF | OSF importer, reviewer link that hides names, project sent to Zenodo as a draft with its DOI set aside, file previews inside the project | A real Zenodo or private OSF key has not been tried |
| 2. Notebook | Pages in Tutto, signing and witnessing, protocols with versions, samples with barcodes and labels, freezer maps, DNA sequence files | Outside check for 21 CFR Part 11 |
| 3. Statistics | 22 curves, analysis of variance, survival, counts and correlation, sample size, mixed models, block diagrams and exact algebra. Statistics are checked against R | Ordered outcomes and extra zeros |
| 4. References and code | Python and R, one reference list, BibTeX, RIS and Zotero, a check that each reference is real, LaTeX in through the Prism importer, citing as you type in Tutto, thousands of journal styles with footnotes, LaTeX out | Page numbers inside a citation |
| 5. Integrity | Repeated pictures inside one paper, a review record you can save, reviewers matched to papers, AI use recorded | Nothing planned |
| 6. Engineering | Assemblies with moving joints, a standard parts library, clash check, parts list, STEP files, strength under steady loads, and checking whole drawing sets (`docs/DRAWING_CHECK.md`) | The rest is in `docs/CAD_BIM_ENGINEERING_SUITE_PLAN.md` |

A Research home page, a Research door on the front page, and chat, calls and boards inside each project tie these together.

## The short version

Specialist tools are deeper than us in most single areas. We won't pass all of them by copying each one. We can win because **their users complain about the same eight things**, and most of those come from work being split across tools that don't talk to each other. Plajah already has plans, notes, live data, maths, drawings, credit and proof in one place.

So the plan is: **go deep where a lab spends its day, connect where someone else has already won, and fix the eight complaints everywhere.**

Build in this order:

1. **What people leaving OSF need** (before 19 February)
2. **A notebook a lab can live in**
3. **Statistics that explain themselves**
4. **References and code, by connecting**
5. **Image checks and rewarded review**
6. **Engineering depth**

## The eight complaints, and our answer to each

These come from user reviews, support forums, university surveys and published studies. Sources are in the tables below.

| What people say, in our words | Who about | Our answer: the rule we build by |
|---|---|---|
| They can't find their own work | Benchling, RSpace, SciNote, eLabFTW | **One search box** across notes, files, data, figures, drawings and people. It answers while you type |
| It took weeks to set up | Benchling, RSpace, eLabFTW | **Useful in five minutes.** No setup screen. You start by writing, pasting or dropping a file |
| It crawls with big files | Benchling, LabArchives, Revit, Onshape, RStudio, Zenodo | **Never freeze.** Heavy work runs in the background. Each feature ships with a large test file it must handle |
| Leaving costs them something | Benchling, LabArchives, RSpace, Revit, OpenAI Prism | **One button takes everything**, in formats other tools open. Tested on every release |
| The price jumped | MATLAB, GraphPad, Fusion, Protocols.io, Academia.edu | **The price is on the page.** No surprise renewals, and nothing you made is ever locked |
| It doesn't work offline or together | LabArchives, eLabFTW, RSpace, Fusion, Zotero | **Write at the bench with no signal**, and two people can edit at once |
| They can't reproduce this | Jupyter, GraphPad, Elicit | **Every number knows where it came from.** Click it to see the data, steps and version |
| Its answers had to be rechecked | Kosmos, Elicit, Proofig, iThenticate | **Show the evidence, never a verdict.** Say what was not checked |

## What makes it feel like fresh air

Joy here means less dread, not more decoration.

- **Start from the work.** Drop in a photo of a page, a spreadsheet or an instrument file, and it becomes a tidy entry that you confirm.
- **One next step.** Every project shows one suggestion. Everything else waits until you look for it.
- **Nothing is lost.** Every version is kept, undo always works, and credit is permanent.
- **See it move.** Change a number and the chart, circuit or bridge responds at once. We have the renderer for this and most rivals don't.
- **Notice good work.** "Your result was repeated by a lab in Leiden" is worth more than a badge.
- **Quiet by default.** No daily emails, no streaks, no feed inside the workspace.

**How we'll know:** a new person makes their first real entry in five minutes without help, and returns the next week by choice.

## Area by area

"Connect" means we work well with their tool instead of rebuilding it.

### 1. What people leaving OSF need

Rivals: OSF, [ResearchBox](https://datacolada.org/137), Zenodo, Dataverse, Figshare.

| They are deeper in | Their users struggle with | We build |
|---|---|---|
| DOIs and long-term storage (Zenodo is run from CERN) | [Slow pages and failed uploads](https://blog.zenodo.org/2026/09/15/2026-09-15-stability-and-performance-updates/), which Zenodo itself reports | **Connect:** deposit a finished project in the team's own Zenodo account and get the DOI back |
| Private links for reviewers | [No current option does all OSF did](https://getsyeducated.substack.com/p/life-after-osf-how-and-where-to-share) | A link that hides names, can be switched off, and opens with no account |
| Folders and previews | [Files dropped without warning](https://github.com/IQSS/dataverse/issues/12795) in Dataverse | Files inside the project, with previews, and a count that must match before we say "done" |

**Done when** a lab moves from OSF, gets reviewed without its names showing, and has a DOI, all in one afternoon.

### 2. A notebook a lab can live in

Rivals: Benchling, LabArchives, RSpace, SciNote, eLabFTW, Protocols.io. **This is our biggest gap, and where labs spend most of their day.** When this was written, our lab log was short text only.

| They are deeper in | Their users struggle with | We build |
|---|---|---|
| Pages with tables, images and files | [Lag in large notebooks, limited export](https://scientistinprogress.com/blog/benchling-review/) (a blogger with affiliate links) | Notebook pages on Tutto, our document editor, sealed when finished |
| Witnessed signing for regulated labs | [Hard to search and structure](https://www.rc.fas.harvard.edu/wp-content/uploads/2026/07/DISSEMINATION-COPY_-RSpace-Support-Group-Summary-Report.pdf) (Harvard's RSpace pilot, small survey) | Sign and witness, dated in our public record. Formal compliance (21 CFR Part 11) needs outside checking |
| Samples, freezers and barcodes | [Awkward inventory](https://thebesteln.com/eln/benchling/) (via a directory that earns from referrals) | Samples tied to the entries that used them, reusing Plajah's own barcode and stock tools |
| Step-by-step protocols with versions | [Free private protocols cut to two](https://ucsd.libguides.com/biolabs) at Protocols.io for one university | Protocols you tick off at the bench. Changes on the day are recorded as changes |
| DNA design and cloning (Benchling) | | **Connect first:** open and show standard sequence files. Build design tools only if pilot labs ask |

**Done when** one pilot lab stops using its paper notebook for a month.

### 3. Statistics that explain themselves

Rivals: [GraphPad Prism](https://www.graphpad.com/features), RStudio, MATLAB, Mathematica. Compute has 169 formulas and live charts. Guided curve fitting, analysis of variance and survival curves were added on 29 December.

| They are deeper in | Their users struggle with | We build |
|---|---|---|
| 100+ curve fits, survival, mixed models (GraphPad) | [Cost](https://www.graphpad.com/how-to-buy): $265 to $360 a year. [Manual steps and no full trail](https://wildtypeone.substack.com/p/are-we-kissing-graphpad-prism-goodbye) (author promotes a rival) | "What are you comparing?" picks the test, checks it is fair to use, and writes the methods sentence |
| Publication figures | | Journal-ready export, colour-blind safe, with the data attached |
| Block-diagram simulation (Simulink) | Licence and add-on cost | Join simulations as blocks, running live in our renderer |
| Exact algebra (Mathematica) | Steep syntax | Solve and simplify, typed as you'd write it by hand |

Every method must match published reference results before it ships, and the page shows that check.

**Done when** a biologist analyses a real experiment without help and a statistician finds nothing wrong.

### 4. References and code, by connecting

Rivals: Zotero, Jupyter, Google Colab.

| They are deeper in | Their users struggle with | We build |
|---|---|---|
| One-click capture and 8,000+ journal styles (Zotero) | [Slow Word citations on Mac](https://forums.zotero.org/discussion/133172/), and [co-editing damage](https://forums.zotero.org/discussion/comment/518266/) | **Connect:** cite from your Zotero library inside Tutto, where two people can edit safely. Don't rebuild Zotero |
| Any language, any library (Jupyter) | [Only 1,203 of 27,271 biomedical notebooks ran cleanly](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10783158/) | Run Python and R beside our own maths, always top to bottom, with versions saved |
| Graphics processors (Colab) | [Paying users can't get the ones they want](https://github.com/googlecolab/colabtools/issues/6014) | **Use the reader's own graphics card first, then rent by the hour.** See below |

Python and R use open-source engines (Pyodide and webR), approved on 29 December. They are free but not our own code.

**Rented graphics cards could be a real advantage.** The price list already has cloud graphics cards at $1.29, $2.49 and $3.99 an hour, marked "coming soon". Colab's users complain about not getting the card they paid for, so our promise would be plain: the card you chose, the price per hour on screen, a spending limit you set, and it stops by itself when idle.

- **What it is for:** training models, protein folding, microscope pictures, large simulations. Python and R in the browser can't use a graphics card today.
- **Before selling it:** confirm what the machines cost us, since the list prices rest on assumed costs. Build the runner that starts a sealed machine, sends the files, streams results back and shuts down.
- **Keep it optional.** Everything else in Museion must work without it.
- **Later:** let a grant or department pay, and connect a lab's own cluster.

### 5. Integrity and review

Rivals: [Proofig](https://www.proofig.com/) (now also checks references and statistics), Imagetwin, iThenticate, Clear Skies, ResearchHub, F1000Research, PREreview.

| They are deeper in | Their users struggle with | We build |
|---|---|---|
| Finding reused images in 180M+ published ones | [Weak on AI images, false alarms on older ones](https://www.timeshighereducation.com/news/new-tools-help-detect-fraudulent-images-scientific-papers) | Repeats within one paper or project, shown side by side for a person to judge. We can't match their library and should say so |
| Full-text plagiarism matching (iThenticate) | [$125 per manuscript](https://www.ithenticate.com/pricing) | **Skip it.** It depends on licensed publisher text |
| Journal standing and reviewer payment | [Under 2% of preprints get reviewed](https://pmc.ncbi.nlm.nih.gov/articles/PMC10903809/) | Reviews that count: on your permanent credit record, and matched to people who offered |

Our edge is catching trouble *before* publication, because we saw the data arrive. No checker of finished papers can do that.

**Done when** a lab runs it on its own draft and thanks us for what it found.

### 6. Engineering depth

Rivals: Revit, AutoCAD, Fusion, SolidWorks, Onshape, KiCad, LTspice. We have drawing, walls and rooms, building files, structural tests and circuit simulation. These rivals have decades of depth, so we don't try to replace them for professional firms yet.

| They are deeper in | Their users struggle with | We build |
|---|---|---|
| Parametric parts, large assemblies | [Lag on large linked models](https://forums.autodesk.com/t5/revit-mep-forum/revit-workflow-lagging-pc-slows-down-need-better-specs/m-p/13663449/highlight/true) | Assemblies with moving joints, for lab equipment and prototypes first |
| Native file formats | [Revit can't save to an older version](https://autodesk.com/support/technical/article/Backwards-compatibility-of-Revit-with-earlier-releases-of-the-software) | Open and save the common exchange formats, tested both ways |
| Huge parts libraries (LTspice, KiCad) | [Fragmented libraries](https://forum.kicad.info/t/issue-tracker-feedback-and-usability-suggestions-for-kicad-development/71570) | Read their libraries, and search by what the part does |
| Always-on cloud (Fusion) | [About 48 hours locked out](https://forums.autodesk.com/t5/fusion-support-forum/fusion-offline-health-dashboard-clear/td-p/14158809) in June 2026 | Keeps working offline |

**Our lane:** the researcher or student who needs to design, test and explain one object, not the firm drawing a hospital.

### AI research workspaces

This group moves fastest. OpenAI's Prism [is closing](https://help.openai.com/en/articles/20001615-prism-to-codex-migration-guide), with projects deleted on 1 February 2027. [Papers AI](https://www.digital-science.com/press-releases/digital-science-launches-papers-ai-researcher-workspace/), from the team behind Overleaf, launched in August and is **the closest rival to our workspace**. Claude Science and Edison Kosmos run long analyses for you.

- **Don't race them on AI.** Everything in Museion works without it, and that is a selling point.
- **Be where their output lands.** Bring in an AI-made analysis, mark what the AI did, and record which person checked it. Kosmos's own paper puts its [interpretations at 57.9% accurate](https://arxiv.org/html/2511.02824v2), so that check matters.
- **Learn from Papers AI's writing.** It handles Word, LaTeX and Markdown together. LaTeX in and out belongs in step 2.
- **Prism importer: built 29 December.** People must ask OpenAI for their projects by 1 January 2027, and the files can be brought in any time after that. It has not been tried on a real OpenAI export.

### Research networks

ResearchGate and Academia.edu have the people, and we can't copy that. Their users report [lockouts with no reply](https://www.trustpilot.com/review/www.researchgate.net) and [surprise charges](https://pl.trustpilot.com/review/academia.edu). Grow through projects instead: each invited collaborator is a real connection.

## What to say no to

- Being a certified system for drug companies, until a customer pays for the audit
- Plagiarism matching, and our own DOI agency
- A feature that wins a comparison table but no pilot lab asked for

## How we stay honest

After each step, one outside expert compares us with the rival on a real task. We publish the result, including where we lose. Researchers trust that more than any claim.

## What could go wrong

- **Too much at once.** One step at a time, each finished with a real lab, beats six half-built ones.
- **No users yet.** Every ranking above is from other tools' reviews. The first five labs may reorder it, and should.
- **Weak evidence in places.** G2 and Capterra blocked direct reading, so points about SciNote, MATLAB and AutoCAD come from summaries. Some sources are old or sell a rival. Recheck before quoting any of this in public.
