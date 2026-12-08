// Which top-level Firestore collections live in the plajah-ops database instead of plajah-prod.
//
// Firebase caps one database's ruleset at 256,000 compiled bytes, and plajah-prod outgrew it, so the
// org back office (ChMS, accounting, billing, HQ, church, Elevate Live, CRM, laundry, org vaults)
// moved to its own database with its own rules (firestore.ops.rules). This list is the single source
// of truth: the client (services/firebase.ts → dbFor), the server's REST helpers (dbIdFor) and the
// mirror/migration scripts all read it. Adding a collection here means moving its rule block into
// firestore.ops.rules too.
//
// Dependency-free on purpose: imported by both the browser bundle and server.ts.

export const PROD_DATABASE_ID = 'plajah-prod';
export const OPS_DATABASE_ID = 'plajah-ops';

export const OPS_COLLECTIONS: ReadonlySet<string> = new Set([
  // Accounting
  'acctAccounts', 'acctAlerts', 'acctBankAccounts', 'acctBankTxns', 'acctBudgets', 'acctExpenses',
  'acctJournals', 'acctPeriods', 'acctProjects', 'acctVendors',
  // Film Production Books (services/film/store.ts) — entries/pos/snapshots are its subcollections
  'filmProductions',
  // Billing / invoicing
  'billingCounters', 'billingCustomers', 'billingEstimates', 'billingInvoices', 'billingItems',
  'billingPaymentLinks', 'billingSettings', 'posReceipts',
  // Church management
  'chmsAttendance', 'chmsAudit', 'chmsBatches', 'chmsCareFlags', 'chmsClaims', 'chmsContributions',
  'chmsFinanceMeta', 'chmsHouseholds', 'chmsImports', 'chmsMessages', 'chmsNotes', 'chmsPayoutLines',
  'chmsPayouts', 'chmsPeople', 'chmsPledges', 'chmsShifts', 'chmsTasks', 'memberTasks',
  'churchEduAssignments', 'churchEduAnswerKeys', 'churchEduJoinRequests', 'churchEduSubmissions', 'churchEduExtensions', 'churchEduLedger',
  'orgAnnouncements', 'announcementResponses', 'docTemplates', 'orgTemplatePolicies', 'lessonLibrary', 'enrollments', 'classThreads', 'classMedia', 'liveSources',
  'churchPrayers', 'churchPrograms', 'congregants', 'donations',
  // Faith tools + fundraising (services/faithService, services/fundraisingService)
  'orgYahrzeits', 'chmsDues', 'fundraiserPages', 'fundraiserGifts', 'auctionItems', 'auctionBids', 'raffles', 'raffleEntries',
  // Content HQ + org assets
  'contentRepurposeJobs', 'hqActivity', 'hqAlertState', 'hqAssetVersions', 'hqAuditLog', 'hqComments',
  'hqGuestDecisions', 'hqReviewRequests', 'hqShareLinks', 'orgAssets', 'orgAssetText', 'mediaTrash', 'orgOnboardingVault',
  'orgSecurityEvents',
  // CRM
  'crmActivities', 'crmContacts',
  // Elevate Live
  'elevateBriefings', 'elevateLiveConfigs', 'elevateLiveRuns',
  // Laundry
  'laundryAccounts', 'laundryCounters', 'laundryInvoiced', 'laundryInvoices', 'laundryReminders',
  'laundrySettings',
  // Live co-editing of creative projects (services/coedit): ops log, snapshots, shared history,
  // presence and drafts. Self-contained rules (membership lives on the project doc).
  'coedit',
  // A document's append-only paper trail (services/coedit/audit.ts).
  'docAudit',
  // Who beyond a document's members may see its media (routes/coeditSecurity.ts). Server only.
  'telaMediaRelease',
  // Moved 2026-10-29 when plajah-prod's ruleset went over the 256,000-byte cap again (265,327).
  // Education staff tools: worksheets + keys, template assignments, integrity, periodicals, council.
  'digital_worksheets', 'digital_worksheet_keys', 'worksheet_assignments', 'worksheet_submissions',
  'assignment_quality', 'assignment_quality_feedback', 'assignment_quality_events', 'teacherIntegrity',
  'assignmentTemplates', 'templateSubmissions', 'templateLibrary', 'templateAssignments', 'districtPersona',
  'periodicalIssues', 'educationCommons', 'educationCouncilMembers', 'progress_reports',
  // Business back office: POS, inventory, staff, auto/laundry tickets, signage, garage sale.
  'businesses', 'businessStaffIndex', 'storeProducts', 'storeOrders', 'stockMoves', 'storeRefunds',
  'tickets', 'vehicles', 'inspections', 'signageSlides', 'garageSale',
  // Press + rights admin.
  'newsroom_stories', 'newsroom_pitches', 'newsroom_claims', 'press_credentials', 'licenseRequests',
  'registryWorks', 'registryRefs', 'registryProducts', 'registryManifestations', 'ad_campaigns', 'promoBookings',
  // Other self-contained blocks.
  'bulletins', 'lectioServiceNotes', 'wellbeingRequests', 'scheduled_posts', 'experienceFilms', 'melosProductions',
  // Moved 2026-11-07: plajah-prod had zero rules headroom. Community spaces whose rules read nothing else:
  // discussion boards, presence, World Cup rooms/clubs, community notes, Ora, photo critiques/salons, Halloween vault.
  'discussionBoards', 'discussionPosts', 'discussionComments', 'discussionVotes', 'discussionAliases', 'now_active',
  'wcMatchRooms', 'wcVideoRooms', 'wcFanClubs', 'community_notes', 'oraCorner', 'oraRestLoops',
  'photoCritiques', 'photoSalons', 'halloweenVaultRooms',
  // Live party games (routes/liveGames.ts): written only by the server; clients read all but liveGameSecrets.
  'liveGames', 'liveGameStrokes', 'liveGameFeed', 'liveGamePlayers', 'liveGameSecrets', 'liveGameAnswers',
  // Cloud saves for first-party games (services/gameSaves.ts): one doc per player per game. New here, so it never had data in plajah-prod to copy.
  'gameSaves',
  // First-party game telemetry (routes/gameTelemetry.ts): server-only, no client rules. Raw batches carry a TTL field (expireAt).
  'gameTelemetryBatches', 'gameTelemetryDaily', 'gameTelemetrySeen',
]);

