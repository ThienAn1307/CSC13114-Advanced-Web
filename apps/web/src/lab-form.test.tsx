// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LabForm } from './LabForm.js';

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

it('the New lab form is folded under a "New lab" summary, closed at first', () => {
  const { container } = render(<LabForm onSubmit={() => undefined} />);
  const details = container.querySelector('details')!;
  expect(details.open).toBe(false);
  expect(details.querySelector('summary')?.textContent).toBe('New lab');
  expect(details.contains(screen.getByRole('button', { name: 'Create lab' }))).toBe(true);
});
