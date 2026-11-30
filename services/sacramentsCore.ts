// sacramentsCore — sacramental register rules: entries, notations owed to the baptism parish, certificates.
//
// Catholic: the baptism register is the person's master record. Confirmation, marriage, holy orders, perpetual
// profession and a declaration of nullity are written back into it as notations (c. 535 §2; c. 895, 1122, 1054,
// 1682). Certificates never show what canon law keeps private: adoption shows only the
// adoptive parents (c. 877 §3), and legitimation or nullity notes appear only on a certificate for marriage.
// Orthodox: the same register shape; marriage and ordination are noted back to the baptism parish by practice.
// Every rule here is a default a diocese can adjust — CANONIST GATE before launch.
// Storage (phase 2): sacramentalRecords + sacramentalNotations in the ops DB, pastor/secretary roles only,
// each change hash-chained into the person's Plajah ID history (services/plajahId).

import { addMonths } from './memorialsCore';
import type { ISO } from './liturgicalCalendar';

export type RegisterTradition = 'catholic' | 'orthodox';
export type SacramentKind =
  | 'baptism' | 'reception' | 'firstCommunion' | 'confirmation' | 'chrismation' | 'marriage'
  | 'holyOrders' | 'profession' | 'nullity' | 'funeral';

export const SACRAMENT_LABEL: Record<SacramentKind, string> = {
  baptism: 'Baptism', reception: 'Reception into Full Communion', firstCommunion: 'First Holy Communion', confirmation: 'Confirmation',
  chrismation: 'Chrismation', marriage: 'Marriage', holyOrders: 'Holy Orders', profession: 'Perpetual Profession', nullity: 'Declaration of Nullity', funeral: 'Funeral',
};

export const KINDS_BY_TRADITION: Record<RegisterTradition, SacramentKind[]> = {
  catholic: ['baptism', 'reception', 'firstCommunion', 'confirmation', 'marriage', 'holyOrders', 'profession', 'nullity', 'funeral'],
  orthodox: ['baptism', 'chrismation', 'marriage', 'holyOrders', 'funeral'],
};

export interface ParishRef { id: string; name: string; city?: string }
export interface RegisterEntry {
  id: string;
  tradition: RegisterTradition;
  kind: SacramentKind;
  personId?: string;            // Plajah ID (PJ-…)
  personName: string;
  birthIso?: ISO;
  date: ISO;
  parish: ParishRef;            // where it was celebrated / recorded
  book?: string; page?: string; number?: string;
  officiant?: string;
  sponsors?: string[];          // godparents, sponsors, witnesses
  parents?: string[];           // as they appear on certificates (adoptive parents if adopted)
  baptismParish?: ParishRef;    // the person's baptism parish (where notations go)
  baptismIso?: ISO;
  spouse?: { name: string; personId?: string; baptismParish?: ParishRef; catholic?: boolean };
  /** Private fields. Readable only by pastor and parish office roles; never on a general certificate. */
  confidential?: { adopted?: boolean; birthParents?: string[]; legitimated?: boolean; note?: string };
  notations?: { date: ISO; text: string; fromParish?: string }[]; // margin notes written into this entry
}

export interface Notation { forPersonName: string; personId?: string; toParish?: ParishRef; text: string; canon?: string; missingBaptismParish?: boolean }

const where = (e: RegisterEntry) => `${e.parish.name}${e.parish.city ? `, ${e.parish.city}` : ''}${e.book ? ` (Book ${e.book}${e.page ? `, p. ${e.page}` : ''}${e.number ? `, no. ${e.number}` : ''})` : ''}`;

