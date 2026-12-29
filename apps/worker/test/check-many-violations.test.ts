import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { CheckQueue, JudgeQueue } from '../../../packages/db/src/job-queue.js';
import { ModelCallLog } from '../../../packages/db/src/model-calls.js';
import { PostgresReviewQueue } from '../../../packages/db/src/review-queue.js';
import { labConstraints, submissions } from '../../../packages/db/src/schema.js';
import { SEED, seed } from '../../../packages/db/src/seed.js';
import { createTestDatabase } from '../../../packages/db/test/test-database.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';
import { checkNext } from '../src/check-worker.js';

let database: TestDatabase;

beforeAll(async () => {
  database = await createTestDatabase();
  await seed(database.db, new Date());
});

afterAll(async () => {
  await database?.drop();
});

// The TA decides every violation before Publish, however many lines of the code break the rule.
// Theo FAQ-12: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12
it('a banned name on 101 lines reaches the TA as a violation and blocks Publish', async () => {
  const { db } = database;
  const source = ['int main() {', ...Array<string>(101).fill('  std::sort(a, b);'), '}'].join('\n');
  await db.insert(labConstraints).values({
    id: randomUUID(),
    labId: SEED.labs.open,
    text: 'Do not call `std::sort`.',
    deductionHundredths: 300,
    position: 1,
  });
  await db.insert(submissions).values({
    id: randomUUID(),
    labId: SEED.labs.open,
    studentId: SEED.users.student,
    source,
    sizeBytes: source.length,
    receivedAt: new Date(),
  });
  const judge = new JudgeQueue(db);
  await judge.complete((await judge.claim(60_000))!, { status: 'AC', tests: ['AC'] });

  const step = await checkNext({
    queue: new CheckQueue(db),
    calls: new ModelCallLog(db),
    model: null,
    timeoutMs: 5000,
    maxCallsPerLab: 100,
    maxCallsPerDay: 100,
    leaseMs: 60_000,
    heartbeatMs: 20_000,
    retryMs: 30_000,
    log: () => {},
  });

  expect(step).toBe('checked');
  const ta = { id: SEED.users.ta, role: 'ta' as const };
  const reviews = new PostgresReviewQueue(db);
  const queue = (await reviews.list(ta, SEED.classes.sorting))!;
  expect(queue).toMatchObject([{ verdict: 'violation', decidedBy: 'hard-rule' }]);
  // The first 100 of the lines 2 to 102.
  expect(queue[0]!.evidence.map(({ line }) => line)).toEqual(
    Array.from({ length: 100 }, (_, i) => i + 2),
  );
  expect(await reviews.publish(ta, SEED.labs.open)).toMatchObject({
    kind: 'blocked',
    pending: { unreviewed: 1 },
  });
});
