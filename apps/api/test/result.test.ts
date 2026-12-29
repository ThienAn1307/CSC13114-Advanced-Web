import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  judgeResults,
  labs,
  labConstraints,
  reviewProposals,
  submissions,
} from '../../../packages/db/src/schema.js';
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
let reviews: PostgresReviewQueue;
const studentId = SEED.users.student;
const evidence = [{ line: 1, text: 'int main() {}' }];

function getResult(
  labId: string,
  role: 'student' | 'ta' | 'admin' = 'student',
  id: string = SEED.users[role],
) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: id, role, exp: Math.floor(Date.now() / 1000) + 60 })}`;
  const signature = createHmac('sha256', secret).update(input).digest('base64url');
  return fetch(`${origin}/v1/labs/${labId}/result`, {
    headers: { Authorization: `Bearer ${input}.${signature}` },
  });
}

beforeAll(async () => {
  reviews = new PostgresReviewQueue(database.db, seeded(1));
  app = await createApp({
    config: { jwtSecret: secret, port: 3000 },
    data: new FakeSubmissionData(),
    queue: outboxOnlyQueue,
    reviews,
  });
  await listenForFetch(app);
  origin = await app.getUrl();
});
afterAll(async () => {
  await app?.close();
});

async function published(deductions: number[] = [50]) {
  const { labId, constraintIds } = await newLab(deductions.length);
  const submissionId = await submit(labId, 0, studentId);
  for (const [index, constraintId] of constraintIds.entries()) {
    await database.db
      .update(labConstraints)
      .set({ deductionHundredths: deductions[index]! })
      .where(eq(labConstraints.id, constraintId));
    await database.db.insert(reviewProposals).values({
      id: randomUUID(),
      submissionId,
      constraintId,
      verdict: 'unsure',
      decidedBy: 'model',
      reason: 'private reason',
      unsureCause: 'private cause',
      evidence: [{ line: 8, text: 'private suggestion' }],
      decision: 'violation',
      reviewEvidence: evidence,
      reviewedBy: SEED.users.ta,
      revision: 1,
    });
  }
  const result = await reviews.publish({ id: SEED.users.ta, role: 'ta' }, labId);
  if (result.kind !== 'published') throw new Error('Fixture did not publish.');
  return { labId, submissionId, constraintIds, publishedAt: result.publishedAt.toISOString() };
}

async function snapshot(labId: string) {
  return database.db.select().from(labs).where(eq(labs.id, labId));
}
async function refused(response: Response, status: number, slug: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toContain('application/problem+json');
  const body = await response.text();
  expect(JSON.parse(body)).toMatchObject({
    status,
    type: `https://leetkob.example/problems/${slug}`,
  });
  return body;
}

describe('GET /v1/labs/:labId/result', () => {
  it('403 forbidden-role for a TA or an admin', async () => {
    const { labId } = await published();
    const before = await snapshot(labId);
    for (const role of ['ta', 'admin'] as const) {
      await refused(await getResult(labId, role), 403, 'forbidden-role');
      expect(await snapshot(labId)).toEqual(before);
    }
  });

  it('404 lab-not-found before Publish, the same as an unknown lab', async () => {
    const { labId } = await newLab();
    await submit(labId, 0, studentId);
    const before = await snapshot(labId);
    const unknown = await refused(await getResult(randomUUID()), 404, 'lab-not-found');
    expect(await refused(await getResult(labId), 404, 'lab-not-found')).toBe(unknown);
    expect(await refused(await getResult('not-a-uuid'), 404, 'lab-not-found')).toBe(unknown);
    expect(await snapshot(labId)).toEqual(before);
  });

  it('404 lab-not-found for a lab of a class the student is not in', async () => {
    const { labId } = await published();
    const before = await snapshot(labId);
    const unknown = await refused(await getResult(randomUUID()), 404, 'lab-not-found');
    expect(
      await refused(
        await getResult(labId, 'student', SEED.users.otherStudent),
        404,
        'lab-not-found',
      ),
    ).toBe(unknown);
    expect(await snapshot(labId)).toEqual(before);
  });

  it("200 after Publish with the TA's decision, the confirmed evidence and the deduction", async () => {
    const { labId, submissionId, constraintIds, publishedAt } = await published();
    const response = await getResult(labId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      labId,
      publishedAt,
      submissionId,
      judgeStatus: 'AC',
      mark: 950,
      constraints: [
        {
          constraintId: constraintIds[0],
          text: 'Constraint 0',
          decision: 'violation',
          evidence,
          reason: null,
          deduction: 50,
          appeal: null,
        },
      ],
    });
    const other = await getResult(labId, 'student', SEED.users.classmate);
    expect(other.status).toBe(200);
    expect(await other.json()).toEqual({
      labId,
      publishedAt,
      submissionId: null,
      judgeStatus: null,
      mark: 0,
      constraints: [],
    });
  });

  it('a submission after Publish does not change the published result', async () => {
    const { labId, submissionId, publishedAt } = await published();
    const later = await submit(labId, 0, studentId);
    await database.db
      .update(submissions)
      .set({ receivedAt: new Date(Date.parse(publishedAt) + 1_000) })
      .where(eq(submissions.id, later));

    const response = await getResult(labId);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ submissionId, mark: 950 });
  });

  it("never carries the model's verdict, its reason, who proposed it or the cause of an unsure", async () => {
    const { labId } = await published();
    const response = await getResult(labId);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toMatch(
      /model|unsure|private|verdict|decidedBy|sampled|reviewedBy|cause/i,
    );
  });

  it('mark is 10 minus each violated constraint once, never below 0', async () => {
    for (const [deductions, mark] of [
      [[50, 50], 900],
      [[700, 500], 0],
    ] as const) {
      const { labId } = await published([...deductions]);
      const response = await getResult(labId);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ mark });
    }
  });

  it('a submission that is not Accepted has mark 0', async () => {
    const { labId } = await newLab();
    await submit(labId, 1000, studentId);
    const submissionId = await submit(labId, 0, studentId);
    await database.db
      .update(judgeResults)
      .set({ status: 'WA' })
      .where(eq(judgeResults.submissionId, submissionId));
    await reviews.publish({ id: SEED.users.ta, role: 'ta' }, labId);
    const response = await getResult(labId);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      submissionId,
      judgeStatus: 'WA',
      mark: 0,
      constraints: [],
    });
  });
});
