// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { saveSession } from './session.js';
import type { Role } from './session.js';

const HOUR = 3_600_000;
const at = (offset: number) => new Date(Date.now() + offset).toISOString();
const labs = [
  { id: 'lab-1', title: 'Loops', opensAt: at(-2 * HOUR), deadlineAt: at(-HOUR) },
  { id: 'lab-2', title: 'Sorting', opensAt: at(-HOUR), deadlineAt: at(HOUR) },
  { id: 'lab-3', title: 'Graphs', opensAt: at(HOUR), deadlineAt: at(2 * HOUR) },
];
const proposal = {
  id: 'p1',
  submissionId: 's1',
  labId: 'lab-1',
  studentName: 'Linh',
  labTitle: 'Loops',
  constraint: 'Use a loop',
  deduction: 1,
  verdict: 'violation',
  evidence: [{ line: 1, text: 'int main() {}' }],
  reason: 'No loop in the code.',
  unsureCause: null,
  decidedBy: 'model',
  decision: null,
  source: 'int main() {}',
};
const appeal = {
  appealId: 'a1',
  submissionId: 's1',
  constraintId: 'c1',
  labId: 'lab-1',
  studentName: 'Linh',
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
  createdAt: at(-HOUR),
};

function open(role: Role, hash = '') {
  window.history.replaceState(null, '', `/${hash}`);
  saveSession({ token: 'session', role, email: `${role}@example.test` }, 'class-1');
  const bodies: Record<string, unknown> = {
    '/v1/classes': [{ id: 'class-1', code: 'CSC1', name: 'Class one' }],
    '/v1/classes/class-1/labs': labs,
    '/v1/classes/class-1/reviews': [
      proposal,
      { ...proposal, id: 'p2', constraint: 'No goto', decision: 'pass' },
    ],
    '/v1/classes/class-1/appeals': {
      appeals: [appeal, { ...appeal, appealId: 'a2', status: 'rejected', decisionReason: 'No.' }],
    },
    '/v1/submissions': [{ id: 'sub-1', labId: 'lab-1', status: 'AC', receivedAt: at(-1.5 * HOUR) }],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return Promise.resolve(
        url in bodies
          ? Response.json(bodies[url])
          : Response.json({ detail: 'Not found.' }, { status: 404 }),
      );
    }),
  );
  render(<App />);
}

const nav = () => screen.findByRole('navigation', { name: 'Pages' });
const heading = (name: string | RegExp) => screen.queryByRole('heading', { name });

beforeEach(() => window.history.replaceState(null, '', '/'));
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

it('the TA starts on Labs and sees one page at a time', async () => {
  open('ta');
  const links = within(await nav()).getAllByRole('link');
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '#labs',
    '#review',
    '#appeals',
    '#students',
  ]);
  expect(links[0]!.getAttribute('aria-current')).toBe('page');
  expect(links[1]!.getAttribute('aria-current')).toBeNull();
  expect(await screen.findByRole('heading', { name: 'Class one' })).toBeTruthy();
  expect(heading('Review queue')).toBeNull();
  expect(heading(/^Appeals/)).toBeNull();
  expect(heading('Add a student')).toBeNull();
});

it.each([
  ['#review', 'Review queue'],
  ['#appeals', 'Appeals (1 pending)'],
  ['#students', 'Add a student'],
])('the address %s opens its page directly', async (hash, name) => {
  open('ta', hash);
  expect(await screen.findByRole('heading', { name })).toBeTruthy();
  expect(heading('Class one')).toBeNull();
});

it('Back returns to the page before, and a decision being typed is still there', async () => {
  open('ta', '#review');
  const [reason] = await screen.findAllByLabelText('Reason for the student');
  fireEvent.change(reason!, { target: { value: 'Half a sentence' } });
  fireEvent.click(within(await nav()).getByRole('link', { name: 'Labs' }));
  await waitFor(() => expect(heading('Class one')).toBeTruthy());
  expect(heading('Review queue')).toBeNull();
  window.history.back();
  await waitFor(() => expect(heading('Review queue')).toBeTruthy());
  expect(screen.getByDisplayValue('Half a sentence')).toBeTruthy();
});

it('the links and the lab list say how much work is waiting', async () => {
  open('ta');
  const pages = within(await nav());
  expect(await pages.findByRole('link', { name: 'Review 1 not reviewed' })).toBeTruthy();
  expect(await pages.findByRole('link', { name: 'Appeals 1 pending' })).toBeTruthy();
  const list = within(
    (await screen.findByRole('heading', { name: 'Class one' })).closest('section')!,
  );
  const row = async (title: string) =>
    within((await list.findByText(title, { selector: 'strong' })).closest('li')!);
  expect((await row('Loops')).getByText('1 not reviewed')).toBeTruthy();
  expect((await row('Loops')).queryByText('Open')).toBeNull();
  expect((await row('Sorting')).getByText('Open')).toBeTruthy();
  expect((await row('Sorting')).queryByText(/not reviewed/)).toBeNull();
  expect((await row('Graphs')).queryByText('Open')).toBeNull();
});

it('the student hands in at the top of Labs and follows submissions on their own page', async () => {
  open('student');
  const submit = await screen.findByRole('heading', { name: 'Submit a solution' });
  const list = screen.getByRole('heading', { name: 'Class one' });
  expect(submit.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(heading('Submission status')).toBeNull();
  fireEvent.click(within(await nav()).getByRole('link', { name: 'My submissions' }));
  await waitFor(() => expect(heading('Submission status')).toBeTruthy());
  expect(heading('Submit a solution')).toBeNull();
});

it.each(['#nowhere', '#review', '#students'])(
  'an address that is not a page of a student, %s, opens Labs',
  async (hash) => {
    open('student', hash);
    expect(await screen.findByRole('heading', { name: 'Submit a solution' })).toBeTruthy();
    const current = within(await nav()).getByRole('link', { name: 'Labs' });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(screen.queryByText('Review queue')).toBeNull();
    expect(screen.queryByText('Add a student')).toBeNull();
  },
);

it('the administrator keeps a single page', async () => {
  open('admin', '#review');
  expect(await screen.findByRole('heading', { name: 'Add a TA' })).toBeTruthy();
  expect(screen.queryByRole('navigation')).toBeNull();
});

// Theo FAQ-06: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-06
it('the submit form says that the model does not decide the grade', async () => {
  open('student');
  await screen.findByRole('heading', { name: 'Submit a solution' });
  expect(screen.getByText(/The model does not decide your grade/)).toBeTruthy();
});
