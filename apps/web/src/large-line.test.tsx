// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { saveSession } from './session.js';

const json = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));
const verdict = { labId: 'lab-1', labTitle: 'Loops', constraint: 'Use a loop', deduction: 1 };
const verdicts = (count: number) => () =>
  json(Array.from({ length: count }, (_, id) => ({ ...verdict, id, evidence: [], source: '' })));
const appeal = { studentName: 'An', labTitle: 'Loops', constraintText: 'x', status: 'pending' };
const pending = (count: number) => () =>
  json({ appeals: Array.from({ length: count }, (_, id) => ({ ...appeal, appealId: `a${id}` })) });
const down = () => json({ detail: 'Down.' }, 500);
const loading = () => new Promise<Response>(() => {});
let reviews: () => Promise<Response>;
let appeals: () => Promise<Response>;

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function open(page: string, classId = 'class-1') {
  window.history.replaceState(null, '', `/#${page}`);
  saveSession({ token: 'session', role: 'ta', email: 'ta@example.test' }, classId);
  vi.stubGlobal('fetch', (url: string) => {
    if (url.endsWith('/reviews')) return reviews();
    if (url.endsWith('/appeals')) return appeals();
    const classes = ['class-1', 'class-2'].map((id) => ({ id, code: id, name: id }));
    return json(url === '/v1/classes' ? classes : []);
  });
  render(<App />);
  await pass(0);
}
function line() {
  const element = document.querySelector('header .large-line')!;
  return [element.textContent, element.querySelector('mark')?.textContent];
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

// The other list always holds 5 or loads, so a line that reads the wrong list fails.
it.each([
  ['labs', verdicts(2), pending(5), '2 verdicts to review', '2 verdicts'],
  ['review', verdicts(1), pending(5), '1 verdict to review', '1 verdict'],
  ['students', verdicts(2), pending(5), '2 verdicts to review', '2 verdicts'],
  ['labs', verdicts(0), pending(5), 'No verdicts to review', undefined],
  ['appeals', verdicts(5), pending(2), '2 appeals to answer', '2 appeals'],
  ['appeals', verdicts(5), pending(1), '1 appeal to answer', '1 appeal'],
  ['appeals', verdicts(5), pending(0), 'No appeals to answer', undefined],
  ['labs', down, pending(5), 'The review queue could not load', undefined],
  ['appeals', verdicts(5), down, 'The appeals could not load', undefined],
  ['labs', loading, pending(0), '', undefined],
  ['appeals', verdicts(0), loading, '', undefined],
])('the line on %s (case %#)', async (page, ofReviews, ofAppeals, text, highlight) => {
  reviews = ofReviews;
  appeals = ofAppeals;
  await open(page);
  expect(line()).toEqual([text, highlight]);
  if (!text) expect(screen.queryByText(/No verdicts|No appeals to/)).toBeNull();
});

it('without a class the line says so', async () => {
  await open('labs', '');
  expect(line()).toEqual(['No class selected', undefined]);
});

it.each(['labs', 'appeals'])('on %s a new class starts as loading, not as 0', async (page) => {
  reviews = verdicts(2);
  appeals = pending(2);
  await open(page);
  expect(line()[0]).toMatch(/^2 /);
  reviews = appeals = loading;
  fireEvent.click(screen.getByRole('button', { name: /class-2/ }));
  await pass(0);
  expect(line()).toEqual(['', undefined]);
});

it('a refresh keeps the number on the line', async () => {
  reviews = verdicts(0);
  appeals = pending(2);
  await open('appeals');
  appeals = loading;
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await pass(0);
  expect(line()).toEqual(['2 appeals to answer', '2 appeals']);
});

it('a refresh of the review queue keeps the number on the line', async () => {
  reviews = verdicts(2);
  appeals = pending(0);
  await open('review');
  reviews = loading;
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await pass(0);
  expect(line()).toEqual(['2 verdicts to review', '2 verdicts']);
});
