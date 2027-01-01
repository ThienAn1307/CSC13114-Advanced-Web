import { useEffect, useState } from 'react';
import { EvidenceLines } from './ReviewQueue.js';
import { ShowHide } from './ShowHide.js';
import { BackButton, choices, useOpened, useTable } from './table-parts.js';
import { ApiError, request } from './api.js';

export interface AppealView {
  appealId: string;
  status: 'pending' | 'rejected' | 'accepted';
  reason: string;
  decisionReason: string | null;
  previousMark?: number | null;
  newMark?: number | null;
}

interface AppealRow extends AppealView {
  studentName: string;
  labTitle: string;
  constraintText: string;
  decision: 'pass' | 'violation';
  deduction: number;
  evidence: { line: number; text: string }[];
  createdAt: string;
  history?: {
    action: 'accepted' | 'rejected' | 'reopened';
    taName: string;
    reason: string;
    recordedAt: string;
  }[];
}

export const points = (amount: number) => (amount / 100).toFixed(2);
export const formatDeduction = (amount: number) => `−${points(amount)} points`;

function problem(cause: unknown) {
  if (!(cause instanceof Error)) return 'The request could not be completed.';
  const title = 'title' in cause && typeof cause.title === 'string' ? cause.title : '';
  const detail =
    'detail' in cause && typeof cause.detail === 'string' ? cause.detail : cause.message;
  return title && title !== detail ? `${title}: ${detail}` : detail || title;
}

const labels = { pending: 'Pending', rejected: 'Rejected', accepted: 'Accepted' };
const steps = { rejected: 'Rejected', reopened: 'Reopened', accepted: 'Accepted' };
function Outcome({ appeal }: { appeal: AppealView }) {
  return (
    <div aria-live="polite">
      <strong>{labels[appeal.status]}</strong>
      {appeal.decisionReason && <p className="preformatted">{appeal.decisionReason}</p>}
      {appeal.status === 'accepted' && appeal.previousMark != null && appeal.newMark != null && (
        <p>
          Mark: {points(appeal.previousMark)} → {points(appeal.newMark)}
        </p>
      )}
    </div>
  );
}

interface StudentProps {
  token: string;
  submissionId: string;
  constraintId: string;
  appeal: AppealView | null;
  onChange?: () => void;
  /** A reason typed before, and who keeps it when this form goes away. */
  draft?: string | undefined;
  onDraft?: (reason: string) => void;
}

/** The parent polls /result, including appeals whose deduction has been removed. */
export function StudentAppeal(props: StudentProps) {
  return <StudentForm key={props.submissionId + ':' + props.constraintId} {...props} />;
}

