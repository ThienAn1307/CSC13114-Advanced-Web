// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { openLab } from './open-lab.js';
import { saveSession } from './session.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

it('a TA sees each test case under its own number, folded at first', async () => {
  const lab = {
    id: 'l1',
    title: 'Brackets',
    opensAt: '2026-12-01T00:00:00Z',
    deadlineAt: '2099-01-01T00:00:00Z',
    testCases: [
      { input: '()', expectedOutput: 'YES' },
      { input: '(]', expectedOutput: 'NO' },
    ],
  };
  vi.stubGlobal('fetch', (url: string) => {
    const body = url.endsWith('/labs')
      ? [lab]
      : url.endsWith('/v1/classes')
        ? [{ id: 'k1', code: 'K1', name: 'Class' }]
        : [];
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
  });
  saveSession({ token: 't', role: 'ta', email: 'ta@example.test' }, 'k1');
  render(<App />);
  expect(await screen.findByRole('rowheader', { name: 'Brackets' })).toBeTruthy();
  expect(screen.queryByText('Test 2')).toBeNull();
  await openLab();

  const second = (await screen.findByText('Test 2')).closest('section')!;
  expect(within(second).getByText('(]')).toBeTruthy();
  expect(within(second).getByText('NO')).toBeTruthy();
  expect(within(second).queryByText('YES')).toBeNull();
  expect(second.closest('details')!.open).toBe(false);

  const dialog = screen.getByRole<HTMLDialogElement>('dialog', { name: 'Brackets' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(dialog.open).toBe(false);
});
