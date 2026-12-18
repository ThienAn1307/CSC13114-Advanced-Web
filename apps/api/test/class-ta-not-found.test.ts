import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { SEED, seed } from '../../../packages/db/src/seed.js';
import { createTestDatabase } from '../../../packages/db/test/test-database.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';
import { createApp } from '../src/app.js';
import { PostgresMembers } from '../src/classes/postgres-members.js';
import { outboxOnlyQueue } from '../src/outbox-queue.js';
import { PostgresSubmissionData } from '../src/postgres-submission-data.js';
import { listenForFetch } from './listen.js';

const secret = randomBytes(32).toString('hex');
let database: TestDatabase;
let app: NestExpressApplication;
let origin: string;

function token(id: string, role: string): string {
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
    members: new PostgresMembers(database.db),
  });
  await listenForFetch(app);
  origin = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  await database?.drop();
});

it('returns 404 to an admin assigning a TA to a missing class without disclosing classes to TAs', async () => {
  const missing = randomUUID();
  const post = (classId: string, route: 'tas' | 'students', auth: string) =>
    fetch(`${origin}/v1/classes/${classId}/${route}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'new-ta@example.test', displayName: 'Name' }),
    });
  const response = await post(missing, 'tas', token(SEED.users.admin, 'admin'));
  expect(response.status).toBe(404);
  expect(response.headers.get('content-type')).toMatch(/^application\/problem\+json/);
  expect(await response.json()).toMatchObject({
    type: 'https://leetkob.example/problems/class-not-found',
  });
  expect((await post(missing, 'tas', token(SEED.users.ta, 'ta'))).status).toBe(403);
  expect((await post(missing, 'students', token(SEED.users.ta, 'ta'))).status).toBe(403);
  expect((await post(SEED.classes.other, 'students', token(SEED.users.ta, 'ta'))).status).toBe(403);
});
