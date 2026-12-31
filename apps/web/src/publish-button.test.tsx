// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { openLab } from './open-lab.js';
import { ReviewQueue } from './ReviewQueue.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const labs = [{ id: 'lab-1', title: 'Lab one' }];
const proposal = {
  id: 'proposal-1',
  submissionId: 'submission-1',
  constraintId: 'constraint-1',
  labId: 'lab-1',
  labTitle: 'Lab one',
  constraint: 'Use a loop',
  deduction: 1,
  verdict: 'violation',
  evidence: [{ line: 1, text: 'first line' }],
  reason: null,
  unsureCause: null,
  decidedBy: 'model',
  decision: null,
  source: 'first line',
};

type Reply = { status: number; body: unknown };

function stubFetch(publishReply: Reply) {
  const mockFetch = vi.fn<typeof fetch>((input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const reply: Reply = url.endsWith('/publish')
      ? publishReply
      : { status: 200, body: [proposal] };
    return Promise.resolve({
      ok: reply.status < 400,
      status: reply.status,
      json: () => Promise.resolve(reply.body),
    } as Response);
  });
  vi.stubGlobal('fetch', mockFetch);
  return mockFetch;
}

const calls = (mockFetch: ReturnType<typeof stubFetch>, url: string) =>
  mockFetch.mock.calls.filter(([input]) => input === url);

it('the TA publishes after confirming, and the lab shows Published', async () => {
  const mockFetch = stubFetch({
    status: 200,
    body: {
      labId: 'lab-1',
      publishedAt: '2026-12-18T09:00:00.000Z',
      decisions: 3,
      deductedConstraints: 1,
    },
  });
  render(<ReviewQueue classId="class-1" token="test-token" labs={labs} />);
  await openLab();
  await screen.findByText(/Use a loop/);

  fireEvent.click(screen.getByRole('button', { name: 'Publish Lab one' }));
  expect(screen.getByText(/Grades become final/)).toBeTruthy();
  expect(calls(mockFetch, '/v1/labs/lab-1/publish')).toHaveLength(0);

  fireEvent.click(screen.getByRole('button', { name: 'Confirm publish' }));
  const published = await screen.findByText(/Published at/);
  expect(published.textContent).toMatch(/3 decisions, 1 deduction/);
  const call = calls(mockFetch, '/v1/labs/lab-1/publish')[0];
  expect(call?.[1]?.method).toBe('POST');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save decision' }).disabled).toBe(
    true,
  );
  expect(screen.queryByRole('button', { name: 'Publish Lab one' })).toBeNull();
});

it('a blocked Publish shows the pending counts and refreshes the queue', async () => {
  const mockFetch = stubFetch({
    status: 409,
    body: {
      type: 'https://leetkob.example/problems/publish-blocked',
      title: 'Publish blocked',
      status: 409,
      detail: '2 verdicts have no TA decision.',
      pending: { unreviewed: 2, pipeline: 0, judgeFailed: 0, sampleAdded: false },
    },
  });
  render(<ReviewQueue classId="class-1" token="test-token" labs={labs} />);
  await openLab();
  await screen.findByText(/Use a loop/);
  expect(calls(mockFetch, '/v1/classes/class-1/reviews')).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Publish Lab one' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm publish' }));

  const row = screen.getByRole('group', { name: 'Lab one' });
  expect((await within(row).findByRole('alert')).textContent).toContain(
    '2 verdicts have no TA decision.',
  );
  expect(calls(mockFetch, '/v1/classes/class-1/reviews')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Publish Lab one' })).toBeTruthy();
});

it('Cancel sends nothing', async () => {
  const mockFetch = stubFetch({ status: 200, body: {} });
  render(<ReviewQueue classId="class-1" token="test-token" labs={labs} />);
  await openLab();
  await screen.findByText(/Use a loop/);

  fireEvent.click(screen.getByRole('button', { name: 'Publish Lab one' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(screen.queryByText(/Grades become final/)).toBeNull();
  expect(calls(mockFetch, '/v1/labs/lab-1/publish')).toHaveLength(0);
});
