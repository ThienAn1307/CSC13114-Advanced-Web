// A6 (team-split.md): the judge and check workers write JSON lines through the telemetry logger.
// The queues are fakes, so no database is needed; judgeNext, checkNext, the checker and the logger
// are the real ones.
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { expect, it, vi } from 'vitest';
import type { Model } from '../../../packages/checker/src/model.ts';
import type {
  CheckQueue,
  CheckTask,
  Claim,
  JudgeQueue,
  JudgeTask,
} from '../../../packages/db/src/job-queue.js';
import type { ModelCallLog } from '../../../packages/db/src/model-calls.js';
import { createLogger, logLine } from '../../../packages/telemetry/src/logger.ts';
import type { Service } from '../../../packages/telemetry/src/logger.ts';
import { checkNext } from '../src/check-worker.js';
import { judgeNext } from '../src/judge-worker.js';
import { runLoop } from '../src/run-loop.js';

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
// Fake values only: each one goes through the worker and must not come out in a log line.
const MODEL_KEY = `AIzaFAKE${randomUUID().replaceAll('-', '')}`;
const NAME = 'Nguyen Van Loggable';
const STUDENT_NUMBER = '23120999';
const EMAIL = `${STUDENT_NUMBER}@student.leetkob.test`;
const SOURCE = `// ${NAME}, ${STUDENT_NUMBER}\nint main() { return 0; }\n`;
const STATEMENT = 'Read two numbers, print their sum. Secret statement words.';
const CONSTRAINT = 'Use recursion for the main loop, in a function of your own.';

function logger(service: Service) {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      done();
    },
  });
  const log = createLogger(service, sink);
  return { lines, log: (msg: string, fields?: { submissionId?: string }) => log.info(msg, fields) };
}

const claimOf = (): Claim => ({ submissionId: randomUUID(), token: randomUUID(), attempts: 1 });

it.each(['judged', 'sandbox-error'] as const)(
  'every line is JSON with level, time, service and the submission id (judge, %s)',
  async (outcome) => {
    const claim = claimOf();
    // One case: a lab with none is failed before the sandbox, on a path these tests do not cover.
    const task: JudgeTask = {
      source: SOURCE,
      cases: [{ input: '1 2\n', expectedOutput: '3\n' }],
      cpuSeconds: 1,
      memoryMb: 64,
    };
    const queue = {
      claim: () => Promise.resolve(claim),
      task: () => Promise.resolve(task),
      renew: () => Promise.resolve(true),
      complete: () => Promise.resolve(true),
      giveUp: () => Promise.resolve('retry'),
    } as unknown as JudgeQueue;
    const { lines, log } = logger('judge');
    await judgeNext({
      queue,
      judge: () =>
        outcome === 'judged'
          ? Promise.resolve({ status: 'AC', tests: [] })
          : Promise.reject(new Error(`sandbox said ${SOURCE}`)),
      image: 'judge:test',
      leaseMs: 60_000,
      heartbeatMs: 20_000,
      retryMs: 30_000,
      log,
    });

    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(line).toMatchObject({
      level: 'info',
      service: 'judge',
      submissionId: claim.submissionId,
    });
    expect(line.time).toMatch(ISO_UTC);
    expect(lines[0]).not.toContain(NAME);
    expect(lines[0]).not.toContain(STUDENT_NUMBER);
  },
);

it("never writes the model key, a student's name, email or id, or the prompt", async () => {
  vi.stubEnv('GEMINI_API_KEY', MODEL_KEY);
  const claim = claimOf();
  const task: CheckTask = {
    labId: randomUUID(),
    source: SOURCE,
    statement: STATEMENT,
    constraints: [{ id: randomUUID(), text: CONSTRAINT, deduction: 1 }],
    student: { name: NAME, email: EMAIL },
  };
  const queue = {
    claim: () => Promise.resolve(claim),
    task: () => Promise.resolve(task),
    renew: () => Promise.resolve(true),
    complete: () => Promise.resolve(true),
    giveUp: () => Promise.resolve('retry'),
  } as unknown as CheckQueue;
  const calls = {
    start: () => Promise.resolve(randomUUID()),
    finish: () => Promise.resolve(),
  } as unknown as ModelCallLog;
  const prompts: string[] = [];
  // The model fails with the prompt and the key in its error, the worst a provider can send back.
  const model: Model = {
    name: 'fake-model',
    complete: (request) => {
      prompts.push(request.prompt);
      return Promise.reject(new Error(`400 for key ${MODEL_KEY}: ${request.prompt}`));
    },
  };
  const { lines, log } = logger('check');
  await checkNext({
    queue,
    calls,
    model,
    timeoutMs: 1000,
    maxCallsPerLab: 10,
    maxCallsPerDay: 10,
    leaseMs: 60_000,
    heartbeatMs: 20_000,
    retryMs: 30_000,
    log,
  });
  vi.unstubAllEnvs();

  expect(prompts.length).toBeGreaterThan(0);
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    expect(JSON.parse(line)).toMatchObject({ service: 'check', submissionId: claim.submissionId });
  }
  const output = lines.join('\n');
  for (const secret of [MODEL_KEY, NAME, STUDENT_NUMBER, EMAIL, STATEMENT, CONSTRAINT]) {
    expect(output).not.toContain(secret);
  }
  for (const prompt of prompts) expect(output).not.toContain(prompt.slice(0, 40));
});

