// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { saveSession } from './session.js';

const verdict = (id: string, queued: boolean) => ({
  id,
  constraintId: `c-${id}`,
  constraint: `Rule ${id}`,
  deduction: 0.5,
  verdict: 'pass',
  evidence: [],
  reason: null,
  decidedBy: 'model',
  unsureCause: null,
  queued,
  decision: null as string | null,
  reviewEvidence: null,
  history: [],
});
const submission = (name: string, status: string, verdicts: object[]) => ({
  submissionId: `s-${name}`,
  studentId: `u-${name}`,
  studentName: name,
  receivedAt: '2026-12-20T00:00:00.000Z',
  status,
  source: `// by ${name}\nint main() {}`,
  verdicts,
});
let labs: Record<string, () => Promise<Response>>;
let posted: { url: string; body: unknown }[];
const reply = (publishedAt: string | null, submissions: object[]) => () =>
  Promise.resolve(Response.json({ labId: 'x', publishedAt, submissions }));

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
async function open() {
  saveSession({ token: 'session', role: 'ta', email: 'ta@example.test' }, 'class-1');
  window.history.replaceState(null, '', '/#review');
  render(<App />);
  await flush();
  fireEvent.click(screen.getByRole('button', { name: 'All submissions' }));
}
async function choose(lab: string) {
  fireEvent.click(screen.getByLabelText('Lab'));
  fireEvent.click(screen.getByRole('option', { name: lab === 'lab-1' ? 'Loops' : 'Arrays' }));
  await flush();
}
/** The row of a student, opened. */
function row(name: string) {
  const details = screen.getByText(name, { selector: 'summary strong' }).closest('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  return within(details);
}

beforeEach(() => {
  vi.useFakeTimers();
  posted = [];
  labs = {
    'lab-1': reply(null, [
      submission('An', 'AC', [verdict('p1', false)]),
      submission('Binh', 'WA', []),
      submission('Chi', 'AC', [verdict('p2', true)]),
    ]),
    'lab-2': reply(null, [submission('Dung', 'AC', [])]),
  };
  const lab = (id: string, title: string) => ({
    id,
    title,
    opensAt: '2026-12-01T00:00:00Z',
    deadlineAt: '2026-12-30T00:00:00Z',
  });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const url = input as string;
      if (init?.method === 'POST') {
        posted.push({ url, body: JSON.parse(init.body as string) });
        return Promise.resolve(Response.json({ decision: 'violation' }));
      }
      const id = /^\/v1\/labs\/([\w-]+)\/reviews$/.exec(url)?.[1];
      if (id) return labs[id]!();
      if (url === '/v1/classes')
        return Promise.resolve(Response.json([{ id: 'class-1', code: 'C', name: 'Class' }]));
      if (url === '/v1/classes/class-1/labs')
        return Promise.resolve(Response.json([lab('lab-1', 'Loops'), lab('lab-2', 'Arrays')]));
      if (url === '/v1/classes/class-1/appeals')
        return Promise.resolve(Response.json({ appeals: [] }));
      return Promise.resolve(Response.json([]));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

it('the TA opens any submission of a lab, with or without verdicts', async () => {
  await open();
  await choose('lab-1');
  expect(screen.getByText('Wrong answer')).toBeTruthy();
  const an = row('An');
  expect(an.getByRole('heading', { name: /Rule p1/ })).toBeTruthy();
  expect(an.getByText('Not in the review queue')).toBeTruthy();
  const binh = row('Binh');
  expect(binh.getByText(/by Binh/)).toBeTruthy();
  expect(binh.getByText(/only an Accepted submission is checked/i)).toBeTruthy();
  expect(row('Chi').getByText('Not reviewed')).toBeTruthy();
});

it('a pass outside the queue becomes a violation, and the list shows it', async () => {
  await open();
  await choose('lab-1');
  const an = row('An');
  fireEvent.click(an.getByRole('button', { name: /^2 int main/ }));
  fireEvent.change(an.getByLabelText('Decision'), { target: { value: 'violation' } });
  fireEvent.change(an.getByLabelText('Reason for the student'), { target: { value: 'No loop.' } });
  labs['lab-1'] = reply(null, [
    submission('An', 'AC', [{ ...verdict('p1', false), decision: 'violation' }]),
  ]);
  fireEvent.click(an.getByRole('button', { name: 'Save decision' }));
  await flush();
  expect(posted).toEqual([
    {
      url: '/v1/classes/class-1/reviews/p1/decision',
      body: {
        decision: 'violation',
        evidence: [{ line: 2, text: 'int main() {}' }],
        reason: 'No loop.',
      },
    },
  ]);
  expect(an.getByText('Decision saved.')).toBeTruthy();
  expect(an.getByText('Reviewed')).toBeTruthy();
});

it('a published lab can be read but not changed', async () => {
  labs['lab-1'] = reply('2026-12-29T00:00:00.000Z', [
    submission('An', 'AC', [verdict('p1', false)]),
  ]);
  await open();
  await choose('lab-1');
  const an = row('An');
  fireEvent.change(an.getByLabelText('Decision'), { target: { value: 'pass' } });
  expect(an.getByRole<HTMLButtonElement>('button', { name: 'Save decision' }).disabled).toBe(true);
  expect(an.getByText('Lab published: decisions are final.')).toBeTruthy();
});

it('the answer for a lab the TA has left does not replace the lab on screen', async () => {
  let late!: (response: Response) => void;
  const slow = labs['lab-1']!;
  labs['lab-1'] = () => new Promise((resolve) => (late = resolve));
  await open();
  await choose('lab-1');
  await choose('lab-2');
  late(await slow());
  await flush();
  expect(screen.getByText('Dung')).toBeTruthy();
  expect(screen.queryByText('Binh')).toBeNull();
});

it('a lab that cannot load says so, and an empty lab says so too', async () => {
  labs['lab-1'] = () => Promise.resolve(Response.json({ detail: 'Down.' }, { status: 500 }));
  labs['lab-2'] = reply(null, []);
  await open();
  await choose('lab-1');
  expect(screen.getByRole('alert').textContent).toContain('Unable to load');
  await choose('lab-2');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('No submissions yet.')).toBeTruthy();
});

it('a decision being typed survives a look at the queue', async () => {
  await open();
  await choose('lab-1');
  const text = { target: { value: 'Half a sentence' } };
  fireEvent.change(row('An').getByLabelText('Reason for the student'), text);
  fireEvent.click(screen.getByRole('button', { name: 'Review queue' }));
  expect(screen.getByLabelText('Lab').closest('[hidden]')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'All submissions' }));
  expect(screen.getByLabelText('Lab').closest('[hidden]')).toBeNull();
  expect(screen.getByDisplayValue('Half a sentence')).toBeTruthy();
});

