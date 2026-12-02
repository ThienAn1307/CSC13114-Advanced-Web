import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { reviewProposals, submissions } from './schema.js';
import type { Database } from './submission-data.js';

/** True for the latest submission of its (lab, student): no newer one by `(received_at, id)`. */
export const isLatestSubmission = sql`not exists (
  select 1 from submissions newer
  where newer.lab_id = ${submissions.labId} and newer.student_id = ${submissions.studentId}
    and (newer.received_at, newer.id) > (${submissions.receivedAt}, ${submissions.id})
)`;

/**
 * Draws the TA's sample of passes (D18): ceil(10%) of the `pass` proposals that belong to the
 * latest submission of their student. One proposal row is one pass. A drawn row stays drawn, and
 * a flag on a superseded submission is never counted. Calling it again adds only what is missing.
 *
 * The caller must hold the lab row `FOR UPDATE` in the transaction `tx`; without the lock two
 * callers could both count the same gap and draw twice.
 * `rng` returns a float in [0, 1) like Math.random; a fixed seed gives a fixed draw.
 */
export async function ensureSample(
  tx: Database,
  labId: string,
  rng: () => number,
): Promise<{ added: number; target: number; sampled: number }> {
  const passes = await tx
    .select({ id: reviewProposals.id, sampled: reviewProposals.sampled })
    .from(reviewProposals)
    .innerJoin(submissions, eq(reviewProposals.submissionId, submissions.id))
    .where(
      and(eq(submissions.labId, labId), eq(reviewProposals.verdict, 'pass'), isLatestSubmission),
    )
    .orderBy(asc(reviewProposals.id));
  // Integer arithmetic: 0.1 * 30 is 3.0000000000000004 in floats, and ceil would give 4.
  const target = Math.ceil(passes.length / 10);
  const already = passes.filter((row) => row.sampled).length;
  const candidates = passes.filter((row) => !row.sampled).map((row) => row.id);
  const missing = Math.max(0, target - already);
  // Partial Fisher-Yates: after step i, candidates[i] is a uniform pick from the rest.
  for (let i = 0; i < missing; i++) {
    const j = i + Math.floor(rng() * (candidates.length - i));
    [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
  }
  const drawn = candidates.slice(0, missing);
  if (drawn.length > 0) {
    await tx
      .update(reviewProposals)
      .set({ sampled: true })
      .where(inArray(reviewProposals.id, drawn));
  }
  return { added: drawn.length, target, sampled: already + drawn.length };
}
