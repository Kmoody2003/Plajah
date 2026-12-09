// components/church/OrgLessonLibraryHub.tsx
// The Lesson Library for Christian Education and Academia teachers: every lesson, assignment, quiz/exam,
// resource and syllabus an org (or a standalone teacher) has, shown as the Tela page students work on.
//
// Built around three jobs:
//   • Find & preview — filter by kind, search, tap a page to read it in the side panel (Tela page first,
//     the original file it came from second, the answer key third and only for those allowed).
//   • Assign & schedule — select several items, pick a course, lay their due dates out on its calendar
//     (AssignScheduleSheet). Students see each one from the day you choose.
//   • Course calendar — what's scheduled for each course; tap an item to preview or move it (CourseCalendar).
//
// Answer keys (ANSWER_KEY items and each item's key) only reach viewers with canAccessAnswerKey: course
// teachers, department heads/admins, pastors/owners. Students and members never see them.
// Opening the library brings it into view where the viewer is, rather than leaving it above the fold.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, Copy, ExternalLink, FolderOpen, Globe2, KeyRound, LayoutTemplate, Lock, Palette, PenLine, Plus, Search, Trash2, X } from 'lucide-react';
import DocumentLookSheet from './library/DocumentLookSheet';
import { LOOKS_CHANGED, getOrgLooks, getTeacherLook, resolveLook, type EduLook, type OrgLooks } from '../../services/edu/documentLook';
import {
  listIngestedUnits,
  ensureAllDetectedLinksOnboarded,
  deleteIngestedUnit,
  getCourseImportReport,
  mergeSharedUnits,
  countQuestions,
  openUnitInTela,
  saveIngestedUnit,
  type CourseImportReport,
  type IngestedCurriculumUnit,
  type LessonLibraryCategory,
} from '../../services/curriculumIngestionService';
import type { ChurchProgram } from '../../services/churchEducationService';
import { isStandaloneTeacherScopeId } from '../../services/orgAssets';
import { TelaDocumentPreviewModal } from './TelaDocumentPreviewModal';
import { openTelaClasswork } from './christianEd/edWork';
import { ED_CSS } from './christianEd/edStyles';
import TelaPage, { KIND_META, TELA_PAGE_CSS, kindOf } from './library/TelaPage';
import DeskView from '../desk/DeskView';
import LayoutPages from '../desk/LayoutPages';
import { LivingTemplateBespokeRenderer } from '../desk/LivingTemplateBespokeRenderer';
import { getDefaultLivingTemplateForUnit } from '../../services/council/livingDocumentTemplates';
import AssignScheduleSheet, { type ScheduledResult } from './library/AssignScheduleSheet';
import SendToClassSheet from './library/SendToClassSheet';
import CourseCalendar from './library/CourseCalendar';
import { calendarDay, useCourseSource, type ScheduleCourse } from './library/courseSource';
import { announceWorkChanged, fmtDay } from './christianEd/edWork';
import useContextMenu, { type MenuNode } from '../ui/ContextMenu';
import { autoSchedule } from '../../services/edu/assignmentPolicy';
import { canChangeUnit, copyAsTemplate, fetchLibraryUnits, provisionedOf, pushLibraryUnit, setLibraryActor, type LibraryTier } from '../../services/lessonLibraryStore';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

export interface OrgLessonLibraryHubProps {
  orgId: string;
  orgName: string;
  /** 'user' for standalone teachers not in an organization; 'org' for organizations. */
  scopeKind?: 'org' | 'user';
  programId?: string;
  programs?: ChurchProgram[];
  /** True when the viewer is a Course Teacher/Instructor, Dept Head, Dept Admin, or Pastor/Owner. */
  canAccessAnswerKey: boolean;
  /** True when the viewer can add to the library and assign from it. */
  canUploadToLibrary: boolean;
  viewerRoleBadge?: string;
  currentUserUid?: string;
  currentUserName?: string;
  onAttachWeeksToProgram?: (programId: string, unit: IngestedCurriculumUnit) => Promise<void>;
  /** Saves a course (used by "add to the course plan" when scheduling). */
  onSaveProgram?: (p: ChurchProgram) => Promise<void>;
  onOpenContentHQ?: () => void;
  /** Which shared library this is (services/lessonLibraryStore). Defaults to 'user' for a teacher with no org, else 'org'. */
  tier?: LibraryTier;
  /** Org admins provision lessons; teachers can't change or remove those, only copy them. */
  viewerIsAdmin?: boolean;
  /** Where "Make my copy" puts the copy. Defaults to this library. */
  copyInto?: { orgId: string; orgName: string; label: string };
  /** Classes in the viewer's orgs, so lessons can be assigned from My lessons or the Platform library too. */
  otherPrograms?: Array<{ program: ChurchProgram; orgName: string }>;
  /** Lessons to open the "Assign to class" sheet for as soon as they're loaded (Content HQ). */
  initialAssign?: string[];
}

type Filter = 'ALL' | 'ASSIGNMENT' | 'QUIZ_EXAM' | 'COURSE_RESOURCE' | 'SYLLABUS' | 'ANSWER_KEY';
const FILTERS: Array<[Filter, string]> = [
  ['ALL', 'Everything'],
  ['ASSIGNMENT', 'Assignments'],
  ['QUIZ_EXAM', 'Quizzes & exams'],
  ['COURSE_RESOURCE', 'Resources'],
  ['SYLLABUS', 'Syllabi'],
  ['ANSWER_KEY', 'Answer keys'],
];
const teacherListSynced = new Set<string>();
const groupOf = (c: LessonLibraryCategory): Filter => (c === 'MASTER_SOURCE_DOC' ? 'SYLLABUS' : c);
const isKeyOnly = (u: IngestedCurriculumUnit) => Boolean(u.isAnswerKeyOnly) || u.libraryCategory === 'ANSWER_KEY';
const hasKey = (u: IngestedCurriculumUnit) => Boolean(u.rawAnswerKeyText || u.answerKeySourceLabel || u.questions.some(q => q.correctAnswer));
/** Work students answer and turn in (it has questions). Everything else is a document for the class. */
const isWork = (u: IngestedCurriculumUnit) => u.questions.length > 0 && !u.isAnswerKeyOnly;
const hasOriginal = (u: IngestedCurriculumUnit) => Boolean(u.sourceUrl || u.rawCurriculumText);

