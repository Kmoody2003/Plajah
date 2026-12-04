// Saying you teach opens nothing; a verified school email or an approval does.
//   npx tsx --test tests/teacherVerification.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canDM } from '../services/educationChat';
import { classifyTeacherEmail, teacherRequestBlock, claimsTeacher } from '../services/teacherVerification';

const kid: any = { uid: 'kid', isChild: true, guardianUid: 'mum' };

test('a self-declared teacher cannot message a child, either way round', () => {
  for (const fake of [{ uid: 'x', isTeacher: true }, { uid: 'x', accountType: 'TEACHER' }, { uid: 'x', accountType: 'TEACHER', teacherVerification: 'UNVERIFIED' }]) {
    assert.equal(canDM(fake as any, kid).allowed, false);
    assert.equal(canDM(kid, fake as any).allowed, false);
    assert.equal(claimsTeacher(fake), true);
  }
});

test('a verified teacher and a guardian still can', () => {
  assert.equal(canDM(kid, { uid: 't', teacherVerification: 'DOMAIN' } as any).allowed, true);
  assert.equal(canDM({ uid: 'mum' } as any, kid).allowed, true);
});

test('claiming a child on your own profile opens nothing', () => {
  assert.equal(canDM({ uid: 'x', childUids: ['kid'] } as any, kid).allowed, false);
});

test('school addresses count, student mail and ordinary mail do not', () => {
  for (const e of ['a@umich.edu', 'a@grps.k12.mi.us', 'a@oak.sch.uk', 'a@uni.edu.au']) assert.equal(classifyTeacherEmail(e), 'DOMAIN', e);
  for (const e of ['a@gmail.com', 'a@students.grps.k12.mi.us', 'a@stu.uni.edu', 'a@edu.example.com', '']) assert.equal(classifyTeacherEmail(e), null, e);
});

test('children, students and minors are never verified as teachers', () => {
  for (const p of [{ isChild: true }, { accountType: 'CHILD' }, { accountType: 'STUDENT' }, { guardianUid: 'mum' }, { provisionedByTeacherUid: 't' }, { birthYear: 2012 }]) {
    assert.ok(teacherRequestBlock(p, 2026), JSON.stringify(p));
  }
  assert.equal(teacherRequestBlock({ accountType: 'TEACHER', birthYear: 1985 }, 2026), null);
});
