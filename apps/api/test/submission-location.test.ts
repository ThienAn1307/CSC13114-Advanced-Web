import { createHmac, randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { SEED, seed } from '../../../packages/db/src/seed.js';
import { createTestDatabase } from '../../../packages/db/test/test-database.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';
import { createApp } from '../src/app.js';
import { outboxOnlyQueue } from '../src/outbox-queue.js';
import { PostgresSubmissionData } from '../src/postgres-submission-data.js';
import { PostgresStudentSubmissions } from '../src/submissions/postgres-student-submissions.js';
import { listenForFetch } from './listen.js';

const secret = randomBytes(32).toString('hex');
let database: TestDatabase;
let app: NestExpressApplication;
let origin: string;

function token(id: string, role = 'student'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: id, role, exp: Date.now() / 1000 + 3600 }),
  ).toString('base64url');
  const input = `${header}.${payload}`;
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`;
}

beforeAll(async () => {
  database = await createTestDatabase();
  await seed(database.db, new Date());
  app = await createApp({
    config: { jwtSecret: secret, port: 3000 },
    data: new PostgresSubmissionData(database),
    queue: outboxOnlyQueue,
    studentSubmissions: new PostgresStudentSubmissions(database.db),
  });
  await listenForFetch(app);
  origin = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  await database?.drop();
});

it('returns a generic problem for an unknown route', async () => {
  const response = await fetch(`${origin}/v1/no-such-route`);
  expect(response.status).toBe(404);
  expect(response.headers.get('content-type')).toMatch(/^application\/problem\+json/);
  expect(await response.json()).toMatchObject({
    type: 'https://leetkob.example/problems/not-found',
    status: 404,
  });
});

it('lets only the owner follow the Location of an accepted submission', async () => {
  const owner = token(SEED.users.student);
  const response = await fetch(`${origin}/v1/labs/${SEED.labs.open}/submissions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${owner}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'location',
    },
    body: JSON.stringify({ source: 'int main() {}' }),
  });
  expect(response.status).toBe(202);
  const receipt = (await response.json()) as { id: string };
  const location = response.headers.get('location');
  expect(location).toBe(`/v1/submissions/${receipt.id}`);
  const get = (auth?: string) =>
    fetch(`${origin}${location}`, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} });
  const own = await get(owner);
  expect(own.status).toBe(200);
  const body = (await own.json()) as Record<string, unknown>;
  expect(body).toMatchObject({ id: receipt.id, labId: SEED.labs.open, status: 'queued' });
  expect(Object.keys(body).sort()).toEqual(['id', 'labId', 'receivedAt', 'sizeBytes', 'status']);
  expect((await get()).status).toBe(401);
  expect((await get(token(SEED.users.ta, 'ta'))).status).toBe(403);
  const other = await get(token(SEED.users.classmate));
  expect(other.status).toBe(404);
  expect(await other.json()).toMatchObject({
    type: 'https://leetkob.example/problems/submission-not-found',
  });
  const malformed = await fetch(`${origin}/v1/submissions/not-a-uuid`, {
    headers: { Authorization: `Bearer ${owner}` },
  });
  expect(malformed.status).toBe(404);
  expect(await malformed.json()).toMatchObject({
    type: 'https://leetkob.example/problems/submission-not-found',
  });
});
