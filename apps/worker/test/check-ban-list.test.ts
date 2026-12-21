// Review of #62: a ban list the hard rules cannot decide still goes to the model. `##` in a macro can
// spell a banned name, so decideBanList() answers null there and check() asks the model; the worker
// must not turn that into "model off".
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { Verdict } from '../../../packages/checker/src/check.ts';
import type { Model } from '../../../packages/checker/src/model.ts';
import type { CheckQueue, CheckTask, Claim } from '../../../packages/db/src/job-queue.js';
import type { ModelCallLog } from '../../../packages/db/src/model-calls.js';
import { checkNext } from '../src/check-worker.js';

const BAN = 'Do not use `std::sort`.';
const PASTED = [
  '#include <algorithm>',
  '#define J(a, b) a##b',
  'int a[3];',
  'int main() { std::J(so, rt)(a, a + 3); }',
  '',
].join('\n');
const PLAIN = '#include <algorithm>\nint a[3];\nint main() { std::sort(a, a + 3); }\n';

async function checked(source: string) {
  const claim: Claim = { submissionId: randomUUID(), token: randomUUID(), attempts: 1 };
  const task: CheckTask = {
    labId: randomUUID(),
    source,
    statement: 'Sort three numbers.',
    constraints: [{ id: randomUUID(), text: BAN, deduction: 1 }],
    student: { name: 'Student', email: '23120000@student.leetkob.test' },
  };
  const stored: Verdict[] = [];
  const queue = {
    claim: () => Promise.resolve(claim),
    task: () => Promise.resolve(task),
    renew: () => Promise.resolve(true),
    complete: (_claim: Claim, verdicts: Verdict[]) => {
      stored.push(...verdicts);
      return Promise.resolve(true);
    },
  } as unknown as CheckQueue;
  const calls = {
    start: () => Promise.resolve(randomUUID()),
    finish: () => Promise.resolve(),
  } as unknown as ModelCallLog;
  const complete = vi.fn<Model['complete']>(() =>
    Promise.resolve({
      text: JSON.stringify({
        verdict: 'violation',
        evidence: [{ line: 4, text: 'int main() { std::J(so, rt)(a, a + 3); }' }],
        reason: 'The macro pastes so and rt into std::sort.',
      }),
      requestId: 'req-ban-1',
      model: 'fake-model',
      tokensIn: 1,
      tokensOut: 1,
    }),
  );
  const step = await checkNext({
    queue,
    calls,
    model: { name: 'fake-model', complete },
    timeoutMs: 1000,
    maxCallsPerLab: 10,
    maxCallsPerDay: 10,
    leaseMs: 60_000,
    heartbeatMs: 20_000,
    retryMs: 30_000,
    log: () => {},
  });
  expect(step).toBe('checked');
  return { complete, verdict: stored[0]! };
}

it('a ban list with `##` in the source is sent to the model', async () => {
  const { complete, verdict } = await checked(PASTED);
  // Twice: the fake answers `violation`, and since D24 a violation is asked a second time.
  expect(complete).toHaveBeenCalledTimes(2);
  expect(verdict).toMatchObject({ verdict: 'violation', decidedBy: 'model' });
  expect(verdict.unsureCause).toBeUndefined();
});

it('a ban list the hard rules decide never reaches the model', async () => {
  const { complete, verdict } = await checked(PLAIN);
  expect(complete).not.toHaveBeenCalled();
  expect(verdict).toMatchObject({ verdict: 'violation', decidedBy: 'hard-rule' });
});
