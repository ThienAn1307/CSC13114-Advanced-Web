import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { LabRef } from './ReviewQueue.js';
import { plain } from './table-parts.js';

/**
 * A field to search a lab and choose it from a list that scrolls. The focus stays in the field; the
 * list only marks the lab that Enter would choose (the ARIA combobox pattern).
 */
export function LabPicker({
  labs,
  value,
  onChoose,
  required,
  disabled,
}: {
  labs: LabRef[];
  value: string;
  onChoose: (id: string) => void;
  /** In a form: the browser refuses to send it while no lab is chosen. */
  required?: boolean;
  disabled?: boolean | undefined;
}) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const chosen = labs.find((lab) => lab.id === value);
  const found = labs.filter((lab) => plain(lab.title).includes(plain(search)));

  useEffect(() => {
    const box = list.current;
    const option = box?.children[active];
    if (!box || !(option instanceof HTMLElement)) return;
    const bottom = option.offsetTop + option.offsetHeight;
    if (option.offsetTop < box.scrollTop) box.scrollTop = option.offsetTop;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  }, [open, active]);

  function show() {
    if (open) return;
    setSearch('');
    setActive(
      Math.max(
        0,
        labs.findIndex((lab) => lab.id === value),
      ),
    );
    setOpen(true);
  }

  function choose(lab: LabRef) {
    setOpen(false);
    if (lab.id !== value) onChoose(lab.id);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) show();
      else if (event.key === 'ArrowDown') setActive(Math.min(active + 1, found.length - 1));
      else setActive(Math.max(active - 1, 0));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      const lab = found[active];
      if (lab) choose(lab);
    } else if (event.key === 'Escape') setOpen(false);
  }

  return (
    <div className="picker">
      <label htmlFor={id}>Lab</label>
      <input
        id={id}
        role="combobox"
        autoComplete="off"
        required={required}
        disabled={disabled}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && found[active] ? `${id}-${found[active].id}` : undefined}
        placeholder={open && chosen ? chosen.title : 'Search or choose a lab'}
        value={open ? search : (chosen?.title ?? '')}
        onClick={show}
        onChange={(event) => {
          setOpen(true);
          setSearch(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
      />
      {open && (
        // The field would lose the focus, and the list would close, before the click arrives.
        <div className="picker-list" onMouseDown={(event) => event.preventDefault()}>
          <ul id={`${id}-list`} role="listbox" aria-label="Labs found" ref={list}>
            {found.map((lab, index) => (
              <li
                key={lab.id}
                id={`${id}-${lab.id}`}
                role="option"
                aria-selected={lab.id === value}
                className={index === active ? 'active' : undefined}
                onClick={() => choose(lab)}
              >
                {lab.title}
              </li>
            ))}
          </ul>
          {found.length === 0 && <p role="status">No lab matches “{search.trim()}”.</p>}
        </div>
      )}
    </div>
  );
}
