import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { readLabResult } from '../src/lab-result.js';
import { labConstraints, labs, reviewProposals, submissions } from '../src/schema.js';
import { SEED } from '../src/seed.js';
import { database, newLab, submit, useTestDatabase } from './review-sample-helpers.js';

useTestDatabase();
const studentId = SEED.users.student;

it('reads only the published lab of a class the student belongs to', async () => {
  const db = database.db;
  const { labId } = await newLab();
  expect(await readLabResult(db, { studentId, labId: randomUUID() })).toBeNull();
  expect(await readLabResult(db, { studentId, labId })).toBeNull();
  await db.update(labs).set({ publishedAt: new Date() }).where(eq(labs.id, labId));
  expect(await readLabResult(db, { studentId: SEED.users.otherStudent, labId })).toBeNull();
  expect(await readLabResult(db, { studentId, labId })).toMatchObject({
    mark: 0,
    submissionId: null,
    judgeStatus: null,
    constraints: [],
  });
});

it('breaks equal arrival times like Publish and counts a violation with two lines only once', async () => {
  const db = database.db;
  const { labId, constraintIds } = await newLab(3);
  const [older, latest] = [
    await submit(labId, 0, studentId),
    await submit(labId, 0, studentId),
  ].sort();
  await db.update(submissions).set({ receivedAt: new Date() }).where(eq(submissions.labId, labId));
  await db
    .update(labConstraints)
    .set({ deductionHundredths: 125 })
    .where(eq(labConstraints.labId, labId));
  const evidence = [
    { line: 1, text: 'first' },
    { line: 2, text: 'second' },
  ];
  const proposal = {
    verdict: 'violation' as const,
    decidedBy: 'model' as const,
    evidence: [],
    reviewEvidence: evidence,
  };
  await db.insert(reviewProposals).values([
    {
      ...proposal,
      id: randomUUID(),
      submissionId: older!,
      constraintId: constraintIds[2]!,
      decision: 'violation',
    },
    {
      ...proposal,
      id: randomUUID(),
      submissionId: latest!,
      constraintId: constraintIds[0]!,
      decision: 'violation',
    },
    {
      ...proposal,
      id: randomUUID(),
      submissionId: latest!,
      constraintId: constraintIds[1]!,
      decision: 'pass',
    },
    {
      ...proposal,
      id: randomUUID(),
      submissionId: latest!,
      constraintId: constraintIds[2]!,
      verdict: 'pass',
      decision: null,
    },
  ]);
  await db.update(labs).set({ publishedAt: new Date() }).where(eq(labs.id, labId));
  const result = await readLabResult(db, { labId, studentId });
  expect(result).toMatchObject({
    submissionId: latest,
    mark: 875,
    judgeStatus: 'AC',
    constraints: [{ constraintId: constraintIds[0], evidence, deduction: 125, appeal: null }],
  });
});
