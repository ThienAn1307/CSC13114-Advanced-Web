// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { request } from './api.js';
import { saveSession } from './session.js';
import type { Role } from './session.js';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

const classroom = { id: 'class-1', code: 'CSC1', name: 'Class one' };
const lab = { id: 'lab-1', title: 'Loops', deadlineAt: '2027-01-01T00:00:00Z' };
const attempt = {
  id: 'submission-ce',
  labId: lab.id,
  status: 'CE',
  receivedAt: '2026-12-20T00:00:00Z',
};

function reply(body: unknown) {
  return { ok: true, json: () => Promise.resolve(body) } as Response;
}

function openWorkspace(
  role: Role,
  customize: (url: string, init?: RequestInit) => Promise<Response> | undefined,
) {
  saveSession({ token: 'synthetic-session', email: `${role}@example.test`, role }, classroom.id);
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith('/result')) {
      return Response.json({ detail: 'Lab not found.' }, { status: 404 });
    }
    return (
      customize(url, init) ??
      reply(url === '/v1/classes' ? [classroom] : url === '/v1/classes/class-1/labs' ? [lab] : [])
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<App />);
  return fetchMock;
}

it('a failed poll followed by a successful one clears the error', async () => {
  let polls = 0;
  openWorkspace('student', (url) =>
    url === '/v1/submissions'
      ? ++polls === 1
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(reply([attempt]))
      : undefined,
  );
  const message = 'Unable to refresh submission status.';
  expect(await screen.findByText(message)).toBeTruthy();
  await waitFor(
    () => {
      expect(screen.queryByText(message)).toBeNull();
      expect(screen.getByText(new RegExp(attempt.id))).toBeTruthy();
    },
    { timeout: 3_500 },
  );
});

it('the status reads "Compile error", not CE', async () => {
  window.history.replaceState(null, '', '/#submissions');
  openWorkspace('student', (url) =>
    url === '/v1/submissions' ? Promise.resolve(reply([attempt])) : undefined,
  );
  const status = (await screen.findByRole('heading', { name: 'Submission status' })).closest(
    'section',
  )!;
  expect(await within(status).findByText('Compile error')).toBeTruthy();
  expect(within(status).queryByText('CE')).toBeNull();
  expect(within(status).getByText(lab.title)).toBeTruthy();
  expect(within(status).getByText(attempt.id)).toBeTruthy();
});

it('an action button is disabled while its request runs', async () => {
  let resolve!: (response: Response) => void;
  const pending = new Promise<Response>((done) => {
    resolve = done;
  });
  const calls = openWorkspace('admin', (url, init) =>
    url === '/v1/classes' && init?.method === 'POST' ? pending : undefined,
  );
  const button = await screen.findByRole('button', { name: 'Create class' });
  const form = button.closest('form')!;
  fireEvent.change(within(form).getByLabelText('Class code'), { target: { value: 'LAB' } });
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Lab class' } });
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(within(form).getByRole<HTMLButtonElement>('button', { name: 'Saving…' }).disabled).toBe(
    true,
  );
  expect(calls.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  resolve(reply({ id: 'new-class' }));
  expect(await within(form.closest('section')!).findByText('Class created.')).toBeTruthy();
  expect(within(form).getByLabelText<HTMLInputElement>('Class code').value).toBe('');
});

it('after Add member the card lists the added email', async () => {
  openWorkspace('admin', (url, init) =>
    url === '/v1/classes/class-1/tas' && init?.method === 'POST'
      ? Promise.resolve(
          reply({ added: true, email: 'confirmed@example.test', displayName: 'Confirmed TA' }),
        )
      : undefined,
  );
  const button = await screen.findByRole('button', { name: 'Add member' });
  const form = button.closest('form')!;
  fireEvent.change(within(form).getByLabelText('Email'), {
    target: { value: 'typed@example.test' },
  });
  fireEvent.change(within(form).getByLabelText('Display name'), { target: { value: 'Typed TA' } });
  fireEvent.submit(form);
  expect(
    await within(form.closest('section')!).findByText(
      'Added: confirmed@example.test (Confirmed TA)',
    ),
  ).toBeTruthy();
});

it('a network failure or a 5xx without a problem body says the server is unreachable', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(new Response('', { status: 502 }))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          detail: 'Invalid lab details.',
          errors: [{ pointer: '/title', detail: 'enter a lab title' }],
        }),
        { status: 422, headers: { 'content-type': 'application/problem+json' } },
      ),
    );
  vi.stubGlobal('fetch', fetchMock);
  for (const ignored of [0, 1]) {
    void ignored;
    await expect(request('/v1/classes')).rejects.toThrow(
      'Cannot reach the server. Try again in a few minutes.',
    );
  }
  await expect(request('/v1/classes')).rejects.toThrow('Invalid lab details. enter a lab title');
});
