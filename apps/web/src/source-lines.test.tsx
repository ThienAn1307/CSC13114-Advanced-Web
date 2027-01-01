// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { openLab } from './open-lab.js';
import { ReviewQueue } from './ReviewQueue.js';
import { SourceLines } from './SourceLines.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const source = Array.from({ length: 12 }, (_, index) => `step${index + 1}();`).join('\n');
const proposal = {
  id: 'p1',
  submissionId: 's1',
  labId: 'lab-1',
  labTitle: 'Loops',
  constraint: 'Use a loop',
  deduction: 1,
  verdict: 'violation',
  evidence: [{ line: 10, text: 'step10();' }],
  reason: 'No loop in the code.',
  unsureCause: null,
  decidedBy: 'model',
  decision: null,
  source,
};

async function open() {
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(Response.json([proposal])));
  vi.stubGlobal('fetch', fetchMock);
  render(<ReviewQueue classId="c" token="session" />);
  await openLab();
  const code = within(await screen.findByRole('group', { name: 'Submission source' }));
  const line = (number: number) => code.getByRole('button', { name: `${number} step${number}();` });
  const field = screen.getByLabelText<HTMLInputElement>('Evidence line numbers');
  return { fetchMock, code, line, field };
}
const pressed = (element: HTMLElement) => element.getAttribute('aria-pressed') === 'true';

it('the code is in view and marks the proposed evidence line', async () => {
  const { code, line } = await open();
  expect(code.getAllByRole('button')).toHaveLength(12);
  expect(code.getAllByRole('button').filter(pressed)).toEqual([line(10)]);
});

it('a click on a line adds it as evidence in number order, a second click removes it', async () => {
  const { line, field } = await open();
  fireEvent.click(line(2));
  expect(field.value).toBe('2, 10');
  expect(pressed(line(2))).toBe(true);
  fireEvent.click(line(10));
  expect(field.value).toBe('2');
  expect(pressed(line(10))).toBe(false);
});

it('a typed line number marks its line, and a wrong one marks nothing', async () => {
  const { code, line, field } = await open();
  fireEvent.change(field, { target: { value: '3, x, 99' } });
  expect(code.getAllByRole('button').filter(pressed)).toEqual([line(3)]);
});

it('a number the form refuses, such as 5.0, does not mark a line, and a click still adds the line', async () => {
  const { code, line, field } = await open();
  fireEvent.change(field, { target: { value: '5.0, 1e1' } });
  expect(code.getAllByRole('button').filter(pressed)).toEqual([]);
  fireEvent.click(line(5));
  expect(pressed(line(5))).toBe(true);
});

it('a clicked line is what the decision sends', async () => {
  const { fetchMock, line } = await open();
  fireEvent.click(line(10));
  fireEvent.click(line(4));
  fireEvent.change(screen.getByLabelText('Decision'), { target: { value: 'violation' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
  await waitFor(() =>
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true),
  );
  const body = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')![1]!.body as string;
  expect(JSON.parse(body)).toMatchObject({ evidence: [{ line: 4, text: 'step4();' }] });
});

it('the code is one Tab stop, and the arrow keys move between its lines', async () => {
  const { code, line } = await open();
  const stops = () => code.getAllByRole('button').filter((button) => button.tabIndex === 0);
  expect(stops()).toEqual([line(10)]);
  line(10).focus();
  fireEvent.keyDown(line(10), { key: 'ArrowDown' });
  expect(document.activeElement).toBe(line(11));
  expect(stops()).toEqual([line(11)]);
  fireEvent.keyDown(line(11), { key: 'ArrowDown' });
  fireEvent.keyDown(line(12), { key: 'ArrowDown' });
  expect(document.activeElement).toBe(line(12));
  fireEvent.keyDown(line(12), { key: 'ArrowUp' });
  expect(document.activeElement).toBe(line(11));
});

it('with no line chosen, Tab stops at the first line of the code', () => {
  render(<SourceLines lines={['one', 'two', 'three']} selected={new Set()} onToggle={() => {}} />);
  expect(screen.getAllByRole('button').map((button) => button.tabIndex)).toEqual([0, -1, -1]);
});
