import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useCloseOnLeave } from './close-on-leave.js';
import { ConstraintKind } from './constraint-kind.js';
import { ShowHide } from './ShowHide.js';
import { useTable } from './table-parts.js';

export type Lab = {
  id: string;
  title: string;
  opensAt: string;
  deadlineAt: string;
  publishedAt?: string;
  statement?: string;
  constraints?: { id: string; text: string; deduction: number }[];
  testCases?: { input: string; expectedOutput: string }[];
};

export function Constraints({ constraints }: { constraints: NonNullable<Lab['constraints']> }) {
  return (
    <ul className="constraints">
      {constraints.map((constraint) => (
        <li key={constraint.id}>
          <div>{constraint.text}</div>
          <strong>
            {constraint.deduction} {constraint.deduction === 1 ? 'point' : 'points'}
          </strong>
          <ConstraintKind text={constraint.text} />
        </li>
      ))}
    </ul>
  );
}

function state(lab: Lab) {
  if (lab.publishedAt) return 'Published';
  if (Date.now() < Date.parse(lab.opensAt)) return 'Not open yet';
  return Date.now() <= Date.parse(lab.deadlineAt) ? 'Open' : 'Closed';
}
/** The latest deadline first. */
export const byDeadline = (labs: Lab[]) =>
  [...labs].sort(
    (a, b) => Date.parse(b.deadlineAt) - Date.parse(a.deadlineAt) || a.title.localeCompare(b.title),
  );
const daysLeft = (lab: Lab) => (Date.parse(lab.deadlineAt) - Date.now()) / 86_400_000;
export const deadlines = {
  Passed: (lab: Lab) => daysLeft(lab) < 0,
  'Within 7 days': (lab: Lab) => daysLeft(lab) >= 0 && daysLeft(lab) <= 7,
  Later: (lab: Lab) => daysLeft(lab) > 7,
} satisfies Record<string, (lab: Lab) => boolean>;
export const time = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });

/** A new object each time, so that the same lab can be opened again. */
export type Opened = { id: string } | null;

/** One lab in a dialog. Closing keeps the content; opening another lab starts anew. */
export function LabDialog({
  opened,
  lab,
  facts,
  children,
}: {
  opened: Opened;
  lab: Lab | undefined;
  /** Shown next to the dates. */
  facts: Record<string, string>;
  /** Directly under the head, so that the mark of a student joins it. */
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useCloseOnLeave(dialog);
  useEffect(() => {
    if (!opened) return;
    dialog.current?.showModal();
    // The browser would focus the first control, which scrolls a mark at the top out of view.
    dialog.current?.querySelector('h2')?.focus();
  }, [opened]);
  return (
    <dialog ref={dialog} aria-labelledby="lab-title" className="lab">
      {lab && (
        <div key={lab.id}>
          <div className="dialog-head">
            <h2 id="lab-title" tabIndex={-1}>
              {lab.title}
            </h2>
            <dl className="facts">
              <div>
                <dt>Opens</dt>
                <dd>{time(lab.opensAt)}</dd>
              </div>
              <div>
                <dt>Deadline</dt>
                <dd>{time(lab.deadlineAt)}</dd>
              </div>
              {Object.entries(facts).map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          {children}
          {lab.statement && (
            <>
              <h3>Problem statement</h3>
              <p className="preformatted">{lab.statement}</p>
            </>
          )}
          {lab.constraints && (
            <>
              <h3>Constraints</h3>
              <Constraints constraints={lab.constraints} />
            </>
          )}
          {lab.testCases && (
            <details className="fold">
              <summary>
                Test cases ({lab.testCases.length}) <ShowHide />
              </summary>
              {lab.testCases.map((testCase, index) => (
                <section className="case" key={index}>
                  <h4>Test {index + 1}</h4>
                  <div>
                    <p>Input</p>
                    <pre>{testCase.input}</pre>
                  </div>
                  <div>
                    <p>Expected output</p>
                    <pre>{testCase.expectedOutput}</pre>
                  </div>
                </section>
              ))}
            </details>
          )}
        </div>
      )}
      <div className="dialog-actions">
        <button type="button" className="secondary" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  );
}

/** The labs of a class for its TA, the latest deadline first. One lab opens in a dialog. */
export function LabTable({
  labs,
  waiting,
}: {
  labs: Lab[];
  /** How many verdicts of each lab wait for a TA; null when the queue cannot load. */
  waiting: Record<string, number> | null;
}) {
  const is = (name: string) => (lab: Lab) => state(lab) === name;
  const { onPage, pager, bar } = useTable(byDeadline(labs), 'labs', (lab) => lab.title, {
    Deadline: deadlines,
    Constraints: {
      'With constraints': (lab) => !!lab.constraints?.length,
      'No constraints': (lab) => !lab.constraints?.length,
    },
    Status: {
      'Not open yet': is('Not open yet'),
      Open: is('Open'),
      Closed: is('Closed'),
      Published: is('Published'),
      'Not reviewed': (lab) => !!waiting?.[lab.id],
    },
  });
  const [opened, setOpened] = useState<Opened>(null);
  const lab = labs.find((item) => item.id === opened?.id);

  return (
    <>
      {bar}
      <table className="data-table" hidden={onPage.length === 0}>
        <thead>
          <tr>
            <th scope="col">Lab</th>
            <th scope="col" className="wide">
              Opens
            </th>
            <th scope="col">Deadline</th>
            <th scope="col" className="wide">
              Constraints
            </th>
            <th scope="col">Status</th>
            <th scope="col">
              <span className="visually-hidden">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {onPage.map((item) => (
            <tr key={item.id}>
              <th scope="row">{item.title}</th>
              <td className="wide">{time(item.opensAt)}</td>
              <td>{time(item.deadlineAt)}</td>
              <td className="wide">{item.constraints?.length ?? 0}</td>
              <td>
                <span className={`tag ${state(item) === 'Closed' ? 'unpublished' : 'neutral'}`}>
                  {state(item)}
                </span>
                {waiting?.[item.id] && (
                  <span className="tag waiting">{waiting[item.id]} not reviewed</span>
                )}
              </td>
              <td>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setOpened({ id: item.id })}
                >
                  Open lab <span className="visually-hidden">{item.title}</span>
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {pager}
      <LabDialog opened={opened} lab={lab} facts={lab ? { Status: state(lab) } : {}} />
    </>
  );
}
