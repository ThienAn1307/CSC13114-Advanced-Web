// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { saveSession } from './session.js';

const hour = 3_600_000;
const appeal = (appealId: string) => ({
  appealId,
  submissionId: 's1',
  constraintId: 'c1',
  labId: 'lab-1',
  studentName: `Student ${appealId}`,
  labTitle: 'Loops',
  constraintText: 'Use a loop',
  decision: 'violation',
  deduction: 100,
  evidence: [],
  status: 'pending',
  reason: 'Please look again.',
  decisionReason: null,
  previousMark: null,
  newMark: null,
  createdAt: '2026-12-20T00:00:00Z',
});
let appeals: () => Response;
let reviews: () => Response;
let submissions: object[];
const down = () => Response.json({ title: 'Server error', detail: 'Down.' }, { status: 500 });

async function open(role: 'ta' | 'student' = 'ta') {
  saveSession({ token: 'session', role, email: `${role}@example.test` }, 'class-1');
  const lab = {
    id: 'lab-1',
    title: 'Loops',
    opensAt: new Date(Date.now() - hour).toISOString(),
    deadlineAt: new Date(Date.now() + hour).toISOString(),
  };
  const routes: Record<string, () => Response> = {
    '/v1/classes': () => Response.json([{ id: 'class-1', code: 'CSC1', name: 'Class one' }]),
    '/v1/classes/class-1/labs': () => Response.json([lab]),
    '/v1/classes/class-1/reviews': () => reviews(),
    '/v1/classes/class-1/appeals': () => appeals(),
    '/v1/submissions': () => Response.json([]),
  };
  if (submissions.length) routes['/v1/submissions'] = () => Response.json(submissions);
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return Promise.resolve((routes[url] ?? down)());
    }),
  );
  render(<App />);
  await pass(0);
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const link = (name: string) =>
  within(screen.getByRole('navigation', { name: 'Pages' })).queryByRole('link', { name });

beforeEach(() => {
  vi.useFakeTimers();
  appeals = () => Response.json({ appeals: [appeal('a1')] });
  reviews = () => Response.json([]);
  submissions = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

it('a new appeal reaches the count while the TA is on another page', async () => {
  await open();
  expect(link('Appeals 1 pending')).toBeTruthy();
  appeals = () => Response.json({ appeals: [appeal('a1'), appeal('a2')] });
  await pass(10_000);
  expect(link('Appeals 2 pending')).toBeTruthy();
});

it('a list that cannot load does not look like no work', async () => {
  appeals = down;
  reviews = down;
  await open();
  expect(link('Appeals ! could not load')).toBeTruthy();
  expect(link('Review ! could not load')).toBeTruthy();
});

it('a failed refresh keeps the appeals and the reason being typed', async () => {
  window.history.replaceState(null, '', '/#appeals');
  await open();
  fireEvent.click(screen.getByRole('button', { name: /^Open appeal/ }));
  fireEvent.change(screen.getByLabelText('TA reason'), { target: { value: 'Half a sentence' } });
  appeals = down;
  await pass(10_000);
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(screen.getByDisplayValue('Half a sentence')).toBeTruthy();
  appeals = () => Response.json({ appeals: [appeal('a1')] });
  await pass(10_000);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByDisplayValue('Half a sentence')).toBeTruthy();
});

it('a student is not told a lab is open, because it may be published already', async () => {
  await open('student');
  expect(screen.getByRole('rowheader', { name: 'Loops' })).toBeTruthy();
  expect(screen.queryByText('Open')).toBeNull();
});

it('leaving the review page and coming back puts the waiting verdicts first', async () => {
  const proposal = (id: string, decision: 'pass' | null) => ({
    id,
    submissionId: `s-${id}`,
    labId: 'lab-1',
    labTitle: 'Loops',
    constraint: id,
    deduction: 1,
    verdict: 'pass',
    evidence: [],
    reason: null,
    unsureCause: null,
    decidedBy: 'model',
    decision,
    source: 'int main() {}',
  });
  const go = async (hash: string) => {
    window.history.replaceState(null, '', `/${hash}`);
    fireEvent(window, new HashChangeEvent('hashchange'));
    await pass(0);
  };
  const statuses = () => screen.getAllByText(/^(Not reviewed|Reviewed)$/).map((s) => s.textContent);
  reviews = () => Response.json([proposal('A', null), proposal('B', null)]);
  await open();
  await go('#review');
  reviews = () => Response.json([proposal('A', 'pass'), proposal('B', null)]);
  await pass(10_000);
  expect(statuses()).toEqual(['Reviewed', 'Not reviewed']);
  await go('#labs');
  await go('#review');
  expect(statuses()).toEqual(['Not reviewed', 'Reviewed']);
});

it.each([
  ['AC', 'Accepted', 'tag '],
  ['WA', 'Wrong answer', 'tag wrong'],
  ['queued', 'Queued', 'tag neutral'],
  ['failed', 'Could not be judged', 'tag neutral'],
])('a submission that is %s has the colour of its state', async (status, words, tone) => {
  submissions = [{ id: 's1', status, createdAt: '2026-12-20T00:00:00Z' }];
  await open('student');
  expect(screen.getByText(words).className).toBe(tone);
});

it('Open is not green, which means accepted', async () => {
  await open();
  expect(screen.getByText('Open').className).toBe('tag neutral');
});
