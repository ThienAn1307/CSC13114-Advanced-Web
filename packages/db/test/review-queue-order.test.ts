import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { PostgresReviewQueue } from '../src/review-queue.js';
import { labConstraints, labs, users } from '../src/schema.js';
import { SEED } from '../src/seed.js';
import { database, newLab, seeded, submit, useTestDatabase } from './review-sample-helpers.js';

const TA = { id: SEED.users.ta, role: 'ta' as const };
const DAY = 86_400_000;

useTestDatabase();

/**
 * Fixed ids, in the opposite order to the names: Zoe's id sorts before Anh's, so if the queue
 * stopped sorting by name, the id tie-break would put Zoe first and the test would fail every
 * run. With random ids it would pass half the time.
 */
const ZOE_ID = '00000000-0000-4000-8000-0000000f0001';
const ANH_ID = '00000000-0000-4000-8000-0000000f0002';

async function student(id: string, displayName: string): Promise<string> {
  await database.db
    .insert(users)
    .values({ id, email: `${id}@example.test`, displayName, role: 'student' });
  return id;
}

/**
 * A lab whose first stored constraint is "A loop" at position 1 and second is "Use recursion"
 * at position 0, so storage order and text order both differ from position order.
 */
async function lab(title: string, dueInDays: number) {
  const { labId, constraintIds } = await newLab(2);
  await database.db
    .update(labs)
    .set({ title, deadlineAt: new Date(Date.now() + dueInDays * DAY) })
    .where(eq(labs.id, labId));
  const [stored0, stored1] = constraintIds as [string, string];
  await database.db
    .update(labConstraints)
    .set({ text: 'A loop', position: 1 })
    .where(eq(labConstraints.id, stored0));
  await database.db
    .update(labConstraints)
    .set({ text: 'Use recursion', position: 0 })
    .where(eq(labConstraints.id, stored1));
  return { labId, constraintIds };
}

it('the review queue lists items by lab deadline, then student, then constraint position', async () => {
  // Stored in the wrong order on purpose: storage order, title order ("Lab 10" < "Lab 2") and
  // text order ("A loop" < "Use recursion") each give a different list from the one expected.
  const dueLater = await lab('Lab 10', 9);
  const dueFirst = await lab('Lab 2', 2);
  const zoe = await student(ZOE_ID, 'Zoe');
  const anh = await student(ANH_ID, 'Anh');
  const reviews = new PostgresReviewQueue(database.db, seeded(3));

  for (const { labId, constraintIds } of [dueLater, dueFirst]) {
    for (const studentId of [zoe, anh]) {
      const submissionId = await submit(labId, 0, studentId);
      await reviews.storeProposals(
        submissionId,
        constraintIds.map((constraintId) => ({
          constraintId,
          verdict: 'unsure' as const,
          evidence: [],
          decidedBy: 'guardrail' as const,
          unsureCause: 'model-off',
        })),
      );
    }
  }

  const ours = new Set<string>([dueLater.labId, dueFirst.labId]);
  const rows = (await reviews.list(TA, SEED.classes.sorting))!.filter((row) => ours.has(row.labId));

  expect(rows.map((row) => `${row.labTitle} / ${row.studentName} / ${row.constraint}`)).toEqual([
    'Lab 2 / Anh / Use recursion',
    'Lab 2 / Anh / A loop',
    'Lab 2 / Zoe / Use recursion',
    'Lab 2 / Zoe / A loop',
    'Lab 10 / Anh / Use recursion',
    'Lab 10 / Anh / A loop',
    'Lab 10 / Zoe / Use recursion',
    'Lab 10 / Zoe / A loop',
  ]);
});
