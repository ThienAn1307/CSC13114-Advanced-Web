import { useState } from 'react';
import type { KeyboardEvent } from 'react';

/**
 * The submitted code, one button per line; a pressed line is evidence. Only one line is a Tab
 * stop, so a long file does not keep a keyboard user from the form: the arrow keys do the rest.
 */
export function SourceLines({
  lines,
  selected,
  onToggle,
}: {
  lines: string[];
  /** 1-based, like the evidence of a verdict. */
  selected: Set<number>;
  onToggle: (line: number) => void;
}) {
  const [current, setCurrent] = useState(() =>
    selected.size ? Math.min(lines.length, ...selected) : 1,
  );

  function move(event: KeyboardEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    const next =
      event.key === 'ArrowDown'
        ? button.nextElementSibling
        : event.key === 'ArrowUp'
          ? button.previousElementSibling
          : null;
    if (!(next instanceof HTMLElement)) return;
    event.preventDefault();
    next.focus();
  }

  return (
    <div className="source" role="group" aria-label="Submission source">
      {lines.map((text, index) => {
        const line = index + 1;
        return (
          <button
            key={line}
            type="button"
            tabIndex={line === current ? 0 : -1}
            aria-pressed={selected.has(line)}
            onFocus={() => setCurrent(line)}
            onKeyDown={move}
            onClick={() => onToggle(line)}
          >
            <span>{line}</span> <code>{text}</code>
          </button>
        );
      })}
    </div>
  );
}
