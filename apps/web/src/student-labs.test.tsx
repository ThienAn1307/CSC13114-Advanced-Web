// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StudentLabs } from './StudentLabs.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const lab = (id: string) => ({
  id,
  title: `Lab ${id}`,
  opensAt: '2026-12-01T00:00:00Z',
  deadlineAt: '2099-01-01T00:00:00Z',
});
const status: Record<string, string> = { a: 'AC', b: 'WA' };
const violation = {
  constraintId: 'c1',
  text: 'Use a loop',
  decision: 'violation',
  deduction: 100,
  evidence: [],
  reason: 'No loop.',
  appeal: null,
};

function show() {
  const fetchMock = vi.fn<typeof fetch>((input) =>
    Promise.resolve(
      input === '/v1/labs/a/result'
        ? Response.json({ labId: 'a', submissionId: 's', mark: 900, constraints: [violation] })
        : Response.json({ title: 'Lab not found' }, { status: 404 }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  render(
    <StudentLabs labs={['a', 'b', 'c'].map(lab)} token="t" statusOf={(labId) => status[labId]} />,
  );
  return fetchMock;
}
const cells = (title: string) =>
  within(screen.getByRole('rowheader', { name: title }).closest('tr')!)
    .getAllByRole('cell')
    .slice(1, 3)
    .map((cell) => cell.textContent);

it('the table shows the latest submission and the published mark of each lab', async () => {
  const fetchMock = show();
  await screen.findByText('9.00 / 10');
  await screen.findByText('Not published yet');
  expect(cells('Lab a')).toEqual(['Accepted', '9.00 / 10']);
  expect(cells('Lab b')).toEqual(['Wrong answer', 'Not published yet']);
  expect(cells('Lab c')).toEqual(['Not submitted', '–']);
  expect(fetchMock.mock.calls.some(([url]) => url === '/v1/labs/c/result')).toBe(false);
});

it('an appeal being typed is still there when the same lab is opened again', async () => {
  show();
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open lab Lab a' }));
  open();
  const dialog = screen.getByRole<HTMLDialogElement>('dialog', { name: 'Lab a' });
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Appeal' }));
  fireEvent.change(screen.getByLabelText('Appeal reason'), { target: { value: 'Line 3 loops.' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(dialog.open).toBe(false);
  open();
  expect(dialog.open).toBe(true);
  expect(within(dialog).getByDisplayValue('Line 3 loops.')).toBeTruthy();
});

it('an appeal being typed survives a look at another lab', async () => {
  show();
  const dialogOf = (title: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Open lab ${title}` }));
    return within(screen.getByRole('dialog', { name: title }));
  };
  fireEvent.click(await dialogOf('Lab a').findByRole('button', { name: 'Appeal' }));
  fireEvent.change(screen.getByLabelText('Appeal reason'), { target: { value: 'Line 3 loops.' } });
  dialogOf('Lab b');
  expect(screen.queryByDisplayValue('Line 3 loops.')).toBeNull();
  expect(await dialogOf('Lab a').findByDisplayValue('Line 3 loops.')).toBeTruthy();
});
