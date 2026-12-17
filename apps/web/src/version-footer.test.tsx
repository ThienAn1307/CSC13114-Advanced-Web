// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';

const COMMIT = '26f1ac6f545c94a0c9183948f0b8ab6b5c3af5db';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function answer(body: unknown) {
  const mockFetch = vi.fn<typeof fetch>(() =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response),
  );
  vi.stubGlobal('fetch', mockFetch);
  return mockFetch;
}

it('shows the first 7 characters of the deployed commit in the footer', async () => {
  const mockFetch = answer({ commit: COMMIT, startedAt: '2026-12-16T02:00:00.000Z' });
  render(<App />);
  const footer = await screen.findByText('Version 26f1ac6');
  expect(footer.tagName).toBe('FOOTER');
  expect(footer.getAttribute('title')).toBe(COMMIT);
  expect(mockFetch).toHaveBeenCalledWith('/v1/version', expect.anything());
});

it('shows "unknown" when the API does not know its commit', async () => {
  answer({ commit: 'unknown', startedAt: '2026-12-16T02:00:00.000Z' });
  render(<App />);
  expect(await screen.findByText('Version unknown')).toBeTruthy();
});

it('still shows the sign-in form when /v1/version fails', async () => {
  const mockFetch = vi.fn<typeof fetch>(() => Promise.reject(new Error('offline')));
  vi.stubGlobal('fetch', mockFetch);
  const { container } = render(<App />);
  await waitFor(() => expect(mockFetch).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(container.querySelector('footer')?.textContent).toBe('');
});
