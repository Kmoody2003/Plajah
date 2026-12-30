# Museion accessibility report (draft)

Checked 29 December 2026 against WCAG 2.2 AA, which includes the WCAG 2.1 AA rules that the US ADA Title II web rule names.
This is our own check. No outside tester has reviewed it, and nobody has yet used it with a screen reader. Do not send it as a finished VPAT.

**Why campuses ask.** Most US public universities must meet WCAG 2.1 AA by 26 April 2027 (smaller public bodies by 26 April 2028). They will ask us for this report.

## What was checked

A program (`labs/a11y/audit.ts`) read every visible element on these screens, on a desktop size. The four project tabs were also read at phone size.

- Museion front page, with all 16 fields, formulas and simulations
- Research: projects, requests, what I offer, campus
- One project: plan, live data, team, record
- Peer Review
- CAD room: plan, 3D, all six side panels, and the handover, sheets, route, test and archive windows
- The circuit diagram reader

It looks for missing names and labels, faint text, small targets, broken heading order, things the keyboard cannot reach, and sideways scrolling.
By hand in the browser: keyboard focus shows, and the five CAD windows take focus, close with Escape and give focus back.

## What was found and fixed

| Problem | Rule | Now |
|---|---|---|
| Sliders in the simulations had no name | 4.1.2, 3.3.2 | Named, and they say their unit |
| Faint grey text on the front page and in the CAD room | 1.4.3 | 4.5 to 1 or better |
| White text on light blue and amber buttons | 1.4.3 | Darker buttons |
| Space stream sources written in dark brand colours | 1.4.3 | Light text with a coloured edge |
| The 3D view had no name | 1.1.1 | Says which model it shows |
| Layer rows and eye buttons were too small | 2.5.8 | 24 pixels or more |
| A heading level was skipped on the project page | 1.3.1 | In order |

After the fixes the program reported nothing on the front page, the project page's first tab, the plan view and the six CAD panels. The lab pages have no main region because they lack the app around them. That must be checked in the real app.

## Where it stands, rule by rule

| Rule | Standing | Notes |
|---|---|---|
| 1.1.1 Text for pictures | Partly | Drawings and 3D views have a name, not a full description. Room and element tables carry much of the same information |
| 1.2 Captions and audio | Not checked | Applies to videos linked from the front page |
| 1.3.1, 1.3.2 Structure and order | Supports, by program | Reading order not heard with a screen reader |
| 1.4.1 Colour alone | Not checked | The hours-of-sun map has a table for windows. The ground colours do not |
| 1.4.3 Contrast | Supports, by program | Text over photographs needs a person |
| 1.4.10 Reflow | Supports on the screens tried | |
| 1.4.11 Contrast of lines and icons | Not checked | |
| 2.1.1 Keyboard | Partly | Drawing by hand needs a pointer. Typed commands cover the main drawing tools |
| 2.1.2 No keyboard trap | Supports in the CAD windows | |
| 2.3.3 Motion | Partly | The front page respects the reduce-motion setting. Simulations can be paused |
| 2.4.3, 2.4.7 Focus order and visible focus | Supports on the screens tried | |
| 2.5.7 Dragging | Partly | Points on a road can be typed. Turning a 3D view needs dragging, though set views have buttons |
| 2.5.8 Target size | Supports, by program | |
| 3.3 Errors and labels | Supports, by program | |
| 4.1.2 Name, role, value | Supports, by program | |
| 4.1.3 Status messages | Not checked | |

## Left to do before anyone relies on this

1. Someone who uses a screen reader tries the main tasks: start a project, add data, read a record, review a paper.
2. Check at 200% and 400% zoom, and with Windows high contrast.
3. Check Tutto, Plan and Compute, which projects open into.
4. An outside tester signs off, then the official VPAT form is filled in.

Run it again: open a lab, then in the console `(await import('/labs/a11y/audit.ts')).audit()`.
