import { createHmac, randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { SEED, seed } from '../../../packages/db/src/seed.js';
import { createTestDatabase } from '../../../packages/db/test/test-database.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';
import { createApp } from '../src/app.js';
import { PostgresLabs } from '../src/classes/postgres-labs.js';
import { outboxOnlyQueue } from '../src/outbox-queue.js';
import { PostgresSubmissionData } from '../src/postgres-submission-data.js';
import { listenForFetch } from './listen.js';

// decisions.md D28: the TA may give a lab its own cap on model calls.
const signingMaterial = randomBytes(32).toString('hex');
let database: TestDatabase;
let app: NestExpressApplication;
let url: string;

function token(id: string, role: 'ta' | 'student'): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const head = encode({ alg: 'HS256', typ: 'JWT' });
  const value = `${head}.${encode({ sub: id, role, exp: Math.floor(Date.now() / 1000) + 60 })}`;
  return `${value}.${createHmac('sha256', signingMaterial).update(value).digest('base64url')}`;
}

beforeAll(async () => {
  database = await createTestDatabase();
  await seed(database.db, new Date());
  app = await createApp({
    config: { jwtSecret: signingMaterial, port: 3000 },
    data: new PostgresSubmissionData(database),
    queue: outboxOnlyQueue,
    labs: new PostgresLabs(database.db),
  });
  await listenForFetch(app);
  url = `${await app.getUrl()}/v1/classes/${SEED.classes.sorting}/labs`;
});
afterAll(async () => {
  await app?.close();
  await database?.drop();
});

const create = (extra: object) =>
  fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token(SEED.users.ta, 'ta')}`,
    },
    body: JSON.stringify({
      title: 'Low cap',
      statement: 'Add numbers',
      opensAt: new Date(Date.now() - 1000).toISOString(),
      deadlineAt: new Date(Date.now() + 60_000).toISOString(),
      constraints: [{ text: 'Use a loop', deduction: 1 }],
      testCases: [{ input: '1 2', expectedOutput: '3' }],
      ...extra,
    }),
  });

async function listed(id: string, bearer: string): Promise<Record<string, unknown>> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` } });
  const rows = (await response.json()) as Record<string, unknown>[];
  return rows.find((row) => row.id === id)!;
}

it("stores the lab's cap and shows it to the TA, not to a student", async () => {
  const response = await create({ maxModelCalls: 1 });
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  expect(await listed(id, token(SEED.users.ta, 'ta'))).toMatchObject({ maxModelCalls: 1 });
  expect(await listed(id, token(SEED.users.student, 'student'))).not.toHaveProperty(
    'maxModelCalls',
  );
});

it('a lab without a cap of its own is created as before', async () => {
  const response = await create({});
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  expect(await listed(id, token(SEED.users.ta, 'ta'))).not.toHaveProperty('maxModelCalls');
});

it.each([0, 1001, 1.5, '1', null])('refuses a cap of %j with 422', async (maxModelCalls) => {
  const response = await create({ maxModelCalls });
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({
    type: 'https://leetkob.example/problems/validation-failed',
  });
});
