import { describe, expect, it } from 'vitest';
import { summarize } from '../report.mjs';

const T0 = Date.parse('2026-12-16T10:00:00.000Z');
const SECOND = 1000;

/** One student's accepted submission and its final state, as run.mjs logs them. */
function judgedRun(student, sentAt, finalAt) {
  const key = `key-${student}`;
  const id = `id-${student}`;
  return [
    { type: 'send', student, key, at: sentAt, status: 202, id },
    { type: 'poll', student, key, id, at: finalAt, status: 200, state: 'judged' },
  ];
}

describe('load report', () => {
  it('p50 and p95 from the submit-to-result times', () => {
    // 20 submissions, all sent at T0, the i-th judged i seconds later.
    const events = [];
    for (let i = 1; i <= 20; i++) events.push(...judgedRun(`s${i}`, T0, T0 + i * SECOND));

    const summary = summarize(events);

    // Nearest rank: p50 is the 10th of 20 sorted times, p95 the 19th.
    expect(summary.p50Ms).toBe(10 * SECOND);
    expect(summary.p95Ms).toBe(19 * SECOND);
    expect(summary.accepted).toBe(20);
    expect(summary.final).toBe(20);
    expect(summary.judged).toBe(20);
    expect(summary.drainMs).toBe(20 * SECOND);
    expect(summary.firstSendAt).toBe('2026-12-16T10:00:00.000Z');
    expect(summary.lastSendAt).toBe('2026-12-16T10:00:00.000Z');
    expect(summary.failures).toEqual({});
  });

  it('a submission counted twice when two ids share one key', () => {
    const events = [
      { type: 'send', student: 's1', key: 'k1', at: T0, status: 202, id: 'id-a' },
      { type: 'send', student: 's1', key: 'k1', at: T0 + SECOND, status: 202, id: 'id-b' },
      ...judgedRun('s2', T0, T0 + 2 * SECOND),
    ];

    const summary = summarize(events);

    expect(summary.createdTwice).toBe(1);
    expect(summary.accepted).toBe(2);
  });

  it('a 429 retried to one submission is not a failure', () => {
    const events = [
      { type: 'send', student: 's1', key: 'k1', at: T0, status: 429 },
      { type: 'send', student: 's1', key: 'k1', at: T0 + 2 * SECOND, status: 202, id: 'id-1' },
      {
        type: 'poll',
        student: 's1',
        key: 'k1',
        id: 'id-1',
        at: T0 + 9 * SECOND,
        status: 200,
        state: 'judged',
      },
    ];

    const summary = summarize(events);

    expect(summary.accepted).toBe(1);
    expect(summary.judged).toBe(1);
    expect(summary.createdTwice).toBe(0);
    expect(summary.failures).toEqual({});
    expect(summary.serverErrors).toBe(0);
    expect(summary.retried429).toBe(1);
    // Timed from the first attempt, so the wait after the 429 counts.
    expect(summary.p50Ms).toBe(9 * SECOND);
    expect(summary.lastSendAt).toBe('2026-12-16T10:00:00.000Z');
  });
});
