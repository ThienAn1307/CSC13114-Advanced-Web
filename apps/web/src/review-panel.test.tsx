// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { openLab } from './open-lab.js';
import { ReviewQueue } from './ReviewQueue.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const verdict = {
  id: 'proposal-1',
  submissionId: 'submission-1',
  labId: 'lab-1',
  labTitle: 'Lab one',
  constraint: 'Do not use `std::sort`.',
  deduction: 1,
  verdict: 'violation',
  evidence: [{ line: 2, text: 'std::sort(a, b);' }],
  reason: 'Banned name in the code.',
  unsureCause: null,
  decidedBy: 'hard-rule',
  decision: null,
  source: 'int main() {\nstd::sort(a, b);\n}',
};

/** The one verdict of the opened lab. */
async function show(change: object = {}, publishedAt?: string) {
  const body = [{ ...verdict, ...change }];
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response),
    ),
  );
  const lab = { id: 'lab-1', title: 'Lab one', ...(publishedAt && { publishedAt }) };
  render(<ReviewQueue classId="class-1" token="test-token" labs={[lab]} />);
  await openLab();
  return (await screen.findByRole('heading', { name: /std::sort/ })).closest('article')!;
}
const panelTitle = (item: HTMLElement) =>
  item.querySelector('form')!.firstElementChild!.textContent;

it('a verdict that waits for a TA says so, and asks for a decision', async () => {
  const item = await show();
  expect(item.className).toBe('review-item waiting');
  expect(within(item).getByRole('heading', { level: 4, name: 'Your decision' })).toBeTruthy();
  expect(panelTitle(item)).toBe('Your decision');
});

it.each(['violation', 'pass'])(
  'a decided %s has its own state and can change',
  async (decision) => {
    const item = await show({ decision });
    expect(item.className).toBe(`review-item ${decision}`);
    expect(panelTitle(item)).toBe('Change your decision');
  },
);

it('a pass outside the review queue has no state', async () => {
  const item = await show({ verdict: 'pass', queued: false });
  expect(item.className).toBe('review-item');
  expect(panelTitle(item)).toBe('Your decision');
});

it.each([
  ['violation', 'Final decision: Violation'],
  ['pass', 'Final decision: Pass'],
  [null, 'Final decision: none'],
])('in a published lab the decision %s is final', async (decision, title) => {
  const item = await show({ decision }, '2026-12-31T02:00:00.000Z');
  expect(panelTitle(item)).toBe(title);
  const save = within(item).getByRole<HTMLButtonElement>('button', { name: 'Save decision' });
  expect(save.disabled).toBe(true);
});
