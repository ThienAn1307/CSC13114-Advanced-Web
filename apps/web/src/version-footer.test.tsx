// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import manifest from '../package.json' with { type: 'json' };
import { App } from './App.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows the product name and its version number in the footer', () => {
  render(<App />);
  expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(screen.getByRole('contentinfo').textContent).toBe(`LeeTKOB v${manifest.version}`);
});

it('shows no commit id, and does not ask the API for one', () => {
  const mockFetch = vi.fn<typeof fetch>(() => Promise.reject(new Error('offline')));
  vi.stubGlobal('fetch', mockFetch);
  render(<App />);
  expect(screen.getByRole('contentinfo').getAttribute('title')).toBeNull();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});
