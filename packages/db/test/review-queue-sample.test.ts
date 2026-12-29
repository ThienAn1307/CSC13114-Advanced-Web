import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { describe, expect, it, beforeAll } from 'vitest';
import { PostgresReviewQueue } from '../src/review-queue.js';
import { reviewProposals } from '../src/schema.js';
import { SEED } from '../src/seed.js';
import {
  SOURCE,
  database,
  newLab,
  seeded,
  submit,
  useTestDatabase,
} from './review-sample-helpers.js';

const TA = { id: SEED.users.ta, role: 'ta' as const };

useTestDatabase();

describe('review queue', () => {
  const evidence = [{ line: 1, text: SOURCE }];
  let labId: string;
  let students: string[];
  let reviews: PostgresReviewQueue;
  let violationId: string;
  let unsureId: string;

  beforeAll(async () => {
    const lab = await newLab(3);
    labId = lab.labId;
    reviews = new PostgresReviewQueue(database.db, seeded(11));
    students = [];
    for (let i = 0; i < 10; i++) {
      const submissionId = await submit(labId);
      const proposals = [
        {
          constraintId: lab.constraintIds[0]!,
          verdict: 'pass' as const,
          evidence: [],
          decidedBy: 'model' as const,
        },
        ...(i === 0
          ? [
              {
                constraintId: lab.constraintIds[1]!,
                verdict: 'violation' as const,
                evidence,
                decidedBy: 'model' as const,
              },
              {
                constraintId: lab.constraintIds[2]!,
                verdict: 'unsure' as const,
                evidence: [],
                decidedBy: 'model' as const,
                unsureCause: 'low-confidence',
              },
            ]
          : []),
      ];
      await reviews.storeProposals(submissionId, proposals);
      students.push(submissionId);
    }
    const stored = await database.db
      .select()
      .from(reviewProposals)
      .where(inArray(reviewProposals.submissionId, students));
    violationId = stored.find((row) => row.verdict === 'violation')!.id;
    unsureId = stored.find((row) => row.verdict === 'unsure')!.id;
  });

  async function listed() {
    return (await reviews.list(TA, SEED.classes.sorting))!.filter((row) => row.labId === labId);
  }

  it('storeProposals marks ceil(10%) of the latest passes as sampled, inside the same call', async () => {
    const stored = await database.db
      .select()
      .from(reviewProposals)
      .where(inArray(reviewProposals.submissionId, students));
    const passRows = stored.filter((row) => row.verdict === 'pass');
    expect(passRows).toHaveLength(10);
    expect(passRows.filter((row) => row.sampled)).toHaveLength(1);
  });

  it('lists every violation, every unsure and only the sampled passes', async () => {
    const rows = await listed();
    const sampledPass = rows.filter((row) => row.verdict === 'pass');
    expect(sampledPass).toHaveLength(1);
    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining([violationId, unsureId]));
    expect(rows).toHaveLength(3);
  });

  it('does not list an unsampled pass', async () => {
    const stored = await database.db
      .select()
      .from(reviewProposals)
      .where(inArray(reviewProposals.submissionId, students));
    const unsampled = stored
      .filter((row) => row.verdict === 'pass' && !row.sampled)
      .map((row) => row.id);
    expect(unsampled).toHaveLength(9);
    const listedIds = (await listed()).map((row) => row.id);
    for (const id of unsampled) expect(listedIds).not.toContain(id);
  });

  // Theo FAQ-10: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10
  it('decides an unsampled pass, which stays out of the queue; an unknown proposal is refused', async () => {
    const stored = await database.db
      .select()
      .from(reviewProposals)
      .where(inArray(reviewProposals.submissionId, students));
    const unsampled = stored.find((row) => row.verdict === 'pass' && !row.sampled)!;
    expect(await reviews.decide(TA, SEED.classes.sorting, randomUUID(), 'pass', [])).toBe(
      'unavailable',
    );
    expect(await reviews.decide(TA, SEED.classes.sorting, unsampled.id, 'pass', [])).toEqual({
      decision: 'pass',
    });
    const [after] = await database.db
      .select()
      .from(reviewProposals)
      .where(eq(reviewProposals.id, unsampled.id));
    expect(after).toMatchObject({ decision: 'pass', revision: 1, sampled: false });
    expect((await listed()).map((row) => row.id)).not.toContain(unsampled.id);
  });

  it('still decides a sampled pass and a violation', async () => {
    const [sampledPass] = (await listed()).filter((row) => row.verdict === 'pass');
    expect(await reviews.decide(TA, SEED.classes.sorting, sampledPass!.id, 'pass', [])).toEqual({
      decision: 'pass',
    });
    expect(
      await reviews.decide(TA, SEED.classes.sorting, violationId, 'violation', evidence),
    ).toEqual({ decision: 'violation' });
  });
});
