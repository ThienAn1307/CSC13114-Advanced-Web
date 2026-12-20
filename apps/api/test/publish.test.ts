import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { classMembers, labs, reviewProposals, users } from '../../../packages/db/src/schema.js';
import { SEED } from '../../../packages/db/src/seed.js';
import {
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

function token(id: string, role: 'student' | 'ta' | 'admin'): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: id, role, exp: Math.floor(Date.now() / 1000) + 60 })}`;
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`;
}
const ta = token(SEED.users.ta, 'ta');
const body = async (response: Response) =>
  (await response.json()) as { type: string; publishedAt: string };
const publish = (labId: string, bearer: string | null = ta, body?: string) =>
  fetch(`${origin}/v1/labs/${labId}/publish`, {
    method: 'POST',
    headers: {
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body,
  });
/** A lab with one student whose one proposal is `proposal`. */
async function labWith(proposal: Partial<typeof reviewProposals.$inferInsert> | null) {
  const lab = await newLab();
  const submissionId = await submit(lab.labId);
  if (proposal) {
    await database.db.insert(reviewProposals).values({
      id: randomUUID(),
      submissionId,
      constraintId: lab.constraintIds[0]!,
      verdict: 'violation',
      evidence: [],
      decidedBy: 'model',
      ...proposal,
    });
  }
  return lab;
}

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

describe('POST /v1/labs/:labId/publish: who may call it', () => {
  it('answers 401 unauthenticated without a token', async () => {
    const lab = await labWith(null);
    const response = await publish(lab.labId, null);
    expect(response.status).toBe(401);
    expect((await body(response)).type).toBe('https://leetkob.example/problems/unauthenticated');
  });

  it.each(['student', 'admin'] as const)('answers 403 forbidden-role for a %s', async (role) => {
    const lab = await labWith(null);
    const id = role === 'student' ? SEED.users.student : SEED.users.admin;
    const response = await publish(lab.labId, token(id, role));
    expect(response.status).toBe(403);
    expect((await body(response)).type).toBe('https://leetkob.example/problems/forbidden-role');
  });

  it('answers 404 lab-not-found for a TA of another class', async () => {
    const lab = await labWith(null);
    const other = randomUUID();
    await database.db
      .insert(users)
      .values({ id: other, email: `${other}@x.test`, displayName: 'TA 2', role: 'ta' });
    await database.db.insert(classMembers).values({ classId: SEED.classes.other, userId: other });
    const response = await publish(lab.labId, token(other, 'ta'));
    expect(response.status).toBe(404);
    expect((await body(response)).type).toBe('https://leetkob.example/problems/lab-not-found');
  });

  it.each([randomUUID(), 'not-a-uuid'])('answers 404 lab-not-found for lab id %s', async (id) => {
    const response = await publish(id);
    expect(response.status).toBe(404);
    expect((await body(response)).type).toBe('https://leetkob.example/problems/lab-not-found');
  });
});

describe('POST /v1/labs/:labId/publish: pending work and success', () => {
  it('answers 409 publish-blocked with the exact pending counts', async () => {
    const lab = await labWith({});
    const response = await publish(lab.labId);
    expect(response.status).toBe(409);
    expect(response.headers.get('content-type')).toContain('application/problem+json');
    expect(await response.json()).toEqual({
      type: 'https://leetkob.example/problems/publish-blocked',
      title: 'Publish blocked',
      status: 409,
      detail: '1 verdict has no TA decision.',
      pending: { unreviewed: 1, pipeline: 0, judgeFailed: 0, sampleAdded: false },
    });
  });

  it('answers 200 with the contract body and ignores any request body', async () => {
    const lab = await labWith({ decision: 'violation' });
    const response = await publish(lab.labId, ta, '{ not json');
    expect(response.status).toBe(200);
    const result = await body(response);
    const [row] = await database.db.select().from(labs).where(eq(labs.id, lab.labId));
    expect(result).toEqual({
      labId: lab.labId,
      publishedAt: row!.publishedAt!.toISOString(),
      decisions: 1,
      deductedConstraints: 1,
    });
    expect(result.publishedAt).toMatch(/^\d{4}-\d\d-\d\dT[\d:]+\.\d{3}Z$/);
  });

  it('answers the same 200 body on a second call', async () => {
    const lab = await labWith({ decision: 'pass' });
    const first = await body(await publish(lab.labId));
    const again = await publish(lab.labId.toUpperCase());
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(first);
  });
});
