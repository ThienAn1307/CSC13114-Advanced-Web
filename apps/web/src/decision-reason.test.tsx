// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LabResult } from './LabResult.js';
import { ReviewQueue } from './ReviewQueue.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const violation = {
  id: 'proposal-1',
  submissionId: 'submission-1',
  constraintId: 'constraint-1',
  labId: 'lab-1',
  labTitle: 'Lab one',
  constraint: 'Do not use `std::sort`.',
  deduction: 1,
  verdict: 'violation',
  evidence: [{ line: 1, text: 'std::sort(a, b);' }],
  reason: 'Banned name in the code: line 1 uses std::sort.',
  unsureCause: null,
  decidedBy: 'hard-rule',
  decision: null,
  source: 'std::sort(a, b);',
};

function stub(body: unknown) {
  const mockFetch = vi.fn<typeof fetch>((_input, init) =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(init?.method === 'POST' ? {} : body),
    } as Response),
  );
  vi.stubGlobal('fetch', mockFetch);
  return () =>
    mockFetch.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([, init]) => JSON.parse(init!.body as string) as unknown);
}

async function openCard(proposal: object) {
  const posts = stub([proposal]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  const reason = await screen.findByLabelText<HTMLTextAreaElement>('Reason for the student');
  return { posts, reason };
}

function save(decision: 'pass' | 'violation') {
  fireEvent.change(screen.getByLabelText('Decision'), { target: { value: decision } });
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
}

it('starts with the reason of a proposed violation and sends what the TA leaves there', async () => {
  const { posts, reason } = await openCard(violation);
  expect(reason.value).toBe(violation.reason);
  fireEvent.change(reason, { target: { value: 'Line 1 calls std::sort.' } });
  save('violation');
  await screen.findByText('Decision saved.');
  expect(posts()).toEqual([
    { decision: 'violation', evidence: violation.evidence, reason: 'Line 1 calls std::sort.' },
  ]);
});

it.each(['unsure', 'pass'])(
  'starts empty for a proposed %s, whose reason may disagree',
  async (verdict) => {
    const { reason } = await openCard({ ...violation, verdict, reason: 'It looks fine.' });
    expect(reason.value).toBe('');
  },
);

it('does not save a violation without a reason', async () => {
  const { posts, reason } = await openCard({ ...violation, reason: null });
  fireEvent.change(reason, { target: { value: '  ' } });
  save('violation');
  const error = await screen.findByText('A violation needs a reason. The student reads it.');
  expect(reason.getAttribute('aria-describedby')).toBe(error.id);
  expect(posts()).toEqual([]);
});

it('cuts a long list of lines to whole entries and says how many are left out', async () => {
  const entries = Array.from({ length: 100 }, (_, i) => `line ${i + 1} uses std::sort`);
  const { posts, reason } = await openCard({
    ...violation,
    reason: `Banned name in the code: ${entries.join('; ')}.`,
  });
  expect(reason.value.length).toBeLessThanOrEqual(1000);
  const kept = reason.value.split('; ').length - 1;
  expect(reason.value).toMatch(
    new RegExp(`line ${kept} uses std::sort; and ${100 - kept} more\\.$`),
  );
  save('violation');
  await screen.findByText('Decision saved.');
  expect(posts()).toHaveLength(1);
});

it('starts with the reason saved earlier when the queue is opened again', async () => {
  const { reason } = await openCard({
    ...violation,
    decision: 'violation',
    history: [
      {
        reviewerId: 'ta-1',
        previousDecision: null,
        decision: 'violation',
        reason: 'My own words.',
        recordedAt: '2026-12-29T00:00:00.000Z',
      },
    ],
  });
  expect(reason.value).toBe('My own words.');
});

it.each([
  ['Line 1 calls std::sort.', 'Reason: Line 1 calls std::sort.'],
  [null, 'Reason: none was recorded.'],
])('the published result shows the reason %s', async (reason, text) => {
  stub({
    labId: 'lab-1',
    publishedAt: '2026-12-29T00:00:00.000Z',
    submissionId: 'submission-1',
    judgeStatus: 'AC',
    mark: 900,
    constraints: [
      {
        constraintId: 'constraint-1',
        text: violation.constraint,
        decision: 'violation',
        evidence: violation.evidence,
        reason,
        deduction: 100,
        appeal: null,
      },
    ],
  });
  render(<LabResult labId="lab-1" token="test-token" hasSubmission />);
  expect(await screen.findByText(text)).toBeTruthy();
});
