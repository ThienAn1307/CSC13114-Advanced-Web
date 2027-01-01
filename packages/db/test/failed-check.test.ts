import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { CheckQueue, MAX_ATTEMPTS } from '../src/job-queue.js';
import type { Claim } from '../src/job-queue.js';
import { PostgresReviewQueue } from '../src/review-queue.js';
import { checkJobs, judgeResults, labs, reviewProposals } from '../src/schema.js';
import { SEED } from '../src/seed.js';
import { SOURCE, database, newLab, submit, useTestDatabase } from './review-sample-helpers.js';

// A failed check job is the TA's to decide (docs/contract/post-lab-publish.md, section 3).
// Theo FAQ-12: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12
const LEASE_MS = 60_000;
const TA = { id: SEED.users.ta, role: 'ta' as const };

useTestDatabase();

afterEach(async () => {
  await database.db.delete(checkJobs);
});

/** A lab with one Accepted submission whose check job was claimed `attempts` times. */
async function checking(attempts: number, constraints = 2) {
  const lab = await newLab(constraints);
  const submissionId = await submit(lab.labId);
  await database.db
    .insert(checkJobs)
    .values({ submissionId, status: 'queued', attempts: attempts - 1 });
  const claim = await new CheckQueue(database.db).claim(LEASE_MS);
  expect(claim).toMatchObject({ submissionId, attempts });
  return { ...lab, submissionId, claim: claim! };
}

const expire = (submissionId: string) =>
  database.db
    .update(checkJobs)
    .set({ leaseUntil: sql`now() - interval '1 second'` })
    .where(eq(checkJobs.submissionId, submissionId));

const stored = (submissionId: string) =>
  database.db.select().from(reviewProposals).where(eq(reviewProposals.submissionId, submissionId));

const publish = (labId: string) => new PostgresReviewQueue(database.db).publish(TA, labId);

const giveUp = (claim: Claim) => new CheckQueue(database.db).giveUp(claim, 'check-error', LEASE_MS);

describe('a check job that fails for good', () => {
  it('leaves one unsure verdict per constraint, and Publish is blocked by them', async () => {
    const { labId, constraintIds, submissionId, claim } = await checking(MAX_ATTEMPTS);
    expect(await giveUp(claim)).toBe('failed');

    const rows = await stored(submissionId);
    expect(rows.map((row) => row.constraintId).sort()).toEqual([...constraintIds].sort());
    for (const row of rows) {
      expect(row).toMatchObject({
        verdict: 'unsure',
        unsureCause: 'check-error',
        decidedBy: 'guardrail',
        evidence: [],
        decision: null,
      });
    }
    expect(await publish(labId)).toMatchObject({
      kind: 'blocked',
      pending: { unreviewed: 2, pipeline: 0 },
    });
  });

  it('does the same when its last worker never came back', async () => {
    const { labId, submissionId } = await checking(MAX_ATTEMPTS);
    await expire(submissionId);
    expect(await new CheckQueue(database.db).claim(LEASE_MS)).toBeNull();

    expect((await stored(submissionId)).map((row) => row.unsureCause)).toEqual([
      'check-error',
      'check-error',
    ]);
    expect(await publish(labId)).toMatchObject({ kind: 'blocked', pending: { unreviewed: 2 } });
  });

  it('two lost jobs of two labs both reach the queue in one claim', async () => {
    const first = await checking(MAX_ATTEMPTS, 1);
    const second = await checking(MAX_ATTEMPTS, 1);
    await expire(first.submissionId);
    await expire(second.submissionId);
    expect(await new CheckQueue(database.db).claim(LEASE_MS)).toBeNull();

    expect(await stored(first.submissionId)).toHaveLength(1);
    expect(await stored(second.submissionId)).toHaveLength(1);
  });

  it('a lost job that cannot be stored does not stop the check of another submission', async () => {
    const lost = await checking(MAX_ATTEMPTS, 1);
    await expire(lost.submissionId);
    // storeProposals refuses a submission that is not Accepted.
    await database.db
      .update(judgeResults)
      .set({ status: 'WA' })
      .where(eq(judgeResults.submissionId, lost.submissionId));
    const healthy = await submit((await newLab()).labId);
    await database.db.insert(checkJobs).values({ submissionId: healthy, status: 'queued' });

    const queue = new CheckQueue(database.db);
    expect(await queue.claim(LEASE_MS)).toMatchObject({ submissionId: healthy });
    // It still fails loudly, and the job stays in the pipeline, so Publish stays blocked.
    await expect(queue.claim(LEASE_MS)).rejects.toThrow('Submission is not Accepted.');
    expect(await publish(lost.labId)).toMatchObject({ kind: 'blocked', pending: { pipeline: 1 } });
  });

  it('writes no verdict while the job will be tried again', async () => {
    const { submissionId, claim } = await checking(MAX_ATTEMPTS - 1);
    expect(await giveUp(claim)).toBe('retry');
    expect(await stored(submissionId)).toHaveLength(0);
  });

  it('writes no verdict for a worker that lost the job', async () => {
    const { submissionId, claim } = await checking(MAX_ATTEMPTS);
    expect(await giveUp({ ...claim, token: SEED.users.ta })).toBe('lost');
    expect(await stored(submissionId)).toHaveLength(0);
  });

  it('waits for a Publish that holds the lab, so the count never misses it', async () => {
    const { labId, submissionId, claim } = await checking(MAX_ATTEMPTS);
    let failing: Promise<string> | undefined;
    await database.db.transaction(async (tx) => {
      await tx.select({ id: labs.id }).from(labs).where(eq(labs.id, labId)).for('update');
      let settled = false;
      failing = giveUp(claim).finally(() => (settled = true));
      await expect
        .poll(async () => {
          if (settled) return 'finished without the lab row';
          const { rows } = await database.db.execute<{ n: number }>(
            sql`select count(*)::int as n from pg_stat_activity
                where datname = current_database() and wait_event_type = 'Lock'`,
          );
          return rows[0]!.n > 0 ? 'waits' : 'running';
        })
        .toBe('waits');
      // What Publish reads now: the job still counts as in the pipeline.
      const [job] = await tx
        .select({ status: checkJobs.status })
        .from(checkJobs)
        .where(eq(checkJobs.submissionId, submissionId));
      expect(job!.status).toBe('checking');
    });
    expect(await failing).toBe('failed');
    expect(await publish(labId)).toMatchObject({ kind: 'blocked', pending: { unreviewed: 2 } });
  });
});

it('a verdict with more than 100 evidence lines is stored with the first 100', async () => {
  const { constraintIds, submissionId, claim } = await checking(1, 1);
  const line = { line: 1, text: SOURCE };
  const done = await new CheckQueue(database.db).complete(claim, [
    {
      constraintId: constraintIds[0]!,
      verdict: 'violation',
      evidence: Array.from({ length: 101 }, () => line),
      decidedBy: 'hard-rule',
    },
  ]);
  expect(done).toBe(true);
  const [row] = await stored(submissionId);
  expect(row).toMatchObject({ verdict: 'violation' });
  expect(row!.evidence).toHaveLength(100);
});
