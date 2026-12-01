/**
 * Support help articles — what Aria may answer from.
 *
 * The starter set below is deliberately short and only states things that are true in the app today.
 * The owner edits, adds and removes articles in Admin → Support → Help articles; the saved set lives in
 * the server-only doc `supportDesk/kb` and replaces these defaults entirely once saved.
 *
 * Retrieval reuses Front Desk's scorer (services/crew/frontDesk.retrieve) so both crew members match
 * questions the same way. Pure — safe in node tests.
 */
import { retrieve, unsupportedTokens, type DeskFact } from '../crew/frontDesk';
import type { HelpArticle, TicketCategory } from './supportTypes';

export const MAX_ARTICLES = 200;
export const MAX_ARTICLE_BODY = 3000;

export const STARTER_ARTICLES: HelpArticle[] = [
  {
    id: 'plans-cancel', category: 'billing', title: 'See, change or cancel your plan',
    body: 'Open Settings → Money → Plans & billing. It lists every plan you pay for, the next renewal date and your receipts. Use Manage on a plan to change or cancel it. Cancelling keeps the plan until the end of the period you already paid for.',
    keywords: 'cancel subscription plajah+ plus renew receipt invoice downgrade upgrade billing portal',
  },
  {
    id: 'passkeys', category: 'login', title: 'Sign in with a passkey',
    body: 'A passkey lets you sign in with your fingerprint, face or Windows Hello instead of a password. Add one in Settings → Account & Security → Passkeys while you are signed in. Each device you use needs its own passkey, or one synced by your phone or password manager.',
    keywords: 'passkey fingerprint face windows hello biometric touch id',
  },
  {
    id: 'sign-in-method', category: 'login', title: 'Can’t sign in',
    body: 'Use the same way you signed up: if you joined with Google, choose Google on the sign-in screen rather than typing your email and a password. If you use email and password and have forgotten it, use the password reset on the sign-in screen and check your spam folder for the email. If none of that works, tell me what you see on the screen and I’ll pass it on.',
    keywords: 'log in login sign in password forgot reset google email locked out cannot get in',
  },
  {
    id: 'files-account', category: 'content', title: 'Files, Drive and Send need a Plajah account',
    body: 'Files, Drive and Send are tied to your Plajah account so your files stay yours and sync across your devices. Sign in (or create a free account) to use them; guest sessions cannot open them.',
    keywords: 'files drive send guest account required sign in storage sync',
  },
  {
    id: 'block-mute', category: 'safety', title: 'Block or mute someone',
    body: 'Open Settings → Privacy & Safety → Privacy & content safety to see and manage the accounts you have blocked or muted, make your account private, and set who can see your posts.',
    keywords: 'block mute private account audience harass stop contacting me',
  },
  {
    id: 'report-bug-trace', category: 'bug', title: 'What I see when you report a problem',
    body: 'When you report a problem from inside the app, the last few minutes of what the app did (screens opened, requests that failed, errors) are attached for whoever fixes it. It does not include your messages, files or passwords.',
    keywords: 'privacy what do you collect trace logs report bug',
  },
  {
    id: 'slow-or-stuck', category: 'bug', title: 'A page is stuck, blank or won’t load',
    body: 'First try a refresh. In the Windows app, close it fully and reopen it. If the problem is on one page only, tell me which page and what you clicked just before — I already have the app’s recent activity, so a short description is enough.',
    keywords: 'blank white screen stuck loading spinning frozen freeze not loading refresh',
  },
];

/** Normalise an owner-edited article list. Returns a reason when it can't be saved. */
export function cleanArticles(rows: unknown, now: number): { ok: boolean; reason?: string; articles: HelpArticle[] } {
  if (!Array.isArray(rows)) return { ok: false, reason: 'Send a list of articles.', articles: [] };
  if (rows.length > MAX_ARTICLES) return { ok: false, reason: `At most ${MAX_ARTICLES} articles.`, articles: [] };
  const cats: TicketCategory[] = ['bug', 'login', 'account', 'billing', 'content', 'safety', 'copyright', 'feature', 'question', 'other'];
  const seen = new Set<string>();
  const out: HelpArticle[] = [];
  for (const r of rows as any[]) {
    const title = String(r?.title ?? '').trim().slice(0, 140);
    const body = String(r?.body ?? '').trim().slice(0, MAX_ARTICLE_BODY);
    if (!title || !body) return { ok: false, reason: 'Every article needs a title and a body.', articles: [] };
    let id = String(r?.id ?? '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 60) || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    const category = cats.includes(r?.category) ? r.category : 'question';
    out.push({
      id, title, body, category,
      keywords: String(r?.keywords ?? '').slice(0, 300) || undefined,
      view: r?.view ? String(r.view).slice(0, 60) : undefined,
      updatedAt: now,
    });
  }
  return { ok: true, articles: out };
}

export function articlesToFacts(articles: HelpArticle[]): DeskFact[] {
  return articles.map(a => ({ id: a.id, label: a.title, text: `${a.title}. ${a.body}${a.keywords ? ` (${a.keywords})` : ''}`, source: 'faq' as const }));
}

/** The help articles that best match a message (empty when nothing matches). */
export function findArticles(text: string, articles: HelpArticle[], max = 4): HelpArticle[] {
  const byId = new Map(articles.map(a => [a.id, a]));
  // Same stemming as frontDesk's scorer, so these filler words are really skipped.
  const ignore = ['plajah', 'aria', 'help', 'please', 'thanks', 'thank', 'hi', 'hello', 'hey', 'app', 'just', 'need', 'want',
    // "That didn't fix it", "still not working", "I tried again" say nothing about WHICH problem.
    'fix', 'fixed', 'work', 'working', 'works', 'still', 'not', 'didnt', 'doesnt', 'dont', 'isnt', 'wont', 'cant', 'tried', 'try', 'again',
    'yes', 'okay', 'also', 'now', 'get', 'got', 'thing', 'something', 'anything', 'really', 'same', 'issue', 'problem']
    .map(w => w.replace(/(ing|ed|es|s)$/, ''));
  // Join contractions ("didn’t" → "didnt") and drop 1–2 letter fragments before scoring.
  const clean = String(text || '').replace(/[‘’ʼ']/g, '').split(/\s+/).filter(w => w.replace(/[^a-z0-9]/gi, '').length > 2).join(' ');
  return retrieve(clean, articlesToFacts(articles), max, ignore).map(f => byId.get(f.id)!).filter(Boolean);
}

/** Numbers, emails and links in a reply that none of the cited articles contain. */
export function unsupportedInReply(reply: string, cited: HelpArticle[]): string[] {
  return unsupportedTokens(reply, articlesToFacts(cited));
}
