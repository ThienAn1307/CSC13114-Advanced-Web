// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReviewQueue } from './ReviewQueue.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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

/** Each GET of the queue answers the next body in the list; the last one repeats. */
function stubQueue(...bodies: unknown[][]) {
  let call = 0;
  const mockFetch = vi.fn<typeof fetch>(() => {
    const body = bodies[Math.min(call++, bodies.length - 1)];
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(body),
    } as Response);
  });
  vi.stubGlobal('fetch', mockFetch);
  return mockFetch;
}

it('Refresh shows a proposal created after the queue was loaded', async () => {
  stubQueue([], [proposal]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  expect(await screen.findByText('No proposals to review.')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

  expect(await screen.findByText(/Use a loop/)).toBeTruthy();
  expect(screen.getByText(/^Updated /)).toBeTruthy();
});

it('the queue reloads by itself every 10 seconds', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const mockFetch = stubQueue([], [proposal]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  expect(await screen.findByText('No proposals to review.')).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledTimes(1);

  await act(async () => {
    vi.advanceTimersByTime(10_000);
    await Promise.resolve();
  });

  expect(await screen.findByText(/Use a loop/)).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

it('shows Loading… until the first answer, not an empty queue', async () => {
  let answer: (value: Response) => void = () => undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() => new Promise<Response>((resolve) => (answer = resolve))),
  );
  render(<ReviewQueue classId="class-1" token="test-token" />);

  expect(screen.getByText('Loading…')).toBeTruthy();
  expect(screen.queryByText('No proposals to review.')).toBeNull();

  await act(async () => {
    answer({ ok: true, status: 200, json: () => Promise.resolve([]) } as Response);
    await Promise.resolve();
  });
  expect(await screen.findByText('No proposals to review.')).toBeTruthy();
});

it('a failed reload is cleared by the next successful one', async () => {
  let call = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() => {
      call += 1;
      return Promise.resolve(
        call === 2
          ? ({ ok: false, status: 503, json: () => Promise.resolve({}) } as Response)
          : ({ ok: true, status: 200, json: () => Promise.resolve([]) } as Response),
      );
    }),
  );
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await screen.findByText('No proposals to review.');

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Unable to load the review queue',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await vi.waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
});
