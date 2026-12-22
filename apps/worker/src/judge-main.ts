// The judge worker (D12): claims submissions, judges them in the sandbox, stores the results.
// It can start containers and refuses to start with a model key in its environment.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createDb } from '../../../packages/db/src/client.js';
import { JudgeQueue } from '../../../packages/db/src/job-queue.js';
import { judge } from '../../../packages/judge/src/index.js';
import { createLogger, logLine } from '../../../packages/telemetry/src/logger.ts';
import { stopTracing } from '../../../packages/telemetry/src/tracing.ts';
import { judgeConcurrency, judgeConfig } from './judge-config.js';
import { judgeNext } from './judge-worker.js';
import { runLoop } from './run-loop.js';
import { removeLeftoverSandboxes } from './sandbox-cleanup.js';

const config = judgeConfig(process.env);
const concurrency = judgeConcurrency(process.env);
const handle = createDb(config.databaseUrl);
const queue = new JudgeQueue(handle.db);
const log = logLine(createLogger('judge'));

const stop = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stop.abort());

// Before the first claim: a judge that was killed leaves its sandbox running (D19).
const run = promisify(execFile);
const removed = await removeLeftoverSandboxes(async (args) => {
  const { PATH, HOME, DOCKER_HOST } = process.env;
  const env = { PATH, HOME, DOCKER_HOST };
  return (await run('docker', args, { env, timeout: 60_000, maxBuffer: 1024 * 1024 })).stdout;
});
log('started', { count: removed });
log('judge loops', { count: concurrency });
// D27: `concurrency` loops on one queue; SIGTERM lets each finish its current submission.
await Promise.all(
  Array.from({ length: concurrency }, () =>
    runLoop(
      () =>
        judgeNext({
          queue,
          judge,
          image: config.image,
          leaseMs: 60_000,
          heartbeatMs: 20_000,
          retryMs: 30_000,
          log,
        }),
      { idleMs: 1000, signal: stop.signal, log },
    ),
  ),
);
await handle.close();
log('stopped');
// Last: the spans of the final job are still in memory.
await stopTracing();
