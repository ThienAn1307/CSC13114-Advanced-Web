// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('reuses the key for a retry but changes it when a student selects another lab or file', async () => {
  const token = `header.${btoa(JSON.stringify({ role: 'student' }))}.signature`;
  const mockFetch = vi.fn<typeof fetch>((input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let body: unknown = {};
    if (url === '/v1/auth/login') body = { accessToken: token };
    else if (url === '/v1/classes') body = [{ id: 'class-1', code: 'CSC1', name: 'Class one' }];
    else if (url === '/v1/classes/class-1/labs') {
      body = ['1', '2'].map((id) => ({
        id: `lab-${id}`,
        title: `Lab ${id}`,
        opensAt: '2026-11-23T00:00:00Z',
        deadlineAt: '2026-11-30T00:00:00Z',
      }));
    } else if (url === '/v1/submissions') body = [];
    else if (url.startsWith('/v1/labs/')) {
      return Promise.resolve({
        ok: false,
        json: () => Promise.resolve({ detail: 'Try again' }),
      } as Response);
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
  });
  vi.stubGlobal('fetch', mockFetch);
  render(<App />);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'student@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'example passphrase' } });
  fireEvent.submit(screen.getByRole('button', { name: 'Sign in' }).closest('form')!);
  fireEvent.click(await screen.findByRole('button', { name: /CSC1/ }));
  await screen.findByRole('option', { name: 'Lab 2' });
  fireEvent.change(screen.getByLabelText('Lab'), { target: { value: 'lab-1' } });
  const file = new File(['int main() {}'], 'solution.cpp', { type: 'text/plain' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve('int main() {}') });
  fireEvent.change(screen.getByLabelText('C++ file'), { target: { files: [file] } });
  const form = screen.getByRole('button', { name: 'Submit' }).closest('form')!;
  const submissions = () =>
    mockFetch.mock.calls.filter(([url]) => typeof url === 'string' && url.startsWith('/v1/labs/'));
  const send = async (count: number) => {
    fireEvent.submit(form);
    await waitFor(() => expect(submissions()).toHaveLength(count));
    expect((await screen.findByRole('alert')).textContent).toContain('Try again');
  };
  const key = (index: number) =>
    (submissions()[index]![1]!.headers as Record<string, string>)['Idempotency-Key'];

  await send(1);
  await send(2);
  expect(key(1)).toBe(key(0));
  fireEvent.change(screen.getByLabelText('Lab'), { target: { value: 'lab-2' } });
  await send(3);
  expect(submissions()[2]![0]).toBe('/v1/labs/lab-2/submissions');
  expect(key(2)).not.toBe(key(1));
  await send(4);
  expect(key(3)).toBe(key(2));
  const otherFile = new File(['int main() { return 1; }'], 'other.cpp');
  Object.defineProperty(otherFile, 'text', {
    value: () => Promise.resolve('int main() { return 1; }'),
  });
  fireEvent.change(screen.getByLabelText('C++ file'), { target: { files: [otherFile] } });
  await send(5);
  expect(key(4)).not.toBe(key(3));
});
