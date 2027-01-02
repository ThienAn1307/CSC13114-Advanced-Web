// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LabResult } from './LabResult.js';
import { LabTable } from './LabTable.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const violation = {
  constraintId: 'one',
  text: 'Use a loop',
  decision: 'violation',
  deduction: 300,
  evidence: [],
  reason: null,
  appeal: null,
};

/** Waits for the published mark of this result. */
async function show(mark: number, constraints: object[], judgeStatus = 'AC') {
  const body = { labId: 'lab', submissionId: 's', publishedAt: '', judgeStatus, mark, constraints };
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() => Promise.resolve(Response.json(body))),
  );
  render(<LabResult labId="lab" token="t" hasSubmission />);
  await screen.findByText(`Published mark: ${(mark / 100).toFixed(2)} / 10`);
}

it('says how much the violations took from the full mark', async () => {
  await show(400, [violation, { ...violation, constraintId: 'two' }]);
  expect(screen.getByText('10.00 full mark, 6.00 deducted')).toBeTruthy();
});

it('says that nothing was deducted from a full mark', async () => {
  await show(1000, []);
  expect(screen.getByText('Full mark, nothing deducted')).toBeTruthy();
});

it('explains no mark that the judge gave, not the deductions', async () => {
  await show(0, [], 'WA');
  expect(screen.queryByText(/full mark/i)).toBeNull();
  expect(screen.getByRole('heading', { level: 3, name: 'Result' })).toBeTruthy();
});

it('does not count a deduction that an accepted appeal removed', async () => {
  await show(700, [violation, { ...violation, constraintId: 'two', decision: 'pass' }]);
  expect(screen.getByText('10.00 full mark, 3.00 deducted')).toBeTruthy();
  expect(screen.getByText('Deduction removed')).toBeTruthy();
});

it('opens a lab at its title, not at the first control below the mark', () => {
  const dates = { opensAt: '2026-12-12T01:00:00Z', deadlineAt: '2026-12-22T16:59:00Z' };
  render(<LabTable labs={[{ id: 'lab', title: 'Sorting', ...dates }]} waiting={null} />);
  fireEvent.click(screen.getByRole('button', { name: 'Open lab Sorting' }));
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Sorting' }));
});
