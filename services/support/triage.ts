/**
 * Support triage — rules first, always.
 *
 * Every message is read by these rules before any model sees it. A rules escalation (safety, money,
 * legal, account takeover…) can never be undone by a model: the model may refine the category of an
 * ordinary ticket, nothing more. Pure functions — safe in node tests.
 */
import type { EscalationReason, TicketCategory, TicketPriority } from './supportTypes';

export interface Triage {
  category: TicketCategory;
  priority: TicketPriority;
  escalate?: EscalationReason;
}

const R = (src: string) => new RegExp(src, 'i');

/** Ordered: the first match wins, so the most serious come first. */
const ESCALATIONS: { reason: EscalationReason; category: TicketCategory; priority: TicketPriority; re: RegExp }[] = [
  { reason: 'self_harm', category: 'safety', priority: 'urgent',
    re: R(String.raw`\b(kill(ing)? myself|suicid\w*|end(ing)? (my|it all|my own) life|want to die|don'?t want to (live|be alive)|self[- ]?harm|hurt(ing)? myself|cut(ting)? myself)\b`) },
  { reason: 'child_safety', category: 'safety', priority: 'urgent',
    re: R(String.raw`\b(csam|groom(ing|ed)?|child (porn|abuse|exploitation)|(child|minor|kid|underage|\d{1,2} ?(yo|year[- ]old))\W+(\w+\W+){0,6}(nude|naked|sexual|explicit|sext\w*))\b`) },
  { reason: 'account_takeover', category: 'login', priority: 'urgent',
    re: R(String.raw`\b(hack(ed|er)|someone (else )?(logged|got|broke) into|changed my (password|email) (and|but)|not me who|stolen account|account (was )?(stolen|compromised|taken over)|locked me out of my own)\b`) },
  { reason: 'safety', category: 'safety', priority: 'high',
    re: R(String.raw`\b(threat(en(ed|ing)?)?|harass(ed|ing|ment)?|stalk(ed|ing|er)?|dox(x)?(ed|ing)?|blackmail\w*|extort\w*|impersonat\w*|pretending to be me|revenge porn|leaked my (photos|pictures|address))\b`) },
  { reason: 'money', category: 'billing', priority: 'high',
    re: R(String.raw`\b(refund\w*|charged (me )?(twice|two times|double|again|without)|double[- ]charged?|chargeback|unauthori[sz]ed (charge|payment)|(did ?n[o']t|never) (get|got|received?) (paid|my (payout|money|payment))|payout (is )?(missing|late|wrong)|money (is )?missing|take my money)\b`) },
  { reason: 'legal', category: 'other', priority: 'high',
    re: R(String.raw`\b(lawyer|attorney|sue|suing|lawsuit|subpoena|court order|legal action|cease and desist|gdpr|ccpa|data (access )?request|law enforcement|police report)\b`) },
  { reason: 'copyright', category: 'copyright', priority: 'high',
    re: R(String.raw`\b(copyright\w*|dmca|takedown|stole my (music|song|beat|video|art|artwork|photo|work|book|content)|using my (music|song|beat|video|art|photo|work) without)\b`) },
  { reason: 'data_deletion', category: 'account', priority: 'normal',
    re: R(String.raw`\b(delete (my|the) (whole |entire )?account|close my account|delete all (of )?my (data|stuff|content)|erase my (data|account)|remove my account)\b`) },
  { reason: 'asked_for_person', category: 'other', priority: 'normal',
    re: R(String.raw`\b((talk|speak|chat) (to|with) (a |an |the )?(real |actual )?(human|person|someone|somebody|agent|owner|staff|representative|manager)|real person|human please|not a (bot|robot|ai))\b`) },
];

const CATEGORIES: { category: TicketCategory; re: RegExp }[] = [
  { category: 'login', re: R(String.raw`\b(log ?in|sign ?in|signin|logged out|password|verification (code|email)|verify my (email|account)|passkey|locked out|two[- ]factor|2fa|can'?t get in)\b`) },
  { category: 'billing', re: R(String.raw`\b(billing|subscription|subscribe|plan|plajah\+|plajah plus|cancel|charge[ds]?|invoice|receipt|payment|card|credits?|payout|price|pricing)\b`) },
  { category: 'content', re: R(String.raw`\b(upload\w*|processing|transcod\w*|stuck at|video won'?t|won'?t play|missing (file|video|photo|song|track)|my files|drive|send|autosave|didn'?t save|lost my (work|project|file|edits)|storage)\b`) },
  { category: 'bug', re: R(String.raw`\b(error|crash\w*|broken|bug|glitch\w*|doesn'?t work|does not work|not working|won'?t (load|open|work)|blank (screen|page)|freez\w*|stuck|spinning|keeps (closing|loading|reloading))\b`) },
  { category: 'feature', re: R(String.raw`\b(feature request|would be (nice|great|cool)|can you add|could you add|please add|suggestion|idea|wish (it|you|there))\b`) },
  { category: 'question', re: R(String.raw`^(how|where|what|why|when|can i|is there|do you|does)\b|\b(how do i|how to|where (is|do i|can i)|what is)\b`) },
  { category: 'account', re: R(String.raw`\b(account type|profile|username|handle|display name|change my email|my account)\b`) },
];

