import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { PostgresReviewQueue } from '../src/review-queue.js';
import { labs, reviewDecisionEvents, reviewProposals } from '../src/schema.js';
import { SEED } from '../src/seed.js';
import { SOURCE, database, newLab, submit, useTestDatabase } from './review-sample-helpers.js';

useTestDatabase();

/** Resolves once a backend of this test database waits on a lock, or once `stop()` is true. */
async function someoneWaitsOnALock(stop: () => boolean): Promise<void> {
  while (!stop()) {
    const { rows } = await database.db.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`,
    );
    if (rows[0]!.n > 0) return;
    await sleep(10);
  }
}

it('a decision racing a Publish waits for it and is refused', async () => {
  const lab = await newLab();
  const submissionId = await submit(lab.labId);
  const proposalId = randomUUID();
  await database.db.insert(reviewProposals).values({
    id: proposalId,
    submissionId,
    constraintId: lab.constraintIds[0]!,
    verdict: 'violation',
    evidence: [{ line: 1, text: SOURCE }],
    decidedBy: 'model',
  });
  const read = async () => ({
    proposal: (
      await database.db.select().from(reviewProposals).where(eq(reviewProposals.id, proposalId))
    )[0],
    history: await database.db
      .select()
      .from(reviewDecisionEvents)
      .where(eq(reviewDecisionEvents.proposalId, proposalId)),
  });
  const before = await read();

  // 1. A second connection publishes the lab the way publishLab does, and holds its transaction.
  let commit!: () => void;
  const held = new Promise<void>((resolve) => (commit = resolve));
  let locked!: () => void;
  const lockTaken = new Promise<void>((resolve) => (locked = resolve));
  const publishing = database.db.transaction(async (tx) => {
    await tx.select({ id: labs.id }).from(labs).where(eq(labs.id, lab.labId)).for('update');
    await tx.update(labs).set({ publishedAt: new Date() }).where(eq(labs.id, lab.labId));
    locked();
    await held;
  });
  await lockTaken;

  // 2. The decision starts while Publish is uncommitted; it must wait for the lab row.
  let settled = false;
  const deciding = new PostgresReviewQueue(database.db)
    .decide({ id: SEED.users.ta, role: 'ta' }, SEED.classes.sorting, proposalId, 'violation', [
      { line: 1, text: SOURCE },
    ])
    .finally(() => (settled = true));
  await Promise.race([deciding, someoneWaitsOnALock(() => settled)]);

  // 3. Publish commits.
  commit();
  await publishing;

  // 4. The decision sees the published lab and writes nothing.
  expect(await deciding).toBe('published');
  expect(await read()).toEqual(before);
});
