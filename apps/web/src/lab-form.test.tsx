// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LabForm } from './LabForm.js';
import { stubDialog } from './stub-dialog.js';

stubDialog();

afterEach(cleanup);

function setTimes(opensAt: string, deadlineAt: string) {
  fireEvent.change(screen.getByLabelText('Opens'), { target: { value: opensAt } });
  fireEvent.change(screen.getByLabelText('Deadline'), { target: { value: deadlineAt } });
}

it('a deadline before the opening time is refused in the form, next to the deadline', () => {
  const onSubmit = vi.fn();
  const { container } = render(<LabForm onSubmit={onSubmit} />);
  setTimes('2026-12-20T10:00', '2026-12-20T09:00');

  fireEvent.submit(container.querySelector('form')!);

  expect(onSubmit).not.toHaveBeenCalled();
  const error = screen.getByText('The deadline must be after the opening time.');
  expect(screen.getByLabelText('Deadline').getAttribute('aria-describedby')).toBe(error.id);
});

it('a deadline after the opening time is sent, and the old error goes away', () => {
  const onSubmit = vi.fn();
  const { container } = render(<LabForm onSubmit={onSubmit} />);
  const form = container.querySelector('form')!;
  setTimes('2026-12-20T10:00', '2026-12-20T10:00');
  fireEvent.submit(form);
  expect(onSubmit).not.toHaveBeenCalled();

  setTimes('2026-12-20T10:00', '2026-12-20T12:00');
  fireEvent.submit(form);

  expect(onSubmit).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('The deadline must be after the opening time.')).toBeNull();
});

it('the New lab button opens the form in a dialog, and Close keeps what was typed', () => {
  const { container } = render(<LabForm onSubmit={() => undefined} />);
  const dialog = container.querySelector('dialog')!;
  expect(dialog.open).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'New lab' }));
  expect(dialog.open).toBe(true);
  expect(screen.getByRole('dialog', { name: 'New lab' })).toBe(dialog);
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Loops' } });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));

  expect(dialog.open).toBe(false);
  expect(screen.getByLabelText<HTMLInputElement>('Title').value).toBe('Loops');
});

it('a created lab closes the dialog and leaves an empty form', () => {
  const { container } = render(
    <LabForm onSubmit={(_event, _constraints, _cases, created) => created()} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'New lab' }));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Loops' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add constraint' }));
  fireEvent.submit(container.querySelector('form')!);

  expect(container.querySelector('dialog')!.open).toBe(false);
  expect(screen.getByLabelText<HTMLInputElement>('Title').value).toBe('');
  expect(screen.queryByLabelText('Constraint 2')).toBeNull();
});

it('an error from the server is shown inside the dialog, which covers the page', () => {
  render(<LabForm onSubmit={() => undefined} error="Invalid lab details." />);
  fireEvent.click(screen.getByRole('button', { name: 'New lab' }));
  expect(screen.getByRole('dialog').contains(screen.getByRole('alert'))).toBe(true);
});
