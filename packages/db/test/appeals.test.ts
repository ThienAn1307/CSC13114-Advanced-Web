import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { decideAppeal, fileAppeal, listAppeals, reopenAppeal } from '../src/appeals.js';
import {
  appealEvents,
  appeals,
  classMembers,
  labConstraints,
  labs,
  reviewDecisionEvents,
  reviewProposals,
  submissions,
  users,
} from '../src/schema.js';
import { SEED } from '../src/seed.js';
import { database, newLab, submit, useTestDatabase } from './review-sample-helpers.js';

useTestDatabase();
const { student: studentId, ta: taId }: { student: string; ta: string } = SEED.users;
const classId = SEED.classes.sorting;
const publishedAt = new Date('2026-12-10T03:00:00Z');
const now = new Date('2026-12-11T04:00:00Z');
const reason = 'I used my own sorting function.';
const accept = {
  taId,
  decision: 'accepted' as const,
  reason: 'Verified the function definition.',
  now,
};
const reject = { taId, decision: 'rejected' as const, reason: 'The call is still present.', now };

async function example(
  options: { published?: boolean; pass?: boolean; stale?: boolean; pair?: boolean } = {},
) {
  const { labId, constraintIds } = await newLab(options.pair ? 2 : 1);
  const submissionId = await submit(labId, 1000, studentId);
  const beforePublish = async (id: string, offset: number) => {
    await database.db
      .update(submissions)
      .set({ receivedAt: new Date(publishedAt.getTime() - offset) })
      .where(eq(submissions.id, id));
  };
  await beforePublish(submissionId, 2_000);
  if (options.stale) await beforePublish(await submit(labId, 0, studentId), 1_000);
  await database.db
    .update(labConstraints)
    .set({ deductionHundredths: options.pair ? 600 : 50 })
    .where(eq(labConstraints.labId, labId));
  const violations = constraintIds.map((constraintId) => ({
    id: randomUUID(),
    submissionId,
    constraintId,
    verdict: 'violation' as const,
    evidence: [],
    decidedBy: 'model' as const,
    decision: options.pass ? ('pass' as const) : ('violation' as const),
    revision: 1,
    reviewEvidence: [{ line: 1, text: 'int main() {}' }],
  }));
  await database.db.insert(reviewProposals).values(violations);
  if (options.published !== false)
    await database.db.update(labs).set({ publishedAt }).where(eq(labs.id, labId));
  return {
    labId,
    proposalId: violations[0]!.id,
    constraintIds,
    input: { submissionId, studentId, constraintId: constraintIds[0]!, reason, now },
  };
}

async function filed() {
  const fixture = await example();
  const result = await fileAppeal(database.db, fixture.input);
  if (result.kind !== 'ok') throw new Error(result.kind);
  return { ...fixture, appealId: result.appeal.appealId };
}

const proposalEvents = (id: string) =>
  database.db.select().from(reviewDecisionEvents).where(eq(reviewDecisionEvents.proposalId, id));
const appealHistory = (id: string) =>
  database.db
    .select()
    .from(appealEvents)
    .where(eq(appealEvents.appealId, id))
    .orderBy(appealEvents.id);

