// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReviewQueue } from './ReviewQueue.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('a failed check tells the TA in words that nothing was checked', async () => {
  const proposal = {
    id: 'proposal-1',
    submissionId: 'submission-1',
    constraintId: 'constraint-1',
    labId: 'lab-1',
    labTitle: 'Lab one',
    constraint: 'Use a loop',
    deduction: 1,
    verdict: 'unsure',
    evidence: [],
    reason: null,
    unsureCause: 'check-error',
    decidedBy: 'guardrail',
    decision: null,
    source: 'int main() {}',
  };
  vi.stubGlobal('fetch', () =>
    Promise.resolve({ ok: true, json: () => Promise.resolve([proposal]) } as Response),
  );
  render(<ReviewQueue classId="class-1" token="test-token" />);
  expect(
    await screen.findByText(/the check failed, so this constraint was not checked/),
  ).toBeTruthy();
});
