import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JudgeQueue } from '../../../packages/db/src/job-queue.js';
import {
  checkJobs,
  judgeResults,
  judgeTestResults,
  labTestCases,
  submissions,
} from '../../../packages/db/src/schema.js';
import { SEED, seed } from '../../../packages/db/src/seed.js';
import { createTestDatabase } from '../../../packages/db/test/test-database.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';
import type { JudgeRequest, JudgeResult } from '../../../packages/judge/src/index.js';
import { judgeNext } from '../src/judge-worker.js';
import type { JudgeWorkerOptions } from '../src/judge-worker.js';

// decisions.md D11, D12. The sandbox is a fake here; packages/judge/sandbox tests the real one.
const IMAGE = `sha256:${'a'.repeat(64)}`;
const SOURCE = 'int main() {}';

let database: TestDatabase;
let queue: JudgeQueue;

beforeAll(async () => {
  database = await createTestDatabase();
  queue = new JudgeQueue(database.db);
  await seed(database.db, new Date());
  // Inserted out of order: the worker must follow `position`.
  await database.db.insert(labTestCases).values([
    { id: randomUUID(), labId: SEED.labs.open, input: 'b', expectedOutput: 'B', position: 2 },
    { id: randomUUID(), labId: SEED.labs.open, input: 'a', expectedOutput: 'A', position: 1 },
  ]);
});

afterAll(async () => {
  await database?.drop();
});

beforeEach(async () => {
  await database.db.delete(checkJobs);
  await database.db.delete(judgeTestResults);
  await database.db.delete(judgeResults);
  await database.db.delete(submissions);
});

const result = (...statuses: JudgeResult['status'][]): JudgeResult => ({
  status: statuses.find((s) => s !== 'AC') ?? 'AC',
  tests: statuses.map((status) => ({ status, wallTimedOut: false, outputExceeded: false })),
});

function worker(
  judge: (request: JudgeRequest) => Promise<JudgeResult>,
  overrides: Partial<JudgeWorkerOptions> = {},
): JudgeWorkerOptions {
  return {
    queue,
    judge,
    image: IMAGE,
    leaseMs: 60_000,
    heartbeatMs: 20_000,
    retryMs: 30_000,
    log: () => {},
    ...overrides,
  };
}

async function submit(labId: string = SEED.labs.open): Promise<string> {
  const id = randomUUID();
  await database.db.insert(submissions).values({
    id,
    labId,
    studentId: SEED.users.student,
    source: SOURCE,
    sizeBytes: SOURCE.length,
    receivedAt: new Date(),
  });
  return id;
}

async function status(id: string) {
  const [row] = await database.db.select().from(submissions).where(eq(submissions.id, id));
  return { status: row!.status, cause: row!.failureCause };
}

async function attempts(id: string) {
  const [row] = await database.db.select().from(submissions).where(eq(submissions.id, id));
  return row!.attempts;
}

async function expireLease(id: string) {
  await database.db
    .update(submissions)
    .set({ leaseUntil: sql`now() - interval '1 second'` })
    .where(eq(submissions.id, id));
}

