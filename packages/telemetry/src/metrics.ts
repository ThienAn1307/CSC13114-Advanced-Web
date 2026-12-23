// Metrics (A8, team-split.md), exported over OTLP with the traces (startTracing). The names are the
// Prometheus names the dashboard and the alerts use. No label holds a student's id, name or email:
// `lab` is a lab's id, and every other label is a fixed word.
import { metrics } from '@opentelemetry/api';
import type { Counter, Histogram } from '@opentelemetry/api';
import type { LogLine } from './logger.js';

export type QueueName = 'judge' | 'check';

/** One queue as the database sees it. */
export interface QueueReading {
  queue: QueueName;
  /** Jobs not finished yet: waiting, or being worked on. */
  depth: number;
  /** Seconds since the oldest unfinished job was enqueued; 0 when there is none. */
  oldestAgeSeconds: number;
}

/** The model calls of one lab, as counted against its cap (D8). */
export interface LabSpend {
  labId: string;
  calls: number;
  spendUsd: number;
  /** The lab's own cap (D28); null when it has none. */
  ownCap: number | null;
}

export type ModelOutcome = 'ok' | 'error' | 'timeout' | 'cost-cap';

interface Instruments {
  judgeDuration: Histogram;
  submissionResult: Histogram;
  modelCalls: Counter;
  modelCallDuration: Histogram;
  verdicts: Counter;
}

const SECONDS = [0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300];
/** Past the 60 s bound of the SLO (D22), inside the next bucket. */
const NOT_WITHIN_SLO_SECONDS = 120;

let made: { provider: unknown; instruments: Instruments } | undefined;

/** The instruments of the meter provider now installed (a test installs its own). */
function instruments(): Instruments {
  const provider = metrics.getMeterProvider();
  if (made?.provider !== provider) {
    const meter = provider.getMeter('leetkob');
    made = {
      provider,
      instruments: {
        judgeDuration: meter.createHistogram('leetkob_judge_duration_seconds', {
          unit: 's',
          description: 'Time in the sandbox for one submission, all its tests.',
          advice: { explicitBucketBoundaries: SECONDS },
        }),
        // The SLI of the SLO (D22): the share of these under 60 s, over one hour.
        submissionResult: meter.createHistogram('leetkob_submission_result_seconds', {
          unit: 's',
          description: 'From receiving a submission to storing its judge result, retries included.',
          advice: { explicitBucketBoundaries: SECONDS },
        }),
        modelCalls: meter.createCounter('leetkob_model_calls_total', {
          description: 'Model calls by outcome; cost-cap is a call the caps refused.',
        }),
        modelCallDuration: meter.createHistogram('leetkob_model_call_duration_seconds', {
          unit: 's',
          description: 'Time of one model call, retries and the rate wait included.',
          advice: { explicitBucketBoundaries: SECONDS },
        }),
        verdicts: meter.createCounter('leetkob_verdicts_total', {
          description: 'Checker verdicts stored for the TA: pass, violation or unsure.',
        }),
      },
    };
  }
  return made.instruments;
}

export function recordJudgeDuration(seconds: number, verdict: string): void {
  instruments().judgeDuration.record(seconds, { verdict });
}

/** A judge result was stored for a submission received `seconds` ago (the SLO's SLI). */
export function recordSubmissionResult(seconds: number): void {
  instruments().submissionResult.record(seconds);
}

/**
 * The judge gave up on a submission for good. The SLI counts it as not within 60 s whatever its
 * age, or a sandbox that fails fast would leave the ratio at 100%.
 */
export function recordSubmissionFailed(seconds: number): void {
  instruments().submissionResult.record(Math.max(seconds, NOT_WITHIN_SLO_SECONDS));
}

/** One model call; `seconds` is absent for a call the caps refused before it was made. */
export function recordModelCall(outcome: ModelOutcome, seconds?: number): void {
  const { modelCalls, modelCallDuration } = instruments();
  modelCalls.add(1, { outcome });
  if (seconds !== undefined) modelCallDuration.record(seconds, { outcome });
}

export function recordVerdict(verdict: 'pass' | 'violation' | 'unsure'): void {
  instruments().verdicts.add(1, { verdict });
}

/** Fixed words only: a driver's error may contain the connection string. */
function readFailed<T>(log: LogLine | undefined, cause: string): T[] {
  log?.('metrics-read-failed', { cause }, 'error');
  return [];
}

/**
 * `leetkob_queue_depth{queue}` and `leetkob_queue_oldest_age_seconds{queue}`, read from the
 * database at each export, so they keep growing while a worker is stopped. A failed read reports
 * nothing for that export rather than a wrong zero, and is logged: the gauge vanishing from the
 * dashboard then has a line that says why.
 */
export function observeQueues(read: () => Promise<QueueReading[]>, log?: LogLine): void {
  const meter = metrics.getMeter('leetkob');
  const depth = meter.createObservableGauge('leetkob_queue_depth', {
    description: 'Jobs not finished, per queue.',
  });
  const oldest = meter.createObservableGauge('leetkob_queue_oldest_age_seconds', {
    unit: 's',
    description: 'Age of the oldest unfinished job, per queue.',
  });
  meter.addBatchObservableCallback(
    async (observer) => {
      const readings = await read().catch(() => readFailed<QueueReading>(log, 'queues'));
      for (const { queue, depth: jobs, oldestAgeSeconds } of readings) {
        observer.observe(depth, jobs, { queue });
        observer.observe(oldest, oldestAgeSeconds, { queue });
      }
    },
    [depth, oldest],
  );
}

/**
 * `leetkob_model_spend_usd{lab}`, and `leetkob_model_cap_calls{lab, kind}` with `kind` `used` (the
 * calls the cap counts) and `cap` (MAX_MODEL_CALLS_PER_LAB, or the lab's own lower cap, D28), so
 * the dashboard shows one against the other.
 */
export function observeModelSpend(
  read: () => Promise<LabSpend[]>,
  capCallsPerLab: number,
  log?: LogLine,
): void {
  const meter = metrics.getMeter('leetkob');
  const spend = meter.createObservableGauge('leetkob_model_spend_usd', {
    description: 'Model spend per lab, in US dollars at list price.',
  });
  const cap = meter.createObservableGauge('leetkob_model_cap_calls', {
    description: 'Model calls per lab: used, and the cap.',
  });
  meter.addBatchObservableCallback(
    async (observer) => {
      const labs = await read().catch(() => readFailed<LabSpend>(log, 'model-spend'));
      for (const { labId, calls, spendUsd, ownCap } of labs) {
        observer.observe(spend, spendUsd, { lab: labId });
        observer.observe(cap, calls, { lab: labId, kind: 'used' });
        const labCap = Math.min(ownCap ?? capCallsPerLab, capCallsPerLab);
        observer.observe(cap, labCap, { lab: labId, kind: 'cap' });
      }
    },
    [spend, cap],
  );
}