const LOST_WORK = R(String.raw`\b(lost (all )?my|all my (files|videos|songs|work|projects) (are )?(gone|missing)|deleted my (work|project|files)|everything is gone)\b`);

export function triage(text: string): Triage {
  const t = String(text || '').slice(0, 4000);
  for (const e of ESCALATIONS) if (e.re.test(t)) return { category: e.category, priority: e.priority, escalate: e.reason };
  const hit = CATEGORIES.find(c => c.re.test(t));
  const category: TicketCategory = hit?.category || 'other';
  let priority: TicketPriority = category === 'feature' ? 'low' : category === 'question' ? 'low' : 'normal';
  if (LOST_WORK.test(t)) priority = 'high';
  return { category, priority };
}

const RANK: Record<TicketPriority, number> = { urgent: 3, high: 2, normal: 1, low: 0 };
/** The higher of two priorities — a later message can raise a ticket's priority, never lower it. */
export const maxPriority = (a: TicketPriority, b: TicketPriority): TicketPriority => (RANK[a] >= RANK[b] ? a : b);
export const priorityRank = (p: TicketPriority) => RANK[p] ?? 1;

/**
 * Merge a model's suggested category into a rules triage. The model may only fill in a category the
 * rules left as 'other', and may never touch an escalated ticket.
 */
export function refineCategory(rules: Triage, modelCategory: unknown): Triage {
  if (rules.escalate || rules.category !== 'other') return rules;
  const ok: TicketCategory[] = ['bug', 'login', 'account', 'billing', 'content', 'feature', 'question', 'other'];
  const c = String(modelCategory || '') as TicketCategory;
  return ok.includes(c) ? { ...rules, category: c } : rules;
}

/** Plain-words line for the person about why a person is taking over. Never blames them. */
export function escalationLine(reason: EscalationReason): string {
  switch (reason) {
    case 'self_harm':
      return 'I’m really glad you told me. You don’t have to go through this alone. If you’re in the US, you can call or text 988 any time to reach the Suicide & Crisis Lifeline, and if you’re in danger right now please call 911 or your local emergency number. I’ve also flagged this for Plajah’s owner to read first.';
    case 'child_safety':
      return 'Thank you for reporting this — it’s the most serious kind of report we get. I’ve sent it straight to Plajah’s owner to act on first. If a child is in immediate danger, please call 911 or your local emergency number. In the US you can also report it to the NCMEC CyberTipline at report.cybertip.org.';
    case 'account_takeover':
      return 'That sounds stressful — let’s get your account back. I’ve marked this urgent and handed it to Plajah’s owner, who can check sign-in history and lock things down. If you can still get in, change your password now and sign out of other devices.';
    case 'safety':
      return 'I’m sorry you’re dealing with this. I’ve passed it to Plajah’s owner to review first. You can also block the person from their profile so they can’t reach you while this is looked at.';
    case 'money':
      return 'Anything involving money is checked by a person, never by me alone — I’ve handed this to Plajah’s owner with everything you told me, so you won’t have to explain it again.';
    case 'legal':
      return 'Legal matters go to Plajah’s owner directly. I’ve passed this along with your message as written.';
    case 'copyright':
      return 'Thanks for flagging this. Copyright claims are reviewed by a person — I’ve sent yours to Plajah’s owner. If you have a link to the content and proof it’s yours, add it here and it goes with the claim.';
    case 'data_deletion':
      return 'I can’t delete accounts or data myself — that’s on purpose, so nothing is lost by mistake. I’ve passed your request to Plajah’s owner, who will confirm with you before anything is removed.';
    case 'asked_for_person':
      return 'Of course. I’ve handed this to Plajah’s owner. Plajah is a small team right now, so a reply can take a day or two — everything you’ve told me goes with it.';
    case 'repeat_contact':
      return 'We’ve gone back and forth on this without fixing it, so I’ve handed it to Plajah’s owner with the whole conversation.';
    case 'model_unavailable':
    case 'not_sure':
    default:
      return 'I want to get this right rather than guess, so I’ve handed it to Plajah’s owner with everything you’ve told me.';
  }
}
