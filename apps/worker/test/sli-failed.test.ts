// Review of #63: the SLO counts every submission, also one the judge gives up on. If only stored
// results were recorded, a broken sandbox would leave the ratio at 100%.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Claim, JudgeQueue } from '../../../packages/db/src/job-queue.js';
import { memoryMetrics } from '../../../packages/telemetry/test/memory-metrics.ts';
import type { MemoryMetrics } from '../../../packages/telemetry/test/memory-metrics.ts';
import { judgeNext } from '../src/judge-worker.js';

let meters: MemoryMetrics;
beforeAll(() => {
  meters = memoryMetrics();
});
afterAll(() => meters.stop());

/** How many submissions the SLI has counted, and how many of them within 60 s. */
async function sli() {
  const [point] = await meters.named('leetkob_submission_result_seconds');
  return {
    total: point?.value ?? 0,
    within: point?.buckets?.find((bucket) => bucket.le === 60)?.count ?? 0,
  };
}

async function judgeOnce(queue: Partial<Record<keyof JudgeQueue, unknown>>, cases = 1) {
  const claim: Claim = {
    submissionId: randomUUID(),
    token: randomUUID(),
    attempts: 3,
    queuedAt: new Date(Date.now() - 5000),
  };
  return judgeNext({
    queue: {
      claim: () => Promise.resolve(claim),
      task: () =>
        Promise.resolve({
          source: 'int main() {}',
          cases: Array.from({ length: cases }, () => ({ input: '', expectedOutput: '' })),
          cpuSeconds: 1,
          memoryMb: 64,
        }),
      renew: () => Promise.resolve(true),
      ...queue,
    } as unknown as JudgeQueue,
    judge: () => Promise.reject(new Error('sandbox broke')),
    image: 'judge:test',
    leaseMs: 60_000,
    heartbeatMs: 20_000,
    retryMs: 30_000,
    log: () => {},
  });
}

it('a submission the judge gives up on for good counts as not within 60 s', async () => {
  const before = await sli();
  expect(await judgeOnce({ giveUp: () => Promise.resolve('failed') })).toBe('failed');
  const after = await sli();
  // It was queued 5 s ago: its real age would land inside the 60 s bucket.
  expect(after.total - before.total).toBe(1);
  expect(after.within - before.within).toBe(0);
});

it('a lab with no tests fails the submission, which counts the same way', async () => {
  const before = await sli();
  expect(await judgeOnce({ fail: () => Promise.resolve('failed') }, 0)).toBe('failed');
  const after = await sli();
  expect(after.total - before.total).toBe(1);
  expect(after.within - before.within).toBe(0);
});

it('a submission that will be tried again is not counted yet', async () => {
  const before = await sli();
  expect(await judgeOnce({ giveUp: () => Promise.resolve('retry') })).toBe('retry');
  expect(await sli()).toEqual(before);
});

it('a lab with no tests whose lease was lost is not counted: another worker has the row', async () => {
  const before = await sli();
  expect(await judgeOnce({ fail: () => Promise.resolve('lost') }, 0)).toBe('lost');
  expect(await sli()).toEqual(before);
});
