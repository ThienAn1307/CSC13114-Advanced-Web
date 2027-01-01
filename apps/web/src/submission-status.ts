export const submissionLabels: Record<string, string> = {
  queued: 'Queued',
  judging: 'Judging…',
  judged: 'Judged',
  failed: 'Could not be judged',
  AC: 'Accepted',
  WA: 'Wrong answer',
  CE: 'Compile error',
  RE: 'Runtime error',
  TLE: 'Time limit exceeded',
  MLE: 'Memory limit exceeded',
};

/** The colour next to the words above: green is accepted, red is a wrong answer, the rest says nothing about the code. */
export function statusTone(status: string): string {
  if (status === 'AC') return '';
  return ['WA', 'CE', 'RE', 'TLE', 'MLE'].includes(status) ? 'wrong' : 'neutral';
}
