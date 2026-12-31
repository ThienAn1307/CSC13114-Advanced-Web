// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();

// decisions.md D28: the TA may give a lab its own cap on model calls.
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

const change = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** Signs a TA in, creates a lab with this cap, and returns the body the API was sent. */
async function createLab(cap: string): Promise<Record<string, unknown>> {
  const token = `header.${btoa(JSON.stringify({ role: 'ta' }))}.signature`;
  const mockFetch = vi.fn<typeof fetch>((input, options) => {
    const url = input as string;
    let body: unknown = [];
    if (url === '/v1/auth/login') body = { accessToken: token };
    else if (url === '/v1/classes') body = [{ id: 'class-1', code: 'CSC1', name: 'Class one' }];
    else if (options?.method === 'POST') body = {};
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
  });
  vi.stubGlobal('fetch', mockFetch);
  render(<App />);
  change('Email', 'ta@example.test');
  change('Password', 'example passphrase');
  fireEvent.submit(screen.getByRole('button', { name: 'Sign in' }).closest('form')!);
  fireEvent.click(await screen.findByRole('button', { name: /CSC1/ }));
  fireEvent.click(screen.getByRole('button', { name: 'New lab' }));
  change('Title', 'Low cap');
  change('Problem statement', 'Add numbers');
  change('Constraint 1', 'Use a loop');
  change('Deduction (points)', '1');
  change('Opens', '2026-11-24T12:00');
  change('Deadline', '2026-11-25T12:00');
  change(/^Model calls for this lab/, cap);
  fireEvent.submit(screen.getByRole('button', { name: 'Create lab' }).closest('form')!);
  const sent = () =>
    mockFetch.mock.calls.find(
      ([url, options]) => url === '/v1/classes/class-1/labs' && options?.method === 'POST',
    );
  await waitFor(() => expect(sent()).toBeDefined());
  return JSON.parse(sent()![1]!.body as string) as Record<string, unknown>;
}

it("sends the lab's own cap as a number", async () => {
  expect(await createLab('1')).toMatchObject({ maxModelCalls: 1 });
});

it('sends no cap when the field is left empty', async () => {
  expect(await createLab('')).not.toHaveProperty('maxModelCalls');
});
