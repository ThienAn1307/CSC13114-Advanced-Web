import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { isLatestPublishedSubmission } from './published-submission.js';
import {
  appealEvents,
  appeals,
  classMembers,
  judgeResults,
  labConstraints,
  labs,
  reviewDecisionEvents,
  reviewProposals,
  submissions,
  users,
} from './schema.js';
import type { Database } from './submission-data.js';

const view = {
  appealId: appeals.id,
  status: appeals.status,
  reason: appeals.reason,
  decisionReason: appeals.decisionReason,
  previousMark: appeals.previousMark,
  newMark: appeals.newMark,
};
type Row = typeof appeals.$inferSelect;
export type AppealView = Pick<
  Row,
  'status' | 'reason' | 'decisionReason' | 'previousMark' | 'newMark'
> & {
  appealId: string;
};
export type ListedAppeal = AppealView & {
  submissionId: string;
  constraintId: string;
  studentName: string;
  labId: string;
  labTitle: string;
  constraintText: string;
  deduction: number;
  decision: 'pass' | 'violation';
  evidence: { line: number; text: string }[];
  createdAt: string;
  history: AppealStep[];
};
/** One TA action on an appeal, from `appeal_events`: who, when and why. */
export type AppealStep = {
  action: (typeof appealEvents.$inferSelect)['action'];
  taName: string;
  reason: string;
  recordedAt: string;
};
type Change<ErrorKind extends string> =
  { kind: 'ok'; appeal: AppealView } | { kind: ErrorKind | 'validation-failed' };
type FileInput = {
  submissionId: string;
  constraintId: string;
  studentId: string;
  reason: string;
  now?: Date;
};
type TaInput = { appealId: string; taId: string; reason: string; now?: Date };
type Decision = 'accepted' | 'rejected';
type FileError =
  | 'submission-not-found'
  | 'lab-not-published'
  | 'not-a-deduction'
  | 'appeal-exists'
  | 'appeal-window-closed';
type TaError = 'appeal-not-found' | 'appeal-decided' | 'appeal-not-rejected';
const windowMs = 7 * 24 * 60 * 60 * 1000;

function validReason(reason: string) {
  return (
    typeof reason === 'string' &&
    reason.trim().length > 0 &&
    !reason.includes('\0') &&
    !/[\uD800-\uDFFF]/u.test(reason)
  );
}

export async function fileAppeal(db: Database, input: FileInput): Promise<Change<FileError>> {
  const { studentId, submissionId, constraintId, reason, now = new Date() } = input;
  if (!validReason(reason)) return { kind: 'validation-failed' };
  return db.transaction(async (tx) => {
    const [own] = await tx
      .select({ publishedAt: labs.publishedAt })
      .from(submissions)
      .innerJoin(labs, eq(labs.id, submissions.labId))
      .innerJoin(
        classMembers,
        and(eq(classMembers.classId, labs.classId), eq(classMembers.userId, studentId)),
      )
      .innerJoin(users, and(eq(users.id, classMembers.userId), eq(users.role, 'student')))
      .where(and(eq(submissions.id, submissionId), eq(submissions.studentId, studentId)));
    if (!own) return { kind: 'submission-not-found' };
    if (!own.publishedAt) return { kind: 'lab-not-published' };
    const [deduction] = await tx
      .select({ id: reviewProposals.id })
      .from(reviewProposals)
      .innerJoin(submissions, eq(submissions.id, reviewProposals.submissionId))
      .innerJoin(labs, eq(labs.id, submissions.labId))
      .innerJoin(judgeResults, eq(judgeResults.submissionId, submissions.id))
      .where(
        and(
          eq(submissions.id, submissionId),
          isLatestPublishedSubmission,
          eq(judgeResults.status, 'AC'),
          eq(reviewProposals.constraintId, constraintId),
          eq(reviewProposals.decision, 'violation'),
        ),
      )
      .for('update', { of: reviewProposals });
    if (!deduction) return { kind: 'not-a-deduction' };
    const [existing] = await tx
      .select({ id: appeals.id })
      .from(appeals)
      .where(eq(appeals.proposalId, deduction.id));
    if (existing) return { kind: 'appeal-exists' };
    if (now.getTime() >= own.publishedAt.getTime() + windowMs)
      return { kind: 'appeal-window-closed' };
    const [appeal] = await tx
      .insert(appeals)
      .values({ id: randomUUID(), proposalId: deduction.id, studentId, reason, createdAt: now })
      .onConflictDoNothing({ target: appeals.proposalId })
      .returning(view);
    return appeal ? { kind: 'ok', appeal } : { kind: 'appeal-exists' };
  });
}

