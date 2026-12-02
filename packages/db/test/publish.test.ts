import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { publishLab } from '../src/publish.js';
import type { ReviewPrincipal } from '../src/review-queue.js';
import {
  checkJobs,
  classMembers,
  labs,
  reviewProposals,
  submissions,
  users,
} from '../src/schema.js';
import { SEED } from '../src/seed.js';
import { database, newLab, seeded, submit, useTestDatabase } from './review-sample-helpers.js';

useTestDatabase();

const ta: ReviewPrincipal = { id: SEED.users.ta, role: 'ta' };
const publish = (labId: string, principal = ta, rng = seeded(1)) =>
  publishLab(database.db, { principal, labId }, rng);

type Proposal = Partial<typeof reviewProposals.$inferInsert>;
/** One student with one latest submission and one proposal on the lab's first constraint. */
async function student(lab: { labId: string; constraintIds: string[] }, proposal?: Proposal) {
  const submissionId = await submit(lab.labId);
  if (!proposal) return submissionId;
  const id = randomUUID();
  await database.db.insert(reviewProposals).values({
    id,
    submissionId,
    constraintId: lab.constraintIds[0]!,
    verdict: 'pass',
    evidence: [],
    decidedBy: 'model',
    ...proposal,
  });
  return { submissionId, id };
}
const publishedAt = async (labId: string) =>
  (await database.db.select().from(labs).where(eq(labs.id, labId)))[0]!.publishedAt;
const none = { unreviewed: 0, pipeline: 0, judgeFailed: 0, sampleAdded: false };

describe('publishLab: who may publish', () => {
  it('answers not-found for a TA of another class and writes nothing', async () => {
    const lab = await newLab();
    await student(lab, { verdict: 'violation' });
    const other = { id: randomUUID(), role: 'ta' as const };
    await database.db
      .insert(users)
      .values({ id: other.id, email: `${other.id}@x.test`, displayName: 'TA 2', role: 'ta' });
    await database.db
      .insert(classMembers)
      .values({ classId: SEED.classes.other, userId: other.id });
    expect(await publish(lab.labId, other)).toEqual({ kind: 'not-found' });
    expect(await publishedAt(lab.labId)).toBeNull();
  });

  it('answers not-found for an unknown lab and for a student principal', async () => {
    expect(await publish(randomUUID())).toEqual({ kind: 'not-found' });
    const lab = await newLab();
    const asStudent = { id: SEED.users.student, role: 'student' as const };
    expect(await publish(lab.labId, asStudent)).toEqual({ kind: 'not-found' });
  });
});

describe('publishLab: pending work blocks', () => {
  const pending = (over: Partial<typeof none>) => ({ ...none, ...over });
  const setSubmission = (id: string, values: Partial<typeof submissions.$inferInsert>) =>
    database.db.update(submissions).set(values).where(eq(submissions.id, id));
  const job = async (id: string, status: 'queued' | 'checking') =>
    database.db.insert(checkJobs).values({
      submissionId: id,
      status,
      ...(status === 'checking' ? { leaseUntil: new Date(Date.now() + 60_000) } : {}),
    });
  type Lab = Awaited<ReturnType<typeof newLab>>;
  const cases: [string, (lab: Lab) => Promise<unknown>, Partial<typeof none>][] = [
    ['a violation has no decision', (l) => student(l, { verdict: 'violation' }), { unreviewed: 1 }],
    [
      'an unsure (cost-cap) has no decision',
      (l) => student(l, { verdict: 'unsure', unsureCause: 'cost-cap' }),
      { unreviewed: 1 },
    ],
    [
      'an unsure (model-error) has no decision',
      (l) => student(l, { verdict: 'unsure', unsureCause: 'model-error' }),
      { unreviewed: 1 },
    ],
    ['a sampled pass has no decision', (l) => student(l, { sampled: true }), { unreviewed: 1 }],
    [
      'a latest submission is queued',
      async (l) => setSubmission(await submit(l.labId), { status: 'queued' }),
      { pipeline: 1 },
    ],
    [
      'a latest submission is judging',
      async (l) =>
        setSubmission(await submit(l.labId), {
          status: 'judging',
          leaseUntil: new Date(Date.now() + 60_000),
        }),
      { pipeline: 1 },
    ],
    [
      'a check job is queued',
      async (l) => job((await student(l)) as string, 'queued'),
      { pipeline: 1 },
    ],
    [
      'a check job is checking',
      async (l) => job((await student(l)) as string, 'checking'),
      { pipeline: 1 },
    ],
  ];
  it.each(cases)('answers blocked when %s', async (_name, arrange, expected) => {
    const lab = await newLab();
    await arrange(lab);
    expect(await publish(lab.labId)).toEqual({ kind: 'blocked', pending: pending(expected) });
    expect(await publishedAt(lab.labId)).toBeNull();
  });

  it('does not block on an unsampled pass with no decision', async () => {
    const lab = await newLab();
    await student(lab, { sampled: true, decision: 'pass' });
    await student(lab, { sampled: true, decision: 'pass' });
    for (let i = 0; i < 9; i++) await student(lab, {});
    // 11 passes: the sample is 2, both already drawn and decided; the other 9 are not the TA's.
    expect(await publish(lab.labId)).toMatchObject({ kind: 'published', decisions: 2 });
  });

  it('counts a failed judge in judgeFailed without blocking on it', async () => {
    const lab = await newLab();
    await setSubmission(await submit(lab.labId), { status: 'failed', failureCause: 'crash' });
    const open = (await student(lab, { verdict: 'violation' })) as { id: string };
    expect(await publish(lab.labId)).toEqual({
      kind: 'blocked',
      pending: pending({ unreviewed: 1, judgeFailed: 1 }),
    });
    await database.db
      .update(reviewProposals)
      .set({ decision: 'violation' })
      .where(eq(reviewProposals.id, open.id));
    expect(await publish(lab.labId)).toMatchObject({ kind: 'published', decisions: 1 });
  });
});

