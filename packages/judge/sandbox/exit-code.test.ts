import { expect, it } from 'vitest';
import { judge } from '../src/index.js';

it('reports an explicit exit 152 as a runtime error, not a time limit', async () => {
  const image = process.env.JUDGE_IMAGE;
  if (!image) throw new Error('JUDGE_IMAGE is required.');
  const result = await judge({
    image,
    source: '#include <cstdlib>\nint main(){std::exit(152);}\n',
    cases: [{ input: '', expectedOutput: '' }],
    cpuSeconds: 1,
    memoryMb: 256,
  });
  expect(result.status).toBe('RE');
});

it('reports a busy program that ignores SIGXCPU as a time limit', async () => {
  const image = process.env.JUDGE_IMAGE;
  if (!image) throw new Error('JUDGE_IMAGE is required.');
  const result = await judge({
    image,
    source:
      '#include <csignal>\nint main(){std::signal(SIGXCPU, SIG_IGN); volatile unsigned x = 0; for (;;) { x = x + 1; }}\n',
    cases: [{ input: '', expectedOutput: '' }],
    cpuSeconds: 1,
    memoryMb: 256,
  });
  expect(result.status).toBe('TLE');
});
