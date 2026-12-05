// Cases for the users/{uid}.totalPoints freeze in firestore.rules (shared by scripts/testPointsRules.mjs).
// totalPoints is server-only: no client path may create a profile with points or change them on update.
import fs from 'node:fs';

/** The REAL helpers + users block from firestore.rules (nothing retyped), as a minimal ruleset — the Rules
 *  `:test` API does not accept the whole file. */
export function buildPointsRulesSource() {
  const full = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const grab = (startRe) => {
    const i = full.search(startRe);
    if (i < 0) throw new Error('not found in firestore.rules: ' + startRe);
    let depth = 0;
    const open = full.slice(i).search(/\{\r?\n/);   // the body's brace (skips path wildcards like {userId})
    for (let k = i + open; k < full.length; k++) {
      if (full[k] === '{') depth++;
      else if (full[k] === '}' && --depth === 0) return full.slice(i, k + 1);
    }
    throw new Error('unbalanced braces');
  };
  const fns = ['isAuthenticated', 'isRegisteredUser', 'isOwner', 'isAdmin', 'noPlatformPrivilegeGrab', 'platformPrivilegeUnchanged',
    'isChildAccount', 'childIdentityUnchanged', 'ownerChildSafetyOk', 'hasRequiredFields', 'isNonPersonalRelationshipProfile',
    'relationshipStatusOk', 'isValidUserProfile'];
  return [
    "rules_version = '2';", 'service cloud.firestore {', '  match /databases/{database}/documents {',
    ...fns.map(f => grab(new RegExp(`function ${f}\\(`))),
    grab(/match \/users\/\{userId\} \{/),
    '  }', '}', '',
  ].join('\n');
}

export const DB = '/databases/(default)/documents';
const U = id => `${DB}/users/${id}`;
const prof = (uid, o = {}) => ({ uid, displayName: 'Ada', photoURL: '', email: `${uid}@example.com`, ...o });
const child = (o = {}) => ({ uid: 'child_g1_abc123', displayName: 'Kid', photoURL: '', email: '', isChild: true, accountType: 'CHILD', guardianUid: 'g1', ...o });
const emp = (o = {}) => ({ uid: 'emp_1', displayName: 'Staff', photoURL: '', email: '', isEmployee: true, managedByUid: 'boss', ...o });

export const cases = [];
const t = (name, expect, who, method, path, { data, existing } = {}) => cases.push({ name, expect, who, method, path, data, existing });

// Owner
t('owner edits own profile, points unchanged', 'ALLOW', 'u1', 'update', U('u1'), { existing: prof('u1', { totalPoints: 50 }), data: prof('u1', { totalPoints: 50, displayName: 'Ada L' }) });
t('owner cannot raise own points', 'DENY', 'u1', 'update', U('u1'), { existing: prof('u1', { totalPoints: 50 }), data: prof('u1', { totalPoints: 999999 }) });
t('owner cannot lower own points', 'DENY', 'u1', 'update', U('u1'), { existing: prof('u1', { totalPoints: 50 }), data: prof('u1', { totalPoints: 0 }) });
t('owner cannot drop the points field', 'DENY', 'u1', 'update', U('u1'), { existing: prof('u1', { totalPoints: 50 }), data: prof('u1') });
t('owner edits a profile that never had points', 'ALLOW', 'u1', 'update', U('u1'), { existing: prof('u1'), data: prof('u1', { bio: 'hi' }) });
t('owner cannot add points to a profile that had none', 'DENY', 'u1', 'update', U('u1'), { existing: prof('u1'), data: prof('u1', { totalPoints: 100 }) });
t('owner creates profile without points', 'ALLOW', 'u1', 'create', U('u1'), { data: prof('u1') });
t('owner creates profile with 0 points', 'ALLOW', 'u1', 'create', U('u1'), { data: prof('u1', { totalPoints: 0 }) });
t('owner cannot create profile with points', 'DENY', 'u1', 'create', U('u1'), { data: prof('u1', { totalPoints: 500 }) });
// Someone else
t('stranger cannot set your points', 'DENY', 'u2', 'update', U('u1'), { existing: prof('u1', { totalPoints: 50 }), data: prof('u1', { totalPoints: 51 }) });
// Guardian ↔ child
t('guardian edits child, points unchanged', 'ALLOW', 'g1', 'update', U('child_g1_abc123'), { existing: child({ totalPoints: 30 }), data: child({ totalPoints: 30, displayName: 'Kiddo' }) });
t('guardian cannot set child points', 'DENY', 'g1', 'update', U('child_g1_abc123'), { existing: child({ totalPoints: 30 }), data: child({ totalPoints: 3000 }) });
t('guardian creates child without points', 'ALLOW', 'g1', 'create', U('child_g1_abc123'), { data: child() });
t('guardian cannot create child with points', 'DENY', 'g1', 'create', U('child_g1_abc123'), { data: child({ totalPoints: 100 }) });
// Employer ↔ managed employee
t('manager edits employee, points unchanged', 'ALLOW', 'boss', 'update', U('emp_1'), { existing: emp({ totalPoints: 5 }), data: emp({ totalPoints: 5, displayName: 'Lead' }) });
t('manager cannot set employee points', 'DENY', 'boss', 'update', U('emp_1'), { existing: emp({ totalPoints: 5 }), data: emp({ totalPoints: 500 }) });
t('manager creates employee without points', 'ALLOW', 'boss', 'create', U('emp_1'), { data: emp() });
t('manager cannot create employee with points', 'DENY', 'boss', 'create', U('emp_1'), { data: emp({ totalPoints: 100 }) });
