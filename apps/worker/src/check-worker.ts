import { context } from '@opentelemetry/api';
import { check } from '../../../packages/checker/src/check.ts';
import type { Constraint, Verdict } from '../../../packages/checker/src/check.ts';
import { banListNames, decideBanList } from '../../../packages/checker/src/hard-rules.ts';
import type { Model } from '../../../packages/checker/src/model.ts';
import type { CheckQueue, CheckTask, Claim } from '../../../packages/db/src/job-queue.js';
import type { ModelCallLog } from '../../../packages/db/src/model-calls.js';
import type { LogLine } from '../../../packages/telemetry/src/logger.ts';
import { recordModelCall, recordVerdict } from '../../../packages/telemetry/src/metrics.ts';
import { contextFrom, inSpan, recordWait } from '../../../packages/telemetry/src/tracing.ts';

export interface CheckWorkerOptions {
  queue: CheckQueue;
  calls: ModelCallLog;
  /** Null with the model off: hard rules only. */
  model: Model | null;
  timeoutMs: number;
  maxCallsPerLab: number;
  /** For the whole deployment, in any 24 hours (D8). */
  maxCallsPerDay: number;
  leaseMs: number;
  /** How often the lease is renewed while checking; well below `leaseMs`. */
  heartbeatMs: number;
  /** How long a job waits after an error before the next try. */
  retryMs: number;
  /** One line: a fixed message, and only ids, codes and numbers in `fields` (A6). */
  log: LogLine;
}

export type CheckStep = 'idle' | 'checked' | 'retry' | 'failed' | 'lost';

/** A university email starts with the student id; `users` has no column for it. */
function identityOf({ name, email }: CheckTask['student']) {
  const studentId = /^(\d+)@/.exec(email)?.[1];
  return { name, email, ...(studentId ? { studentId } : {}) };
}

/** One constraint: the hard rules, else the model (twice for a violation), each call logged and counted against both caps. */
async function checkOne(
  options: CheckWorkerOptions,
  claim: Claim,
  task: CheckTask,
  constraint: Constraint,
): Promise<Verdict> {
  const { calls, model } = options;
  const input = {
    statement: task.statement,
    constraints: [constraint],
    source: task.source,
    identity: identityOf(task.student),
  };
  // A ban list goes to the hard rules first. What they decide stands whatever the model, and
  // check() never calls it then. What they cannot decide (`##` in a macro can spell a banned name)
  // goes on to the model below, as check() does.
  if (banListNames(constraint.text) !== null) {
    const decided = await inSpan('checker.hard_rules', {}, (span) => {
      const byRule = decideBanList(constraint.text, task.source);
      span.setAttribute('leetkob.verdict', byRule?.verdict ?? 'undecided');
      return Promise.resolve(byRule);
    });
    if (decided !== null) return (await check(input, { modelOff: true })).verdicts[0]!;
  }
  if (!model) return (await check(input, { modelOff: true })).verdicts[0]!;

  // One id per call, in order: a violation is asked twice (check.ts), and each call is logged.
  const callIds: string[] = [];
  let overCap = false;
  const counted: Model = {
    name: model.name,
    complete: (request) =>
      // One span per call, so a violation asked twice shows two. Model, tokens, cost and outcome
      // only: never the prompt, which holds the source (A7).
      inSpan('model.call', { 'gen_ai.request.model': model.name }, async (span) => {
        const callId = await calls.start(
          {
            submissionId: claim.submissionId,
            labId: task.labId,
            constraintId: constraint.id,
            attempt: claim.attempts,
            model: model.name,
            prompt: request.prompt,
          },
          options.maxCallsPerLab,
          options.maxCallsPerDay,
        );
        if (callId === null) {
          overCap = true;
          span.setAttribute('leetkob.outcome', 'cost-cap');
          recordModelCall('cost-cap');
          throw new Error('The lab or the deployment has used its model calls.');
        }
        callIds.push(callId);
        const started = performance.now();
        const seconds = () => (performance.now() - started) / 1000;
        try {
          const response = await model.complete(request);
          recordModelCall('ok', seconds());
          span.setAttributes({
            'gen_ai.usage.input_tokens': response.tokensIn,
            'gen_ai.usage.output_tokens': response.tokensOut,
            'leetkob.outcome': 'ok',
          });
          if (response.costNanoUsd !== undefined) {
            span.setAttribute('leetkob.cost_usd', response.costNanoUsd / 1e9);
          }
          return response;
        } catch (error) {
          const outcome = request.signal.aborted ? 'timeout' : 'error';
          span.setAttribute('leetkob.outcome', outcome);
          recordModelCall(outcome, seconds());
          throw error;
        }
      }),
  };
  const result = await check(input, {
    modelOff: false,
    model: counted,
    timeoutMs: options.timeoutMs,
  });
  // A call the cap refused has no id and comes last, so ids and calls line up from the start.
  for (const [i, callId] of callIds.entries()) {
    const call = result.calls[i];
    if (call) await calls.finish(callId, call);
  }
  const verdict = result.verdicts[0]!;
  // Theo FAQ-09: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09
  return overCap ? { ...verdict, unsureCause: 'cost-cap' } : verdict;
}

/** Claims one Accepted submission, checks it and stores the verdicts in the TA's queue (D12, D18). */
export async function checkNext(options: CheckWorkerOptions): Promise<CheckStep> {
  const claim = await options.queue.claim(options.leaseMs);
  if (!claim) return 'idle';
  // The trace of the judge run that created the job (A7).
  const parent = contextFrom(claim.traceParent);
  recordWait('queue.wait', parent, claim.queuedAt);
  return context.with(parent, () => checkClaimed(options, claim));
}

async function checkClaimed(options: CheckWorkerOptions, claim: Claim): Promise<CheckStep> {
  const { queue, log } = options;
  const heartbeat = setInterval(() => {
    queue
      .renew(claim, options.leaseMs)
      .catch(() => log('renew failed', { submissionId: claim.submissionId }, 'warn'));
  }, options.heartbeatMs);
  try {
    const task = await queue.task(claim.submissionId);
    const verdicts: Verdict[] = [];
    for (const constraint of task.constraints) {
      verdicts.push(await checkOne(options, claim, task, constraint));
    }
    const stored = await inSpan('verdict.store', {}, () => queue.complete(claim, verdicts));
    if (stored) for (const { verdict } of verdicts) recordVerdict(verdict);
    log(stored ? 'checked' : 'lost', { submissionId: claim.submissionId, count: verdicts.length });
    return stored ? 'checked' : 'lost';
  } catch {
    // The error text may quote the student's code, so only the cause is kept.
    const result = await queue.giveUp(claim, 'check-error', options.retryMs);
    log(
      'check-error',
      { submissionId: claim.submissionId, attempt: claim.attempts, status: result },
      result === 'retry' ? 'warn' : 'error',
    );
    return result;
  } finally {
    clearInterval(heartbeat);
  }
}
