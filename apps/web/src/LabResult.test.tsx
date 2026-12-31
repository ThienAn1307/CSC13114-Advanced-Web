// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { openLab } from './open-lab.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows the mark and each deduction after Publish', async () => {
  const token = `header.${btoa(JSON.stringify({ role: 'student' }))}.signature`;
  let first = true;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, options) =>
      Promise.resolve().then(() => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url === '/v1/auth/login') return Response.json({ accessToken: token });
        if (url === '/v1/classes')
          return Response.json([{ id: 'c', code: 'MATH', name: 'Sorting' }]);
        if (url === '/v1/classes/c/labs')
          return Response.json([
            { id: 'lab', title: 'Example', deadlineAt: '2026-12-01T00:00:00Z' },
          ]);
        if (url === '/v1/submissions')
          return Response.json([
            {
              id: 's',
              labId: 'lab',
              status: 'AC',
              receivedAt: '2026-11-30T23:59:00Z',
              sizeBytes: 17,
            },
          ]);
        if (
          url === '/v1/labs/lab/result' &&
          new Headers(options?.headers).get('authorization') === `Bearer ${token}`
        ) {
          if (first) {
            first = false;
            return Response.json({ detail: 'Lab not found.' }, { status: 404 });
          }
          return Response.json({
            labId: 'lab',
            submissionId: 's',
            publishedAt: '2026-12-01T00:01:00Z',
            judgeStatus: 'AC',
            mark: 825,
            constraints: [
              {
                constraintId: 'one',
                text: 'Use a loop',
                decision: 'violation',
                deduction: 50,
                appeal: null,
                evidence: [{ line: 7, text: 'example();' }],
              },
              {
                constraintId: 'two',
                text: 'No recursion',
                decision: 'violation',
                deduction: 125,
                appeal: null,
                evidence: [],
              },
            ],
          });
        }
        throw new Error('Unexpected request');
      }),
    ),
  );
  render(<App />);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'student@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'example passphrase' } });
  fireEvent.submit(screen.getByRole('button', { name: 'Sign in' }).closest('form')!);
  fireEvent.click(await screen.findByRole('button', { name: /MATH/ }));
  expect(await screen.findByText(/8\.25\s*\/\s*10/, {}, { timeout: 4500 })).toBeTruthy();
  expect(screen.queryByText('Lab not found.')).toBeNull();
  await openLab();
  await screen.findByText('Published mark: 8.25 / 10');
  expect(screen.getByText(/−0\.50 points/)).toBeTruthy();
  expect(screen.getByText(/−1\.25 points/)).toBeTruthy();
  expect(screen.getByText(/example\(\);/)).toBeTruthy();
});
