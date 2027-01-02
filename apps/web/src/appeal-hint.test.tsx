// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TaAppeals } from './Appeals.js';
import { openAppeal } from './open-lab.js';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

/** Opens one appeal as the TA. */
async function open(status: 'pending' | 'rejected') {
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
    evidence: [],
    status,
    reason: 'Please check the loop.',
    decisionReason: status === 'rejected' ? 'No loop found.' : null,
    previousMark: null,
    newMark: null,
    createdAt: '2026-12-20T12:00:00Z',
  };
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>().mockResolvedValue(Response.json({ appeals: [row] })),
  );
  render(<TaAppeals token="session" classId="c" />);
  await openAppeal();
}

it('tells the TA to write a reason for the student, until there is one', async () => {
  await open('pending');
  expect(screen.getByText('Write a reason first. The student reads it.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('TA reason'), { target: { value: 'No loop found.' } });
  expect(screen.queryByText(/Write a reason first/)).toBeNull();
});

it('does not say that the student reads the reason of a reopen', async () => {
  await open('rejected');
  expect(screen.getByText('Write a reason first. It stays in the decision history.')).toBeTruthy();
  expect(screen.queryByText(/The student reads it/)).toBeNull();
});
