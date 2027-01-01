import { randomUUID } from 'node:crypto';
import { and, eq, inArray, ne, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  classMembers,
  judgeResults,
  labConstraints,
  labs,
  reviewDecisionEvents,
  reviewProposals,
  submissions,
  users,
} from './schema.js';
import { readLabResult } from './lab-result.js';
import { readLabReviews } from './lab-reviews.js';
import { publishLab } from './publish.js';
import { ensureSample, isLatestSubmission } from './review-sample.js';
import type { Database } from './submission-data.js';

export interface Evidence {
  line: number;
  text: string;
}
export interface ReviewProposal {
  constraintId: string;
  verdict: 'pass' | 'violation' | 'unsure';
  evidence: Evidence[];
  reason?: string;
  decidedBy: 'hard-rule' | 'model' | 'guardrail';
  unsureCause?: string;
}
export interface ReviewPrincipal {
  id: string;
  role: 'student' | 'ta' | 'admin';
}

export const MAX_EVIDENCE_ITEMS = 100;

/** The queue: every violation, every unsure, and only the passes the server drew (D18). */
export const awaitsReview = or(
  ne(reviewProposals.verdict, 'pass'),
  eq(reviewProposals.sampled, true),
);

function matchesSource(evidence: Evidence[], source: string): boolean {
  const lines = source.split('\n');
  return evidence.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      Number.isInteger(item.line) &&
      item.line > 0 &&
      typeof item.text === 'string' &&
      item.text.trim().length > 0 &&
      lines[item.line - 1]?.replace(/\r$/, '').trim() === item.text.trim(),
  );
}

