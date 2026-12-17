// A8 (team-split.md): the leetkob_* metrics. The queue gauges and the spend per lab are read from
// the database, so every process reports the same numbers and a stopped judge still shows a queue
// that grows. No label holds a student's id, name or email: `lab` is the lab's id.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Model, ModelResponse } from '../../../packages/checker/src/model.ts';
import { CheckQueue, JudgeQueue } from '../../../packages/db/src/job-queue.js';
import { ModelCallLog } from '../../../packages/db/src/model-calls.js';
import {
  checkJobs,
  judgeResults,
  judgeTestResults,
  labConstraints,
  labTestCases,
  modelCalls,
  reviewProposals,
  submissions,
  users,
} from '../../../packages/db/src/schema.js';
import { SEED, seed } from '../../../packages/db/src/seed.js';
import { readModelSpend, readQueues } from '../../../packages/db/src/telemetry-readings.js';
import { createTestDatabase } from '../../../packages/db/test/test-database.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';
import { observeModelSpend, observeQueues } from '../../../packages/telemetry/src/metrics.ts';
import { memoryMetrics } from '../../../packages/telemetry/test/memory-metrics.ts';
import type { MemoryMetrics } from '../../../packages/telemetry/test/memory-metrics.ts';
import { checkNext } from '../src/check-worker.js';
import { judgeNext } from '../src/judge-worker.js';

const NAME = 'Nguyen Van Measured';
const EMAIL = '23120997@student.leetkob.test';
const SOURCE = `// ${NAME}\n#include <algorithm>\nint main() { int a[2]; std::sort(a, a + 2); }\n`;
const SEMANTIC = randomUUID();
const ANSWER: ModelResponse = {
  text: JSON.stringify({ verdict: 'pass', evidence: [], reason: 'fine' }),
  requestId: 'req-metrics-1',
  model: 'fake-model-001',
  tokensIn: 700,
  tokensOut: 100,
  costNanoUsd: 325_000,
};

let database: TestDatabase;
let meters: MemoryMetrics;

beforeAll(async () => {
  meters = memoryMetrics();
  database = await createTestDatabase();
  await seed(database.db, new Date());
  await database.db
    .update(users)
    .set({ displayName: NAME, email: EMAIL })
    .where(eq(users.id, SEED.users.student));
  await database.db.insert(labTestCases).values({
    id: randomUUID(),
    labId: SEED.labs.open,
    input: '',
    expectedOutput: '',
    position: 1,
  });
  await database.db.insert(labConstraints).values([
    {
      id: randomUUID(),
      labId: SEED.labs.open,
      text: 'Do not call `std::sort`.',
      deductionHundredths: 300,
      position: 1,
    },
    {
      id: SEMANTIC,
      labId: SEED.labs.open,
      text: 'Sort with a merge sort you wrote.',
      deductionHundredths: 400,
      position: 2,
    },
  ]);
  // Registered once, as check-main.ts does.
  observeQueues(() => readQueues(database.db));
  observeModelSpend(() => readModelSpend(database.db), 200);
});

afterAll(async () => {
  await database?.drop();
  await meters?.stop();
});

beforeEach(async () => {
  for (const table of [
    modelCalls,
    reviewProposals,
    checkJobs,
    judgeTestResults,
    judgeResults,
    submissions,
  ]) {
    await database.db.delete(table);
  }
});

async function submission(secondsAgo: number, status: 'queued' | 'judged' = 'queued') {
  const id = randomUUID();
  await database.db.insert(submissions).values({
    id,
    labId: SEED.labs.open,
    studentId: SEED.users.student,
    source: SOURCE,
    sizeBytes: SOURCE.length,
    status,
    receivedAt: new Date(Date.now() - secondsAgo * 1000),
  });
  return id;
}

const judgeOne = (status: 'AC' | 'WA') =>
  judgeNext({
    queue: new JudgeQueue(database.db),
    judge: () =>
      Promise.resolve({ status, tests: [{ status, wallTimedOut: false, outputExceeded: false }] }),
    image: 'judge:test',
    leaseMs: 60_000,
    heartbeatMs: 20_000,
    retryMs: 30_000,
    log: () => {},
  });