function StudentForm({
  token,
  submissionId,
  constraintId,
  appeal,
  onChange,
  draft = '',
  onDraft,
}: StudentProps) {
  const [open, setOpen] = useState(draft !== '');
  const [reason, setText] = useState(draft);
  const setReason = (text: string) => {
    setText(text);
    onDraft?.(text);
  };
  const [sent, setSent] = useState<AppealView | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const current = appeal ?? sent;
  if (current) return <Outcome appeal={current} />;
  if (!open)
    return (
      <button type="button" className="secondary" onClick={() => setOpen(true)}>
        Appeal
      </button>
    );

  async function submit() {
    if (sending || !reason.trim()) return;
    setSending(true);
    setError('');
    try {
      const filed = await request<AppealView>('/v1/appeals', token, {
        submissionId,
        constraintId,
        reason,
      });
      setSent(filed);
      onChange?.();
    } catch (cause) {
      setError(problem(cause));
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label>
        Appeal reason
        <textarea
          required
          disabled={sending}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div>
        <button
          className="secondary"
          type="button"
          disabled={sending}
          onClick={() => {
            setOpen(false);
            setError('');
            setReason('');
          }}
        >
          Cancel
        </button>
        <button disabled={sending || !reason.trim()}>
          {sending ? 'Sending…' : 'Submit appeal'}
        </button>
      </div>
    </form>
  );
}

const REFRESH_MS = 10_000;

interface TaProps {
  token: string;
  classId: string;
  /**
   * Hears how many appeals are pending, null when the list cannot load, undefined while it loads.
   * Must keep its identity.
   */
  onPending?: (count: number | null | undefined) => void;
}
export function TaAppeals(props: TaProps) {
  return <Queue key={props.classId} {...props} />;
}

function Queue({ token, classId, onPending }: TaProps) {
  const [rows, setRows] = useState<AppealRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  /** Stays true during a refresh, when the rows on screen still count. */
  const [loaded, setLoaded] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState('');
  // Reasons being typed. A new status starts a new reason, so it is part of the key.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const { card, opened, setOpened } = useOpened();
  /** A conflict is about the appeal it was shown on, so it goes when the TA moves on. */
  const goTo = (appealId: string) => {
    setConflict('');
    setOpened(appealId);
  };
  const { onPage, pager, bar } = useTable(
    rows,
    'appeals',
    (row) => `${row.studentName} ${row.labTitle} ${row.constraintText}`,
    {
      Lab: choices(rows, (row) => row.labTitle),
      Status: {
        Pending: (row) => row.status === 'pending',
        Rejected: (row) => row.status === 'rejected',
        Accepted: (row) => row.status === 'accepted',
      },
    },
  );
  const current = rows.find((row) => row.appealId === opened);

  function refresh(message = '') {
    setConflict(message);
    setLoading(true);
    setRevision((value) => value + 1);
  }

  useEffect(() => {
    let active = true;
    void request<{ appeals: AppealRow[] }>(`/v1/classes/${classId}/appeals`, token)
      .then(({ appeals }) => {
        if (!active) return;
        if (!Array.isArray(appeals)) throw new Error('Unable to load the appeal list.');
        // The server groups pending first. Keep its creation order and tie-breaks on refresh.
        setRows(appeals);
        setLoaded(true);
        setError('');
      })
      .catch((cause: unknown) => {
        // The rows stay: a TA may be typing a reason in one of them.
        if (active) setError(problem(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [classId, token, revision]);

  useEffect(() => {
    // Without setLoading, so the reason being typed is not disabled every few seconds.
    const reload = () => {
      if (document.visibilityState !== 'hidden') setRevision((value) => value + 1);
    };
    const timer = setInterval(reload, REFRESH_MS);
    window.addEventListener('focus', reload);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', reload);
    };
  }, []);

  const pending = rows.filter((row) => row.status === 'pending').length;
  useEffect(() => {
    onPending?.(error ? null : loaded ? pending : undefined);
    return () => onPending?.(undefined);
  }, [pending, error, loaded, onPending]);

  async function decide(appealId: string, action: Action, reason: string) {
    if (loading || saving || !reason.trim()) return;
    setSaving(true);
    try {
      const route = action === 'reopen' ? 'reopen' : 'decision';
      const body = action === 'reopen' ? { reason } : { decision: action, reason };
      await request(`/v1/appeals/${appealId}/${route}`, token, body);
      refresh();
    } catch (cause) {
      if (!(cause instanceof ApiError) || cause.status !== 409) throw cause;
      refresh(problem(cause));
    } finally {
      setSaving(false);
    }
  }

  const messages = (
    <>
      {conflict && (
        <p className="error" role="alert">
          {conflict}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );

  if (current) {
    const draft = current.appealId + ':' + current.status;
    return (
      <section className="card" aria-busy={loading} ref={card}>
        <div className="detail">
          <div className="detail-title">
            <BackButton disabled={saving} onClick={() => goTo('')} />
            <span>Appeals ({pending} pending)</span>
            <span aria-hidden="true">/</span>
            <h2 tabIndex={-1}>{current.studentName}</h2>
          </div>
          {messages}
          <TaItem
            key={draft}
            row={current}
            reason={drafts[draft] ?? ''}
            setReason={(reason) => setDrafts((all) => ({ ...all, [draft]: reason }))}
            decide={decide}
            disabled={loading || saving}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="card" aria-busy={loading} ref={card}>
      <div className="queue-head">
        <h2>Appeals ({pending} pending)</h2>
        <button
          className="secondary"
          type="button"
          disabled={loading || saving}
          onClick={() => refresh()}
        >
          Refresh
        </button>
      </div>
      {loading && <p>Loading appeals…</p>}
      {messages}
      {!loading && !error && !rows.length && <p>No appeals yet.</p>}
      {bar}
      {onPage.length > 0 && (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Student</th>
              <th scope="col">Lab</th>
              <th scope="col" className="wide">
                Constraint
              </th>
              <th scope="col" className="wide">
                Deduction
              </th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="visually-hidden">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {onPage.map((row) => (
              <tr key={row.appealId}>
                <th scope="row">{row.studentName}</th>
                <td className="lab-title">{row.labTitle}</td>
                <td className="wide text">
                  <span title={row.constraintText}>{row.constraintText}</span>
                </td>
                <td className="wide">
                  {row.decision === 'pass' ? 'Removed' : formatDeduction(row.deduction)}
                </td>
                <td>
                  <span className={`tag ${row.status}`}>{labels[row.status]}</span>
                </td>
                <td>
                  <button
                    type="button"
                    className="secondary"
                    data-open={row.appealId}
                    onClick={() => goTo(row.appealId)}
                  >
                    Open appeal <span className="visually-hidden">of {row.studentName}</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {pager}
    </section>
  );
}

type Action = 'accepted' | 'rejected' | 'reopen';
function TaItem({
  row,
  reason,
  setReason,
  decide,
  disabled,
}: {
  row: AppealRow;
  reason: string;
  setReason: (reason: string) => void;
  decide: (id: string, action: Action, reason: string) => Promise<void>;
  disabled: boolean;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Action | null>(null);
  const deduction = formatDeduction(row.deduction);

  async function submit(action: Action) {
    if (busy || disabled || !reason.trim()) return;
    if (
      action === 'accepted' &&
      !window.confirm(
        `Remove ${deduction} for ${row.studentName} in ${row.labTitle} and update the published mark?`,
      )
    )
      return;
    if (
      action === 'reopen' &&
      !window.confirm(
        `Reopen this appeal for ${row.studentName}? It returns to pending. The deduction of ${deduction} stays until accepted.`,
      )
    )
      return;
    setBusy(action);
    setError('');
    try {
      await decide(row.appealId, action, reason);
    } catch (cause) {
      setError(problem(cause));
    } finally {
      setBusy(null);
    }
  }

  function actionButton(action: Action, text: string) {
    return (
      <button
        type="button"
        className={action === 'rejected' ? 'secondary' : undefined}
        disabled={disabled || busy !== null || !reason.trim()}
        onClick={() => void submit(action)}
      >
        {busy === action ? 'Saving…' : text}
      </button>
    );
  }

  return (
    <article className={`review-item ${row.status}`}>
      <div className="review-head">
        <h3 className="preformatted">{row.constraintText}</h3>
        <p className="review-status" aria-live="polite">
          {labels[row.status]}
        </p>
      </div>
      <section className="part-status" aria-label="Status">
        <dl className="facts">
          <div>
            <dt>Student</dt>
            <dd>{row.studentName}</dd>
          </div>
          <div>
            <dt>Lab</dt>
            <dd>{row.labTitle}</dd>
          </div>
          <div>
            <dt>TA decision</dt>
            <dd>{row.decision === 'pass' ? 'Requirement met' : 'Violation confirmed'}</dd>
          </div>
          <div>
            <dt>Deduction</dt>
            <dd>{row.decision === 'pass' ? 'Removed' : deduction}</dd>
          </div>
          {row.status === 'accepted' && row.previousMark != null && row.newMark != null && (
            <div>
              <dt>Mark</dt>
              <dd>
                {points(row.previousMark)} → {points(row.newMark)}
              </dd>
            </div>
          )}
        </dl>
      </section>
      <section className="part-source">
        <h4>Student reason</h4>
        <p className="preformatted student-reason">{row.reason}</p>
        {row.evidence.length > 0 && (
          <>
            <h5>Evidence</h5>
            <EvidenceLines lines={row.evidence} />
          </>
        )}
      </section>
      <section className="stack part-decision">
        <h4>TA answer</h4>
        {row.decisionReason && <p className="preformatted">{row.decisionReason}</p>}
        {row.status !== 'accepted' && (
          <div className="stack">
            <label>
              TA reason
              <textarea
                required
                value={reason}
                disabled={disabled || !!busy}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div>
              {row.status === 'rejected' ? (
                actionButton('reopen', 'Reopen')
              ) : (
                <>
                  {actionButton('rejected', 'Reject')}
                  {actionButton('accepted', 'Accept')}
                </>
              )}
            </div>
            {!reason.trim() && (
              <p>
                <small>
                  Write a reason first.{' '}
                  {row.status === 'rejected'
                    ? 'It stays in the decision history.'
                    : 'The student reads it.'}
                </small>
              </p>
            )}
          </div>
        )}
      </section>
      {row.history && row.history.length > 0 && (
        <section className="part-history">
          <details className="fold">
            <summary>
              Decision history <ShowHide />
            </summary>
            <ol>
              {row.history.map((step, index) => (
                <li key={index} data-testid="appeal-step">
                  {steps[step.action]} by {step.taName} ·{' '}
                  {new Date(step.recordedAt).toLocaleString()}
                  <p className="preformatted">{step.reason}</p>
                </li>
              ))}
            </ol>
          </details>
        </section>
      )}
    </article>
  );
}
