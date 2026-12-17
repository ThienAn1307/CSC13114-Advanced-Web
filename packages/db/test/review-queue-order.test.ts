import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { PostgresReviewQueue } from '../src/review-queue.js';
import { labs, users } from '../src/schema.js';
import { SEED } from '../src/seed.js';
import { database, newLab, seeded, submit, useTestDatabase } from './review-sample-helpers.js';

const TA = { id: SEED.users.ta, role: 'ta' as const };

useTestDatabase();

async function student(displayName: string): Promise<string> {
  const id = randomUUID();
  await database.db
    .insert(users)
    .values({ id, email: `${id}@example.test`, displayName, role: 'student' });
  return id;
}

it('the review queue lists items by lab, then student, then constraint', async () => {
  // Everything is stored in the opposite order, so a list in storage order fails.
  const later = await newLab(2);
  const earlier = await newLab(2);
  await database.db.update(labs).set({ title: 'B second lab' }).where(eq(labs.id, later.labId));
  await database.db.update(labs).set({ title: 'A first lab' }).where(eq(labs.id, earlier.labId));
  const zoe = await student('Zoe');
  const anh = await student('Anh');
  const reviews = new PostgresReviewQueue(database.db, seeded(3));

  for (const lab of [later, earlier]) {
    for (const studentId of [zoe, anh]) {
      const submissionId = await submit(lab.labId, 0, studentId);
      await reviews.storeProposals(
        submissionId,
        [...lab.constraintIds].reverse().map((constraintId) => ({
          constraintId,
          verdict: 'unsure' as const,
          evidence: [],
          decidedBy: 'guardrail' as const,
          unsureCause: 'model-off',
        })),
      );
    }
  }

  const ours = new Set<string>([later.labId, earlier.labId]);
  const rows = (await reviews.list(TA, SEED.classes.sorting))!.filter((row) => ours.has(row.labId));

  expect(rows.map((row) => `${row.labTitle} / ${row.studentName} / ${row.constraint}`)).toEqual([
    'A first lab / Anh / Constraint 0',
    'A first lab / Anh / Constraint 1',
    'A first lab / Zoe / Constraint 0',
    'A first lab / Zoe / Constraint 1',
    'B second lab / Anh / Constraint 0',
    'B second lab / Anh / Constraint 1',
    'B second lab / Zoe / Constraint 0',
    'B second lab / Zoe / Constraint 1',
  ]);
});
