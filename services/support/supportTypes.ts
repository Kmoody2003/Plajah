/**
 * Plajah Support — shared types.
 *
 * Aria is the face people talk to. Behind her, the Support Desk crew member files and works tickets,
 * and anything outside its charter (money, safety, legal, account takeovers, anything it is unsure of)
 * goes to a person: today that is Plajah's owner, later the first support hire.
 *
 * Pure types. No Firebase, no model calls — safe in node tests and the dev preview.
 */

export type TicketCategory =
  | 'bug'        // something broke or behaves wrong
  | 'login'      // cannot sign in, verification, passkeys
  | 'account'    // profile, email, account type, deletion request
  | 'billing'    // plans, charges, refunds, payouts
  | 'content'    // uploads, processing, missing files, Drive, Tela saves
  | 'safety'     // harassment, threats, self-harm, child safety, impersonation
  | 'copyright'  // someone used my work / takedown
  | 'feature'    // idea or request
  | 'question'   // how do I…
  | 'other';

export type TicketPriority = 'urgent' | 'high' | 'normal' | 'low';

/**
 * open             — new, Aria is on it
 * waiting_on_you   — Aria or the owner asked the person something
 * waiting_on_owner — handed to a person (escalated or Aria could not solve it)
 * resolved         — fixed or answered; the person can reopen by replying
 * closed           — done, no further replies expected
 */
export type TicketStatus = 'open' | 'waiting_on_you' | 'waiting_on_owner' | 'resolved' | 'closed';

/** Why a ticket went to a person. Shown to the owner, and in plain words to the person. */
export type EscalationReason =
  | 'safety' | 'self_harm' | 'child_safety' | 'account_takeover' | 'money' | 'legal' | 'copyright'
  | 'data_deletion' | 'asked_for_person' | 'repeat_contact' | 'not_sure' | 'model_unavailable';

export type MessageFrom = 'user' | 'aria' | 'owner' | 'system';

export interface TicketMessage {
  id: string;
  from: MessageFrom;
  text: string;
  at: number;
  /** For Aria's messages: 'model' when a model wrote it, 'rules' when it came from the rules alone. */
  by?: 'model' | 'rules' | 'person';
  /** Help articles Aria grounded the reply in (article ids). */
  cites?: string[];
  /** Owner-only note; never shown to the person. */
  internal?: boolean;
}

/** What the app knew when the ticket was filed. Captured automatically, shown to the owner only. */
export interface TicketContext {
  view?: string;
  url?: string;
  userAgent?: string;
  viewport?: string;
  /** Feature tag from a beta "Give feedback" pill ('chora-next', …). */
  feature?: string;
  /** The readable last-5-minutes session trace (services/sessionTrace). */
  traceText?: string;
  /** Failed request lines from the trace. */
  netFailures?: string[];
  /** App build (__PJ_VERSION__) and platform. */
  appVersion?: string;
  platform?: string;
}

export interface SupportTicket {
  id: string;
  /** Short human reference: "S-7K2Q9". */
  ref: string;
  uid: string | null;
  /** Contact for a signed-out (guest) ticket, or the account email. Owner-only. */
  email: string;
  name: string;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  /** true while not resolved/closed — the single field the queue queries (no composite index needed). */
  active: boolean;
  /** Who holds it now. */
  holder: 'aria' | 'owner';
  escalation?: { reason: EscalationReason; at: number; note: string };
  messages: TicketMessage[];
  context: TicketContext;
  /** The person has an owner/Aria reply they have not opened yet. */
  unreadForUser: boolean;
  /** The owner has a user message they have not opened yet. */
  unreadForOwner: boolean;
  createdAt: number;
  updatedAt: number;
  firstResponseAt?: number;
  resolvedAt?: number;
  /** Where it came from. */
  source: 'chat' | 'guest' | 'intake';
  /** errorReports / loginIssues doc this ticket was made from (intake). */
  intakeRef?: string;
  /** Fixer repairs offered on this ticket and not yet taken (newest last). */
  repairOffer?: RepairOffer;
  /** Fixer repairs run on this ticket, with what it takes to undo each one. Owner sees undo data; the person doesn't. */
  repairs?: TicketRepair[];
}

/** Fixer (phase 2): allow-listed, reversible repairs on the person's own data. See services/support/repairs.ts. */
export type RepairId = 'drive_trash_restore' | 'plan_resync';

/** One thing a repair could act on (a file in the trash), for the person to pick. */
export interface RepairTarget { id: string; label: string; detail?: string }

/** A dry run: exactly what would change. Nothing is written to make one. */
export interface RepairPreview {
  repairId: RepairId;
  title: string;
  /** false = nothing to do, or not allowed; `reason` says why in plain words. */
  ok: boolean;
  reason?: string;
  /** One line per change, in plain words ("Restore “Sermon.mp4” (120 MB) to Sermons"). */
  changes: string[];
  /** Set when the person must pick what to act on before it can apply. */
  targets?: RepairTarget[];
  target?: string;
}

export interface RepairOffer { repairId: RepairId; title: string; preview: RepairPreview; at: number }

export interface TicketRepair {
  id: string;
  repairId: RepairId;
  title: string;
  target?: string;
  /** The preview's change lines the person confirmed. */
  changes: string[];
  /** What actually happened, in plain words. */
  result: string;
  status: 'applied' | 'undone';
  appliedAt: number;
  /** Owner-only: what undo needs. Stripped from the person's view. */
  undo: Record<string, unknown>;
  undoneAt?: number;
  undoneBy?: 'user' | 'owner';
  undoResult?: string;
}

/** What the person sees of a repair: no undo data. */
export type TicketRepairView = Omit<TicketRepair, 'undo'> & { canUndo: boolean };

/** A help article Aria may answer from. Editable by the owner in the admin queue. */
export interface HelpArticle {
  id: string;
  title: string;
  /** Plain steps or explanation. Aria may only state numbers/links that appear here. */
  body: string;
  category: TicketCategory;
  keywords?: string;
  /** Where in the app it applies (a NAVIGATE view id), for a "Take me there" button. */
  view?: string;
  updatedAt?: number;
}

/** What the person sees of a ticket: no owner notes, no raw trace, no internal fields. */
export interface TicketView {
  id: string;
  ref: string;
  subject: string;
  category: TicketCategory;
  status: TicketStatus;
  holder: 'aria' | 'owner';
  messages: TicketMessage[];
  unread: boolean;
  createdAt: number;
  updatedAt: number;
  /** Plain-words line about where it is ("With Plajah's owner — usually a day or two"). */
  where: string;
  /** A repair Aria offered, waiting for the person to confirm. */
  repairOffer?: RepairOffer;
  repairs?: TicketRepairView[];
}

/** Aria's reply to one message. */
export interface AriaReply {
  text: string;
  by: 'model' | 'rules';
  cites: string[];
  /** The Help article to offer as a "Take me there" button. */
  article?: { id: string; title: string; view?: string };
  /** Set when this turn handed the ticket to a person. */
  escalated?: EscalationReason;
  /** Aria thinks it is solved and asks the person to confirm. */
  askResolved?: boolean;
  /** A Fixer repair Aria offers, with its dry run. Applies only when the person confirms. */
  repairOffer?: RepairOffer;
}
