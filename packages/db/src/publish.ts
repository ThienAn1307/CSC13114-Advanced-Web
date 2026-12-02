import { and, eq, sql } from 'drizzle-orm';
import { awaitsReview } from './review-queue.js';
import type { ReviewPrincipal } from './review-queue.js';
import { ensureSample, isLatestSubmission } from './review-sample.js';
import { checkJobs, classMembers, labs, reviewProposals, submissions } from './schema.js';
import type { Database } from './submission-data.js';

export interface PublishPending {
  unreviewed: number;
  pipeline: number;
  judgeFailed: number;
  sampleAdded: boolean;
}
export type PublishResult =
  | { kind: 'not-found' }
  | { kind: 'blocked'; pending: PublishPending }
  | {
      kind: 'published';
      labId: string;
      publishedAt: Date;
      decisions: number;
      deductedConstraints: number;
    };

/**
 * Publishes a lab for a TA of its class (PA#4, post-lab-publish.md). One transaction, and the lab
 * row is locked `FOR UPDATE` first, so two calls take turns and the second sees the first's result.
 * A blocked call may keep the sample `ensureSample` drew; it writes nothing else.
 * `check_jobs` is read without a lock: a check job's complete() locks its own row first and the
 * lab row second, so locking it here, after the lab row, could deadlock.
 */
export async function publishLab(
  db: Database,
  input: { principal: ReviewPrincipal; labId: string },
  rng: () => number,
): Promise<PublishResult> {
  const { principal, labId } = input;
  if (principal.role !== 'ta') return { kind: 'not-found' };
  return db.transaction(async (tx) => {
    const [lab] = await tx
      .select({ id: labs.id, publishedAt: labs.publishedAt })
      .from(labs)
      .innerJoin(
        classMembers,
        and(eq(classMembers.classId, labs.classId), eq(classMembers.userId, principal.id)),
      )
      .where(eq(labs.id, labId))
      .for('update', { of: labs });
    if (!lab) return { kind: 'not-found' };

    const latest = and(eq(submissions.labId, lab.id), isLatestSubmission);
    const decided = async () => {
      const [row] = await tx
        .select({
          decisions: sql<number>`count(*) filter (where ${reviewProposals.decision} is not null)::int`,
          violations: sql<number>`count(*) filter (where ${reviewProposals.decision} = 'violation')::int`,
        })
        .from(reviewProposals)
        .innerJoin(submissions, eq(reviewProposals.submissionId, submissions.id))
        .where(latest);
      return { decisions: row!.decisions, deductedConstraints: row!.violations };
    };
    if (lab.publishedAt) {
      return {
        kind: 'published',
        labId: lab.id,
        publishedAt: lab.publishedAt,
        ...(await decided()),
      };
    }

    const sample = await ensureSample(tx, lab.id, rng);
    const [open] = await tx
      .select({ unreviewed: sql<number>`count(*)::int` })
      .from(reviewProposals)
      .innerJoin(submissions, eq(reviewProposals.submissionId, submissions.id))
      .where(and(latest, sql`${reviewProposals.decision} is null`, awaitsReview));
    const [counts] = await tx
      .select({
        pipeline: sql<number>`count(*) filter (where ${submissions.status} in ('queued', 'judging')
          or exists (select 1 from ${checkJobs} where ${checkJobs.submissionId} = ${submissions.id}
            and ${checkJobs.status} in ('queued', 'checking')))::int`,
        judgeFailed: sql<number>`count(*) filter (where ${submissions.status} = 'failed')::int`,
      })
      .from(submissions)
      .where(latest);
    const pending = {
      unreviewed: open!.unreviewed,
      pipeline: counts!.pipeline,
      judgeFailed: counts!.judgeFailed,
      sampleAdded: sample.added > 0,
    };
    if (pending.unreviewed > 0 || pending.pipeline > 0) return { kind: 'blocked', pending };

    // A JS Date holds whole milliseconds, like the column, so the value returned is the value stored.
    const publishedAt = new Date();
    await tx.update(labs).set({ publishedAt }).where(eq(labs.id, lab.id));
    return { kind: 'published', labId: lab.id, publishedAt, ...(await decided()) };
  });
}
