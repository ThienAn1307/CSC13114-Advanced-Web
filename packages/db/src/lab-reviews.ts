import { and, eq } from 'drizzle-orm';
import { proposalRows } from './review-queue.js';
import type { ReviewPrincipal } from './review-queue.js';
import { isLatestSubmission } from './review-sample.js';
import { classMembers, judgeResults, labs, submissions, users } from './schema.js';
import type { Database } from './submission-data.js';

/**
 * The counted submission of every student of a lab, with all its verdicts, for a TA of the class;
 * null for anyone else (docs/contract/get-lab-reviews.md).
 * Theo FAQ-10: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10
 */
export async function readLabReviews(db: Database, principal: ReviewPrincipal, labId: string) {
  if (principal.role !== 'ta') return null;
  const [lab] = await db
    .select({ id: labs.id, publishedAt: labs.publishedAt })
    .from(labs)
    .innerJoin(
      classMembers,
      and(eq(classMembers.classId, labs.classId), eq(classMembers.userId, principal.id)),
    )
    .where(eq(labs.id, labId));
  if (!lab) return null;
  const counted = and(eq(submissions.labId, lab.id), isLatestSubmission);
  const rows = await db
    .select({
      submissionId: submissions.id,
      studentId: submissions.studentId,
      studentName: users.displayName,
      receivedAt: submissions.receivedAt,
      status: submissions.status,
      judgeStatus: judgeResults.status,
      source: submissions.source,
    })
    .from(submissions)
    .innerJoin(users, eq(submissions.studentId, users.id))
    .leftJoin(judgeResults, eq(judgeResults.submissionId, submissions.id))
    .where(counted)
    .orderBy(users.displayName, users.id);
  const verdicts = await proposalRows(db, counted);
  return {
    labId: lab.id,
    publishedAt: lab.publishedAt?.toISOString() ?? null,
    submissions: rows.map(({ judgeStatus, receivedAt, ...row }) => ({
      ...row,
      receivedAt: receivedAt.toISOString(),
      status: judgeStatus ?? row.status,
      verdicts: verdicts
        .filter((item) => item.submissionId === row.submissionId)
        .map((item) => ({
          id: item.id,
          constraintId: item.constraintId,
          constraint: item.constraint,
          deduction: item.deduction,
          verdict: item.verdict,
          evidence: item.evidence,
          reason: item.reason,
          decidedBy: item.decidedBy,
          unsureCause: item.unsureCause,
          queued: item.queued,
          decision: item.decision,
          reviewEvidence: item.reviewEvidence,
          history: item.history,
        })),
    })),
  };
}
