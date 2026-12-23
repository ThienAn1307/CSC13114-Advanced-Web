// What the A8 gauges read from the database: the two queues, and the model calls per lab.
import { sql } from 'drizzle-orm';
import type { LabSpend, QueueName, QueueReading } from '../../telemetry/src/metrics.js';
import type { Database } from './submission-data.js';

/** Unfinished jobs per queue, and the age of the oldest, on the database's clock. */
export async function readQueues(db: Database): Promise<QueueReading[]> {
  const { rows } = await db.execute<{ queue: QueueName; depth: number; oldest: number }>(sql`
    select 'judge' as queue, count(*)::int as depth,
           coalesce(extract(epoch from now() - min(received_at)), 0)::float8 as oldest
      from submissions where status in ('queued', 'judging')
    union all
    select 'check', count(*)::int,
           coalesce(extract(epoch from now() - min(created_at)), 0)::float8
      from check_jobs where status in ('queued', 'checking')`);
  return rows.map(({ queue, depth, oldest }) => ({
    queue,
    depth,
    oldestAgeSeconds: Math.max(0, oldest),
  }));
}

/** Per lab: the model calls the cap counts (every logged call, D8) and their list price. */
export async function readModelSpend(db: Database): Promise<LabSpend[]> {
  const { rows } = await db.execute<{
    lab_id: string;
    calls: number;
    nano: number;
    own_cap: number | null;
  }>(sql`
    select c.lab_id, count(*)::int as calls, coalesce(sum(c.cost_nano_usd), 0)::float8 as nano,
           l.max_model_calls as own_cap
      from model_calls c join labs l on l.id = c.lab_id group by c.lab_id, l.max_model_calls`);
  return rows.map(({ lab_id, calls, nano, own_cap }) => ({
    labId: lab_id,
    calls,
    spendUsd: nano / 1e9,
    ownCap: own_cap,
  }));
}