/** Notations this entry owes to baptism registers. Empty for a baptism. */
export function notationsFor(e: RegisterEntry): Notation[] {
  const out: Notation[] = [];
  const push = (forPersonName: string, personId: string | undefined, toParish: ParishRef | undefined, text: string, canon?: string) =>
    out.push({ forPersonName, personId, toParish, text, canon, ...(toParish ? {} : { missingBaptismParish: true }) });
  const cat = e.tradition === 'catholic';
  switch (e.kind) {
    case 'confirmation': if (cat) push(e.personName, e.personId, e.baptismParish, `Confirmed ${e.date} at ${where(e)}.`, 'c. 535 §2, c. 895'); break;
    case 'chrismation': if (!cat) push(e.personName, e.personId, e.baptismParish, `Chrismated ${e.date} at ${where(e)}.`); break;
    case 'reception': if (cat) push(e.personName, e.personId, e.baptismParish, `Received into full communion with the Catholic Church ${e.date} at ${where(e)}.`, 'c. 535 §2'); break;
    case 'marriage': {
      const sp = e.spouse?.name || 'spouse';
      push(e.personName, e.personId, e.baptismParish, `Married ${sp} on ${e.date} at ${where(e)}.`, cat ? 'c. 1122' : undefined);
      if (e.spouse && (e.spouse.catholic ?? true)) push(e.spouse.name, e.spouse.personId, e.spouse.baptismParish, `Married ${e.personName} on ${e.date} at ${where(e)}.`, cat ? 'c. 1122' : undefined);
      break;
    }
    case 'holyOrders': push(e.personName, e.personId, e.baptismParish, `Ordained ${e.date} at ${where(e)}${e.officiant ? ` by ${e.officiant}` : ''}.`, cat ? 'c. 1054' : undefined); break;
    case 'profession': if (cat) push(e.personName, e.personId, e.baptismParish, `Perpetual profession ${e.date} at ${where(e)}.`, 'c. 535 §2'); break;
    case 'nullity': if (cat) push(e.personName, e.personId, e.baptismParish, `Declaration of nullity of marriage, decree ${e.number || ''} dated ${e.date}. See tribunal for any restriction.`.replace('  ', ' '), 'c. 1682'); break;
    default: break;
  }
  return out;
}

export type CertificatePurpose = 'general' | 'marriage' | 'school' | 'sponsor';
export interface Certificate { title: string; fields: { label: string; value: string }[]; notations: string[]; issuedIso: ISO; validUntil?: ISO; warnings: string[] }

/**
 * Baptism certificate (or a record extract for other kinds). For marriage it must be recent (default 6 months)
 * and carries all notations; for other purposes notations about nullity are left off.
 */
export function certificateFor(e: RegisterEntry, purpose: CertificatePurpose, issuedIso: ISO, opts: { marriageValidityMonths?: number } = {}): Certificate {
  const warnings: string[] = [];
  const fields: { label: string; value: string }[] = [
    { label: 'Name', value: e.personName },
    ...(e.birthIso ? [{ label: 'Date of birth', value: e.birthIso }] : []),
    { label: `Date of ${SACRAMENT_LABEL[e.kind].toLowerCase()}`, value: e.date },
    { label: 'Place', value: where(e) },
    ...(e.parents?.length ? [{ label: 'Parents', value: e.parents.join(' and ') }] : []),
    ...(e.sponsors?.length ? [{ label: e.kind === 'baptism' ? 'Godparents' : 'Sponsors / witnesses', value: e.sponsors.join(', ') }] : []),
    ...(e.officiant ? [{ label: 'Minister', value: e.officiant }] : []),
  ];
  // Adoption: only the adoptive parents (already in `parents`). Birth parents never print.
  if (e.confidential?.adopted && !e.parents?.length) warnings.push('Adopted: enter the adoptive parents before issuing.');
  let notes = (e.notations || []).map(n => `${n.date}: ${n.text}`);
  if (purpose !== 'marriage') notes = notes.filter(n => !/nullity/i.test(n));
  if (purpose === 'marriage' && e.kind !== 'baptism') warnings.push('Marriage preparation needs a recent baptismal certificate.');
  const validUntil = purpose === 'marriage' ? addMonths(issuedIso, opts.marriageValidityMonths ?? 6) : undefined;
  const title = e.kind === 'baptism' ? 'Certificate of Baptism' : `Certificate of ${SACRAMENT_LABEL[e.kind]}`;
  return { title, fields, notations: purpose === 'marriage' || purpose === 'general' ? notes : [], issuedIso, validUntil, warnings };
}

/** Who may read which part of the register. */
export type RegisterRole = 'pastor' | 'parishOffice' | 'deacon' | 'staff' | 'member';
export function canReadRegister(role: RegisterRole, part: 'entry' | 'confidential'): boolean {
  if (part === 'confidential') return role === 'pastor' || role === 'parishOffice';
  return role === 'pastor' || role === 'parishOffice' || role === 'deacon';
}

/** Apply an incoming notation to a baptism entry (returns a new entry; the original is never mutated). */
export function applyNotation(baptism: RegisterEntry, n: Notation, receivedIso: ISO, fromParish?: string): RegisterEntry {
  if (baptism.kind !== 'baptism') throw new Error('Notations go on a baptism entry');
  return { ...baptism, notations: [...(baptism.notations || []), { date: receivedIso, text: n.text, fromParish }] };
}
