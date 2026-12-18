// A7 (team-split.md): the trace starts at the HTTP request and the judge worker continues it from
// the row. The http instrumentation runs with `httpConfig`, the same object startTracing() gives it
// in production, so what these tests see on the server span is what is exported.
import { createHmac, randomBytes } from 'node:crypto';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { listenForFetch } from './listen.js';
import { httpConfig } from '../../../packages/telemetry/src/tracing.js';
import { memoryTracing, spanText } from '../../../packages/telemetry/test/memory-tracing.js';
import type { MemoryTracing } from '../../../packages/telemetry/test/memory-tracing.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';

const signingMaterial = randomBytes(32).toString('hex');
let tracing: MemoryTracing;
let database: TestDatabase;
let app: NestExpressApplication;
let origin: string;
let studentId: string;
let labId: string;

function token(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: studentId, role: 'student', exp: Date.now() / 1000 + 3600 }),
  ).toString('base64url');
  const value = `${header}.${payload}`;
  return `${value}.${createHmac('sha256', signingMaterial).update(value).digest('base64url')}`;
}

beforeAll(async () => {
  tracing = memoryTracing();
  // Before Express and the HTTP server are loaded, as startTracing() does before the app.
  registerInstrumentations({ instrumentations: [new HttpInstrumentation(httpConfig)] });
  const { createTestDatabase } = await import('../../../packages/db/test/test-database.js');
  const { SEED, seed } = await import('../../../packages/db/src/seed.js');
  const { labTestCases } = await import('../../../packages/db/src/schema.js');
  const { createApp } = await import('../src/app.js');
  const { outboxOnlyQueue } = await import('../src/outbox-queue.js');
  const { PostgresSubmissionData } = await import('../src/postgres-submission-data.js');
  database = await createTestDatabase();
  await seed(database.db, new Date());
  studentId = SEED.users.student;
  labId = SEED.labs.open;
  await database.db
    .insert(labTestCases)
    .values({ id: crypto.randomUUID(), labId, input: '', expectedOutput: '', position: 1 });
  app = await createApp({
    config: { jwtSecret: signingMaterial, port: 3000 },
    data: new PostgresSubmissionData(database),
    queue: outboxOnlyQueue,
  });
  await listenForFetch(app);
  origin = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  await database?.drop();
  await tracing?.stop();
});

it('the judge span has the trace id of the HTTP request that enqueued it', async () => {
  // The caller's own trace: the HTTP server span is its child, and so is everything after it.
  const traceId = randomBytes(16).toString('hex');
  const response = await fetch(`${origin}/v1/labs/${labId}/submissions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token()}`,
      'Idempotency-Key': 'trace-1',
      traceparent: `00-${traceId}-${randomBytes(8).toString('hex')}-01`,
    },
    body: JSON.stringify({ source: 'int main() { return 0; }\n' }),
  });
  expect(response.status).toBe(202);
  const server = tracing
    .spans()
    .filter((span) => span.attributes['http.request.method'] === 'POST');
  expect(server.map((span) => span.spanContext().traceId)).toEqual([traceId]);

  const { JudgeQueue } = await import('../../../packages/db/src/job-queue.js');
  const { judgeNext } = await import('../../worker/src/judge-worker.js');
  const step = await judgeNext({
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
  });
  expect(step).toBe('judged');
  const [sandbox] = tracing.named('judge.sandbox');
  expect(sandbox?.spanContext().traceId).toBe(traceId);
  expect(sandbox?.attributes['leetkob.verdict']).toBe('WA');
});

it('the server span holds no email from the path or the query, no client address and no user agent', async () => {
  // Review of #62. Caddy puts the student's address in X-Forwarded-For, and the instrumentation
  // would copy its first entry to `client.address`.
  const inPath = 'path.student@example.com';
  const inQuery = 'query.student@example.com';
  const address = '203.0.113.77';
  const agent = 'StudentBrowser/7.7';
  tracing.reset();
  const response = await fetch(
    `${origin}/v1/submissions/${encodeURIComponent(inPath)}?email=${encodeURIComponent(inQuery)}`,
    { headers: { 'X-Forwarded-For': address, 'User-Agent': agent } },
  );
  await response.arrayBuffer();

  const server = tracing.spans().filter((span) => span.attributes['http.request.method'] === 'GET');
  expect(server).toHaveLength(1);
  expect(server[0]!.attributes['url.path']).toBe('/v1/submissions/:param');
  const text = decodeURIComponent(server.map(spanText).join('\n'));
  for (const secret of [inPath, inQuery, 'example.com', address, agent]) {
    expect(text).not.toContain(secret);
  }
});
