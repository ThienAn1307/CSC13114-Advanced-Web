import { and, eq, gte, sql } from 'drizzle-orm';
import { modelCalls, submissions } from './schema.js';
import type { Database } from './submission-data.js';

/**
 * What the model calls of one load run used, read from the call log (D14). A student cannot see
 * this, so load/run.mjs prints the command and the time to pass it, and this answers.
 * Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08
 */
export interface ModelUsage {
  labId: string;
  /** Submissions received at or after this time are the run's. */
  since: Date;
  submissions: number;
  /** Submissions with at least one call in the log; a call over a cap is never made (D8). */
  reachedModel: number;
  calls: number;
  /** Calls by outcome; `started` is a call that never finished. */
  outcomes: Record<string, number>;
  /** List price of every call with a cost recorded; the free tier bills $0. */
  costNanoUsd: number;
  /** Calls with no cost: no answer came back, or no price is known for the model. */
  callsWithoutCost: number;
}

export async function modelUsage(db: Database, labId: string, since: Date): Promise<ModelUsage> {
  const ofRun = and(eq(submissions.labId, labId), gte(submissions.receivedAt, since));
  const [received] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(submissions)
    .where(ofRun);
  const rows = await db
    .select({
      outcome: modelCalls.outcome,
      calls: sql<number>`count(*)::int`,
      submissions: sql<string[]>`array_agg(distinct ${modelCalls.submissionId})`,
      costNanoUsd: sql<string>`coalesce(sum(${modelCalls.costNanoUsd}), 0)::text`,
      withoutCost: sql<number>`(count(*) filter (where ${modelCalls.costNanoUsd} is null))::int`,
    })
    .from(modelCalls)
    .innerJoin(submissions, eq(modelCalls.submissionId, submissions.id))
    .where(ofRun)
    .groupBy(modelCalls.outcome)
    .orderBy(modelCalls.outcome);

  const reached = new Set(rows.flatMap((row) => row.submissions));
  return {
    labId,
    since,
    submissions: received!.n,
    reachedModel: reached.size,
    calls: rows.reduce((n, row) => n + row.calls, 0),
    outcomes: Object.fromEntries(rows.map((row) => [row.outcome, row.calls])),
    costNanoUsd: rows.reduce((n, row) => n + Number(row.costNanoUsd), 0),
    callsWithoutCost: rows.reduce((n, row) => n + row.withoutCost, 0),
  };
}

/** The lines RESULT.md quotes next to the load run's own summary. */
export function formatModelUsage(usage: ModelUsage): string {
  const outcomes = Object.entries(usage.outcomes)
    .map(([outcome, n]) => `${outcome}: ${n}`)
    .join(', ');
  return [
    `submissions received:    ${usage.submissions} (lab ${usage.labId}, since ${usage.since.toISOString()})`,
    `reached the model:       ${usage.reachedModel}`,
    `model calls:             ${usage.calls}${outcomes ? ` (${outcomes})` : ''}`,
    `model cost:              $${(usage.costNanoUsd / 1e9).toFixed(6)} (${usage.costNanoUsd} nano-USD; ${usage.callsWithoutCost} calls with no cost recorded)`,
  ].join('\n');
}

const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/** `--since 2026-12-16T10:05:00.000Z` or `--since=...`: the time load/run.mjs printed. */
export function sinceFlag(argv: string[]): Date {
  const index = argv.findIndex((arg) => arg.split('=')[0] === '--since');
  const arg = index === -1 ? undefined : argv[index]!;
  const value = arg?.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[index + 1];
  if (index === -1 || !value || !UTC_TIME.test(value) || Number.isNaN(Date.parse(value))) {
    throw new Error('--since takes the UTC time the load run printed, e.g. 2026-12-16T10:05:00Z.');
  }
  return new Date(value);
}
