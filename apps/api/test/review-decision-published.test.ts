import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { reviewDecisionEvents, reviewProposals } from '../../../packages/db/src/schema.js';
import { SEED } from '../../../packages/db/src/seed.js';
import {
  SOURCE,
  database,
  newLab,
  seeded,
  submit,
  useTestDatabase,
} from '../../../packages/db/test/review-sample-helpers.js';
import { createApp } from '../src/app.js';
import { outboxOnlyQueue } from '../src/outbox-queue.js';
import { PostgresReviewQueue } from '../src/reviews/postgres-review-queue.js';
import { FakeSubmissionData } from './fake-submission-data.js';
import { listenForFetch } from './listen.js';

useTestDatabase();
const secret = randomBytes(32).toString('hex');
let app: NestExpressApplication;
let origin: string;

function token(id: string, role: 'ta'): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: id, role, exp: Math.floor(Date.now() / 1000) + 60 })}`;
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`;
}
const ta = token(SEED.users.ta, 'ta');
const post = (path: string, body?: unknown) =>
  fetch(`${origin}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ta}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeAll(async () => {
  app = await createApp({
    config: { jwtSecret: secret, port: 3000 },
    data: new FakeSubmissionData(),
    queue: outboxOnlyQueue,
    reviews: new PostgresReviewQueue(database.db, seeded(1)),
  });
  await listenForFetch(app);
  origin = await app.getUrl();
});
afterAll(async () => {
  await app?.close();
});

it('a decision on a published lab is refused with 409 lab-published and changes nothing', async () => {
  const lab = await newLab();
  const submissionId = await submit(lab.labId);
  const proposalId = randomUUID();
  await database.db.insert(reviewProposals).values({
    id: proposalId,
    submissionId,
    constraintId: lab.constraintIds[0]!,
    verdict: 'violation',
    evidence: [{ line: 1, text: SOURCE }],
    decidedBy: 'model',
  });
  const decision = `/v1/classes/${SEED.classes.sorting}/reviews/${proposalId}/decision`;
  expect((await post(decision, { decision: 'pass', evidence: [] })).status).toBe(200);
  expect((await post(`/v1/labs/${lab.labId}/publish`)).status).toBe(200);
  const read = async () => ({
    proposal: (
      await database.db.select().from(reviewProposals).where(eq(reviewProposals.id, proposalId))
    )[0],
    history: await database.db
      .select()
      .from(reviewDecisionEvents)
      .where(eq(reviewDecisionEvents.proposalId, proposalId)),
  });
  const before = await read();

  const response = await post(decision, {
    decision: 'violation',
    evidence: [{ line: 1, text: SOURCE }],
  });

  expect(response.status).toBe(409);
  expect(response.headers.get('content-type')).toContain('application/problem+json');
  expect(((await response.json()) as { type: string }).type).toBe(
    'https://leetkob.example/problems/lab-published',
  );
  const after = await read();
  expect(after.proposal).toMatchObject({ decision: 'pass', revision: 1 });
  expect(after).toEqual(before);
  expect(after.history).toHaveLength(1);
});
