// Plajah Plan — project templates. Pick one, pick the big day, and every task lands on its date counting
// back from it ("3 weeks before Easter"). Elevate's work first (churches + nonprofits), then creators.
// Spec §13. Org-made templates come later; any finished project can already be reused (`reuseProject`).

import { addDays, blankProject, blankTask, fromYmd, newPlanId, toYmd, type PlanColor, type PlanProject, type PlanTask } from './model';
import { CANVAS_BRAND } from '../tela/telaBrand';

export interface TemplateTask { title: string; offset: number; checklist?: string[]; notes?: string; priority?: 'high' }
export interface PlanTemplate {
  id: string;
  name: string;
  group: 'Church & community' | 'Nonprofit' | 'Creators' | 'Life & school';
  color: PlanColor;
  blurb: string;
  /** What the anchor date is ("Easter Sunday", "Opening night"). */
  anchor: string;
  /** Suggested anchor date from today. */
  suggest: (today: Date) => Date;
  tasks: TemplateTask[];
}

/** Western (Gregorian) Easter Sunday — the anonymous Gregorian algorithm. */
export function easterSunday(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}
const next = (today: Date, make: (y: number) => Date) => { const d = make(today.getFullYear()); return d >= today ? d : make(today.getFullYear() + 1); };
const inWeeks = (today: Date, w: number) => addDays(today, w * 7);
/** First Sunday of Advent: the 4th Sunday before Christmas. */
export function adventSunday(year: number): Date { const xmas = new Date(year, 11, 25); return addDays(xmas, -((xmas.getDay() || 7) + 21)); }

