import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { decideAppeal, fileAppeal } from '../../../packages/db/src/appeals.js';
import { reviewProposals } from '../../../packages/db/src/schema.js';
import { SEED } from '../../../packages/db/src/seed.js';
import {
  SOURCE,
  database,
  newLab,
  submit,
  useTestDatabase,
} from '../../../packages/db/test/review-sample-helpers.js';
import { createApp } from '../src/app.js';
import { outboxOnlyQueue } from '../src/outbox-queue.js';
import { PostgresReviewQueue } from '../src/reviews/postgres-review-queue.js';
import { FakeSubmissionData } from './fake-submission-data.js';
import { listenForFetch } from './listen.js';

// docs/contract/get-lab-result.md, version 3.
// Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08
useTestDatabase();
const secret = randomBytes(32).toString('hex');
const evidence = [{ line: 1, text: SOURCE }];
const studentId = SEED.users.student;
const REASON = 'Line 1 has no loop, and the lab asks for one.';
let app: NestExpressApplication;
let origin: string;

beforeAll(async () => {
  app = await createApp({
    config: { jwtSecret: secret, port: 3000 },
    data: new FakeSubmissionData(),
    queue: outboxOnlyQueue,
    reviews: new PostgresReviewQueue(database.db),
  });
  await listenForFetch(app);
  origin = await app.getUrl();
});
afterAll(async () => {
  await app?.close();
});

function call(role: 'ta' | 'student', path: string, body?: unknown) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 60;
  const input = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: SEED.users[role], role, exp })}`;
  const signature = createHmac('sha256', secret).update(input).digest('base64url');
  return fetch(`${origin}/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${input}.${signature}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function proposed() {
  const { labId, constraintIds } = await newLab();
  const submissionId = await submit(labId, 0, studentId);
  const proposalId = randomUUID();
  await database.db.insert(reviewProposals).values({
    id: proposalId,
    submissionId,
    constraintId: constraintIds[0]!,
    verdict: 'violation',
    evidence,
    reason: 'private words of the proposal',
    decidedBy: 'model',
  });
  const decide = (body: object) =>
    call('ta', `/classes/${SEED.classes.sorting}/reviews/${proposalId}/decision`, body);
  /** Publishes the lab and returns the student's only listed constraint. */
  const publishedConstraint = async () => {
    expect((await call('ta', `/labs/${labId}/publish`, {})).status).toBe(200);
    return listed();
  };
  const listed = async () => {
    const response = await call('student', `/labs/${labId}/result`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { constraints: Record<string, unknown>[] };
    expect(body.constraints).toHaveLength(1);
    return body.constraints[0]!;
  };
  return {
    submissionId,
    constraintId: constraintIds[0]!,
    proposalId,
    decide,
    publishedConstraint,
    listed,
  };
}

it("the student reads the TA's reason for a deduction after Publish", async () => {
  const lab = await proposed();
  expect(
    (await lab.decide({ decision: 'violation', evidence, reason: `  ${REASON}\n` })).status,
  ).toBe(200);
  expect(await lab.publishedConstraint()).toMatchObject({
    decision: 'violation',
    reason: REASON,
    deduction: 100,
  });
});

it("a deduction saved without a reason gives null, never the proposal's own words", async () => {
  const lab = await proposed();
  expect((await lab.decide({ decision: 'violation', evidence })).status).toBe(200);
  const constraint = await lab.publishedConstraint();
  expect(constraint).toHaveProperty('reason', null);
  expect(JSON.stringify(constraint)).not.toContain('private words');
});

it('the reason is the one of the latest violation decision', async () => {
  const lab = await proposed();
  await lab.decide({ decision: 'violation', evidence, reason: 'First reason.' });
  await lab.decide({ decision: 'pass', evidence: [], reason: 'It was fine.' });
  await lab.decide({ decision: 'violation', evidence, reason: REASON });
  expect(await lab.publishedConstraint()).toMatchObject({ reason: REASON });
});

it('an accepted appeal keeps the reason of the deduction it removed', async () => {
  const lab = await proposed();
  await lab.decide({ decision: 'violation', evidence, reason: REASON });
  await lab.publishedConstraint();
  const filed = await fileAppeal(database.db, {
    studentId,
    submissionId: lab.submissionId,
    constraintId: lab.constraintId,
    reason: 'There is a loop.',
  });
  if (filed.kind !== 'ok') throw new Error(filed.kind);
  await decideAppeal(database.db, {
    appealId: filed.appeal.appealId,
    taId: SEED.users.ta,
    decision: 'accepted',
    reason: 'You are right.',
  });
  expect(await lab.listed()).toMatchObject({
    decision: 'pass',
    deduction: 0,
    reason: REASON,
    appeal: { decisionReason: 'You are right.' },
  });
});

it('the TA sees the saved reason in the decision history', async () => {
  const lab = await proposed();
  await lab.decide({ decision: 'violation', evidence, reason: REASON });
  const response = await call('ta', `/classes/${SEED.classes.sorting}/reviews`);
  const queue = (await response.json()) as { id: string; history: { reason: string | null }[] }[];
  expect(queue.find(({ id }) => id === lab.proposalId)!.history).toMatchObject([
    { reason: REASON },
  ]);
});

it('takes a reason of 1000 characters and refuses a longer, blank or invalid one', async () => {
  const lab = await proposed();
  for (const reason of ['x'.repeat(1001), ' \n', 7, null, 'a\u0000b', '\ud800']) {
    const response = await lab.decide({ decision: 'violation', evidence, reason });
    expect(response.status, JSON.stringify(reason)).toBe(422);
    expect(await response.json()).toMatchObject({ errors: [{ pointer: '/reason' }] });
  }
  const longest = 'x'.repeat(1000);
  expect((await lab.decide({ decision: 'violation', evidence, reason: longest })).status).toBe(200);
  expect(await lab.publishedConstraint()).toMatchObject({ reason: longest });
});
