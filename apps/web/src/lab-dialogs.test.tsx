// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { openLab } from './open-lab.js';
import { saveSession } from './session.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();

const lab = {
  id: 'l1',
  title: 'Brackets',
  opensAt: '2026-12-01T00:00:00Z',
  deadlineAt: '2099-01-01T00:00:00Z',
};
const verdict = {
  id: 'p1',
  submissionId: 's1',
  labId: 'l1',
  labTitle: 'Brackets',
  constraint: 'Use a loop',
  deduction: 1,
  verdict: 'pass',
  evidence: [],
  reason: null,
  unsureCause: null,
  decidedBy: 'model',
  decision: 'pass',
  source: 'int main() {}',
};
let labs: () => Response;

beforeEach(() => {
  labs = () => Response.json([lab]);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

function open(hash = '') {
  window.history.replaceState(null, '', '/' + hash);
  vi.stubGlobal('fetch', (url: string, options?: RequestInit) => {
    const answer = () => {
      if (url.endsWith('/publish')) {
        labs = () => Response.json([{ ...lab, publishedAt: '2026-12-31T00:00:00Z' }]);
        return Response.json({
          publishedAt: '2026-12-31T00:00:00Z',
          decisions: 1,
          deductedConstraints: 0,
        });
      }
      if (url.endsWith('/labs')) return options?.method === 'POST' ? Response.json({}) : labs();
      if (url.endsWith('/reviews')) return Response.json([verdict]);
      if (url.endsWith('/appeals')) return Response.json({ appeals: [] });
      return Response.json([{ id: 'k1', code: 'K1', name: 'Class' }]);
    };
    return Promise.resolve(answer());
  });
  saveSession({ token: 't', role: 'ta', email: 'ta@example.test' }, 'k1');
  render(<App />);
}

it('the table of labs says Published as soon as the lab is published in the queue', async () => {
  open('#review');
  await openLab();
  fireEvent.click(await screen.findByRole('button', { name: 'Publish Brackets' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm publish' }));
  await screen.findByText(/^Published at/);
  fireEvent.click(screen.getByRole('link', { name: /^Labs/ }));
  const row = (await screen.findByRole('rowheader', { name: 'Brackets' })).closest('tr')!;
  await waitFor(() => expect(within(row).getByText('Published')).toBeTruthy());
});

it('going to another page closes the dialog, which would block that page', async () => {
  open();
  await openLab();
  const dialog = await screen.findByRole<HTMLDialogElement>('dialog', { name: 'Brackets' });
  expect(dialog.open).toBe(true);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  expect(dialog.open).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'New lab' }));
  const form = screen.getByRole<HTMLDialogElement>('dialog', { name: 'New lab' });
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  expect(form.open).toBe(false);
});

it('a lab that was created is reported, even when the list then fails to load', async () => {
  open();
  await screen.findByRole('rowheader', { name: 'Brackets' });
  fireEvent.click(screen.getByRole('button', { name: 'New lab' }));
  for (const [label, value] of [
    ['Opens', '2026-11-24T12:00'],
    ['Deadline', '2026-11-25T12:00'],
  ] as const)
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  labs = () => Response.json({ title: 'Server error' }, { status: 500 });
  fireEvent.submit(screen.getByRole('button', { name: 'Create lab' }).closest('form')!);
  expect(await screen.findByText('Lab created.')).toBeTruthy();
  expect((await screen.findByText('Unable to load labs.')).closest('dialog')).toBeNull();
});
