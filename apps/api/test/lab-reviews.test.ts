import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { classMembers, submissions, users } from '../../../packages/db/src/schema.js';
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

// docs/contract/get-lab-reviews.md, version 1.
// Theo FAQ-10: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10
useTestDatabase();
const secret = randomBytes(32).toString('hex');
const evidence = [{ line: 1, text: SOURCE }];
const otherTa = randomUUID();
let app: NestExpressApplication;
let origin: string;
let reviews: PostgresReviewQueue;

interface Verdict {
  id: string;
  constraintId: string;
  verdict: string;
  queued: boolean;
  decision: string | null;
  history: object[];
}
interface LabReviews {
  labId: string;
  publishedAt: string | null;
  submissions: { submissionId: string; status: string; source: string; verdicts: Verdict[] }[];
}

beforeAll(async () => {
  await database.db.insert(users).values({
    id: otherTa,
    email: `${otherTa}@example.test`,
    displayName: 'TA of another class',
    role: 'ta',
  });
  await database.db.insert(classMembers).values({ classId: SEED.classes.other, userId: otherTa });
  reviews = new PostgresReviewQueue(database.db, () => 0);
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

type Caller = { sub: string; role: 'ta' | 'student' | 'admin' };
const ta: Caller = { sub: SEED.users.ta, role: 'ta' };
const student: Caller = { sub: SEED.users.student, role: 'student' };

function call(caller: Caller, path: string, body?: unknown) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 60;
  const input = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ ...caller, exp })}`;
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
async function opened(labId: string): Promise<LabReviews> {
  const response = await call(ta, `/labs/${labId}/reviews`);
  expect(response.status).toBe(200);
  return (await response.json()) as LabReviews;
}
const decide = (caller: Caller, id: string, body: object) =>
  call(caller, `/classes/${SEED.classes.sorting}/reviews/${id}/decision`, body);

/** Two Accepted submissions with one `pass` each: the server draws one, the other is not queued. */
async function twoPasses() {
  const { labId, constraintIds } = await newLab();
  const ids = [await submit(labId, 0, SEED.users.student), await submit(labId)];
  for (const id of ids)
    await reviews.storeProposals(id, [
      { constraintId: constraintIds[0]!, verdict: 'pass', evidence: [], decidedBy: 'model' },
    ]);
  const verdicts = (await opened(labId)).submissions.flatMap((item) => item.verdicts);
  expect(verdicts.map((item) => item.queued).sort()).toEqual([false, true]);
  return {
    labId,
    ids,
    inQueue: verdicts.find((item) => item.queued)!.id,
    outside: verdicts.find((item) => !item.queued)!.id,
  };
}

it('lists the counted submission of every student, with or without verdicts', async () => {
  const { labId, ids } = await twoPasses();
  const replaced = await submit(labId, 60_000, SEED.users.student);
  const wrong = await submit(labId);
  await database.db.execute(
    `update judge_results set status = 'WA' where submission_id = '${wrong}'`,
  );
  const waiting = await submit(labId);
  await database.db.execute(`delete from judge_results where submission_id = '${waiting}'`);
  await database.db
    .update(submissions)
    .set({ status: 'queued' })
    .where(eq(submissions.id, waiting));

  const body = await opened(labId);
  expect(body).toMatchObject({ labId, publishedAt: null });
  const listed = new Map(body.submissions.map((item) => [item.submissionId, item]));
  expect([...listed.keys()].sort()).toEqual([...ids, wrong, waiting].sort());
  expect(listed.has(replaced)).toBe(false);
  expect(listed.get(ids[0]!)).toMatchObject({ status: 'AC', source: SOURCE });
  expect(listed.get(ids[0]!)!.verdicts).toHaveLength(1);
  expect(listed.get(wrong)).toMatchObject({ status: 'WA', verdicts: [] });
  expect(listed.get(waiting)).toMatchObject({ status: 'queued', verdicts: [] });
});

it('a pass outside the sample becomes a violation, is recorded, and costs points after Publish', async () => {
  const { labId, outside, inQueue } = await twoPasses();
  const body = { decision: 'violation', evidence, reason: 'Line 1 has no loop.' };
  expect((await decide(ta, outside, body)).status).toBe(200);
  const lab = await opened(labId);
  const changed = lab.submissions.find((item) => item.verdicts[0]?.id === outside)!;
  expect(changed.verdicts[0]).toMatchObject({
    verdict: 'pass',
    queued: false,
    decision: 'violation',
    reviewEvidence: evidence,
    history: [{ reviewerId: SEED.users.ta, previousDecision: null, decision: 'violation' }],
  });

  expect((await decide(ta, inQueue, { decision: 'pass', evidence: [] })).status).toBe(200);
  const published = await call(ta, `/labs/${labId}/publish`, {});
  expect(await published.json()).toMatchObject({ decisions: 2, deductedConstraints: 1 });
  const [row] = await database.db
    .select({ studentId: submissions.studentId })
    .from(submissions)
    .where(eq(submissions.id, changed.submissionId));
  // `submit` without a student creates one who is not a member of the class yet.
  await database.db
    .insert(classMembers)
    .values({ classId: SEED.classes.sorting, userId: row!.studentId })
    .onConflictDoNothing();
  expect(await reviews.result(row!.studentId, labId)).toMatchObject({ mark: 900 });
  expect((await opened(labId)).publishedAt).toEqual(expect.any(String));
});

it('a pass outside the sample does not hold back Publish', async () => {
  const { labId, inQueue } = await twoPasses();
  expect((await decide(ta, inQueue, { decision: 'pass', evidence: [] })).status).toBe(200);
  expect((await call(ta, `/labs/${labId}/publish`, {})).status).toBe(200);
});

it('outside the queue a violation still needs a matching line, and Publish still closes it', async () => {
  const { labId, inQueue, outside } = await twoPasses();
  const noLine = await decide(ta, outside, { decision: 'violation', evidence: [] });
  expect(noLine.status).toBe(422);
  await decide(ta, inQueue, { decision: 'pass', evidence: [] });
  await call(ta, `/labs/${labId}/publish`, {});
  const late = await decide(ta, outside, { decision: 'violation', evidence });
  expect(late.status).toBe(409);
});

it('only a TA of the class opens the lab or changes a verdict', async () => {
  const { labId, outside } = await twoPasses();
  const stranger: Caller = { sub: otherTa, role: 'ta' };
  const admin: Caller = { sub: randomUUID(), role: 'admin' };
  expect((await call(stranger, `/labs/${labId}/reviews`)).status).toBe(404);
  expect((await call(ta, `/labs/${randomUUID()}/reviews`)).status).toBe(404);
  expect((await call(ta, '/labs/not-a-uuid/reviews')).status).toBe(404);
  expect((await call(student, `/labs/${labId}/reviews`)).status).toBe(403);
  expect((await call(admin, `/labs/${labId}/reviews`)).status).toBe(403);
  expect((await decide(stranger, outside, { decision: 'pass', evidence: [] })).status).toBe(404);
});
