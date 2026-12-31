// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReviewQueue } from './ReviewQueue.js';

const item = (name: string, decision: 'pass' | 'violation' | null) => ({
  id: name,
  submissionId: `s-${name}`,
  labId: 'lab-1',
  labTitle: 'Loops',
  constraint: name,
  deduction: 1,
  verdict: 'pass',
  evidence: [],
  reason: null,
  unsureCause: null,
  decidedBy: 'model',
  decision,
  source: 'int main() {}',
});
let queue: ReturnType<typeof item>[];
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const order = () =>
  screen
    .getAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent.replace('Loops: ', ''));

const openLab = () => fireEvent.click(screen.getByRole('button', { name: 'Open lab Loops' }));

beforeEach(() => {
  vi.useFakeTimers();
  queue = [item('A', 'pass'), item('B', null), item('C', 'violation'), item('D', null)];
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((_input, init) => {
      if (init?.method === 'POST') queue = queue.map((q) => (q.id === 'B' ? item('B', 'pass') : q));
      return Promise.resolve(Response.json(queue));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('the verdicts that wait for a TA come first, each group in the order of the server', async () => {
  render(<ReviewQueue classId="c" token="t" />);
  await pass(0);
  openLab();
  expect(order()).toEqual(['B', 'D', 'A', 'C']);
});

it('a saved item stays in its place until Refresh', async () => {
  render(<ReviewQueue classId="c" token="t" />);
  await pass(0);
  openLab();
  fireEvent.change(screen.getAllByLabelText('Decision')[0]!, { target: { value: 'pass' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Save decision' })[0]!);
  await pass(10_000);
  expect(screen.getByText('Decision saved.')).toBeTruthy();
  expect(order()).toEqual(['B', 'D', 'A', 'C']);
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await pass(0);
  openLab();
  expect(order()).toEqual(['D', 'A', 'B', 'C']);
});

it('a verdict that arrives by itself goes last and moves nothing', async () => {
  render(<ReviewQueue classId="c" token="t" />);
  await pass(0);
  openLab();
  queue = [item('E', null), ...queue];
  await pass(10_000);
  expect(order()).toEqual(['B', 'D', 'A', 'C', 'E']);
});

it('coming back to the page sorts the queue again', async () => {
  const view = render(<ReviewQueue classId="c" token="t" shown />);
  await pass(0);
  openLab();
  queue = queue.map((q) => (q.id === 'B' ? item('B', 'pass') : q));
  await pass(10_000);
  expect(order()).toEqual(['B', 'D', 'A', 'C']);
  view.rerender(<ReviewQueue classId="c" token="t" shown={false} />);
  view.rerender(<ReviewQueue classId="c" token="t" shown />);
  expect(order()[0]).toBe('D');
});

it('Refresh still sorts when a background reload overtakes it', async () => {
  render(<ReviewQueue classId="c" token="t" />);
  await pass(0);
  queue = queue.map((q) => (q.id === 'B' ? item('B', 'pass') : q));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  fireEvent.focus(window);
  await pass(0);
  openLab();
  expect(order()).toEqual(['D', 'A', 'B', 'C']);
});
