// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReviewQueue } from './ReviewQueue.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const lab = (n: number) => ({ id: `lab-${n}`, title: `Lab ${n}` });
const verdict = (id: string, of: ReturnType<typeof lab>, decision: 'pass' | null = null) => ({
  id,
  submissionId: `submission-${id}`,
  labId: of.id,
  labTitle: of.title,
  constraint: `Rule ${id}`,
  deduction: 1,
  verdict: 'pass',
  evidence: [],
  reason: null,
  unsureCause: null,
  decidedBy: 'model',
  decision,
  source: 'int main() {}',
});

async function queue(labs: ReturnType<typeof lab>[], items: ReturnType<typeof verdict>[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() => Promise.resolve(Response.json(items))),
  );
  render(<ReviewQueue classId="class-1" token="test-token" labs={labs} />);
  await screen.findByRole('table');
}
const rows = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.children].slice(0, 3).map((cell) => cell.textContent));
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('the table counts the verdicts of each lab, and those left to review', async () => {
  await queue(
    [lab(1), lab(2), lab(3)],
    [verdict('a', lab(1), 'pass'), verdict('b', lab(2)), verdict('c', lab(2), 'pass')],
  );
  expect(rows()).toEqual([
    ['Lab 2', '2', '1'],
    ['Lab 1', '1', 'All reviewed'],
    ['Lab 3', '0', 'No verdicts yet'],
  ]);
});

it('a lab that waits for a TA is on the first page, however many labs there are', async () => {
  const labs = Array.from({ length: 12 }, (_, i) => lab(i + 1));
  await queue(labs, [verdict('a', lab(12))]);
  expect(rows()).toHaveLength(10);
  expect(rows()[0]).toEqual(['Lab 12', '1', '1']);

  press('Next');
  expect(screen.getByText('Page 2 of 2')).toBeTruthy();
  expect(rows().map(([title]) => title)).toEqual(['Lab 10', 'Lab 11']);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Next' }).disabled).toBe(true);
  press('Previous');
  expect(rows()).toHaveLength(10);
});

it('ten labs need no pages', async () => {
  await queue(
    Array.from({ length: 10 }, (_, i) => lab(i + 1)),
    [],
  );
  expect(screen.queryByRole('navigation', { name: 'Pages of labs' })).toBeNull();
});

it('an open lab takes the place of the whole list, with only its own verdicts', async () => {
  await queue([lab(1), lab(2)], [verdict('a', lab(1)), verdict('b', lab(2))]);
  press('Open lab Lab 2');

  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull();
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Lab 2']);
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
    'Rule b',
  ]);
  expect(screen.getByRole('button', { name: 'Publish Lab 2' })).toBeTruthy();
  expect(document.activeElement?.textContent).toBe('Lab 2');
});

it('going back keeps the reason being typed and returns to the same lab', async () => {
  await queue([lab(1), lab(2)], [verdict('a', lab(1)), verdict('b', lab(2))]);
  press('Open lab Lab 2');
  const reason = () => within(screen.getByRole('article')).getByLabelText('Reason for the student');
  fireEvent.change(reason(), { target: { value: 'Half a sentence' } });

  press('Back');
  expect(screen.getByRole('table')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open lab Lab 2' }));

  press('Open lab Lab 2');
  expect((reason() as HTMLTextAreaElement).value).toBe('Half a sentence');
});
