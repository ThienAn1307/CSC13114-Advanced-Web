// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { saveSession } from './session.js';
import { openLab } from './open-lab.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

it('a lab lists each rule apart from its deduction and from what checks it', async () => {
  const lab = {
    id: 'l1',
    title: 'Sorting',
    opensAt: '2026-12-01T00:00:00Z',
    deadlineAt: '2099-01-01T00:00:00Z',
    constraints: [
      { id: 'c1', text: 'Do not use `std::sort`.', deduction: 1 },
      { id: 'c2', text: 'Use a loop', deduction: 1.25 },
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
  saveSession({ token: 't', role: 'student', email: 's@example.test' }, 'k1');
  render(<App />);
  await openLab();

  const rule = await screen.findByText('Do not use `std::sort`.');
  const parts = (text: HTMLElement) =>
    [...text.closest('li')!.children].map((part) => part.textContent);
  expect(parts(rule)).toEqual([
    'Do not use `std::sort`.',
    '1 point',
    'Checked by: hard rule (bans std::sort)',
  ]);
  expect(parts(screen.getByText('Use a loop'))).toEqual([
    'Use a loop',
    '1.25 points',
    'Checked by: model',
  ]);
});
