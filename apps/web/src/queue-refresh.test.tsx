// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openLab } from './open-lab.js';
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

it('an older reload answering last does not undo a newer one', async () => {
  const ok = (body: unknown) =>
    ({ ok: true, status: 200, json: () => Promise.resolve(body) }) as Response;
  const pending: ((response: Response) => void)[] = [];
  let gets = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((_input, init) => {
      if (init?.method === 'POST') return Promise.resolve(ok({}));
      gets += 1;
      if (gets === 1) return Promise.resolve(ok([proposal]));
      return new Promise<Response>((resolve) => pending.push(resolve));
    }),
  );
  render(<ReviewQueue classId="class-1" token="test-token" />);
  const decided = () => screen.getByText('TA decision').nextElementSibling?.textContent;
  await screen.findByText('None yet');

  // A reload (Refresh or a poll) is in flight and read the queue before the decision.
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await openLab();
  // The TA saves a decision: the POST, then the reload that follows it.
  fireEvent.change(screen.getByLabelText('Decision'), { target: { value: 'violation' } });
  fireEvent.change(screen.getByLabelText('Evidence line numbers'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Reason for the student'), {
    target: { value: 'No loop.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
  await vi.waitFor(() => expect(pending).toHaveLength(2));

  await act(async () => {
    pending[1]!(ok([{ ...proposal, decision: 'violation' }]));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(decided()).toBe('Violation'));

  await act(async () => {
    pending[0]!(ok([proposal]));
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(decided()).toBe('Violation');
});

describe('coming back to the page', () => {
  afterEach(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });

  /** jsdom keeps the page visible; an own property shadows its getter for one test. */
  function setVisibility(state: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    fireEvent(document, new Event('visibilitychange'));
  }

  async function renderLoaded() {
    // The 10 s timer must not be what reloads the queue in these tests.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const mockFetch = stubQueue([], [proposal]);
    const view = render(<ReviewQueue classId="class-1" token="test-token" />);
    expect(await screen.findByText('No proposals to review.')).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    return { mockFetch, view };
  }

  it('the queue reloads as soon as the window gets focus', async () => {
    const { mockFetch } = await renderLoaded();

    fireEvent.focus(window);

    expect(await screen.findByText(/Use a loop/)).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('the queue reloads when a hidden tab becomes visible again', async () => {
    const { mockFetch } = await renderLoaded();

    setVisibility('visible');

    expect(await screen.findByText(/Use a loop/)).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('a tab turning hidden does not reload', async () => {
    const { mockFetch } = await renderLoaded();

    setVisibility('hidden');
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('after the queue is gone, focus does not reload it', async () => {
    const { mockFetch, view } = await renderLoaded();

    view.unmount();
    fireEvent.focus(window);

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