export const PLAN_TEMPLATES: PlanTemplate[] = [
  {
    id: 'easter', name: 'Easter Sunday', group: 'Church & community', color: 'magenta', anchor: 'Easter Sunday',
    blurb: 'Services, music, volunteers, print and promo for Holy Week and Easter.',
    suggest: t => next(t, easterSunday),
    tasks: [
      { title: 'Set the Holy Week service schedule', offset: -56, priority: 'high' },
      { title: 'Choose the Easter sermon theme and scriptures', offset: -49 },
      { title: 'Pick songs and set rehearsal dates with the choir', offset: -42 },
      { title: 'Recruit greeters, ushers and parking volunteers', offset: -35, checklist: ['Greeters', 'Ushers', 'Parking', 'Kids ministry'] },
      { title: 'Plan the Easter egg hunt', offset: -35 },
      { title: `Design the Easter program in ${CANVAS_BRAND}`, offset: -28 },
      { title: 'Film and publish the Easter promo', offset: -21 },
      { title: 'Order flowers and decorations', offset: -21 },
      { title: 'Print programs and invite cards', offset: -14, checklist: ['Final proof', 'Send to printer', 'Pick up'] },
      { title: 'Load slides and lyrics into Stage', offset: -7 },
      { title: 'Full rehearsal (music + tech)', offset: -3, priority: 'high' },
      { title: 'Good Friday service', offset: -2 },
      { title: 'Easter Sunday services', offset: 0, priority: 'high' },
      { title: 'Thank volunteers and post the recap', offset: 2 },
    ],
  },
  {
    id: 'christmas', name: 'Christmas services', group: 'Church & community', color: 'green', anchor: 'Christmas Eve',
    blurb: 'Advent through Christmas Eve: music, candlelight, outreach and print.',
    suggest: t => next(t, y => new Date(y, 11, 24)),
    tasks: [
      { title: 'Plan the Advent sermon series', offset: -45 },
      { title: 'Pick Christmas music and set rehearsals', offset: -42 },
      { title: 'Plan the community outreach (meals, gifts)', offset: -35 },
      { title: 'Recruit candlelight service volunteers', offset: -28 },
      { title: 'Design and print the Christmas program', offset: -14 },
      { title: 'Decorate the sanctuary', offset: -10 },
      { title: 'Final rehearsal', offset: -2, priority: 'high' },
      { title: 'Christmas Eve candlelight service', offset: 0, priority: 'high' },
    ],
  },
  {
    id: 'advent', name: 'Advent series', group: 'Church & community', color: 'lilac', anchor: 'First Sunday of Advent',
    blurb: 'Four weeks of sermons, candle readers and devotionals.',
    suggest: t => next(t, adventSunday),
    tasks: [
      { title: 'Choose the series theme and four scriptures', offset: -28 },
      { title: 'Schedule candle-lighting readers', offset: -14 },
      { title: 'Write and design the devotional booklet', offset: -14 },
      { title: 'Week 1: Hope', offset: 0 }, { title: 'Week 2: Peace', offset: 7 }, { title: 'Week 3: Joy', offset: 14 }, { title: 'Week 4: Love', offset: 21 },
    ],
  },
  {
    id: 'vbs', name: 'VBS week', group: 'Church & community', color: 'orange', anchor: 'First day of VBS',
    blurb: 'Curriculum, volunteers, safety checks, snacks, crafts and the closing program.',
    suggest: t => inWeeks(t, 12),
    tasks: [
      { title: 'Choose the curriculum and theme', offset: -84 },
      { title: 'Open registration', offset: -56 },
      { title: 'Recruit and background-check volunteers', offset: -49, priority: 'high', checklist: ['Crew leaders', 'Teens', 'Kitchen', 'Check-in'] },
      { title: 'Order crafts and supplies', offset: -28 },
      { title: 'Volunteer training night', offset: -7 },
      { title: 'Decorate rooms', offset: -2 },
      { title: 'VBS week begins', offset: 0, priority: 'high' },
      { title: 'Closing program for families', offset: 4 },
      { title: 'Thank-you notes to volunteers', offset: 7 },
    ],
  },
  {
    id: 'sermon-series', name: 'Sermon series', group: 'Church & community', color: 'purple', anchor: 'First Sunday',
    blurb: 'Six weeks: outline, artwork, small-group guides and promo.',
    suggest: t => inWeeks(t, 4),
    tasks: [
      { title: 'Outline the series and scriptures', offset: -28 },
      { title: 'Series artwork and slides', offset: -21 },
      { title: 'Small-group discussion guides', offset: -14 },
      { title: 'Announce the series', offset: -7 },
      ...[0, 1, 2, 3, 4, 5].map(w => ({ title: `Week ${w + 1} sermon`, offset: w * 7 })),
    ],
  },
  {
    id: 'event', name: 'Church or community event', group: 'Church & community', color: 'cyan', anchor: 'Event day',
    blurb: 'Venue, volunteers, promo, run of show and follow-up.',
    suggest: t => inWeeks(t, 6),
    tasks: [
      { title: 'Book the venue and confirm the date', offset: -42, priority: 'high' },
      { title: 'Set the budget', offset: -40 },
      { title: 'Open sign-ups / tickets', offset: -28 },
      { title: 'Recruit volunteers', offset: -21 },
      { title: 'Promo: flyer, social posts, announcement', offset: -21 },
      { title: 'Write the run of show in Stage', offset: -7 },
      { title: 'Walk-through with the team', offset: -1 },
      { title: 'Event day', offset: 0, priority: 'high' },
      { title: 'Thank-yous and recap post', offset: 2 },
    ],
  },
  {
    id: 'volunteer-onboarding', name: 'Volunteer onboarding', group: 'Church & community', color: 'green', anchor: 'Start date',
    blurb: 'Welcome a new volunteer: forms, checks, training and a first-week buddy.',
    suggest: t => inWeeks(t, 2),
    tasks: [
      { title: 'Send the welcome message', offset: -14 },
      { title: 'Collect forms and run the background check', offset: -10, priority: 'high' },
      { title: 'Training session', offset: -3 },
      { title: 'Pair with a buddy for the first week', offset: 0 },
      { title: 'Check in after 30 days', offset: 30 },
    ],
  },
  {
    id: 'grant', name: 'Grant application', group: 'Nonprofit', color: 'orange', anchor: 'Deadline',
    blurb: 'From reading the guidelines to submitting and the thank-you.',
    suggest: t => inWeeks(t, 6),
    tasks: [
      { title: 'Read the guidelines and check eligibility', offset: -42 },
      { title: 'Gather org documents (990, budget, board list)', offset: -35, checklist: ['990', 'Budget', 'Board list', 'Letters of support'] },
      { title: 'Draft the narrative', offset: -28 },
      { title: 'Build the project budget', offset: -21 },
      { title: 'Internal review', offset: -10 },
      { title: 'Final edits and sign-off', offset: -5, priority: 'high' },
      { title: 'Submit the application', offset: -2, priority: 'high' },
      { title: 'Deadline', offset: 0 },
    ],
  },
  {
    id: 'fundraiser', name: 'Fundraiser', group: 'Nonprofit', color: 'magenta', anchor: 'Fundraiser day',
    blurb: 'Goal, sponsors, promo, the day itself and donor thank-yous.',
    suggest: t => inWeeks(t, 8),
    tasks: [
      { title: 'Set the goal and story', offset: -56 },
      { title: 'Ask sponsors', offset: -42 },
      { title: 'Open the giving page', offset: -28 },
      { title: 'Promo push week 1', offset: -21 }, { title: 'Promo push week 2', offset: -14 },
      { title: 'Fundraiser day', offset: 0, priority: 'high' },
      { title: 'Thank every donor', offset: 3, priority: 'high' },
      { title: 'Report results to the board', offset: 14 },
    ],
  },
  {
    id: 'short-film', name: 'Short film', group: 'Creators', color: 'purple', anchor: 'Premiere',
    blurb: 'Script to premiere: casting, shoot days, edit in Fabula, color, sound, release.',
    suggest: t => inWeeks(t, 12),
    tasks: [
      { title: 'Lock the script', offset: -84 }, { title: 'Casting', offset: -70 }, { title: 'Locations and permits', offset: -63 },
      { title: 'Shoot days', offset: -56, priority: 'high' }, { title: 'Edit in Fabula', offset: -42 }, { title: 'Color pass', offset: -21 },
      { title: 'Sound mix and captions', offset: -14 }, { title: 'Trailer and poster', offset: -10 }, { title: 'Premiere', offset: 0, priority: 'high' },
    ],
  },
  {
    id: 'album', name: 'Album or single release', group: 'Creators', color: 'cyan', anchor: 'Release day',
    blurb: 'Masters, artwork, rights, pre-save, promo and release.',
    suggest: t => inWeeks(t, 8),
    tasks: [
      { title: 'Final masters', offset: -56 }, { title: 'Cover artwork', offset: -49 }, { title: 'Clear rights and splits', offset: -42, priority: 'high' },
      { title: 'Upload and schedule', offset: -28 }, { title: 'Pre-save campaign', offset: -21 }, { title: 'Release-week content', offset: -7 },
      { title: 'Release day', offset: 0, priority: 'high' }, { title: 'Listening party', offset: 1 },
    ],
  },
  {
    id: 'publication-issue', name: 'Magazine or newspaper issue', group: 'Creators', color: 'orange', anchor: 'Issue date',
    blurb: 'Story list to printed and published. To have it follow a real issue, make the plan from the Publication Studio.',
    suggest: t => inWeeks(t, 4),
    tasks: [
      { title: 'Set the story list', offset: -26, priority: 'high' }, { title: 'Assign reporters and photographers', offset: -23 }, { title: 'First drafts in', offset: -13, priority: 'high' },
      { title: 'Edit and fact-check', offset: -10 }, { title: 'Copy edit, headlines and captions', offset: -7 }, { title: 'Lay out the pages', offset: -5 }, { title: 'Proof every page', offset: -3 },
      { title: 'Sign off the issue', offset: -2, priority: 'high' }, { title: 'Send to print', offset: -1 }, { title: 'Publish', offset: 0, priority: 'high' },
    ],
  },
  {
    id: 'semester-unit', name: 'Class unit', group: 'Life & school', color: 'lilac', anchor: 'Unit starts',
    blurb: 'Plan, teach, assess and reflect on a teaching unit.',
    suggest: t => inWeeks(t, 2),
    tasks: [
      { title: 'Write unit goals', offset: -14 }, { title: 'Prepare lessons and worksheets', offset: -7 }, { title: 'Unit starts', offset: 0 },
      { title: 'Mid-unit check', offset: 10 }, { title: 'Assessment', offset: 21, priority: 'high' }, { title: 'Grade and give feedback', offset: 25 },
    ],
  },
  {
    id: 'moving', name: 'Moving house', group: 'Life & school', color: 'green', anchor: 'Moving day',
    blurb: 'Movers, packing, address changes and the first night box.',
    suggest: t => inWeeks(t, 6),
    tasks: [
      { title: 'Book movers or a truck', offset: -42, priority: 'high' }, { title: 'Declutter and donate', offset: -35 }, { title: 'Get boxes and supplies', offset: -28 },
      { title: 'Change address (mail, bank, work)', offset: -14 }, { title: 'Set up utilities and internet', offset: -10 }, { title: 'Pack room by room', offset: -7 },
      { title: 'Pack the first-night box', offset: -1 }, { title: 'Moving day', offset: 0, priority: 'high' },
    ],
  },
];

