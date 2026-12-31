// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { saveSession } from './session.js';
import { TaAppeals } from './Appeals.js';
import { openAppeal } from './open-lab.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const row = {
  appealId: 'appeal-1',
  submissionId: 's',
  constraintId: 'rule',
  labId: 'lab',
  studentName: 'Linh',
  labTitle: 'Sorting',
  constraintText: 'Use a loop',
  decision: 'violation',
  deduction: 50,
  evidence: [{ line: 3, text: 'sort();' }],
  status: 'pending',
  reason: 'Please check the loop.',
  decisionReason: null,
  previousMark: null,
  newMark: null,
  createdAt: '2026-12-20T12:00:00Z',
};
const accepted = {
  ...row,
  status: 'accepted',
  decision: 'pass',
  decisionReason: 'The loop is present.',
  previousMark: 950,
  newMark: 1000,
};

it.each(['Reject', 'Accept'])(
  'a conflicting %s shows the other TA’s decision without submitting again',
  async (action) => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ appeals: [row] }))
      .mockResolvedValueOnce(
        Response.json(
          { title: 'Appeal already decided', detail: 'Another TA decided this appeal.' },
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(Response.json({ appeals: [accepted] }));
    vi.stubGlobal('fetch', fetchMock);
    render(<TaAppeals token="session" classId="c" />);
    await openAppeal();
    fireEvent.change(await screen.findByLabelText('TA reason'), {
      target: { value: 'No loop found.' },
    });
    fireEvent.click(screen.getByRole('button', { name: action }));
    expect(await screen.findByText('Accepted')).toBeTruthy();
    expect(screen.getByText(accepted.decisionReason)).toBeTruthy();
    expect(screen.getByText('Appeals (0 pending)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Another TA decided this appeal.');
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ['/v1/classes/c/appeals', 'GET'],
      ['/v1/appeals/appeal-1/decision', 'POST'],
      ['/v1/classes/c/appeals', 'GET'],
    ]);
  },
);

it('describes the TA decision and the points affected in plain language', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        appeals: [
          row,
          { ...accepted, appealId: 'appeal-2', submissionId: 's2', studentName: 'Minh' },
        ],
      }),
    ),
  );
  render(<TaAppeals token="session" classId="c" />);
  await openAppeal(row.studentName);
  const fact = (name: string) =>
    screen.getByText(name, { selector: 'dt' }).nextElementSibling?.textContent;
  expect(fact('TA decision')).toBe('Violation confirmed');
  expect(fact('Deduction')).toBe('−0.50 points');
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  await openAppeal('Minh');
  expect(fact('TA decision')).toBe('Requirement met');
  expect(fact('Deduction')).toBe('Removed');
});

function openClass(role: 'student' | 'ta', result?: () => Response) {
  saveSession({ token: 'session', role, email: role + '@example.test' }, 'c');
  const routes = new Map<string, unknown>([
    ['/v1/classes', [{ id: 'c', code: 'CSC', name: 'Algorithms' }]],
    [
      '/v1/classes/c/labs',
      [
        {
          id: 'lab',
          title: row.labTitle,
          deadlineAt: '2026-12-19T00:00:00Z',
          constraints: [{ id: 'rule', text: row.constraintText, deduction: 0.5 }],
        },
      ],
    ],
    [
      '/v1/submissions',
      [{ id: 's', labId: 'lab', status: 'AC', receivedAt: '2026-12-18T12:00:00Z' }],
    ],
    ['/v1/classes/c/appeals', { appeals: [row] }],
    ['/v1/classes/c/reviews', []],
  ]);
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/v1/labs/lab/result' && result) return Promise.resolve(result());
      if (!routes.has(url)) throw new Error('Unexpected route: ' + url);
      return Promise.resolve(Response.json(routes.get(url)));
    }),
  );
  render(<App />);
}

/** The timers are fake, so nothing here may wait. */
async function openStudentLab() {
  fireEvent.click(screen.getByRole('button', { name: /^Open lab/ }));
  await act(() => vi.advanceTimersByTimeAsync(0));
}

it('the TA finds Appeals on a page of its own', async () => {
  window.history.replaceState(null, '', '/#appeals');
  openClass('ta');
  expect(await screen.findByRole('heading', { name: 'Appeals (1 pending)' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Review queue' })).toBeNull();
});

// Theo FAQ-13: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13
it('a student gets the appeal button only after Publish, on a deduction', async () => {
  vi.useFakeTimers();
  let published = false;
  await act(async () => {
    openClass('student', () =>
      published
        ? Response.json({
            labId: row.labId,
            submissionId: row.submissionId,
            publishedAt: '2026-12-20T11:00:00Z',
            judgeStatus: 'AC',
            mark: 950,
            constraints: [
              {
                constraintId: row.constraintId,
                text: row.constraintText,
                decision: 'violation',
                deduction: 50,
                evidence: row.evidence,
                reason: null,
                appeal: null,
              },
            ],
          })
        : Response.json({ title: 'Lab not found', detail: 'Lab not found.' }, { status: 404 }),
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  await openStudentLab();
  expect(screen.getByText('No published result available yet.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Appeal' })).toBeNull();
  published = true;
  await act(() => vi.advanceTimersByTimeAsync(2000));
  fireEvent.click(screen.getByRole('button', { name: 'Appeal' }));
  expect(screen.getByLabelText('Appeal reason')).toBeTruthy();
});

it('polling the published result replaces the pending deduction with the corrected mark', async () => {
  vi.useFakeTimers();
  let decision: typeof row | typeof accepted = row;
  await act(async () => {
    openClass('student', () =>
      Response.json({
        labId: row.labId,
        submissionId: row.submissionId,
        publishedAt: '2026-12-20T11:00:00Z',
        judgeStatus: 'AC',
        mark: decision.newMark ?? 950,
        constraints: [
          {
            constraintId: row.constraintId,
            text: row.constraintText,
            decision: decision.decision,
            deduction: 50,
            evidence: row.evidence,
            appeal: decision,
          },
        ],
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  await openStudentLab();
  expect(screen.getByText('Published mark: 9.50 / 10')).toBeTruthy();
  expect(screen.getByText('Pending')).toBeTruthy();
  decision = accepted;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(screen.getByText('Published mark: 10.00 / 10')).toBeTruthy();
  expect(screen.getByText('Mark: 9.50 → 10.00')).toBeTruthy();
  expect(screen.getByText(accepted.decisionReason)).toBeTruthy();
  expect(screen.queryByText('Pending')).toBeNull();
});

it('a validation error keeps the TA draft and does not reload the list', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ appeals: [row] }))
    .mockResolvedValueOnce(
      Response.json({ title: 'Validation failed', detail: 'Invalid reason.' }, { status: 422 }),
    );
  vi.stubGlobal('fetch', fetchMock);
  render(<TaAppeals token="session" classId="c" />);
  await openAppeal();
  fireEvent.change(await screen.findByLabelText('TA reason'), {
    target: { value: 'Check line 3.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Invalid reason.');
  expect(screen.getByDisplayValue('Check line 3.')).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
