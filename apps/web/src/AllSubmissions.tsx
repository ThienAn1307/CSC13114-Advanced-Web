import { useCallback, useEffect, useRef, useState } from 'react';
import { ReviewItem, plural } from './ReviewQueue.js';
import type { DecisionBody, LabRef, Proposal } from './ReviewQueue.js';
import { request } from './api.js';
import { statusTone, submissionLabels } from './submission-status.js';

/** The 200 body of GET /v1/labs/{labId}/reviews (docs/contract/get-lab-reviews.md). */
interface LabReviews {
  publishedAt: string | null;
  submissions: {
    submissionId: string;
    studentName: string;
    receivedAt: string;
    status: string;
    source: string;
    verdicts: Omit<Proposal, 'submissionId' | 'labId' | 'labTitle' | 'source'>[];
  }[];
}

function SubmissionRow({
  submission,
  lab,
  locked,
  save,
}: {
  submission: LabReviews['submissions'][number];
  lab: LabRef;
  locked: boolean;
  save: (id: string, body: DecisionBody) => Promise<void>;
}) {
  // A class has many files: each is drawn when it is first opened, then kept with what is typed.
  const [opened, setOpened] = useState(false);
  const { submissionId, studentName, status, source, verdicts } = submission;
  const waiting = verdicts.filter((item) => item.queued && !item.decision).length;
  return (
    <details
      className="submission-row"
      onToggle={(event) => event.currentTarget.open && setOpened(true)}
    >
      <summary>
        <strong>{studentName}</strong>{' '}
        <span className={`tag ${statusTone(status)}`}>
          {submissionLabels[status] ?? 'Status unavailable'}
        </span>{' '}
        {waiting > 0 && <span className="tag waiting">{waiting} not reviewed</span>}{' '}
        <small>
          {plural(verdicts.length, 'verdict')} · {new Date(submission.receivedAt).toLocaleString()}
        </small>
      </summary>
      {opened &&
        (verdicts.length > 0 ? (
          verdicts.map((item) => (
            <ReviewItem
              key={item.id}
              proposal={{
                ...item,
                submissionId,
                source,
                labId: lab.id,
                labTitle: lab.title,
                studentName,
              }}
              save={save}
              locked={locked}
            />
          ))
        ) : (
          <>
            <p>
              {status === 'AC'
                ? 'No verdicts: the lab has no constraints, or the check has not finished.'
                : 'No verdicts: only an Accepted submission is checked.'}
            </p>
            <pre className="source">{source}</pre>
          </>
        ))}
    </details>
  );
}

/**
 * Every counted submission of one lab. The queue lists what a TA must decide; here a TA may open
 * the rest and change any verdict before Publish.
 * Theo FAQ-10: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10
 */
export function AllSubmissions({
  classId,
  token,
  labs,
  shown,
}: {
  classId: string;
  token: string;
  labs: LabRef[];
  /** False while the TA looks at something else; coming back loads the lab again. */
  shown: boolean;
}) {
  const [labId, setLabId] = useState('');
  const [data, setData] = useState<LabReviews | null>(null);
  const [error, setError] = useState('');
  // Only the newest answer may change the screen; an older one may be for another lab.
  const latest = useRef(0);
  // The lab on screen now, for a save that ends after the TA has changed the lab.
  const chosen = useRef('');
  const lab = labs.find((item) => item.id === labId);

  const load = useCallback(async () => {
    const id = chosen.current;
    if (!id) return;
    const sequence = ++latest.current;
    try {
      const result = await request<LabReviews>(`/v1/labs/${id}/reviews`, token);
      if (sequence !== latest.current) return;
      setData(result);
      setError('');
    } catch {
      if (sequence === latest.current) setError('Unable to load the submissions of this lab.');
    }
  }, [token]);

  useEffect(() => {
    if (shown) void load();
  }, [shown, load]);

  function choose(id: string) {
    latest.current += 1;
    chosen.current = id;
    setLabId(id);
    setData(null);
    setError('');
    void load();
  }

  async function save(id: string, body: DecisionBody) {
    await request(`/v1/classes/${classId}/reviews/${id}/decision`, token, body);
    await load();
  }

  return (
    <section className="card">
      <h2>All submissions</h2>
      <p>
        The latest submission of each student. You may change any verdict until the lab is
        published; only those in the review queue must have a decision.
      </p>
      <label>
        Lab
        <select value={labId} onChange={(event) => choose(event.target.value)}>
          <option value="">Choose a lab</option>
          {labs.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {lab && (
        <p>
          <button type="button" className="secondary" onClick={() => void load()}>
            Refresh
          </button>
        </p>
      )}
      {lab && !data && !error && <p>Loading…</p>}
      {data?.publishedAt && (
        <p className="notice">
          Published at {new Date(data.publishedAt).toLocaleString()}. Decisions are final.
        </p>
      )}
      {data?.submissions.length === 0 && <p>No submissions yet.</p>}
      {lab &&
        data?.submissions.map((submission) => (
          <SubmissionRow
            key={submission.submissionId}
            submission={submission}
            lab={lab}
            locked={data.publishedAt !== null}
            save={save}
          />
        ))}
    </section>
  );
}