it('a save that ends after the TA has changed the lab does not bring the old lab back', async () => {
  await open();
  await choose('lab-1');
  const an = row('An');
  fireEvent.change(an.getByLabelText('Decision'), { target: { value: 'pass' } });
  const answer = vi.mocked(fetch).getMockImplementation()!;
  let saved!: (response: Response) => void;
  vi.mocked(fetch).mockImplementation((input, init) =>
    init?.method === 'POST' ? new Promise((resolve) => (saved = resolve)) : answer(input, init),
  );
  fireEvent.click(an.getByRole('button', { name: 'Save decision' }));
  await choose('lab-2');
  saved(Response.json({ decision: 'pass' }));
  await flush();
  expect(screen.getByText('Dung')).toBeTruthy();
  expect(screen.queryByText('Binh')).toBeNull();
});

it('coming back from the queue shows what changed there, and keeps what is typed', async () => {
  await open();
  await choose('lab-1');
  const text = { target: { value: 'Half a sentence' } };
  fireEvent.change(row('An').getByLabelText('Reason for the student'), text);
  fireEvent.click(screen.getByRole('button', { name: 'Review queue' }));
  labs['lab-1'] = reply('2026-12-29T00:00:00.000Z', [
    submission('An', 'AC', [verdict('p1', false)]),
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'All submissions' }));
  await flush();
  expect(screen.getByText('Lab published: decisions are final.')).toBeTruthy();
  expect(screen.getByDisplayValue('Half a sentence')).toBeTruthy();
});