const byQueue = async (name: string) =>
  Object.fromEntries(
    (await meters.named(name)).map((point) => [String(point.attributes.queue), point.value]),
  );

it('queue depth and oldest age come from the database', async () => {
  await submission(90);
  await submission(30);
  const judged = await submission(500, 'judged');
  await database.db
    .insert(checkJobs)
    .values({ submissionId: judged, createdAt: new Date(Date.now() - 20_000) });

  expect(await byQueue('leetkob_queue_depth')).toEqual({ judge: 2, check: 1 });
  const age = await byQueue('leetkob_queue_oldest_age_seconds');
  expect(age.judge).toBeGreaterThanOrEqual(89);
  expect(age.judge).toBeLessThan(120);
  expect(age.check).toBeGreaterThanOrEqual(19);
  expect(age.check).toBeLessThan(60);

  // An empty queue is 0 deep and 0 seconds old, not missing.
  await database.db.delete(checkJobs);
  await database.db.delete(submissions);
  expect(await byQueue('leetkob_queue_depth')).toEqual({ judge: 0, check: 0 });
  expect(await byQueue('leetkob_queue_oldest_age_seconds')).toEqual({ judge: 0, check: 0 });
});

it('model spend and the cap per lab come from the database', async () => {
  const id = await submission(10, 'judged');
  const [constraint] = await database.db
    .select({ id: labConstraints.id })
    .from(labConstraints)
    .where(eq(labConstraints.id, SEMANTIC));
  for (const cost of [325_000, 175_000]) {
    await database.db.insert(modelCalls).values({
      id: randomUUID(),
      submissionId: id,
      labId: SEED.labs.open,
      constraintId: constraint!.id,
      attempt: 1,
      model: 'fake-model',
      prompt: 'not read by the metrics',
      costNanoUsd: cost,
      outcome: 'answered',
    });
  }

  const spend = await meters.named('leetkob_model_spend_usd');
  expect(spend).toEqual([
    expect.objectContaining({ attributes: { lab: SEED.labs.open }, value: 0.0005 }),
  ]);
  const cap = await meters.named('leetkob_model_cap_calls');
  expect(cap).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ attributes: { lab: SEED.labs.open, kind: 'used' }, value: 2 }),
      expect.objectContaining({ attributes: { lab: SEED.labs.open, kind: 'cap' }, value: 200 }),
    ]),
  );
});

it('judging, model calls and verdicts are counted, with no student in any label', async () => {
  await submission(5);
  const judgeQueue = new JudgeQueue(database.db);
  expect(
    await judgeNext({
      queue: judgeQueue,
      judge: () =>
        Promise.resolve({
          status: 'AC',
          tests: [{ status: 'AC', wallTimedOut: false, outputExceeded: false }],
        }),
      image: 'judge:test',
      leaseMs: 60_000,
      heartbeatMs: 20_000,
      retryMs: 30_000,
      log: () => {},
    }),
  ).toBe('judged');
  const model: Model = { name: 'fake-model', complete: vi.fn(() => Promise.resolve(ANSWER)) };
  expect(
    await checkNext({
      queue: new CheckQueue(database.db),
      calls: new ModelCallLog(database.db),
      model,
      timeoutMs: 5000,
      maxCallsPerLab: 200,
      maxCallsPerDay: 200,
      leaseMs: 60_000,
      heartbeatMs: 20_000,
      retryMs: 30_000,
      log: () => {},
    }),
  ).toBe('checked');

  const [judging] = await meters.named('leetkob_judge_duration_seconds');
  expect(judging).toMatchObject({ attributes: { verdict: 'AC' } });
  expect(judging!.value).toBeGreaterThanOrEqual(1);
  expect(await meters.named('leetkob_model_calls_total')).toEqual([
    expect.objectContaining({ attributes: { outcome: 'ok' }, value: 1 }),
  ]);
  expect((await meters.named('leetkob_model_call_duration_seconds'))[0]?.value).toBe(1);
  const verdicts = Object.fromEntries(
    (await meters.named('leetkob_verdicts_total')).map((p) => [
      String(p.attributes.verdict),
      p.value,
    ]),
  );
  expect(verdicts).toMatchObject({ violation: 1, pass: 1 });

  const labels = JSON.stringify((await meters.points()).map((point) => point.attributes));
  for (const text of [NAME, EMAIL, '23120997', SEED.users.student, 'std::sort']) {
    expect(labels).not.toContain(text);
  }
});