export const TEMPLATE_GROUPS: PlanTemplate['group'][] = ['Church & community', 'Nonprofit', 'Creators', 'Life & school'];

/** Make a project and its tasks from a template, dated from `anchorYmd`. */
export function instantiateTemplate(tpl: PlanTemplate, anchorYmd: string, uid: string, spaceId: string, now = Date.now()): { project: PlanProject; tasks: PlanTask[] } {
  const anchor = fromYmd(anchorYmd);
  const project = blankProject(uid, { name: tpl.name === 'Easter Sunday' ? `Easter ${anchor.getFullYear()}` : tpl.name, color: tpl.color, spaceId, dueDate: anchorYmd, order: now }, now);
  const tasks = tpl.tasks.map((t, i) => blankTask(uid, {
    title: t.title, projectId: project.id, spaceId, dueDate: toYmd(addDays(anchor, t.offset)), priority: t.priority ?? 'none', notes: t.notes ?? '',
    checklist: (t.checklist ?? []).map(text => ({ id: newPlanId('c'), text, done: false })),
    source: { kind: 'template', label: `Template · ${tpl.name}` }, order: now + i, createdAt: now,
  }, now));
  return { project, tasks };
}

/** Run a finished project again on a new date: same tasks, same spacing, fresh checklists. */
export function reuseProject(project: PlanProject, tasks: PlanTask[], newAnchorYmd: string, uid: string, now = Date.now()): { project: PlanProject; tasks: PlanTask[] } {
  const oldAnchor = project.dueDate ?? tasks.map(t => t.dueDate).filter(Boolean).sort().pop() ?? toYmd(new Date(now));
  const shift = Math.round((fromYmd(newAnchorYmd).getTime() - fromYmd(oldAnchor).getTime()) / 86_400_000);
  const name = /\b(19|20)\d{2}\b/.test(project.name) ? project.name.replace(/\b(19|20)\d{2}\b/, String(fromYmd(newAnchorYmd).getFullYear())) : `${project.name} (again)`;
  const copy = blankProject(uid, { name, color: project.color, spaceId: project.spaceId, dueDate: newAnchorYmd, order: now }, now);
  const out = tasks.filter(t => !t.deleted).map((t, i) => blankTask(uid, {
    title: t.title, notes: t.notes, priority: t.priority, projectId: copy.id, spaceId: copy.spaceId, dueTime: t.dueTime,
    dueDate: t.dueDate ? toYmd(addDays(fromYmd(t.dueDate), shift)) : null,
    checklist: t.checklist.map(c => ({ id: newPlanId('c'), text: c.text, done: false })), people: t.people, order: now + i, createdAt: now,
  }, now));
  return { project: copy, tasks: out };
}
