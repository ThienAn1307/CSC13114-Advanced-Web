// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TaAppeals } from './Appeals.js';
import { openAppeal } from './open-lab.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const appeal = (id: string, studentName: string, status = 'pending') => ({
  appealId: id,
  studentName,
  status,
  labTitle: 'Sorting',
  constraintText: 'Use a loop',
  decision: 'violation',
  deduction: 50,
  evidence: [],
  reason: 'Look again.',
  decisionReason: status === 'pending' ? null : 'No loop.',
  createdAt: '2026-12-16T13:02:00Z',
});

function show(decision: () => Response) {
  let decided = false;
  vi.stubGlobal('fetch', (_url: string, options?: RequestInit) => {
    if (options?.method === 'POST') {
      decided = true;
      return Promise.resolve(decision());
    }
    const appeals = [appeal('a', 'An', decided ? 'rejected' : 'pending'), appeal('b', 'Binh')];
    return Promise.resolve(Response.json({ appeals }));
  });
  render(<TaAppeals token="t" classId="c" />);
}
async function reject() {
  fireEvent.change(screen.getByLabelText('TA reason'), { target: { value: 'No loop.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
  await screen.findByText('Rejected');
}
const back = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }));

it('a conflict on one appeal is not shown on another', async () => {
  show(() => Response.json({ title: 'Decided', detail: 'Another TA decided.' }, { status: 409 }));
  await openAppeal('An');
  await reject();
  expect(screen.getByRole('alert').textContent).toContain('Another TA decided.');
  back();
  await openAppeal('Binh');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('Back goes to the search field when the filter no longer shows the appeal', async () => {
  show(() => Response.json({}));
  await screen.findByRole('table');
  fireEvent.change(screen.getByLabelText('Filter by Status'), { target: { value: 'Pending' } });
  await openAppeal('An');
  await reject();
  back();
  expect(screen.queryByRole('rowheader', { name: 'An' })).toBeNull();
  expect(document.activeElement).toBe(screen.getByLabelText('Search appeals'));
});
