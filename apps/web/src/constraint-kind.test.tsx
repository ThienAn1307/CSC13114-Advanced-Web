// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ConstraintKind } from './constraint-kind.js';
import { LabForm } from './LabForm.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();

afterEach(cleanup);

it('the lab form shows the hard-rule format next to each constraint', () => {
  render(<LabForm onSubmit={() => undefined} />);
  const constraint = screen.getByLabelText<HTMLTextAreaElement>('Constraint 1');
  expect(constraint.placeholder).toBe('Do not use `std::sort`.');
  expect(screen.getByText(/starts with "Do not use" or "Do not call"/)).toBeTruthy();

  fireEvent.change(constraint, { target: { value: 'Do not use `std::sort`.' } });
  expect(screen.getByText('Checked by: hard rule (bans std::sort)')).toBeTruthy();

  fireEvent.change(constraint, { target: { value: 'Implement merge sort yourself.' } });
  expect(screen.getByText('Checked by: model')).toBeTruthy();
});

it('Remove last then Add constraint gives an empty constraint', () => {
  render(<LabForm onSubmit={() => undefined} />);
  fireEvent.click(screen.getByRole('button', { name: 'New lab' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add constraint' }));
  fireEvent.change(screen.getByLabelText('Constraint 2'), {
    target: { value: 'Do not use `qsort`.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Remove last' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add constraint' }));
  expect(screen.getByLabelText<HTMLTextAreaElement>('Constraint 2').value).toBe('');
  expect(screen.queryByText(/bans qsort/)).toBeNull();
});

it('the lab list labels a "Do not use" constraint as checked by a hard rule', () => {
  render(
    <ul>
      <li>
        <ConstraintKind text="Do not call `qsort` or `std::sort`." />
      </li>
      <li>
        <ConstraintKind text="Implement merge sort yourself." />
      </li>
    </ul>,
  );
  expect(screen.getByText('Checked by: hard rule (bans qsort, std::sort)')).toBeTruthy();
  expect(screen.getByText('Checked by: model')).toBeTruthy();
});