// Review of #61: a retry is a warning and a failure an error, so an alert on level can fire. The
// entry files pass the same logLine(createLogger(...)) as these tests.
function leveled(service: Service) {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      done();
    },
  });
  const levels = () =>
    lines.map((line) => {
      const { msg, level } = JSON.parse(line) as { msg: string; level: string };
      return `${msg}:${level}`;
    });
  return { lines, levels, log: logLine(createLogger(service, sink)) };
}

it.each([
  ['retry', 'warn'],
  ['failed', 'error'],
] as const)(
  'a sandbox error that will be tried again is a warning, a last one an error (%s)',
  async (result, level) => {
    const claim = claimOf();
    const queue = {
      claim: () => Promise.resolve(claim),
      task: () =>
        Promise.resolve({
          source: SOURCE,
          cases: [{ input: '', expectedOutput: '' }],
          cpuSeconds: 1,
          memoryMb: 64,
        }),
      renew: () => Promise.resolve(true),
      giveUp: () => Promise.resolve(result),
    } as unknown as JudgeQueue;
    const { levels, log } = leveled('judge');
    await judgeNext({
      queue,
      judge: () => Promise.reject(new Error('sandbox broke')),
      image: 'judge:test',
      leaseMs: 60_000,
      heartbeatMs: 20_000,
      retryMs: 30_000,
      log,
    });
    expect(levels()).toEqual([`sandbox-error:${level}`]);
  },
);

it('a check error is a warning, and its error text, which may quote the prompt, is not logged', async () => {
  vi.stubEnv('GEMINI_API_KEY', MODEL_KEY);
  const claim = claimOf();
  const task: CheckTask = {
    labId: randomUUID(),
    source: SOURCE,
    statement: STATEMENT,
    constraints: [{ id: randomUUID(), text: CONSTRAINT, deduction: 1 }],
    student: { name: NAME, email: EMAIL },
  };
  const prompts: string[] = [];
  const queue = {
    claim: () => Promise.resolve(claim),
    task: () => Promise.resolve(task),
    renew: () => Promise.resolve(true),
    // The worst case: storing fails with everything the call had in its message.
    complete: () =>
      Promise.reject(new Error(`could not store ${prompts.join(' ')} key ${MODEL_KEY} ${EMAIL}`)),
    giveUp: () => Promise.resolve('retry'),
  } as unknown as CheckQueue;
  const calls = {
    start: () => Promise.resolve(randomUUID()),
    finish: () => Promise.resolve(),
  } as unknown as ModelCallLog;
  const model: Model = {
    name: 'fake-model',
    complete: (request) => {
      prompts.push(request.prompt);
      return Promise.resolve({
        text: JSON.stringify({ verdict: 'pass', evidence: [], reason: 'fine' }),
        requestId: 'req-1',
        model: 'fake-model',
        tokensIn: 1,
        tokensOut: 1,
      });
    },
  };
  const { lines, levels, log } = leveled('check');
  await checkNext({
    queue,
    calls,
    model,
    timeoutMs: 1000,
    maxCallsPerLab: 10,
    maxCallsPerDay: 10,
    leaseMs: 60_000,
    heartbeatMs: 20_000,
    retryMs: 30_000,
    log,
  });
  vi.unstubAllEnvs();

  expect(prompts).toHaveLength(1);
  expect(levels()).toEqual(['check-error:warn']);
  const output = lines.join('\n');
  for (const secret of [MODEL_KEY, EMAIL, NAME, prompts[0]!.slice(0, 40)]) {
    expect(output).not.toContain(secret);
  }
});

it('a loop step that throws is an error', async () => {
  const stop = new AbortController();
  const { levels, log } = leveled('judge');
  let calls = 0;
  await runLoop(
    () => {
      calls++;
      if (calls === 1) return Promise.reject(new Error('database down'));
      stop.abort();
      return Promise.resolve('idle');
    },
    { idleMs: 1, signal: stop.signal, log },
  );
  expect(levels()).toEqual(['step failed; trying again:error']);
});
