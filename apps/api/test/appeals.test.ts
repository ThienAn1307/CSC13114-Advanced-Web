import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { eq, sql } from 'drizzle-orm';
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
const student = { id: SEED.users.student, role: 'student' as const };
const ta = { id: SEED.users.ta, role: 'ta' as const };
const excuse = 'This deduction does not apply to my implementation.';
const decisionReason = 'The confirmed evidence still shows the violation.';
const initialTime = 86_400_000;

type Actor = { id: string; role: 'student' | 'ta' | 'admin' };
function token(actor: Actor): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: actor.id, role: actor.role, exp: Math.floor(Date.now() / 1000) + 600 })}`;
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`;
}
function request(path: string, actor: Actor | null, body?: object) {
  return fetch(`${origin}/v1${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(actor ? { Authorization: `Bearer ${token(actor)}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function fixture(options: { published?: false; decision?: 'pass'; age?: number } = {}) {
  const { labId, constraintIds } = await newLab();
  const submissionId = await submit(labId, (options.age ?? 0) + 1000, student.id);
  const constraintId = constraintIds[0]!;
  const proposalId = randomUUID();
  await database.db.insert(reviewProposals).values({
    id: proposalId,
    submissionId,
    constraintId,
    verdict: 'violation',
    evidence: [],
    decidedBy: 'hard-rule',
    decision: options.decision ?? 'violation',
  });
  if (options.published !== false) {
    await database.db
      .update(labs)
      .set({ publishedAt: new Date(Date.now() - (options.age ?? 0)) })
      .where(eq(labs.id, labId));
  }
  return { labId, proposalId, submissionId, constraintId };
}
async function otherActor(role: 'ta' | 'student') {
  const id = randomUUID();
  await database.db
    .insert(users)
    .values({ id, email: `${id}@example.test`, displayName: 'Other actor', role });
  await database.db.insert(classMembers).values({ classId: SEED.classes.other, userId: id });
  return { id, role };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
const create = (f: Fixture, reason = excuse, actor: Actor | null = student) =>
  request('/appeals', actor, {
    submissionId: f.submissionId,
    constraintId: f.constraintId,
    reason,
  });
const decide = (id: string, decision: 'accepted' | 'rejected', actor: Actor = ta) =>
  request(`/appeals/${id}/decision`, actor, { decision, reason: decisionReason });
const reopen = (id: string, actor: Actor = ta) =>
  request(`/appeals/${id}/reopen`, actor, { reason: 'Reconsider the evidence.' });
async function createId(f: Fixture): Promise<string> {
  const response = await create(f);
  expect(response.status).toBe(201);
  const body = (await response.json()) as { appealId: string; status: string };
  expect(body.status).toBe('pending');
  return body.appealId;
}
async function snapshot(f: Fixture) {
  const proposal = await database.db
    .select()
    .from(reviewProposals)
    .where(eq(reviewProposals.id, f.proposalId));
  const appeals = await database.db.execute(
    sql`select * from appeals where proposal_id = ${f.proposalId}`,
  );
  const events = await database.db.execute(
    sql`select * from review_decision_events where proposal_id = ${f.proposalId} order by revision`,
  );
  const appealEvents = await database.db.execute(
    sql`select e.* from appeal_events e join appeals a on a.id=e.appeal_id where a.proposal_id = ${f.proposalId}`,
  );
  return { proposal, appeals: appeals.rows, events: events.rows, appealEvents: appealEvents.rows };
}
async function unchanged(f: Fixture, call: () => Promise<Response>, status: number, slug: string) {
  const before = await snapshot(f);
  const response = await call();
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toContain('application/problem+json');
  const body = await response.text();
  expect(JSON.parse(body)).toMatchObject({
    status,
    type: `https://leetkob.example/problems/${slug}`,
  });
  expect(await snapshot(f)).toEqual(before);
  return body;
}

beforeAll(async () => {
  app = await createApp({
    config: { jwtSecret: secret, port: 3000 },
    data: new FakeSubmissionData(),
    queue: outboxOnlyQueue,
    appealsDb: database.db,
    reviews: new PostgresReviewQueue(database.db, seeded(1)),
  });
  await listenForFetch(app);
  origin = await app.getUrl();
});
afterAll(async () => {
  await app?.close();
});

describe('Appeals HTTP contract on PostgreSQL', () => {
  it('an ordinary TA review decision after Publish returns 409 and changes nothing', async () => {
    const f = await fixture();
    await unchanged(
      f,
      () =>
        request(`/classes/${SEED.classes.sorting}/reviews/${f.proposalId}/decision`, ta, {
          decision: 'pass',
          evidence: [],
        }),
      409,
      'lab-published',
    );
  });

  it('A1: an appeal before Publish gets 409 lab-not-published and nothing is stored', async () => {
    const f = await fixture({ published: false });
    await unchanged(f, () => create(f), 409, 'lab-not-published');
  });

  it("A2: student 1 appealing student 2's submission gets 404 submission-not-found", async () => {
    const f = await fixture();
    const other = await otherActor('student');
    const refused = await unchanged(f, () => create(f, excuse, other), 404, 'submission-not-found');
    const absent = await unchanged(
      f,
      () => create({ ...f, submissionId: randomUUID() }, excuse, other),
      404,
      'submission-not-found',
    );
    expect(refused).toBe(absent);
  });

  it('A3: an accepted appeal changes the published mark in GET /result', async () => {
    const f = await fixture();
    const get = () => request(`/labs/${f.labId}/result`, student);
    const before = await get();
    expect(before.status).toBe(200);
    expect(await before.json()).toMatchObject({ mark: 900 });
    const id = await createId(f);
    expect((await decide(id, 'accepted')).status).toBe(200);
    const after = await get();
    expect(after.status).toBe(200);
    expect(await after.json()).toMatchObject({
      mark: 1000,
      constraints: [
        {
          constraintId: f.constraintId,
          decision: 'pass',
          deduction: 0,
          appeal: { appealId: id, status: 'accepted', previousMark: 900, newMark: 1000 },
        },
      ],
    });
  });

  it('a rejected appeal shows its reason to the student in GET /result', async () => {
    const f = await fixture();
    const id = await createId(f);
    expect((await decide(id, 'rejected')).status).toBe(200);
    const result = await request(`/labs/${f.labId}/result`, student);
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
      mark: 900,
      constraints: [
        {
          constraintId: f.constraintId,
          appeal: { appealId: id, status: 'rejected', decisionReason },
        },
      ],
    });
    const reopened = await reopen(id);
    expect(reopened.status).toBe(200);
    expect(await reopened.json()).toMatchObject({ status: 'pending' });
    expect((await decide(id, 'accepted')).status).toBe(200);
  });

  it('a TA of another class gets 404 appeal-not-found', async () => {
    const f = await fixture();
    const id = await createId(f);
    const other = await otherActor('ta');
    const denied = await unchanged(f, () => decide(id, 'accepted', other), 404, 'appeal-not-found');
    const absent = await unchanged(
      f,
      () => decide(randomUUID(), 'accepted', other),
      404,
      'appeal-not-found',
    );
    expect(denied).toBe(absent);
    await unchanged(f, () => reopen(id, other), 404, 'appeal-not-found');
  });

  it('a student calling the decision or reopen route gets 403 forbidden-role', async () => {
    const f = await fixture();
    const id = await createId(f);
    await unchanged(
      f,
      () => request(`/appeals/${id}/decision`, student, { decision: 'accepted', reason: excuse }),
      403,
      'forbidden-role',
    );
    await unchanged(
      f,
      () => request(`/appeals/${id}/reopen`, student, { reason: excuse }),
      403,
      'forbidden-role',
    );
  });

  it('a request without a token gets 401', async () => {
    const f = await fixture();
    await unchanged(f, () => create(f, excuse, null), 401, 'unauthenticated');
  });

  it('a blank reason returns 400 validation-failed', async () => {
    const f = await fixture();
    await unchanged(f, () => create(f, '   '), 400, 'validation-failed');
    const id = await createId(f);
    await unchanged(
      f,
      () => request(`/appeals/${id}/decision`, ta, { decision: 'rejected', reason: '  ' }),
      400,
      'validation-failed',
    );
  });

  it('an invalid reason type or Unicode returns 422 without changing the submission', async () => {
    const f = await fixture();
    for (const reason of [
      null,
      47,
      'an embedded ' + String.fromCharCode(0),
      String.fromCharCode(0xd800),
    ]) {
      await unchanged(
        f,
        () =>
          request('/appeals', student, {
            submissionId: f.submissionId,
            constraintId: f.constraintId,
            reason,
          }),
        422,
        'validation-failed',
      );
    }
  });

  it('a passed constraint returns 409 not-a-deduction', async () => {
    const f = await fixture({ decision: 'pass' });
    await unchanged(f, () => create(f), 409, 'not-a-deduction');
  });

  it('a repeat request returns 409 appeal-exists', async () => {
    const f = await fixture();
    await createId(f);
    await unchanged(f, () => create(f), 409, 'appeal-exists');
  });

  it('an older Publish returns 409 appeal-window-closed', async () => {
    const f = await fixture({ age: 8 * initialTime });
    await unchanged(f, () => create(f), 409, 'appeal-window-closed');
  });

  it('a second decision returns 409 appeal-decided', async () => {
    const f = await fixture();
    const id = await createId(f);
    expect((await decide(id, 'rejected')).status).toBe(200);
    await unchanged(f, () => decide(id, 'accepted'), 409, 'appeal-decided');
  });

  it('opening a pending appeal again returns 409 appeal-not-rejected', async () => {
    const f = await fixture();
    const id = await createId(f);
    await unchanged(f, () => reopen(id), 409, 'appeal-not-rejected');
  });

  it('lists pending appeals first and scopes the queue to a TA of the class', async () => {
    const older = await fixture();
    const olderId = await createId(older);
    expect((await decide(olderId, 'rejected')).status).toBe(200);
    const pending = await fixture();
    const pendingId = await createId(pending);
    const path = `/classes/${SEED.classes.sorting}/appeals`;
    const list = await request(path, ta);
    expect(list.status).toBe(200);
    const { appeals } = (await list.json()) as {
      appeals: { appealId: string; studentName: string }[];
    };
    const mine = appeals.filter(({ appealId }) => [pendingId, olderId].includes(appealId));
    expect(mine.map(({ appealId }) => appealId)).toEqual([pendingId, olderId]);
    expect(mine[0]?.studentName).toBeTruthy();
    const outsider = await otherActor('ta');
    await unchanged(pending, () => request(path, outsider), 404, 'class-not-found');
  });

  it('the queue names the TA behind each decision, and a student cannot read it', async () => {
    const example = await fixture();
    const appealId = await createId(example);
    expect((await decide(appealId, 'rejected')).status).toBe(200);
    const path = `/classes/${SEED.classes.sorting}/appeals`;
    const { appeals } = (await (await request(path, ta)).json()) as {
      appeals: { appealId: string; history: { action: string; taName: string }[] }[];
    };
    expect(appeals.find((row) => row.appealId === appealId)?.history).toMatchObject([
      { action: 'rejected', taName: 'TA' },
    ]);
    await unchanged(example, () => request(path, student), 403, 'forbidden-role');
  });
});
