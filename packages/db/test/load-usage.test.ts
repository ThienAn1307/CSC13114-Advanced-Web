import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOAD, seedLoadStudents } from '../src/load-seed.js';
import { formatModelUsage, modelUsage, sinceFlag } from '../src/load-usage.js';
import { checkJobs, labConstraints, modelCalls, submissions } from '../src/schema.js';
import { SEED, seed } from '../src/seed.js';
import { createTestDatabase } from './test-database.js';
import type { TestDatabase } from './test-database.js';

const NOW = new Date('2026-12-16T10:00:00.000Z');
/** The load run starts here; submissions before it belong to an earlier run. */
const RUN = new Date('2026-12-16T10:05:00.000Z');
const LOAD_001 = '00000000-0000-4000-8000-0000000d0001';

let database: TestDatabase;
let loadConstraint: string;
const otherConstraint = randomUUID();

beforeAll(async () => {
  database = await createTestDatabase();
  await seed(database.db, NOW);
  await seedLoadStudents(database.db, NOW, 1, 'test-only-password-1');
  const [constraint] = await database.db
    .select({ id: labConstraints.id })
    .from(labConstraints)
    .where(eq(labConstraints.labId, LOAD.lab))
    .orderBy(labConstraints.position);
  loadConstraint = constraint!.id;
  await database.db.insert(labConstraints).values({
    id: otherConstraint,
    labId: SEED.labs.open,
    text: 'Use recursion.',
    deductionHundredths: 50,
    position: 0,
  });
});

afterAll(async () => {
  await database?.drop();
});

async function submission(labId: string, receivedAt: Date, studentId = LOAD_001) {
  const id = randomUUID();
  await database.db.insert(submissions).values({
    id,
    labId,
    studentId,
    source: 'int main() {}\n',
    sizeBytes: 14,
    receivedAt,
    status: 'judged',
  });
  return id;
}

async function call(
  submissionId: string,
  labId: string,
  constraintId: string,
  attempt: number,
  end: { outcome: 'answered' | 'model-error'; costNanoUsd?: number },
) {
  await database.db.insert(modelCalls).values({
    id: randomUUID(),
    submissionId,
    labId,
    constraintId,
    attempt,
    model: 'fake-model',
    prompt: 'not a real prompt',
    ...end,
  });
}

async function checkJob(submissionId: string, status: 'queued' | 'checking' | 'done') {
  await database.db.insert(checkJobs).values({
    submissionId,
    status,
    leaseUntil: status === 'checking' ? new Date(Date.now() + 60_000) : null,
  });
}

const at = (seconds: number) => new Date(RUN.getTime() + seconds * 1000);

describe('model usage of a load run, counted from the call log', () => {
  it('counts the submissions of this run that reached the model, their calls and their cost', async () => {
    const retried = await submission(LOAD.lab, at(1));
    await call(retried, LOAD.lab, loadConstraint, 1, { outcome: 'model-error' });
    await call(retried, LOAD.lab, loadConstraint, 2, { outcome: 'answered', costNanoUsd: 1500 });
    const once = await submission(LOAD.lab, at(2));
    await call(once, LOAD.lab, loadConstraint, 1, { outcome: 'answered', costNanoUsd: 2500 });
    // Over the cap, or the model off: no call was made.
    await submission(LOAD.lab, at(3));
    // An earlier run on the same lab, and another lab in this run: neither is counted.
    const earlier = await submission(LOAD.lab, at(-60));
    await call(earlier, LOAD.lab, loadConstraint, 1, { outcome: 'answered', costNanoUsd: 90_000 });
    const other = await submission(SEED.labs.open, at(1), SEED.users.student);
    await call(other, SEED.labs.open, otherConstraint, 1, {
      outcome: 'answered',
      costNanoUsd: 70_000,
    });

    expect(await modelUsage(database.db, LOAD.lab, RUN)).toEqual({
      labId: LOAD.lab,
      since: RUN,
      submissions: 3,
      reachedModel: 2,
      calls: 3,
      outcomes: { answered: 2, 'model-error': 1 },
      costNanoUsd: 4000,
      callsWithoutCost: 1,
      checksPending: 0,
      neverChecked: 3,
    });
  });

  it('counts the checks not finished yet, so the numbers are read only once they are 0', async () => {
    // The judge marks a submission judged before its check runs (job-queue.ts), so the run can end
    // while checks still wait for the model; only an AC submission is checked at all.
    // Theo FAQ-04: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-04
    const run = at(3600);
    const after = (seconds: number) => new Date(run.getTime() + seconds * 1000);
    await checkJob(await submission(LOAD.lab, after(1)), 'done');
    await checkJob(await submission(LOAD.lab, after(2)), 'queued');
    await checkJob(await submission(LOAD.lab, after(3)), 'checking');
    await submission(LOAD.lab, after(4));

    expect(await modelUsage(database.db, LOAD.lab, run)).toMatchObject({
      submissions: 4,
      checksPending: 2,
      neverChecked: 1,
    });
  });

  it('prints how many submissions reached the model and what the calls cost', () => {
    const lines = formatModelUsage({
      labId: LOAD.lab,
      since: RUN,
      submissions: 80,
      reachedModel: 78,
      calls: 81,
      outcomes: { answered: 77, 'model-error': 4 },
      costNanoUsd: 1_234_567,
      callsWithoutCost: 4,
      checksPending: 3,
      neverChecked: 1,
    }).split('\n');

    expect(lines).toContain(
      `submissions received:    80 (lab ${LOAD.lab}, since 2026-12-16T10:05:00.000Z)`,
    );
    expect(lines).toContain('reached the model:       78');
    expect(lines).toContain('model calls:             81 (answered: 77, model-error: 4)');
    expect(lines).toContain(
      'model cost:              $0.001235 (1234567 nano-USD; 4 calls with no cost recorded)',
    );
    expect(lines).toContain('checks not finished:     3 (run this again until it is 0)');
    expect(lines).toContain('never checked (not AC):  1');
  });

  it('reads --since as a UTC time and refuses anything else', () => {
    expect(sinceFlag(['--since', '2026-12-16T10:05:00.000Z'])).toEqual(RUN);
    expect(sinceFlag(['--since=2026-12-16T10:05:00.000Z'])).toEqual(RUN);
    for (const bad of [
      [],
      ['--since'],
      ['--since', 'yesterday'],
      ['--since', '2026-12-16'],
      ['--since', '2026-02-30T00:00:00Z'],
      // A time with no --since in front of it is not the flag.
      ['2026-12-16T10:05:00Z'],
    ]) {
      expect(() => sinceFlag(bad)).toThrow();
    }
  });
});
