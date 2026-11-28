import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { judgeResults, labConstraints, submissions } from '../../../packages/db/src/schema.js';
import { SEED, seed } from '../../../packages/db/src/seed.js';
import { createTestDatabase } from '../../../packages/db/test/test-database.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';
import { PostgresReviewQueue } from '../src/reviews/postgres-review-queue.js';

let database: TestDatabase;
beforeAll(async () => {
  database = await createTestDatabase();
  await seed(database.db, new Date());
});
afterAll(async () => {
  await database?.drop();
});

it('stores only evidence line and text for proposals, decisions and history, and limits their count', async () => {
  const submissionId = randomUUID();
  const constraintId = randomUUID();
  const ta = { id: SEED.users.ta, role: 'ta' as const };
  await database.db.insert(labConstraints).values({
    id: constraintId,
    labId: SEED.labs.open,
    text: 'Rule',
    deductionHundredths: 100,
    position: 0,
  });
  await database.db.insert(submissions).values({
    id: submissionId,
    labId: SEED.labs.open,
    studentId: SEED.users.student,
    source: 'first\n\n',
    sizeBytes: 7,
    receivedAt: new Date(),
    status: 'queued',
  });
  await database.db
    .insert(judgeResults)
    .values({ submissionId, status: 'AC', finishedAt: new Date() });
  const queue = new PostgresReviewQueue(database.db);
  const item = { line: 1, text: 'first', note: 'a\u0000b' };
  const proposal = {
    constraintId,
    verdict: 'violation' as const,
    evidence: [item],
    decidedBy: 'model' as const,
  };
  await expect(
    queue.storeProposals(submissionId, [
      { ...proposal, evidence: Array.from({ length: 101 }, () => ({ line: 1, text: 'first' })) },
    ]),
  ).rejects.toThrow('Invalid proposal evidence.');
  await queue.storeProposals(submissionId, [proposal]);
  const [stored] = (await queue.list(ta, SEED.classes.sorting))!;
  expect(stored!.evidence).toEqual([{ line: 1, text: 'first' }]);
  await expect(
    queue.decide(ta, SEED.classes.sorting, stored!.id, 'violation', [{ line: 2, text: '' }]),
  ).resolves.toBe('invalid');
  await expect(
    queue.decide(
      ta,
      SEED.classes.sorting,
      stored!.id,
      'violation',
      Array.from({ length: 101 }, () => item),
    ),
  ).resolves.toBe('invalid');
  await expect(
    queue.decide(ta, SEED.classes.sorting, stored!.id, 'violation', [item]),
  ).resolves.toEqual({ decision: 'violation' });
  const [updated] = (await queue.list(ta, SEED.classes.sorting))!;
  expect(updated!.reviewEvidence).toEqual([{ line: 1, text: 'first' }]);
  expect(updated!.history[0]!.evidence).toEqual([{ line: 1, text: 'first' }]);
});
