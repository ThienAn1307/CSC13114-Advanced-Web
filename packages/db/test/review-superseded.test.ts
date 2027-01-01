import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { PostgresReviewQueue } from '../src/review-queue.js';
import { reviewProposals, submissions } from '../src/schema.js';
import { SEED } from '../src/seed.js';
import { SOURCE, database, newLab, submit, useTestDatabase } from './review-sample-helpers.js';

const TA = { id: SEED.users.ta, role: 'ta' as const };

useTestDatabase();

// Review of #91: only the latest submission counts, so a verdict of an older one is not decided.
it('a verdict of a superseded submission is refused like an unknown one', async () => {
  const { labId, constraintIds } = await newLab();
  const reviews = new PostgresReviewQueue(database.db);
  const evidence = [{ line: 1, text: SOURCE }];
  const older = await submit(labId, 5000);
  await reviews.storeProposals(older, [
    { constraintId: constraintIds[0]!, verdict: 'violation', evidence, decidedBy: 'model' },
  ]);
  const stored = () =>
    database.db.select().from(reviewProposals).where(eq(reviewProposals.submissionId, older));
  const { id } = (await stored())[0]!;
  const decide = (proposalId: string) =>
    reviews.decide(TA, SEED.classes.sorting, proposalId, 'violation', evidence);

  const [row] = await database.db.select().from(submissions).where(eq(submissions.id, older));
  await submit(labId, 0, row!.studentId);

  expect(await decide(id)).toBe(await decide(randomUUID()));
  expect((await stored())[0]).toMatchObject({ decision: null, revision: 0 });
});
