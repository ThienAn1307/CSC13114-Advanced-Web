// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StudentAppeal, TaAppeals } from './Appeals.js';
import { openAppeal } from './open-lab.js';
import { request } from './api.js';

vi.mock('./api.js', () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const token = crypto.randomUUID();
const student = { token, submissionId: 'submission-1', constraintId: 'rule-1' };
const pending = {
  appealId: 'appeal-1',
  status: 'pending' as const,
  reason: 'The example is commented out.',
  decisionReason: null,
  previousMark: null,
  newMark: null,
};
const rejected = {
  ...pending,
  status: 'rejected' as const,
  decisionReason: 'The call is active on line 5.',
};
const accepted = {
  ...pending,
  status: 'accepted' as const,
  decisionReason: 'The comment does cover line 5.',
  previousMark: 950,
  newMark: 1000,
};
const row = {
  ...pending,
  studentName: 'Example Student',
  labTitle: 'Sorting',
  constraintText: 'Do not use std::sort.',
  decision: 'violation',
  deduction: 50,
  evidence: [{ line: 5, text: '/* std::sort(a, b); */' }],
  createdAt: '2026-12-16T13:02:00Z',
};
const queue = '/v1/classes/class-1/appeals';

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}
function write(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

afterEach(() => {
  cleanup();
  api.mockReset();
  vi.restoreAllMocks();
});

it('a student appeals a deduction with a reason and sees it pending', async () => {
  let resolve!: (value: typeof pending) => void;
  const deferred = new Promise<typeof pending>((done) => {
    resolve = done;
  });
  api.mockReturnValueOnce(deferred);
  render(<StudentAppeal {...student} appeal={null} />);
  fireEvent.click(button('Appeal'));
  write('Appeal reason', '   ');
  expect(button('Submit appeal').disabled).toBe(true);
  write('Appeal reason', pending.reason);
  fireEvent.click(button('Submit appeal'));
  expect(button('Sending…').disabled).toBe(true);
  expect(api).toHaveBeenCalledExactlyOnceWith('/v1/appeals', token, {
    submissionId: student.submissionId,
    constraintId: student.constraintId,
    reason: pending.reason,
  });
  resolve(pending);
  expect(await screen.findByText('Pending')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Appeal' })).toBeNull();
});

it('the API error is shown when the appeal is refused', async () => {
  const problem = { title: 'Lab not published', detail: 'Appeal only after Publish.' };
  api.mockRejectedValueOnce(Object.assign(new Error(problem.detail), problem));
  render(<StudentAppeal {...student} appeal={null} />);
  fireEvent.click(button('Appeal'));
  write('Appeal reason', pending.reason);
  fireEvent.click(button('Submit appeal'));
  const error = await screen.findByRole('alert');
  expect(error.textContent).toContain(problem.title);
  expect(error.textContent).toContain(problem.detail);
  expect(screen.getByDisplayValue(pending.reason)).toBeTruthy();
  fireEvent.click(button('Cancel'));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
});

it('the TA rejects with a reason and the student sees the reason', async () => {
  api
    .mockResolvedValueOnce({ appeals: [row] })
    .mockResolvedValueOnce(rejected)
    .mockResolvedValueOnce({ appeals: [{ ...row, ...rejected }] });
  const ta = render(<TaAppeals token={token} classId="class-1" />);
  expect(await screen.findByText('Appeals (1 pending)')).toBeTruthy();
  await openAppeal();
  expect(button('Reject').disabled).toBe(true);
  write('TA reason', rejected.decisionReason);
  fireEvent.click(button('Reject'));
  expect(await screen.findByText('Rejected')).toBeTruthy();
  expect(api).toHaveBeenCalledWith('/v1/appeals/appeal-1/decision', token, {
    decision: 'rejected',
    reason: rejected.decisionReason,
  });
  ta.unmount();
  const studentTab = render(<StudentAppeal {...student} appeal={pending} />);
  studentTab.rerender(<StudentAppeal {...student} appeal={rejected} />);
  expect(screen.getByText(rejected.decisionReason)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Reopen' })).toBeNull();
});

it('the TA reopens and accepts, and the student sees the new mark', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  api
    .mockResolvedValueOnce({ appeals: [{ ...row, ...rejected }] })
    .mockResolvedValueOnce(pending)
    .mockResolvedValueOnce({ appeals: [row] })
    .mockResolvedValueOnce(accepted)
    .mockResolvedValueOnce({ appeals: [{ ...row, ...accepted, decision: 'pass' }] });
  const ta = render(<TaAppeals token={token} classId="class-1" />);
  await screen.findByText('Rejected');
  await openAppeal();
  write('TA reason', 'Check the comment boundary again.');
  fireEvent.click(button('Reopen'));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Example Student'));
  expect(api).toHaveBeenCalledWith('/v1/appeals/appeal-1/reopen', token, {
    reason: 'Check the comment boundary again.',
  });
  await screen.findByText('Pending');
  write('TA reason', accepted.decisionReason);
  fireEvent.click(button('Accept'));
  expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('−0.50 points'));
  expect(api).toHaveBeenCalledWith('/v1/appeals/appeal-1/decision', token, {
    decision: 'accepted',
    reason: accepted.decisionReason,
  });
  await screen.findByText('Accepted');
  ta.unmount();
  render(<StudentAppeal {...student} appeal={accepted} />);
  expect(screen.getByText(/9\.50 → 10\.00/)).toBeTruthy();
  expect(screen.getByText(accepted.decisionReason)).toBeTruthy();
});

it('the TA sees who decided, when and why for each step; a pending appeal has no history', async () => {
  const history = [
    {
      action: 'rejected',
      taName: 'TA One',
      reason: 'Line 5 calls it.',
      recordedAt: '2026-12-17T02:00:00Z',
    },
    {
      action: 'reopened',
      taName: 'TA Two',
      reason: 'Look again.',
      recordedAt: '2026-12-17T03:00:00Z',
    },
    {
      action: 'accepted',
      taName: 'TA Two',
      reason: 'It is a comment.',
      recordedAt: '2026-12-17T04:00:00Z',
    },
  ];
  api.mockResolvedValueOnce({
    appeals: [
      { ...row, appealId: 'appeal-2', studentName: 'No History', history: [] },
      { ...row, ...accepted, decision: 'pass', history },
    ],
  });
  render(<TaAppeals token={token} classId="class-1" />);
  await openAppeal('No History');
  expect(screen.queryByText('Decision history')).toBeNull();
  fireEvent.click(button('Back'));
  await openAppeal('Example Student');
  expect(await screen.findAllByText('Decision history')).toHaveLength(1);
  const steps = screen.getAllByTestId('appeal-step').map((step) => step.textContent);
  expect(steps).toHaveLength(3);
  history.forEach((entry, index) => {
    expect(steps[index]).toContain(entry.taName);
    expect(steps[index]).toContain(entry.reason);
    expect(steps[index]).toContain(new Date(entry.recordedAt).toLocaleString());
  });
  expect(steps[0]).toMatch(/^Rejected/);
  expect(steps[1]).toMatch(/^Reopened/);
  expect(steps[2]).toMatch(/^Accepted/);
});

it('the deduction is shown in points: 50 becomes −0.50 points', async () => {
  api.mockResolvedValueOnce({ appeals: [row] });
  render(<TaAppeals token={token} classId="class-1" />);
  expect(await screen.findByText(/−0\.50 points/)).toBeTruthy();
  await openAppeal();
  expect(screen.getByText(/std::sort\(a, b\)/)).toBeTruthy();
  expect(screen.getByText(pending.reason)).toBeTruthy();
  expect(screen.queryByText(/appeal-1/)).toBeNull();
});

it('cancelling confirmation does not post, and Refresh preserves drafts for a pending appeal', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  api.mockResolvedValue({ appeals: [row] });
  render(<TaAppeals token={token} classId="class-1" />);
  await screen.findByText('Pending');
  await openAppeal();
  write('TA reason', 'Review line 5.');
  fireEvent.click(button('Accept'));
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(button('Back'));
  fireEvent.click(button('Refresh'));
  await waitFor(() => expect(button('Refresh').disabled).toBe(false));
  expect(api).toHaveBeenNthCalledWith(2, queue, token);
  await openAppeal();
  expect(screen.getByDisplayValue('Review line 5.')).toBeTruthy();
});

it('switching submissions never carries a draft over to a different submission', () => {
  const view = render(<StudentAppeal {...student} appeal={null} />);
  fireEvent.click(button('Appeal'));
  write('Appeal reason', pending.reason);
  view.rerender(<StudentAppeal {...student} submissionId="submission-2" appeal={null} />);
  expect(screen.queryByDisplayValue(pending.reason)).toBeNull();
  expect(button('Appeal')).toBeTruthy();
});
