import { useState } from 'react';
import { StudentAppeal } from './Appeals.js';
import { LabDialog, byDeadline, deadlines, time } from './LabTable.js';
import type { Lab, Opened } from './LabTable.js';
import { LabResult, PublishedMark } from './LabResult.js';
import { statusTone, submissionLabels } from './submission-status.js';
import { choices, useTable } from './table-parts.js';

/** The labs of a class for a student. One lab opens in a dialog, with its published result. */
export function StudentLabs({
  labs,
  token,
  statusOf,
}: {
  labs: Lab[];
  token: string;
  /** The status of the student's latest submission to a lab. */
  statusOf: (labId: string) => string | undefined;
}) {
  const submitted = (lab: Lab) => {
    const status = statusOf(lab.id);
    return status ? (submissionLabels[status] ?? 'Status unavailable') : 'Not submitted';
  };
  const { onPage, pager, bar } = useTable(byDeadline(labs), 'labs', (lab) => lab.title, {
    Deadline: deadlines,
    'My submission': choices(labs, submitted),
  });
  const [opened, setOpened] = useState<Opened>(null);
  // Appeal reasons being typed, kept here because the dialog shows one lab at a time.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const lab = labs.find((item) => item.id === opened?.id);

  return (
    <>
      {bar}
      <table className="data-table" hidden={onPage.length === 0}>
        <thead>
          <tr>
            <th scope="col">Lab</th>
            <th scope="col">Deadline</th>
            <th scope="col">My submission</th>
            <th scope="col" className="wide">
              Mark
            </th>
            <th scope="col">
              <span className="visually-hidden">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {onPage.map((item) => {
            const status = statusOf(item.id);
            return (
              <tr key={item.id}>
                <th scope="row">{item.title}</th>
                <td>{time(item.deadlineAt)}</td>
                <td>
                  <span
                    className={`tag ${!status ? 'unpublished' : status === 'AC' ? 'accepted' : statusTone(status)}`}
                  >
                    {submitted(item)}
                  </span>
                </td>
                <td className="wide">
                  {status ? <PublishedMark labId={item.id} token={token} /> : '–'}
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
            );
          })}
        </tbody>
      </table>
      {pager}
      <LabDialog opened={opened} lab={lab} facts={lab ? { 'My submission': submitted(lab) } : {}}>
        {lab && (
          <>
            <h3>Result</h3>
            <LabResult
              key={lab.id}
              labId={lab.id}
              token={token}
              hasSubmission={!!statusOf(lab.id)}
              renderAppeal={(result, constraint) => {
                const draft = `${result.submissionId}:${constraint.constraintId}`;
                return result.submissionId ? (
                  <StudentAppeal
                    token={token}
                    submissionId={result.submissionId}
                    constraintId={constraint.constraintId}
                    appeal={constraint.appeal}
                    draft={drafts[draft]}
                    onDraft={(reason) => setDrafts((all) => ({ ...all, [draft]: reason }))}
                  />
                ) : null;
              }}
            />
          </>
        )}
      </LabDialog>
    </>
  );
}
