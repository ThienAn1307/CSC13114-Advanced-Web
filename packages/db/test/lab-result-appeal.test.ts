import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { decideAppeal, fileAppeal, reopenAppeal } from '../src/appeals.js';
import { readLabResult } from '../src/lab-result.js';
import { labs, reviewProposals, submissions } from '../src/schema.js';
import { SEED } from '../src/seed.js';
import { database, newLab, submit, useTestDatabase } from './review-sample-helpers.js';

useTestDatabase();

it('keeps the accepted appeal with historical marks after its deduction disappears', async () => {
  const { labId, constraintIds } = await newLab();
  const studentId = SEED.users.student;
  const submissionId = await submit(labId, 5000, studentId);
  const constraintId = constraintIds[0]!;
  const taId = SEED.users.ta;
  await database.db.insert(reviewProposals).values({
    id: randomUUID(),
    submissionId,
    constraintId,
    verdict: 'violation',
    decision: 'violation',
    decidedBy: 'model',
    reason: 'not public',
    evidence: [],
    reviewEvidence: [{ line: 1, text: 'int main() {}' }],
  });
  await database.db.update(labs).set({ publishedAt: new Date() }).where(eq(labs.id, labId));
  const result = () => readLabResult(database.db, { labId, studentId });
  const filed = await fileAppeal(database.db, {
    studentId,
    submissionId,
    constraintId,
    reason: 'The deduction was not warranted.',
  });
  if (filed.kind !== 'ok') throw new Error(filed.kind);
  const appealId = filed.appeal.appealId;
  expect(await result()).toMatchObject({
    mark: 900,
    constraints: [{ deduction: 100, appeal: { appealId, status: 'pending' } }],
  });

  expect(
    (
      await decideAppeal(database.db, {
        appealId,
        taId,
        decision: 'rejected',
        reason: 'Confirmed evidence',
      })
    ).kind,
  ).toBe('ok');
  expect(await result()).toMatchObject({
    mark: 900,
    constraints: [{ appeal: { status: 'rejected', decisionReason: 'Confirmed evidence' } }],
  });
  expect(
    (await reopenAppeal(database.db, { appealId, taId, reason: 'Second review requested' })).kind,
  ).toBe('ok');
  expect(
    (
      await decideAppeal(database.db, {
        appealId,
        taId,
        decision: 'accepted',
        reason: 'Confirmed deduction is not warranted',
      })
    ).kind,
  ).toBe('ok');
  const after = await result();
  expect(after).toMatchObject({
    mark: 1000,
    constraints: [
      {
        constraintId,
        decision: 'pass',
        deduction: 0,
        appeal: { appealId, status: 'accepted', previousMark: 900, newMark: 1000 },
      },
    ],
  });
  expect(JSON.stringify(after)).not.toContain('not public');
});

it('a post-Publish submission cannot replace the result or block the original appeal', async () => {
  const { labId, constraintIds } = await newLab(1);
  const studentId = SEED.users.student;
  const original = await submit(labId, 5_000, studentId);
  const constraintId = constraintIds[0]!;
  await database.db.insert(reviewProposals).values({
    id: randomUUID(),
    submissionId: original,
    constraintId,
    verdict: 'violation',
    decision: 'violation',
    decidedBy: 'hard-rule',
    evidence: [],
  });
  const publishedAt = new Date();
  await database.db.update(labs).set({ publishedAt }).where(eq(labs.id, labId));
  const later = await submit(labId, 0, studentId);
  await database.db
    .update(submissions)
    .set({ receivedAt: new Date(publishedAt.getTime() + 1_000) })
    .where(eq(submissions.id, later));

  expect(await readLabResult(database.db, { labId, studentId })).toMatchObject({
    submissionId: original,
    mark: 900,
  });
  expect(
    await fileAppeal(database.db, {
      studentId,
      submissionId: original,
      constraintId,
      reason: 'The deduction was not warranted.',
    }),
  ).toMatchObject({ kind: 'ok' });
});
