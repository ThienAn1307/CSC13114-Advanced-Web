import { describe, expect, it } from 'vitest';
import { testVerdict } from './verdict.js';

const finished = (overrides: Partial<Parameters<typeof testVerdict>[0]> = {}) => ({
  stdout: Buffer.from('42\n'),
  exitCode: 0,
  oomKilled: false,
  wallTimedOut: false,
  outputExceeded: false,
  ...overrides,
});

describe('testVerdict', () => {
  it('accepts matching output and reports different output as a wrong answer', () => {
    expect(testVerdict(finished(), '42')).toBe('AC');
    expect(testVerdict(finished(), '43')).toBe('WA');
  });

  it('reports MLE when Docker saw the out-of-memory kill', () => {
    expect(testVerdict(finished({ exitCode: 1, oomKilled: true }), '42')).toBe('MLE');
  });

  it('reports MLE from the supervisor exit code when Docker missed the out-of-memory kill', () => {
    // Docker sets State.OOMKilled from an asynchronous event that can arrive after the exit,
    // so the supervisor's own reading of the cgroup's oom_kill counter must be enough.
    expect(testVerdict(finished({ exitCode: 153, oomKilled: false }), '')).toBe('MLE');
  });

  it('reports TLE for a wall timeout or the supervisor time-limit exit code', () => {
    expect(testVerdict(finished({ wallTimedOut: true, exitCode: 137 }), '42')).toBe('TLE');
    expect(testVerdict(finished({ exitCode: 152 }), '42')).toBe('TLE');
  });

  it('reports RE for a non-zero exit or too much output', () => {
    expect(testVerdict(finished({ exitCode: 1 }), '42')).toBe('RE');
    expect(testVerdict(finished({ outputExceeded: true }), '42')).toBe('RE');
  });
});
