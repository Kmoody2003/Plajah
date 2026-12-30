// Universities, labs and museums on Museion, and a researcher's own ORCID iD.
// A campus proves it owns its web domain. Its research office then sees only the projects a lead chose to share with it.
// It can confirm approvals and take copies. It cannot remove people, change work or touch credit: no such request exists.
import type { LedgerEntry } from './ledger';

export interface Domain { name: string; code: string; at: number; provenAt?: number }
export interface Officer { uid: string; who: string; name: string; at: number }
export interface Campus { id: string; name: string; createdAt: number; updatedAt: number; domains: Domain[]; officers: Officer[]; /** a sign-in connection set up by Plajah, such as saml.example */ provider?: string; officeCode: string; ledger: LedgerEntry[] }
export type CampusCard = { id: string; name: string; proven: boolean };
export interface CampusView extends CampusCard { domains: Array<{ name: string; proven: boolean; code?: string }>; office: boolean; provider?: string; officeCode?: string; officers?: Array<{ name: string; at: number; me: boolean }>; record?: Array<{ at: number; by: string; kind: string }> }

/** Where someone worked, and when. Leaving ends it; the time there stays. */
export interface Affiliation { id: string; name: string; domain: string; from: number; to?: number }
export interface Person { who: string; orcid?: string; orcidName?: string; orcidAt?: number; campuses?: Affiliation[] }

export const LEVELS = { SUMMARY: 'Name, team, stage and approvals', FULL: 'Everything a public reader could see' } as const;
export type Level = keyof typeof LEVELS;
export interface CampusShare { id: string; name: string; level: Level; at: number; by: string; to?: number }
export const APPROVALS = { ETHICS: 'Ethics (IRB)', ANIMAL: 'Animal care', BIOSAFETY: 'Biosafety', DATA: 'Data protection', PERMIT: 'Permit or site access', OTHER: 'Other approval' } as const;
export type ApprovalKind = keyof typeof APPROVALS;
export interface Approval { id: string; at: number; by: string; kind: ApprovalKind; ref: string; from: string; until?: string; confirmed?: { at: number; by: string; campus: string }; ended?: { at: number; by: string; why: string } }
export interface OfficeProject { id: string; title: string; question: string; discipline: string; lead: string; people: number; stage?: string; updatedAt: number; level: Level; approvals: Approval[]; to?: number }

const DAY = 86_400_000;
/** How an approval stands today, in words. */
export function approvalNow(a: Approval, now = Date.now()): { say: string; tone: 'good' | 'warn' | 'bad' | 'quiet' } {
  if (a.ended) return { say: 'Ended', tone: 'quiet' };
  if (Date.parse(a.from) > now) return { say: `Starts ${a.from}`, tone: 'quiet' };
  if (!a.until) return { say: 'In force', tone: 'good' };
  const left = Math.ceil((Date.parse(a.until) + DAY - now) / DAY);
  return left <= 0 ? { say: 'Out of date', tone: 'bad' } : left <= 60 ? { say: `Ends in ${left} ${left === 1 ? 'day' : 'days'}`, tone: 'warn' } : { say: 'In force', tone: 'good' };
}
export const cleanDomain = (s: string) => { const d = s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '').replace(/^.*@/, ''); return d.length <= 200 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(d) ? d : ''; };
/** eng.example.edu, then example.edu. Never the bare ending. */
export const domainsAbove = (d: string) => { const p = d.split('.'); return p.slice(0, -1).map((_, i) => p.slice(i).join('.')).slice(0, 6); };

// ── ORCID ──
/** The iD in its usual form, or '' when it is mistyped. The last character is a check digit (ISO 7064 11-2). */
export function orcidOf(s: string): string {
  const d = s.trim().toUpperCase().replace(/^.*ORCID\.ORG\//, '').replace(/[^0-9X]/g, ''); if (!/^\d{15}[\dX]$/.test(d)) return '';
  let t = 0; for (const c of d.slice(0, 15)) t = (t + Number(c)) * 2; const r = (12 - (t % 11)) % 11;
  return (r === 10 ? 'X' : String(r)) === d[15] ? d.replace(/(.{4})(?=.)/g, '$1-') : '';
}
export interface Published { title: string; year?: string; where?: string; doi?: string; url?: string }
export function readOrcid(j: any): { name: string; links: string[]; works: Published[] } {
  const n = j?.person?.name, name = n?.['credit-name']?.value || [n?.['given-names']?.value, n?.['family-name']?.value].filter(Boolean).join(' ');
  return {
    name: String(name || ''), links: (j?.person?.['researcher-urls']?.['researcher-url'] ?? []).map((x: any) => String(x?.url?.value ?? '')).filter(Boolean),
    works: (j?.['activities-summary']?.works?.group ?? []).flatMap((g: any) => {
      const w = g?.['work-summary']?.[0], title = w?.title?.title?.value; if (!title) return [];
      const doi = (w['external-ids']?.['external-id'] ?? []).find((x: any) => x['external-id-type'] === 'doi' && x['external-id-relationship'] === 'self')?.['external-id-value'];
      return [{ title: String(title).slice(0, 400), ...(w['publication-date']?.year?.value ? { year: String(w['publication-date'].year.value) } : {}), ...(w['journal-title']?.value ? { where: String(w['journal-title'].value).slice(0, 200) } : {}), ...(doi && /^10\.\d{4,9}\/\S+$/.test(String(doi).replace(/^https?:\/\/(dx\.)?doi\.org\//, '')) ? { doi: String(doi).replace(/^https?:\/\/(dx\.)?doi\.org\//, '') } : {}), ...(/^https?:\/\//.test(w.url?.value ?? '') ? { url: String(w.url.value) } : {}) }];
    }).sort((a: Published, b: Published) => Number(b.year ?? 0) - Number(a.year ?? 0)),
  };
}
