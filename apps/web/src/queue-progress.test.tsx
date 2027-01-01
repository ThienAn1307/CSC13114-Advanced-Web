// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { openLab } from './open-lab.js';
import { ReviewQueue } from './ReviewQueue.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const item = {
  id: 'proposal-1',
  submissionId: 'submission-1',
  constraintId: 'constraint-1',
  labId: 'lab-1',
  labTitle: 'Lab one',
  constraint: 'Implement merge sort yourself.',
  deduction: 2,
  verdict: 'unsure',
  evidence: [],
  reason: null,
  unsureCause: 'model-off',
  decidedBy: 'guardrail',
  decision: null,
  source: 'int main() {}',
};
const recursion = { ...item, id: 'proposal-2', constraint: 'Use recursion.' };
const decided = { ...item, id: 'proposal-3', constraint: 'Use a loop.', decision: 'pass' };

const ok = (body: unknown) =>
  ({ ok: true, status: 200, json: () => Promise.resolve(body) }) as Response;

/** Each GET of the queue answers the next list; the last one repeats. A POST answers {}. */
function stub(...lists: unknown[][]) {
  let call = 0;
  const mockFetch = vi.fn<typeof fetch>((_input, init) =>
    Promise.resolve(
      init?.method === 'POST' ? ok({}) : ok(lists[Math.min(call++, lists.length - 1)]),
    ),
  );
  vi.stubGlobal('fetch', mockFetch);
  return mockFetch;
}

const card = (heading: RegExp) =>
  screen.getByRole('heading', { name: heading }).closest('article')!;

it('the queue says how many items are not reviewed yet', async () => {
  stub([item, recursion, decided]);
  render(<ReviewQueue classId="class-1" token="test-token" />);

  expect(await screen.findByText('Not reviewed: 2 of 3')).toBeTruthy();
});

it('each item says Not reviewed or Reviewed in words', async () => {
  stub([item, decided]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  await screen.findByText('Not reviewed: 1 of 2');

  expect(within(card(/merge sort/)).getByText('Not reviewed')).toBeTruthy();
  expect(within(card(/a loop/)).getByText('Reviewed')).toBeTruthy();
});

it('saving a decision updates the count', async () => {
  stub([item, recursion, decided], [{ ...item, decision: 'pass' }, recursion, decided]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  await screen.findByText('Not reviewed: 2 of 3');

  const merge = card(/merge sort/);
  fireEvent.change(within(merge).getByLabelText('Decision'), { target: { value: 'pass' } });
  fireEvent.click(within(merge).getByRole('button', { name: 'Save decision' }));

  expect(await screen.findByText('Not reviewed: 1 of 3')).toBeTruthy();
});
