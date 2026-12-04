// Who counts as a teacher. Anyone can SAY they teach (accountType / isTeacher are self-written);
// only teacherVerification, which the server alone writes, opens anything involving a child.
// Shared by the client, routes/learnerAuth.ts and (mirrored by hand) isTeacherUid in firestore.rules.

import type { TeacherVerification } from './accountSafeguards';

type P = Record<string, any> | null | undefined;

export const isVerifiedTeacher = (p: P): boolean => !!p?.teacherVerification && p.teacherVerification !== 'UNVERIFIED';

/** Says they teach, verified or not: decides who is shown a status mark. */
export const claimsTeacher = (p: P): boolean => p?.accountType === 'TEACHER' || !!p?.isTeacher || isVerifiedTeacher(p);

/** 'DOMAIN' for a school address. Student mail subdomains don't count. The caller must separately
 *  know the person controls the mailbox. */
export function classifyTeacherEmail(email: string): TeacherVerification | null {
  const domain = (email.split('@')[1] || '').toLowerCase();
  if (!domain || domain.split('.').some(l => /^(students?|stu|pupils?|alumni)$/.test(l))) return null;
  if (/\.edu$/.test(domain)) return 'DOMAIN';                  // *.edu
  if (/\.edu\.[a-z]{2,3}$/.test(domain)) return 'DOMAIN';      // edu.au, edu.sg, ...
  if (/\.(k12|sch|ac)\.[a-z]{2,3}$/.test(domain)) return 'DOMAIN'; // sch.uk, ac.uk, ...
  if (/\.k12\./.test(domain)) return 'DOMAIN';                 // *.k12.<state>.us
  return null;
}

export const cleanOrgName = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);

/** Why this account may not be verified as a teacher, or null. School mail is issued to students too. */
export function teacherRequestBlock(p: P, year = new Date().getFullYear()): string | null {
  if (p?.isChild || p?.accountType === 'CHILD' || p?.guardianUid || p?.provisionedByTeacherUid || p?.childState) return 'A child account cannot be a teacher.';
  if (p?.accountType === 'STUDENT') return 'Switch your account type to Teacher first.';
  if (typeof p?.birthYear === 'number' && year - p.birthYear < 18) return 'Teachers must be adults.';
  return null;
}