/** Verdicts with their lab, student and decision history, in the order a TA reads them. */
export async function proposalRows(db: Database, where: SQL | undefined) {
  const rows = await db
    .select({
      id: reviewProposals.id,
      submissionId: reviewProposals.submissionId,
      constraintId: reviewProposals.constraintId,
      verdict: reviewProposals.verdict,
      sampled: reviewProposals.sampled,
      evidence: reviewProposals.evidence,
      reason: reviewProposals.reason,
      decidedBy: reviewProposals.decidedBy,
      unsureCause: reviewProposals.unsureCause,
      decision: reviewProposals.decision,
      reviewEvidence: reviewProposals.reviewEvidence,
      source: submissions.source,
      studentId: submissions.studentId,
      studentName: users.displayName,
      labId: labs.id,
      labTitle: labs.title,
      constraint: labConstraints.text,
      deductionHundredths: labConstraints.deductionHundredths,
    })
    .from(reviewProposals)
    .innerJoin(submissions, eq(reviewProposals.submissionId, submissions.id))
    .innerJoin(labs, eq(submissions.labId, labs.id))
    .innerJoin(users, eq(submissions.studentId, users.id))
    .innerJoin(labConstraints, eq(reviewProposals.constraintId, labConstraints.id))
    .where(where)
    // A TA reads one lab at a time, the one due first on top, then one student at a time; ids
    // break ties between equal deadlines or names.
    .orderBy(
      labs.deadlineAt,
      labs.id,
      users.displayName,
      users.id,
      labConstraints.position,
      reviewProposals.id,
    );
  const events = rows.length
    ? await db
        .select({
          proposalId: reviewDecisionEvents.proposalId,
          reviewerId: reviewDecisionEvents.reviewerId,
          previousDecision: reviewDecisionEvents.previousDecision,
          decision: reviewDecisionEvents.decision,
          reason: reviewDecisionEvents.reason,
          evidence: reviewDecisionEvents.evidence,
          recordedAt: reviewDecisionEvents.recordedAt,
        })
        .from(reviewDecisionEvents)
        .where(
          inArray(
            reviewDecisionEvents.proposalId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(reviewDecisionEvents.revision)
    : [];
  return rows.map(({ deductionHundredths, sampled, ...row }) => ({
    ...row,
    // The same rule as `awaitsReview`, for a row already read.
    queued: row.verdict !== 'pass' || sampled,
    deduction: deductionHundredths / 100,
    history: events
      .filter((event) => event.proposalId === row.id)
      .map((event) => ({
        reviewerId: event.reviewerId,
        previousDecision: event.previousDecision,
        decision: event.decision,
        reason: event.reason,
        evidence: event.evidence,
        recordedAt: event.recordedAt,
      })),
  }));
}

/** Stores proposals only for an Accepted submission and constraints belonging to its lab. */
export class PostgresReviewQueue {
  /** `rng` draws the sample of passes (D18); tests pass a seeded one. */
  constructor(
    private readonly db: Database,
    private readonly rng: () => number = Math.random,
  ) {}

  /** Publish a lab (PA#4): see publishLab. The queue owns the rng, so the route needs no db. */
  publish(principal: ReviewPrincipal, labId: string) {
    return publishLab(this.db, { principal, labId }, this.rng);
  }

  result(studentId: string, labId: string) {
    return readLabResult(this.db, { labId, studentId });
  }

  async storeProposals(submissionId: string, proposals: ReviewProposal[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [submission] = await tx
        .select({
          labId: submissions.labId,
          source: submissions.source,
          status: judgeResults.status,
        })
        .from(submissions)
        .innerJoin(judgeResults, eq(judgeResults.submissionId, submissions.id))
        .where(eq(submissions.id, submissionId))
        .limit(1);
      if (!submission || submission.status !== 'AC') throw new Error('Submission is not Accepted.');
      if (!proposals.length) return;
      const ids = proposals.map((item) => item.constraintId);
      if (new Set(ids).size !== ids.length) throw new Error('Duplicate constraint proposal.');
      const constraints = await tx
        .select({ id: labConstraints.id })
        .from(labConstraints)
        .where(and(eq(labConstraints.labId, submission.labId), inArray(labConstraints.id, ids)));
      if (constraints.length !== ids.length)
        throw new Error('Constraint does not belong to the submission lab.');
      for (const proposal of proposals) {
        if (
          !['pass', 'violation', 'unsure'].includes(proposal.verdict) ||
          !['hard-rule', 'model', 'guardrail'].includes(proposal.decidedBy) ||
          !Array.isArray(proposal.evidence) ||
          proposal.evidence.length > MAX_EVIDENCE_ITEMS ||
          (proposal.verdict === 'unsure' &&
            (typeof proposal.unsureCause !== 'string' || !proposal.unsureCause.trim())) ||
          (proposal.verdict === 'violation' && proposal.evidence.length === 0) ||
          !matchesSource(proposal.evidence, submission.source)
        ) {
          throw new Error('Invalid proposal evidence.');
        }
      }
      // The sample is topped up under the lab lock, so Publish and a check job never draw together.
      await tx
        .select({ id: labs.id })
        .from(labs)
        .where(eq(labs.id, submission.labId))
        .for('update');
      await tx
        .insert(reviewProposals)
        .values(
          proposals.map((item) => ({
            id: randomUUID(),
            submissionId,
            constraintId: item.constraintId,
            verdict: item.verdict,
            evidence: item.evidence.map(({ line, text }) => ({ line, text })),
            reason: item.reason ?? null,
            decidedBy: item.decidedBy,
            unsureCause: item.unsureCause ?? null,
          })),
        )
        .onConflictDoNothing({
          target: [reviewProposals.submissionId, reviewProposals.constraintId],
        });
      await ensureSample(tx, submission.labId, this.rng);
    });
  }

  async list(principal: ReviewPrincipal, classId: string) {
    if (principal.role !== 'ta') return null;
    const membership = await this.db
      .select({ id: classMembers.userId })
      .from(classMembers)
      .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, principal.id)))
      .limit(1);
    if (!membership.length) return null;
    return proposalRows(
      this.db,
      // Theo FAQ-02: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-02
      and(eq(labs.classId, classId), isLatestSubmission, awaitsReview),
    );
  }

  /** Every counted submission of a lab, for a TA of its class (docs/contract/get-lab-reviews.md). */
  labReviews(principal: ReviewPrincipal, labId: string) {
    return readLabReviews(this.db, principal, labId);
  }

  async decide(
    principal: ReviewPrincipal,
    classId: string,
    proposalId: string,
    decision: 'pass' | 'violation',
    evidence: Evidence[],
    /** The TA's own words; the student reads those of a violation after Publish (D18). */
    reason: string | null = null,
  ): Promise<'unavailable' | 'invalid' | 'published' | { decision: 'pass' | 'violation' }> {
    if (principal.role !== 'ta') return 'unavailable';
    if (decision !== 'pass' && decision !== 'violation') return 'invalid';
    return this.db.transaction(async (tx) => {
      const membership = await tx
        .select({ id: classMembers.userId })
        .from(classMembers)
        .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, principal.id)))
        .limit(1);
      if (!membership.length) return 'unavailable';
      // Lock the lab row before the proposal row, in the order publishLab and storeProposals take
      // them, so a decision and a Publish take turns and the decision sees `published_at`.
      const [lab] = await tx
        .select({ id: labs.id, publishedAt: labs.publishedAt })
        .from(labs)
        .where(
          and(
            eq(labs.classId, classId),
            inArray(
              labs.id,
              tx
                .select({ labId: submissions.labId })
                .from(reviewProposals)
                .innerJoin(submissions, eq(reviewProposals.submissionId, submissions.id))
                .where(eq(reviewProposals.id, proposalId)),
            ),
          ),
        )
        .for('update');
      if (!lab) return 'unavailable';
      const [proposal] = await tx
        .select({
          id: reviewProposals.id,
          previousDecision: reviewProposals.decision,
          revision: reviewProposals.revision,
          source: submissions.source,
        })
        .from(reviewProposals)
        .innerJoin(submissions, eq(reviewProposals.submissionId, submissions.id))
        .innerJoin(labs, eq(submissions.labId, labs.id))
        .where(
          and(
            eq(reviewProposals.id, proposalId),
            eq(labs.classId, classId),
            // Any verdict, in the queue or not: the queue does not limit the TA.
            // Theo FAQ-10: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10
            isLatestSubmission,
          ),
        )
        .for('update', { of: reviewProposals });
      if (!proposal) return 'unavailable';
      if (
        !Array.isArray(evidence) ||
        evidence.length > MAX_EVIDENCE_ITEMS ||
        (decision === 'violation' && evidence.length === 0) ||
        !matchesSource(evidence, proposal.source)
      )
        return 'invalid';
      // A published lab's decisions are final (post-lab-publish.md, section 5). Like `lab-closed`
      // in post-lab-submissions.md 4.4, this state check comes after 404 and 422.
      if (lab.publishedAt) return 'published';
      const reviewedAt = new Date();
      const revision = proposal.revision + 1;
      const cleanEvidence = evidence.map(({ line, text }) => ({ line, text }));
      await tx
        .update(reviewProposals)
        .set({
          decision,
          revision,
          reviewEvidence: cleanEvidence,
          reviewedBy: principal.id,
          reviewedAt,
        })
        .where(eq(reviewProposals.id, proposal.id));
      await tx.insert(reviewDecisionEvents).values({
        id: randomUUID(),
        proposalId,
        reviewerId: principal.id,
        previousDecision: proposal.previousDecision,
        decision,
        reason,
        revision,
        evidence: cleanEvidence,
        recordedAt: reviewedAt,
      });
      return { decision };
    });
  }
}