describe('judgeNext', () => {
  it('is idle when no submission waits', async () => {
    const judge = vi.fn();
    expect(await judgeNext(worker(judge))).toBe('idle');
    expect(judge).not.toHaveBeenCalled();
  });

  it('judges the source against the lab tests, in order, with the lab limits', async () => {
    await submit();
    const judge = vi.fn<JudgeWorkerOptions['judge']>(() => Promise.resolve(result('AC', 'AC')));
    expect(await judgeNext(worker(judge))).toBe('judged');
    expect(judge.mock.calls).toEqual([
      [
        {
          image: IMAGE,
          source: SOURCE,
          cases: [
            { input: 'a', expectedOutput: 'A' },
            { input: 'b', expectedOutput: 'B' },
          ],
          cpuSeconds: 1,
          memoryMb: 256,
        },
      ],
    ]);
  });

  it('stores an Accepted result, its tests and one check job', async () => {
    const id = await submit();
    await judgeNext(worker(() => Promise.resolve(result('AC', 'AC'))));
    expect(await status(id)).toEqual({ status: 'judged', cause: null });
    expect(await database.db.select().from(judgeResults)).toMatchObject([
      { submissionId: id, status: 'AC' },
    ]);
    expect(await database.db.select().from(judgeTestResults)).toHaveLength(2);
    expect(await database.db.select().from(checkJobs)).toMatchObject([{ submissionId: id }]);
  });

  it('stores a compile error with no tests and no check job', async () => {
    await submit();
    await judgeNext(worker(() => Promise.resolve({ status: 'CE', tests: [] })));
    expect(await database.db.select().from(judgeResults)).toMatchObject([{ status: 'CE' }]);
    expect(await database.db.select().from(judgeTestResults)).toEqual([]);
    expect(await database.db.select().from(checkJobs)).toEqual([]);
  });

  it('judges a submission made while no worker ran exactly once after one starts', async () => {
    const id = await submit();
    expect((await status(id)).status).toBe('queued');
    const judge = vi.fn(() => Promise.resolve(result('AC', 'AC')));
    expect(await judgeNext(worker(judge))).toBe('judged');
    expect(await judgeNext(worker(judge))).toBe('idle');
    expect(judge).toHaveBeenCalledTimes(1);
    expect(await database.db.select().from(judgeResults)).toHaveLength(1);
  });

  it('stores one result when a worker stops mid-judging and comes back after another took over', async () => {
    const id = await submit();
    let wake: ((value: JudgeResult) => void) | undefined;
    const stalled = judgeNext(worker(() => new Promise((resolve) => (wake = resolve))));
    await vi.waitFor(() => expect(wake).toBeDefined());
    await expireLease(id);
    expect(await judgeNext(worker(() => Promise.resolve(result('AC', 'AC'))))).toBe('judged');
    wake?.(result('WA', 'WA'));
    expect(await stalled).toBe('lost');
    expect(await database.db.select().from(judgeResults)).toMatchObject([{ status: 'AC' }]);
    expect(await database.db.select().from(checkJobs)).toHaveLength(1);
  });

  it('keeps its lease while a judging takes longer than the lease', async () => {
    await submit();
    const slow = judgeNext(
      worker(() => new Promise((resolve) => setTimeout(() => resolve(result('AC', 'AC')), 1500)), {
        leaseMs: 500,
        heartbeatMs: 100,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(await queue.claim(500)).toBeNull();
    expect(await slow).toBe('judged');
  });

  it('retries after a sandbox error, then fails the submission on the third try', async () => {
    const id = await submit();
    const broken = worker(() => Promise.reject(new Error('docker is down')));
    expect(await judgeNext(broken)).toBe('retry');
    expect(await judgeNext(broken)).toBe('idle');
    await expireLease(id);
    expect(await judgeNext(broken)).toBe('retry');
    await expireLease(id);
    expect(await judgeNext(broken)).toBe('failed');
    expect(await status(id)).toEqual({ status: 'failed', cause: 'sandbox-error' });
    expect(await database.db.select().from(judgeResults)).toEqual([]);
  });

  it('fails a submission of a lab with no tests at once: no later try can find tests', async () => {
    const id = await submit(SEED.labs.closed);
    const judge = vi.fn();
    expect(await judgeNext(worker(judge))).toBe('failed');
    expect(judge).not.toHaveBeenCalled();
    expect(await status(id)).toEqual({ status: 'failed', cause: 'lab-has-no-tests' });
    expect(await attempts(id)).toBe(1);
    expect(await judgeNext(worker(judge))).toBe('idle');
  });

  it('gives the row back for a later try when the task cannot be read', async () => {
    const id = await submit();
    const judge = vi.fn();
    const unreadable = Object.create(queue) as JudgeQueue;
    unreadable.task = () => Promise.reject(new Error(`cannot read ${SOURCE}`));
    const lines: string[] = [];
    const step = await judgeNext(
      worker(judge, { queue: unreadable, log: (line) => lines.push(line) }),
    );
    expect(step).toBe('retry');
    expect(judge).not.toHaveBeenCalled();
    // The claim is over now, not when the 60 s lease runs out.
    const [row] = await database.db.select().from(submissions).where(eq(submissions.id, id));
    expect(row).toMatchObject({ status: 'judging', claimToken: null });
    expect(lines.join('\n')).toContain('task-error');
    expect(lines.join('\n')).not.toContain(SOURCE);
  });

  it('stops renewing, and says so once, when another worker holds the row', async () => {
    const id = await submit();
    let wake: ((value: JudgeResult) => void) | undefined;
    const renew = vi.spyOn(queue, 'renew');
    const lines: string[] = [];
    const stalled = judgeNext(
      worker(() => new Promise((resolve) => (wake = resolve)), {
        heartbeatMs: 20,
        log: (line) => lines.push(line),
      }),
    );
    await vi.waitFor(() => expect(wake).toBeDefined());
    // Another worker takes the row, in one statement. Expiring the lease and then claiming would
    // leave a gap in which this worker's own heartbeat renews the lease, and nobody takes over.
    await database.db
      .update(submissions)
      .set({ claimToken: randomUUID() })
      .where(eq(submissions.id, id));
    await vi.waitFor(() => expect(lines.join('\n')).toContain('lease lost'), { timeout: 5000 });
    const refused = renew.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(renew.mock.calls.length).toBe(refused);
    wake?.(result('AC', 'AC'));
    expect(await stalled).toBe('lost');
    expect(lines.filter((line) => line.includes('lease lost'))).toHaveLength(1);
    renew.mockRestore();
  });

  // A9 load test, 20/12: one judge judged 80 submissions one after another (drain 234 s).
  // JUDGE_CONCURRENCY runs this many loops of judgeNext in one process, on one queue.
  it('two loops judging at once judge each of six submissions exactly once', async () => {
    const ids = await Promise.all(Array.from({ length: 6 }, () => submit()));
    let calls = 0;
    const slow = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return result('AC', 'AC');
    };
    const loop = async () => {
      while ((await judgeNext(worker(slow))) !== 'idle');
    };
    await Promise.all([loop(), loop()]);
    expect(calls).toBe(6);
    const stored = await database.db.select().from(judgeResults);
    expect(stored.map((row) => row.submissionId).sort()).toEqual([...ids].sort());
  });

  it('logs neither the source nor the error text, which may quote it', async () => {
    await submit();
    const lines: string[] = [];
    await judgeNext(
      worker(() => Promise.reject(new Error(`bad ${SOURCE}`)), { log: (line) => lines.push(line) }),
    );
    expect(lines.join('\n')).toContain('sandbox-error');
    expect(lines.join('\n')).not.toContain(SOURCE);
  });
});
