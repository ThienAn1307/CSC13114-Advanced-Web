// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});
const email = 'student@example.test';
const payload = btoa(JSON.stringify({ role: 'student' }));
const token = `header.${payload}.signature`;

function start() {
  let unauthorized = false;
  const request = vi.fn<typeof fetch>((input) => {
    if (input === '/v1/auth/login') return Promise.resolve(Response.json({ accessToken: token }));
    if (input === '/v1/classes' && unauthorized)
      return Promise.resolve(
        Response.json({ detail: 'Authentication required.' }, { status: 401 }),
      );
    if (input === '/v1/classes')
      return Promise.resolve(Response.json([{ id: 'class-1', code: 'CSC1', name: 'Class one' }]));
    return Promise.resolve(Response.json([]));
  });
  vi.stubGlobal('fetch', request);
  return {
    request,
    expire: () => {
      unauthorized = true;
    },
  };
}
async function signIn() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), {
    target: { value: 'synthetic-passphrase' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByRole('button', { name: /CSC1/ });
}

it('a reload keeps the session of this tab', async () => {
  start();
  const first = render(<App />);
  await signIn();
  fireEvent.click(screen.getByRole('button', { name: /CSC1/ }));
  await screen.findByRole('heading', { name: 'Class one' });
  first.unmount();
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Class one' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
});

it('a 401 signs the user out with "Session expired"', async () => {
  const mock = start();
  const first = render(<App />);
  await signIn();
  first.unmount();
  mock.expire();
  render(<App />);
  expect((await screen.findByRole('alert')).textContent).toContain('Session expired');
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
});

it('the header shows who is signed in', async () => {
  start();
  render(<App />);
  await signIn();
  expect(screen.getByRole('banner').textContent).toContain(email);
  expect(document.title).toContain(email);
});

it('refocusing the window reloads the lab list', async () => {
  const mock = start();
  render(<App />);
  await signIn();
  fireEvent.click(screen.getByRole('button', { name: /CSC1/ }));
  const labCalls = () =>
    mock.request.mock.calls.filter(([url]) => url === '/v1/classes/class-1/labs').length;
  await waitFor(() => expect(labCalls()).toBe(1));
  fireEvent.focus(window);
  await waitFor(() => expect(labCalls()).toBe(2));
});
