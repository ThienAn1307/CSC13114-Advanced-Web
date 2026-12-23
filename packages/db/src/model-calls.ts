import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { labs, modelCalls } from './schema.js';
import type { Database } from './submission-data.js';

export interface CallStart {
  submissionId: string;
  labId: string;
  constraintId: string;
  attempt: number;
  model: string;
  prompt: string;
}

export interface CallEnd {
  model: string;
  requestId?: string;
  tokensIn?: number;
  tokensOut?: number;
  costNanoUsd?: number;
  ms: number;
  outcome: 'answered' | 'bad-schema' | 'evidence-mismatch' | 'timeout' | 'model-error';
  error?: string;
}

/** The call log (D14), which is also what the caps on calls per lab and per day count (D8). */
export class ModelCallLog {
  constructor(private readonly db: Database) {}

  /**
   * Writes the row of a call about to be made and returns its id, or null when the lab has used
   * its calls, or the whole deployment has used its calls of the last 24 hours (D8). One lock for
   * the deployment makes counting and inserting one step for calls at the same moment, in any lab.
   */
  async start(
    call: CallStart,
    maxCallsPerLab: number,
    maxCallsPerDay: number,
  ): Promise<string | null> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('model-calls', 0))`);
      // The database's clock, so the count does not depend on the worker's.
      const [used] = await tx
        .select({
          lab: sql<number>`(count(*) filter (where ${modelCalls.labId} = ${call.labId}))::int`,
          day: sql<number>`(count(*) filter (where ${modelCalls.startedAt} > now() - interval '24 hours'))::int`,
        })
        .from(modelCalls);
      const [lab] = await tx
        .select({ ownCap: labs.maxModelCalls })
        .from(labs)
        .where(eq(labs.id, call.labId));
      // A lab's own cap can only lower the cap every lab has (D28).
      const labCap = Math.min(lab?.ownCap ?? maxCallsPerLab, maxCallsPerLab);
      if (used!.lab >= labCap || used!.day >= maxCallsPerDay) return null;
      const id = randomUUID();
      await tx.insert(modelCalls).values({ id, ...call });
      return id;
    });
  }

  async finish(id: string, end: CallEnd): Promise<void> {
    await this.db.update(modelCalls).set(end).where(eq(modelCalls.id, id));
  }
}