it('the time from submitting to the judge result is recorded for the SLO', async () => {
  await submission(42);
  expect(
    await judgeNext({
      queue: new JudgeQueue(database.db),
      judge: () =>
        Promise.resolve({
          status: 'WA',
          tests: [{ status: 'WA', wallTimedOut: false, outputExceeded: false }],
        }),
      image: 'judge:test',
      leaseMs: 60_000,
      heartbeatMs: 20_000,
      retryMs: 30_000,
      log: () => {},
    }),
  ).toBe('judged');

  // The SLO (D22): 95% of submissions get a judge result within 60 s. This one waited 42 s.
  const results = await meters.named('leetkob_submission_result_seconds');
  const total = results.reduce((sum, point) => sum + (point.sum ?? 0), 0);
  expect(results.reduce((count, point) => count + point.value, 0)).toBeGreaterThanOrEqual(1);
  expect(total).toBeGreaterThanOrEqual(42);
  expect(total).toBeLessThan(42 + 30);
  expect(results.map((point) => point.attributes)).not.toContainEqual(
    expect.objectContaining({ verdict: expect.anything() as unknown }),
  );
});

it('the SLI has a 60-second bucket, the one the SLO query and the alert read', async () => {
  // Review of #63: the dashboard and the alert divide `le="60"` by the count. Without that bound
  // the query is empty and the alert never fires.
  await submission(42);
  await submission(90);
  for (let i = 0; i < 2; i++) await judgeOne('WA');

  const [result] = await meters.named('leetkob_submission_result_seconds');
  const within = result!.buckets!.find((bucket) => bucket.le === 60);
  expect(within).toBeDefined();
  // Cumulative over this file's tests, so compare with the total: the 90 s one is outside.
  expect(within!.count).toBeGreaterThanOrEqual(1);
  expect(within!.count).toBeLessThanOrEqual(result!.value - 1);
});

it('a database read that fails is logged as an error, without the error text', async () => {
  const lines: [string, unknown, unknown][] = [];
  const log = (msg: string, fields?: unknown, level?: unknown) => lines.push([msg, fields, level]);
  const failing = () =>
    Promise.reject(new Error(`cannot connect as ${EMAIL} with secret-password`));
  observeQueues(failing, log);
  observeModelSpend(failing, 200, log);
  await meters.points();

  expect(lines).toEqual([
    ['metrics-read-failed', { cause: 'queues' }, 'error'],
    ['metrics-read-failed', { cause: 'model-spend' }, 'error'],
  ]);
});

it.each([
  ['error', () => Promise.reject(new Error('model broke')), {}],
  [
    'timeout',
    (request: { signal: AbortSignal }) =>
      new Promise<ModelResponse>((_resolve, reject) =>
        request.signal.addEventListener('abort', () => reject(new Error('aborted'))),
      ),
    { timeoutMs: 50 },
  ],
  ['cost-cap', () => Promise.resolve(ANSWER), { maxCallsPerLab: 0 }],
] as const)(
  'a model call that ends as %s is counted with that outcome',
  async (outcome, complete, options) => {
    const counted = async () =>
      (await meters.named('leetkob_model_calls_total'))
        .filter((point) => point.attributes.outcome === outcome)
        .reduce((sum, point) => sum + point.value, 0);
    const before = await counted();
    await submission(5);
    await judgeOne('AC');
    await checkNext({
      queue: new CheckQueue(database.db),
      calls: new ModelCallLog(database.db),
      model: { name: 'fake-model', complete: complete as Model['complete'] },
      timeoutMs: 5000,
      maxCallsPerLab: 200,
      maxCallsPerDay: 200,
      leaseMs: 60_000,
      heartbeatMs: 20_000,
      retryMs: 30_000,
      log: () => {},
      ...options,
    });
    expect((await counted()) - before).toBe(1);
  },
);
