// A7 (team-split.md): one trace from the request that enqueued a submission, through the queue,
// the sandbox, the hard rules and every model call, to the stored verdict. The trace context
// travels in the row (`trace_parent`), so a job another worker takes over keeps it.
import { createHash, randomUUID } from 'node:crypto';
import { context, SpanKind, trace } from '@opentelemetry/api';
import { eq, sql } from 'drizzle-orm';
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
  idempotencyKeys,
  users,
} from '../../../packages/db/src/schema.js';
import { SEED, seed } from '../../../packages/db/src/seed.js';
import { DrizzleSubmissionData } from '../../../packages/db/src/submission-data.js';
import { createTestDatabase } from '../../../packages/db/test/test-database.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';
import { memoryTracing, spanText } from '../../../packages/telemetry/test/memory-tracing.ts';
import type { MemoryTracing } from '../../../packages/telemetry/test/memory-tracing.ts';
import { checkNext } from '../src/check-worker.js';
import type { CheckWorkerOptions } from '../src/check-worker.js';
import { judgeNext } from '../src/judge-worker.js';
import type { JudgeWorkerOptions } from '../src/judge-worker.js';

// Fake values only. None of them may appear in any span.
const NAME = 'Nguyen Van Traceable';
const EMAIL = '23120998@student.leetkob.test';
const STATEMENT = 'Sort two numbers, statement words only the prompt should hold.';
const SEMANTIC_TEXT = 'Sort with a merge sort you wrote yourself.';
const SOURCE = [
  `// ${NAME}, 23120998`,
  '#include <algorithm>',
  'int main() { int a[2] = {2, 1}; std::sort(a, a + 2); }',
].join('\n');

const ANSWER: ModelResponse = {
  text: JSON.stringify({ verdict: 'pass', evidence: [], reason: 'fine' }),
  requestId: 'req-trace-1',
  model: 'fake-model-001',
  tokensIn: 700,
  tokensOut: 100,
  costNanoUsd: 325_000,
};

let database: TestDatabase;
let tracing: MemoryTracing;
let judgeQueue: JudgeQueue;
let checkQueue: CheckQueue;

beforeAll(async () => {
  tracing = memoryTracing();
  database = await createTestDatabase();
  judgeQueue = new JudgeQueue(database.db);
  checkQueue = new CheckQueue(database.db);
  await seed(database.db, new Date());
  await database.db
    .update(users)
    .set({ displayName: NAME, email: EMAIL })
    .where(eq(users.id, SEED.users.student));
  await database.db.execute(
    sql`update labs set statement = ${STATEMENT} where id = ${SEED.labs.open}`,
  );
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
      id: randomUUID(),
      labId: SEED.labs.open,
      text: SEMANTIC_TEXT,
      deductionHundredths: 400,
      position: 2,
    },
  ]);
});

afterAll(async () => {
  await database?.drop();
  await tracing?.stop();
});

beforeEach(async () => {
  for (const table of [
    modelCalls,
    reviewProposals,
    checkJobs,
    judgeTestResults,
    judgeResults,
    idempotencyKeys,
    submissions,
  ]) {
    await database.db.delete(table);
  }
  tracing.reset();
});

/** What the API does on POST: inserts the row inside the request's server span. */
async function enqueue(): Promise<{ id: string; traceId: string }> {
  const span = trace.getTracer('test').startSpan('POST', { kind: SpanKind.SERVER });
  const id = randomUUID();
  const receivedAt = new Date();
  await context.with(trace.setSpan(context.active(), span), () =>
    new DrizzleSubmissionData(database.db).insertSubmission({
      studentId: SEED.users.student,
      labId: SEED.labs.open,
      key: randomUUID(),
      source: SOURCE,
      requestHash: createHash('sha256').update(SOURCE).digest('hex'),
      receipt: {
        id,
        labId: SEED.labs.open,
        status: 'queued',
        receivedAt: receivedAt.toISOString(),
        sizeBytes: SOURCE.length,
      },
      expiresAt: new Date(receivedAt.getTime() + 86_400_000),
    }),
  );
  span.end();
  return { id, traceId: span.spanContext().traceId };
}

function judgeOptions(overrides: Partial<JudgeWorkerOptions> = {}): JudgeWorkerOptions {
  return {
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
    ...overrides,
  };
}

function checkOptions(model: Model): CheckWorkerOptions {
  return {
    queue: checkQueue,
    calls: new ModelCallLog(database.db),
    model,
    timeoutMs: 5000,
    maxCallsPerLab: 100,
    maxCallsPerDay: 100,
    leaseMs: 60_000,
    heartbeatMs: 20_000,
    retryMs: 30_000,
    log: () => {},
  };
}

const traceIds = (name: string) => tracing.named(name).map((span) => span.spanContext().traceId);

it('a job taken again after its lease expired joins the same trace', async () => {
  const { id, traceId } = await enqueue();
  const [stored] = await database.db
    .execute<{ trace_parent: string | null }>(
      sql`select trace_parent from submissions where id = ${id}`,
    )
    .then((result) => result.rows);
  expect(stored?.trace_parent).toContain(traceId);

  // The first worker claims the row and dies: nothing in its memory survives.
  expect(await judgeQueue.claim(60_000)).not.toBeNull();
  await database.db
    .update(submissions)
    .set({ leaseUntil: sql`now() - interval '1 second'` })
    .where(eq(submissions.id, id));
  tracing.reset();

  expect(await judgeNext(judgeOptions())).toBe('judged');
  for (const name of ['queue.wait', 'judge.sandbox', 'verdict.store']) {
    expect(traceIds(name), name).toEqual([traceId]);
  }
  expect(tracing.named('judge.sandbox')[0]!.attributes['leetkob.verdict']).toBe('AC');
});

it('the check and model spans join the same trace', async () => {
  const { traceId } = await enqueue();
  expect(await judgeNext(judgeOptions())).toBe('judged');
  const model: Model = { name: 'fake-model', complete: vi.fn(() => Promise.resolve(ANSWER)) };
  expect(await checkNext(checkOptions(model))).toBe('checked');

  expect(traceIds('checker.hard_rules')).toEqual([traceId]);
  expect(traceIds('model.call')).toEqual([traceId]);
  // One verdict.store for the judge result, one for the proposals.
  expect(traceIds('verdict.store')).toEqual([traceId, traceId]);
  expect(traceIds('queue.wait')).toEqual([traceId, traceId]);
});

it('the model span carries model, tokens and cost but no prompt or source text', async () => {
  await enqueue();
  await judgeNext(judgeOptions());
  const prompts: string[] = [];
  const model: Model = {
    name: 'fake-model',
    complete: (request) => {
      prompts.push(request.prompt);
      return Promise.resolve(ANSWER);
    },
  };
  await checkNext(checkOptions(model));

  const [call] = tracing.named('model.call');
  expect(call?.attributes).toMatchObject({
    'gen_ai.request.model': 'fake-model',
    'gen_ai.usage.input_tokens': 700,
    'gen_ai.usage.output_tokens': 100,
    'leetkob.cost_usd': 0.000325,
    'leetkob.outcome': 'ok',
  });
  expect(prompts).toHaveLength(1);

  // Every attribute of every span, not only the model span.
  const everything = tracing.spans().map(spanText).join('\n');
  const forbidden = [
    ...prompts,
    ...prompts[0]!.split('\n').filter((line) => line.trim().length > 12),
    ...SOURCE.split('\n'),
    NAME,
    EMAIL,
    '23120998',
    STATEMENT,
    SEMANTIC_TEXT,
    SEED.users.student,
  ];
  for (const text of forbidden) expect(everything).not.toContain(text);
});