const LIB_CSS = `
.lib{display:grid;gap:16px}
.lib .lib-head{display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap}
.lib .lib-head h2{font-size:1.5rem;font-weight:900;letter-spacing:-.01em}
.lib .lib-tabs{display:inline-flex;padding:3px;border-radius:99px;background:var(--g1);border:1px solid var(--bd)}
.lib .lib-tabs button{appearance:none;border:0;background:transparent;color:var(--dim);font:700 .78rem/1 var(--fd);height:32px;padding:0 14px;border-radius:99px;cursor:pointer;display:inline-flex;gap:6px;align-items:center}
.lib .lib-tabs button[aria-pressed="true"]{background:#fff;color:#14101c}
.lib .lib-bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.lib .lib-search{display:flex;align-items:center;gap:8px;flex:1 1 220px;min-width:0;max-width:360px;height:38px;padding:0 12px;border-radius:99px;background:rgba(0,0,0,.3);border:1px solid var(--bd)}
.lib .lib-search input{flex:1;min-width:0;background:transparent;border:0;outline:none;color:var(--ink);font-size:.86rem}
.lib .lib-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:18px}
.lib .lib-card{position:relative;display:grid;gap:9px;align-content:start;min-width:0}
.lib .lib-card .lib-open{appearance:none;border:0;background:transparent;padding:0;cursor:pointer;text-align:left;color:inherit;display:grid;gap:9px;border-radius:10px}
.lib .lib-card .lib-open:hover .tp-thumb{transform:translateY(-3px);box-shadow:0 14px 34px rgba(0,0,0,.45)}
.lib .lib-card .tp-thumb{transition:transform .18s ease,box-shadow .18s ease;border-radius:6px}
.lib .lib-card.sel .tp-thumb{outline:3px solid var(--magenta);outline-offset:3px}
.lib .lib-card .lib-t{font:800 .9rem/1.3 var(--fd);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.lib .lib-card .lib-u{font-size:.74rem;color:var(--faint);display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.lib .lib-sel{position:absolute;top:8px;left:8px;z-index:2;width:34px;height:34px;border-radius:10px;display:grid;place-items:center;cursor:pointer;border:1.5px solid rgba(34,28,43,.35);background:rgba(255,255,255,.92);color:#fff}
.lib .lib-sel[aria-checked="true"]{background:var(--magenta);border-color:var(--magenta)}
.lib .lib-kind{position:absolute;top:10px;right:10px;z-index:2;font:800 .58rem/1 var(--fd);letter-spacing:.06em;text-transform:uppercase;padding:5px 8px;border-radius:99px;color:#14101c}
.lib .tag{display:inline-flex;gap:3px;align-items:center}
.lib .lib-filter-select{display:none}
.lib .lib-dot{width:9px;height:9px;border-radius:99px;flex-shrink:0;display:inline-block}
.lib .lib-empty{border:1px dashed var(--bd2);border-radius:20px;padding:34px 20px;text-align:center;display:grid;gap:8px;justify-items:center}
.lib .lib-actionbar{position:sticky;bottom:calc(var(--pj-mobile-nav-h,0px) + 14px);z-index:40;display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 12px 10px 16px;border-radius:18px;background:rgba(20,16,32,.96);border:1px solid var(--bd2);box-shadow:0 16px 40px rgba(0,0,0,.5);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
.lib-scrim{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:210}
.lib-panel{position:fixed;z-index:211;top:0;right:0;bottom:0;width:min(620px,100vw);background:#100d19;border-left:1px solid rgba(255,255,255,.12);display:flex;flex-direction:column;box-shadow:-20px 0 60px rgba(0,0,0,.5);animation:libIn .2s ease-out}
@keyframes libIn{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}
.lib-panel .lib-ph{padding:14px 16px;display:flex;gap:10px;align-items:flex-start;border-bottom:1px solid var(--bd);padding-top:max(14px,env(safe-area-inset-top))}
.lib-panel .lib-ph h3{font-size:1.05rem;font-weight:900}
.lib-panel .lib-pt{display:flex;gap:4px;padding:10px 16px 0}
.lib-panel .lib-pt button{appearance:none;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dim);font:700 .8rem/1 var(--fd);padding:10px 8px;cursor:pointer;display:inline-flex;gap:6px;align-items:center}
.lib-panel .lib-pt button[aria-selected="true"]{color:#fff;border-bottom-color:var(--magenta)}
.lib-panel .lib-pb{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:18px 16px;background:radial-gradient(ellipse at top,#1b1528,#0d0b14 70%)}
.lib-panel .lib-pf{padding:12px 16px calc(12px + env(safe-area-inset-bottom));border-top:1px solid var(--bd);display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.lib-panel .lib-src{font:500 .8rem/1.6 var(--fm);white-space:pre-wrap;color:var(--dim);background:rgba(0,0,0,.35);border:1px solid var(--bd);border-radius:14px;padding:14px}
.lib-panel .lib-keyq{border:1px solid var(--bd);border-radius:14px;padding:10px 12px;display:grid;gap:4px;font-size:.84rem;background:var(--g1)}
.lib-sheet{position:fixed;z-index:211;left:50%;top:50%;transform:translate(-50%,-50%);width:min(760px,calc(100vw - 24px));max-height:calc(100dvh - 32px);display:flex;flex-direction:column;background:#100d19;border:1px solid rgba(255,255,255,.14);border-radius:24px;box-shadow:0 30px 80px rgba(0,0,0,.6);overflow:hidden}
.lib-sheet .lib-sheet-h{display:flex;gap:10px;align-items:flex-start;padding:16px 18px;border-bottom:1px solid var(--bd)}
.lib-sheet .lib-sheet-h h3{font-size:1.1rem;font-weight:900}
.lib-sheet .lib-sheet-b{flex:1;overflow-y:auto;padding:16px 18px;display:grid;gap:18px}
.lib-sheet .lib-sheet-f{display:flex;gap:10px;align-items:center;padding:12px 18px calc(12px + env(safe-area-inset-bottom));border-top:1px solid var(--bd)}
.lib-step{display:flex;gap:12px;align-items:flex-start}
.lib-step[aria-disabled="true"]{opacity:.55}
.lib-step-n{width:26px;height:26px;border-radius:99px;flex-shrink:0;display:grid;place-items:center;font:900 .74rem/1 var(--fd);background:var(--brand);color:#fff}
.lib-step-t{font:800 .9rem/1.2 var(--fd)}
.lib-chip-sub{display:block;font-size:.64rem;color:var(--faint);font-weight:500}
.lib-month{font:800 .9rem/1 var(--fd);min-width:120px;text-align:center}
.lib-cal{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
.lib-cal-wd{font:700 .62rem/1 var(--fd);color:var(--faint);text-align:center;padding:4px 0;text-transform:uppercase;letter-spacing:.06em}
.lib-cal-d{appearance:none;min-height:62px;border-radius:10px;border:1px solid var(--bd);background:var(--g1);color:var(--ink);padding:4px;display:flex;flex-direction:column;gap:3px;align-items:stretch;text-align:left;min-width:0;font:inherit}
.lib-cal.big .lib-cal-d{min-height:92px}
.lib-cal-d.out{opacity:.38}
.lib-cal-d.meet{border-color:rgba(255,140,0,.55);background:rgba(255,140,0,.06)}
.lib-cal-d.today .lib-cal-n{background:var(--magenta);color:#fff}
.lib-cal-d.target{cursor:pointer}
.lib-cal-d.target:hover{border-color:var(--cyan)}
.lib-cal-n{font:700 .7rem/1 var(--fd);width:20px;height:20px;border-radius:99px;display:grid;place-items:center;color:var(--dim)}
.ce .lib-pill{appearance:none;border:0;display:block;width:100%;font:600 .64rem/1.25 var(--fb);color:#fff;background:color-mix(in srgb,var(--k) 30%,transparent);border-left:3px solid var(--k);border-radius:5px;padding:3px 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;text-align:left}
.ce .lib-pill.on{outline:2px solid #fff}
.lib-order{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.lib-order li{display:flex;gap:8px;align-items:center;padding:6px 8px;border-radius:12px;border:1px solid var(--bd);background:var(--g1);flex-wrap:wrap}
.lib-order li.on{border-color:var(--cyan)}
.ce .lib-order-t{appearance:none;border:0;background:transparent;color:var(--ink);font:600 .82rem/1.3 var(--fb);text-align:left;cursor:pointer;flex:1 1 180px;min-width:0;display:grid;gap:3px;justify-items:start;padding:4px 0}
.lib-order-d{width:auto!important;max-width:170px;padding:6px 10px!important}
.lib-order-mv{display:flex;gap:4px}
.lib-check{display:flex;gap:8px;align-items:center;font-size:.82rem;color:var(--dim);cursor:pointer}
.lib-check input{width:18px;height:18px;accent-color:#D40055}
.lib-calview{display:grid;gap:12px}
.lib-calsel{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 14px;border-radius:16px;border:1px solid var(--cyan);background:rgba(0,218,243,.06)}
.lib-calsel .t{font:800 .9rem/1.3 var(--fd)}
.lib-agenda{display:grid;gap:6px}
.ce .lib-agenda-r{appearance:none;display:flex;gap:10px;align-items:center;min-height:44px;padding:0 12px;border-radius:12px;border:1px solid var(--bd);background:var(--g1);color:var(--ink);font:600 .84rem/1.2 var(--fb);cursor:pointer;text-align:left;min-width:0}
.lib-agenda-d{font:700 .72rem/1 var(--fm);color:var(--faint);width:52px;flex-shrink:0}
@media(max-width:720px){
  .lib .lib-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
  .lib .lib-head h2{font-size:1.25rem}
  .lib .lib-head>.grow{flex-basis:100%}
  .lib .lib-head .btn.p{flex:1;justify-content:center}
  .lib .lib-bar>.chips{display:none}
  .lib .lib-filter-select{display:block;flex:1 1 150px;width:auto}
  .lib .lib-search{max-width:none;flex-basis:100%}
  .lib-sheet{left:0;right:0;top:auto;bottom:0;transform:none;width:100%;max-height:92dvh;border-radius:22px 22px 0 0}
  .lib-panel{width:100vw;border-left:0}
  .lib-cal-d{min-height:44px}
  .lib-cal.big .lib-cal-d{min-height:52px}
  .ce .lib-cal-d .lib-pill{font-size:0;height:6px;padding:0;border-left:0;background:var(--k)}
  .lib-order-d{max-width:none;flex:1 1 140px}
}
@media(prefers-reduced-motion:reduce){.lib-panel{animation:none}.lib .lib-card .tp-thumb{transition:none}}
`;

