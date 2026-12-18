import { context } from '@opentelemetry/api';
import type {
  Claim,
  JudgeOutcome,
  JudgeQueue,
  JudgeTask,
} from '../../../packages/db/src/job-queue.js';
import type { JudgeRequest, JudgeResult } from '../../../packages/judge/src/index.js';
import type { LogLine } from '../../../packages/telemetry/src/logger.js';
import {
  recordJudgeDuration,
  recordSubmissionFailed,
  recordSubmissionResult,
} from '../../../packages/telemetry/src/metrics.js';
import { contextFrom, inSpan, recordWait } from '../../../packages/telemetry/src/tracing.js';

export interface JudgeWorkerOptions {
  queue: JudgeQueue;
  judge: (request: JudgeRequest) => Promise<JudgeResult>;
  image: string;
  leaseMs: number;
  /** How often the lease is renewed while judging; well below `leaseMs`. */
  heartbeatMs: number;
  /** How long a submission waits after an error before the next try. */
  retryMs: number;
  /** One line: a fixed message, and only ids, codes and numbers in `fields` (A6). */
  log: LogLine;
}

export type JudgeStep = 'idle' | 'judged' | 'retry' | 'failed' | 'lost';

function toOutcome(result: JudgeResult): JudgeOutcome {
  return {
    status: result.status,
    tests: result.tests.map(({ status }) => {
      if (status === 'CE') throw new Error('A test cannot end as a compile error.');
      return status;
    }),
  };
}

/** Claims one submission, judges it in the sandbox and stores the result (D11, D12). */
export async function judgeNext(options: JudgeWorkerOptions): Promise<JudgeStep> {
  const claim = await options.queue.claim(options.leaseMs);
  if (!claim) return 'idle';
  // The trace of the request that enqueued the row, read from the row (A7).
  const parent = contextFrom(claim.traceParent);
  recordWait('queue.wait', parent, claim.queuedAt);
  return context.with(parent, () => judgeClaimed(options, claim));
}

async function judgeClaimed(options: JudgeWorkerOptions, claim: Claim): Promise<JudgeStep> {
  const { queue, log } = options;
  let task: JudgeTask;
  try {
    task = await queue.task(claim.submissionId);
  } catch {
    // Give the row back now; otherwise it waits out the whole lease.
    return await giveUp(options, claim, 'task-error');
  }
  if (task.cases.length === 0) {
    const result = await queue.fail(claim, 'lab-has-no-tests');
    // 'lost': another worker has the row now, and it is the one to count it.
    if (result === 'failed') recordSubmissionFailed(ageSeconds(claim));
    log('lab-has-no-tests', { submissionId: claim.submissionId, status: result });
    return result;
  }

  // Judging can take minutes (50 tests), longer than any lease that also finds a dead worker soon.
  let lost = false;
  const heartbeat = setInterval(() => {
    queue
      .renew(claim, options.leaseMs)
      .then((held) => {
        if (held || lost) return;
        // Another worker judges it now. This run cannot be stopped, but it can write nothing.
        lost = true;
        clearInterval(heartbeat);
        log('lease lost', { submissionId: claim.submissionId }, 'warn');
      })
      .catch(() => log('renew failed', { submissionId: claim.submissionId }, 'warn'));
  }, options.heartbeatMs);
  let outcome: JudgeOutcome;
  try {
    const result = await inSpan('judge.sandbox', {}, async (span) => {
      const started = performance.now();
      const judged = await options.judge({ image: options.image, ...task });
      span.setAttribute('leetkob.verdict', judged.status);
      recordJudgeDuration((performance.now() - started) / 1000, judged.status);
      return judged;
    });
    outcome = toOutcome(result);
  } catch {
    // The error text may quote the student's code, so only the cause is kept.
    return await giveUp(options, claim, 'sandbox-error');
  } finally {
    clearInterval(heartbeat);
  }

  // Inside this span the check job is created, so the check worker continues from it.
  const stored = await inSpan('verdict.store', { 'leetkob.verdict': outcome.status }, () =>
    queue.complete(claim, outcome),
  );
  if (stored && claim.queuedAt) recordSubmissionResult(ageSeconds(claim));
  log(stored ? 'judged' : 'lost', { submissionId: claim.submissionId, status: outcome.status });
  return stored ? 'judged' : 'lost';
}

/** Seconds since the submission was received; 0 when the claim does not say. */
const ageSeconds = (claim: Claim) =>
  claim.queuedAt ? (Date.now() - claim.queuedAt.getTime()) / 1000 : 0;

async function giveUp(
  options: JudgeWorkerOptions,
  claim: Claim,
  cause: string,
): Promise<JudgeStep> {
  const result = await options.queue.giveUp(claim, cause, options.retryMs);
  if (result === 'failed') recordSubmissionFailed(ageSeconds(claim));
  // Tried again later: a warning. Out of attempts: an error.
  options.log(
    cause,
    { submissionId: claim.submissionId, attempt: claim.attempts, status: result },
    result === 'retry' ? 'warn' : 'error',
  );
  return result;
}