/** Additional named Firestore databases beyond plajah-prod and plajah-ops.
 *  Firebase caps every database at 256,000 compiled rule bytes (~500 functions/scope). If plajah-prod
 *  or plajah-ops ever approaches 88% (reported by `npm run rules:check`), create a new database in GCP,
 *  add its entry to firebase.json and register its collections here: client dbFor(), server dbIdFor(),
 *  opsMirror, migrateOpsCollections.mjs, deployRules.mjs and CI all pick it up automatically. */
export const EXTRA_DATABASE_COLLECTIONS: Readonly<Record<string, ReadonlySet<string>>> = {};

/** All secondary databases that receive mirrored auth docs (OPS_MIRRORED_COLLECTIONS). */
export const SECONDARY_DATABASE_IDS: readonly string[] = [
  OPS_DATABASE_ID,
  ...Object.keys(EXTRA_DATABASE_COLLECTIONS),
];

/** plajah-prod collections copied read-only into secondary databases, because rules can't read across
 *  databases. Kept in sync by the server (services/opsMirror.ts). */
export const OPS_MIRRORED_COLLECTIONS = ['organizations', 'productions', 'businessPages', 'admins'] as const;

/** The database a document path lives in, from its first segment ('chmsPeople/abc' or 'chmsPeople'). */
export function dbIdFor(pathOrCollection: string, defaultDbId: string = PROD_DATABASE_ID): string {
  const first = pathOrCollection.replace(/^\/+/, '').split('/')[0];
  if (OPS_COLLECTIONS.has(first)) return OPS_DATABASE_ID;
  for (const [dbId, cols] of Object.entries(EXTRA_DATABASE_COLLECTIONS)) {
    if (cols.has(first)) return dbId;
  }
  return defaultDbId;
}