export const OrgLessonLibraryHub: React.FC<OrgLessonLibraryHubProps> = ({
  orgId,
  orgName,
  scopeKind,
  programId,
  programs = [],
  canAccessAnswerKey,
  canUploadToLibrary,
  currentUserUid = '',
  currentUserName = 'Teacher',
  onSaveProgram,
  onOpenContentHQ,
  tier: tierProp,
  viewerIsAdmin = false,
  copyInto: copyIntoProp,
  otherPrograms,
  initialAssign,
}) => {
  const isStandaloneTeacher = scopeKind === 'user' || isStandaloneTeacherScopeId(orgId);
  const tier: LibraryTier = tierProp || (isStandaloneTeacher ? 'user' : 'org');
  const sharedScopeId = tier === 'org' ? orgId : tier === 'user' ? currentUserUid : 'platform';
  const copyInto = copyIntoProp || (tier !== 'platform' ? { orgId, orgName, label: isStandaloneTeacher ? 'My lessons' : orgName } : undefined);
  const viewer = useMemo(() => ({ uid: currentUserUid, isAdmin: tier === 'user' || viewerIsAdmin }), [currentUserUid, tier, viewerIsAdmin]);
  const canChange = (u: IngestedCurriculumUnit) => (tier === 'platform' ? !!currentUserUid && u.ownerUid === currentUserUid : canUploadToLibrary && canChangeUnit(u, viewer));
  const lockedForMe = (u: IngestedCurriculumUnit) => tier === 'org' && provisionedOf(u) === 'admin' && !viewerIsAdmin;
  const rootRef = useRef<HTMLDivElement>(null);

  const [units, setUnits] = useState<IngestedCurriculumUnit[]>(() => listIngestedUnits(orgId, programId, orgName));
  const [view, setView] = useState<'library' | 'calendar'>('library');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<'page' | 'original' | 'key' | 'deeper'>('page');
  const [fullPreview, setFullPreview] = useState<IngestedCurriculumUnit | null>(null);
  const [deskView, setDeskView] = useState<IngestedCurriculumUnit | null>(null);
  const [sending, setSending] = useState<string[] | null>(null);
  const [sendAfter, setSendAfter] = useState<string[] | null>(null);
  const [scheduling, setScheduling] = useState<string[] | null>(null);
  // Inside an org: its Christian Ed courses. A teacher with no org: their own Academia classes.
  const teacherRef = useMemo(() => ({ uid: currentUserUid, name: currentUserName }), [currentUserUid, currentUserName]);
  const source = useCourseSource({
    programs, orgId, orgName, teacher: teacherRef, otherPrograms,
    // My lessons and the Platform library also reach the teacher's own Academia classes.
    academia: (isStandaloneTeacher || tierProp === 'platform') && !!currentUserUid,
  });
  const courses = source.courses;
  const [calProgram, setCalProgram] = useState(programId || programs[0]?.id || '');
  const [calFocus, setCalFocus] = useState<Date | null>(null);
  useEffect(() => { if (!calProgram && courses[0]) setCalProgram(courses[0].id); }, [calProgram, courses]);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [status, setStatus] = useState('');
  // Great Faith's Revelation 2 course is imported link by link; this is what was read and what wasn't.
  const [report, setReport] = useState<CourseImportReport | null>(() => getCourseImportReport(orgId));
  const [reportOpen, setReportOpen] = useState(false);
  const [owner, setOwner] = useState<'ALL' | 'ORG' | 'MINE'>('ALL');
  // The look lessons wear here: the viewer's own, else the organization's (services/edu/documentLook).
  const [lookOpen, setLookOpen] = useState(false);
  const [orgLooks, setOrgLooksState] = useState<OrgLooks | null>(null);
  const [myLook, setMyLook] = useState<EduLook | null>(null);
  useEffect(() => {
    if (tier !== 'org' || !orgId) return;
    let live = true;
    const load = () => {
      void getOrgLooks(orgId).then(l => { if (live) setOrgLooksState(l); });
      void getTeacherLook(orgId, currentUserUid || '').then(l => { if (live) setMyLook(l); });
    };
    load();
    window.addEventListener(LOOKS_CHANGED, load);
    return () => { live = false; window.removeEventListener(LOOKS_CHANGED, load); };
  }, [tier, orgId, currentUserUid]);
  const dressed = (u: IngestedCurriculumUnit): IngestedCurriculumUnit => (tier === 'org' ? { ...u, livingTemplateId: resolveLook({ unit: u, teacher: myLook, organization: orgLooks?.org }).templateId } : u);
  const [busy, setBusy] = useState('');

  const refreshUnits = () => { setUnits(listIngestedUnits(orgId, programId, orgName)); setReport(getCourseImportReport(orgId)); };

  // Open where the viewer is: the library replaces whatever they were looking at, so bring its top into view.
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    rootRef.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  }, []);

  // An admin opening the org's library refreshes who its teachers are (organizations.eduTeacherUids), which
  // is what lets teachers read the lessons admins provision. Once per org per session.
  useEffect(() => {
    if (tier !== 'org' || !viewerIsAdmin || !currentUserUid || teacherListSynced.has(orgId)) return;
    teacherListSynced.add(orgId);
    void import('../../services/organizationService').then(m => m.recomputeOrgStaffUids(orgId)).catch(() => {});
  }, [tier, viewerIsAdmin, currentUserUid, orgId]);

  useEffect(() => {
    if (tier !== 'platform') setLibraryActor(orgId, viewer.isAdmin);
    refreshUnits();
    let cancelled = false;
    // Lessons others in this library added (on any device) first, then the org's own course import.
    (sharedScopeId ? fetchLibraryUnits(tier, sharedScopeId) : Promise.resolve([] as IngestedCurriculumUnit[]))
      .then(shared => { mergeSharedUnits(orgId, shared); if (!cancelled) refreshUnits(); })
      .catch(() => {})
      .then(() => (tier === 'platform' ? null : ensureAllDetectedLinksOnboarded(orgId, programId, orgName)))
      .then(refreshed => { if (!cancelled && refreshed) setUnits(refreshed); })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, programId, orgName]);

  useEffect(() => {
    const onUpdated = () => refreshUnits();
    window.addEventListener('plajah:lessonLibraryUpdated', onUpdated);
    window.addEventListener('plajah:orgAssetsUpdated', onUpdated);
    return () => {
      window.removeEventListener('plajah:lessonLibraryUpdated', onUpdated);
      window.removeEventListener('plajah:orgAssetsUpdated', onUpdated);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, programId]);

  const visible = useMemo(() => units.filter(u => canAccessAnswerKey || !isKeyOnly(u)), [units, canAccessAnswerKey]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: visible.length };
    for (const u of visible) c[groupOf(kindOf(u))] = (c[groupOf(kindOf(u))] || 0) + 1;
    return c;
  }, [visible]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visible
      .filter(u => filter === 'ALL' || groupOf(kindOf(u)) === filter)
      .filter(u => owner === 'ALL' || (owner === 'ORG' ? provisionedOf(u) === 'admin' : provisionedOf(u) === 'teacher' && (!u.ownerUid || u.ownerUid === currentUserUid)))
      .filter(u => !q || `${u.title} ${u.subtitle} ${u.sourceLabel} ${u.rawCurriculumText || ''}`.toLowerCase().includes(q))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [visible, filter, search, owner, currentUserUid]);
  const preview = previewId ? visible.find(u => u.id === previewId) || null : null;
  // Teachers assign from their libraries; anyone teaching a class can assign a Platform lesson straight to it.
  const canAssign = canUploadToLibrary || (tierProp === 'platform' && !!currentUserUid);
  const assignable = (u: IngestedCurriculumUnit) => !isKeyOnly(u);

  const toggle = (id: string) => setSelected(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]));
  const openPreview = (id: string) => { setPreviewId(id); setPanelTab('page'); setConfirmRemove(false); };
  // Work with questions is assigned (and scheduled); a syllabus, reading or resource is sent to the class's
  // Discussion instead, so it never shows up as a lesson.
  const startAssign = (ids: string[]) => {
    const ok = ids.map(id => visible.find(x => x.id === id)).filter((u): u is IngestedCurriculumUnit => !!u && assignable(u));
    if (!ok.length) return;
    setPreviewId(null);
    const work = ok.filter(isWork).map(u => u.id);
    const docs = ok.filter(u => !isWork(u)).map(u => u.id);
    if (work.length) { setScheduling(work); setSendAfter(docs.length ? docs : null); }
    else setSending(docs);
  };
  const scheduled = (r: ScheduledResult) => {
    setScheduling(null);
    if (sendAfter) { setSending(sendAfter); setSendAfter(null); }
    setSelected([]);
    setCalProgram(r.programId);
    setCalFocus(r.first);
    setStatus(`Scheduled ${r.count} for ${r.programName}: ${fmtDay(r.first)}${r.count > 1 ? ` → ${fmtDay(r.last)}` : ''}.`);
  };
  // Right-click a lesson: put it (or the whole selection) on a class's next free class dates, opening 3 days
  // ahead, due on the class date, locked after it. Each one goes to the class ledger as auto-scheduled.
  const autoScheduleTo = async (course: ScheduleCourse, ids: string[]) => {
    const list = ids.map(id => visible.find(x => x.id === id)).filter((u): u is IngestedCurriculumUnit => !!u && assignable(u) && isWork(u));
    if (!list.length) { setStatus('Only lessons with questions can be scheduled; send readings to a class’s Discussion instead.'); return; }
    setBusy('auto');
    try {
      const taken = (await source.list(course)).map(calendarDay);
      const slots = autoSchedule(list.length, { meetingSchedule: course.meetingSchedule, taken, leadDays: 3, dueAfterDays: 0, afterDue: 'lock' });
      for (let i = 0; i < list.length; i++) {
        const s = slots[i];
        await source.deliver(course, list[i], {
          scheduledFor: s.scheduledFor, dueAt: s.dueAt, opensAt: s.opensAt ?? undefined, afterDue: s.afterDue, ledgerEvent: 'auto_scheduled',
          tools: { allowSelfCheckBeforeTurnIn: true, allowHandRaiseQuestion: true, allowScratchpadNotes: false, allowSacredLibraryAndReferences: true },
        });
      }
      announceWorkChanged();
      setSelected([]);
      const first = new Date(slots[0].scheduledFor), last = new Date(slots[slots.length - 1].scheduledFor);
      setCalProgram(course.id);
      setCalFocus(first);
      setStatus(`Auto-scheduled ${list.length} for ${course.name}: ${fmtDay(first)}${list.length > 1 ? ` → ${fmtDay(last)}` : ''}. Change any of them on the calendar.`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Couldn’t schedule all of them. Check the calendar for what went out.');
    } finally {
      setBusy('');
    }
  };
  const cardMenu = useContextMenu<IngestedCurriculumUnit>(u => {
    const ids = selected.includes(u.id) && selected.length > 1 ? selected : [u.id];
    const many = ids.length > 1 ? ` ${ids.length} selected` : '';
    const nodes: MenuNode<IngestedCurriculumUnit>[] = [
      { kind: 'header', label: many ? `${ids.length} selected` : u.title, swatch: KIND_META[kindOf(u)].color },
      { id: 'preview', label: 'Preview', onSelect: () => openPreview(u.id) },
    ];
    if (canAssign && assignable(u)) {
      nodes.push(
        { id: 'assign', label: `Assign & schedule${many}…`, onSelect: () => startAssign(ids) },
        {
          id: 'auto', label: `Auto-schedule${many} to`, disabled: !source.courses.length || !!busy,
          submenu: source.courses.map(c => ({ id: c.id, label: c.meetingSchedule ? `${c.name} · ${c.meetingSchedule}` : c.name, onSelect: () => void autoScheduleTo(c, ids) })),
        },
        { id: 'sel', label: selected.includes(u.id) ? 'Deselect' : 'Select', onSelect: () => toggle(u.id) },
      );
    }
    if (canChange(u)) nodes.push({ kind: 'separator' }, { id: 'edit', label: `Edit in ${CANVAS_BRAND}`, onSelect: () => void editInTela(u) });
    return nodes;
  });
  const newInTela = () =>
    openTelaClasswork({
      orgId: isStandaloneTeacher ? '' : orgId,
      orgName,
      programId,
      programName: programs.find(p => p.id === programId)?.name,
      domain: isStandaloneTeacher ? 'ACADEMIA' : 'CHRISTIAN_EDUCATION',
    });

  const editInTela = async (u: IngestedCurriculumUnit) => {
    setBusy(u.id);
    try { await openUnitInTela(u, { ownerUid: currentUserUid }); } finally { setBusy(''); }
  };
  // A teacher's own version: the original (an admin lesson, a platform lesson) stays as it was.
  const makeCopy = async (u: IngestedCurriculumUnit) => {
    if (!copyInto || !currentUserUid) return;
    setBusy(u.id);
    try {
      const copy = copyAsTemplate(u, { uid: currentUserUid, name: currentUserName }, copyInto.orgId);
      saveIngestedUnit({ ...copy, scopeKind: isStandaloneTeacherScopeId(copyInto.orgId) ? 'user' : 'org' });
      setStatus(tier === 'org'
        ? `Your custom version, “${copy.title}”, is in My custom lessons. ${orgName}’s original is unchanged. Opening yours in ${CANVAS_BRAND}…`
        : `Copied to ${copyInto.label} as “${copy.title}”. Opening it in ${CANVAS_BRAND}…`);
      await openUnitInTela(copy, { fromTelaDocId: u.telaDocId, ownerUid: currentUserUid });
    } finally { setBusy(''); }
  };
  const shareToPlatform = async (u: IngestedCurriculumUnit) => {
    setBusy(u.id);
    const ok = await pushLibraryUnit({ ...u, provisioned: 'teacher', ownerUid: currentUserUid }, 'platform', 'platform');
    setBusy('');
    setStatus(ok ? `“${u.title}” is in the Platform library. Teachers anywhere can copy it.` : 'Couldn’t share it — check you’re signed in and online.');
  };
  const fromTemplate = () => window.dispatchEvent(new CustomEvent('plajah:openTela', { detail: { returnTo: { label: 'Lesson Library' } } }));

  // Opened from Content HQ's "Assign to class": go straight to the assign sheet once those lessons are here.
  const assignedOnOpen = useRef(false);
  useEffect(() => {
    if (assignedOnOpen.current || !initialAssign?.length) return;
    const ids = initialAssign.filter(id => visible.some(u => u.id === id));
    if (!ids.length) return;
    assignedOnOpen.current = true;
    setSelected(ids);
    startAssign(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAssign, visible]);

  const filters = FILTERS.filter(([f]) => f === 'ALL' || (f === 'ANSWER_KEY' ? canAccessAnswerKey && counts[f] : counts[f]));

  return (
    <div ref={rootRef} className="ce lib" style={{ scrollMarginTop: 12 }}>
      <style>{ED_CSS + LIB_CSS + TELA_PAGE_CSS}</style>

      <div className="lib-head">
        <div className="grow">
          <div className="eyebrow">{tier === 'platform' ? 'Shared by teachers across Plajah' : isStandaloneTeacher ? 'My lessons' : orgName}</div>
          <h2>{tier === 'platform' ? 'Platform library' : 'Lesson Library'}</h2>
          <div className="small">
            {visible.length} item{visible.length === 1 ? '' : 's'}
            {tier === 'platform'
              ? ' · make a copy of any lesson to edit it and use it with your classes'
              : tier === 'org'
                ? viewerIsAdmin
                  ? ' · you manage this library: lessons you add are locked for teachers'
                  : ' · the org’s lessons are locked; customize one and it becomes your own version'
                : canAssign ? ' · select pages to assign & schedule them for a course' : ''}
          </div>
        </div>
        {canAssign && courses.length > 0 && (
          <div className="lib-tabs" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'library'} onClick={() => setView('library')}>Library</button>
            <button type="button" aria-pressed={view === 'calendar'} onClick={() => setView('calendar')}><CalendarDays size={14} /> Course calendar</button>
          </div>
        )}
        {tier === 'org' && canUploadToLibrary && !!currentUserUid && (
          <button type="button" className="btn sm" onClick={() => setLookOpen(true)} title="The design lessons wear when they are handed out: the organization’s default, a department’s, or your own"><Palette size={14} /> Document look</button>
        )}
        {onOpenContentHQ && (
          <button type="button" className="btn sm" onClick={onOpenContentHQ}><FolderOpen size={14} /> Content HQ</button>
        )}
        {canUploadToLibrary && (
          <button type="button" className="btn sm" onClick={fromTemplate}><LayoutTemplate size={14} /> From a template</button>
        )}
        {canUploadToLibrary && (
          <button type="button" className="btn p" onClick={newInTela}><Plus size={15} /> New lesson</button>
        )}
      </div>

      {status && (
        <div className="okmsg row">
          <span className="grow">{status}</span>
          {view !== 'calendar' && courses.length > 0 && <button type="button" className="btn sm" onClick={() => { setView('calendar'); setStatus(''); }}>See calendar</button>}
          <button type="button" className="btn sm" aria-label="Dismiss" onClick={() => setStatus('')}><X size={13} /></button>
        </div>
      )}

      {report && canUploadToLibrary && (
        <div className={report.failed.length ? 'err' : 'okmsg'} style={{ display: 'grid', gap: 6 }}>
          <div className="row">
            <span className="grow">
              <strong>{report.hubTitle}</strong>: {report.imported.length} of {report.total} links read into their own {CANVAS_BRAND} documents
              {report.failed.length ? ` · ${report.failed.length} couldn’t be read` : ''}
            </span>
            <button type="button" className="btn sm" aria-expanded={reportOpen} onClick={() => setReportOpen(o => !o)}>{reportOpen ? 'Hide' : 'Check each one'}</button>
          </div>
          {reportOpen && (
            <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 3, fontSize: '.8rem' }}>
              {report.imported.map(r => (
                <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{r.label}</a> → “{r.title}” · {r.questions ? `${r.questions} questions` : `${r.words} words`}</li>
              ))}
              {report.failed.map(r => (
                <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{r.label}</a> — not imported: {r.reason}</li>
              ))}
            </ol>
          )}
        </div>
      )}

      {view === 'calendar' ? (
        <CourseCalendar
          source={source}
          programId={calProgram}
          focus={calFocus}
          onProgram={setCalProgram}
          onPreview={id => openPreview(id)}
          onSchedule={() => setView('library')}
          units={visible}
        />
      ) : (
        <>
          <div className="lib-bar">
            <div className="chips" role="group" aria-label="Show">
              {filters.map(([f, label]) => (
                <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f !== 'ALL' && <span className="lib-dot" style={{ background: KIND_META[f === 'SYLLABUS' ? 'SYLLABUS' : f].color, marginRight: 6 }} />}
                  {label} <span style={{ opacity: 0.6 }}>{counts[f] || 0}</span>
                </button>
              ))}
            </div>
            <select className="field lib-filter-select" aria-label="Show" value={filter} onChange={e => setFilter(e.target.value as Filter)}>
              {filters.map(([f, label]) => <option key={f} value={f}>{label} ({counts[f] || 0})</option>)}
            </select>
            <label className="lib-search">
              <Search size={15} style={{ opacity: 0.5 }} />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search the library" aria-label="Search the library" />
              {search && <button type="button" className="btn link sm" onClick={() => setSearch('')} aria-label="Clear search"><X size={13} /></button>}
            </label>
            {tier === 'org' && (
              <div className="chips" role="group" aria-label="Whose">
                {([['ALL', 'All'], ['ORG', `${orgName}’s`], ['MINE', 'My custom lessons']] as const).map(([k, l]) => (
                  <button key={k} type="button" className="chip" aria-pressed={owner === k} onClick={() => setOwner(k)}>{l}</button>
                ))}
              </div>
            )}
            {canAssign && shown.some(assignable) && (
              <button type="button" className="btn sm" onClick={() => setSelected(s => (shown.filter(assignable).every(u => s.includes(u.id)) ? [] : shown.filter(assignable).map(u => u.id)))}>
                {shown.filter(assignable).every(u => selected.includes(u.id)) && selected.length ? 'Clear selection' : 'Select all'}
              </button>
            )}
          </div>

          {shown.length === 0 ? (
            <div className="lib-empty">
              <h3>{visible.length ? 'Nothing matches' : 'Your library is empty'}</h3>
              <p className="dim" style={{ maxWidth: 420 }}>
                {visible.length
                  ? 'Try another filter or search.'
                  : tier === 'platform'
                    ? 'No lessons have been shared yet. Share one of your own lessons from My lessons and it shows up here for every teacher.'
                    : `Make a lesson, assignment or quiz in ${CANVAS_BRAND} Classwork — from scratch or a template, or from a PDF, Word doc or Google Doc — and it lands here, ready to assign.`}
              </p>
              {!visible.length && canUploadToLibrary && <button type="button" className="btn p" onClick={newInTela}><Plus size={15} /> New in {CANVAS_BRAND} Classwork</button>}
            </div>
          ) : (
            <div className="lib-grid">
              {shown.map(u => {
                const k = kindOf(u);
                const on = selected.includes(u.id);
                return (
                  <div key={u.id} className={`lib-card${on ? ' sel' : ''}`} {...cardMenu.bind(u)}>
                    {canAssign && assignable(u) && (
                      <span role="checkbox" tabIndex={0} aria-checked={on} aria-label={`Select ${u.title}`} className="lib-sel"
                        onClick={() => toggle(u.id)} onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(u.id); } }}>
                        {on && <Check size={18} strokeWidth={3} />}
                      </span>
                    )}
                    <span className="lib-kind" style={{ background: KIND_META[k].color }}>{KIND_META[k].label}</span>
                    <button type="button" className="lib-open" onClick={() => openPreview(u.id)} aria-label={`Preview ${u.title}`}>
                      <TelaPage unit={u} size="thumb" />
                      <span className="lib-t">{u.title}</span>
                    </button>
                    <span className="lib-u">
                      {u.questions.length > 0 ? `${countQuestions(u.questions)} questions${u.pointsAssigned ? ` · ${u.totalPoints} pts` : ''}` : 'Reading'}
                      {canAccessAnswerKey && hasKey(u) && !isKeyOnly(u) && <span className="tag key"><KeyRound size={10} /> Key</span>}
                      {lockedForMe(u) && <span className="tag" title="Only the org’s admins can change or remove it"><Lock size={10} /> Org lesson</span>}
                      {provisionedOf(u) === 'teacher' && u.copiedFromId && <span className="tag"><Copy size={10} /> Copy</span>}
                      {tier === 'platform' && u.createdByName && <span>by {u.createdByName}</span>}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {cardMenu.node}
          {canAssign && selected.length > 0 && (
            <div className="lib-actionbar" role="region" aria-label="Selection">
              <strong style={{ fontFamily: 'var(--fd)' }}>{selected.length} selected</strong>
              <span className="small grow">{source.kind === 'ACADEMIA' ? 'Pick a class and lay them out on its calendar.' : 'Pick a course and lay them out on its calendar.'}</span>
              <button type="button" className="btn sm" onClick={() => setSelected([])}>Clear</button>
              <button type="button" className="btn p" onClick={() => startAssign(selected)}>
                <CalendarDays size={15} /> Assign to class
              </button>
            </div>
          )}
        </>
      )}

      {/* Preview panel: the Tela page first, then the original it came from, then the (gated) answer key. */}
      {preview && (
        <>
          <div className="lib-scrim" onClick={() => setPreviewId(null)} />
          <aside className="ce lib-panel" role="dialog" aria-modal="true" aria-label={preview.title} onKeyDown={e => { if (e.key === 'Escape') setPreviewId(null); }}>
            <div className="lib-ph">
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="eyebrow" style={{ color: KIND_META[kindOf(preview)].color }}>{KIND_META[kindOf(preview)].label}</div>
                <h3>{preview.title}</h3>
                <div className="small">
                  {preview.questions.length ? `${countQuestions(preview.questions)} questions${preview.pointsAssigned ? ` · ${preview.totalPoints} pts` : ''}` : 'Reading'}
                  {preview.createdByName ? ` · by ${preview.createdByName}` : ''}
                </div>
              </div>
              <button type="button" className="btn sm" autoFocus onClick={() => setPreviewId(null)} aria-label="Close preview"><X size={15} /></button>
            </div>
            {lockedForMe(preview) && (
              <div className="small" style={{ padding: '10px 16px 0', display: 'flex', gap: 6, alignItems: 'center' }}>
                <Lock size={12} /> Provisioned by {orgName}. Only its admins can change or remove it; make your own copy to edit.
              </div>
            )}
            <div className="lib-pt" role="tablist">
              <button type="button" role="tab" aria-selected={panelTab === 'page'} onClick={() => setPanelTab('page')}>Desk view</button>
              {hasOriginal(preview) && <button type="button" role="tab" aria-selected={panelTab === 'original'} onClick={() => setPanelTab('original')}>Original</button>}
              {!!preview.sacredLibrarySupplements?.length && <button type="button" role="tab" aria-selected={panelTab === 'deeper'} onClick={() => setPanelTab('deeper')}>Dig deeper</button>}
              {hasKey(preview) && (canAccessAnswerKey
                ? <button type="button" role="tab" aria-selected={panelTab === 'key'} onClick={() => setPanelTab('key')}><KeyRound size={13} /> Answer key</button>
                : <span className="small" style={{ alignSelf: 'center', marginLeft: 'auto' }}><Lock size={11} /> Answer key: teachers only</span>)}
            </div>
            <div className="lib-pb">
              {/* How it opens: the lesson's own template, read only, as students will get it. */}
              {panelTab === 'page' && preview.layoutPages?.length && !preview.questions.length && <LayoutPages pages={preview.layoutPages} title={preview.title} />}
              {panelTab === 'page' && !(preview.layoutPages?.length && !preview.questions.length) && (
                <LivingTemplateBespokeRenderer
                  templateId={dressed(preview).livingTemplateId || getDefaultLivingTemplateForUnit(preview).id}
                  unit={preview}
                  answers={{}}
                  onUpdateAnswer={() => {}}
                  supplements={[]}
                  readOnly
                />
              )}
              {panelTab === 'original' && (
                <div className="stack">
                  <div className="small">
                    {preview.sourceLabel || 'Original file'}
                    {preview.extractedFromHubTitle ? ` · from ${preview.extractedFromHubTitle}` : ''}
                    {preview.readByOcr ? ' · a scan, read from its page images: check it against the original' : ''}
                  </div>
                  {preview.sourceUrl && (
                    <a className="btn sm" style={{ justifySelf: 'start', textDecoration: 'none' }} href={preview.sourceUrl} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open the original</a>
                  )}
                  {preview.rawCurriculumText && <div className="lib-src">{preview.rawCurriculumText}</div>}
                </div>
              )}
              {/* Background for the teacher (and students, beside their work): never part of the assignment itself. */}
              {panelTab === 'deeper' && (
                <div className="stack">
                  <div className="small">Background from the Sacred Library that connects to this lesson. It isn’t part of the assignment.</div>
                  {(preview.sacredLibrarySupplements || []).map((sup, i) => (
                    <div key={i} className="lib-keyq">
                      <span className="small">{sup.categoryBadge} · {sup.era}</span>
                      <strong>{sup.title}</strong>
                      <span>{sup.summary}</span>
                      {sup.connectionToLesson && <span className="small">{sup.connectionToLesson}</span>}
                      {sup.primaryExcerpt && <span className="small" style={{ fontStyle: 'italic' }}>“{sup.primaryExcerpt}”</span>}
                    </div>
                  ))}
                </div>
              )}
              {panelTab === 'key' && canAccessAnswerKey && (
                <div className="stack">
                  {preview.rawAnswerKeyText && <div className="lib-src">{preview.rawAnswerKeyText}</div>}
                  {preview.questions.map(q => (
                    <div key={q.id} className="lib-keyq">
                      <strong>{q.label || q.number}. {q.prompt}</strong>
                      <span style={{ color: 'var(--ok)' }}>✓ {q.correctAnswer || 'Teacher-graded (written answer)'}</span>
                      {q.explanation && <span className="small">{q.explanation}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="lib-pf">
              {canAssign && assignable(preview) && (
                <button type="button" className="btn p" onClick={() => startAssign([preview.id])}>
                  <CalendarDays size={15} /> {isWork(preview) ? 'Assign to class' : 'Send to class'}
                </button>
              )}
              {canAssign && assignable(preview) && (
                <button type="button" className="btn sm" onClick={() => toggle(preview.id)}>{selected.includes(preview.id) ? 'Selected ✓' : 'Add to selection'}</button>
              )}
              {canChange(preview) && tier !== 'platform' && (
                <button type="button" className="btn sm" disabled={busy === preview.id} onClick={() => editInTela(preview)}><PenLine size={14} /> Edit in {CANVAS_BRAND}</button>
              )}
              {copyInto && currentUserUid && (tier === 'platform' || canUploadToLibrary) && (
                <button type="button" className="btn sm" disabled={busy === preview.id} onClick={() => makeCopy(preview)}
                  title={`An editable copy in ${copyInto.label}; the original stays as it is`}>
                  <Copy size={14} /> {tier === 'platform' ? `Copy to ${copyInto.label}` : lockedForMe(preview) ? 'Customize (my version)' : 'Make my copy'}
                </button>
              )}
              {tier === 'user' && canChange(preview) && (
                <button type="button" className="btn sm" disabled={busy === preview.id} onClick={() => shareToPlatform(preview)}><Globe2 size={14} /> Share to platform</button>
              )}
              <button type="button" className="btn sm" onClick={() => { setDeskView(preview); setPreviewId(null); }}>Open full reader</button>
              <button type="button" className="btn sm" onClick={() => { setFullPreview(preview); setPreviewId(null); }}>Side-by-side</button>
              <span className="grow" />
              {canChange(preview) && (confirmRemove ? (
                <button type="button" className="btn sm" style={{ background: 'rgba(255,84,112,.2)', borderColor: 'rgba(255,84,112,.5)' }}
                  onClick={() => { deleteIngestedUnit(orgId, preview.id, { shared: true }); setPreviewId(null); setSelected(s => s.filter(x => x !== preview.id)); refreshUnits(); }}>
                  Remove from library?
                </button>
              ) : (
                <button type="button" className="btn sm" aria-label="Remove from library" onClick={() => setConfirmRemove(true)}><Trash2 size={14} /></button>
              ))}
            </div>
          </aside>
        </>
      )}

      {scheduling && (
        <>
          <div className="lib-scrim" onClick={() => setScheduling(null)} />
          <div className="ce" style={{ display: 'contents' }}>
            <AssignScheduleSheet
              units={scheduling.map(id => visible.find(u => u.id === id)).filter((u): u is IngestedCurriculumUnit => !!u)}
              source={source}
              onClose={() => { setScheduling(null); if (sendAfter) { setSending(sendAfter); setSendAfter(null); } }}
              onDone={scheduled}
              onSaveProgram={onSaveProgram}
              teacherUid={currentUserUid}
            />
          </div>
        </>
      )}

      {sending && (
        <SendToClassSheet
          items={sending.map(id => visible.find(u => u.id === id)).filter((u): u is IngestedCurriculumUnit => !!u).map(u => ({ title: u.title, unit: u }))}
          orgId={orgId}
          programs={tier === 'org' ? programs : (otherPrograms || []).map(o => o.program)}
          onClose={() => setSending(null)}
          onDone={msg => { setSending(null); setSelected([]); setStatus(msg); }}
        />
      )}

      {deskView && (
        <DeskView
          unit={dressed(deskView)}
          canViewAnswerKey={canAccessAnswerKey}
          onClose={() => setDeskView(null)}
          // A teacher changing the words of the organization's lesson gets their own custom version; the original is never edited.
          onEdit={canChange(deskView) && tier !== 'platform' ? () => { const u = deskView; setDeskView(null); void editInTela(u); }
            : lockedForMe(deskView) && copyInto && currentUserUid && canUploadToLibrary ? () => { const u = deskView; setDeskView(null); void makeCopy(u); } : undefined}
        />
      )}

      {lookOpen && <DocumentLookSheet orgId={orgId} orgName={orgName} isAdmin={!!viewerIsAdmin} viewerUid={currentUserUid || ''} onClose={() => setLookOpen(false)} />}

      {fullPreview && (
        <TelaDocumentPreviewModal
          isOpen
          onClose={() => setFullPreview(null)}
          title={fullPreview.title}
          telaDocId={fullPreview.telaDocId}
          unit={fullPreview}
          originalUrl={fullPreview.sourceUrl}
          originalText={fullPreview.rawCurriculumText}
          answerKeyText={canAccessAnswerKey ? fullPreview.rawAnswerKeyText : undefined}
          canViewAnswerKey={canAccessAnswerKey}
          orgName={orgName}
          departmentFolder={fullPreview.departmentFolder || (isStandaloneTeacher ? 'Lessons & Course Resources' : 'Christian Education')}
        />
      )}

    </div>
  );
};

export default OrgLessonLibraryHub;
