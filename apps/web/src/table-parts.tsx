import { useCallback, useEffect, useRef, useState } from 'react';

const ROWS_PER_PAGE = 10;

/** Letters without case or accents, so that "de quy" finds "Đệ quy". */
export const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ', 'd').trim();

/** For each column, the choices of its filter and which rows each choice keeps. */
export type Filters<T> = Record<string, Record<string, (row: T) => boolean>>;

/** One choice for each value that the rows have in a column. */
export function choices<T>(rows: T[], valueOf: (row: T) => string): Filters<T>[string] {
  const values = [...new Set(rows.map(valueOf))].sort((a, b) => a.localeCompare(b));
  return Object.fromEntries(values.map((value) => [value, (row: T) => valueOf(row) === value]));
}

/**
 * A search field and one filter per column above some rows, and the rows that pass all of them.
 * A choice shows how many rows it would leave, given the search and the filters of other columns.
 * A choice that no row has is left out, unless it is the one chosen.
 */
function useSearch<T>(
  all: T[],
  name: string,
  /** What a row is searched by. */
  textOf: (row: T) => string,
  filters: Filters<T>,
  onChange?: () => void,
) {
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const found = all.filter((row) => plain(textOf(row)).includes(plain(search)));
  const filtered = (except?: string) =>
    found.filter((row) =>
      Object.entries(filters).every(
        ([column, tests]) => column === except || (tests[chosen[column] ?? '']?.(row) ?? true),
      ),
    );
  const rows = filtered();
  const clear = useCallback(() => {
    setSearch('');
    setChosen({});
  }, []);
  const active = search.trim() !== '' || Object.values(chosen).some(Boolean);
  const bar = all.length > 0 && (
    <div className="search-bar">
      <input
        type="search"
        aria-label={`Search ${name}`}
        placeholder={`Search ${name}`}
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          onChange?.();
        }}
      />
      {Object.entries(filters).map(([column, tests]) => {
        const others = filtered(column);
        return (
          <select
            key={column}
            aria-label={`Filter by ${column}`}
            value={tests[chosen[column] ?? ''] ? chosen[column] : ''}
            onChange={(event) => {
              const { value } = event.target;
              setChosen((current) => ({ ...current, [column]: value }));
              onChange?.();
            }}
          >
            <option value="">{column}: all</option>
            {Object.entries(tests)
              .filter(([label, test]) => label === chosen[column] || all.some(test))
              .map(([label, test]) => (
                <option key={label} value={label}>
                  {label} ({others.filter(test).length})
                </option>
              ))}
          </select>
        );
      })}
      {active && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            clear();
            onChange?.();
          }}
        >
          Clear
        </button>
      )}
      <p aria-live="polite">
        {rows.length === 0
          ? `No ${name} match.`
          : active && `${rows.length} of ${all.length} ${name}`}
      </p>
    </div>
  );
  return { rows, bar, clear };
}

/** A table that is searched, filtered and split into pages; a new search starts at page 1. */
export function useTable<T>(
  all: T[],
  name: string,
  textOf: (row: T) => string,
  filters: Filters<T>,
) {
  const [page, setPage] = useState(0);
  const { rows, bar, clear } = useSearch(all, name, textOf, filters, () => setPage(0));
  const reset = useCallback(() => {
    clear();
    setPage(0);
  }, [clear]);
  const pageCount = Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE));
  const shown = Math.min(page, pageCount - 1);
  const pager = pageCount > 1 && (
    <nav className="pager" aria-label={`Pages of ${name}`}>
      <button
        type="button"
        className="secondary"
        disabled={shown === 0}
        onClick={() => setPage(shown - 1)}
      >
        Previous
      </button>
      <span>
        Page {shown + 1} of {pageCount}
      </span>
      <button
        type="button"
        className="secondary"
        disabled={shown === pageCount - 1}
        onClick={() => setPage(shown + 1)}
      >
        Next
      </button>
    </nav>
  );
  const onPage = rows.slice(shown * ROWS_PER_PAGE, (shown + 1) * ROWS_PER_PAGE);
  return { onPage, pager, bar, reset };
}

/**
 * The id of the row whose details stand in place of the table, or ''. The view is swapped under the
 * TA's hands, so the focus follows: to the title of what opened, and on the way back to the button
 * (data-open) they came from, or to the search field if a filter no longer shows that row.
 */
export function useOpened() {
  const card = useRef<HTMLElement>(null);
  const [opened, setOpened] = useState('');
  const cameFrom = useRef('');
  useEffect(() => {
    const target = opened ? '.detail:not([hidden]) h2' : `button[data-open="${cameFrom.current}"]`;
    const find = (selector: string) => card.current?.querySelector<HTMLElement>(selector);
    if (opened || cameFrom.current) (find(target) ?? find('input[type="search"]'))?.focus();
    cameFrom.current = opened;
  }, [opened]);
  return { card, opened, setOpened };
}

export function BackButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="secondary back"
      aria-label="Back"
      title="Back"
      disabled={disabled}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 12H4M11 5l-7 7 7 7" />
      </svg>
    </button>
  );
}
