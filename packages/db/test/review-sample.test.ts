import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ensureSample } from '../src/review-sample.js';
import { labs, reviewProposals, users } from '../src/schema.js';
import { database, newLab, seeded, submit, useTestDatabase } from './review-sample-helpers.js';

useTestDatabase();

async function addProposal(submissionId: string, constraintId: string, verdict = 'pass') {
  const id = randomUUID();
  await database.db.insert(reviewProposals).values({
    id,
    submissionId,
    constraintId,
    verdict: verdict as 'pass',
    evidence: [],
    decidedBy: 'model',
    unsureCause: verdict === 'unsure' ? 'low-confidence' : null,
  });
  return id;
}

/** `count` students, each with one latest submission holding one pass. Returns the proposal ids. */
async function passes(labId: string, constraintId: string, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push(await addProposal(await submit(labId), constraintId));
  return ids;
}

/** What the publish route will do: lock the lab row, then ensureSample in the same transaction. */
function sample(labId: string, random: () => number) {
  return database.db.transaction(async (tx) => {
    await tx.select({ id: labs.id }).from(labs).where(eq(labs.id, labId)).for('update');
    return ensureSample(tx, labId, random);
  });
}

async function sampledAmong(ids: string[]): Promise<string[]> {
  const rows = await database.db
    .select({ id: reviewProposals.id, sampled: reviewProposals.sampled })
    .from(reviewProposals)
    .where(inArray(reviewProposals.id, ids));
  return rows
    .filter((row) => row.sampled)
    .map((row) => row.id)
    .sort();
}

async function clearSample(ids: string[]) {
  await database.db
    .update(reviewProposals)
    .set({ sampled: false })
    .where(inArray(reviewProposals.id, ids));
}

describe('ensureSample', () => {
  it('gives the same sampled ids for the same seed and a different set for another seed', async () => {
    const { labId, constraintIds } = await newLab();
    const ids = await passes(labId, constraintIds[0]!, 100);
    await sample(labId, seeded(1));
    const first = await sampledAmong(ids);
    await clearSample(ids);
    await sample(labId, seeded(1));
    const again = await sampledAmong(ids);
    await clearSample(ids);
    await sample(labId, seeded(2));
    const other = await sampledAmong(ids);
    expect(first).toHaveLength(10);
    expect(again).toEqual(first);
    expect(other).toHaveLength(10);
    expect(other).not.toEqual(first);
  });

  it.each([
    [0, 0],
    [1, 1],
    [10, 1],
    [11, 2],
    [30, 3],
  ])('with %i passes it samples %i, a tenth rounded up', async (count, expected) => {
    const { labId, constraintIds } = await newLab();
    const ids = await passes(labId, constraintIds[0]!, count);
    const result = await sample(labId, seeded(7));
    expect(result).toEqual({ added: expected, target: expected, sampled: expected });
    expect(await sampledAmong(ids)).toHaveLength(expected);
  });

  it('counts every pass row of one submission once', async () => {
    const { labId, constraintIds } = await newLab(11);
    const submissionId = await submit(labId);
    const ids = [];
    for (const constraintId of constraintIds)
      ids.push(await addProposal(submissionId, constraintId));
    expect((await sample(labId, seeded(3))).target).toBe(2);
    expect(await sampledAmong(ids)).toHaveLength(2);
  });

  it('adds nothing the second time, and a later pass tops up only to the new target', async () => {
    const { labId, constraintIds } = await newLab();
    const ids = await passes(labId, constraintIds[0]!, 10);
    await sample(labId, seeded(5));
    const firstPick = await sampledAmong(ids);
    expect(await sample(labId, seeded(6))).toEqual({ added: 0, target: 1, sampled: 1 });
    expect(await sampledAmong(ids)).toEqual(firstPick);

    ids.push(...(await passes(labId, constraintIds[0]!, 1)));
    expect(await sample(labId, seeded(8))).toEqual({ added: 1, target: 2, sampled: 2 });
    expect(await sampledAmong(ids)).toEqual(expect.arrayContaining(firstPick));
    expect(await sampledAmong(ids)).toHaveLength(2);
  });

  it('ignores the flag on a superseded submission and can draw the latest submission pass', async () => {
    const { labId, constraintIds } = await newLab();
    const student = randomUUID();
    await database.db.insert(users).values({
      id: student,
      email: `${student}@example.test`,
      displayName: 'Student',
      role: 'student',
    });
    const oldPass = await addProposal(await submit(labId, 5000, student), constraintIds[0]!);
    const latestPass = await addProposal(await submit(labId, 0, student), constraintIds[0]!);
    await database.db
      .update(reviewProposals)
      .set({ sampled: true })
      .where(eq(reviewProposals.id, oldPass));
    expect(await sample(labId, seeded(1))).toEqual({ added: 1, target: 1, sampled: 1 });
    expect(await sampledAmong([latestPass])).toEqual([latestPass]);
  });

  it('counts only the latest submission of each student in N', async () => {
    const { labId, constraintIds } = await newLab();
    const student = randomUUID();
    await database.db.insert(users).values({
      id: student,
      email: `${student}@example.test`,
      displayName: 'Student',
      role: 'student',
    });
    await passes(labId, constraintIds[0]!, 9);
    await addProposal(await submit(labId, 5000, student), constraintIds[0]!);
    await addProposal(await submit(labId, 0, student), constraintIds[0]!);
    // 10 latest passes plus one superseded pass: 10 gives a target of 1, 11 would give 2.
    expect((await sample(labId, seeded(1))).target).toBe(1);
  });

  it('never marks a violation or an unsure verdict as sampled', async () => {
    const { labId, constraintIds } = await newLab(3);
    const [pass, violation, unsure] = constraintIds as [string, string, string];
    const submissionId = await submit(labId);
    const rows = [
      await addProposal(submissionId, pass),
      await addProposal(submissionId, violation, 'violation'),
      await addProposal(submissionId, unsure, 'unsure'),
    ];
    expect(await sample(labId, seeded(1))).toEqual({ added: 1, target: 1, sampled: 1 });
    expect(await sampledAmong(rows)).toEqual([rows[0]]);
  });
});
