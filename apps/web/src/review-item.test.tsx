// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { openLab } from './open-lab.js';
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
  evidence: [
    { line: 2, text: 'std::sort(a, b);' },
    { line: 3, text: 'std::sort(c, d);' },
  ],
  reason: 'Banned name in the code.',
  unsureCause: null,
  decidedBy: 'hard-rule',
  decision: null,
  source: 'int main() {\nstd::sort(a, b);\nstd::sort(c, d);\n}',
};
const pass = {
  ...violation,
  id: 'proposal-2',
  constraint: 'Implement merge sort yourself.',
  deduction: 2,
  verdict: 'pass',
  evidence: [],
  reason: null,
  decidedBy: 'model',
};
const unsure = {
  ...pass,
  id: 'proposal-3',
  constraint: 'Use recursion.',
  verdict: 'unsure',
  unsureCause: 'model-off',
  decidedBy: 'guardrail',
};

const ok = (body: unknown) =>
  ({ ok: true, status: 200, json: () => Promise.resolve(body) }) as Response;

function stub(items: unknown[], decision: () => Promise<Response> = () => Promise.resolve(ok({}))) {
  const mockFetch = vi.fn<typeof fetch>((_input, init) =>
    init?.method === 'POST' ? decision() : Promise.resolve(ok(items)),
  );
  vi.stubGlobal('fetch', mockFetch);
  return mockFetch;
}

const card = (heading: RegExp) =>
  screen.getByRole('heading', { name: heading }).closest('article')!;

/** The facts of a card by their label, such as { Deduction: '1 point' }. */
const facts = (heading: RegExp) =>
  Object.fromEntries(
    [...card(heading).querySelectorAll('dt')].map((label) => [
      label.textContent,
      label.nextElementSibling?.textContent,
    ]),
  );

it('a pass proposal shows no deduction and no raw codes', async () => {
  stub([violation, pass, unsure]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  await screen.findAllByText(/TA decision/);

  expect(facts(/merge sort/)).toMatchObject({ Proposed: 'Pass, by the model' });
  expect(facts(/merge sort/)).not.toHaveProperty('Deduction');
  expect(facts(/std::sort/)).toMatchObject({
    Proposed: 'Violation, by a hard rule',
    Deduction: '1 point',
  });
  expect(facts(/recursion/)).toMatchObject({
    Proposed: 'Unsure, by a guardrail',
    Deduction: '2 points',
  });
  expect(screen.getByText('Unsure because the model is turned off.')).toBeTruthy();
  expect(screen.queryByText(/model-off|hard-rule|· guardrail ·/)).toBeNull();
});

it('a violation is prefilled with the evidence lines of the proposal', async () => {
  stub([violation]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  const input = await screen.findByLabelText<HTMLInputElement>('Evidence line numbers');
  expect(input.value).toBe('2, 3');
});

it('Save decision is disabled while its request runs', async () => {
  let answer: (value: Response) => void = () => undefined;
  stub([violation], () => new Promise<Response>((resolve) => (answer = resolve)));
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  await screen.findByText(/TA decision/);

  fireEvent.change(screen.getByLabelText('Decision'), { target: { value: 'violation' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));

  const saving = await screen.findByRole<HTMLButtonElement>('button', { name: 'Saving…' });
  expect(saving.disabled).toBe(true);
  await act(async () => {
    answer(ok({}));
    await Promise.resolve();
  });
  expect(await screen.findByRole('button', { name: 'Save decision' })).toBeTruthy();
});

it('Save decision shows its notice inside the same card', async () => {
  stub([violation, pass]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  await screen.findAllByText(/TA decision/);

  const item = card(/merge sort/);
  fireEvent.change(within(item).getByLabelText('Decision'), { target: { value: 'pass' } });
  fireEvent.click(within(item).getByRole('button', { name: 'Save decision' }));

  expect((await within(item).findByRole('status')).textContent).toBe('Decision saved.');
  expect(within(card(/std::sort/)).queryByRole('status')).toBeNull();
});

it('a line outside the source is named in an error under the line numbers', async () => {
  const mockFetch = stub([violation]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  const input = await screen.findByLabelText<HTMLInputElement>('Evidence line numbers');

  fireEvent.change(screen.getByLabelText('Decision'), { target: { value: 'violation' } });
  fireEvent.change(input, { target: { value: '2, 9' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));

  const error = await screen.findByText('Line 9 is not in the source (lines 1 to 4).');
  expect(input.getAttribute('aria-describedby')).toBe(error.id);
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
  expect(await screen.findByText('A violation needs at least one source line.')).toBeTruthy();
  expect(mockFetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
});

it('a pass decision sends no evidence lines, even when the box was prefilled', async () => {
  const mockFetch = stub([violation]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  await screen.findByLabelText('Evidence line numbers');

  fireEvent.change(screen.getByLabelText('Decision'), { target: { value: 'pass' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));

  await screen.findByText('Decision saved.');
  const post = mockFetch.mock.calls.find(([, init]) => init?.method === 'POST');
  expect(post?.[1]?.body).toBe(JSON.stringify({ decision: 'pass', evidence: [] }));
});

it('a cost-cap unsure is described in words', async () => {
  stub([{ ...unsure, unsureCause: 'cost-cap' }]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  expect(
    await screen.findByText('Unsure because the lab or the deployment has used its model calls.'),
  ).toBeTruthy();
});

it('an unconfirmed unsure says the model did not repeat its violation (D24)', async () => {
  stub([{ ...unsure, unsureCause: 'unconfirmed' }]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  expect(
    await screen.findByText(
      'Unsure because the model found a violation once but not when asked again.',
    ),
  ).toBeTruthy();
});

it('the evidence of the check and of the TA are told apart', async () => {
  const reviewEvidence = [{ line: 3, text: 'std::sort(c, d);' }];
  stub([{ ...violation, decision: 'violation', reviewEvidence }]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  const lines = (side: HTMLElement) =>
    within(side.parentElement!)
      .getAllByRole('listitem')
      .map((line) => line.textContent);

  expect(lines(await screen.findByText('From the check'))).toEqual([
    'Line 2 std::sort(a, b);',
    'Line 3 std::sort(c, d);',
  ]);
  expect(lines(screen.getByText('From the TA'))).toEqual(['Line 3 std::sort(c, d);']);
});

it('the history and the status show no ids', async () => {
  const first = {
    reviewerId: 'f68c029e-dcd4-4a9d-a0ca-e125f92a5cd6',
    previousDecision: null,
    decision: 'violation',
    reason: 'Banned name.',
    recordedAt: '2026-12-31T02:00:00.000Z',
  };
  const history = [first, { ...first, previousDecision: 'violation', decision: 'pass' }];
  stub([{ ...violation, decision: 'pass', history }]);
  render(<ReviewQueue classId="class-1" token="test-token" />);
  await openLab();
  fireEvent.click(screen.getByText('Decision history'));

  expect(screen.getByText(/^Not reviewed → Violation · /)).toBeTruthy();
  expect(screen.getByText(/^Violation → Pass · /)).toBeTruthy();
  expect(card(/std::sort/).textContent).not.toMatch(/f68c029e|submission-1/);
});
