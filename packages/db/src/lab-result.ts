import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { isLatestPublishedSubmission } from './published-submission.js';
import {
  appeals,
  classMembers,
  judgeResults,
  labConstraints,
  labs,
  reviewProposals,
  submissions,
} from './schema.js';
import type { Database } from './submission-data.js';

/** One snapshot, including an enrolled student who did not submit. Never load checker metadata.
 * Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08
 */
export async function readLabResult(
  db: Database,
  { labId, studentId }: { labId: string; studentId: string },
) {
  const rows = await db
    .select({
      labId: labs.id,
      publishedAt: labs.publishedAt,
      submissionId: submissions.id,
      submissionStatus: submissions.status,
      judgeStatus: judgeResults.status,
      constraintId: labConstraints.id,
      text: labConstraints.text,
      decision: reviewProposals.decision,
      evidence: reviewProposals.reviewEvidence,
      // The TA's words, never the proposal's (D18). An accepted appeal adds a `pass` event with its
      // own reason, so only a violation counts.
      // Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08
      reason: sql<string | null>`(
        select event.reason from review_decision_events event
        where event.proposal_id = ${reviewProposals.id} and event.decision = 'violation'
        order by event.revision desc limit 1
      )`,
      deduction: labConstraints.deductionHundredths,
      appealId: appeals.id,
      appealStatus: appeals.status,
      appealReason: appeals.reason,
      appealDecisionReason: appeals.decisionReason,
      appealPreviousMark: appeals.previousMark,
      appealNewMark: appeals.newMark,
    })
    .from(labs)
    .innerJoin(
      classMembers,
      and(eq(classMembers.classId, labs.classId), eq(classMembers.userId, studentId)),
    )
    .leftJoin(
      submissions,
      and(
        eq(submissions.labId, labs.id),
        eq(submissions.studentId, studentId),
        isLatestPublishedSubmission,
      ),
    )
    .leftJoin(judgeResults, eq(judgeResults.submissionId, submissions.id))
    .leftJoin(reviewProposals, eq(reviewProposals.submissionId, submissions.id))
    .leftJoin(
      labConstraints,
      and(eq(labConstraints.id, reviewProposals.constraintId), eq(labConstraints.labId, labs.id)),
    )
    .leftJoin(
      appeals,
      and(eq(appeals.proposalId, reviewProposals.id), eq(appeals.studentId, studentId)),
    )
    .where(and(eq(labs.id, labId), isNotNull(labs.publishedAt)))
    .orderBy(labConstraints.position, labConstraints.id);
  const first = rows[0];
  if (!first?.publishedAt) return null;
  const judgeStatus = first.submissionStatus === 'failed' ? 'failed' : first.judgeStatus;
  const constraints = rows.flatMap((row) => {
    if (
      judgeStatus !== 'AC' ||
      (row.decision !== 'violation' &&
        !(row.decision === 'pass' && row.appealStatus === 'accepted')) ||
      !row.constraintId ||
      row.text === null ||
      row.deduction === null
    )
      return [];
    return [
      {
        constraintId: row.constraintId,
        text: row.text,
        decision: row.decision,
        evidence: (row.evidence ?? []).map(({ line, text }) => ({ line, text })),
        reason: row.reason,
        deduction: row.decision === 'violation' ? row.deduction : 0,
        appeal:
          row.appealId && row.appealStatus && row.appealReason !== null
            ? {
                appealId: row.appealId,
                status: row.appealStatus,
                reason: row.appealReason,
                decisionReason: row.appealDecisionReason,
                previousMark: row.appealPreviousMark,
                newMark: row.appealNewMark,
              }
            : null,
      },
    ];
  });
  // One proposal per (submission, constraint). Evidence is an array, not a join that multiplies deductions.
  // Theo FAQ-11: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-11
  const deducted = constraints.reduce((sum, row) => sum + row.deduction, 0);
  return {
    labId: first.labId,
    publishedAt: first.publishedAt.toISOString(),
    submissionId: first.submissionId,
    judgeStatus,
    mark: judgeStatus === 'AC' ? Math.max(0, 1000 - deducted) : 0,
    constraints,
  };
}
