// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { LabTable } from './LabTable.js';

afterEach(cleanup);

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const lab = (title: string, opens: number, deadline: number, publishedAt?: string) => ({
  id: title,
  title,
  opensAt: inDays(opens),
  deadlineAt: inDays(deadline),
  ...(publishedAt ? { publishedAt } : {}),
});
const rows = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => [row.querySelector('th')!.textContent, row.querySelector('.tag')!.textContent]);

it('labs come latest deadline first, each with its state, and the Status filter keeps one', () => {
  render(
    <LabTable
      waiting={{}}
      labs={[
        lab('Done', -9, -5, inDays(-1)),
        lab('Late', -9, -2),
        lab('Soon', 3, 9),
        lab('Now', -1, 2),
      ]}
    />,
  );
  expect(rows()).toEqual([
    ['Soon', 'Not open yet'],
    ['Now', 'Open'],
    ['Late', 'Closed'],
    ['Done', 'Published'],
  ]);
  fireEvent.change(screen.getByLabelText('Filter by Status'), { target: { value: 'Closed' } });
  expect(rows()).toEqual([['Late', 'Closed']]);
});
