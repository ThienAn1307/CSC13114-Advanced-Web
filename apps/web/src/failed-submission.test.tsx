// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows an unjudged submission without offering a verdict to the student', async () => {
  const token = `header.${btoa(JSON.stringify({ role: 'student' }))}.signature`;
  const mockFetch = vi.fn<typeof fetch>((input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let body: unknown = {};
    if (url === '/v1/auth/login') body = { accessToken: token };
    else if (url === '/v1/classes') body = [{ id: 'class-1', code: 'CSC1', name: 'Class one' }];
    else if (url === '/v1/classes/class-1/labs') body = [];
    else if (url === '/v1/submissions')
      body = [
        {
          id: 'submission-1',
          labId: 'lab-1',
          status: 'failed',
          receivedAt: '2026-11-28T00:00:00Z',
          sizeBytes: 4,
        },
      ];
    else throw new Error(`Unexpected request: ${url}`);
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
  });
  vi.stubGlobal('fetch', mockFetch);
  render(<App />);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'student@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'example passphrase' } });
  fireEvent.submit(screen.getByRole('button', { name: 'Sign in' }).closest('form')!);
  fireEvent.click(await screen.findByRole('button', { name: /CSC1/ }));
  expect(await screen.findByText('Could not be judged')).toBeTruthy();
  expect(screen.queryByText('failed')).toBeNull();
  expect(screen.queryByRole('button', { name: 'View test verdicts' })).toBeNull();
});