export async function listAppeals(
  db: Database,
  { classId, taId }: { classId: string; taId: string },
): Promise<{ kind: 'class-not-found' } | { kind: 'ok'; appeals: ListedAppeal[] }> {
  const [member] = await db
    .select({ id: users.id })
    .from(classMembers)
    .innerJoin(users, eq(users.id, classMembers.userId))
    .where(and(eq(classMembers.classId, classId), eq(users.role, 'ta'), eq(users.id, taId)));
  if (!member) return { kind: 'class-not-found' };
  const rows = await db
    .select({
      ...view,
      submissionId: submissions.id,
      constraintId: labConstraints.id,
      studentName: users.displayName,
      labId: labs.id,
      labTitle: labs.title,
      constraintText: labConstraints.text,
      deduction: labConstraints.deductionHundredths,
      decision: reviewProposals.decision,
      evidence: reviewProposals.reviewEvidence,
      createdAt: appeals.createdAt,
    })
    .from(appeals)
    .innerJoin(reviewProposals, eq(reviewProposals.id, appeals.proposalId))
    .innerJoin(labConstraints, eq(labConstraints.id, reviewProposals.constraintId))
    .innerJoin(submissions, eq(submissions.id, reviewProposals.submissionId))
    .innerJoin(users, eq(users.id, submissions.studentId))
    .innerJoin(labs, eq(labs.id, submissions.labId))
    .where(eq(labs.classId, classId))
    .orderBy(sql`${appeals.status} <> 'pending'`, appeals.createdAt, appeals.id);
  const steps = await db
    .select({
      appealId: appealEvents.appealId,
      action: appealEvents.action,
      taName: users.displayName,
      reason: appealEvents.reason,
      recordedAt: appealEvents.recordedAt,
    })
    .from(appealEvents)
    .innerJoin(users, eq(users.id, appealEvents.taId))
    .where(
      inArray(
        appealEvents.appealId,
        rows.map((row) => row.appealId),
      ),
    )
    .orderBy(asc(appealEvents.id));
  return {
    kind: 'ok',
    appeals: rows.map(({ createdAt, evidence, decision, ...row }) => ({
      ...row,
      history: steps
        .filter((step) => step.appealId === row.appealId)
        .map(({ action, taName, reason, recordedAt }) => ({
          action,
          taName,
          reason,
          recordedAt: recordedAt.toISOString(),
        })),
      decision: decision!,
      createdAt: createdAt.toISOString(),
      evidence: (evidence ?? []).map(({ line, text }) => ({ line, text })),
    })),
  };
}

export function decideAppeal(db: Database, input: TaInput & { decision: Decision }) {
  return transition(db, input, input.decision);
}

export function reopenAppeal(db: Database, input: TaInput) {
  return transition(db, input, 'reopened');
}

async function transition(
  db: Database,
  input: TaInput,
  action: Decision | 'reopened',
): Promise<Change<TaError>> {
  const { appealId, taId, reason } = input;
  if (!validReason(reason)) return { kind: 'validation-failed' };
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        status: appeals.status,
        proposalId: appeals.proposalId,
        submissionId: submissions.id,
      })
      .from(appeals)
      .innerJoin(reviewProposals, eq(reviewProposals.id, appeals.proposalId))
      .innerJoin(submissions, eq(submissions.id, reviewProposals.submissionId))
      .innerJoin(labs, eq(labs.id, submissions.labId))
      .innerJoin(
        classMembers,
        and(eq(classMembers.classId, labs.classId), eq(classMembers.userId, taId)),
      )
      .innerJoin(users, and(eq(users.id, classMembers.userId), eq(users.role, 'ta')))
      .where(eq(appeals.id, appealId))
      .for('update', { of: appeals });
    if (!current) return { kind: 'appeal-not-found' };
    const reopen = action === 'reopened';
    if (reopen && current.status !== 'rejected') return { kind: 'appeal-not-rejected' };
    if (!reopen && current.status !== 'pending') return { kind: 'appeal-decided' };
    const now = input.now ?? new Date();
    const marks =
      action === 'accepted'
        ? await removeDeduction(tx, current, taId, reason, now)
        : { previousMark: null, newMark: null };
    const [appeal] = await tx
      .update(appeals)
      .set({
        status: reopen ? 'pending' : action,
        decidedBy: reopen ? null : taId,
        decidedAt: reopen ? null : now,
        decisionReason: reopen ? null : reason,
        ...marks,
      })
      .where(eq(appeals.id, appealId))
      .returning(view);
    await tx
      .insert(appealEvents)
      .values({ appealId, action, reason, taId, recordedAt: now, ...marks });
    return { kind: 'ok', appeal: appeal! };
  });
}

async function removeDeduction(
  tx: Database,
  { submissionId, proposalId }: { submissionId: string; proposalId: string },
  taId: string,
  reason: string,
  now: Date,
) {
  // Separate statement: after waiting for another correction, the amount query gets a fresh snapshot.
  await tx
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .for('update');
  const deductions = await tx
    .select({ id: reviewProposals.id, amount: labConstraints.deductionHundredths })
    .from(reviewProposals)
    .innerJoin(labConstraints, eq(labConstraints.id, reviewProposals.constraintId))
    .where(
      and(
        eq(reviewProposals.submissionId, submissionId),
        eq(reviewProposals.decision, 'violation'),
      ),
    );
  const total = deductions.reduce((sum, row) => sum + row.amount, 0);
  const removed = deductions.find((row) => row.id === proposalId);
  if (!removed) throw new Error('Appeal lost its published deduction.');
  const [updated] = await tx
    .update(reviewProposals)
    .set({
      decision: 'pass',
      revision: sql`${reviewProposals.revision} + 1`,
      reviewEvidence: [],
      reviewedBy: taId,
      reviewedAt: now,
    })
    .where(and(eq(reviewProposals.id, proposalId), eq(reviewProposals.decision, 'violation')))
    .returning({ revision: reviewProposals.revision });
  if (!updated) throw new Error('Published deduction changed outside an appeal.');
  await tx.insert(reviewDecisionEvents).values({
    id: randomUUID(),
    proposalId,
    reviewerId: taId,
    previousDecision: 'violation',
    decision: 'pass',
    evidence: [],
    reason,
    revision: updated.revision,
    recordedAt: now,
  });
  return {
    previousMark: Math.max(0, 1000 - total),
    newMark: Math.max(0, 1000 - total + removed.amount),
  };
}