async function refused(fixture: Awaited<ReturnType<typeof example>>, kind: string) {
  expect(await fileAppeal(database.db, fixture.input)).toEqual({ kind });
  expect(
    await database.db.select().from(appeals).where(eq(appeals.proposalId, fixture.proposalId)),
  ).toHaveLength(0);
  expect(await proposalEvents(fixture.proposalId)).toHaveLength(0);
}
it('refuses an appeal before the lab is published', async () => {
  await refused(await example({ published: false }), 'lab-not-published');
});
it("refuses an appeal on another student's submission as submission-not-found", async () => {
  const f = await example({ published: false });
  await refused(
    { ...f, input: { ...f.input, studentId: SEED.users.classmate } },
    'submission-not-found',
  );
});
it('refuses an appeal on a constraint that was not deducted', async () => {
  await refused(await example({ pass: true }), 'not-a-deduction');
});
it('refuses a deduction on an older submission of the same student', async () => {
  await refused(await example({ stale: true }), 'not-a-deduction');
});
it('refuses a second appeal on the same deduction', async () => {
  const f = await example();
  const outcomes = await Promise.all([
    fileAppeal(database.db, f.input),
    fileAppeal(database.db, f.input),
  ]);
  expect(outcomes.map((x) => x.kind).sort()).toEqual(['appeal-exists', 'ok']);
  expect(await fileAppeal(database.db, { ...f.input, now: new Date('2027-01-01') })).toEqual({
    kind: 'appeal-exists',
  });
  expect(
    await database.db.select().from(appeals).where(eq(appeals.proposalId, f.proposalId)),
  ).toHaveLength(1);
});
it('refuses an appeal 7 days after Publish', async () => {
  const f = await example();
  const boundary = publishedAt.getTime() + 7 * 86400000;
  await refused({ ...f, input: { ...f.input, now: new Date(boundary) } }, 'appeal-window-closed');
  expect((await fileAppeal(database.db, { ...f.input, now: new Date(boundary - 1) })).kind).toBe(
    'ok',
  );
});
it('accepting changes the decision to pass and records who, when and why', async () => {
  const { proposalId, appealId } = await filed();
  const result = await decideAppeal(database.db, { appealId, ...accept });
  expect(result).toEqual({
    kind: 'ok',
    appeal: {
      appealId,
      status: 'accepted',
      reason,
      decisionReason: accept.reason,
      previousMark: 950,
      newMark: 1000,
    },
  });
  expect(await proposalEvents(proposalId)).toMatchObject([
    {
      reviewerId: taId,
      recordedAt: now,
      reason: accept.reason,
      previousDecision: 'violation',
      decision: 'pass',
      revision: 2,
    },
  ]);
  expect(
    await database.db.select().from(reviewProposals).where(eq(reviewProposals.id, proposalId)),
  ).toMatchObject([{ decision: 'pass', revision: 2 }]);
  expect(await reopenAppeal(database.db, { appealId, taId, reason })).toEqual({
    kind: 'appeal-not-rejected',
  });
  expect(await appealHistory(appealId)).toHaveLength(1);
});
it('rejecting keeps the decision and records the reason the student will see', async () => {
  const { proposalId, appealId } = await filed();
  expect(await decideAppeal(database.db, { appealId, ...reject })).toMatchObject({
    kind: 'ok',
    appeal: { status: 'rejected', decisionReason: reject.reason },
  });
  expect(
    await database.db.select().from(reviewProposals).where(eq(reviewProposals.id, proposalId)),
  ).toMatchObject([{ decision: 'violation', revision: 1 }]);
  expect(await proposalEvents(proposalId)).toHaveLength(0);
});
it('a TA reopens a rejected appeal and can then accept it; both decisions stay in the history', async () => {
  const { appealId } = await filed();
  await decideAppeal(database.db, { appealId, ...reject });
  const reconsider = 'A new explanation changed my assessment.';
  expect(
    await reopenAppeal(database.db, { appealId, taId, reason: reconsider, now }),
  ).toMatchObject({ kind: 'ok', appeal: { status: 'pending', decisionReason: null } });
  await decideAppeal(database.db, { appealId, ...accept });
  expect(await appealHistory(appealId)).toMatchObject([
    { action: 'rejected', reason: reject.reason, taId },
    { action: 'reopened', reason: reconsider, taId },
    { action: 'accepted', reason: accept.reason, taId, previousMark: 950, newMark: 1000 },
  ]);
});
it('two TAs deciding the same appeal at once: one wins, the other gets appeal-decided', async () => {
  const { appealId, proposalId } = await filed();
  const second = randomUUID();
  await database.db
    .insert(users)
    .values({ id: second, role: 'ta', displayName: 'TA 2', email: second + '@example.test' });
  await database.db.insert(classMembers).values({ classId, userId: second });
  const count = (await proposalEvents(proposalId)).length;
  const outcomes = await Promise.all(
    [taId, second].map((actor) =>
      database.db.transaction(async (tx) => {
        const pid = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        return {
          pid: pid.rows[0]!.pid,
          result: await decideAppeal(tx, { ...accept, appealId, taId: actor }),
        };
      }),
    ),
  );
  expect(new Set(outcomes.map((x) => x.pid)).size).toBe(2);
  expect(outcomes.map((x) => x.result.kind).sort()).toEqual(['appeal-decided', 'ok']);
  expect(await proposalEvents(proposalId)).toHaveLength(count + 1);
  expect(await appealHistory(appealId)).toHaveLength(1);
});
it('serializes two corrections of the same mark and respects the zero floor', async () => {
  const { input, constraintIds } = await example({ pair: true });
  const ids = await Promise.all(
    constraintIds.map(async (constraintId) => {
      const result = await fileAppeal(database.db, { ...input, constraintId });
      if (result.kind !== 'ok') throw new Error(result.kind);
      return result.appeal.appealId;
    }),
  );
  const changes = await Promise.all(
    ids.map(async (appealId) => {
      const result = await decideAppeal(database.db, { appealId, ...accept });
      if (result.kind !== 'ok') throw new Error(result.kind);
      return [result.appeal.previousMark, result.appeal.newMark];
    }),
  );
  expect(changes).toEqual(
    expect.arrayContaining([
      [0, 400],
      [400, 1000],
    ]),
  );
});
it('lists pending first for class TAs only and rejects other actors without a write', async () => {
  const a = await filed();
  const b = await filed();
  await decideAppeal(database.db, { appealId: a.appealId, ...reject });
  const list = await listAppeals(database.db, { classId, taId });
  if (list.kind !== 'ok') throw new Error(list.kind);
  expect(list.appeals.filter((x) => [a.appealId, b.appealId].includes(x.appealId))).toMatchObject([
    {
      appealId: b.appealId,
      studentName: 'Student A',
      constraintText: 'Constraint 0',
      deduction: 50,
      evidence: [{ line: 1, text: 'int main() {}' }],
    },
    { appealId: a.appealId, decisionReason: reject.reason },
  ]);
  expect(await listAppeals(database.db, { classId, taId: studentId })).toEqual({
    kind: 'class-not-found',
  });
  expect(
    await reopenAppeal(database.db, { appealId: a.appealId, taId: studentId, reason }),
  ).toEqual({ kind: 'appeal-not-found' });
  expect(await appealHistory(a.appealId)).toHaveLength(1);
});
it('the TA list keeps who decided, when and why, also after a reopen', async () => {
  const { appealId } = await filed();
  const untouched = await filed();
  const second = randomUUID();
  await database.db
    .insert(users)
    .values({ id: second, role: 'ta', displayName: 'TA 2', email: second + '@example.test' });
  await database.db.insert(classMembers).values({ classId, userId: second });
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  await decideAppeal(database.db, { ...reject, appealId, now: at(0) });
  await reopenAppeal(database.db, { appealId, taId: second, reason: 'Look again.', now: at(1) });
  await decideAppeal(database.db, { ...accept, appealId, taId: second, now: at(2) });
  const list = await listAppeals(database.db, { classId, taId });
  if (list.kind !== 'ok') throw new Error(list.kind);
  const history = (id: string) => list.appeals.find((x) => x.appealId === id)?.history;
  expect(history(appealId)).toEqual([
    { action: 'rejected', taName: 'TA', reason: reject.reason, recordedAt: at(0).toISOString() },
    { action: 'reopened', taName: 'TA 2', reason: 'Look again.', recordedAt: at(1).toISOString() },
    { action: 'accepted', taName: 'TA 2', reason: accept.reason, recordedAt: at(2).toISOString() },
  ]);
  expect(history(untouched.appealId)).toEqual([]);
});
