// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LabPicker } from './LabPicker.js';

const labs = ['Đệ quy', 'Loops', 'Linked list', 'Balanced brackets'].map((title, i) => ({
  id: `lab-${i}`,
  title,
}));
const onChoose = vi.fn<(id: string) => void>();
const field = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Lab' });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const press = (key: string) => fireEvent.keyDown(field(), { key });
const options = () => screen.queryAllByRole('option').map((option) => option.textContent);
const active = () =>
  document.getElementById(field().getAttribute('aria-activedescendant') ?? '')?.textContent;

beforeEach(() => {
  render(<LabPicker labs={labs} value="lab-1" onChoose={onChoose} />);
});
afterEach(() => {
  cleanup();
  onChoose.mockReset();
});

it('shows the chosen lab, and every lab once it is opened', () => {
  expect(field().value).toBe('Loops');
  expect(options()).toEqual([]);
  fireEvent.click(field());
  expect(options()).toEqual(labs.map((lab) => lab.title));
  expect(screen.getByRole('option', { selected: true }).textContent).toBe('Loops');
});

it.each([
  ['li', ['Linked list']],
  ['  LOOP ', ['Loops']],
  ['de quy', ['Đệ quy']],
])('typing "%s" keeps the labs whose title has it, whatever the case or accents', (text, found) => {
  type(text);
  expect(options()).toEqual(found);
});

it('says so when no lab matches, and Enter then chooses nothing', () => {
  type('graph');
  expect(screen.getByRole('status').textContent).toBe('No lab matches “graph”.');
  press('Enter');
  expect(onChoose).not.toHaveBeenCalled();
});

it('a click on a lab chooses it and closes the list', () => {
  type('bal');
  fireEvent.click(screen.getByRole('option', { name: 'Balanced brackets' }));
  expect(onChoose.mock.calls).toEqual([['lab-3']]);
  expect(options()).toEqual([]);
});

it('the arrow keys move through the list and Enter chooses', () => {
  press('ArrowDown');
  expect(active()).toBe('Loops');
  press('ArrowDown');
  press('ArrowDown');
  press('ArrowDown');
  expect(active()).toBe('Balanced brackets');
  press('ArrowUp');
  expect(active()).toBe('Linked list');
  press('Enter');
  expect(onChoose.mock.calls).toEqual([['lab-2']]);
});

it.each(['Escape', 'blur'])('%s closes the list and brings the chosen lab back', (how) => {
  type('bal');
  if (how === 'blur') fireEvent.blur(field());
  else press(how);
  expect(options()).toEqual([]);
  expect(field().value).toBe('Loops');
  expect(onChoose).not.toHaveBeenCalled();
});

it('choosing the lab that is already chosen changes nothing, so a retry keeps its key', () => {
  fireEvent.click(field());
  fireEvent.click(screen.getByRole('option', { selected: true }));
  expect(onChoose).not.toHaveBeenCalled();
});
