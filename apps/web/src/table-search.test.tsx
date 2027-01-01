// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { choices, useTable } from './table-parts.js';

afterEach(cleanup);

type Row = { title: string; open: boolean; by: string };
function Table({ rows }: { rows: Row[] }) {
  const { onPage, pager, bar } = useTable(rows, 'labs', (row) => row.title, {
    Status: { Open: (row) => row.open, Closed: (row) => !row.open },
    Teacher: choices(rows, (row) => row.by),
  });
  return (
    <>
      {bar}
      <ul>
        {onPage.map((row) => (
          <li key={row.title}>{row.title}</li>
        ))}
      </ul>
      {pager}
    </>
  );
}
const titles = () => screen.queryAllByRole('listitem').map((item) => item.textContent);
const search = (value: string) =>
  fireEvent.change(screen.getByLabelText('Search labs'), { target: { value } });
const filter = (column: string, value: string) =>
  fireEvent.change(screen.getByLabelText(`Filter by ${column}`), { target: { value } });
const optionsOf = (column: string) =>
  [...screen.getByLabelText<HTMLSelectElement>(`Filter by ${column}`).options].map(
    (option) => option.text,
  );

const rows = [
  { title: 'Đệ quy', open: true, by: 'An' },
  { title: 'Sorting', open: true, by: 'Binh' },
  { title: 'Sorting again', open: false, by: 'Binh' },
];

it('finds rows without regard to case or accents', () => {
  render(<Table rows={rows} />);
  search('DE QUY');
  expect(titles()).toEqual(['Đệ quy']);
  expect(screen.getByText('1 of 3 labs')).toBeTruthy();
});

it('a row must pass the search and the filter of every column', () => {
  render(<Table rows={rows} />);
  search('sort');
  expect(titles()).toEqual(['Sorting', 'Sorting again']);
  filter('Status', 'Open');
  expect(titles()).toEqual(['Sorting']);
  filter('Teacher', 'An');
  expect(titles()).toEqual([]);
  expect(screen.getByText('No labs match.')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(titles()).toHaveLength(3);
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
});

it('a choice counts what it would leave, given the filters of the other columns', () => {
  render(<Table rows={rows} />);
  expect(optionsOf('Status')).toEqual(['Status: all', 'Open (2)', 'Closed (1)']);
  filter('Teacher', 'Binh');
  expect(optionsOf('Status')).toEqual(['Status: all', 'Open (1)', 'Closed (1)']);
  expect(optionsOf('Teacher')).toEqual(['Teacher: all', 'An (1)', 'Binh (2)']);
});

it('a choice that no row has is not offered', () => {
  render(<Table rows={rows.filter((row) => row.open)} />);
  expect(optionsOf('Status')).toEqual(['Status: all', 'Open (2)']);
});

it('a search made on page 2 shows its results from page 1', () => {
  render(
    <Table
      rows={Array.from({ length: 25 }, (_, i) => ({ title: `Lab ${i + 1}`, open: true, by: 'An' }))}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(titles()[0]).toBe('Lab 11');
  search('lab');
  expect(titles()[0]).toBe('Lab 1');
});
