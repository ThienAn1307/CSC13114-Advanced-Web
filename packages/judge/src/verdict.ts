import type { ContainerResult } from './docker.js';

export type JudgeStatus = 'AC' | 'WA' | 'TLE' | 'MLE' | 'RE' | 'CE';

/** judge-supervisor exits with this when the program used up its CPU time. */
export const TIME_LIMIT_EXIT = 152;
/** judge-supervisor exits with this when the kernel killed the program for using too much memory. */
export const MEMORY_LIMIT_EXIT = 153;

type Execution = Pick<
  ContainerResult,
  'stdout' | 'exitCode' | 'oomKilled' | 'wallTimedOut' | 'outputExceeded'
>;

/** Decides one test's status from how its container finished. */
export function testVerdict(execution: Execution, expectedOutput: string): JudgeStatus {
  const tokens = (value: string) => (value.trim() ? value.trim().split(/\s+/) : []);
  const actual = tokens(execution.stdout.toString('utf8'));
  const expected = tokens(expectedOutput);
  // Docker's flag alone is not enough: it can arrive after the container has already exited.
  if (execution.oomKilled || execution.exitCode === MEMORY_LIMIT_EXIT) return 'MLE';
  if (execution.wallTimedOut || execution.exitCode === TIME_LIMIT_EXIT) return 'TLE';
  if (execution.outputExceeded) return 'RE';
  if (execution.exitCode !== 0) return 'RE';
  if (actual.length !== expected.length || actual.some((token, index) => token !== expected[index]))
    return 'WA';
  return 'AC';
}
