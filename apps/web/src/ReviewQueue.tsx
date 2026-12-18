import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { request } from './api.js';

interface Evidence {
  line: number;
  text: string;
}
const REFRESH_MS = 10_000;

interface LabRef {
  id: string;
  title: string;
}
/** The 200 body of POST /v1/labs/{labId}/publish (docs/contract/post-lab-publish.md, section 4). */
interface Published {
  publishedAt: string;
  decisions: number;
  deductedConstraints: number;
}
interface Proposal {
  id: string;
  submissionId: string;
  labId: string;
  studentName?: string;
  labTitle: string;
  constraint: string;
  deduction: number;
  verdict: 'pass' | 'violation' | 'unsure';
  evidence: Evidence[];
  reason: string | null;
  unsureCause: string | null;
  decidedBy: string;
  decision: 'pass' | 'violation' | null;
  reviewEvidence?: Evidence[] | null;
  source: string;
  history?: {
    reviewerId: string;
    previousDecision: string | null;
    decision: string;
    recordedAt: string;
  }[];
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function PublishRow({
  lab,
  token,
  published,
  onPublished,
  onBlocked,
}: {
  lab: LabRef;
  token: string;
  published: Published | undefined;
  onPublished: (labId: string, result: Published) => void;
  onBlocked: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function publish() {
    setBusy(true);
    setError('');
    try {
      onPublished(lab.id, await request<Published>(`/v1/labs/${lab.id}/publish`, token, {}));
      setConfirming(false);
    } catch (cause) {
      // A 409 publish-blocked detail already names both counts (publish.controller.ts).
      setError(cause instanceof Error ? cause.message : 'Unable to publish the lab.');
      setConfirming(false);
      await onBlocked().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" role="group" aria-label={lab.title}>
      <strong>{lab.title}</strong>
      {published ? (
        <p className="notice" role="status">
          Published at {new Date(published.publishedAt).toLocaleString()} ·{' '}
          {plural(published.decisions, 'decision')},{' '}
          {plural(published.deductedConstraints, 'deduction')}.
        </p>
      ) : confirming ? (
        <div className="stack">
          <p>Grades become final, students can read them, and the lab takes no more submissions.</p>
          <div>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={() => void publish()}>
              {busy ? 'Publishing…' : 'Confirm publish'}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className="secondary"
            aria-label={`Publish ${lab.title}`}
            onClick={() => setConfirming(true)}
          >
            Publish
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function ReviewItem({
  proposal,
  save,
  locked,
}: {
  proposal: Proposal;
  save: (id: string, decision: 'pass' | 'violation', evidence: Evidence[]) => Promise<void>;
  locked: boolean;
}) {
  const [decision, setDecision] = useState('');
  const [lineNumbers, setLineNumbers] = useState('');
  const [error, setError] = useState('');
  const lines = proposal.source.split('\n');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (decision !== 'pass' && decision !== 'violation') return;
    const values = lineNumbers.trim() ? lineNumbers.split(',').map((value) => value.trim()) : [];
    const numbers = values.map(Number);
    if (
      (decision === 'violation' && numbers.length === 0) ||
      values.some((value) => !/^\d+$/.test(value)) ||
      numbers.some((line) => !Number.isSafeInteger(line) || line < 1 || line > lines.length)
    ) {
      setError('Provide valid source line numbers for a violation.');
      return;
    }
    setError('');
    void save(
      proposal.id,
      decision,
      numbers.map((line) => ({ line, text: lines[line - 1]!.replace(/\r$/, '') })),
    );
  }

  return (
    <article className="review-item">
      <h3>
        {proposal.labTitle}: {proposal.constraint}
      </h3>
      <p>
        {proposal.studentName ?? 'Student'} · Submission {proposal.submissionId}
      </p>
      <p>
        Proposed: <strong>{proposal.verdict}</strong> · {proposal.decidedBy} · Deduction:{' '}
        {proposal.deduction} points
      </p>
      {proposal.unsureCause && <p>Unsure: {proposal.unsureCause}</p>}
      {proposal.reason && <p>{proposal.reason}</p>}
      {proposal.evidence.length > 0 && (
        <ul>
          {proposal.evidence.map((item) => (
            <li key={`${item.line}-${item.text}`}>
              Line {item.line}: {item.text}
            </li>
          ))}
        </ul>
      )}
      <p>TA decision: {proposal.decision ?? 'not reviewed'}</p>
      {proposal.reviewEvidence && proposal.reviewEvidence.length > 0 && (
        <div>
          <strong>TA evidence</strong>
          <ul>
            {proposal.reviewEvidence.map((item) => (
              <li key={`${item.line}-${item.text}`}>
                Line {item.line}: {item.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {proposal.history && proposal.history.length > 0 && (
        <details>
          <summary>Decision history</summary>
          <ul>
            {proposal.history.map((entry, index) => (
              <li key={index}>
                {entry.previousDecision ?? 'unreviewed'} → {entry.decision} · {entry.reviewerId} ·{' '}
                {new Date(entry.recordedAt).toLocaleString()}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary>Submission source</summary>
        <pre>{lines.map((line, index) => `${index + 1}: ${line}`).join('\n')}</pre>
      </details>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form className="stack" onSubmit={submit}>
        <label>
          Decision
          <select value={decision} onChange={(event) => setDecision(event.target.value)}>
            <option value="">Choose a decision</option>
            <option value="pass">Pass</option>
            <option value="violation">Violation</option>
          </select>
        </label>
        <label>
          Evidence line numbers
          <input
            value={lineNumbers}
            onChange={(event) => setLineNumbers(event.target.value)}
            placeholder="For example, 2, 5"
          />
        </label>
        {locked && <p>Lab published: decisions are final.</p>}
        <button disabled={!decision || locked}>Save decision</button>
      </form>
    </article>
  );
}

export function ReviewQueue({
  classId,
  token,
  labs = [],
}: {
  classId: string;
  token: string;
  labs?: LabRef[];
}) {
  const [items, setItems] = useState<Proposal[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [published, setPublished] = useState<Record<string, Published>>({});
  const url = `/v1/classes/${classId}/reviews`;

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  // Only the newest reload may change the screen: an older answer that arrives late (a slow poll
  // overtaken by the reload after a save, or one for a class the TA has left) is dropped.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const sequence = ++latest.current;
    try {
      const result = await request<Proposal[]>(url, token);
      if (sequence !== latest.current) return;
      setItems(result);
      setLoaded(true);
      setLoadError('');
      setUpdatedAt(new Date());
    } catch {
      if (sequence === latest.current) setLoadError('Unable to load the review queue.');
    }
  }, [url, token]);

  useEffect(() => {
    latest.current += 1;
    setItems([]);
    setLoaded(false);
    setLoadError('');
    setUpdatedAt(null);
    setError('');
    setNotice('');
    void load();
    // New verdicts arrive while the TA watches; a hidden tab does not poll.
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') void load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [url, load]);

  async function save(id: string, decision: 'pass' | 'violation', evidence: Evidence[]) {
    setError('');
    setNotice('');
    try {
      await request(`${url}/${id}/decision`, token, { decision, evidence });
      await load();
      setNotice('Decision saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save the decision.');
    }
  }

  return (
    <section className="card">
      <h2>Review queue</h2>
      <p>Verdicts are proposals. A TA must decide before any grade can be published.</p>
      <div>
        <button type="button" className="secondary" onClick={() => void load()}>
          Refresh
        </button>
        {updatedAt && <small>Updated {updatedAt.toLocaleTimeString()}</small>}
      </div>
      {loadError && (
        <p className="error" role="alert">
          {loadError}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {labs.length > 0 && (
        <div className="stack">
          <h3>Publish</h3>
          <p>The server refuses while any verdict has no TA decision.</p>
          {labs.map((lab) => (
            <PublishRow
              key={lab.id}
              lab={lab}
              token={token}
              published={published[lab.id]}
              onPublished={(labId, result) =>
                setPublished((current) => ({ ...current, [labId]: result }))
              }
              onBlocked={load}
            />
          ))}
        </div>
      )}
      {!loaded ? (
        !loadError && <p>Loading…</p>
      ) : items.length ? (
        items.map((item) => (
          <ReviewItem
            key={item.id}
            proposal={item}
            save={save}
            locked={published[item.labId] !== undefined}
          />
        ))
      ) : (
        <p>No proposals to review.</p>
      )}
    </section>
  );
}