describe('publishLab: the sample of passes', () => {
  async function tenPasses() {
    const lab = await newLab();
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push(((await student(lab, {})) as { id: string }).id);
    return { lab, ids: ids.sort() };
  }

  it('needs exactly ceil(10%) of the passes reviewed, drawn by the seeded rng', async () => {
    const { lab, ids } = await tenPasses();
    expect(await publish(lab.labId)).toEqual({
      kind: 'blocked',
      pending: { ...none, unreviewed: 1, sampleAdded: true },
    });
    const drawn = (await database.db.select().from(reviewProposals)).filter(
      (row) => row.sampled && ids.includes(row.id),
    );
    expect(drawn.map((row) => row.id)).toEqual([ids[Math.floor(seeded(1)() * 10)]]);
    await database.db
      .update(reviewProposals)
      .set({ decision: 'pass' })
      .where(eq(reviewProposals.id, drawn[0]!.id));
    expect(await publish(lab.labId)).toMatchObject({ kind: 'published', decisions: 1 });
  });

  it('says sampleAdded once: the next blocked call keeps the sample and reports false', async () => {
    const { lab } = await tenPasses();
    const first = await publish(lab.labId);
    const second = await publish(lab.labId, ta, seeded(99));
    expect(first).toMatchObject({ kind: 'blocked', pending: { sampleAdded: true } });
    expect(second).toEqual({ kind: 'blocked', pending: { ...none, unreviewed: 1 } });
  });
});

describe('publishLab: success', () => {
  it('sets published_at and counts only the TA decisions, each violation once', async () => {
    const lab = await newLab();
    await student(lab, { verdict: 'violation', decision: 'violation' });
    await student(lab, { sampled: true, decision: 'pass' });
    const result = await publish(lab.labId);
    expect(result).toMatchObject({
      kind: 'published',
      labId: lab.labId,
      decisions: 2,
      deductedConstraints: 1,
    });
    if (result.kind !== 'published') throw new Error('not published');
    expect(await publishedAt(lab.labId)).toEqual(result.publishedAt);
  });

  it('does not count a violation the TA decided as pass', async () => {
    const lab = await newLab();
    await student(lab, { verdict: 'violation', decision: 'pass' });
    expect(await publish(lab.labId)).toMatchObject({ decisions: 1, deductedConstraints: 0 });
  });

  it('is idempotent: a second call returns the first publishedAt and writes nothing', async () => {
    const lab = await newLab();
    await student(lab, { verdict: 'violation', decision: 'violation' });
    const first = await publish(lab.labId);
    expect(first.kind).toBe('published');
    const late = (await student(lab, {})) as { id: string };
    const second = await publish(lab.labId, ta, seeded(5));
    expect(second).toEqual(first);
    const [row] = await database.db
      .select()
      .from(reviewProposals)
      .where(eq(reviewProposals.id, late.id));
    expect(row!.sampled).toBe(false);
  });

  it('lets two simultaneous calls publish once, both with the same publishedAt', async () => {
    for (let round = 0; round < 5; round++) {
      const lab = await newLab();
      await student(lab, { verdict: 'violation', decision: 'violation' });
      const [a, b] = await Promise.all([publish(lab.labId), publish(lab.labId)]);
      const stored = await publishedAt(lab.labId);
      expect(a.kind === 'published' && b.kind === 'published').toBe(true);
      expect([a, b].map((r) => (r.kind === 'published' ? r.publishedAt : null))).toEqual([
        stored,
        stored,
      ]);
    }
  });
});
