// Review of #62: on SIGTERM the API closes Nest, then sends the spans still in memory, then exits.
// If closing fails, the exit code and one error line must say so, and the spans are still sent.
import { expect, it, vi } from 'vitest';
import type { Logger } from '../../../packages/telemetry/src/logger.js';
import { shutdown } from '../src/main.js';

function fakeLog() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
}

it('closes, then flushes, and exits 0', async () => {
  const order: string[] = [];
  const log = fakeLog();
  const code = await shutdown(
    () => Promise.resolve(void order.push('close')),
    () => Promise.resolve(void order.push('flush')),
    log,
  );
  expect(code).toBe(0);
  expect(order).toEqual(['close', 'flush']);
  expect(log.error).not.toHaveBeenCalled();
});

it('a failed close is logged with a fixed code, still flushes, and exits 1', async () => {
  const flush = vi.fn(() => Promise.resolve());
  const log = fakeLog();
  const code = await shutdown(() => Promise.reject(new Error('pool: secret text')), flush, log);
  expect(code).toBe(1);
  expect(flush).toHaveBeenCalledOnce();
  // The error's own text never reaches the log (A6).
  expect(log.error.mock.calls).toEqual([['shutdown-failed', { cause: 'close' }]]);
});

it('a failed flush is logged and exits 1', async () => {
  const log = fakeLog();
  const code = await shutdown(
    () => Promise.resolve(),
    () => Promise.reject(new Error('collector down')),
    log,
  );
  expect(code).toBe(1);
  expect(log.error.mock.calls).toEqual([['shutdown-failed', { cause: 'flush' }]]);
});
